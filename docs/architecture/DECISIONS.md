# Engineering Cockpit — Decisões

**Data:** 2026-11-17 (revisão 2) · **Base:** `develop` `6cdab84` · **Estado:** direção aprovada pelo operador para planejamento, com condições (§0). Implementação, integração em `develop`, deploy e operações destrutivas **não** estão autorizados
**Documentos irmãos:** [ARCHITECTURE-AUDIT](ARCHITECTURE-AUDIT.md) · [TARGET-ARCHITECTURE](TARGET-ARCHITECTURE.md) · [MASTER-EXECUTION-PLAN](MASTER-EXECUTION-PLAN.md) · [MULTI-AGENT-EXECUTION](MULTI-AGENT-EXECUTION.md) · [TASK-BACKLOG](TASK-BACKLOG.md) · [FIRST-WAVE](FIRST-WAVE.md)

Três partes: **§1** decisões de arquitetura recomendadas (DA), **§2** alternativas rejeitadas, **§3** decisões que dependem do operador (DH). A §4 mostra para onde foi cada decisão pendente das fases anteriores. A §0 registra a aprovação condicionada e o que ela mudou.

---

## 0. Aprovação condicionada do operador (2026-11-17)

### 0.1 Decisões

| ID | Resposta | Condição imposta | Efeito no plano |
| --- | --- | --- | --- |
| **DH-01** | **Aprovado** | Cockpit = plano de supervisão, controle e admissão operacional. Forge = orquestração de desenvolvimento avançada. Limites claros entre os produtos | DA-07 e DA-08 confirmadas. Nada de prioridade, grafo de tarefas, orçamento de tokens ou reparo dentro do Cockpit. `control-plane.v1` só é construído quando houver consumidor ([TARGET §8](TARGET-ARCHITECTURE.md)) |
| **DH-02** | **Aprovado com restrições** | Integração só em branch de integração isolada, com testes, revisão e reversão. Proibido merge automático em `develop`, push e deploy. Definir propriedade de arquivos, coordenação e conflitos | [MULTI-AGENT §6.3–§6.5](MULTI-AGENT-EXECUTION.md): `integration/next` só avança por fast-forward para commit já verde; propriedade de arquivos por tarefa; protocolo de conflito; DA-20 |
| **DH-03** | **Aprovado** | Planejar release operacional isolada e dados fora da árvore Git acessível aos agentes. Não migrar a instalação atual sem auditoria e reversão | SEC-01 dividida em desenho (SEC-01a, depois da evidência A1) e código (SEC-01b). HUM-04 só com HUM-01 arquivada, backup verificado e volta ensaiada em instância isolada |
| **DH-04** | **Aprovado com ressalva** | `unknown` bloqueia novas operações conflitantes. Marcar `abandoned` **não** é evidência de término do processo. Projetar reconciliação, isolamento (fencing) e recuperação segura | DA-11 reescrita: `abandoned` só é alcançável **com** evidência de término; a cerca é parar a VM. Desenho em REL-01a (ADR-0012), código em REL-01 |
| **DH-05** | **Aprovado** | Operações sensíveis efetivamente restringidas e dependentes de aprovação explícita. Sem aprovação com detalhes indisponíveis ou comando truncado. Não depender só de instruções ao modelo | DA-12 reforçada: controle por mecanismo (sandbox e permissões do CLI, recusa no servidor), nunca por texto de prompt; SEC-03 só é declarada efetiva com prova negativa em provider real |
| **DH-11** | **Aprovado** | Auditoria somente leitura no Arch, por procedimento verificável. Sem reiniciar serviços, operar VMs ou acessar conteúdo de credenciais | HUM-01 reduzida ao **host**: nenhum `msb exec`. O que exige um comando dentro de VM vai para HUM-01b, com autorização própria (DH-16). OPS-01 entrega o procedimento com hash conferível |

### 0.2 Ajustes obrigatórios e onde foram atendidos

