# Engineering Cockpit — Auditoria de arquitetura

**Data:** 2026-11-17 · **Base auditada:** `develop` `6cdab8498d9c7f09ee51859287eb66de989174c7` · **Branch deste trabalho:** `docs/architecture-master-plan` (worktree `/worktrees/cockpit-architecture`)
**Revisão 2 (2026-11-17):** os achados não mudaram. Mudaram só as referências a tarefas, depois da aprovação condicionada do operador ([DECISIONS §0](DECISIONS.md)): FND-02 foi absorvida por FND-03, a guarda de cobrança é SEC-06, e o que exige comando dentro de VM saiu de HUM-01 para HUM-01b.
**Documentos irmãos:** [TARGET-ARCHITECTURE](TARGET-ARCHITECTURE.md) · [MASTER-EXECUTION-PLAN](MASTER-EXECUTION-PLAN.md) · [MULTI-AGENT-EXECUTION](MULTI-AGENT-EXECUTION.md) · [TASK-BACKLOG](TASK-BACKLOG.md) · [DECISIONS](DECISIONS.md)

## 0. Como esta auditoria foi feita

- Sete leituras independentes e somente leitura (backend, segurança, adaptadores, frontend, testes/operação, `feat/vm-manager` + `feat/auth-profiles-p0`, `feat/autopilot-1`), consolidadas e **conferidas por amostragem no código** pelo coordenador.
- Linha de base executada neste worktree, com Bun 1.4.4: `bun run typecheck` → saída 0; `bun --no-env-file test` → **532 pass, 0 fail, 3 895 expects, 53 arquivos, 155 s** [M].
- Nada foi executado contra serviço, VM, provider ou banco de dados. Nenhum arquivo sob `data/`, credencial ou `.env` foi aberto; só metadados (`stat`).
- Tudo que depende do host Arch está marcado como pendência, com o procedimento na §10.

Procedência: **[V]** verificado no código ou por comando · **[M]** medido nesta sessão · **[I]** inferido · **[A]** atestado do operador registrado no repositório.

---

## 1. Diagnóstico em uma página

O núcleo do Cockpit é **pequeno, conservador e bem construído**: ~9 300 linhas em `src/`, zero dependências de runtime, envio de prompt no máximo uma vez, `unknown` nunca resolvido sem evidência, nenhuma aprovação automática, HTTP local endurecido, DOM só com `textContent`. A cultura de evidência (hermético × real, `NOT_VERIFIED` nunca virando `PASS`) é o ativo mais valioso do projeto e não aparece em nenhum diagrama.

Os problemas não estão na qualidade do código do núcleo. Estão em quatro lugares:

1. **Fronteira host/VM do próprio Cockpit.** O serviço executa código e guarda o banco dentro de uma árvore Git que a VM de desenvolvimento enxerga com permissão de escrita.
2. **Portão humano incompleto.** O que o operador aprova não é tudo o que o agente executa, e o cartão pode mostrar menos do que será executado.
3. **Trabalho pronto parado em branches.** ~15 000 linhas adicionadas em três branches não integradas, cada uma com flag, banco e mecanismo de acoplamento próprios, todas validadas só em simulação, à espera de 18 decisões pendentes (P-VM1–4, P-AUTH1–6, P-AP1–6, P2, P3) e de sessões no Arch.
4. **Memória operacional rasa.** O banco conhece sessão, run e aprovação. Não conhece objetivo, frente de trabalho, decisão, próxima ação nem bloqueio. É exatamente o que a visão do produto pede.

Reescrever ou trocar de linguagem **não se justifica**: nenhum dos problemas acima é causado por Bun, TypeScript ou SQLite, e o núcleo é o que há de mais difícil de reproduzir.

## 2. Estado real por funcionalidade

Classes: **R** validada em ambiente real (Arch, artefato arquivado) · **A** real, mas só atestada · **S** validada apenas em simulação · **P** implementada, homologação insuficiente · **D** em desenvolvimento (branch não integrada) · **PL** planejada · **X** ausente · **O** obsoleta ou potencialmente desnecessária.

