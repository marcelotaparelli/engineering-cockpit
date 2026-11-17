# Revisão semântica — `feat/auth-profiles-p0` (`e2f3a87`) contra `develop` (`6cdab84`)

Tarefa INT-01a · revisor somente leitura · 2026-11-17 · base do relatório `int/ok-000` (`b571f26`).
Rótulos: **[V]** lido nesta sessão · **[M]** executado/medido nesta sessão · **[I]** inferido · **[H]** hipótese.
Linhas `arquivo:linha` são da ponta da branch (`e2f3a87`), salvo indicação.

## 1. Veredito geral

1. **Integrável desligada com ressalvas, não "idêntica a develop"**: com `COCKPIT_AUTH_PROFILES` ausente o núcleo (execução, aprovação, VM reservada, `process.kill`, ambiente do `spawn`) não muda [V]; mudam códigos/textos de erro do Codex antes do handshake, a espera de até 200 ms, os textos da UI, o status HTTP das rotas novas e o escopo do manifesto (§2). Nenhuma dessas mudanças envia, reenvia ou libera trabalho.
2. **Não pode ser ligada** como está: a guarda aceita Codex com chave de API (F1, [M]) e verifica o método do Claude só no handshake (F2, [M]); há ainda um vazamento de turno que deixa a VM presa depois de uma troca de conta (F4, [M] com stub).
3. Antes de INT-01 (desligada) exigem-se só correções de honestidade (textos/doc, F6–F8) e testes de "desligado" que hoje não existem (§6); F1–F5 bloqueiam **ligar** e são matéria de SEC-06 (DA-19).

Achados: **2 altos · 4 médios · 5 baixos · 2 informativos** (13).

## 2. Tabela por arquivo (os 15 arquivos existentes modificados)