| # | Ajuste | Onde |
| --- | --- | --- |
| 1 | Priorizar a exposição potencial do serviço à árvore Git de desenvolvimento | OPS-01 é a primeira tarefa da primeira onda; o passo 0 é um comando único somente leitura; SEC-01a entra assim que A1 chegar ([FIRST-WAVE §8](FIRST-WAVE.md)) |
| 2 | Backup e restauração antes de mudança destrutiva ou migração de schema | DATA-01a/b na primeira onda; regra de lote: nenhum schema novo sem backup verificado **e** restauração ensaiada ([MASTER §5](MASTER-EXECUTION-PLAN.md)) |
| 3 | Preservar contexto operacional e histórico | invariantes de processo em [MULTI-AGENT §9.1](MULTI-AGENT-EXECUTION.md); no produto, DATA-01/02, G9 e MEM-01 |
| 4 | Revisar com cuidado as mudanças semânticas das três branches | INT-01a, INT-02a e ORCH-01a na primeira onda, com o escopo exato medido ([FIRST-WAVE §4](FIRST-WAVE.md)) |
| 5 | Bloquear qualquer caminho de API paga por consumo sem escolha explícita | DA-19; SEC-06a/b; regra de processo (nenhum agente usa chave de API); o Lote A não fecha sem SEC-06b |
| 6 | Gates de aprovação e de integração baseados em risco | DA-20; níveis R0–R3 e L0–L3 ([MULTI-AGENT §7.1](MULTI-AGENT-EXECUTION.md), [MASTER §5](MASTER-EXECUTION-PLAN.md)) |
| 7 | Evitar complexidade arquitetural desnecessária | §0.3 |

### 0.3 Simplificações feitas nesta revisão

| Antes | Agora | Motivo |
| --- | --- | --- |
| `ledger.sqlite` como banco próprio (DA-18) | tabela append-only em `runtime.sqlite`, fora da retenção, espelhada no journald | um banco a menos; o backup único já cobre |
| `CockpitModule` com nove membros (DA-02) | cinco (`id`, `flag`, `routes`, `assets`, `close`); os outros entram com o primeiro consumidor | interface especulativa |
| Saída `abandoned` por decisão do operador + discussão de retenção separada (DA-11) | uma regra: `abandoned` exige evidência de término | atende à ressalva de DH-04 sem tabela nova |
| FND-02 (mudar o cálculo do manifesto) | absorvida por FND-03 como modo do gate | não altera `src/artifact.ts`, que a branch de perfis também edita |
| FND-06 (tarefa de métricas) | modelo de handoff e `METRICS.md` em FND-01 | não é tarefa |
| ORCH-00 (script de capacidade) | um comando de amostra na primeira onda; o código entra com OBS-01 | sem consumidor ainda |
| Fluxo de trabalho do GitHub em FND-03 | adiado | não há push |
| `control-plane.v1` na Onda 7 | só com consumidor real (Forge ou cliente do operador) | DH-01 |

---

### 0.4 GO do Lote 0 (2026-11-17, sobre a revisão `ddebb14`)

O operador aprovou a execução da primeira onda de [FIRST-WAVE.md](FIRST-WAVE.md), com cinco decisões adicionais:

| # | Decisão do operador | Efeito no plano |
| --- | --- | --- |
| G1 | **[A]** A auditoria anterior no Arch já confirmou que a unidade systemd usa o repositório compartilhado como `WorkingDirectory` e `ExecStart`; o serviço estava inativo na consulta. Não repetir verificação já documentada | A1 está respondida por atestado. O passo 0 de FIRST-WAVE §8 e §11 está cumprido. O achado S1 deixa de ser inferência: a instalação operacional carrega código de uma árvore que as VMs de desenvolvimento alcançam |
| G2 | Antecipar o desenho da instalação por releases isolados; preservar integralmente o desenvolvimento via Microsandbox e volumes montados; separar apenas a instalação operacional | SEC-01a (ADR-0011) entra nesta onda como tarefa de documento. SEC-01b (implementação) continua no Lote A e exige aprovação do ADR pelo operador |
| G3 | Paralelismo adaptativo por medição real de CPU, RAM e pressão; 2 builders + 2 leituras é ponto de partida, não quantidade fixa | A regra de admissão de FIRST-WAVE §7 vale sem o teto fixo: o número de vagas é o que a fórmula e as amostras permitirem; sobe e desce pelas medições |
| G4 | Orçamentos de tokens são limites, não metas | Briefs mínimos com lista fechada de leitura; estado em arquivos (handoff); modelo escalado só por critério de FIRST-WAVE §6 |
| G5 | Memória operacional persistente do Mission Control é prioridade da onda seguinte, depois dos gates de segurança e persistência | MEM-01 (ADR-0008) abre a onda seguinte logo após SEC-01, SEC-06 e DATA-01/02 |

Continuam proibidos aos agentes: `develop`, push, deploy, serviço da porta 8787, VMs reais, credenciais, migração de bancos ou diretórios, testes com quota real, arquivos sensíveis, branches de outros agentes, tratar `unknown` como finalizada sem evidência. A auditoria no Arch (HUM-01) continua humana.

