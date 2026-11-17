# Engineering Cockpit — Execução multiagente

**Data:** 2026-11-17 (revisão 2) · **Base:** `develop` `6cdab84` · **Estado:** direção aprovada para planejamento, com as condições de [DECISIONS §0](DECISIONS.md); nenhuma tarefa iniciada, nenhum agente de implementação executado
**Documentos irmãos:** [ARCHITECTURE-AUDIT](ARCHITECTURE-AUDIT.md) · [TARGET-ARCHITECTURE](TARGET-ARCHITECTURE.md) · [MASTER-EXECUTION-PLAN](MASTER-EXECUTION-PLAN.md) · [TASK-BACKLOG](TASK-BACKLOG.md) · [DECISIONS](DECISIONS.md) · [FIRST-WAVE](FIRST-WAVE.md)

Este documento define **como** o trabalho do plano mestre é executado por vários agentes ao mesmo tempo: papéis, modelos, worktrees, revisão, integração, orçamento de tokens e paralelismo. Ele trata do **processo de desenvolvimento do Cockpit**. O escalonador como *recurso do produto* está em [TARGET-ARCHITECTURE §8](TARGET-ARCHITECTURE.md) e na decisão DA-07.

Legenda de procedência usada em todos os documentos: **[V]** verificado no código ou por comando nesta auditoria · **[M]** medido nesta sessão · **[I]** inferido · **[H]** hipótese a calibrar.

---

## 1. Princípios

1. **O estado vive em arquivos e no Git, nunca na conversa.** Qualquer agente (ou o coordenador depois de um `/clear`) reconstrói a situação lendo `TASK-BACKLOG.md`, o brief e o handoff da tarefa, `git worktree list` e `git log`.
2. **Uma tarefa = um dono = uma branch = um worktree = um conjunto fechado de arquivos.** Paralelismo só existe entre tarefas cujos conjuntos de arquivos não se tocam.
3. **Quem escreve não certifica.** Revisão sempre em outra sessão, que recebe o diff e o brief, não o raciocínio do autor.
4. **Evidência antes de afirmação.** "Passou" exige comando, código de saída e resultado. Hermético e real nunca se confundem (§10).
5. **O modelo mais barato que faz o trabalho com qualidade**, exceto onde o erro custa dados, segurança ou uma ação destrutiva.
6. **O gargalo real é a atenção do operador e a máquina Arch**, não a capacidade dos agentes. O processo existe para gastar pouco de ambos.

## 2. O que já existe e é reaproveitado (não recriar)

| Ativo | Onde | Uso neste plano |
| --- | --- | --- |
| Template de brief de tarefa | `.agents/skills/agentic-engineering-team/assets/task-brief.md` [V] | base do brief (§4.2), com quatro campos a mais |
| Template de handoff | `…/assets/handoff.md` [V] | handoff obrigatório de toda tarefa (§9) |
| Tiers `quick / standard / critical` | `…/references/workflow.md` [V] | definem revisão e gates (§7) |
| Política de tokens | `…/references/token-policy.md` [V] | §11 a estende com números medidos |
| Papéis Codex (12 arquivos) | `.codex/agents/*.toml` [V] | mapeados na §3; os papéis Claude equivalentes são criados por FND-01 |
| Gate hermético completo | `./scripts/cockpit f1-accept hermetic` [V] | é o gate G4 (§8); não se escreve outro runner |
| Checks visuais em Chromium | `scripts/*visual-check.ts` [V] | G6 |
| Regras do operador | hoje só na memória do agente [V: não há `CLAUDE.md`/`AGENTS.md`] | passam para o repositório em FND-01 |

O que **falta** e este plano acrescenta: regras no repositório, branch de integração, propriedade de arquivos, gates por risco, classes de orçamento medidas, regra de revisão de correções e a regra de capacidade. Nenhum papel novo e nenhuma ferramenta nova além de um script de gate.

## 3. Papéis, modelos e effort

Modelos disponíveis confirmados nesta sessão: Fable, Opus, Sonnet, Haiku [V]. O Codex CLI está instalado na VM de desenvolvimento, sem login [V]; usá-lo como revisor de outro fornecedor consome quota e depende da decisão DH-09.

| Papel | Modelo | Effort | Faz | Não faz |
| --- | --- | --- | --- | --- |
| **Coordenador / Principal Architect** | Fable | high | decompõe, escreve briefs, mantém o backlog, decide integração a partir de evidências, escreve ADRs de fronteira | não implementa tarefas; não lê diffs grandes linha a linha (delega a revisão) |
| **Arquiteto crítico / Segurança** | Opus | high | desenho de schema, concorrência, fronteiras host/VM, modelo de ameaça, decisões irreversíveis | não faz implementação de rotina |
| **Builder** | Sonnet | medium (high se tocar `execution.ts`, `runtime-store.ts`, `msb-transport.ts`, `local-security.ts`) | implementa uma tarefa com testes | não muda contrato nem schema sem ADR aprovado |
| **Integrador** | Sonnet | medium | ensaio de merge em HEAD destacado, gate completo, regenera o manifesto, avança `integration/next` por fast-forward (§6.3) | não resolve conflito em código, textual ou semântico: devolve ao dono ou ao coordenador |
| **Testador / QA** | Sonnet | medium | testes de regressão, matriz de cenários, check Chromium | não altera produção |
| **Revisor independente** | Opus (critical) · Sonnet (standard) | high · medium | lê diff + brief, tenta refutar, devolve achados com `arquivo:linha` | não corrige o que revisa |
| **Adversarial** | Opus | high | 3 hipóteses de ataque por rodada, PoC local e hermética | nenhum teste ativo contra o serviço da 8787, VMs reais ou providers |
| **Escriba / Inspetor** | Haiku | low (medium para docs de procedimento) | docs simples, inventários, classificação, atualização de tabelas, portar correção já escrita | nada que decida comportamento |
| **Operador (humano)** | — | — | decisões DH-*, tudo que roda no Arch, merge em `develop`, push | — |

