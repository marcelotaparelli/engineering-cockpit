# Engineering Cockpit — Mission Control multiagente (planejamento)

**Data:** 2026-11-09 · **Autor:** Fable (Principal Architect, Product Designer, Tech Lead) · **Branch:** `docs/mission-control` (a partir de `develop` `1a214d6`) · **Estado:** proposta para decisão. **Nada foi implementado.**
**Relação com o master plan v2:** não altera fase aprovada. Esta proposta é a forma concreta da **F4 "Visão operacional"** e pede uma decisão (P-MC1, §G) sobre a linha "demo Mission Control" da tabela DESCARTAR.
**Relação com o VM Manager** (`feat/vm-manager`): não conflita. A tela "VMs & Recursos" é o painel do VM Manager com uma faixa de carga do host; nada aqui toca os arquivos daquele branch.

## 0. Resumo executivo

O Cockpit já tem o que importa para supervisionar: estado de cada execução com máquina de estados conservadora, aprovações, bloqueios, órfãos, journal durável com cursor, histórico sanitizado e contadores de confiabilidade. O que falta não é dado, é **arrumação**: hoje tudo isso só aparece por VM, numa coluna estreita, e só se sabe o que um agente faz abrindo a conversa.

Três lacunas de dado impedem a pergunta central ("o que cada agente está fazendo?") de ser respondida sem abrir a conversa:
1. **O objetivo** (o prompt do operador) não é consultável fora do histórico. Para o Codex, nem é persistido no Cockpit.
2. **A atividade corrente** (o último item em andamento: comando, ferramenta, arquivo) existe só em memória e no stream ao vivo.
3. **Não há "próximo passo declarado pelo agente"** em nenhum provider, e não há plano para o Claude Code: o Cockpit não captura o `TodoWrite`.

Tudo o mais que a visão de produto pede e **não existe** é dito aqui como indisponível, sem substituto inventado: CPU/RAM por VM (o `msb list` 0.6.8 não informa), percentuais, ETA, custo.

**Recomendação:** MVP "Mission Control v1" em três incrementos pequenos, o primeiro (MC-1) só com dados já existentes mais dois campos aditivos, implementável em branch isolada em ~2 dias, com testes de navegador. Ele realiza a F4 do master plan.

---

## A. Diagnóstico da UX atual e suas lacunas

### A.1 O que existe (develop `1a214d6`)

Uma tela de três painéis (`public/index.html`, `app.js`, `style.css`):

| Painel | Conteúdo | Fonte |
| --- | --- | --- |
| **Agentes** (esquerda, 240–300 px) | VMs agrupadas por projeto; ponto + chip de estado; "VM ligada · há 3 min"; próximo passo **do operador** | `GET /api/dashboard` (`vms[]`, `counts`) |
| **Sessão** (centro) | Tela inicial = seletor de projetos (autorizar, escolher Claude Code ou Codex). Ao abrir um agente: cabeçalho, seletor de sessões, run bar, conversa com stream, aprovações inline, compositor | `/api/catalog`, `/api/sessions/:id`, `/history`, SSE `/api/events` |
| **Precisa de você** (direita, 280–360 px) | Aprovações (comando, arquivos, ferramenta, pergunta), agentes travados, execuções não confirmadas ou falhas, processos órfãos, execuções fora do acesso | `/api/dashboard` (`attention[]`) |

Em ≤ 900 px os painéis viram abas. O dashboard é recarregado a cada evento do journal (debounce de 250 ms) e no "Atualizar"; a sessão HTTP só se renova com input real do operador.

### A.2 O que já responde às perguntas da visão de produto

| Pergunta | Hoje | Onde |
| --- | --- | --- |
| Quais VMs estão ligadas | sim, por VM, na coluna de agentes | `vms[].vm_state` |
| Quais agentes estão trabalhando | sim, chip `Trabalhando` e contagem no topo da coluna | `state`, `counts.working` |
| Quais execuções estão bloqueadas ou esperando decisão | sim, bem resolvido | `attention[]` |
| Última atividade confirmada | parcialmente: "há N min" é a última **observação** da sessão ou do run, não o último item | `last_activity` |
| Erros | sim, mas só como cartões individuais; `reliability` existe na API e não é exibido | `attention`, `reliability` |

### A.3 Lacunas de experiência

| # | Lacuna | Consequência |
| --- | --- | --- |
| U1 | **A unidade de navegação é a VM, não o trabalho.** A coluna lista `codex-alpha`, `claude-alpha`, e para saber o que cada um faz é preciso clicar e ler a conversa | Com 3+ projetos ativos, o operador abre e fecha conversas o tempo todo. É exatamente a dor relatada |
| U2 | **Nenhum lugar mostra o objetivo.** O prompt só aparece dentro da conversa | Dois agentes "Trabalhando" são indistinguíveis sem abrir |
| U3 | **Nenhum lugar mostra a etapa.** O stream mostra "Raciocinando…", "Bash: npm test" só na conversa aberta | O operador não sabe se o agente está lendo, editando ou rodando testes |
| U4 | **Não há lista de execuções entre projetos.** Runs só são listados por sessão, 50 por vez | "O que terminou hoje?" não tem resposta |
| U5 | **Não há linha do tempo.** O journal tem cursor e replay por projeto, mas só alimenta o stream da sessão | Reconstituir "o que aconteceu enquanto eu almoçava" é impossível sem abrir cada sessão |
| U6 | **A coluna de agentes mistura inventário e trabalho.** VM parada, VM reservada, sem suporte e agente ocioso disputam espaço com agentes ativos | Ruído: a lista cresce com o número de VMs, não com o trabalho |
| U7 | **O seletor de projetos é a tela inicial**, mesmo para quem já tem 5 sessões ativas | O primeiro clique do dia é sempre o mesmo |
| U8 | **Recursos:** nada; `reliability` não exibido | Nenhum sinal de saúde do sistema |
| U9 | **Mobile:** funcional, mas a aba "Agentes" mostra o mesmo que o desktop, sem priorizar o que precisa de ação | Em 390 px a visão geral não cabe |