| Funcionalidade | Classe | Onde / SHA | Evidência |
| --- | --- | --- | --- |
| Descoberta read-only de VMs (`msb list` 0.6.8) | R/A | `develop` | `docs/m0a2.md` (atestado); fixture `fixtures/msb/` |
| Transporte `msb exec --stream`, argv fixo, env mínimo | R | `develop` | smoke base F2-M3 no Arch, JSON em `docs/evidence/f2-m3-arch-2026-11-09/` (`de29ef9`): 13 PASS |
| Codex: sessões, turnos, histórico, interrupção, aprovação negada | R (0.163) | `develop` | E0, `docs/e0-homologacao.md` |
| Codex 0.167.0: forma de `initialize`/`thread/list` | P | `abbd396`, `6cdab84` | CLI real na VM Debian, sem modelo; turno/aprovação/interrupção ao vivo em 0.167 **não verificados** (`docs/codex-0167-hotfix.md:148`) |
| Claude: multi-turno, interrupção, `--resume` | R | `develop` | `docs/evidence/e2-claude-spike-arch.json` (Claude 2.1.319, 12 PASS) |
| Claude: streaming incremental | P | idem | mesmo JSON: `incremental=false`, `delta_count=1` → não provado |
| Claude: aprovação e `AskUserQuestion` reais | A | `develop` | E2 `INCONCLUSIVE`; depois atestado sem frames (`docs/evidence/e3-browser-arch.md`); P2 aberta |
| Histórico persistente do Claude (E3.1) | A / R após queda | `develop` | atestado; `kill -9` provado na F2-M3 |
| Queda abrupta com provider real: parcial preservada, `unknown`, sem reenvio | R | `de29ef9` | `docs/evidence/e4-claude-real-arch.md`, `f2-codex-orphan-arch.md` (ambos `overall: NOT_VERIFIED` por causa do item seguinte) |
| Órfão real sob systemd (listado, bloqueando, liberado; `orphan_owns_turn`) | S | `develop` | só em teste com `sleep` real; nenhum `msb exec` sobreviveu no Arch. Risco aceito pelo Tech Lead |
| Segurança HTTP local (cookie + prova + CSRF + nonce, Host/Origin exatos) | R | `develop` | smoke `m0b1a`; testes adversariais |
| Sessão deslizante, serviço systemd de usuário, token 0600 (F1) | A / R parcial | `611f44a` | smoke F1-D atestado sem JSON; smoke base com JSON na F2-M3. `f1-accept real-readonly` **nunca rodou no Arch**; dia de uso real (F1-26) sem registro |
| Descoberta e autorização de projetos (ADR-0004) | S | `1a214d6` | hermético + Chromium contra mock; fora do master plan |
| Mission Control MC-1 (tela inicial, `run_progress`, schema v6) | S | `71f730e`, `6d06e01`, `c554531` | 33/33 Chromium contra mock; **não homologado no Arch** (existe um worktree `cockpit-mc1-arch` no Arch, sem registro no repositório) |
| VM Manager MVP | D / S | `feat/vm-manager` `d375b55` | 547 testes, 11/11 Chromium mock; launchers e `msb start/stop/remove` reais **nunca lidos** |
| Perfis de autenticação P0 | D / S | `feat/auth-profiles-p0` `e2f3a87` | 618 testes; CLIs reais com credenciais falsas na VM Debian; refresh simultâneo e token real **não verificados**; sem tela |
| Autopilot A1 | D / S | `feat/autopilot-1` `44e61b2` | 637 testes, 32/32 Chromium; agentes simulados; nenhum provider real |
| CI (F3) | X | — | sem `.github/`; gate é manual |
| Backup, restauração, procedimento de upgrade do Cockpit | X | — | só `cp` manual citado no runbook |
| "Ciente" em `unknown` (L10), lista de runs, linha do tempo (MC-2) | PL | `docs/mission-control.md` | — |
| CPU/RAM por VM, carga do host no painel | X (parcial na branch Autopilot) | — | `msb list` 0.6.8 não informa |
| Seleção de modelo, effort, comandos slash, `/compact`, `/clear` | X | — | o contrato de provider não tem onde carregá-los |
| Terminal integrado (PTY) | X | — | ADR-0001 exige "sem shell, TTY ou porta" |
| Worktrees associados a VMs; mais de um escritor por projeto | X | — | D4: um escritor por projeto |
| Memória operacional (objetivo, frente, decisão, próxima ação) | X | — | — |
| `src/run-coordinator.ts` | O | `develop` | só um teste o importa [V] |
| `SnapshotStore` (`cockpit-<modo>.sqlite`) em runtime | O | `develop` | escrito a cada descoberta, lido só por `host-check` [V] |
| Runners de homologação dentro de `src/` (~2 100 linhas: `e0-recovery`, `e2-claude-spike`, `e3/e4-homologation`, `f1-*`, `f2-proof`, `m0b1a-smoke`, `protocol-diagnose`) | O em `src/` | `develop` | são ferramentas, não produto; o próprio master plan pede `tools/` |
| `docs/ownership-ledger.json`, `docs/technical-ownership-card.md` | O | `develop` | marcados `stale` desde M0a |
| Painel de seis instrumentos, handoff entre providers, multiusuário | O (descartados) | master plan §7 | decisão vigente |

### Branches e worktrees [V]

| Branch | SHA | Relação com `develop` | Situação |
| --- | --- | --- | --- |
| `develop` | `6cdab84` | 8 commits à frente de `origin/develop` (`1a214d6`) | contém F0, F1, F2, descoberta de projetos, MC-1, hotfix Codex 0.167 |
| `feat/auth-profiles-p0` | `e2f3a87` | +8, base = `develop` atual | merge limpo; correções A1–A16 sem segunda revisão |
| `feat/vm-manager` | `d375b55` | +2, **8 atrás** (base `1a214d6`) | único conflito: `docs/artifact.sha256` |
| `feat/autopilot-1` | `44e61b2` | +20, base = `develop` atual | merge limpo; contradiz master plan §1 |
| `fix/f1-accept-real-readonly-root` | `df7431e` | +1 (docs), 41 atrás | pequeno, ainda útil |
| `docs/mission-control` | `9ecd25b` | +1 | **superada**: o conteúdo entrou em `develop` por cherry-pick |
| `docs/personal-os-vision` | `5d25568` | +1 | proposta estratégica, sem decisão |
| 11 outras | — | 0 à frente | já integradas; worktrees ainda existem |

