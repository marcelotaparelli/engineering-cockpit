# Engineering Cockpit — Plano mestre de execução (v3.1)

**Data:** 2026-11-17 (revisão 2) · **Base:** `develop` `6cdab84` (532 testes, typecheck limpo, medidos na auditoria) · **Estado:** direção aprovada para planejamento, com as condições de [DECISIONS §0](DECISIONS.md); a ordem da primeira onda aguarda aprovação final; nenhuma tarefa iniciada
**Substitui, quando aprovado:** o roteiro das §7–§14 de `docs/master-plan.md` v2.0.3. O registro D1–D10 e o histórico daquele documento permanecem.
**Documentos irmãos:** [ARCHITECTURE-AUDIT](ARCHITECTURE-AUDIT.md) · [TARGET-ARCHITECTURE](TARGET-ARCHITECTURE.md) · [MULTI-AGENT-EXECUTION](MULTI-AGENT-EXECUTION.md) · [TASK-BACKLOG](TASK-BACKLOG.md) · [DECISIONS](DECISIONS.md) · [FIRST-WAVE](FIRST-WAVE.md)

## 1. Objetivo e definição de pronto

**Objetivo:** um Cockpit que o operador usa todo dia para coordenar dezenas de agentes em várias VMs, que não perde dados nem contexto, em que nada executa sem que ele saiba, e que diz, por frente de trabalho, onde tudo parou.

**Pronto (V2 do produto)** quando, com evidência arquivada:

1. o serviço roda de uma release imutável, com dados fora de qualquer árvore montada em VM, com backup verificado e restauração ensaiada;
2. nenhuma aprovação pode ser dada sem ver exatamente o que será executado, e o que roda sem pedir é definido pelo Cockpit;
3. depois de uma queda, nenhum segundo agente começa num projeto com trabalho possivelmente vivo;
4. o Mission Control responde às dez perguntas do operador só com dados que têm fonte, incluindo trabalho parado e próxima ação;
5. depois de uma semana sem abrir, cada frente mostra objetivo, último resultado, decisões, bloqueios e próximo passo, mesmo que a VM tenha sido recriada ou a conta trocada;
6. VMs são iniciadas, paradas e excluídas pelo Cockpit com confirmação, e contas são perfis reutilizáveis que não se misturam;
7. nenhum envio sai com chave de API, ou com método de autenticação indeterminado, sem escolha explícita e registrada do operador;
8. os critérios da V1 que ficaram abertos (dia inteiro de uso, aceite real somente leitura) estão registrados.

## 2. Correspondência entre o roteiro antigo e o novo

| Antigo | Situação real em `6cdab84` | Destino no plano novo |
| --- | --- | --- |
| **F0** fechar o ciclo | concluída | — |
| **F1** operar todo dia | integrada (`611f44a`); faltam o aceite real somente leitura no Arch e o registro do dia de uso | HUM-01 (Onda 1), HUM-07 (Onda 4) |
| **F2** prova com provider real | concluída tecnicamente (`1ea3806`); órfão real não verificado; P2 e P3 abertas | DA-11 + REL-01 (Onda 2); HUM-03, HUM-08 |
| **F3** CI | **não iniciada**; os testes intermitentes que ela trataria seguem em `develop` | Onda 0: FND-03, FND-04 |
| **F4** visão operacional | MC-1 integrado; `acknowledged_at` e L10 não feitos; schema v6 ficou diferente do texto do plano | Onda 2 (REL-01: "ciente"/abandonar) e Onda 4 (MC-02, MEM-*) |
| MC-2, MC-3 (`docs/mission-control.md`) | planejados | Onda 4 (MC-02, MEM-05) e Onda 6 (OBS-*) |
| **F5** OpenCode | sem branch | Onda 8, adiado (DH-15) |
| **F6** objetivos longos / execução supervisionada | virou `feat/autopilot-1`, não integrada | Onda 7: só plano de controle e admissão (DA-07, DA-08) |
| Descoberta de projetos (ADR-0004) | integrada, fora do plano | registrada em FND-05 |
| VM Manager MVP (ADR-0005) | branch, simulação | integrar desligado na Onda 3; habilitar na Onda 5 |
| Perfis de autenticação P0 (ADR-0006) | branch, simulação, sem tela | integrar desligado na Onda 2; habilitar na Onda 5 |
| Autopilot A1/A2 (ADR-0007) | branch, simulação | não integrar; extrair núcleo na Onda 7 |
| Personal OS + Shared Brain | proposta | Onda 8; a exportação de frentes (MEM-07) é a ponte |
| "DESCARTAR" (painel de seis instrumentos, handoff entre providers, multiusuário, acesso remoto) | vigente | continua descartado |