## 1. Decisões de arquitetura recomendadas

| ID | Decisão | Fundamento (auditoria) | Custo / troca | Gatilho de revisão |
| --- | --- | --- | --- | --- |
| **DA-01** | Manter Bun 1.4.4 + TypeScript strict + SQLite + zero dependências de runtime. Sem reescrita, sem troca de linguagem | nenhum achado é causado pela plataforma; o núcleo (idempotência, estados, transporte, segurança HTTP) é o mais caro de reproduzir; 532 testes verdes | dependência de um runtime jovem; mitigada por versão fixada e gate | defeito de runtime sem contorno, ou necessidade de PTY que o Bun fixado não ofereça |
| **DA-02** | Monólito modular: um contrato `CockpitModule` para servidor e um registro de telas para o frontend | três mecanismos de acoplamento diferentes nas branches; `server.ts`, `index.ts`, `app.js` e `index.html` em todo diff | uma tarefa estrutural (SEAM) antes das telas novas. **Rev. 2:** a interface nasce com cinco membros (`id`, `flag`, `routes`, `assets`, `close`); `attention`, `vmFacets`, `guard` e `health` entram com o primeiro módulo que os usar | módulo que precise de isolamento de processo |
| **DA-03** | O serviço instalado roda de uma **cópia imutável de uma tag**, fora de qualquer árvore montada em VM; dados em diretório próprio fora do repositório | S1: `WorkingDirectory` e `ExecStart` no checkout; `data/runtime-host` gravável a partir da VM de desenvolvimento | um passo de instalação por release | — |
| **DA-04** | Um diretório de dados, poucos bancos com uma convenção única de store; backup único cobre todos. Memória operacional entra em `runtime.sqlite`; `vm-audit` e `autopilot` não nascem como bancos próprios | seis bancos e três trilhas de auditoria com as branches | migrar as trilhas das branches antes de integrá-las | o banco de runtime passar a disputar escrita com a CLI |
| **DA-05** | Memória operacional = **frente de trabalho** + notas append-only (decisão, bloqueio, próxima ação, marco, evidência) + tarefas relatadas pelo agente; schema v8 aditivo | o banco só conhece sessão, run e aprovação; MC-1 não responde "trabalho parado" nem "próxima ação" | o operador escreve o objetivo da frente; nada é inferido | uso real mostrar que frentes não são mantidas |
| **DA-06** | Controle de agentes **híbrido**: adaptador estruturado é o único caminho registrado; contrato v2 leva modelo, effort e comandos nativos onde o protocolo permitir; terminal é válvula de escape posterior e separada | contrato sem campo para opções (P1); nenhum PTY; aprovação e idempotência dependem do caminho estruturado | recursos exclusivos de TUI ficam fora por ora | duas semanas de uso mostrarem falta concreta (DH-06) |
| **DA-07** | Escalonador dividido: **admissão no Cockpit**, **política no orquestrador (Forge)**, **contrato de fio `control-plane.v1`** como camada compartilhada | o governador da branch Autopilot só tem uma alavanca e nenhuma política; D4 limita o paralelismo; Forge não é acessível | sem automação de prioridade até existir orquestrador | Forge disponível como contrato (DH-08) |
| **DA-08** | `feat/autopilot-1` **não é integrada**. Extrai-se o núcleo reutilizável (~1 100 linhas: envio idempotente, fila de HOLD, evidência observada, amostra de recursos) para o plano de controle | contradiz o escopo vigente; nenhum provider real; verificação entre VMs não testada; correções sem revisão | ~1 400 linhas de motor ficam na branch como referência | — |
| **DA-09** | Ordem de integração: correções de segurança e dados → perfis (desligado) → VM Manager (desligado) → guarda e flags unificados → costura → telas | merges textuais limpos nessa ordem; a costura depois evita rebase das branches | telas novas esperam a costura | — |
| **DA-10** | O gate oficial é **local** (`f1-accept hermetic`), em fila única; workflow do GitHub é complemento que só roda quando o operador faz push | sem CI; push é manual; `origin/develop` está 8 commits atrás | o gate depende de disciplina do Integrador | push virar rotina |
| **DA-11** | `unknown` **mantém a exclusividade do projeto** e bloqueia operações conflitantes (novo envio no projeto, troca de vínculo, `remove` da VM). **Rev. 2 (DH-04):** a palavra do operador não libera nada. A saída terminal `abandoned` só é permitida **com evidência de término do escritor**: turno terminal informado pelo provider, interrupção confirmada, ou VM observada parada ou recriada. A cerca (fencing) é física: parar a VM. "Ciente" apenas silencia o aviso | B1: um segundo agente pode começar com o primeiro possivelmente vivo; B6: `unknown` é sumidouro. Token lógico não serve de cerca: o escritor antigo grava no sistema de arquivos do projeto, que não confere token | mais atrito depois de queda: até HUM-03, uma execução `unknown` do Claude só se resolve parando a VM | evidência no Arch de que o CLI morre junto com `msb exec` (A7, HUM-03) permite aceitar "transporte morto" como evidência |
| **DA-12** | Aprovação **fail-closed de ponta a ponta**: servidor recusa aprovar entrada truncada ou ausente; `file_change` mostra o diff ou não é aprovável; o Cockpit envia política explícita de sandbox e de permissões a cada provider. **Rev. 2 (DH-05):** nenhum controle de segurança é texto de prompt; a restrição é do mecanismo (sandbox e permissões do CLI, recusa no servidor) e só é declarada efetiva com prova negativa em provider real (HUM-08) | S2, S3, U1, U2 | mais pedidos de aprovação; algumas ações longas passam a exigir revisão fora do cartão | — |
| **DA-13** | Observabilidade por leitura local (`/proc`, cgroup v2, PSI, eventos de uso). Sem Prometheus, Grafana ou OTel. Custo só quando o provider informa | um operador, uma máquina; `msb list` não informa recursos por VM | sem séries históricas ricas | segunda máquina ou segundo operador |
| **DA-14** | Frontend continua JS puro sem build; registro de telas, rotas por hash, `core.js`, `checkJs` | o problema é acoplamento, não tamanho; zero build é ativo de segurança (CSP `script-src 'self'`) | sem componentes reativos | tela que precise de virtualização complexa |
| **DA-15** | SQLite com WAL + `synchronous=NORMAL` + `busy_timeout`, **depois** de backup e teste de migração existirem; escritas por evento coalescidas | B2: uma transação durável por delta no único event loop | revisar checagem de posse por `/proc` e cópia de arquivos auxiliares | medição mostrar que não é o gargalo |
| **DA-16** | `docs/artifact.sha256` deixa de ser commitado em branch de tarefa; é gerado e conferido na integração e na release | único conflito em todo merge; 27 de 94 commits | o manifesto de `develop` só é verdadeiro no commit de integração | — |
| **DA-17** | Os documentos de `docs/architecture/` passam a ser o plano. `docs/master-plan.md` ganha uma linha de histórico apontando para cá e mantém o registro D1–D10 | O5: plano e README desatualizados | uma tarefa de escriba por onda | — |
| **DA-18** | Registro único de decisões humanas, append-only, encadeado por hash, fora da retenção. **Rev. 2:** é uma tabela em `runtime.sqlite`, não um banco novo | S5 | o encadeamento só prova adulteração porque a cabeça é espelhada no journald | o registro precisar ser lido com o serviço parado por outra ferramenta |
| **DA-19** | **Guarda de cobrança no núcleo**, independente de perfis e de flags: nenhum envio quando o método de autenticação observado é chave de API **ou não pôde ser determinado**, salvo escolha explícita do operador por VM, com confirmação digitada e registro. Vale para Codex e Claude | S4: `apiKeySource` lido e ignorado; Codex sem nenhum controle; a branch de perfis protege só o Claude | VM cujo método não puder ser lido fica bloqueada até o operador escolher | PROV-05 mostrar que o método só é conhecível depois do envio: nesse caso a guarda interrompe o turno no primeiro frame e o desenho registra o resíduo |
| **DA-20** | **Gates por risco.** Tarefas em R0–R3 (revisão e testes proporcionais); lotes em L0–L3 (o que o operador precisa fazer para `develop` andar). `integration/next` só avança por fast-forward para commit que já passou no gate | DH-02 e ajuste 6; evita tanto o merge sem revisão quanto a revisão pesada de documento | um ensaio de merge a mais por tarefa | — |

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