São 18 worktrees em `/worktrees` (contando o desta auditoria) e 4 do Arch, que daqui aparecem como `prunable`. Não há `CLAUDE.md` nem `AGENTS.md`: as regras do operador não estão no repositório.

## 3. Mapa de módulos (`develop`)

```
index.ts            raiz de composição (config → stores → segurança → ledger → adapters → ExecutionService → servidor)
server.ts     492   rotas, Origin/CSRF/nonce, SSE, projeções de resposta  + política de revogação de grant (394-425)
execution.ts  822   pool de conexões por VM, roteamento de eventos, máquina de estados do run, aprovações em memória,
                    persistência de parciais/transcrição, progresso MC-1, classificação de perda, reservas, órfãos
runtime-store.ts 931 schema v6 + migrações, recuperação pós-queda, retenção, ledger de processos, "trava" por varredura de /proc
provider.ts   186   contrato neutro: capabilities + união fechada de 11 eventos
 ├ codex-adapter.ts 397   App Server JSONL, 1 conexão por VM, versões fixadas
 ├ claude-adapter.ts 585  claude -p stream-json, 1 processo por sessão (máx. 4)
 ├ claude-protocol.ts / claude-process.ts
 └ msb-transport.ts 384   argv fixo, sem shell, env mínimo, limites
local-security.ts 192     sessões em memória, CSRF por época, nonces
process-ledger.ts 143     filhos `msb exec` × /proc (pid + start_ticks)
dashboard.ts / mission-control.ts / catalog.ts   projeções de leitura
transcript.ts / run-progress.ts                  redutores e sanitizadores puros
project-grants.ts / grant-store.ts / reservations.ts / discovery.ts / projects.ts
service.ts    421   instalação e doctor do serviço systemd
public/app.js 1159 + mission.js 221   JS puro, sem build, dois scripts clássicos com escopo global
```

**Modelo de domínio real** [V]: o banco tem três entidades de verdade (sessão, run, aprovação) mais journal e tabelas auxiliares. *Projeto* é uma string. *VM* é um nome (`<provider>-<projeto>`); `vmInstanceId` é sempre `null` (`src/execution.ts:232`), então uma VM recriada é indistinguível da anterior. *Conexão com provider* só existe em memória. *Item* só é persistido para o Claude. Não existem objetivo, frente de trabalho, tarefa, decisão humana ou bloqueio como dados.

**Bancos** [V]: `runtime.sqlite` (v6: `sessions`, `runs`, `journal`, `approvals`, `run_metrics`, `transcript_items`, `child_processes`, `run_progress`), `grants.sqlite`, `cockpit-<modo>.sqlite`. As branches acrescentam `vm-audit.sqlite`, `auth-profiles-<modo>/registry.sqlite` e `autopilot.sqlite`: seis arquivos, três trilhas de auditoria append-only com formatos diferentes.

## 4. Achados

Severidade: **B** bloqueador · **A** alto · **M** médio · **L** baixo. A coluna "Tarefa" aponta para o [TASK-BACKLOG](TASK-BACKLOG.md).

### 4.1 Segurança e fronteiras