## 3. Ondas

A ordem segue as prioridades pedidas: segurança e dados → bloqueadores → uso diário → visibilidade → VMs e contas → experiência → paralelismo → otimizações. Cada onda termina num **lote** homologável; o operador move `develop` uma vez por lote.

**Ondas são temas; a execução anda por lotes.** A primeira onda de execução é o **Lote 0**, detalhado em [FIRST-WAVE](FIRST-WAVE.md): dez tarefas tiradas das Ondas 0 e 1, escolhidas para não modificar nenhum arquivo que o serviço carrega. O restante das Ondas 0, 1 e 2 forma o Lote A.

Legenda de modelo: **F** Fable · **O** Opus · **S** Sonnet · **H** Haiku. Rótulo máximo de evidência no ambiente de desenvolvimento conforme [MULTI-AGENT-EXECUTION §10](MULTI-AGENT-EXECUTION.md).

### Onda 0 — Fundação do processo

| | |
| --- | --- |
| **Objetivo** | tornar o trabalho paralelo seguro: regras no repositório, gate confiável, manifesto sem conflito, medição |
| **Valor para o operador** | para de repetir as regras em cada brief; "passou" volta a significar algo; merges deixam de conflitar por um arquivo gerado |
| **Funcionalidades** | `CLAUDE.md`/`AGENTS.md` com propriedade de arquivos e proibição de API paga; gate local em fila única, com modo de tarefa (manifesto só na integração) e medição de duração e memória; correção dos dois testes intermitentes; registro de tokens no handoff; plano e README coerentes |
| **Tarefas** | FND-01, FND-03, FND-04 (Lote 0) · FND-05, HUM-05 (depois). FND-02, FND-06 e ORCH-00 foram absorvidas ([DECISIONS §0.3](DECISIONS.md)) |
| **Dependências** | DH-02 (aprovada com restrições) |
| **Módulos afetados** | `scripts/`, `tests/`, `src/artifact.ts`, docs. Nenhum código de produto em runtime |
| **Riscos** | baixo. O único é mexer no gate e mascarar falha real: a correção de intermitência precisa provar a causa |
| **Responsáveis** | H (docs, portar correção) · S (gate, manifesto, teste do relógio) · F (revisão) |
| **Testes** | G1–G4; o gate roda 5 vezes seguidas sem falha |
| **Evidência de conclusão** | 5 execuções verdes arquivadas; `merge-tree` das três branches sem conflito de manifesto |
| **GO / NO-GO** | GO: 5/5 verdes e nenhuma tarefa aberta tocando `docs/artifact.sha256`. NO-GO: qualquer falha sem causa explicada |
| **Integração** | lote 0, sem restart do serviço (nenhum caminho de runtime muda) |
| **Paralelização** | total: arquivos disjuntos; nenhuma tarefa toca `scripts/cockpit` (o atalho `gate` fica para o Lote A) |

### Onda 1 — Segurança e preservação de dados