Ajustes à política inicial do operador, com o motivo:

- **"Desenvolvimento de funcionalidades: Sonnet medium ou high"** — mantido, mas o effort é decidido pelo **arquivo tocado**, não pelo tamanho da tarefa: os quatro arquivos acima concentram idempotência, recuperação e fronteira de processo.
- **"Testes rotineiros: Haiku"** — só para *portar* ou *estender* testes existentes. Teste novo de concorrência, recuperação ou segurança é Sonnet: um teste errado que passa é pior que nenhum.
- **"Revisão independente crítica: Opus"** — mantido, com uma regra nova (§7.3): correção de achado crítico recebe **revisão delta**. A auditoria encontrou duas branches com correções nunca revisadas (`feat/auth-profiles-p0` A1–A16; `feat/autopilot-1`, segunda rodada) [V].

## 4. Decomposição de tarefas

### 4.1 Regras de tamanho

Uma tarefa está bem cortada quando:

- cabe em **uma sessão sem `/compact`** (classe de orçamento S ou M, §11.1);
- altera no máximo **~400 linhas de produção** e **um** arquivo quente (§6.2);
- tem critério de aceite executável por comando;
- pode ser revertida com `git revert` de um intervalo, sem migração de dados irreversível (migração de schema é tarefa própria, tier critical).

Se não couber, o coordenador a divide em: **contrato** (ADR + tipos, Opus) → **implementação** (Sonnet) → **verificação** (Sonnet/Haiku). O contrato aprovado é o que permite que implementação e testes andem em paralelo.

### 4.2 Brief

`docs/tasks/<ID>.md`, a partir do template existente, com estes campos adicionais:

```
**Modelo / effort:** sonnet / medium
**Classe de orçamento:** M (teto 250k tokens; ver §11.1)
**Contexto:** /clear antes de começar · /compact proibido antes do handoff
**Risco:** R2 (ver §7.1)
**Arquivos próprios:** src/foo.ts, tests/foo.test.ts   (só estes podem aparecer no diff)
**Arquivos quentes travados:** src/server.ts
**Base:** int/ok-NNN (última marca verde de integration/next)
**Worktree / branch:** /worktrees/ck-<ID> · task/<ID>-<slug>
**Tentativas:** 2 pela mesma causa → parar e escalar (§12)
**Aprovação humana:** não | sim: <qual decisão DH-*>
```

O brief cita **caminhos e faixas de linhas**, nunca cola código nem transcrição. O brief é escrito pelo coordenador e é o único contexto que o builder recebe além do `CLAUDE.md`.

### 4.3 Classificação

| Classe | Significado | Regra |
| --- | --- | --- |
| **PARALELA** | conjunto de arquivos disjunto de tudo que está aberto | pode começar assim que houver capacidade |
| **DEPENDENTE** | precisa de um marco (contrato, merge, evidência) | só entra na fila quando o marco está em `integration/next` |
| **CRÍTICA** | toca segurança, dados, schema, aprovações, processos | Opus no desenho ou na revisão; revisão delta das correções |
| **HUMANA** | decisão do operador ou operação no Arch | agrupada em lotes (§13) |

## 5. Dependências

Três tipos, todos registrados no backlog:

1. **De contrato** — B consome um tipo, rota ou tabela que A define. Solução: A entrega primeiro só o contrato (ADR + tipos + teste de contrato), e B começa em seguida.
2. **De arquivo** — A e B editam o mesmo arquivo quente. Solução: sequência, nunca paralelo (§6.2).
3. **De evidência** — B só é seguro depois de um fato observado no Arch (ex.: sintaxe real de `msb stop`). Solução: a tarefa HUMANA que coleta o fato é a dependência; B não começa "na esperança".

Antes de liberar duas tarefas em paralelo, o coordenador confirma a independência com um comando, não por leitura:

```bash
git merge-tree --write-tree --name-only task/A task/B   # saída 0 = sem conflito textual
```

Conflito textual zero não prova ausência de conflito semântico; por isso o gate G5 roda a suíte na **árvore integrada**.

## 6. Worktrees e Git

### 6.1 Regras fixas