| # | Sev. | Achado | Evidência | Consequência | Tarefa |
| --- | --- | --- | --- | --- | --- |
| S1 | **B** se confirmado no Arch [V+I] | **O serviço roda de dentro de uma árvore Git mutável, visível para a VM de desenvolvimento.** A unidade usa `WorkingDirectory=@ROOT@` e `ExecStart=@ROOT@/scripts/cockpit start`; o launcher prefere `$ROOT/tools/runtime/.../bun` e põe esse diretório no `PATH`; o diretório de dados padrão é `<checkout>/data` | `tools/systemd/cockpit.service:14,19`; `scripts/cockpit:8-11,25`; `src/config.ts:45`. Nesta VM, `/workspace/data/runtime-host` existe, foi modificado em 2026-11-10 e **é gravável daqui** [V por `stat`/`test -w`] | Um agente com prompt injetado na VM de desenvolvimento pode editar `scripts/cockpit` ou `src/` e obter execução no host, como o operador, no próximo restart. Pode também ler ou alterar transcrições e grants. Um `git clean -fdx` em `/workspace` apaga o banco, que o Git ignora | SEC-01, HUM-01 |
| S2 | **A** [V lado Cockpit; I semântica dos CLIs] | **A aprovação humana não é um portão completo.** Codex recebe só `approvalPolicy:"on-request"`, sem política de sandbox; Claude recebe `--permission-mode default` sem `--settings` controlado. O Cockpit só detecta depois (`unapproved_execution`), e só no Claude | `src/codex-adapter.ts:214,220`; `src/claude-protocol.ts:71-82`; `src/claude-adapter.ts:485-488` | O agente executa sem perguntar tudo o que a configuração **da VM** permitir, e essa configuração pode ser alterada pelo próprio agente. O operador acredita que aprova cada comando | SEC-03 |
| S3 | **A** [V] | **O cartão de aprovação pode mostrar menos do que será executado, e oferece "Aprovar" sem detalhes.** Comando cortado em 4 096 caracteres, detalhe em 8 KiB com aviso mas botão ativo; `summary` nulo mostra "Detalhes indisponíveis" e mantém "Aprovar"; tipo desconhecido cai em "Aprovar comando"; `file_change` mostra só nomes, sem diff | `src/claude-protocol.ts:216`; `src/claude-adapter.ts:72-75,289`; `public/app.js:407,420,467-469` | Aprovação às cegas ou de conteúdo escondido por preenchimento | SEC-02 |
| S4 | **M** [V] | Sem proteção contra cobrança por API em `develop`: `apiKeySource` é lido e ignorado; nenhum controle do método de autenticação do Codex | `src/claude-protocol.ts:159`; `src/codex-adapter.ts:170-193` | VM com chave de API fatura em silêncio. A branch de perfis protege o Claude, **não o Codex** (P-AUTH6) | SEC-06, AUTH-01 |
| S5 | **M** [V] | Registro de decisões humanas incompleto e mutável: journal sem ator e sem comando; aprovação atualizada no lugar; comando aprovado do Codex nunca persistido; interrupção sem ator; retenção de 180 dias alcança o registro do Claude | `src/runtime-store.ts:674-677,867-880`; `src/execution.ts:323,684` | Depois de um incidente não dá para provar quem aprovou exatamente o quê | SEC-04 |
| S6 | **M** [V] | Checagem de órfão antes de enviar falha **aberta**: erro de leitura do ledger vira "sem órfão" (só o `reconcile` usa `strict`) | `src/process-ledger.ts:114-121`; `src/execution.ts:290,349` | Segundo agente ao lado de um órfão no mesmo projeto | REL-02 |
| S7 | L [V] | Assimetrias de defesa em profundidade: `msb list` herda o ambiente inteiro; argv do Codex sem guarda de VM reservada; `permissionMode` e `kind` ausentes passam; diretórios do `PATH` do serviço só validados por sintaxe; endurecimento systemd mínimo; limite de login não limita | `src/adapter.ts:12-15`; `src/msb-transport.ts:40-44`; `src/claude-adapter.ts:380`; `src/codex-adapter.ts:356`; `src/service.ts:73-94`; `src/local-security.ts:83-88` | superfície residual | SEC-05 |

**Controles sólidos, a preservar** [V]: bind em loopback com Host/Origin/Fetch-Metadata exatos; cookie HttpOnly + prova em cabeçalho + CSRF por época + nonce de uso único; comparação em tempo constante; arquivo de token com `O_NOFOLLOW`, dono e 0600; argv em array e ambiente mínimo em todo `spawn`; prompt por stdin, nunca por argv; IDs validados antes de virar argumento; SQL sempre parametrizado; nenhum `innerHTML` em `public/`; CSP `script-src 'self'`; reservas aditivas em quatro camadas; revogação bloqueada com trabalho vivo; aprovação por CAS versionado, replay idêntico sem segundo envio, handle retirado antes da escrita.

### 4.2 Backend, estado e recuperação