| | |
| --- | --- |
| **Objetivo** | fechar a fronteira host/VM do próprio Cockpit; tornar impossível aprovar às cegas; ter backup antes de qualquer mudança de schema |
| **Valor** | um agente comprometido na VM de desenvolvimento deixa de alcançar o host; dados deixam de depender de um `cp` lembrado |
| **Funcionalidades** | procedimento verificável e execução da auditoria somente leitura no Arch (host); `backup`/`restore` verificados; instalação por release imutável e dados fora do repositório; cópia automática antes de migrar; `service upgrade`; cartão de aprovação fail-closed (interface e servidor); **guarda de cobrança** no núcleo; revisão semântica das três branches; contrato contra os CLIs reais sem quota |
| **Tarefas** | **Lote 0:** OPS-01, DATA-01a, DATA-01b, INT-01a, INT-02a, ORCH-01a, PROV-05 · **Lote A:** SEC-01a, SEC-01b, SEC-02a, SEC-02b, SEC-06a, SEC-06b, DATA-02, DATA-03, DATA-04 · **Humanas:** HUM-01, HUM-01b, HUM-04 |
| **Dependências** | DH-03, DH-05, DH-11 (aprovadas); SEC-01a depende da evidência A1; SEC-06a depende de PROV-05 e INT-01a; DATA-02 e DATA-03 dependem de DATA-01b |
| **Módulos** | `src/service.ts`, `src/config.ts`, `scripts/cockpit`, `tools/systemd/`, `src/backup.ts` (novo), `src/runtime-store.ts`, `public/app.js`, `src/execution.ts`, adaptadores |
| **Riscos** | **alto**: mudar onde ficam os dados de produção. Mitigação: a migração é feita pelo operador, com o serviço parado, depois de um backup verificado, com volta documentada |
| **Responsáveis** | O (desenhos SEC-01a, DATA-01a, SEC-06a; revisões das branches; revisão crítica) · S high (implementação) · S (SEC-02a, OPS-01, PROV-05) · operador (HUM-01, HUM-01b, HUM-04) |
| **Testes** | G0–G9; adversarial em SEC-01 (raiz gravável, symlink, `PATH` plantado) e SEC-02 (entrada truncada, caracteres invisíveis, tipo desconhecido); restauração ensaiada em processo real |
| **Evidência** | JSON de HUM-01 em `docs/evidence/`; relatório de restauração; `doctor` recusando raiz compartilhada em teste |
| **GO / NO-GO** | GO: restauração conferida por `integrity_check` e contagem de linhas; nenhum caminho de aprovação sem detalhe; nenhum envio com chave de API sem escolha registrada. NO-GO: qualquer `NOT_VERIFIED` em backup/restauração; migração da instalação sem HUM-01 arquivada e volta ensaiada |
| **Integração** | Lote 0 (sem restart) e Lote A (junto com a Onda 2; exige restart, só depois de backup) |
| **Paralelização** | Lote 0: [FIRST-WAVE §8](FIRST-WAVE.md). Lote A: SEC-01a, SEC-06a, SEC-02a, DATA-04 e MEM-01 em paralelo; DATA-02/03 depois de DATA-01b; SEC-02b entra na fila de `execution.ts` |

### Onda 2 — Bloqueadores operacionais e confiabilidade

| | |
| --- | --- |
| **Objetivo** | o Cockpit não mente sobre o estado e não trava com muitas VMs |
| **Valor** | depois de uma queda, o projeto fica protegido; um agente parado aparece como parado; uma VM em transição não derruba as outras; streaming de dezenas de agentes não congela a tela |
| **Funcionalidades** | `unknown` bloqueia, "ciente" e `abandoned` só com evidência de término (schema v7; desenho em REL-01a); checagem de órfão fail-closed; falha de evento visível; descoberta tolerante por VM; perfis integrados **desligados**; transporte Codex robusto; WAL e escrita coalescida; projeções sem N+1; recuperação de SSE limitada |
| **Tarefas** | INT-01, REL-01a, REL-01 … REL-08 |
| **Dependências** | DATA-01b/02 (toda mudança de schema); INT-01a (INT-01); INT-02a e REL-01a (REL-01); REL-08 depois de INT-01; REL-06 depois de REL-01 |
| **Módulos** | `src/execution.ts` (fila única), `src/runtime-store.ts`, `src/parser.ts`, `src/msb-transport.ts`, `src/codex-adapter.ts`, `src/dashboard.ts`, `src/mission-control.ts`, `src/server.ts` |
| **Riscos** | **alto**: máquina de estados e schema. Mitigação: desenho por Opus antes do código, teste que falha antes da correção, revisão delta |
| **Responsáveis** | O (desenho de REL-01 e REL-05; revisão) · S high · Integrador (INT-01) |
| **Testes** | G0–G9; novos: `turn/start` que estoura o prazo, tempestade de deltas, 30 VMs com uma em estado desconhecido, journal de 100 mil linhas |
| **Evidência** | antes/depois medido para REL-05 e REL-06 (consultas e `fsync` por atualização) |
| **GO / NO-GO** | GO: nenhum teste do invariante "um escritor" falha; medição mostra redução. NO-GO: qualquer caminho em que `unknown` vire outro estado, ou libere o projeto, sem evidência de término |
| **Integração** | lote A. Schema v7 → backup obrigatório antes do primeiro start |
| **Paralelização** | **limitada**: REL-01 → REL-02 → REL-03 → SEC-02b compartilham `execution.ts` e vão em série. Em paralelo a essa fila: REL-04, REL-08 (depois de INT-01), REL-06 (depois de REL-01) |

### Onda 3 — Integração do existente e costura