| Regra | Motivo |
| --- | --- |
| **Ninguém escreve em `/workspace`** (nem troca a branch, nem roda `git clean`, `git stash`, `git reset`) | é o checkout que o Arch enxerga; contém `data/` ignorado pelo Git com um banco `runtime-host` [V]. `git clean -fdx` ali apaga dados que o Git não recupera |
| **Proibido `git worktree prune`, `git gc --prune=now`, `git worktree remove --force`** | o repositório é compartilhado com o Arch; daqui os worktrees do Arch aparecem como `prunable` [V] e seriam apagados |
| Branch da tarefa: `task/<ID>-<slug>`; worktree: `/worktrees/ck-<ID>` | nome previsível permite recuperar o estado só com `git worktree list` |
| Base sempre a ponta de `integration/next` | evita o problema já vivido de branch criada de base antiga (`feat/vm-manager` está 8 commits atrás) [V] |
| Um agente por worktree; subagentes do mesmo agente não editam em paralelo no mesmo worktree | subagentes não isolam o sistema de arquivos |
| Dependências por worktree: `BUN_INSTALL_CACHE_DIR=/workspace/.cache/bun bun install --frozen-lockfile --ignore-scripts --offline` com Bun 1.4.4 no PATH | reprodutível e sem rede [M: usado nesta auditoria] |
| Dados de teste nunca no `data/` padrão de `/workspace`; cada worktree usa o seu `data/` (padrão do código) ou `COCKPIT_DATA_DIR` próprio | `src/config.ts:45` resolve `data/` relativo ao checkout [V] |
| `TMPDIR` padrão nos checks Chromium | caminho longo quebra o socket do Chromium (nota de sessões anteriores) |
| Commits pequenos, mensagem `tipo(escopo): resumo`; nunca `--amend` em commit já revisado; nunca `push`, nunca merge em `develop`/`main` | regra do operador |

### 6.2 Arquivos quentes

Arquivos que quase toda funcionalidade toca [V: interseção dos diffs das três branches não integradas]:

`src/server.ts` · `src/index.ts` · `src/execution.ts` · `src/config.ts` · `src/runtime-store.ts` · `public/app.js` · `public/index.html` · `scripts/cockpit` · `README.md` · `docs/master-plan.md` · `docs/artifact.sha256`

Regras:

- **Uma tarefa aberta por arquivo quente.** O backlog tem a coluna "trava"; o coordenador só libera uma tarefa se as travas dela estiverem livres.
- **`docs/artifact.sha256` nunca é commitado em branch de tarefa**; é regenerado só na integração (FND-03 dá ao gate um modo de tarefa em que o manifesto não reprova). Hoje ele é o único conflito em todos os merges testados e aparece em 27 de 94 commits [V].
- A tarefa SEAM-01/SEAM-02 (registro de módulos no servidor e de telas no frontend) existe justamente para **tirar** `server.ts`, `index.ts`, `app.js` e `index.html` dessa lista: depois dela, uma funcionalidade nova é um arquivo novo.
- `README.md` e `docs/master-plan.md` só são editados pelo Escriba em tarefas de fechamento de onda.

### 6.3 Branch de integração (DH-02 aprovada com restrições)

```
task/<ID>  ──revisada──▶  ensaio em HEAD destacado  ──gate verde──▶  integration/next  ──lote──▶  develop  ──▶  main
 (builder)                (Integrador)                               (só fast-forward)            (operador)    (operador)
```

Regras, todas verificáveis por `git log`:

1. Agentes integram **somente** em `integration/next`. Nunca em `develop` ou `main`. Nunca `push`. Nunca deploy.
2. `integration/next` **só avança por fast-forward para um commit que já passou no gate**. O Integrador faz o merge `--no-ff` em HEAD destacado a partir da última marca verde, roda o gate ali, e só então avança a branch e cria a marca `int/ok-NNN`. A branch nunca fica vermelha e nunca recebe `reset`.
3. Entra só branch com revisão aprovada no nível de risco da tarefa (§7.1) e G0 limpo.
4. Toda tarefa nasce da última marca `int/ok-NNN`.
5. Reversão: um ensaio que falha não deixa rastro na branch. Se um defeito aparecer depois, a correção é uma tarefa nova ou um `git revert` do merge, que passa pelo mesmo gate. Histórico integrado não é reescrito.
6. Branch antiga (`feat/*`) entra do mesmo jeito, depois da revisão semântica dela, e só com o recurso desligado e teste de equivalência.
7. `develop` é movido só pelo operador, por fast-forward, na decisão do lote ([MASTER §5](MASTER-EXECUTION-PLAN.md)).

### 6.4 Propriedade de arquivos