### A.4 Lacunas de dado (fonte da verdade ausente)

| # | Dado | Situação exata no código |
| --- | --- | --- |
| D1 | **Objetivo da execução** | O prompt é gravado como `user_message` em `transcript_items` **só para providers com `history: "cockpit"`** (Claude). Para o Codex, o prompt não fica no Cockpit (`execution.ts`, `startRun`: `if (this.#persistsHistory(...))`). Não há coluna consultável em `runs` |
| D2 | **Atividade corrente** | Itens `in_progress` vivem no stream (`run.item`, phase `started`) e, para o Claude, em `transcript_items` com `complete=0`. Não há "último item" por run consultável sem ler o transcript |
| D3 | **Plano / etapas do agente** | Codex: item `plan` existe (`codex-adapter.ts:87`) e é persistido? Não: para o Codex o histórico é do provider (`history: "paged"`), nada fica no Cockpit. Claude: `TodoWrite` chega como `tool` com `tool: "TodoWrite"` e **sem conteúdo** (`toolItem` só extrai `description|pattern|url|path|file_path|query`; a lista `todos` é descartada). `ExitPlanMode`/`EnterPlanMode` idem |
| D4 | **Próximo passo declarado pelo agente** | Não existe em nenhum provider como evento estruturado. O `next_step` do dashboard é o **do operador** (texto fixo por estado) |
| D5 | **Resultado / entregas** | Derivável: última `agent_message` de um run `completed`; arquivos de `file_change`; comandos e `exitCode`. Nada agregado. Diff do repositório exigiria `msb exec` na VM (fora do MVP: comando dentro da VM só com decisão explícita) |
| D6 | **CPU, RAM, disco por VM** | `msb list` 0.6.8 devolve só `created_at, image, name, status` (parser estrito). Não verificado se `msb inspect`/`stats` existem (auditoria do VM Manager, `docs/vm-manager.md` §2). Carga do **host** (`/proc/loadavg`, `/proc/meminfo`) é lível sem custo, mas não é "por VM" |
| D7 | **Subagentes** | Claude: `Task` chega como `tool` com `text` = `description` (há hint). Sem vínculo pai/filho (`parent_tool_use_id` não é lido). Codex: nenhum evento de subagente mapeado |
| D8 | **Worktrees / paralelismo no mesmo projeto** | Modelo atual: **um writer por projeto** (`project_busy`, D4 do master plan). As VMs montam `projects/<projeto>`; worktrees do host (`/worktrees/…`) não são projetos descobertos e não têm VM |
| D9 | **Tokens** | Claude: por run (`usage: "run"`); Codex: acumulado por sessão (`session_cumulative`). Nunca custo |
| D10 | **Duração** | `durationMs` só para runs terminais, por relógio do host |
| D11 | **Erros** | Classe fechada `ProviderErrorClass`, `run.error` no journal, `reliability` (12 contadores do processo, zerados a cada reinício) |

---

## B. Arquitetura de informação e wireframes

### B.1 Princípio

**A unidade de supervisão é a execução (run) dentro de um projeto, não a VM.** VMs e processos são infraestrutura: aparecem quando impedem ou ameaçam o trabalho (parada, órfão, travada), e numa tela própria para gestão.

Regras de desenho herdadas e não negociáveis:
- Nenhum número sem fonte. Estado "não medido" tem representação própria (`—` com rótulo), distinta de zero.
- Incerteza ≠ falha: `unknown` continua vermelho tracejado, nunca vira sucesso nem falha.
- Nada na interface renova a sessão HTTP, inicia turno, conecta a provider ou consome quota. Mission Control lê **só** o `RuntimeStore` e o cache de descoberta.
- Conteúdo de ferramentas nunca aparece: só nomes, comandos (já sanitizados), caminhos e status.
- Autorização por projeto, reservas e revogação valem em toda tela: cada agregado é filtrado por `security.allows`.

### B.2 Navegação proposta

```
┌ Topbar ────────────────────────────────────────────────────────────────────────┐
│ [lockup]  MISSION CONTROL · EXECUÇÕES · PROJETOS · VMs & RECURSOS · ATIVIDADE  │ AO VIVO · ⏱ sessão · Sair
└────────────────────────────────────────────────────────────────────────────────┘
```