| | |
| --- | --- |
| **Objetivo** | trazer o VM Manager para a linha principal, unificar guarda, flags e registro de decisões, e criar a costura que tira os arquivos quentes do caminho |
| **Valor** | fim das branches longas; cada funcionalidade nova passa a ser um arquivo novo |
| **Funcionalidades** | VM Manager integrado **desligado**; guarda única de mudança de VM; `COCKPIT_FEATURES`; criar/excluir VM ligados ao vínculo de perfil; política de aprovação enviada pelo Cockpit; registro único de decisões; defesa em profundidade; `CockpitModule`; registro de telas, rotas por hash, `core.js` |
| **Tarefas** | INT-02, INT-03, SEC-03, SEC-04, SEC-05, SEAM-01, SEAM-02, STR-01 |
| **Dependências** | Onda 2 (REL-01 muda `projectBusy`, que o VM Manager usa); INT-02a; PROV-05 e, para a prova real, HUM-01b (SEC-03) |
| **Módulos** | todos os arquivos quentes, uma vez, em sequência |
| **Riscos** | médio-alto: conflito semântico entre os dois guardas; regressão de autenticação ao refatorar rotas |
| **Responsáveis** | Integrador S high + revisão O (INT-02, INT-03) · O desenho / S implementação (SEAM-01, SEC-04) · S (SEAM-02, SEC-05) · H (STR-01) |
| **Testes** | G0–G8; suíte das branches na árvore integrada; teste de que toda rota de módulo passa pela mesma autenticação, CSRF e nonce; checks Chromium de todas as telas |
| **Evidência** | contagem de testes da árvore integrada; `git diff --stat` mostrando telas novas sem tocar `app.js` |
| **GO / NO-GO** | GO: as flags desligadas não mudam nenhum comportamento observável (teste de equivalência). NO-GO: rota de módulo alcançável sem CSRF |
| **Integração** | lote B |
| **Paralelização** | baixa por desenho: é a onda que serializa para liberar as seguintes. SEC-05 e STR-01 correm ao lado |

### Onda 4 — Visibilidade e continuidade

| | |
| --- | --- |
| **Objetivo** | memória operacional e Mission Control completo |
| **Valor** | o maior ganho operacional do plano: abrir depois de uma semana e saber onde cada frente parou |
| **Funcionalidades** | frentes de trabalho, notas (decisão, bloqueio, próxima ação, marco, evidência), plano relatado pelo agente, lista de execuções e linha do tempo, todas as sessões ativas, "sem eventos há X", bloco de contexto para sessão nova, histórico observado do Codex guardado no Cockpit, exportação |
| **Tarefas** | MEM-01 … MEM-07, MC-02, HUM-07 |
| **Dependências** | SEAM-01/02; DATA-01/02 (schema v8); MEM-01 (contrato) pode começar na Onda 1 |
| **Módulos** | módulo novo `memory`; `src/runtime-store.ts` (migração v8); adaptadores (MEM-05, MEM-06) |
| **Riscos** | médio: inventar estado. Mitigação: teste que prova que nenhum campo aparece sem fonte |
| **Responsáveis** | O (MEM-01) · S (demais) · H (docs) |
| **Testes** | G0–G9; recriação de VM e troca de perfil simuladas com contexto idêntico byte a byte; check Chromium das telas novas |
| **Evidência** | capturas 390/768/1024/1440; relatório do dia de uso (HUM-07) |
| **GO / NO-GO** | GO: as dez perguntas respondidas com fonte. NO-GO: qualquer porcentagem, fase ou estimativa calculada |
| **Integração** | lote B |
| **Paralelização** | alta depois do contrato: MEM-02, MEM-05, MEM-06 e MC-02 têm arquivos disjuntos |

### Onda 5 — VMs e contas em produção