| # | Sev. | Achado | Evidência | Consequência | Tarefa |
| --- | --- | --- | --- | --- | --- |
| B1 | **A** [V caminho; I comportamento do provider] | **`unknown` libera a exclusividade do projeto com o turno possivelmente vivo.** `ACTIVE_RUN_STATUSES` não inclui `unknown`; após erro em `turn/start` depois de `sent`, a entrada ativa é apagada e eventos tardios do turno são descartados; `reconcile` devolve `provider_run_unbound` para sempre | `src/runtime-store.ts:151`; `src/execution.ts:341,503-505,612` | O operador pode iniciar um segundo agente no mesmo projeto enquanto o primeiro ainda escreve: quebra o invariante D4. Aprovações do turno perdido ficam sem resposta | REL-01 |
| B2 | **A** (desempenho) [V] | Escrita SQLite síncrona por evento de provider no único event loop: `touchSession` em **todo** evento, inclusive deltas; sem `journal_mode`, `synchronous` nem `busy_timeout` (padrões do SQLite + `secure_delete`) | `src/execution.ts:621,719,791`; `src/runtime-store.ts:402` | Com dezenas de runs em streaming, centenas de transações duráveis por segundo bloqueiam HTTP, SSE e os outros runs | REL-05 |
| B3 | **M** [V] | Aviso de pedido não suportado do Codex nunca chega ao journal: o `eventId` leva o método (`item/tool/requestUserInput`) e `/` é proibido em IDs; a exceção é engolida pelo laço de eventos | `src/execution.ts:546-550,670`; `src/runtime-store.ts:184-185` | A conversa não mostra por que o agente parou; o teste só confere o dashboard, por isso passa | REL-03 |
| B4 | **M** [V] | Falha no tratamento de um evento é engolida; `#lost` fora de `try`; rejeição não tratada provavelmente derruba o processo [I] | `src/execution.ts:546-550,566-568` | Agente travado aparece como "trabalhando"; uma falha de escrita pode transformar todos os runs em `unknown` | REL-03 |
| B5 | **M** [V] | Uma VM em estado diferente de `Running`/`Stopped` faz a descoberta inteira falhar | `src/parser.ts:3-7` | Com ~30 VMs, uma VM iniciando bloqueia todo envio | REL-04 |
| B6 | **M** [V] | `unknown` é um sumidouro: o `reconcile` do Claude sempre responde `provider_cannot_confirm` após restart e não há saída do operador | `src/execution.ts:354-356`; tabela de transição em `src/runtime-store.ts:890-899` | acúmulo na inbox e nas varreduras do dashboard (L10 do master plan, ainda aberta) | REL-01, MEM-03 |
| B7 | **M** (desempenho) [V] | Dashboard e Mission Control fazem N+1 consultas e são recalculados a cada evento do journal; faltam índices `runs(status)`, `sessions(project_id)` | `src/dashboard.ts:53,117-121`; `src/mission-control.ts:75-88`; `src/runtime-store.ts:565,582`; `public/app.js:1046-1057` | milhares de consultas por atualização; cresce com o histórico | REL-06 |
| B8 | **M** [V] | Recuperação do SSE sem limite e sem checar `closed`; o journal nunca é podado | `src/server.ts:191,209-218` | um cursor antigo varre o journal inteiro de forma síncrona | REL-06 |
| B9 | L [V] | Aprovação marcada como decidida antes da entrega; buffer pré-bind descarta acima de 2 000 em silêncio; erros não classificados viram `internal_error` sem detalhe; `POST /api/sessions` sem idempotência; posse do banco por varredura de `/proc`, não por trava; conexões Codex nunca fechadas por ociosidade | `src/execution.ts:429-455,615`; `src/model.ts:14-16`; `src/server.ts:463-474`; `src/runtime-store.ts:285-346`; `src/execution.ts:517-540` | diagnósticos difíceis; 30 processos `msb exec` permanentes | REL-07 |
| B10 | L [V] | Código morto e cache só de escrita (`run-coordinator.ts`, `SnapshotStore`); `mission-control.ts:75` faz `as unknown as DashboardShape` | — | ruído | STR-01 |

**Pontos fortes, a preservar** [V]: transição de run com CAS em `lifecycle_version` + linha do journal na mesma transação (outbox); `prepared → dispatching` antes do envio e classificação `NOT_SENT`; idempotência por chave com hash e digest HMAC, reconferida dentro da transação; journal durável com cursor separado de eventos ao vivo; filas e parsers limitados que falham fechados; ledger de processos por pid + `start_ticks`; migrações transacionais com impressão digital exata do schema; redutores puros.

### 4.3 Adaptadores e fidelidade aos CLIs

| # | Sev. | Achado | Evidência | Tarefa |
| --- | --- | --- | --- | --- |
| P1 | **A** para o plano [V] | O contrato não tem onde carregar modelo, effort, modo de permissão, comandos nativos, MCP ou fork: `StartSessionInput = {mode:"new"}`, `StartRunInput = {session, prompt}` | `src/provider.ts:59,62` | CTRL-01 |
| P2 | **A** [V mecanismo; I volume] | Limite de stderr do Codex é um **orçamento para a vida da conexão** (64 KiB somados), não uma taxa: um app-server que loga acaba derrubando todos os runs da VM | `src/msb-transport.ts:262-272` | REL-08 |
| P3 | **A** [V] | Pedidos do Codex que o Cockpit não sabe responder (`item/tool/requestUserInput`, permissões, MCP) viram `request.unsupported` e **o turno fica pendurado até interrupção** | `src/codex-adapter.ts:371-376` | REL-08 |
| P4 | **A** [V] | Formas de frame do Claude marcadas `UNVERIFIED` no código, sem nenhum frame real gravado; sem trava de versão além de `major >= 2`; frame novo ou malformado **mata a sessão** | `src/claude-protocol.ts:85,93,127,158,203`; `src/claude-adapter.ts:36,210` | PROV-05 |
| P5 | M [V] | Uso e custo rasos: `total_cost_usd`, `modelUsage`, `cache_creation_input_tokens` (Claude) e `last`, janela de contexto, tokens de raciocínio (Codex) descartados | `src/claude-protocol.ts:222-226`; `src/codex-adapter.ts:377-388` | OBS-02 |
| P6 | M [V] | `TodoWrite` vira item genérico sem o plano; `parent_tool_use_id` nunca lido (subagentes misturados ao turno principal) | `src/claude-protocol.ts:82-88` | MEM-05 |
| P7 | M [V] | Histórico do Codex truncado em 200 turnos / 1 000 itens sem aviso; prazo de 10 s para todo pedido; detalhe de erro RPC descartado | `src/codex-adapter.ts:258,268`; `src/msb-transport.ts:333` | REL-08 |
| P8 | L [V] | Vazamentos no contrato: tipos JSON-RPC no evento neutro; `provider === "codex"` em `src/execution.ts:350`; classificação de argv por provider em `src/process-ledger.ts:47-48`; `cwd:"/workspace"` fixo | — | CTRL-01 |

