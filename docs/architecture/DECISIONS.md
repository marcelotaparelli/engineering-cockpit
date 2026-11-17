# Engineering Cockpit — Decisões

**Data:** 2026-11-17 · **Base:** `develop` `6cdab84` · **Estado:** recomendações; nada aqui vale antes da aprovação do operador
**Documentos irmãos:** [ARCHITECTURE-AUDIT](ARCHITECTURE-AUDIT.md) · [TARGET-ARCHITECTURE](TARGET-ARCHITECTURE.md) · [MASTER-EXECUTION-PLAN](MASTER-EXECUTION-PLAN.md) · [MULTI-AGENT-EXECUTION](MULTI-AGENT-EXECUTION.md) · [TASK-BACKLOG](TASK-BACKLOG.md)

Três partes: **§1** decisões de arquitetura recomendadas (DA), **§2** alternativas rejeitadas, **§3** decisões que dependem do operador (DH). A §4 mostra para onde foi cada decisão pendente das fases anteriores.

---

## 1. Decisões de arquitetura recomendadas

| ID | Decisão | Fundamento (auditoria) | Custo / troca | Gatilho de revisão |
| --- | --- | --- | --- | --- |
| **DA-01** | Manter Bun 1.4.4 + TypeScript strict + SQLite + zero dependências de runtime. Sem reescrita, sem troca de linguagem | nenhum achado é causado pela plataforma; o núcleo (idempotência, estados, transporte, segurança HTTP) é o mais caro de reproduzir; 532 testes verdes | dependência de um runtime jovem; mitigada por versão fixada e gate | defeito de runtime sem contorno, ou necessidade de PTY que o Bun fixado não ofereça |
| **DA-02** | Monólito modular: um contrato `CockpitModule` para servidor e um registro de telas para o frontend | três mecanismos de acoplamento diferentes nas branches; `server.ts`, `index.ts`, `app.js` e `index.html` em todo diff | uma tarefa estrutural (SEAM) antes das telas novas | módulo que precise de isolamento de processo |
| **DA-03** | O serviço instalado roda de uma **cópia imutável de uma tag**, fora de qualquer árvore montada em VM; dados em diretório próprio fora do repositório | S1: `WorkingDirectory` e `ExecStart` no checkout; `data/runtime-host` gravável a partir da VM de desenvolvimento | um passo de instalação por release | — |
| **DA-04** | Um diretório de dados, poucos bancos com uma convenção única de store; backup único cobre todos. Memória operacional entra em `runtime.sqlite`; `vm-audit` e `autopilot` não nascem como bancos próprios | seis bancos e três trilhas de auditoria com as branches | migrar as trilhas das branches antes de integrá-las | o banco de runtime passar a disputar escrita com a CLI |
| **DA-05** | Memória operacional = **frente de trabalho** + notas append-only (decisão, bloqueio, próxima ação, marco, evidência) + tarefas relatadas pelo agente; schema v7 aditivo | o banco só conhece sessão, run e aprovação; MC-1 não responde "trabalho parado" nem "próxima ação" | o operador escreve o objetivo da frente; nada é inferido | uso real mostrar que frentes não são mantidas |
| **DA-06** | Controle de agentes **híbrido**: adaptador estruturado é o único caminho registrado; contrato v2 leva modelo, effort e comandos nativos onde o protocolo permitir; terminal é válvula de escape posterior e separada | contrato sem campo para opções (P1); nenhum PTY; aprovação e idempotência dependem do caminho estruturado | recursos exclusivos de TUI ficam fora por ora | duas semanas de uso mostrarem falta concreta (DH-06) |
| **DA-07** | Escalonador dividido: **admissão no Cockpit**, **política no orquestrador (Forge)**, **contrato de fio `control-plane.v1`** como camada compartilhada | o governador da branch Autopilot só tem uma alavanca e nenhuma política; D4 limita o paralelismo; Forge não é acessível | sem automação de prioridade até existir orquestrador | Forge disponível como contrato (DH-08) |
| **DA-08** | `feat/autopilot-1` **não é integrada**. Extrai-se o núcleo reutilizável (~1 100 linhas: envio idempotente, fila de HOLD, evidência observada, amostra de recursos) para o plano de controle | contradiz o escopo vigente; nenhum provider real; verificação entre VMs não testada; correções sem revisão | ~1 400 linhas de motor ficam na branch como referência | — |
| **DA-09** | Ordem de integração: correções de segurança e dados → perfis (desligado) → VM Manager (desligado) → guarda e flags unificados → costura → telas | merges textuais limpos nessa ordem; a costura depois evita rebase das branches | telas novas esperam a costura | — |
| **DA-10** | O gate oficial é **local** (`f1-accept hermetic`), em fila única; workflow do GitHub é complemento que só roda quando o operador faz push | sem CI; push é manual; `origin/develop` está 8 commits atrás | o gate depende de disciplina do Integrador | push virar rotina |
| **DA-11** | `unknown` **mantém a exclusividade do projeto**; nova saída terminal `abandoned` por decisão explícita do operador | B1: um segundo agente pode começar com o primeiro possivelmente vivo; B6: `unknown` é sumidouro | mais atrito depois de queda | evidência no Arch de que o CLI morre junto com `msb exec` (HUM-03) permite relaxar para esse caso |
| **DA-12** | Aprovação **fail-closed de ponta a ponta**: servidor recusa aprovar entrada truncada ou ausente; `file_change` mostra o diff ou não é aprovável; o Cockpit envia política explícita de sandbox e de permissões a cada provider | S2, S3, U1, U2 | mais pedidos de aprovação; algumas ações longas passam a exigir revisão fora do cartão | — |
| **DA-13** | Observabilidade por leitura local (`/proc`, cgroup v2, PSI, eventos de uso). Sem Prometheus, Grafana ou OTel. Custo só quando o provider informa | um operador, uma máquina; `msb list` não informa recursos por VM | sem séries históricas ricas | segunda máquina ou segundo operador |
| **DA-14** | Frontend continua JS puro sem build; registro de telas, rotas por hash, `core.js`, `checkJs` | o problema é acoplamento, não tamanho; zero build é ativo de segurança (CSP `script-src 'self'`) | sem componentes reativos | tela que precise de virtualização complexa |
| **DA-15** | SQLite com WAL + `synchronous=NORMAL` + `busy_timeout`, **depois** de backup e teste de migração existirem; escritas por evento coalescidas | B2: uma transação durável por delta no único event loop | revisar checagem de posse por `/proc` e cópia de arquivos auxiliares | medição mostrar que não é o gargalo |
| **DA-16** | `docs/artifact.sha256` deixa de ser commitado em branch de tarefa; é gerado e conferido na integração e na release | único conflito em todo merge; 27 de 94 commits | o manifesto de `develop` só é verdadeiro no commit de integração | — |
| **DA-17** | Estes seis documentos passam a ser o plano. `docs/master-plan.md` ganha uma linha de histórico apontando para cá e mantém o registro D1–D10 | O5: plano e README desatualizados | uma tarefa de escriba por onda | — |
| **DA-18** | Registro único de decisões humanas, append-only, encadeado por hash, fora da retenção | S5 | um banco pequeno a mais (`ledger.sqlite`) | — |