| | |
| --- | --- |
| **Objetivo** | sair de "validado em simulação" para "habilitado" |
| **Valor** | parar de abrir terminal para ligar VM e fazer login; contas pessoal e profissional sem mistura |
| **Funcionalidades** | arquivo de vínculo real; ajustes do que a auditoria do Arch revelar; cobrança por perfil com recusa; instalação do launcher nas VMs; telas de VMs e de contas |
| **Tarefas** | VM-01, VM-02, VM-03, AUTH-01, AUTH-02, AUTH-03, HUM-02, HUM-03, HUM-06 |
| **Dependências** | HUM-01; Onda 3; DH-10, DH-12, DH-14 |
| **Módulos** | módulos `vm-manager` e `accounts`; `tools/guest`, `tools/host` |
| **Riscos** | **alto**: operações destrutivas reais e credenciais reais. Mitigação: instância isolada em outra porta, VM descartável, nunca a 8787 antes do `PASS` |
| **Responsáveis** | O (AUTH-01, revisão de VM-02) · S · operador (homologações e habilitação) |
| **Testes** | G0–G8 + **G11 e G12** |
| **Evidência** | JSON das homologações H1–H7 e do VM Manager em `docs/evidence/` |
| **GO / NO-GO** | GO: tudo `PASS` com artefato. NO-GO: qualquer `NOT_VERIFIED` em exclusão de VM, mistura de conta ou cobrança |
| **Integração** | lote C; habilitação é ato do operador (HUM-06) |
| **Paralelização** | AUTH-01, VM-03 e AUTH-03 em paralelo; VM-01/AUTH-02 esperam HUM-01 |

### Onda 6 — Experiência do operador e controle nativo

| | |
| --- | --- |
| **Objetivo** | operar dezenas de agentes com conforto e alcançar os recursos nativos dos CLIs |
| **Funcionalidades** | contrato de provider v2; modelo e effort por sessão/turno; `/compact` e `/clear` como ações; indicador de dado velho, rolagem, foco, erros persistentes; teclado e acessibilidade; escala da conversa; módulo Recursos (host e, se viável, por VM); uso, custo informado e janela de contexto; spike de terminal se aprovado |
| **Tarefas** | CTRL-01 … CTRL-04, UX-01 … UX-03, OBS-01 … OBS-03, HUM-08 |
| **Dependências** | PROV-05 (o que cada protocolo expõe), SEAM-02, HUM-01 (A5 para OBS-03), DH-06 |
| **Riscos** | médio: recurso nativo que só existe em TUI; frame do Claude diferente do suposto |
| **Responsáveis** | O (CTRL-01) · S · H (rótulos, docs) |
| **Testes** | G0–G7, G10; **G12** para modelo/effort e aprovação real com frames gravados |
| **GO / NO-GO** | GO por recurso: só entra na tela o que passou em G10 e G12 |
| **Paralelização** | alta: CTRL, UX e OBS são três frentes independentes |

### Onda 7 — Paralelismo e automação

| | |
| --- | --- |
| **Objetivo** | plano de controle com contrato e admissão por capacidade |
| **Funcionalidades** | `control-plane.v1` (envio idempotente, fila de decisões, evidência, capacidade); admissão com histerese e reserva; um escritor por worktree; tela de capacidade |
| **Tarefas** | ORCH-01 … ORCH-04 |
| **Dependências** | Ondas 2 e 3; OBS-01; DH-07, DH-08; **um consumidor real** (sem ele, a onda não abre) |
| **Riscos** | médio: virar orquestrador por acidente. Mitigação: o contrato não tem prioridade nem grafo |
| **Responsáveis** | O (contrato, admissão) · S |
| **GO / NO-GO** | GO: o operador consegue, só pela API, fazer o que faz pela tela, e nada além |

### Onda 8 — Otimizações avançadas (sem compromisso)

Poda do journal com resumo, reconciliação do Claude por transcrição (REL-09), OpenCode, consumo da exportação por um Shared Brain, terminal se o spike justificar. Cada item só entra com evidência de uso real.

## 4. Caminho crítico

Há dois caminhos críticos. O que decide o prazo é o **humano**.

```mermaid
flowchart LR
  subgraph HUMANO["Caminho crítico humano (Arch e decisões)"]
    AP["Aprovação final da primeira onda"] --> H1["HUM-01<br/>Arch somente leitura, só host"]
    H1 --> H4["HUM-04<br/>migrar instalação"]
    H1 --> H1b["HUM-01b<br/>uma leitura por VM (DH-16)"]
    H1 --> VM1["VM-01 · AUTH-02<br/>vínculo e montagem reais"]
    VM1 --> H23["HUM-02 · HUM-03<br/>homologação isolada"]
    H23 --> H6["HUM-06<br/>habilitar"]
  end
  subgraph CODIGO["Caminho crítico de código"]
    O1["OPS-01"] --> D1["DATA-01a/b<br/>backup"] --> D2["DATA-02"] --> R1["REL-01<br/>schema v7"]
    I1a["INT-01a"] --> I1["INT-01<br/>perfis off"] --> S6["SEC-06b<br/>guarda de cobrança"]
    I2a["INT-02a"] --> R1a["REL-01a"] --> R1
    R1 --> I2["INT-02<br/>VM Manager off"] --> I3["INT-03<br/>guarda e flags"]
    I1 --> I2
    I3 --> S1["SEAM-01"] --> S2["SEAM-02"] --> T["telas:<br/>MEM-02 · VM-03 · AUTH-03 · MC-02"]
  end
  AP --> O1
  AP --> I1a
  AP --> I2a
  O1 --> H1
  H1 -.->|"A1"| SEC1["SEC-01a/b"]
  SEC1 --> H4
  D1 --> H4
  H4 -.->|"Lote A"| R1
  I3 --> VM1
  T --> H23
```