| Arquivo | Desligada idêntica a `develop`? | Invariante tocado | Veredito |
| --- | --- | --- | --- |
| `src/execution.ts` | **sim** — só acrescenta `auth_profile_changed`/`auth_profile_session_mismatch` a `NOT_SENT` (`:102-105`); o único produtor é `src/auth-gate.ts:250,256,290` [V `git grep`], e o gate só existe com a flag (`src/index.ts:70-73`) [V] | envio no máximo uma vez; `unknown` sem evidência | ok desligada; ver F5 ligada |
| `src/msb-transport.ts` | **não** — antes do 1º quadro, espera até 200 ms (`:64,307-313`) e troca o código por `launcher_<x>`/`provider_auth_required` se o stderr tiver `cockpit-launcher: <x>` (`:312`). Ativo sem flag; documentado. Teste da branch "transport: why the agent command ended…" passa [M] | `unknown` sem evidência (não afeta: sem quadro não há prompt) [V] | aceitável; F9 |
| `src/provider.ts` | **sim** — tipo novo e `authState?` opcional; nenhum chamador fora de `auth-gate.ts` [V `git grep`] | — | ok |
| `src/codex-adapter.ts` | **não** — `transport_eof`/`msb_exit_failed` no `initialize` viram `provider_launch_failed` (`:28,:184`), sem flag. `authState()`/`account/read` (`:209-219`) nunca chamado desligado [V] | — | aceitável; F6 |
| `src/claude-adapter.ts` | **sim** — lê `authMethod` e guarda (`:224-229`); só `authState()` o expõe, e só o gate chama [V]. Comportamento de `initialize` inalterado | cobrança (lê e descarta para VMs sem vínculo) | ok desligada; F2 ligada |
| `src/index.ts` | **sim por leitura, não provado por teste** — sem flag: `authStore=null`, `authGate=null`, adaptadores sem envoltório, `attachAuthProfiles` não chamado (`:70-78`); o fecho do mock (`:64`) só age com `authGate` | ambiente do `spawn` (inalterado) | ok; falta teste (§6) |
| `src/server.ts` | **não** — `/api/auth-profiles*` desligadas respondem **401** sem sessão, **405** com método errado; em `develop` são 404 antes da autenticação [M P3; develop V `ROUTES`]. `errorStatus` (`:144`) dá 502 a `launcher_*`, igual ao que `develop` daria a `transport_*`/`msb_*` [V] | — | aceitável; F8 |
| `src/config.ts` | **sim** com a variável ausente (`:47-57`), teste "off by default" [M]. Com valor ≠ `on`/`off` (ex. `false`, `0`) o início é recusado (`invalid_auth_profiles`) — `develop` ignoraria [V] | — | ok; F10, F11 |
| `src/service.ts` | **sim** com as variáveis ausentes no shell do `install` (`:21-22,:132-133`); valores passam por `SAFE_VALUE` [V `renderEnvFile`] | — | ok |
| `scripts/cockpit` | **sim** — só um subcomando novo; a CLI recusa sem flag (`auth_profiles_disabled`, `src/auth-profiles-cli.ts:54`) [V] | — | ok |
| `src/artifact.ts` | **não** — o manifesto passa a incluir `tools/guest` e `tools/host` (`:18-20`), sem flag | — | intencional; F12, §7 |
| `public/app.js` | **não** — textos novos aparecem desligado para códigos que existem desligado: `provider_auth_required` (Claude sem login; `develop` mostra o código cru) fala de "perfil desta VM" (`:50`); `provider_launch_failed` afirma "não é incompatibilidade de versão" (`:51`); laço `:75` copia para `REASON` | honestidade do dado exibido | corrigir antes de INT-01 (F6, F7) |
| `src/fake-claude.ts` | **sim** — só muda `authMethod` quando `authLoggedIn=false` (`"none"`), que o adaptador já trata como sem login [V] | — | ok |
| `src/fake-codex.ts` | **sim** — `account/read` só é pedido pelo gate [V]. Não simula `apiKey` (por isso F1 não tem teste) | — | ok |
| `scripts/brand-visual-check.ts` | não se aplica ao produto (ferramenta de teste); o hunk é o de `9b35c56`, byte a byte igual ao de `feat/autopilot-1` (blob `1a4cc26`) [V] | — | ok; §7 |

Prova agregada: suíte completa na ponta da branch sob `flock`, 618/618 (§8). Ela prova que os testes existentes de `develop` continuam verdes; **não** prova identidade de comportamento desligado (nenhum teste compara as duas versões).

## 3. Achados