## 2. Alternativas rejeitadas

| Alternativa | Por que foi considerada | Por que não |
| --- | --- | --- |
| Reescrever em Go/Rust, ou trocar Bun por Node | robustez de runtime, PTY nativo | nenhum achado vem da plataforma; perderia 532 testes e as provas no Arch; ganho não mensurável |
| Adotar React/Svelte/htmx + build | acoplamento do `app.js` | o registro de telas resolve com ~60 linhas; build e dependências ampliam a superfície e quebram o CSP atual |
| Microserviços ou processo separado por módulo | isolamento | um operador, uma máquina; multiplicaria bancos e modos de falha |
| PostgreSQL | concorrência de escrita | um escritor por desenho; WAL basta |
| Prometheus + Grafana + OTel | observabilidade "de verdade" | o master plan já descartou; o dado útil cabe em `/proc` e no journal |
| Integrar `feat/autopilot-1` como está | 6 500 linhas prontas e testadas | DA-08; orquestração é do Forge, e nada foi provado com agente real |
| Escalonador completo dentro do Cockpit (prioridade, caminho crítico, orçamentos) | atende a todos os requisitos de paralelismo em um lugar | funde Cockpit e Forge; exige grafo de tarefas que o Cockpit não tem |
| Terminal integrado como caminho principal | fidelidade total ao CLI | contorna aprovação, registro e a regra de não reenviar; não agrega com dezenas de agentes; primeira dependência de runtime |
| Usar o Agent SDK do Claude em vez do CLI | API mais rica | D5 vigente (assinatura, sem cobrança por API); muda o modelo de autenticação |
| Consolidar tudo em um único arquivo SQLite | simplicidade de backup | a CLI de perfis precisa abrir o registro com o serviço vivo; o banco de runtime tem dono único. O backup único resolve o problema real |
| CI só no GitHub | padrão de mercado | push é manual e raro; o gate não rodaria quando importa |
| Mover os arquivos de `src/` para pastas agora | organização | conflitaria com as três branches; fica para depois da integração (STR-01) |
| Reconciliar o Claude lendo a transcrição dentro da VM | tiraria runs de `unknown` com evidência | abre um comando novo de leitura de arquivo na VM; reavaliar depois de DA-11, com revisão de segurança (fica no backlog como REL-09, sem prioridade) |
| Um banco por worktree ou por projeto | isolamento | fragmenta a memória operacional que se quer unificar |