Recursos nativos **não alcançáveis** hoje [V]: comandos slash, `/compact`, `/clear`, troca de modelo, effort, modo plano, MCP, hooks, fork, anexos. Não há nenhuma integração PTY/terminal. Se o protocolo estruturado de cada CLI os expõe é **desconhecido**: o repositório não exercita nenhum deles (ver PROV-05).

**A preservar** [V]: núcleo dirigido por capabilities, não por nome de provider; registro de adaptadores; versão do Codex fixada com ferramenta de diagnóstico; fakes no limite do adaptador.

### 4.4 Frontend

| # | Sev. | Achado | Evidência | Tarefa |
| --- | --- | --- | --- | --- |
| U1 | **A** [V] | Toda atualização reconstrói os cartões de aprovação: respostas digitadas, seleção e foco se perdem a cada evento de **qualquer** VM; o clique pode cair em outro cartão | `public/app.js:504-510,778`, via `refreshAll` (`:1050`) | SEC-02 |
| U2 | **A** [V] | "Aprovar" disponível com "Detalhes indisponíveis" e para tipo de ação desconhecido | `public/app.js:407,420,469` | SEC-02 |
| U3 | M [V] | Erros de decisão somem na atualização seguinte; nenhum indicador de dado velho quando o stream cai (`#status` congelado); rolagem forçada para o fim; foco perdido no Mission Control; sem rotas, sem botão Voltar, sem link direto | `public/app.js:324,325,417-418,880,1108`; `public/mission.js:47` | UX-01, SEAM-02 |
| U4 | M [V] | Sem atalhos de teclado para aprovar/rejeitar; `aria-live` em regiões inteiras; sem `<main>`/`h1` na aplicação | `public/index.html:61,110` | UX-02 |
| U5 | M [V] | Escala: DOM da conversa sem limite nem virtualização; lista de agentes e grade de projetos sem paginação; cada delta reescreve o nó de texto inteiro | `public/app.js:1083` | UX-03 |
| U6 | M [V] | Acoplamento, não tamanho: cada tela nova exige mexer em `selectVm`, `showProjects`, `refreshAll`, `onLive` e na lista fixa de arquivos em `src/server.ts:36-43`; `public/*.js` fora do `tsconfig` | — | SEAM-01, SEAM-02 |

**Mission Control MC-1 × perguntas do operador** [V]:

| Pergunta | Responde? | Lacuna |
| --- | --- | --- |
| Projetos em andamento | sim | inferido do último run em 24 h; não há objetivo do projeto |
| VMs ligadas | sim | — |
| Agentes trabalhando | sim | só a sessão em foco por VM |
| O que cada um faz agora | parcial | vazio para turnos sem itens |
| Objetivo de cada execução | sim (excerto de 200 caracteres) | runs antigos: "não registrado" |
| O que foi concluído | parcial | só o último run por VM; sem lista nem linha do tempo |
| Bloqueios | sim | sem "ciente": `unknown` e `failed` ficam para sempre |
| O que exige aprovação | sim | problemas U1/U2 |
| Próxima ação | parcial | frase fixa por estado; o plano do agente não é capturado |
| Trabalho parado ou abandonado | **não** | nenhum limiar nem marca |

MC-1 **não inventa** porcentagem, fase, ETA nem custo, e há testes para isso [V]. Esse padrão deve valer para tudo que vier depois.

**A preservar** [V]: renderização só por `textContent` com testes de payload hostil; envio idempotente com chave guardada; SSE por `fetch` com cursor e deduplicação limitada; renovação de sessão só por ação real; linguagem de estados cor + forma; sem build e sem dependências.

### 4.5 Operação, testes e evidência

| # | Sev. | Achado | Evidência | Tarefa |
| --- | --- | --- | --- | --- |
| O1 | **A** [V] | Nenhum comando de backup ou restauração; migração automática, no lugar, sem cópia prévia; código antigo recusa banco novo; o runbook manda "copiar `data/`" | `docs/runbook.md:61-65`; `src/runtime-store.ts:359-400` | DATA-01, DATA-02 |
| O2 | **A** [V] | Nenhum procedimento de upgrade do próprio Cockpit; restart marca runs em voo como `unknown` e revoga sessões, sem checagem prévia | `docs/runbook.md` | DATA-03 |
| O3 | **A** [V] | Sem CI e sem gate confiável: dois testes intermitentes conhecidos seguem em `develop` (a correção de um deles existe só em `feat/auth-profiles-p0`, `9b35c56`) | `tests/frontend.test.ts:754-755`; `docs/f2-prova-provider-real.md:75,184,295` | FND-03, FND-04 |
| O4 | **A** [V] | Aceite no Arch incompleto: `f1-accept real-readonly` nunca rodou lá; MC-1 e Codex 0.167 ao vivo sem registro | `docs/evidence/` | HUM-01 |
| O5 | **A** [V] | Master plan e README desatualizados: F4/MC-1 integrado e não registrado; ADR-0004 ausente do plano; D8 ainda "requer decisão" embora implementada; "278/283 testes"; README diz que a F1 está em branch; `docs/mission-control-mc1.md` diz "não integrado" | `docs/master-plan.md:56,113,134`; `README.md:7,16` | FND-05 |
| O6 | M [V] | `docs/artifact.sha256` muda em 27 de 94 commits e é o único conflito em todo merge testado; lê a árvore de trabalho, não o Git | `src/artifact.ts:9-17` | FND-03 |
| O7 | M [V] | `/api/health` é só vivacidade; sem retenção de logs configurada; o journal nunca é podado | `src/server.ts:286` | OBS-01, REL-06 |
| O8 | M [V] | Migrações testadas só com banco sintético; sem teste de carga, concorrência prolongada ou histórico longo | `tests/m0b-runtime.test.ts:138-142` | DATA-04, REL-06 |
| O9 | L [V] | Sem `CLAUDE.md`/`AGENTS.md`; 18 worktrees; mais de 50 documentos no nível superior de `docs/` (198 arquivos rastreados com as evidências), com sete prefixos; arquivos soltos na raiz | — | FND-01, HUM-05 |