| Área | Pergunta que responde | Conteúdo | Dados | Fase |
| --- | --- | --- | --- | --- |
| **Mission Control** (inicial) | O que está acontecendo agora e onde eu entro? | Faixa "Precisa de você" (contagem + cartões compactos); grade de **cartões de projeto**, cada um com seus agentes ativos: objetivo, etapa, última atividade, estado; tiles de saúde | `/api/dashboard` + 2 campos novos | MC-1 |
| **Execuções** | O que rodou, terminou, falhou, está incerto? | Tabela entre projetos com filtro por estado/projeto/provider/período; linha = run (objetivo, estado, duração, tokens, motivo) | nova rota `/api/runs` (paginada) | MC-2 |
| **Projetos** | Qual projeto/agente eu abro? | O seletor atual (autorizar, Claude Code/Codex) | existente | — |
| **VMs & Recursos** | O que está ligado, travado, órfão? | Painel do VM Manager (branch própria) + tile de carga do host + órfãos | VM Manager + nova rota `/api/host-load` | MC-3 / VM Manager |
| **Atividade & Histórico** | O que aconteceu enquanto eu não olhava? | Linha do tempo entre projetos a partir do journal (eventos duráveis, nunca conteúdo) | `replayForProjects` já existe; nova rota paginada `/api/activity` | MC-2 |
| **Sessão** (drill-in, não é aba) | Conversa, aprovar, interromper, enviar | a tela atual, aberta a partir de qualquer cartão | existente | — |

"Precisa de você" deixa de ser um painel lateral permanente e vira a **primeira faixa** do Mission Control, mais um contador na topbar visível em todas as áreas. Em desktop largo (≥ 1440 px) ela pode continuar como coluna direita opcional.

### B.3 Wireframe — Mission Control (desktop 1440)

```
/ PRECISA DE VOCÊ  3                                                     [Atualizar] VMs observadas há 4 s
┌──────────────────────────────┬──────────────────────────────┬──────────────────────────────┐
│ ◇ APROVAR COMANDO  há 40 s   │ ■ TRAVADO  há 6 min          │ ◌ NÃO CONFIRMADO  há 1 h     │
│ alpha · codex   npm publish… │ beta · claude  pediu método  │ gamma · codex  queda do      │
│ [Aprovar] [Rejeitar] [Abrir] │ não suportado  [Abrir e int.]│ transporte  [Reconciliar]    │
└──────────────────────────────┴──────────────────────────────┴──────────────────────────────┘

/ PROJETOS EM TRABALHO   2 executando · 1 aguardando · 1 travado · 4 concluídos hoje
┌─ alpha ───────────────────────────────────────┐ ┌─ beta ────────────────────────────────────────┐
│ ▶ codex-alpha      EXECUTANDO       há 12 s   │ │ ■ claude-beta       TRAVADO          há 6 min │
│ Objetivo  "Migrar auth para sessões deslizan…"│ │ Objetivo  "Escrever testes do parser de…"     │
│ Etapa     Bash: bun test tests/local-se…      │ │ Etapa     — (pediu método não suportado)      │
│ Última    file_change src/local-security.ts   │ │ Última    agent_message (há 6 min)            │
│ Run       2 arquivos · 4 comandos · 18 min    │ │ Run       0 arquivos · 1 comando · 6 min      │
│ Tokens    12 340 in · 2 115 out (run)         │ │ Tokens    — não medido nesta sessão           │
│ ○ claude-alpha     OCIOSO   última há 2 h     │ │ ○ codex-beta        VM PARADA                 │
│ [Abrir sessão]                 [Interromper]  │ │ [Abrir e interromper]                         │
└───────────────────────────────────────────────┘ └───────────────────────────────────────────────┘
┌─ gamma ───────────────────────────────────────┐ ┌─ cockpit-vm-test ─────────────────────────────┐
│ ◌ codex-gamma   NÃO CONFIRMADO   há 1 h       │ │ ● claude-cockpit-vm-test  CONCLUÍDO  há 20 min│
│ Objetivo  "Atualizar dependências e rodar…"   │ │ Objetivo  "Gerar fixture do msb list 0.6.8"   │
│ Motivo    transport_lost → VM parada? não     │ │ Resultado  "Fixture gravada em fixtures/msb…" │
│ [Reconciliar]  [Abrir sessão]                 │ │ Entregou   1 arquivo · 3 comandos · 4 min     │
└───────────────────────────────────────────────┘ └───────────────────────────────────────────────┘

/ SAÚDE DO SISTEMA (desde 09:12, reinício do Cockpit)
┌ Execuções ───┐ ┌ Não confirmadas ┐ ┌ Órfãos ──┐ ┌ Conexões ──┐ ┌ Host ───────────────────┐ ┌ Descoberta ─────┐
│ 14 despach.  │ │ 1 (reconciliar) │ │ 0        │ │ 2 providers│ │ load 1,8 · mem 61 %     │ │ 6 VMs · 2 fora  │
│ 0 falhas env.│ │ dispatch unconf.│ │          │ │ 3 sessões  │ │ (host, não por VM)      │ │ dos grants      │
└──────────────┘ └─────────────────┘ └──────────┘ └────────────┘ └─────────────────────────┘ └─────────────────┘
```