## 3. Decisões que dependem do operador

Cada item traz a recomendação e o **padrão seguro**: o que acontece se não houver resposta. Nenhum padrão seguro executa algo irreversível.

### 3.1 Necessárias para começar (bloqueiam a Onda 1 em diante)

| ID | Pergunta | Recomendação | Padrão seguro sem resposta | Bloqueia |
| --- | --- | --- | --- | --- |
| **DH-01** | **Escopo.** O plano vigente diz que o Cockpit não gerencia ciclo de vida de VM, não trata login e não orquestra. Sua visão atual pede VM Manager, contas e paralelismo. Ratifica a mudança? | **Sim** para VM Manager (P-VM1) e contas (P-AUTH1) e para memória operacional. **Parcial** para orquestração: admissão e contrato sim, motor local não (P-AP1) | o trabalho segue só em segurança, dados, confiabilidade e Mission Control | INT-01, INT-02, ORCH-* |
| **DH-02** | **Branch de integração.** Um agente Integrador pode fazer merge local em `integration/next` (nunca em `develop`/`main`, nunca push)? | **Sim** | toda integração vira tarefa sua; paralelismo útil ≈ 2 | ritmo de todas as ondas |
| **DH-03** | **Instalação.** De onde o serviço da 8787 roda hoje e onde está o diretório de dados? Autoriza migrar para cópia imutável + dados fora do repositório? | **Sim**, na primeira janela; antes disso, confirmar com o comando somente leitura de HUM-01 | os agentes ficam proibidos de escrever em `/workspace` (já é regra) e o risco S1 permanece aberto | SEC-01 |
| **DH-04** | **`unknown` bloqueia o projeto** até reconciliar ou até você abandonar explicitamente (altera D3/D4; responde também P-VM2) | **Sim** | comportamento atual; B1 fica registrado como risco aceito | REL-01 |
| **DH-05** | **Política de aprovação enviada pelo Cockpit.** Enviar sandbox explícito ao Codex e configuração controlada ao Claude, em vez de herdar a da VM. Efeito: mais pedidos de aprovação | **Sim**, começando pelo modo mais restritivo e afrouxando com evidência | só a parte de exibição (SEC-02) é feita; S2 fica aberto | SEC-03 |
| **DH-11** | **Sessão somente leitura no Arch (HUM-01)**: `service doctor`, `f1-accept real-readonly`, `vm-cli-audit`, `auth-audit.sh` níveis 1–2, amostra de capacidade (responde P-AUTH4) | **Sim**; ~30 min, nenhum estado alterado, nenhuma quota | tudo que depende de fatos do Arch fica "validado em simulação" | VM-01, AUTH-02, OBS-03, severidade de S1 |

### 3.2 Necessárias mais adiante (não bloqueiam o início)