Inventário de testes [V/M]: 53 arquivos, ~11 200 linhas, 532 testes; unitários com fakes, integração HTTP em processo, UI em happy-dom, adversariais, guardas estáticas, processos reais (Linux), systemd e `msb` simulados. A disciplina de saída (`0 PASS / 1 FAIL / 2 NOT_VERIFIED`) é consistente.

## 5. Branches não integradas

### 5.1 `feat/auth-profiles-p0` (`e2f3a87`, +4 907 linhas)

- **O que entrega** [V]: registro de perfis em SQLite próprio; portão de autenticação que envolve os adaptadores (uma linha em `execution.ts`); launcher POSIX na VM; auditoria somente leitura para o Arch; CLI `auth-profiles`. Corrige de fato o incidente de `/root/.codex` (reproduzido). **Sem tela.**
- **Lacunas** [V]: Codex com chave de API **não é bloqueado** (P-AUTH6, condição para habilitar); dois comportamentos ativos mesmo com a flag desligada (`provider_launch_failed` e leitura de stderr com espera de 200 ms); correções A1–A16 sem segunda revisão; refresh simultâneo do token ChatGPT por duas VMs sobre virtiofs não verificado; `claude auth status` não valida o token; acoplamento por `WeakMap`.
- **Veredito da própria branch**: GO para integrar desligada e para a auditoria somente leitura; NO-GO para habilitar.

### 5.2 `feat/vm-manager` (`d375b55`, +3 505 linhas)

- **O que entrega** [V]: plano emitido pelo servidor, de uso único, com frase de confirmação; trava exclusiva por VM; bloqueios por run ativo, aprovação pendente, órfão e sessão externa; arquivo de vínculo ratificado pelo operador com SHA-256 dos launchers; lista de permissão de subcomandos `msb` (`start`, `stop`, `remove`); auditoria append-only; `vm-cli-audit` somente leitura.
- **Lacunas** [V]: launchers reais e sintaxe de `msb start/stop/remove` **nunca lidos**; criação não interativa provavelmente inexistente; não entra em `SERVICE_ENV_KEYS`, então não funciona sob systemd; exceção nova na guarda estática de `process.kill`; comando que deixa daemon na sessão mantém a VM travada até restart.
- **Excesso** [I]: 14 contratos e 25 códigos de erro; análise estática de launchers; `restart` composto. O valor central é proteção de VM reservada + trava + auditoria.

### 5.3 `feat/autopilot-1` (`44e61b2`, +6 522 linhas)

- **O que é** [V]: motor local de orquestração (objetivo → plano → delegação → verificação → reparo → HOLD), 2 588 linhas de produção, banco próprio, 19 motivos de HOLD, governador de recursos de 139 linhas.
- **Por que não integrar como está** [V]: contradiz o escopo vigente (P-AP1 aberta); nenhum provider real; verificação entre VMs supõe que o verificador enxerga a árvore do executor; correções da segunda rodada sem revisão; **não é um escalonador** (sem histerese, sem reserva, sem dados por VM, sem limite de provider, sem tokens, sem worktrees; D4 limita o paralelismo a um por projeto).
- **O que vale independentemente de quem orquestra** [I]: envio/busca/adoção/reconciliação/interrupção idempotentes; fila de HOLD com catálogo de decisões e trilha; observação de comandos como evidência; `sample()` de recursos. Cerca de 1 100 linhas. O resto é política de orquestração (≈1 100 linhas) ou especulação (≈200).

### 5.4 Integração [V por `git merge-tree`]

| Merge | Resultado |
| --- | --- |
| `develop` + auth-profiles | limpo |
| `develop` + vm-manager | conflito só em `docs/artifact.sha256` |
| `develop` + autopilot | limpo |
| vm-manager + auth-profiles | conflito só em `docs/artifact.sha256` |

Arquivos que as duas primeiras alteram ao mesmo tempo: `README.md`, `public/app.js`, `scripts/cockpit`, `src/config.ts`, `src/execution.ts`, `src/index.ts`, `src/server.ts`. Conflitos **semânticos** prováveis [I]: três mecanismos de acoplamento ao servidor; dois guardas "recusar com trabalho vivo" independentes (`vmActivity`/`lockVm` × rebind), que podem se intercalar; criar VM não vincula perfil e excluir VM deixa vínculo órfão; três noções de "estado da VM".