Regras do cartão de projeto:
- Ordenação: projetos com algo que precisa de ação primeiro; depois executando; depois concluídos recentes; projetos só com agentes ociosos ficam **recolhidos** numa linha ("3 projetos ociosos").
- Agente = VM com sessão. Uma VM sem sessão aparece em uma linha compacta ("○ claude-alpha · ocioso"); uma VM parada/ausente **não** aparece aqui (fica em VMs & Recursos), salvo se tiver sessão com run incerto.
- "Etapa" = último item `in_progress` do run (comando, ferramenta com hint, arquivo). Se não houver, "—".
- "Última" = último item concluído e sua idade. Nunca "há N s" de polling.
- "Resultado" (só run `completed`) = primeiros 160 caracteres da última `agent_message`, já sanitizada.
- "Entregou" = contagem de `file_change` e `command` do run. Nunca diff, nunca "percentual".

### B.4 Wireframe — Execuções

```
/ EXECUÇÕES     [Estado ▾ todos] [Projeto ▾ todos] [Provider ▾] [Período ▾ hoje]          42 execuções
┌────┬──────────────┬────────────┬──────────────────────────────────┬──────────┬──────────────┬────────────┐
│    │ Projeto·VM   │ Estado     │ Objetivo                         │ Duração  │ Tokens       │ Motivo     │
├────┼──────────────┼────────────┼──────────────────────────────────┼──────────┼──────────────┼────────────┤
│ ▶  │ alpha·codex  │ EXECUTANDO │ Migrar auth para sessões desli…  │ 18 min…  │ 12 340/2 115 │            │
│ ●  │ test·claude  │ CONCLUÍDO  │ Gerar fixture do msb list 0.6.8  │ 4 min    │ 8 102/940    │            │
│ ◌  │ gamma·codex  │ NÃO CONF.  │ Atualizar dependências e rodar…  │ —        │ — (sessão)   │ transport… │
│ ■  │ beta·claude  │ FALHOU     │ Corrigir flaky do session badge  │ 2 min    │ 3 001/120    │ usage_limit│
└────┴──────────────┴────────────┴──────────────────────────────────┴──────────┴──────────────┴────────────┘
Clique na linha → Sessão, posicionada no run.
```

### B.5 Wireframe — Atividade & Histórico

```
/ ATIVIDADE                      [Projeto ▾ todos] [Tipo ▾ todos]       mais antigos ↓  (cursor do journal)
11:42:08  alpha   ◇ aprovação pedida      comando  (codex-alpha, run 7f3a…)                   [Abrir]
11:41:50  alpha   ▶ execução iniciada                                                          
11:40:12  beta    ■ agente travado        request.unsupported  item/turn/…                     [Abrir]
11:35:00  gamma   ◌ não confirmado        transport_lost                                       [Reconciliar]
11:30:44  test    ● execução concluída    4 min                                                 
10:58:03  —       ⚠ órfão detectado       pid 4242 codex_app_server (projeto reservado)
```

Só eventos do journal (`run.*`, `approval.*`, `operation.notice`, `run.recovery_unknown`) e do ledger. Sem texto de mensagens.

### B.6 Mobile (390 px)

A aba inicial é **Mission Control**, reduzida a uma lista vertical: faixa "Precisa de você" (cartões compactos, ação principal em botão de 36 px), depois um cartão por agente **ativo** (objetivo em 2 linhas, etapa, estado), depois "N projetos ociosos" recolhido. Saúde do sistema vira uma linha de chips. Execuções e Atividade são listas com os mesmos filtros em `select`. A Sessão abre em tela cheia com botão "Voltar". Cabeçalho em duas linhas como na v1.1.

### B.7 Identidade visual

Sem token novo. Cartões de projeto = `.catalog-item` (gradiente navy, borda de aço, realce no topo). Faixa "Precisa de você" = `.card` com borda lateral âmbar/vermelha. Tiles de saúde = painel com `--surface-console` para o número e rótulo em `--font-display` caixa alta ("/ EXECUÇÕES"). Formas de estado iguais às da v1.1 (▶ ◇ ● ■ ◌ tracejado). Chip "não medido" = `s-idle` com texto `—`. Tabela de execuções em `--mono` nas colunas numéricas. Dark-only, sem gauge, sem barra de progresso: **não há percentual honesto para mostrar**.

---

## C. Contratos de dados e eventos

### C.1 Taxonomia de estados (§7 da missão)

Seis coisas diferentes, hoje misturadas na palavra "estado":