| # | Sev. | Onde | Cenário de falha concreto | Verificação |
| --- | --- | --- | --- | --- |
| F1 | **alta** | `src/auth-gate.ts:283-288`; `src/codex-adapter.ts:218` | VM Codex vinculada a um perfil cujo `auth.json` foi feito com `codex login --with-api-key` (ou um tipo futuro desconhecido): `account/read` → `{type:"apiKey"}` → `method:"api_key"`; o gate só confere o método para Claude, aceita, grava `authState:"authenticated"` e a UI mostra a conta como ok. Como o perfil é compartilhado, **todas** as VMs do perfil passam a cobrar por uso sem aviso. `other` (tipo não reconhecido) também passa, contra DA-19 ("ou não pôde ser determinado"). A doc admite (R16) mas não há recusa no código | [M] sonda P1 (`apiKey` e `someFutureType` aceitos, status `authenticated`, `reasonCode:null`) |
| F2 | **alta** | `src/auth-gate.ts:263-273,283-288`; `src/claude-adapter.ts:393-397` | Claude vinculado: o método (`long_lived_token`) é conferido **uma vez**, no `initialize`. Cada sessão nova é um processo novo do CLI, e antes dele só roda a sonda do launcher (existe arquivo de token?), não `claude auth status`. O evento `init` traz `apiKeySource`, que é lido em `claude-protocol.ts:159` e descartado no adaptador. Se, depois do handshake, o próprio agente gravar `apiKeyHelper` ou `env.ANTHROPIC_API_KEY` nas configurações do Claude na VM, as sessões seguintes cobram por API e o Cockpit continua mostrando "autenticado". A afirmação "No Claude vinculado isso já é recusado" (`docs/auth-profiles.md`, R16) vale só para o handshake | [M] sonda P2 (método muda para `api_key` após `initialize`; `startSession` passa e o processo é criado). [I] que o CLI honra `apiKeyHelper`/`env` acima de `CLAUDE_CODE_OAUTH_TOKEN` (precedência citada na própria doc, linha 122); não testado em CLI real |
| F3 | média | `tools/guest/cockpit-agent-launcher.sh:124-151` (Codex) vs `:195-199` (Claude) | Para o Claude o launcher remove `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` e afins; para o Codex não remove `OPENAI_API_KEY`, `CODEX_API_KEY`, `OPENAI_BASE_URL`, e o `CODEX_HOME` (com `config.toml`) é da VM e gravável pelo agente. Um `model_provider` com `env_key` ou uma variável de chave na VM pode desviar a cobrança enquanto `account/read` continua dizendo `chatgpt` | [V] leitura; [H] o efeito de cada variável no `codex app-server` 0.167 (sem CLI aqui) |
| F4 | média | `src/auth-gate.ts:321-322,339` | `#turns.add(ref.id)` só depois de `inner.startRun` resolver. Se o evento terminal do turno chegar antes (o núcleo prevê essa ordem: `src/execution.ts:494` guarda eventos anteriores ao `startRun`), o turno nunca sai de `#turns`. Após uma troca de conta, `drop()` nunca fecha a conexão; `ExecutionService.#ensure` continua devolvendo o mesmo `Live`, e **todo** envio novo naquela VM falha com `auth_profile_changed` até o processo do provider morrer ou o Cockpit reiniciar | [M] sonda P4 com conexão-stub (recusa `auth_profile_changed`, `innerClosed:false`); [H] frequência com Codex/Claude reais |
| F5 | média | `src/auth-gate.ts:247-257,318-320`; `src/execution.ts:488,506-508` | `startRun` do gate lê o registro (`expectation` → `store.binding`, `sessionProfile`) **depois** de `sent = true`. Qualquer erro de leitura do SQLite (arquivo removido/corrompido, erro de E/S) sai com código fora de `NOT_SENT` → run vai a `unknown / dispatch_unconfirmed` sem que nada tenha sido escrito. Pela DH-04/DA-11 `unknown` bloqueia o projeto e só sai com evidência de término, que não pode existir (não houve processo) | [V] leitura; [I] cenário (não provocado) |
| F6 | média | `src/codex-adapter.ts:28,184`; `public/app.js:51` | **Desligado.** Qualquer término antes do handshake vira `provider_launch_failed`, cujo texto afirma "Não é incompatibilidade de versão". Um `codex` antigo sem `app-server`, ou outro binário com esse nome, termina exatamente assim: a UI dá diagnóstico falso. Em `develop` o operador via `msb_exit_failed`/`transport_eof` (cru, mas não falso) | [V] leitura |
| F7 | baixa | `public/app.js:50,75` | **Desligado.** Claude sem login (`provider_auth_required`, já existente em `develop` `claude-adapter.ts:219`) passa a dizer "Faça o login oficial do provedor uma vez no perfil desta VM; todas as VMs do perfil voltam a funcionar" — não há perfis quando a flag está desligada | [V] leitura |
| F8 | baixa | `src/server.ts:74-75,332-334`; `docs/auth-profiles.md:296` | **Desligado.** `GET /api/auth-profiles` sem sessão → 401; `GET /api/auth-profiles/bindings` → 405; `POST …/bindings` autenticado consome nonce de CSRF e lê o corpo antes do 404. `develop` responde 404 (GET) / 405 (POST) antes de autenticar. A doc diz "as rotas respondem 404" e o código comenta "as if absent" | [M] sonda P3 (`401/405/401`, rota inexistente `404`); develop [V] |
| F9 | baixa | `src/msb-transport.ts:279,307-313`; `src/launcher-codes.ts:24-30` | **Desligado.** O stderr do processo na VM (controlável pelo agente) escolhe, antes do 1º quadro, entre códigos de uma lista fechada; e o erro atrasa até 200 ms. Sem efeito em envio (sem quadro não houve `initialize` respondido), só no rótulo | [V]; teste da branch [M] |
| F10 | baixa | `src/config.ts:54-56` | Ligado, host: "perfis fora da base de projetos" é verificação lexical. `COCKPIT_AUTH_PROFILES_DIR=/base//x`, `/base/./x` ou um link simbólico para dentro da base passam, e as VMs do projeto alcançariam outras contas por `/workspace` | [V] leitura |
| F11 | baixa | `src/config.ts:47-48` | Variável presente com valor ≠ `on`/`off` (ex. `false`) recusa o início; em `develop` era ignorada. Fail-closed, mas é diferença desligada não documentada | [V] leitura |
| F12 | info | `src/artifact.ts:18-20` | Manifesto inclui `tools/guest` e `tools/host` com qualquer flag; `docs/artifact.sha256` da branch reescreve 46 linhas | [V] |
| F13 | info | `tools/guest/cockpit-agent-launcher.sh:66-84,211` | O "desligado não muda nada" vale para o Cockpit. Instalar o launcher na VM (passo humano) muda `HOME`/`XDG_*` de toda chamada do CLI, com ou sem flag; e `COCKPIT_REAL_<CLI>` do ambiente da VM escolhe o binário executado | [V] |