- **Código:** `DATA-01a/b → DATA-02 → REL-01 → INT-02 → INT-03 → SEAM-01 → SEAM-02 → telas`. OPS-01 não bloqueia DATA-01 por dependência; vem primeiro por prioridade (ajuste 1).
- **Humano:** `aprovação → HUM-01 → vínculo real → homologação → habilitação`. São três sessões no Arch (somente leitura; instância isolada; habilitação), mais HUM-01b se autorizada. Por isso as perguntas vão todas de uma vez e as sessões são roteirizadas.
- **Folga:** Onda 4 (memória) não depende do Arch e é onde o paralelismo rende mais; se o caminho humano atrasar, ela avança.

## 5. Sequência recomendada de integração

| Lote | Nível | Conteúdo | Schema | Exige do operador | Reversão |
| --- | --- | --- | --- | --- | --- |
| **0** | L0 | primeira onda ([FIRST-WAVE](FIRST-WAVE.md)): nenhum arquivo carregado pelo serviço muda | v6 | ler o relatório da onda; `git merge --ff-only`; **sem restart** | voltar `develop` à marca `pre-lote-0` |
| **A** | L2 | restante das Ondas 0, 1 e 2 | **v7** | HUM-04 (instalação por release) → backup → restart → `doctor` → conferir | parar; restaurar backup; instalar a marca anterior |
| **B** | L2 | Ondas 3 e 4 | **v8** | backup → `service upgrade` | idem |
| **C** | L3 | Onda 5 | v8 | HUM-02, HUM-03 em instância isolada → HUM-06 | desligar a flag; nenhum dado a restaurar |
| **D** | L1–L3 | Ondas 6 e 7 | conforme | HUM-08 | desligar a flag |

**Gate de integração por risco do lote** (o que precisa existir antes de `develop` andar; é sempre ato do operador):

| Nível | O lote contém | Antes de mover `develop` |
| --- | --- | --- |
| **L0** | só documentos, testes, ferramentas e código novo que o serviço não carrega | gate verde na árvore integrada; conferência por comando de que nada carregado mudou |
| **L1** | código de runtime sem mudança de schema nem de local de dados | L0 + backup recomendado + restart planejado |
| **L2** | mudança de schema ou de local dos dados | L1 + backup **verificado** + restauração **ensaiada** no lote anterior + volta ensaiada |
| **L3** | habilitar recurso que opera VM real, credencial ou provider | L2 + homologação `PASS` em instância isolada, com artefato |

Regras: uma mudança de schema por lote; `artifact --check` no commit instalado; marca `pre-lote-X` antes e `lote-X` depois; nenhum agente move `develop`, faz push ou deploy. O Lote A não fecha sem SEC-06b (guarda de cobrança) e sem o ensaio de restauração de DATA-01b arquivado.

## 6. Sessões no Arch

### HUM-01 — somente leitura, só no host (uma sessão, nenhum estado alterado, nenhuma quota)

Aprovada por DH-11, com três limites: não reiniciar serviços, não operar VMs, não acessar conteúdo de credenciais. Por isso **nenhum passo executa comando dentro de VM**. Procedimento e coletor em OPS-01; cada passo grava a saída em `.cache/hum-01/` (visível na VM de desenvolvimento), com manifesto SHA-256.