| Entidade | Estados | Fonte | Periodicidade | Observação |
| --- | --- | --- | --- | --- |
| **VM** | `running` · `stopped` · `unknown` · `absent` (nome esperado sem registro) · `orphaned` (VM sem diretório do projeto) | `msb list --format json` via `Discovery` | cache 3 s para exibição; `refresh()` autoritativo em decisões | `absent` e `orphaned` são do Cockpit, não do MSB |
| **Processo** | filho rastreado · **órfão** (sobreviveu a um Cockpit morto) · externo (`msb exec` de terminal; só no VM Manager) · lifecycle (VM Manager) | `ProcessLedger` × `/proc` | re-sondado a cada leitura | só o operador encerra |
| **Agente** (VM com sessão) | `working` · `blocked` · `awaiting_approval` · `completed` · `failed` · `interrupted` · `unknown` · `idle` · `offline` · `unsupported` | derivado do **último run** da sessão em foco (`dashboard.ts`, `agentState`) | a cada dashboard | é uma projeção, não um estado armazenado |
| **Sessão** | Cockpit: `created_at`, `last_observed_at`; provider: `active` · `idle` · `unknown` (só Codex lista) | `sessions` + `listSessions` do provider | sob demanda | **listar sessões do Codex conecta ao provider**: proibido em telas de visão geral |
| **Execução (run)** | `prepared` → `dispatching` → `running` ⇄ `awaiting_approval` → `completed` · `failed` · `interrupted` · `unknown` | `runs.status` + `reason_code` + journal | durável, versão por `lifecycle_version` | `unknown` é terminal até evidência |
| **Tarefa / objetivo** | **não modelado**. Proposta: objetivo = o prompt do run (excerto). Objetivos de vários runs = F6 | — | — | ver C.3 |

### C.2 Vocabulário de representação (§8 da missão)

| Conceito | Representação proposta | Disponível hoje | Honestidade |
| --- | --- | --- | --- |
| **Objetivo** | `runs.objective_excerpt`: primeira linha ou 200 caracteres do prompt, **redigidos** (`redactSecrets`) | parcial (D1) | é o pedido do operador, não a interpretação do agente |
| **Plano** | Codex: item `plan` (texto). Claude: lista de `TodoWrite` (`todos[].content, status`) capturada no adapter como item `plan` com texto estruturado | **não** (D3) | só quando o agente emite; ausência = "sem plano declarado" |
| **Fase / etapa** | último item `in_progress` do run: `kind` + `tool` + hint/comando/arquivo | parcial (D2) | é "o que o agente está fazendo agora", não "fase N de M" |
| **Próximo passo** | **do operador**: `next_step` atual. **Do agente**: não existe; só se o plano (acima) tiver item `pending` após um `in_progress`: "próximo do plano: …" | parcial | nunca inventado |
| **Resultado** | última `agent_message` completa de run `completed` (excerto de 160 chars) + contagens | derivável (D5) | o Cockpit não lê o repositório |
| **Eventos** | journal (duráveis) + ledger; nunca deltas | sim | — |

### C.3 Contratos: disponível × a implementar

**Disponível hoje, sem mudança de backend** (`GET /api/dashboard`): `vms[]` (estado, `runnable`, `unsupported`, `next_step`, `session_id`, `run_id`, `last_activity`, `sessions`), `sessions[]` (≤ 100, `latest_run` com status/motivo/datas), `attention[]`, `counts`, `reliability`, `discovery` (contagens), `cursor`. `GET /api/runs/:id` dá métricas (tokens com `tokenScope`, `durationMs`). `GET /api/sessions/:id/history` dá itens (Claude: sem contato com o provider; **Codex: conecta ao provider**).

**A implementar** (tudo aditivo, schema v6 do runtime, compatível com a F4 que já previa `acknowledged_at`):

| Contrato | Forma | Fonte de verdade | Atualização | Dados indisponíveis |
| --- | --- | --- | --- | --- |
| `runs.objective_excerpt TEXT NULL` | 200 chars, redigidos, gravado em `beginRun` para **todo** provider | prompt do operador | 1× por run | runs anteriores à migração: `null` → "objetivo não registrado" |
| `run_progress` (tabela): `run_id PK, last_item_kind, last_item_tool, last_item_hint (≤160, redigido), last_item_status, last_item_at, items_total, commands, file_changes, files (JSON ≤ 50 caminhos), result_excerpt (≤160), updated_at` | mantida por `ExecutionService.#onEvent` em `run.item` e no fim do run; escrita a cada item concluído e a cada 1 s para `in_progress` (mesmo ritmo das parciais) | eventos do provider já observados | por evento, com coalescência | run sem item: linha ausente → "—" |
| Item `plan` para o Claude Code | `claude-adapter.toolItem`: se `name === "TodoWrite"`, item `kind: "plan"`, `text` = `todos` renderizados como `[x]/[ ]/[~] conteúdo` (≤ 8 KiB) | `TodoWrite` do CLI | quando o agente emite | agentes que não usam todo: "sem plano declarado" |
| `GET /api/mission-control` | `{ attention, projects: [{ name, agents: [{ vm_name, provider, vm_state, state, session_id, run: { run_id, status, reason_code, objective_excerpt, started_at, ended_at, progress, metrics } }], idle_agents }], health: { reliability, since, connections, sessions, host: HostLoad|null, discovery } }` | `RuntimeStore` + `Discovery.cached()` + `ExecutionService` (leitura) | a cada journal/`live.status` (já há SSE) + manual | `host: null` quando `/proc` não lível |
| `GET /api/runs?status=&project=&provider=&since=&before=&limit=` | página de `runView` + `objective_excerpt` + `progress`, entre projetos autorizados | `runs` ⋈ `sessions` | sob demanda | — |
| `GET /api/activity?project=&type=&before=&limit=` | página de `ProjectJournalRecord` (já existe `replayForProjects`) + órfãos atuais | journal | sob demanda, cursor | journal sem payload de conteúdo por desenho |
| `GET /api/host-load` | `{ loadavg_1m, loadavg_5m, cpus, mem_total_mib, mem_available_mib, observed_at, scope: "host" }` | `/proc/loadavg`, `/proc/meminfo`, `os.cpus().length` | a cada dashboard, ≤ 1×/5 s | **nunca por VM**; se o host não expuser, `null` |
| Live `kind: "progress"` no hub (opcional) | `{ run_id, last_item_kind, tool, hint }` | mesmo evento acima | transitório | o cartão só muda a "Etapa"; o journal segue sendo a verdade |