Os três mais graves para a amostra do coordenador: **F1** (`src/auth-gate.ts:283-288`), **F2** (`src/auth-gate.ts:263-273` + `src/claude-adapter.ts:393-397`), **F4** (`src/auth-gate.ts:321-322`).

## 4. Correções A1–A16 (`docs/auth-profiles.md:483-500`)

| # | Resultado | Motivo |
| --- | --- | --- |
| A1 | **resiste, com ressalva** | Conexão antiga só fecha sem turno em curso; trabalho novo recusado (`auth-gate.ts:236-251`) [V]; teste "never cuts the turn" passa [M]. Ressalva: F4 — se o terminal chega antes do `startRun` resolver, a conexão nunca fecha |
| A2 | **resiste na letra, insuficiente** | A sonda roda antes de cada processo novo do Claude (`:263-273`) [V][M], mas não reconfere o método de autenticação (F2) |
| A3 | **resiste** | Os dois códigos são lançados de forma síncrona antes de `inner.startRun` (`:318-321`) [V]; nada foi escrito. Ressalva: outros erros do mesmo trecho caem em `unknown` (F5) |
| A4 | **resiste** | `bindingBlockers` usa `runsWithStatus` sem limite (`runtime-store.ts:579-583`) e conta sessão ilegível como bloqueio (`auth-gate.ts:98-108`) [V] |
| A5 | **resiste** | `#sameAccount` em `resumeSession`/`startRun` (`:253-257,308-321`) [V]; teste passa [M]. Conversa de origem desconhecida é adotada (por desenho) |
| A6 | **resiste** | Só `authenticated` passa (`:283-286`); teste "doubt refuses" passa [M]. Não cobre o **tipo** de conta (F1) |
| A7 | **resiste** | `bindInitial` recusa VM liberada (`auth-profiles.ts:297-298`) [V]; teste passa [M] |
| A8 | **não testável aqui além do teste da branch** | Teste "very first open, by several processes" passa [M]; não li o laço de WAL além de `auth-profiles.ts:154-159` |
| A9 | **não testável aqui** | `tools/host/auth-audit.sh` não foi lido (fora do que os 15 arquivos chamam); os testes da branch passam [M]; a própria doc diz que a máscara é heurística |
| A10 | **refutada** | A doc continua mais forte que o código: "as rotas respondem 404" (F8, [M]); "Duas mudanças valem mesmo desligado" (`:21`) contra três no §5 e mais textos de UI e manifesto (F6, F7, F12); "No Claude vinculado isso já é recusado" vale só no handshake (F2) |
| A11 | **não testável aqui** | Procedimento operacional (§8.2), não lido |
| A12 | **resiste** | `CODEX_HOME -ef perfil` → `auth_link_conflict` (`launcher:131`); `link_is` com sentinela (`:39-43`); `set +x` (`:20`); `ANTHROPIC_BASE_URL` removida (`:197`) [V]; testes passam [M]. O equivalente Codex não existe (F3) |
| A13 | **não testável aqui** | `tools/host/cockpit-claude-token.sh` não lido; teste "--replace keeps the previous token" passa [M] |
| A14 | **resiste como risco aceito** | O token de um ano fica no ambiente do CLI e é herdado pelos comandos do agente (`launcher:198-199`) [V]: qualquer agente da VM pode copiá-lo. Aceito em R6; o operador deve saber que é um token de longa duração |
| A15 | **não testável aqui** | Não li `#createDirectory` além de `auth-profiles.ts:423-428` |
| A16 | **resiste** | Espera limitada a 200 ms, só sem quadro (`msb-transport.ts:307-313`) [V]; sem efeito em envio |