| Passo | Comando (somente leitura, no host) | Responde |
| --- | --- | --- |
| 1 | `systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState` | A1: de onde o serviço roda |
| 2 | `./scripts/cockpit service doctor` no checkout de instalação | A1, saúde |
| 3 | `./scripts/cockpit f1-accept real-readonly` no checkout de instalação, **sem** `--with-login` | A2 |
| 4 | `msb --version`; `msb --help`; `msb list --format json` (só nomes e estados no relatório) | A6 |
| 5 | `./scripts/cockpit vm-cli-audit` a partir de um worktree **destacado** de `feat/vm-manager` (lê launchers como texto; só `--help` do `msb`) | A3 |
| 6 | `tools/host/auth-audit.sh` **só no nível 1** a partir de um worktree destacado de `feat/auth-profiles-p0` (`stat` dos arquivos de credencial; nenhum é aberto) | A4, parte de host |
| 7 | `nproc`; `grep -E 'MemTotal\|MemAvailable' /proc/meminfo`; `cat /proc/pressure/{cpu,memory,io}`; `systemd-cgls --user --no-pager \| head -40` | A5 |
| 8 | para cada VM ligada: nome do processo de VMM e RSS (`ps -o pid,rss,etimes,comm`), sem argumentos | A5: viabilidade de métricas por VM |

O que cada ferramenta faz foi conferido no código [V]: `f1-accept real-readonly` só lê (`systemctl show`, `/proc`, `stat`, `journalctl`, GETs sem autenticação no loopback); o passo com login é opcional e fica **fora**. `auth-audit.sh` nível 1 não toca VM. `vm-cli-audit` não executa launcher.

**Verificável:** o operador confere o SHA-256 do coletor contra o valor do relatório de aprovação, roda `--print` para ver cada comando, e só então executa. Proibições do roteiro: nenhum `start`/`stop`/`restart`, nenhum `msb exec` ou `msb run`, nenhum prompt, nenhum arquivo de credencial aberto, nenhuma VM criada ou removida, nenhum `git worktree prune`. Worktrees do Arch sempre com `git worktree add --detach <sha>`.

### HUM-01b — uma leitura dentro de VM (depende de DH-16; não coberta por DH-11)

Um único `msb exec` somente leitura por VM escolhida pelo operador: nível 2 de `auth-audit.sh` (usuário, montagens, `stat` das credenciais, **nomes** de variáveis de ambiente) e nomes das chaves de configuração de sandbox do Codex e de permissões do Claude (A8). Nunca na VM reservada. Sem ela, SEC-03 e a parte de VM de SEC-06 ficam "validadas em simulação".

### HUM-02, HUM-03 — instância isolada (com quota mínima, DH-12)

Cockpit separado, outra porta, diretório de dados próprio, VM descartável. Nunca a 8787. Roteiros em AUTH-02 e VM-01. O teste A7 (matar `msb exec` e observar o CLI na VM) entra em HUM-03.

### HUM-04 — migração da instalação

Pré-condições (DH-03): HUM-01 arquivada; SEC-01b e DATA-01b integradas; backup verificado; **ensaio completo da migração e da volta numa instância isolada** (outra porta, cópia dos dados), com relatório.

Roteiro: parar o serviço → backup verificado → instalar a release em diretório do operador → **copiar** os dados → `doctor` → iniciar → conferir contagens. Volta: reinstalar a unidade anterior apontando para o diretório antigo, que não é apagado nem alterado.

## 7. Revisão crítica das prioridades

| Tema | Recomendação | Por quê |
| --- | --- | --- |
| **Maior ganho operacional** | memória operacional (Onda 4) e cartão de aprovação confiável (Onda 1) | são o que separa "painel" de "central de comando" e o que o operador toca dezenas de vezes por dia |
| **Já existe; não refazer** | núcleo de execução, contrato de provider, segurança HTTP, MC-1, serviço e doctor, aceite hermético, checks Chromium, templates da skill | [AUDIT §8](ARCHITECTURE-AUDIT.md) |
| **Superdimensionado** | motor do Autopilot; análise estática de launchers; documentos de fase de 300–570 linhas; três flags e seis bancos | [AUDIT §9](ARCHITECTURE-AUDIT.md) |
| **Simplificar** | uma costura de módulos; um guarda; um registro de decisões; um backup; um gate | DA-02, DA-04, DA-18, DA-10 |
| **Adiar** | terminal integrado; CPU/RAM por VM se o `msb` não ajudar; OpenCode; Shared Brain; escalonador com política | sem evidência de necessidade diária |
| **Ameaça à segurança** | serviço dentro de árvore montada em VM; aprovação incompleta; cobrança por API sem escolha | S1, S2, S3, S4 → OPS-01/SEC-01, SEC-02/03, SEC-06 |
| **Ameaça à manutenção** | três branches longas com mecanismos diferentes; plano desatualizado; gate intermitente | O3, O5 |
| **Resolver com o que existe** | CI → `f1-accept hermetic`; orquestração → Forge por contrato; terminal → o terminal do operador; observabilidade → `/proc`; escala → mais VMs, que é para isso que o produto existe | — |
| **Questionar** | "consumo de tokens e custos" no painel: só o que o provider informa. Limites de quota não são observáveis de forma confiável; o Cockpit relata o erro, não prevê | DA-13 |
| **Questionar** | "escalonador adaptativo" como software agora: a regra de [MULTI-AGENT-EXECUTION §14](MULTI-AGENT-EXECUTION.md) atende ao desenvolvimento; no produto, admissão basta até existir orquestrador | DA-07 |