**Não implementável agora, e dito como tal:** CPU/RAM/disco por VM (depende da auditoria `vm-cli-audit` do VM Manager: se `msb inspect`/`stats` existir e for somente leitura, vira item da fase MC-3); percentual de progresso; ETA; custo; próximo passo declarado pelo agente fora do plano; diff do repositório (exigiria comando na VM).

### C.4 Regras de custo e segurança dos contratos

- `GET /api/mission-control` nunca chama `#ensure`, `listThreads` nem `history` de provider. Só `RuntimeStore`, `Discovery.cached()` e leituras em memória do `ExecutionService`.
- Nenhuma rota nova renova a sessão: `touch` continua só em `/api/auth/session` com `x-session-activity: user`.
- Todo excerto passa por `redactSecrets` e pelos limites do `TRANSCRIPT_LIMITS`; `run_progress.files` guarda caminhos, nunca conteúdo; `hint` segue a regra do `toolItem` (descrição, padrão, URL, caminho).
- Filtro por `security.allows(principal, project)` em cada agregado; projetos reservados ou revogados aparecem só como hoje (`run_outside_access`, órfãos sem conteúdo).
- Reconciliação continua manual e conservadora: o Mission Control oferece o botão, nunca reconcilia sozinho.

---

## D. Comparação com padrões de mercado

| Referência | O que ensina | O que o Cockpit adota | O que não adota (e por quê) |
| --- | --- | --- | --- |
| **Codex App** (lista de threads com estado, revisão de diff) | lista única de "conversas com estado" entre projetos; diff como entrega | Execuções como lista entre projetos | diff: exigiria ler o repositório na VM |
| **Conductor** (workspaces paralelos por agente, cartões "needs you") | cartão por agente com objetivo e "precisa de você"; paralelismo por worktree | cartão de projeto/agente com objetivo e etapa; faixa de atenção | worktrees por agente: o modelo é um writer por projeto (D8); ver §E |
| **Claude Code** (todo list, plan mode, subagentes) | o plano do agente é a melhor "etapa" disponível | capturar `TodoWrite` como `plan`; `Task` com descrição como subatividade | árvore de subagentes: `parent_tool_use_id` não é lido; MC-3 |
| **Linear** (triage inbox, status-first, saved views, teclado) | inbox com ação inline; listas ordenadas por estado; filtros persistentes | "Precisa de você" como faixa; Execuções com filtros | multiusuário, atribuição: fora do escopo |
| **Temporal** (workflow history, pending activities, visibility) | o histórico de eventos é a verdade; "pending activities" visíveis; estados determinísticos | Atividade a partir do journal; `awaiting_approval`/órfãos como "pendentes"; `unknown` como estado honesto | retries automáticos: proibido (D3 do master plan) |
| **Observabilidade** (golden signals, RED, "no data") | separar "zero" de "sem dado"; janela temporal explícita | tiles com `since` do reinício; `—` para não medido | SLO, alertas, séries históricas: F4 só exibe o que existe |

---

## E. Supervisão de subagentes e trabalho paralelo

**Subagentes (Claude `Task`).** Hoje: um item `tool` com `tool: "Task"` e `text` = descrição. Proposta em dois passos: (1) MC-1 mostra "Subtarefa: <descrição>" como etapa quando é o item em andamento; (2) MC-3 lê `parent_tool_use_id` no `claude-protocol` e grava `run_progress.subtasks` (contagem e descrições ≤ 5), exibindo "2 subagentes em andamento". Nunca as mensagens internas dos subagentes (o CLI não as expõe no stream-json principal e o Cockpit não as pediria).

**Codex.** Sem evento de subagente mapeado; nada a mostrar. "Sem subtarefas observáveis" no cartão.

**Worktrees e paralelismo.** Hoje, **um writer por projeto** (lock cooperativo, D4). Dois agentes no mesmo projeto não rodam ao mesmo tempo, e isso é uma garantia de segurança, não um limite técnico casual. Introduzir worktrees exige: (a) descobrir worktrees como alvos (`projects/<projeto>@<worktree>`), (b) VMs que montem o worktree, portanto o **VM Manager** criar VMs por worktree, (c) lock por worktree em vez de por projeto, (d) atribuir runs a worktrees. É uma mudança de modelo (kickoff: "worktrees poderão ser introduzidas posteriormente"). **Recomendação:** não entra no Mission Control; vira proposta própria após o VM Manager homologado (decisão P-MC3). O Mission Control já deixa a UI pronta: o cartão de projeto comporta N agentes, e a "Etapa" independe de onde o agente trabalha.

---

## F. Priorização e roadmap