## 6. Dívida técnica e complexidade acidental

| Item | Custo hoje | Tratamento |
| --- | --- | --- |
| `ExecutionService` com sete responsabilidades em 822 linhas | toda funcionalidade toca o mesmo arquivo | extrair só o que as tarefas REL exigirem (pool de conexões, registro de aprovações); sem refatoração preventiva |
| Três mecanismos de extensão do servidor (opção, `WeakMap`, `attach…`) | conflito a cada branch | SEAM-01 |
| Lista fixa de arquivos públicos em `server.ts` | idem | SEAM-01 |
| Seis bancos, três trilhas de auditoria | backup e auditoria fragmentados | DATA-01 cobre todos; SEC-04 unifica o registro de decisões |
| Três flags independentes, só parte em `SERVICE_ENV_KEYS` | recurso que não liga sob systemd | INT-03 |
| ~2 100 linhas de runners de homologação em `src/` | inflam o manifesto e o typecheck | STR-01 (baixa prioridade) |
| Manifesto de artefato versionado por branch | commit e conflito recorrentes | FND-03 (modo de tarefa do gate) |
| Documentação: mais de 50 documentos de fase, plano único desatualizado | ninguém sabe o estado sem auditar | FND-05; os documentos de `docs/architecture/` passam a ser a entrada |
| Regras do operador fora do repositório | cada agente novo começa sem elas | FND-01 |

## 7. Desempenho e limites atuais

- **Medido** [M]: suíte 155 s com carga concorrente de leitura; VM de desenvolvimento com 4 vCPU e 3,9 GiB, sem swap e sem PSI.
- **Limites fixos no código** [V]: 4 processos Claude por VM; fila de entrada do Codex 1 024; 8 aprovações pendentes; 2 000 eventos pré-bind; transcrição 2 000 itens por sessão, 50 000 no total, 180 dias; prompt 1 000 000 caracteres (Codex) × 64 KiB (Claude); turno Claude 2 h.
- **Não medido**: capacidade do host Arch, memória por VM, comportamento com 30 VMs, tamanho real do journal. Coleta em HUM-01 e OBS-01; nenhuma estimativa é apresentada aqui.
- **Onde vai doer primeiro** [I, a confirmar com REL-06]: escrita por evento (B2) e N+1 das projeções (B7), ambos crescendo com o número de runs simultâneos e com o histórico.

## 8. O que não deve ser refeito

Núcleo de execução e idempotência · máquina de estados com journal transacional · contrato de provider por capabilities · transporte `msb` · segurança HTTP local · ledger de processos · descoberta e grants de projeto · MC-1 e a regra "só dado com fonte" · serviço systemd e doctor · `f1-accept` (hermético e real somente leitura) · checks Chromium por CDP sem dependência · fakes de provider · templates de brief/handoff da skill.

## 9. O que está superdimensionado

- **Motor do Autopilot** como recurso do Cockpit (pertence ao orquestrador; §5.3).
- **`vm-cli-audit`** como analisador estático de launchers: uma leitura do operador mais um arquivo de vínculo resolvem.
- **Tabelas `released` e `session_profiles`** dos perfis: úteis, mas adiáveis até existir uso real com duas contas.
- **Documentos de fase** com 300–570 linhas cada: o custo de mantê-los corretos já superou o benefício (O5).
- **Painel de CPU/RAM por VM** se depender de recurso que o `msb` não oferece: começar pelo host.

## 10. Pendências que só o Arch resolve

Todas somente leitura. A1 a A6 em uma sessão só no host (HUM-01, roteiro em [MASTER-EXECUTION-PLAN §6](MASTER-EXECUTION-PLAN.md)); a parte de VM de A4 e A8 em HUM-01b, que precisa de autorização própria; A7 em HUM-03:

| # | Pergunta | Decide |
| --- | --- | --- |
| A1 | De qual diretório o serviço instalado roda e onde está o diretório de dados? Esse diretório é montado em alguma VM? | severidade de S1 |
| A2 | `f1-accept real-readonly` no checkout de instalação | fecha O4 |
| A3 | `vm-cli-audit`: verbos reais dos launchers, `msb start/stop/remove`, criação sem TTY | vínculo do VM Manager |
| A4 | `tools/host/auth-audit.sh`: nível 1 (host) em HUM-01; nível 2 (uma leitura dentro da VM) em HUM-01b | montagem dos perfis, método de autenticação por VM (S4) |
| A5 | Capacidade: `nproc`, memória, PSI, cgroup do serviço, processo de VMM por VM (nome, RSS) | regra de capacidade; viabilidade de métricas por VM |
| A6 | `msb --version`, `msb --help`, vocabulário de estados de `msb list` | B5 |
| A7 | Matar `msb exec` mata o CLI dentro da VM? | B1; só com VM de teste e autorização (HUM-03) |
| A8 | Configuração de sandbox do Codex e `settings.json` do Claude nas VMs (só nomes de chaves, sem valores) | S2 |