## 5. Cobrança (chave de API)

| Caminho | Desligada | Ligada, VM sem vínculo | Ligada, VM vinculada |
| --- | --- | --- | --- |
| Codex com `auth.json` de chave de API | sem controle (igual a `develop`) | sem controle | **aceito e mostrado como autenticado** (F1) |
| Codex com variável/`config.toml` de chave na VM | sem controle | sem controle | não visto pelo gate (F3) [H] |
| Claude com `ANTHROPIC_API_KEY`/`apiKeyHelper` no handshake | `authMethod` lido e **descartado** (`claude-adapter.ts:224-229`) — o dado que DA-19 pede já está na mão e é jogado fora | igual | recusado (`auth-gate.ts:288`) [V] |
| Claude passando a usar chave depois do handshake | sem controle | sem controle | **não visto** (F2); `apiKeySource` do `init` ignorado |
| Perfil compartilhado por várias VMs | — | — | um perfil com chave multiplica a cobrança por todas as VMs dele (F1) |

Nada na branch **facilita** criar uma chave (o launcher não faz login; `cockpit-claude-token.sh` só grava token de assinatura — não lido, [I] pela doc). O que ela **esconde**: o estado `authenticated` sem o método (F1, F2). DA-19 exige guarda no núcleo **independente de flag e de perfil**; a branch não a entrega e não deve ser vista como cumprindo SEC-06.

## 6. Correções exigidas e testes que faltam

**Antes de INT-01 (integrar desligada):**
1. `public/app.js:50-51`: textos neutros quando não há perfil; tirar "Não é incompatibilidade de versão" de `provider_launch_failed` (ou restringir o código ao caso com recusa do launcher reconhecida) — F6, F7.
2. `docs/auth-profiles.md:21,271,296` e README: listar **todas** as diferenças desligadas (código e espera do transporte, textos da UI, 401/405 nas rotas, valores inválidos da variável, manifesto) — A10, F8, F11.
3. Testes: (a) boot de `src/index.ts` sem a variável, espião no transporte provando que `account/read` e a sonda nunca são chamados e que os adaptadores não são envolvidos; (b) status das rotas desligadas sem sessão, comparado com uma rota inexistente; (c) teste de UI para os textos de (1).