### F.1 Priorização (valor × complexidade × risco)

| Item | Valor | Complexidade | Risco | Decisão |
| --- | --- | --- | --- | --- |
| Tela Mission Control com cartões de projeto (dados existentes) | alto | baixa (front) | baixo | **MC-1** |
| `objective_excerpt` em `runs` (schema v6 aditivo) | alto | baixa | baixo (migração aditiva; v5→v6 como v4→v5) | **MC-1** |
| `run_progress` (etapa, última atividade, contagens, resultado) | alto | média (`#onEvent`, coalescência) | médio: escrita por item; mitigar com coalescência de 1 s como as parciais | **MC-1** |
| Tiles de saúde (`reliability`, conexões, descoberta) | médio | baixa | baixo | **MC-1** (é a F4) |
| "Precisa de você" como faixa + contador na topbar | alto | baixa | baixo | **MC-1** |
| Execuções (`/api/runs` paginada) | alto | média | baixo | **MC-2** |
| Atividade (`/api/activity` do journal) | médio | baixa (replay existe) | baixo | **MC-2** |
| `plan` do Claude via `TodoWrite` | médio | baixa | baixo (texto redigido, limite) | **MC-2** |
| Ciência de `unknown` (`acknowledged_at`, F4) | médio | baixa | baixo | **MC-2** |
| Host load | baixo-médio | baixa | baixo; rótulo "host" obrigatório | **MC-3** |
| Subagentes (`parent_tool_use_id`) | médio | média | baixo | **MC-3** |
| Recursos por VM | médio | desconhecida (depende do `msb`) | médio | **após auditoria do VM Manager** |
| Worktrees | alto a longo prazo | alta (modelo) | alto | **proposta própria (P-MC3)** |
| Percentual, ETA, custo, diff | — | — | inventar dado | **nunca / fora** |

### F.2 Roadmap incremental

**MC-1 — Visão geral (≈ 2 dias).** Branch `feat/mission-control-1`.
- Backend: `runs.objective_excerpt`, tabela `run_progress`, `GET /api/mission-control`; `beginRun` grava o excerto; `#onEvent` mantém o progresso; fim de run grava `result_excerpt`.
- Front: nova área inicial; cartões de projeto; faixa "Precisa de você"; tiles de saúde; topbar com navegação; sessão como drill-in; mobile em lista.
- Aceite (Chromium, mock, `scripts/mission-control-visual-check.ts`):
  1. ao entrar, a tela inicial é Mission Control, sem nenhuma chamada a `/api/vms/:id/threads` nem `/history`;
  2. um agente em execução mostra objetivo (o prompt enviado), etapa (último item em andamento) e última atividade, sem abrir a conversa;
  3. uma aprovação pendente aparece na faixa e é decidida dali com `expected_version`;
  4. run `unknown` aparece tracejado com "Reconciliar"; nada é reenviado;
  5. projeto revogado some dos cartões e permanece em "execução fora do acesso";
  6. nenhum `x-session-activity: user` é enviado por polling, SSE ou atualização dos cartões;
  7. tiles mostram `—` para tokens não medidos e `since` do reinício;
  8. 390 px: faixa de atenção primeiro, agentes ativos depois, ociosos recolhidos;
  9. suíte completa verde; `artifact --check` PASS; migração v5→v6 testada em banco existente e recusada por código anterior (como hoje).

**MC-2 — Execuções e Atividade (≈ 2 dias).** `/api/runs`, `/api/activity`, `plan` do Claude, `acknowledged_at`. Aceite: filtros por estado/projeto; linha abre a sessão no run; linha do tempo paginada pelo cursor do journal sem texto de mensagem; `TodoWrite` vira plano com itens `[x]/[ ]`; "ciente" tira o `unknown` da faixa sem mudar seu estado.

**MC-3 — Saúde e subagentes (≈ 1,5 dia).** `/api/host-load` rotulado "host"; subagentes com contagem; recursos por VM **só se** a auditoria do VM Manager mostrar fonte somente leitura.

Homologação no Arch por fase: MC-1 um dia de uso com ≥ 2 projetos e providers reais (mesmo critério da V1 §8.1), sem prompt adicional além do uso normal; registro em `docs/evidence/mission-control-arch.md` com o que foi executado versus atestado.

### F.3 Primeiro incremento implementável (MC-1): escopo de arquivos

| Arquivo | Mudança |
| --- | --- |
| `src/runtime-store.ts` | schema v6 aditivo: `ALTER TABLE runs ADD COLUMN objective_excerpt`; `CREATE TABLE run_progress`; `beginRun` aceita `objectiveExcerpt`; `upsertProgress`, `progress(runId)`, `listRunsForProjects` |
| `src/execution.ts` | `startRun` passa o excerto; `#onEvent` (`run.item`) e `#finish` mantêm `run_progress` com coalescência; `activeSummary()` em memória para etapa ao vivo |
| `src/mission-control.ts` (novo) | `buildMissionControl({ store, execution, principal, security, snapshot, discoveryError })` puro, testável sem HTTP |
| `src/server.ts` | rota `GET /api/mission-control` (GET, sem query, autenticada; filtro por grants) |
| `public/index.html`, `app.js`, `style.css` | navegação por áreas, tela Mission Control, faixa de atenção, tiles; sessão como drill-in; sem token novo |
| `tests/mission-control.test.ts`, `tests/mission-control-http.test.ts`, `tests/frontend.test.ts` (+ casos), `scripts/mission-control-visual-check.ts` | unitário do agregado, HTTP com fakes, happy-dom, Chromium |
| `docs/mission-control.md` (este) + `docs/evidence/mission-control-mock-<data>/` | evidência de simulação |