| Regra | Como se confere |
| --- | --- |
| Cada arquivo tem **um dono por vez**: a tarefa que o lista em "Arquivos próprios" no brief. Arquivo novo pertence a quem o cria | G0: `git diff --name-only int/ok-NNN...task/<ID>` ⊆ arquivos próprios |
| Arquivo quente (§6.2) exige também a trava em `docs/tasks/LOCKS.md`, que só o coordenador escreve | a trava é conferida antes de abrir a tarefa |
| `docs/artifact.sha256`: só o Integrador. `TASK-BACKLOG.md` §6, `LOCKS.md`, `METRICS.md`: só o coordenador. `README.md`, `docs/master-plan.md`: só o Escriba, no fechamento de onda | G0 |
| `package.json`, `bun.lock`, `tsconfig.json`: ninguém, sem decisão do operador (dependência nova é decisão humana) | G0 |
| Somente leitura para todo agente: `/workspace`; worktrees e branches de outras tarefas; branches antigas (`feat/*`, `hotfix/*`, `docs/*`); qualquer `data/`; comandos de manutenção do Git (`worktree prune`, `gc --prune`, `clean`) | regra em `CLAUDE.md`; o revisor confere o handoff |
| Precisou de arquivo que não é seu: **parar**, registrar no handoff e pedir. O coordenador amplia a posse (se o arquivo estiver livre) ou abre tarefa. Não existe "ajuste rápido" em arquivo alheio | — |
| O revisor não corrige o que revisa e não escreve na branch do autor | — |

### 6.5 Coordenação e conflitos

- **Canal único: arquivos.** Brief, handoff, `LOCKS.md`, backlog. Agentes não trocam mensagens entre si; o que um precisa do outro passa pelo coordenador, por escrito.
- **Conflito textual no ensaio de merge:** o Integrador aborta (`git merge --abort`) e devolve. O dono da tarefa que chegou depois refaz a base sobre a última marca verde e resolve na própria branch. O Integrador não resolve conflito em código.
- **Conflito semântico** (merge limpo, gate vermelho): nada avança. O coordenador atribui a correção à tarefa cujo merge quebrou; se a causa estiver em algo já integrado, vira tarefa nova (Opus no diagnóstico se envolver máquina de estados, schema ou segurança).
- **Duas tarefas querem o mesmo arquivo quente:** sequência pela ordem do backlog ([TASK-BACKLOG §3](TASK-BACKLOG.md)); nunca paralelo.
- **Divergência entre revisor e autor:** o coordenador decide com evidência; se não houver evidência que decida, vai para o operador.
- **Independência conferida por comando, antes de liberar em paralelo:** `git merge-tree --write-tree --name-only task/A task/B`.

## 7. Revisão

### 7.1 Por risco (ajuste 6)

O risco é dado pelo **que o diff pode quebrar**, não pelo tamanho. Na dúvida, sobe um nível.

| Risco | O diff toca | Desenho antes | Revisão depois | Gates | Tier da skill |
| --- | --- | --- | --- | --- | --- |
| **R0** | só documentos, sem nada executável | — | autor relê; coordenador confere o handoff | G0 | quick |
| **R1** | testes, ferramentas e scripts que o serviço não carrega e que não rodam no host do operador; código novo ainda não ligado a nada | — | 1 revisor Sonnet em sessão separada | G0–G4 | standard |
| **R2** | código de runtime atrás de flag desligada; rota de leitura; tela | nota de desenho no brief | 1 revisor Sonnet; Opus se tocar arquivo quente | G0–G6 + teste de equivalência com a flag desligada | standard |
| **R3** | aprovações, `msb`, processos, credenciais, cobrança, schema, backup, local dos dados, máquina de estados, concorrência; **qualquer coisa que rode no host do operador** (roteiros do Arch, `scripts/cockpit`, systemd) | ADR ou desenho por Opus | revisor Opus + rodada adversarial + revisão delta das correções | G0–G9 | critical |

Quem aprova o quê:

- **Entrar em `integration/next`:** a revisão do nível, mais o gate. É decisão de agente (coordenador), dentro destas regras.
- **Desenho R3 que muda regra de segurança, schema de forma não aditiva, local dos dados ou o que roda no host:** aprovação do operador **antes do código** (lista da §13).
- **Entrar em `develop`:** sempre o operador, pelo nível do lote (L0–L3, [MASTER §5](MASTER-EXECUTION-PLAN.md)).
- **Habilitar em produção:** sempre o operador, com G11 e, quando houver provider ou `msb`, G12.

### 7.2 Protocolo do revisor

1. Recebe: brief, `git diff base...task` e a lista de testes. **Não** recebe o resumo do autor.
2. Lê os testes primeiro: o que eles **não** cobrem?
3. Devolve achados com severidade, `arquivo:linha`, cenário de falha e como reproduzir. "LGTM" sem evidência não conta como revisão [regra já existente na skill].
4. O coordenador **verifica uma amostra** dos achados no código antes de aceitá-los ou descartá-los: revisores também erram (nesta auditoria, um relatório afirmou que o repositório não tinha remote; tem [V]).

### 7.3 Revisão delta (regra nova)

Toda correção de achado BLOCKER ou HIGH recebe uma segunda leitura **só do diff da correção**, por revisor diferente do primeiro quando o achado era de segurança. Sem isso a tarefa não integra. Custo típico: classe S.

### 7.4 Dívida de revisão herdada

Antes de integrar qualquer branch antiga, uma **revisão semântica** dela (ajuste 4), todas na primeira onda: INT-01a (`feat/auth-profiles-p0`, incluindo A1–A16 e os comportamentos ativos com a flag desligada), INT-02a (`feat/vm-manager`) e ORCH-01a (`feat/autopilot-1`, que não será integrada: a revisão fixa a fronteira do que se aproveita). O escopo exato, por arquivo, está em [FIRST-WAVE §4](FIRST-WAVE.md).