## 8. Riscos do plano

| Risco | Probabilidade | Impacto | Mitigação |
| --- | --- | --- | --- |
| Sessões no Arch demoram | alta | atrasa Ondas 1 (parte) e 5 | roteiro único, somente leitura primeiro; Ondas 2–4 não dependem delas |
| Conflito semântico ao integrar perfis + VM Manager | média | regressão em guardas | INT-03 com revisão Opus e testes de intercalação |
| Migração de dados da instalação falha | baixa | perda de histórico | backup verificado + restauração ensaiada antes; diretório antigo preservado |
| Mudança de `unknown` irrita no uso diário | média-alta | pressão para afrouxar a regra | a cerca é parar a VM, um passo conhecido; "ciente" silencia o aviso; relaxar só quando HUM-03 provar que o CLI morre com `msb exec` |
| Guarda de cobrança bloqueia VM legítima por não conseguir ler o método | média | trabalho parado | escolha explícita por VM, registrada; PROV-05 e HUM-01b reduzem os casos indeterminados |
| O coletor do Arch fica numa árvore que a VM de desenvolvimento alcança | baixa | comando adulterado no host | conferência do SHA-256 contra o relatório; `--print` antes de executar |
| Protocolo real difere dos fakes | média | recurso "pronto" que não funciona | G10 antes de desenhar, G12 antes de habilitar |
| Atualização dos CLIs durante o plano | alta | adaptador quebra | PROV-05 vira verificação de rotina a cada versão; versão do Codex continua fixada |
| O coordenador vira gargalo | média | paralelismo cai | limites de [MULTI-AGENT-EXECUTION §15](MULTI-AGENT-EXECUTION.md) |
| Capacidade da VM de desenvolvimento (4 vCPU, 3,9 GiB) | alta | gates lentos e falsos negativos | fila única de gate; teto inicial de 2 builders |

## 9. Critérios de aceite por marco

| Marco | Critério verificável |
| --- | --- |
| **M0** Lote 0 | gate 5/5 verde em fila única; `CLAUDE.md` no repositório; backup e restauração ensaiados em teste; três relatórios de revisão das branches; tabela de contrato dos CLIs; conferência por comando de que nenhum arquivo carregado pelo serviço mudou |
| **M1** dados e fronteira | HUM-01 arquivada; `doctor` recusa raiz ou dados visíveis a VM; migração e volta ensaiadas em instância isolada; teste: envio com chave de API recusado sem escolha registrada |
| **M2** aprovação confiável | teste: impossível aprovar sem detalhe, com entrada truncada ou tipo desconhecido, pela interface e direto pela API |
| **M3** estado honesto | teste: `turn/start` com prazo estourado mantém o projeto bloqueado; `abandoned` impossível sem evidência de término; falha de evento vira `unknown` visível |
| **M4** linha principal única | perfis e VM Manager em `develop`, desligados, com teste de equivalência; nenhuma branch de funcionalidade com mais de um lote de idade |
| **M5** memória | VM recriada e perfil trocado em simulação com contexto idêntico; as dez perguntas com fonte |
| **M6** VMs e contas | HUM-02 e HUM-03 `PASS` com JSON; habilitado pelo operador |
| **M7** controle nativo | modelo e effort com G12; `/compact` registrado no journal |
| **M8** plano de controle | um cliente HTTP externo envia, observa e reconcilia uma execução sem tocar o banco |

## 10. Próxima ação

1. O operador aprova (ou ajusta) a ordem de execução de [FIRST-WAVE §8](FIRST-WAVE.md).
2. Em paralelo, e sem depender de mais nada, o operador pode rodar o passo 1 de HUM-01: um único comando somente leitura que define a severidade do achado mais grave.
3. Com a aprovação, o coordenador cria `integration/next` em `6cdab84`, escreve os dez briefs e abre OPS-01, FND-04, INT-01a e DATA-01a.
4. Nada entra em `develop` sem ato do operador.
