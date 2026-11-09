# Hotfix — compatibilidade com Codex app-server 0.167.0

Status: pin `0.167.0` adicionado em `SUPPORTED_CODEX_APP_SERVER_VERSIONS`. Branch `hotfix/codex-0167`, a partir do `develop` c554531. Não integrado.

## Causa raiz

O adapter só aceita versões explicitamente pinadas (`0.163.0`, `0.164.0`, `0.166.0`). A VM Codex do Arch passou a rodar o `codex-cli 0.167.0`; o `initialize` extrai `engineering-cockpit/0.167.0` do `userAgent`, a versão não está no conjunto e o adapter lança `provider_version_unsupported` antes de qualquer outra coisa. O `protocol-diagnose` do Arch confirmou: `server_version 0.167.0`, `reason: version_not_pinned`, somente divergências `additive` com `blocking:false`. Não houve regressão de código: o gate funcionou como projetado.

## Evidência (executada nesta VM, sem VM real, sem prompt, sem quota)

Método = o mesmo da 0.166.0 (`docs/e0-homologacao.md` §1): comparar o schema gerado pelo próprio CLI e executar o CLI real localmente (CODEX_HOME vazio e temporário) por `MsbStdioTransport` + adapter reais.

1. **Schema 0.166.0 × 0.167.0** (`codex app-server generate-json-schema`, os dois CLIs obtidos do npm `@openai/codex`; 39 arquivos vs 40):
   - Idênticos byte a byte, no que o adapter usa: `InitializeResponse` (4 campos), `ThreadStatus`, `ThreadActiveFlag`, `ThreadListParams`, `ThreadStartParams`, `ThreadReadParams`, `TurnStatus`, `TurnInterruptParams/Response`, `AskForApproval`, `AgentMessageDelta`, `Error`, `ServerRequestResolved`, `ThreadTokenUsage(Updated)`, `CodexErrorInfo`, `TurnError`, `CommandExecution/FileChangeRequestApprovalResponse`, `FileChangeRequestApprovalParams`.
   - `Thread` (e portanto `thread/list`, `thread/read`, `thread/start`…): as mesmas propriedades; os campos além de `id/status/updatedAt` (cliVersion, cwd, projectId, section, …) já existiam e são os "campos adicionais" que o diagnóstico lista como não bloqueantes. O adapter os ignora.
   - Única diferença transitiva em `Thread/Turn/ThreadItem`: `UserInput` (variante `audio` ganha `anyOf` url|fileId) — o adapter envia só `{type:"text"}` e só lê partes `type:"text"`.
   - Mudanças aditivas reais: (a) notificação nova `thread/section/changed` (`{threadId, sectionId|null}`), não consumida (cai no `return null` do mapeamento; frame válido no transporte); (b) `CommandExecutionApprovalKind` ganha `humanCommand`, **só enviado a clientes que declaram `capabilities.requiredHumanApproval`**; o Cockpit envia `capabilities: {}`; (c) `InitializeCapabilities.requiredHumanApproval` (parâmetro do cliente); (d) `OtelRequirements.log_sse_deltas`; (e) `ContentItem` com variante `file_id`. Nenhum método de requisição/servidor foi removido ou alterado (`ClientRequest`/`ServerRequest` idênticos por método).
2. **Execução real local 0.167.0 × 0.166.0** (mesma sonda nos dois): `initialize` com os 4 campos e envelope `{id,result}` sem `jsonrpc`; `thread/list` com as mesmas chaves de topo (`backwardsCursor, data, nextCursor, readStates`); `thread/start` ok; `thread/read` e `reconcile` de thread sem turno falham com `provider_request_failed` nas duas versões (comportamento já conhecido da 0.166.0, §1).
3. A sonda foi reproduzida **antes** do pin: a 0.167.0 foi rejeitada com `provider_version_unsupported` (bloqueio intacto) e a 0.166.0 aceita.

## O que NÃO foi verificado (precisa do Arch)

- `turn/start` com modelo real, streaming de deltas, approval ao vivo, `turn/interrupt` e histórico de uma thread materializada na 0.167.0 (exigem login e consomem quota; proibidos aqui). Cobertura equivalente apenas por teste de contrato com frames no formato do schema.
- Os campos exatos que o Arch viu em `thread/list` (o JSON do diagnóstico traz só a contagem/nomes e não foi anexado). O schema indica que são os de `Thread`; a linha do fixture é derivada do schema, não captura ao vivo (uma thread não materializada não é listada).
- Também sem verificação ao vivo na 0.167.0: `thread/resume`, `thread/tokenUsage/updated`, classificação de `codexErrorInfo`, reconcile de thread materializada e a semântica de runtime de `on-request` (invisível no schema). O schema não é a fiação completa (ex.: `readStates` e `emittedAtMs` não são declarados; `readStates` real é `{}`), por isso a checagem ao vivo no Arch importa. Duas afirmações dependem do relato do operador, sem anexo: "diagnose do Arch só com divergências aditivas" e a rejeição pré-pin foi reproduzida aqui, não no Arch.
- `humanCommand` nunca deveria chegar (capability `requiredHumanApproval` não declarada; gate visto só na descrição do schema, não em runtime). Por segurança o adapter agora falha fechado: um `kind` de aprovação de comando diferente de `command`/`writeStdin` vira `request.unsupported` (nunca uma aprovação), com teste. Achado da revisão independente.

## Alterações

- `src/codex-adapter.ts`: `0.167.0` no conjunto pinado e fail-closed para `kind` de aprovação desconhecido (`humanCommand`). Validators, regex do token e demais pins intactos; 0.165.0, 0.168.0, 0.167.1 etc. continuam rejeitados (teste).
- `fixtures/m0b/codex-0.167.0.json` (identidade sanitizada de execução real + `evidence` explicando o que é real e o que é derivado do schema).
- `tests/codex-0167.test.ts` (novo, 11 testes): conjunto exato de versões, vizinhas/malformadas rejeitadas, regras do token, initialize estrito, diagnose PASS, adapter × thread/list 0.167, `capabilities: {}`, fluxo completo pelo `MsbStdioTransport` real (handshake, list, turn/started, `thread/section/changed`, delta, approval, resolved, completed, interrupt), approvals accept/decline, histórico e reconcile.
- `tests/protocol-diagnose.test.ts`: o teste que usava `0.167.0` como "versão não pinada" passa a usar `0.168.0`.
- Docs: este arquivo, `docs/e0-homologacao.md`, `docs/runbook.md`.

## Validação mínima no Arch (somente leitura, sem prompt)

Após o ff-merge e reinício normal do serviço (ou a partir do checkout de instalação):

```bash
COCKPIT_MODE=host COCKPIT_HOST_CONFIRMED=yes COCKPIT_E0_DIAGNOSE_CONFIRMED=yes \
COCKPIT_DIAGNOSE_VM=<vm-codex> ./scripts/cockpit protocol-diagnose; echo "exit=$?"
```

Esperado: `exit=0`, `overall: PASS`, `server_version: 0.167.0`, `version_pinned: true`, nenhuma divergência `blocking:true`. Depois, no Cockpit: abrir a VM Codex, listar sessões, abrir o histórico de uma sessão existente. Só então um prompt trivial pelo operador (consome quota) para fechar streaming/approval/interrupt na 0.167.0.