## 8. Gates de qualidade

| Gate | O que prova | Comando / procedimento | Onde roda | Natureza |
| --- | --- | --- | --- | --- |
| **G0 Escopo** | o diff só toca os arquivos do brief | `git diff --stat base...task` contra o brief | dev | determinístico |
| **G1 Tipos** | `tsc --noEmit` limpo | `bun run typecheck` | dev | hermético |
| **G2 Unitário dirigido** | os testes da tarefa passam | `bun --no-env-file test tests/<arquivos>` | dev | hermético |
| **G3 Regressão** | suíte inteira: 532 pass / 0 fail em `6cdab84` [M] | `./scripts/cockpit verify` | dev, fila única (§14) | hermético |
| **G4 Aceite hermético** | typecheck + suíte + drill E4 + 4 checks Chromium + manifesto | `./scripts/cockpit f1-accept hermetic` | dev, fila única | hermético |
| **G5 Árvore integrada** | G4 no merge em `integration/next` | idem, no worktree de integração | dev | hermético |
| **G6 Visual** | telas novas em Chromium real, 390/768/1024/1440 | `CHROMIUM=… bun scripts/<x>-visual-check.ts <dir>` | dev | simulado (Cockpit mock) |
| **G7 Adversarial** | 3 hipóteses de ataque refutadas com teste | testes em `tests/*adversarial*` + relatório | dev | hermético |
| **G8 Concorrência e recuperação** | corrida, `kill -9`, reabertura do banco, idempotência | testes com processos reais (`f1-service-process`, `e4-homologation`) + novos da tarefa | dev (Linux) | hermético com processos reais |
| **G9 Migração e histórico** | banco da versão anterior abre, migra e mantém o histórico; backup restaura | teste com fixture de banco real anonimizado (DATA-04) | dev | hermético |
| **G10 CLI real sem quota** | forma do protocolo contra o CLI real: `codex app-server generate-json-schema`, `claude --help`, `auth status` | script de contrato (PROV-05) | dev | real, sem prompt |
| **G11 Arch somente leitura** | serviço instalado, `msb`, launchers, unidades | `f1-accept real-readonly`, `vm-cli-audit`, `auth-audit.sh` | Arch, operador | real, sem mutação |
| **G12 Arch com provider real** | um fluxo de ponta a ponta com quota mínima | procedimento da fase, JSON arquivado em `docs/evidence/` | Arch, operador | real, consome quota (DH) |
| **G13 Artefato** | o que foi testado é o que será instalado | `./scripts/cockpit artifact --check` no commit do lote | dev e Arch | determinístico |

Regras de leitura dos resultados:

- **Pronto para integrar** = G0–G5 (e G6–G9 conforme o tier). **Pronto para habilitar em produção** exige G11 e, quando há interação com provider ou `msb`, G12. Um recurso que só tem G0–G9 é rotulado **"validado em simulação"** e fica atrás de flag desligada.
- `NOT_VERIFIED` nunca é lido como `PASS` [regra vigente do Tech Lead, mantida].
- Atestado do operador sem JSON é registrado como **A**, não como **H**.
- **Rollback:** cada lote integrado tem (a) tag `pre-<lote>` em `develop`, (b) backup verificado do diretório de dados (DATA-01) feito antes do primeiro start com schema novo, (c) flag que desliga o recurso. Reverter = parar o serviço, restaurar o backup se o schema mudou, `git checkout` da tag, iniciar.
- **Checkpoints de recuperação:** fim de cada onda = tag + backup + `artifact --check` + registro em `docs/evidence/`.

## 9. Recuperação de tarefas interrompidas

Toda tarefa mantém `docs/tasks/<ID>.handoff.md` **na própria branch**, atualizado a cada marco (não só no fim):

```
Status: in_progress | blocked | review | done
Feito: …            Falta: …
Commits: <sha>..<sha>
Verificação real: <comando> → <saída resumida>
Decisões tomadas e por quê: …
Próximo passo exato: …
Tokens/tempo observados: … (ou "não medido")
```

Retomada, por qualquer agente:

1. `git worktree list` e `git log --oneline base..task/<ID>` — o que existe.
2. Ler brief + handoff. **Não** tentar recuperar a conversa anterior.
3. `git status` no worktree: trabalho não commitado é inspecionado; se não passa em G1+G2, vai para um commit `wip:` e é reavaliado, nunca descartado em silêncio.
4. Rodar G2. Continuar do "Próximo passo exato".

Regra para o builder: **commit `wip:` a cada passo verde**, para que uma queda custe no máximo um passo. Operações com efeito externo não existem neste processo (sem push, sem serviço, sem VM), então retomar nunca duplica nada além de tokens.

### 9.1 Preservação de contexto e histórico (ajuste 3)

Invariantes do processo. Qualquer violação interrompe a tarefa.