**Antes de ligar (fora de INT-01; SEC-06):**
4. F1: Codex vinculado só passa com `chatgpt`; `apiKey` e desconhecido recusam (com teste usando `FakeCodexTransport` que responde `apiKey`).
5. F2: reconferir o método antes de cada processo do Claude **ou** recusar no `init` quando `apiKeySource` ≠ `none`; teste com o método trocado após o handshake (sonda P2 serve de modelo).
6. F3: o launcher Codex neutraliza `OPENAI_API_KEY`, `CODEX_API_KEY`, `OPENAI_BASE_URL` e recusa `model_provider` não padrão, com prova em CLI real (PROV-05).
7. F4: registrar o turno antes de despachar ou tratar terminal chegado antes do `ref`; teste com terminal antes da resposta.
8. F5: falhas do registro dentro de `startRun` do gate saem como código em `NOT_SENT` (a leitura acontece antes de qualquer escrita).
9. F10: comparar caminhos resolvidos (`realpath`) ao validar `COCKPIT_AUTH_PROFILES_DIR`.

## 7. Conflitos previsíveis nesta onda

- `scripts/brand-visual-check.ts` × FND-04: o hunk da branch é exatamente `9b35c56`. Se FND-04 portar **o mesmo texto**, a fusão é limpa (mudança idêntica dos dois lados); qualquer variação na linha `until` (`:52`) conflita. Recomendação: FND-04 porta o hunk byte a byte e só acrescenta abaixo dele. `git merge-tree` de `int/ok-000` × branch hoje: 0 conflitos [M]; FND-04 ainda sem commit [V].
- `src/artifact.ts`: nenhuma tarefa da onda o edita (FND-02 foi absorvida para evitar isso, DECISIONS §0.3) — sem conflito textual. Conflito semântico: a lista de diretórios muda (`tools/guest`, `tools/host`), então o manifesto e o modo de gate de FND-03 têm de ser gerados **depois** da integração; `docs/artifact.sha256` (46 linhas reescritas na branch) conflitará com qualquer outra regeneração e deve ser regenerado pelo integrador, nunca fundido à mão.
- Fora do pedido, não medido: `public/app.js`, `src/index.ts`, `src/server.ts` também são editados por `feat/autopilot-1` e `feat/vm-manager` (FIRST-WAVE §4).

## 8. Execução, o que não foi lido e o que não foi provado

**Executado** (worktree destacado `/worktrees/ck-INT-01a-src` em `e2f3a87`, `node_modules` por `cp -al`):
- `tests/auth-gate.test.ts` 21/21, `auth-profiles-http` 14/14, `auth-profiles` 15/15, `auth-launcher` 23/23, `auth-profiles-cli` 13/13 [M].
- Sondas do revisor (arquivo de rascunho fora do repositório, importando a ponta): P1, P2, P3, P4 — 4/4 confirmam F1, F2, F8, F4 [M].
- Suíte completa sob `flock` (`bun --no-env-file test`): **618 pass, 0 fail, 58 arquivos, 160,7 s** [M]. Typecheck: exit 0 [M].

**Não lido:** `tools/host/auth-audit.sh`, `tools/host/cockpit-claude-token.sh`, `src/auth-profiles-cli.ts` (exceto `:53-55`), `src/auth-profiles-http.ts` (exceto `:1-35`), a maior parte de `src/auth-profiles.ts`, os testes novos além dos nomes e dos cabeçalhos, `docs/auth-audit-arch.md`, ADR-0006, evidências `docs/evidence/auth-profiles-2026-11-10/*`, `docs/auth-profiles.md` fora das linhas citadas.

**Não provado:** comportamento com CLIs reais (nenhum provider aqui): se o Claude honra `apiKeyHelper`/`env` sobre `CLAUDE_CODE_OAUTH_TOKEN` (F2), o efeito das variáveis Codex (F3), a ordem real dos eventos (F4); identidade desligada de `src/index.ts` por teste; `f1-accept hermetic` não foi rodado.