Fora do MC-1: qualquer chamada a provider, qualquer mudança no VM Manager, qualquer métrica nova de provider.

---

## G. Alinhamento com o master plan

| Ponto | Situação |
| --- | --- |
| §2 Escopo | Mantido: nenhuma orquestração, nenhum custo faturado, nenhum GitLab/OTel. Mission Control só reorganiza e persiste o que o Cockpit já observa |
| §4 Decisões | D3 (`unknown` terminal, nada reenviado) e D4 (um writer por projeto) preservadas e reforçadas; D6 (persistência sanitizada) estendida com dois campos de mesma natureza |
| §7 F3 CI | prioridade inalterada; MC-1 deve nascer com a suíte verde e não substitui a F3 |
| §7 F4 "Visão operacional" | **MC-1 + MC-2 são a F4**: tiles de `reliability`, tokens por projeto a partir de `run_metrics`, "ciente" em `unknown` (schema v6 aditivo `acknowledged_at`), tudo previsto lá. A diferença é a tela inicial por projeto e os dois campos (`objective_excerpt`, `run_progress`) |
| §7 DESCARTAR "demo Mission Control" | A linha descartou gauges, pipelines, builds e recursos **inventados** (design system, "O que não foi feito"). Esta proposta não traz nenhum desses: nenhum número sem fonte. **P-MC1:** ratificar que "Mission Control" aqui é o nome da tela inicial da F4, e registrar no histórico do plano, sem alterar fases |
| §8 Critérios V1 | Ajudam o critério 1 (dia inteiro sem terminal) e o 2 (contadores conferidos pela tela) |
| F6 (objetivos longos) | Objetivo = run. Objetivo de vários runs fica na F6, como planejado |
| VM Manager (ADR-0005) | "VMs & Recursos" é o painel do VM Manager; nenhum arquivo em comum alterado antes do merge dele |
| Personal OS (`docs/strategy/`) | sem relação; o Cockpit continua produtor de memória, não casca |

**Decisões pedidas ao Tech Lead:**
- **P-MC1** — Mission Control como tela inicial da F4 (ratificação da leitura da linha DESCARTAR).
- **P-MC2** — aprovar o schema v6 aditivo com `objective_excerpt` e `run_progress` (persistência de excertos redigidos do prompt para **todos** os providers, inclusive Codex, hoje só Claude).
- **P-MC3** — worktrees/paralelismo no mesmo projeto como proposta própria, depois do VM Manager.
- **P-MC4** — ordem: MC-1 antes ou depois da F3 (CI). Recomendação: F3 primeiro se couber em meio dia; senão MC-1 com a F3 em paralelo, como o plano já previa para F1.

---

## Anexo — inventário auditado de eventos e metadados

| Camada | Item | Campos relevantes |
| --- | --- | --- |
| `msb list` (0.6.8) | VM | `name, status(Running|Stopped), image, created_at` |
| `Discovery` | snapshot | `projects[], vms[]{vm_name, provider, project, state, orphaned}, observed_at, ignored{not_agent_vm, invalid_project_name}` |
| `ProviderEvent` | `session.connected/resumed`, `run.started`, `run.status_changed{status, errorClass}`, `run.output_delta{itemId, delta}`, `run.item{phase, item}`, `approval.requested{summary}`, `approval.resolved`, `usage.updated{tokens}`, `run.error{code, willRetry, errorClass}`, `request.unsupported{method}`, `session.lost{reason}` | união fechada |
| `ActivityItem` | `kind(user_message|agent_message|command|file_change|reasoning|plan|tool|approval|other), status, text, command, exitCode, files, tool, notice` | Claude: `plan` nunca emitido; Codex: `plan` emitido, não persistido |
| `RuntimeStore` v5 | `sessions`, `runs{status, lifecycle_version, reason_code, created/started/ended_at, provider_run_id}`, `journal{type, payload}`, `approvals{action_type, status, version}`, `run_metrics{tokens, token_scope}`, `transcript_items{kind, status, complete, body_json}` (Claude), `child_processes` | journal replay por projeto e cursor |
| `JournalType` | `run.prepared, run.dispatching, run.started, run.status_changed, run.recovery_unknown, operation.notice, approval.requested, approval.resolved, run.error` | sem conteúdo |
| `ExecutionService` | `reliability()` (12 contadores), `orphanProcesses()`, `blockedRequests(run)`, `capabilities(provider)`, `projectBusy`, conexões/sessões vivas (`vmActivity` no VM Manager) | memória do processo |
| `LocalSecurity` | grants, reservas, `allows`, `visible` | por principal |
| Claude `result` | `inputTokens, outputTokens, cachedInputTokens, permissionDenials, errorClass` | `permissionDenials` só contado, não persistido |