1. **Nada é apagado por agente:** branch, worktree, marca, evidência, handoff, relatório de revisão, dado. A limpeza é uma lista para o operador (HUM-05), com "contida em `develop`: sim" conferido por comando.
2. **Histórico integrado não é reescrito:** sem `--amend`, `rebase` ou `reset` em commit que já está em `integration/next`.
3. **Trabalho não commitado nunca é descartado em silêncio:** vira commit `wip:` e é reavaliado.
4. **Os dados do operador são intocáveis:** nenhuma tarefa lê ou escreve o `data/` do checkout de instalação; testes geram os próprios bancos.
5. **O estado do plano vive no repositório:** backlog, travas, métricas, decisões e o relatório de cada onda. O coordenador grava antes de qualquer `/clear`.
6. **Decisão humana é registrada onde foi tomada:** [DECISIONS §0](DECISIONS.md) cita a data e a condição; atestado sem artefato é rotulado **A**.
7. **No produto:** nenhuma mudança de schema ou de local dos dados sem backup verificado e restauração ensaiada (DATA-01, DATA-02, G9); migrações aditivas; a memória operacional (MEM-01) não depende da VM nem da conta.

## 10. Hermético × real

| Rótulo | Significa | Pode sustentar |
| --- | --- | --- |
| **T** | testes e fakes no processo | integração com flag desligada |
| **S** | Chromium real contra Cockpit mock | aprovação de UI |
| **C** | CLI real, sem prompt e sem login (schemas, `--help`) | compatibilidade de forma do protocolo |
| **H** | executado no Arch com JSON arquivado e SHA | habilitar em produção |
| **A** | atestado do operador, sem artefato | registro; não fecha gate G11/G12 |

O backlog indica, por tarefa, o rótulo máximo que ela **pode** alcançar no ambiente de desenvolvimento, para que ninguém declare mais do que isso.

## 11. Política de tokens

### 11.1 Classes de orçamento

Calibração inicial com o que foi **medido na auditoria** [M] (sete subagentes Sonnet, leitura profunda de 2–4 mil linhas, relatório de ~1 600 palavras): 129k, 141k, 163k, 175k, 200k, 208k e 230k tokens (≈ 1,25 M no total), 2 a 3 min cada. São números de **leitura**; escrita, revisão Opus e integração ainda não têm amostra. Por isso todo orçamento do plano aparece como **estimativa (teto de classe)** em uma coluna e **medido** em outra, que começa vazia.

| Classe | Teto de tokens [H] | Perfil | Se estourar |
| --- | --- | --- | --- |
| **S** | 80k | inspeção, doc curto, portar correção, revisão delta | parar; a tarefa estava mal especificada |
| **M** | 250k | funcionalidade isolada com testes; auditoria de um módulo | parar e pedir replanejamento |
| **L** | 600k | mudança em arquivo quente com testes de recuperação; revisão critical | só com autorização do coordenador registrada no handoff |
| **XL** | — | não existe: dividir | — |

Os tetos são hipóteses. A medição é uma linha por tarefa em `docs/tasks/METRICS.md` (modelo criado em FND-01); no fechamento da primeira onda, e depois a cada 10 tarefas, os tetos são recalculados pelo percentil 80 observado por classe e modelo.

### 11.2 Como medir (sem inventar preço)

- **Subagentes:** o total de tokens e a duração chegam na notificação de término; o coordenador copia para o handoff.
- **Sessões próprias:** `/cost` (ou `/status`) ao fim da tarefa, copiado para o handoff.
- **Nos runs supervisionados pelo Cockpit:** `run_metrics` já grava tokens observados [V]; OBS-02 passa a guardar também `total_cost_usd` do Claude e a janela de contexto do Codex, hoje descartados [V].
- Métrica de referência: **tokens por tarefa integrada e não revertida**, por classe e modelo. Custo em dinheiro só quando o provider o informa; assinatura e API ficam separados.
- **Sem API paga (ajuste 5):** os agentes rodam na sessão do operador; nenhuma tarefa define ou usa variável de chave de API (conferido nesta VM: nenhuma no ambiente [V]); revisor de outro fornecedor (DH-09) fica desligado até decisão.
- Limites de quota: não há número confiável. Registra-se **cada ocorrência** de limite (hora, modelo, quantas sessões ativas) no handoff; três ocorrências no mesmo dia reduzem o teto de paralelismo em 1 (§14).

### 11.3 Contexto mínimo

- O agente recebe `CLAUDE.md` (curto, estável → cacheável) + brief. Nada de histórico do projeto.
- Referência a `arquivo:linhas` em vez de colar conteúdo. Investigações já feitas ficam nestes documentos de arquitetura: **não se repete auditoria**; quem precisar de um fato cita a seção.
- O prefixo estável (regras, contrato) vem primeiro e não muda entre tarefas, para aproveitar o cache de prompt quando o cliente o oferece.
- Saída de comandos: sempre filtrada (`| tail`, `grep`). A suíte completa imprime centenas de linhas; só o resumo interessa.
- Resultados de gate são reutilizados: se `integration/next` não mudou, G3/G4 não rodam de novo.

### 11.4 `/clear`, `/compact`, effort, tentativas