| ID | Pergunta | Recomendação | Padrão seguro | Quando |
| --- | --- | --- | --- | --- |
| **DH-06** | Terminal integrado: construir agora, avaliar depois de duas semanas de uso, ou nunca | **Avaliar depois** (spike só com lista concreta do que fez falta) | não construir | Onda 6 |
| **DH-07** | Um escritor por **worktree** em vez de por projeto (worktree tratado como projeto derivado), para permitir dois agentes no mesmo repositório | **Sim**, depois do VM Manager homologado | um escritor por projeto (D4) | Onda 7 |
| **DH-08** | Forge: fornecer contrato ou repositório (P-AP2), ou confirmar que por ora o orquestrador é você | **Confirmar que é você**; o contrato `control-plane.v1` é desenhado para o Forge se plugar depois | sem orquestrador | Onda 7 |
| **DH-09** | Revisor de outro fornecedor (Codex) nas tarefas críticas; consome quota | **Sim, só no tier critical**, se você fizer o login do Codex na VM de desenvolvimento | revisor Opus em sessão separada | Onda 1 |
| **DH-10** | Contas: recusar chave de API por padrão (P-AUTH6); Claude por `setup-token` de um ano (P-AUTH2); perfis em `~/sandboxes/agent/auth-profiles` (P-AUTH3); ordem perfis → VM Manager (P-AUTH5) | **Sim** nas quatro | perfis integrados e desligados | Onda 5 |
| **DH-12** | Quota para homologações reais (HUM-02, HUM-03, HUM-08): quantos prompts por lote; também fecha ou mantém P2 (aprovação real) e P3 (turno Codex de dono morto) | **Até 5 prompts por lote**, VM de teste, JSON arquivado | nada é habilitado em produção | Ondas 2, 5 e 6 |
| **DH-13** | Limpeza: remover worktrees de branches já integradas, apagar `docs/mission-control` (superada), destino de `docs/personal-os-vision` e dos arquivos soltos na raiz | **Sim**; a lista exata vem em HUM-05 e é você quem executa | nada é removido | qualquer momento |
| **DH-14** | Habilitar VM Manager e contas no serviço instalado (P-VM3, P-VM4) | só depois de HUM-02/HUM-03 `PASS` | desligados | Onda 5 |
| **DH-15** | OpenCode (F5) e Personal OS / Shared Brain | **Adiar**; a exportação de frentes (MEM-07) já deixa a ponte pronta | adiados | Onda 8 |

## 4. Correspondência com as decisões pendentes anteriores

| Pendência | Origem | Destino |
| --- | --- | --- |
| D8 (VM reservada como configuração) | master plan §4 | **já implementada** na F1 (`COCKPIT_RESERVED_VMS`); só o registro estava desatualizado → FND-05 |
| L4 / D10 / **P3** (turno Codex lido `running` após a morte do dono) | F2 | DA-11 cobre o lado seguro; a prova real fica em DH-12 / HUM-03 |
| **P2** (aprovação e `AskUserQuestion` reais só atestadas) | F2 | DH-12 / HUM-08, com frames gravados (PROV-05) |
| L7 (sem CI) | master plan | DA-10, FND-03 |
| L10 (`unknown` some, sem "ciente") | master plan | DA-11, MEM-03 |
| P-D3 (reserva vence `COCKPIT_ALLOWED_PROJECTS`) | descoberta de projetos | mantida como está; registrar no plano em FND-05 |
| P-MC3 (worktrees), P-MC4 (ordem × F3) | Mission Control | DH-07; ordem definida no plano mestre |
| P-VM1 | VM Manager | DH-01 |
| P-VM2 (ciente por run `unknown` ou bloqueio total) | VM Manager | DH-04 |
| P-VM3, P-VM4 | VM Manager | DH-14, depois de HUM-01 e HUM-03 |
| P-AUTH1 | perfis | DH-01 |
| P-AUTH2, P-AUTH3, P-AUTH5, P-AUTH6 | perfis | DH-10 |
| P-AUTH4 | perfis | DH-11 |
| P-AP1 | Autopilot | DH-01 (parcial) + DA-08 |
| P-AP2 | Autopilot | DH-08 |
| P-AP3 (homologação A2) | Autopilot | sem objeto enquanto o motor não for integrado; a prova real passa a ser a do plano de controle (HUM-08) |
| P-AP4, P-AP5, P-AP6 | Autopilot | sem objeto (DA-08) |
| F5 OpenCode, Personal OS | master plan, estratégia | DH-15 |