### 3.1 Decididas em 2026-11-17

DH-01, DH-02, DH-03, DH-04, DH-05 e DH-11: ver §0.1. Nenhuma decisão humana bloqueia o início da primeira onda; falta só a aprovação final da ordem de execução ([FIRST-WAVE §8](FIRST-WAVE.md)).

### 3.2 Abertas (não bloqueiam a primeira onda)

| ID | Pergunta | Recomendação | Padrão seguro | Quando |
| --- | --- | --- | --- | --- |
| **DH-06** | Terminal integrado: construir agora, avaliar depois de duas semanas de uso, ou nunca | **Avaliar depois** (spike só com lista concreta do que fez falta) | não construir | Onda 6 |
| **DH-07** | Um escritor por **worktree** em vez de por projeto (worktree tratado como projeto derivado), para permitir dois agentes no mesmo repositório | **Sim**, depois do VM Manager homologado | um escritor por projeto (D4) | Onda 7 |
| **DH-08** | Forge: fornecer contrato ou repositório (P-AP2), ou confirmar que por ora o orquestrador é você | **Confirmar que é você**; o contrato `control-plane.v1` é desenhado para o Forge se plugar depois | sem orquestrador | Onda 7 |
| **DH-09** | Revisor de outro fornecedor (Codex) nas tarefas críticas; consome quota | **Sim, só no tier critical**, se você fizer o login do Codex na VM de desenvolvimento | revisor Opus em sessão separada | Onda 1 |
| **DH-10** | Contas: Claude por `setup-token` de um ano (P-AUTH2); perfis em `~/sandboxes/agent/auth-profiles` (P-AUTH3); ordem perfis → VM Manager (P-AUTH5). A recusa de chave de API (P-AUTH6) **já está decidida** pelo ajuste 5 (DA-19) | **Sim** nas três | perfis integrados e desligados | Onda 5 |
| **DH-12** | Quota para homologações reais (HUM-02, HUM-03, HUM-08): quantos prompts por lote; também fecha ou mantém P2 (aprovação real) e P3 (turno Codex de dono morto) | **Até 5 prompts por lote**, VM de teste, JSON arquivado | nada é habilitado em produção | Ondas 2, 5 e 6 |
| **DH-13** | Limpeza: remover worktrees de branches já integradas, apagar `docs/mission-control` (superada), destino de `docs/personal-os-vision` e dos arquivos soltos na raiz | **Sim**; a lista exata vem em HUM-05 e é você quem executa | nada é removido | qualquer momento |
| **DH-14** | Habilitar VM Manager e contas no serviço instalado (P-VM3, P-VM4) | só depois de HUM-02/HUM-03 `PASS` | desligados | Onda 5 |
| **DH-15** | OpenCode (F5) e Personal OS / Shared Brain | **Adiar**; a exportação de frentes (MEM-07) já deixa a ponte pronta | adiados | Onda 8 |
| **DH-16** | **HUM-01b:** um único comando de leitura dentro de cada VM de projeto (nível 2 de `auth-audit.sh` e nomes das chaves de configuração de sandbox e permissões). Fica fora de DH-11, que exclui operar VMs | **Sim, depois de ler o resultado de HUM-01**, em VMs escolhidas por você, nunca na VM reservada | SEC-03 e a parte de VM de SEC-06 ficam "validadas em simulação"; o método de autenticação por VM continua conhecido só pelo tamanho do arquivo | antes do Lote A |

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
| P-VM1 | VM Manager | **decidida** (DH-01 aprovada) |
| P-VM2 (ciente por run `unknown` ou bloqueio total) | VM Manager | **decidida** (DH-04): bloqueio; `stop` é permitido porque é a cerca; `remove` e troca de vínculo esperam a evidência |
| P-VM3, P-VM4 | VM Manager | DH-14, depois de HUM-01 e HUM-03 |
| P-AUTH1 | perfis | **decidida** (DH-01 aprovada) |
| P-AUTH2, P-AUTH3, P-AUTH5 | perfis | DH-10 |
| P-AUTH6 | perfis | **decidida** (ajuste 5): DA-19, SEC-06 |
| P-AUTH4 | perfis | DH-11 aprovada para o nível 1 (host); nível 2 em DH-16 |
| P-AP1 | Autopilot | **decidida** (DH-01): orquestração é do Forge; DA-08 |
| P-AP2 | Autopilot | DH-08 |
| P-AP3 (homologação A2) | Autopilot | sem objeto enquanto o motor não for integrado; a prova real passa a ser a do plano de controle (HUM-08) |
| P-AP4, P-AP5, P-AP6 | Autopilot | sem objeto (DA-08) |
| F5 OpenCode, Personal OS | master plan, estratégia | DH-15 |