| Situação | Regra |
| --- | --- |
| Início de qualquer tarefa | sessão nova ou `/clear`. Contexto herdado de outra tarefa é custo sem benefício |
| Meio de tarefa S ou M | sem `/compact`. Se precisar, a tarefa estava grande: handoff e dividir |
| Tarefa L, depois de um marco verde commitado | `/compact` permitido **depois** de atualizar o handoff; nunca no meio de um diagnóstico com evidência só na memória |
| Coordenador | `/clear` ao fim de cada onda, depois de gravar backlog e decisões; `/compact` só se uma onda não couber |
| Revisor | sempre sessão nova: revisão com o contexto do autor não é independente |
| Effort `low` | localizar, inventariar, portar, formatar |
| Effort `medium` | implementar algo especificado, testes determinísticos |
| Effort `high` | concorrência, recuperação, segurança, schema, falha ambígua, revisão critical |
| Tentativas | **2** pela mesma causa. Na segunda falha igual: parar, registrar no handoff, escalar (§12). Nunca uma terceira "variação" |
| Interrupção imediata | teste passa a falhar fora do escopo; necessidade de tocar arquivo fora do brief; qualquer comando que alcance serviço, VM, credencial ou rede; estouro do teto de classe |
| Perda de contexto | protocolo da §9; é para isso que o handoff existe |

## 12. Escalonamento entre modelos

| De → para | Gatilho objetivo |
| --- | --- |
| Haiku → Sonnet | a tarefa exige decidir comportamento; 2 falhas iguais; o diff saiu do escopo; o teste escrito não falha quando o código é quebrado de propósito |
| Sonnet → Opus | 2 falhas iguais em concorrência/recuperação; achado HIGH de segurança contestado; necessidade de mudar contrato, schema ou máquina de estados; teste intermitente sem causa encontrada em uma sessão |
| Opus → Coordenador (Fable) | conflito entre duas decisões de arquitetura; mudança de fronteira entre módulos; achado que invalida uma tarefa já integrada |
| Qualquer → Operador | lista da §13 |

Escalar **não** é continuar a mesma sessão com outro modelo: é handoff + sessão nova com o modelo superior, que recebe o brief, o handoff e a evidência da falha.

Rebaixar também é regra: se uma tarefa Sonnet se revelar mecânica (ex.: repetir um padrão em 12 arquivos), o padrão é fixado em um arquivo e o resto vai para Haiku.

## 13. Quando pedir decisão humana

Sempre, sem exceção:

- mudança de escopo do produto ou de regra de segurança (aprovação, `msb`, credencial, reserva de VM);
- migração de schema que não seja aditiva; qualquer coisa que apague ou reescreva dado;
- habilitar uma flag no serviço instalado; qualquer operação no Arch;
- gasto de quota com provider real;
- dependência nova de runtime (hoje são zero [V]);
- divergência entre revisor e autor que o coordenador não resolve com evidência;
- `NOT_VERIFIED` em gate que a fase exigia como `PASS`.

Para o operador não virar gargalo, as perguntas vão em **lote, por escrito, com recomendação e padrão seguro**: cada item de [DECISIONS §3](DECISIONS.md) diz o que acontece se não houver resposta (o trabalho que não depende dela continua). As sessões no Arch também são lotes: um roteiro único, somente leitura sempre que possível, com um único comando por etapa e saída arquivada em `.cache/` (visível daqui).

## 14. Paralelismo adaptativo no desenvolvimento

### 14.1 O que limita de verdade

Medido na VM de desenvolvimento [M]: 4 vCPU, 3,9 GiB de RAM, sem swap, **sem PSI** (`/proc/pressure` não existe), sem limites de cgroup visíveis. Uma sessão `claude` com subagentes ocupa ~440 MB de RSS. A suíte completa leva **155 s** com sete subagentes lendo em paralelo, contra ~128 s registrados antes. Muitos testes dependem de relógio e de portas aleatórias [V].

Consequências:

- **Agentes pensando não pesam localmente** (a inferência é remota); o que pesa é a suíte, o typecheck e o Chromium.
- Duas suítes completas ao mesmo tempo nesta VM produzem falhas falsas por tempo. Portanto: **G3/G4/G5 passam por uma fila única** (um por vez).
- O teto de sessões independentes é dado pela RAM (sem swap, uma estourada mata processos).

### 14.2 Regra (o "escalonador" desta fase é uma regra + uma sonda)

```
vagas_builder = min( teto, floor( (MemAvailable − 1,2 GiB de reserva) / 0,6 GiB ) , vCPU − 1 )
teto inicial = 2          # sobe para 3 depois de 5 tarefas integradas sem falha por recurso
gate pesado (G3/G4/G5/G6): 1 por vez, sempre
```

- **Reserva** de 1,2 GiB: sistema, sessão do coordenador e uma suíte em execução [H; recalcular com a memória mínima livre que o gate de FND-03 passa a registrar].
- **Reduzir antes de sobrecarregar:** se `MemAvailable < 25 %` ou `loadavg(1 min) > vCPU`, não abrir tarefa nova e adiar o próximo gate pesado; se `MemAvailable < 10 %`, o coordenador pede handoff à tarefa de menor prioridade (ela para num commit `wip:`).
- **Aumentar devagar:** +1 vaga só depois de duas janelas de 10 min abaixo de 70 % dos limites (histerese simples; evita oscilar).
- **Limite do provider:** cada erro de limite reduz o teto em 1 pelo resto do dia (§11.2).
- **Prioridade:** a fila é ordenada por (1) desbloqueia outras tarefas, (2) caminho crítico, (3) prioridade do backlog. Nunca se abre tarefa "para ocupar vaga".
- **Arquivos:** uma vaga livre não autoriza abrir tarefa cuja trava esteja ocupada (§6.2).
- **Pausa e retomada seguras:** pausar = handoff + commit `wip:`; retomar = §9. Não há operação externa a duplicar.

A sonda, na primeira onda, é **um comando** somente leitura de `/proc` e `ps` ([FIRST-WAVE §7](FIRST-WAVE.md)), com quando amostrar e onde gravar. Ela **informa** o coordenador; não decide nem mata nada. O código reaproveitável (`sample()` de `src/autopilot-resources.ts`, branch `feat/autopilot-1` [V]) só entra no produto com OBS-01.

### 14.3 Alternativas

| Opção | Custo | Atende | Veredito |
| --- | --- | --- | --- |
| A. Número fixo de agentes | zero | não reduz sob pressão, não respeita gate único | rejeitada (é o que o operador pediu para evitar) |
| **B. Regra + amostra + fila única de gate** | um comando, a trava do gate e este documento | todos os oito requisitos, de forma manual-assistida | **adotada** |
| C. Controlador de admissão dentro do Cockpit (vagas com histerese, visível no Mission Control) | ~300 linhas, parte já existe no Autopilot | automatiza B para runs supervisionados pelo Cockpit | só com consumidor real (ORCH-02) |
| D. Escalonador completo no Cockpit (prioridade, caminho crítico, orçamentos, worktrees) | milhares de linhas; funde Cockpit e Forge | tudo | rejeitada: é política de orquestração, pertence ao Forge |
| E. Mais VMs em vez de mais agentes por VM | uma VM por frente de trabalho, operadas pelo próprio Cockpit | escala real e isola recursos | adotar quando o VM Manager estiver homologado (é o uso para o qual o produto existe) |

## 15. Como o coordenador não vira gargalo

1. **Limite de trabalho em curso do coordenador:** no máximo 3 tarefas em construção + 2 em revisão. Acima disso ele não consegue verificar evidências com rigor.
2. **Revisão delegada:** o coordenador não lê diffs inteiros; lê o relatório do revisor e confere uma amostra.
3. **Integração delegada** ao Integrador, em fila, com gate automático.
4. **Decisões pré-aprovadas por classe:** dentro de um ADR aprovado, o builder decide detalhes sem perguntar (nomes, estrutura interna, mensagens). O que exige pergunta está na §13 e só.
5. **Briefs escritos em lote** no início da onda, não um a um.
6. **Sessão curta:** o coordenador grava o estado e faz `/clear` a cada onda; ele também segue a §9.
7. **Contrato primeiro:** a tarefa de contrato é a única coisa sequencial de cada frente; o resto é paralelo.

## 16. Matriz de responsabilidade

R = executa · A = responde pelo resultado · C = consultado · I = informado

| Atividade | Operador | Coordenador (Fable) | Arquiteto/Seg. (Opus) | Builder (Sonnet) | Integrador (Sonnet) | Revisor | Escriba (Haiku) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Escopo do produto, decisões DH-* | **A/R** | C | C | I | I | I | I |
| Backlog, briefs, ordem | I | **A/R** | C | I | I | I | R (tabelas) |
| ADR de fronteira, schema, ameaça | C | A | **R** | C | I | C | I |
| Implementação + testes | I | A | C | **R** | I | I | I |
| Revisão standard / critical | I | A | R (critical) | C | I | **R** | I |
| Merge em `integration/next`, G5 | I | A | I | C | **R** | I | I |
| Homologação no Arch (G11/G12) | **A/R** | C (roteiro) | C | I | I | I | R (registro) |
| Merge em `develop`, tag, push | **A/R** | C | I | I | I | I | I |
| Habilitar flag em produção | **A/R** | C | C | I | I | I | I |
| Backup antes de mudança de schema | **A/R** (Arch) | C | C | I | I | I | I |
| Medição de tokens e recalibração | I | **A** | I | R (handoff) | R | R | R (consolidar) |
| Documentação de fechamento de onda | I | A | I | C | C | I | **R** |

## 17. Ciclo de uma tarefa (resumo operacional)

```mermaid
flowchart LR
  Q[Fila ordenada] -->|vaga + trava livres| B[Brief + worktree]
  B --> W[Builder: implementar, wip commits, G0-G2]
  W --> HO[Handoff]
  HO --> R{Revisão por tier}
  R -->|achados| W
  R -->|HIGH corrigido| RD[Revisão delta]
  RD --> I
  R -->|ok| I[Integrador: merge em integration/next + G5]
  I -->|falha| W
  I --> L{Lote completo?}
  L -->|sim| H[Operador: G11/G12 no Arch]
  H -->|PASS| FF[develop ff-only + tag]
  H -->|NOT_VERIFIED / FAIL| D[Registro + decisão]
  W -.->|2 falhas iguais| E[Escalar modelo]
  W -.->|gatilho §13| OP[Lote de decisões do operador]
```
