# Engineering Cockpit — Backlog de tarefas

**Data:** 2026-11-17 · **Base:** `develop` `6cdab84` · **Estado:** proposta; nenhuma tarefa iniciada
**Documentos irmãos:** [ARCHITECTURE-AUDIT](ARCHITECTURE-AUDIT.md) · [TARGET-ARCHITECTURE](TARGET-ARCHITECTURE.md) · [MASTER-EXECUTION-PLAN](MASTER-EXECUTION-PLAN.md) · [MULTI-AGENT-EXECUTION](MULTI-AGENT-EXECUTION.md) · [DECISIONS](DECISIONS.md)

## 1. Como ler

Cabeçalho de cada tarefa: `Classe · Prioridade · Modelo/effort · Orçamento · Contexto`.

- **Classe:** PARALELA (arquivos disjuntos de tudo que está aberto) · DEPENDENTE (precisa de um marco) · CRÍTICA (revisão de arquitetura ou segurança; pode acumular com as outras) · HUMANA (decisão do operador ou operação no Arch).
- **Prioridade:** P0 segurança e dados · P1 bloqueador ou caminho crítico · P2 valor diário · P3 melhoria.
- **Modelo:** F Fable · O Opus · S Sonnet · H Haiku. **Orçamento:** classes S/M/L de [MULTI-AGENT-EXECUTION §11.1](MULTI-AGENT-EXECUTION.md) (tetos são hipóteses até a calibração de FND-06).
- **Contexto:** `clear` = sessão nova, sem `/compact`; `clear+compact` = `/compact` permitido depois de um marco verde com handoff atualizado.
- **Famílias:** `SEC-02` nos outros documentos = `SEC-02a` + `SEC-02b`. `MC-1`, `MC-2`, `MC-3` são os nomes antigos do roteiro do Mission Control (`docs/mission-control.md`); aqui, `MC-02` e `MEM-*`.
- **Trava:** arquivo quente que a tarefa reserva ([MULTI-AGENT-EXECUTION §6.2](MULTI-AGENT-EXECUTION.md)). Duas tarefas com a mesma trava não rodam juntas.
- **Evidência máxima:** T hermético · S Chromium contra mock · C CLI real sem prompt · H Arch com artefato.

**Padrões que valem para toda tarefa, salvo indicação:**

| Campo | Padrão |
| --- | --- |
| Branch / worktree | `task/<ID>-<slug>` · `/worktrees/ck-<ID>` · base: ponta de `integration/next` |
| Ferramentas | leitura, edição, `git` local (sem push, sem merge fora da própria branch), `bun` 1.4.4, Chromium local para G6. Nunca: rede, `msb`, `systemctl`, `claude`/`codex` com prompt, `/workspace` |
| Gates | quick G0–G2 · standard G0–G5 (+G6 se houver tela) · critical G0–G8 (+G9 se houver schema) |
| Retry | 2 tentativas pela mesma causa → handoff + escalar um nível de modelo ([§12](MULTI-AGENT-EXECUTION.md)) |
| Saída | commits na branch, `docs/tasks/<ID>.handoff.md`, tokens e tempo observados |
| Aprovação humana | não, salvo indicação |

## 2. Grafo de dependências

```mermaid
flowchart TB
  classDef hum fill:#fde68a,stroke:#92400e,color:#111
  classDef crit fill:#fecaca,stroke:#991b1b,color:#111
  classDef par fill:#bbf7d0,stroke:#166534,color:#111

  DH(["Decisões DH-01..05, 11"]):::hum

  subgraph O0["Onda 0 — processo"]
    FND01[FND-01]:::par
    FND02[FND-02]:::par
    FND04[FND-04]:::par
    FND03[FND-03]
    FND05[FND-05]
    FND06[FND-06]:::par
    ORCH00[ORCH-00]:::par
    HUM05([HUM-05]):::hum
  end
  subgraph O1["Onda 1 — segurança e dados"]
    OPS01[OPS-01]:::par
    HUM01([HUM-01]):::hum
    SEC01[SEC-01]:::crit
    HUM04([HUM-04]):::hum
    SEC02a[SEC-02a]:::crit
    SEC02b[SEC-02b]:::crit
    DATA01[DATA-01]:::crit
    DATA02[DATA-02]:::crit
    DATA03[DATA-03]
    DATA04[DATA-04]:::par
    INT01a[INT-01a]:::crit
    PROV05[PROV-05]:::par
  end
  subgraph O2["Onda 2 — confiabilidade"]
    INT01[INT-01]
    REL01[REL-01]:::crit
    REL02[REL-02]:::crit
    REL03[REL-03]
    REL04[REL-04]:::par
    REL05[REL-05]:::crit
    REL06[REL-06]
    REL07[REL-07]
    REL08[REL-08]
  end
  subgraph O3["Onda 3 — integração e costura"]
    INT02[INT-02]:::crit
    INT03[INT-03]:::crit
    SEC03[SEC-03]:::crit
    SEC04[SEC-04]:::crit
    SEC05[SEC-05]
    SEAM01[SEAM-01]:::crit
    SEAM02[SEAM-02]
    STR01[STR-01]
  end
  subgraph O4["Onda 4 — memória"]
    MEM01[MEM-01]:::crit
    MEM02[MEM-02]
    MEM03[MEM-03]
    MEM04[MEM-04]
    MEM05[MEM-05]
    MEM06[MEM-06]
    MEM07[MEM-07]
    MC02[MC-02]
    HUM07([HUM-07]):::hum
  end
  subgraph O5["Onda 5 — VMs e contas"]
    VM01[VM-01]
    VM02[VM-02]:::crit
    VM03[VM-03]
    AUTH01[AUTH-01]:::crit
    AUTH02[AUTH-02]
    AUTH03[AUTH-03]
    HUM02([HUM-02]):::hum
    HUM03([HUM-03]):::hum
    HUM06([HUM-06]):::hum
  end
  subgraph O67["Ondas 6 e 7"]
    CTRL01[CTRL-01]:::crit
    CTRL02[CTRL-02/03]
    UX[UX-01..03]
    OBS01[OBS-01]
    OBS03[OBS-03]
    HUM08([HUM-08]):::hum
    ORCH01[ORCH-01]:::crit
    ORCH02[ORCH-02]:::crit
    ORCH03[ORCH-03]:::crit
  end

  DH --> FND02 & FND04 & OPS01 & INT01a & DATA01 & SEC01
  FND04 --> FND03
  FND02 --> FND03
  OPS01 --> HUM01
  SEC01 --> HUM04
  DATA01 --> DATA02 & DATA03 & HUM04
  DATA02 --> REL01
  DATA04 --> REL01
  INT01a --> INT01
  INT01 --> REL08 & INT02 & SEC03 & SEC05
  REL01 --> REL02 --> REL03 --> SEC02b
  REL01 --> REL06 & INT02 & MEM03
  DATA01 --> REL05
  REL03 --> REL07
  INT02 --> INT03 --> SEAM01 --> SEAM02
  INT03 --> SEC04
  PROV05 --> SEC03 & CTRL01
  MEM01 --> MEM02 & MEM05 & MEM06
  SEAM02 --> MEM02 & MC02 & VM03 & AUTH03 & UX
  MEM02 --> MEM03 & MEM04 & MEM07
  MEM02 --> HUM07
  HUM01 --> VM01 & AUTH02 & OBS03
  INT03 --> VM01
  VM01 --> VM02 --> HUM03
  INT01 --> AUTH01 --> HUM02
  AUTH02 --> HUM02
  HUM02 & HUM03 --> HUM06
  SEAM01 --> OBS01 --> ORCH02
  CTRL01 --> CTRL02 --> HUM08
  SEC03 --> HUM08
  SEC04 --> ORCH01
  REL01 --> ORCH01 --> ORCH02
  ORCH02 --> ORCH03
```

Verde = paralela desde o início · vermelho = crítica · amarelo = humana.

## 3. Travas de arquivos quentes

| Arquivo | Ordem das tarefas que o tocam |
| --- | --- |
| `src/execution.ts` | REL-01 → REL-02 → REL-03 → SEC-02b → REL-05 → INT-02 → INT-03 → SEC-04 → REL-07 |
| `src/runtime-store.ts` | DATA-02 → REL-01 (v7) → REL-05 → REL-06 → MEM-02 (v8) |
| `src/msb-transport.ts`, `src/codex-adapter.ts` | INT-01 → REL-08 → SEC-03 → SEC-05 → CTRL-02 |
| `src/claude-adapter.ts`, `src/claude-protocol.ts` | INT-01 → SEC-03 → MEM-05 → CTRL-02 |
| `src/server.ts`, `src/index.ts` | INT-01 → REL-06 → INT-02 → INT-03 → SEAM-01 (depois disso deixam de ser quentes) |
| `public/app.js`, `public/index.html` | SEC-02a → INT-01 → INT-02 → SEAM-02 (idem) |
| `src/config.ts`, `src/service.ts` | SEC-01 → DATA-03 → INT-01 → INT-03 |
| `scripts/cockpit` | FND-03 → DATA-01 → SEC-01 → INT-01 → INT-02 |
| `README.md`, `docs/master-plan.md` | FND-05, depois só o Escriba no fechamento de cada onda |
| `docs/artifact.sha256` | ninguém; só o Integrador (FND-02) |

## 4. Primeira fila de trabalho

Ordenada por desbloqueio. Teto inicial: **2 builders** (tarefas que rodam gate pesado) + até **2 tarefas de leitura ou documento** (não usam o gate). Um gate pesado por vez.

| Ordem | Tarefa | Vaga | Por que agora | Libera |
| --- | --- | --- | --- | --- |
| 1 | **FND-02** manifesto só na integração | builder | elimina o único conflito de todo merge | toda integração |
| 1 | **FND-04** testes intermitentes | builder | sem isso o gate não é confiável | FND-03 |
| 1 | **OPS-01** roteiro do Arch | leitura/doc | começa o caminho crítico humano | HUM-01 |
| 1 | **INT-01a** revisão delta dos perfis | leitura | dívida de revisão; pré-requisito da integração | INT-01 |
| 2 | **FND-03** gate oficial em fila única | builder | depois de FND-02 e FND-04 | G3–G5 de todas |
| 2 | **DATA-01** backup e restauração | builder | cabeça do caminho crítico de código | DATA-02, DATA-03, REL-01, HUM-04 |
| 2 | **FND-01** `CLAUDE.md` / `AGENTS.md` | leitura/doc | reduz contexto de todo agente seguinte | — |
| 2 | **MEM-01** contrato da memória (ADR + schema v8) | leitura/doc | contrato primeiro: libera a Onda 4 inteira | MEM-02, 05, 06 |
| 3 | **SEC-02a** cartão de aprovação na interface | builder | achado alto, arquivo livre | M2 |
| 3 | **SEC-01** instalação por release (desenho, depois código) | builder | achado mais grave | HUM-04 |
| 3 | **PROV-05** contrato contra CLIs reais sem quota | leitura/doc + script | responde o que os protocolos expõem | SEC-03, CTRL-01 |
| 3 | **DATA-04** fixture de banco de versão anterior | builder (curto) | pré-requisito de toda migração | REL-01 |
| 4 | **ORCH-00**, **FND-06**, **FND-05** | leitura/doc | medição e documentação coerente | calibração |

O que **não** entra na primeira fila, de propósito: tudo que toca `src/execution.ts` (espera DATA-01/02 e DH-04), integração de branches (espera INT-01a e DH-01) e qualquer tela nova (espera SEAM-02).

---

## 5. Tarefas

### Onda 0 — Fundação do processo

#### FND-01 — Regras do projeto no repositório
`PARALELA · P1 · H/medium · S · clear`
- **Descrição:** `CLAUDE.md` e `AGENTS.md` curtos (≤ 80 linhas) com: proibições (push, merge, `/workspace`, serviço, VMs, credenciais, quota, `git worktree prune`), comandos (Bun 1.4.4, instalação offline, gate), rótulos de evidência, formato de handoff, idioma dos relatórios. Papéis Claude equivalentes aos de `.codex/agents/`.
- **Entrada:** plano aprovado. **Slug:** `rules`. **Arquivos:** `CLAUDE.md`, `AGENTS.md`, `.claude/agents/*.md` (novos). **Conflito:** nenhum.
- **Testes:** G0. **Conclusão:** um agente novo, só com esses arquivos e um brief, executa FND-04 sem perguntar regra. **Evidência:** handoff de FND-04 citando o arquivo.

#### FND-02 — Manifesto de artefato só na integração
`PARALELA · P1 · S/medium · M · clear`
- **Descrição:** `docs/artifact.sha256` deixa de ser alterado em branches de tarefa (DA-16). `src/artifact.ts` passa a listar arquivos por `git ls-files` em vez da árvore de trabalho. G0 recusa diff que toque o manifesto. O Integrador o regenera no merge.
- **Entrada:** DH-02. **Slug:** `artifact`. **Arquivos:** `src/artifact.ts`, `tests/artifact*.ts`, runner do gate. **Conflito:** baixo.
- **Testes:** G1–G4; teste com arquivo não rastreado presente. **Conclusão:** `git merge-tree` de `develop` com as três branches não acusa conflito depois de removido o manifesto do diff. **Evidência:** saída dos três `merge-tree`. Tier standard.

#### FND-03 — Gate local oficial em fila única
`DEPENDENTE · P1 · S/medium · M · clear`
- **Descrição:** `./scripts/cockpit gate` = `f1-accept hermetic` com trava de arquivo (um por vez na máquina), resumo de uma tela e registro de duração. Workflow do GitHub opcional com o mesmo comando (DA-10).
- **Depende de:** FND-02, FND-04. **Slug:** `gate`. **Arquivos:** `scripts/cockpit` (**trava**), `scripts/f1-acceptance.ts`, `.github/workflows/verify.yml`. **Conflito:** médio (`scripts/cockpit`).
- **Testes:** dois gates disparados juntos: o segundo espera. **Conclusão:** 5 execuções consecutivas verdes. **Evidência:** os cinco relatórios em `docs/evidence/`. Tier standard.

#### FND-04 — Corrigir os dois testes intermitentes
`PARALELA · P1 · H/low (a) + S/low (b) · S · clear`
- **Descrição:** (a) portar a correção de `brand-visual-check` do commit `9b35c56` (existe só em `feat/auth-profiles-p0`); (b) `sessionIn` chama `Date.now()` duas vezes em `tests/frontend.test.ts:754-755`: fixar o relógio.
- **Slug:** `flakes`. **Arquivos:** `scripts/brand-visual-check.ts`, `tests/frontend.test.ts`. **Conflito:** baixo; avisar o Integrador de que (a) já existe na branch de perfis (mesmo conteúdo).
- **Testes:** cada teste 30 vezes em laço. **Conclusão:** 30/30. **Evidência:** contagem. **Escalonamento:** se (b) não for o relógio, parar e subir para Sonnet medium com a evidência.

#### FND-05 — Plano e README coerentes com `develop`
`DEPENDENTE · P2 · H/medium · S · clear`
- **Descrição:** linha de histórico em `docs/master-plan.md` apontando para `docs/architecture/`; corrigir D8 (implementada), "SQLite v5", contagem de testes; registrar ADR-0004 e o hotfix 0.167; README (F1 integrada, MC-1 integrado); `docs/mission-control-mc1.md` ("integrado, não homologado no Arch").
- **Depende de:** aprovação do plano. **Slug:** `docs-sync`. **Arquivos:** `README.md`, `docs/master-plan.md` (**travas**), `docs/mission-control-mc1.md`.
- **Testes:** `f1-acceptance-matrix` (confere referências). **Conclusão:** nenhuma afirmação de estado contradiz `git log`. Revisão do coordenador por amostragem.

#### FND-06 — Medição de tokens e calibração
`PARALELA · P2 · H/low · S · clear`
- **Descrição:** `docs/tasks/METRICS.md`: uma linha por tarefa concluída (ID, modelo, effort, classe, tokens, duração, tentativas, gate na primeira tentativa). Instrução no template de handoff. Regra de recalibração após 10 tarefas.
- **Slug:** `metrics`. **Arquivos:** `docs/tasks/`. **Conclusão:** as cinco amostras desta auditoria registradas como linha de base de leitura.

#### ORCH-00 — Sonda de capacidade
`PARALELA · P2 · S/low · S · clear`
- **Descrição:** `scripts/capacity.ts`, somente leitura de `/proc` e cgroup, imprime vagas pela regra da [§14.2](MULTI-AGENT-EXECUTION.md). Reaproveita `sample()` de `src/autopilot-resources.ts` (`feat/autopilot-1`), sem trazer o resto da branch.
- **Slug:** `capacity`. **Arquivos:** `scripts/capacity.ts`, `src/resources.ts` (novo), teste. **Conflito:** nenhum.
- **Testes:** `/proc` sintético; ausência de PSI devolve "não medido", nunca zero. **Conclusão:** roda nesta VM (sem PSI) e reporta os números medidos na auditoria.

#### HUM-05 — Limpeza de worktrees e branches integradas
`HUMANA · P3 · H/low prepara · S`
- **Descrição:** o Escriba produz a lista exata (branch, SHA, "contida em `develop`: sim") e os comandos; o operador executa no Arch. Inclui apagar `docs/mission-control` (superada) e decidir os arquivos soltos na raiz.
- **Humano:** DH-13. **Proibido ao agente:** remover qualquer worktree.

### Onda 1 — Segurança e preservação de dados

#### OPS-01 — Roteiro e coletor da sessão somente leitura no Arch
`PARALELA · P0 · S/low · S · clear`
- **Descrição:** `docs/arch/hum-01.md` + `scripts/hum-01-collect.sh` com os nove passos de [MASTER-EXECUTION-PLAN §6](MASTER-EXECUTION-PLAN.md): só comandos de leitura, saída em `.cache/hum-01/`, nenhum valor de credencial, cada passo independente.
- **Slug:** `hum01`. **Arquivos:** novos. **Testes:** `shellcheck` se disponível; execução nesta VM deve terminar com `NOT_VERIFIED` em tudo, nunca `PASS`.
- **Conclusão:** revisão Opus (tier critical: roda no host do operador) confirma que nenhum comando muta estado. **Evidência:** relatório do revisor.

#### HUM-01 — Sessão somente leitura no Arch
`HUMANA · P0`
- **Depende de:** OPS-01, DH-11. **Entrega:** `.cache/hum-01/*` → o Escriba arquiva em `docs/evidence/hum-01-<data>/` com SHA. **Responde:** pendências A1–A6 e A8 da [auditoria §10](ARCHITECTURE-AUDIT.md).

#### SEC-01 — Instalação por release imutável e dados fora do repositório
`CRÍTICA · P0 · O/high desenho → S/high código · L · clear+compact`
- **Descrição:** `service install --release <tag>` copia a árvore da tag para um diretório do operador, confere `artifact --check`, grava a unidade apontando para a cópia; `COCKPIT_DATA_DIR` passa a ter padrão em `$XDG_STATE_HOME` quando instalado; `msb` e `bun` por caminho absoluto com dono e modo conferidos; `doctor` recusa raiz ou dados dentro de árvore Git gravável.
- **Depende de:** DH-03; idealmente o passo 1 de HUM-01. **Slug:** `release-install`. **Arquivos:** `src/service.ts`, `src/config.ts`, `scripts/cockpit` (**travas**), `tools/systemd/cockpit.service`, `docs/runbook.md`.
- **Conflito:** médio (`config.ts`, `service.ts` também são tocados pelas branches).
- **Testes:** G0–G8; adversarial: symlink na raiz, `PATH` com diretório gravável, binário plantado em `tools/runtime`, diretório de dados dentro do repositório.
- **Conclusão:** em teste, um serviço instalado não lê nenhum byte da árvore de desenvolvimento. **Evidência:** T; H só depois de HUM-04. **Humano:** revisão do desenho antes do código.

#### HUM-04 — Migrar a instalação no Arch
`HUMANA · P0`
- **Depende de:** SEC-01, DATA-01 integrados (lote A). **Roteiro:** [MASTER-EXECUTION-PLAN §6](MASTER-EXECUTION-PLAN.md). **Evidência:** saída do `doctor` antes e depois.

#### SEC-02a — Cartão de aprovação fail-closed na interface
`CRÍTICA · P0 · S/medium · M · clear`
- **Descrição:** sem `summary`, com tipo desconhecido ou com entrada truncada, **não há botão de aprovar** (só rejeitar e abrir sessão); cartões reconciliados por chave (`approval_id`), preservando respostas, seleção e foco; erro de decisão permanece no cartão até nova ação; caracteres invisíveis e bidirecionais exibidos de forma visível.
- **Slug:** `approval-card`. **Arquivos:** `public/app.js` (**trava**), `public/style.css`, `tests/frontend.test.ts`. **Conflito:** médio com INT-01/INT-02 (outras regiões do arquivo); conferir com `merge-tree`.
- **Testes:** G0–G7; casos: `summary` nulo, tipo novo, truncado, evento de outra VM durante digitação, payload com RTL override.
- **Conclusão:** os cinco casos têm teste que falha em `6cdab84`. **Evidência:** T + S (check Chromium).

#### SEC-02b — Recusa no servidor de aprovação sem conteúdo completo
`CRÍTICA · DEPENDENTE · P0 · S/high · M · clear`
- **Descrição:** `decide` recusa `approve` quando a entrada foi truncada, o comando está ausente ou o tipo é desconhecido, mesmo se chamada direto pela API; `file_change` só é aprovável com diff disponível (ou fica "abra a sessão para revisar").
- **Depende de:** REL-03 (fila de `execution.ts`). **Slug:** `approval-server`. **Arquivos:** `src/execution.ts` (**trava**), adaptadores (marca `truncated`), testes.
- **Testes:** G0–G8. **Conclusão:** M2 do plano. **Revisão:** Opus + delta.

#### DATA-01 — Backup e restauração verificados
`CRÍTICA · P0 · O/high desenho → S/high · L · clear+compact`
- **Descrição:** `./scripts/cockpit backup [--dir]`: `VACUUM INTO` de cada banco do diretório de dados, manifesto com SHA-256, tamanho, `user_version` e contagem de linhas, `PRAGMA integrity_check`. `restore <dir>`: recusa com o serviço vivo (checagem de posse existente), valida manifesto, mantém o diretório atual como `.pre-restore-<data>`. Funciona com os bancos das branches.
- **Slug:** `backup`. **Arquivos:** `src/backup.ts`, `scripts/backup.ts` (novos), `scripts/cockpit` (**trava**, uma linha), `docs/runbook.md`.
- **Testes:** G0–G9; restauração em processo real; backup durante escrita concorrente; arquivo corrompido recusado; restauração com serviço vivo recusada.
- **Conclusão:** ida e volta com contagens e `integrity_check` iguais. **Evidência:** relatório de ensaio em `docs/evidence/`. **Humano:** não para integrar; sim para usar em produção (lote A).

#### DATA-02 — Cópia automática antes de migrar
`CRÍTICA · DEPENDENTE · P0 · S/high · M · clear`
- **Descrição:** ao abrir um banco de versão anterior, o store faz backup verificado antes da primeira transação de migração e recusa migrar se a cópia falhar.
- **Depende de:** DATA-01. **Slug:** `premigrate`. **Arquivos:** `src/runtime-store.ts` (**trava**). **Testes:** G9; falha de disco simulada → nada migra.

#### DATA-03 — `service upgrade` e runbook de upgrade
`DEPENDENTE · P1 · S/medium · M · clear`
- **Descrição:** recusa com execução ativa ou aprovação pendente (lista o que está vivo), backup, `artifact --check`, restart, espera saúde, relatório. Seção "Upgrade do Cockpit" no runbook.
- **Depende de:** DATA-01, SEC-01. **Slug:** `upgrade`. **Arquivos:** `src/service.ts` (**trava**), `scripts/service.ts`, `docs/runbook.md`. **Testes:** `fake-systemd`. Tier standard.

#### DATA-04 — Fixture de banco de versão anterior
`PARALELA · P1 · S/medium · M · clear`
- **Descrição:** gerar bancos v5 e v6 **reais** executando o código das tags correspondentes em modo mock, num worktree destacado (sem dado do operador), e guardá-los como fixture; teste de migração v5→v6→v7 sobre eles.
- **Slug:** `db-fixtures`. **Arquivos:** `fixtures/db/`, teste novo. **Conclusão:** hoje a migração só é testada com banco sintético ([auditoria O8](ARCHITECTURE-AUDIT.md)).

#### INT-01a — Revisão delta das correções A1–A16 dos perfis
`CRÍTICA · PARALELA · P1 · O/high · M · clear · somente leitura`
- **Descrição:** ler só o diff das correções em `feat/auth-profiles-p0` (worktree `/worktrees/cockpit-auth-profiles`), tentar refutar cada uma, e avaliar os dois comportamentos ativos com a flag desligada.
- **Saída:** relatório com achados `arquivo:linha`. **Conclusão:** nenhum BLOCKER/HIGH aberto, ou lista de correções para INT-01. **Humano:** DH-09 se o revisor for o Codex.

#### PROV-05 — Contrato contra os CLIs reais, sem quota
`PARALELA · P1 · S/medium · M · clear`
- **Descrição:** script que, com os CLIs instalados e **sem login nem prompt**, extrai o esquema do Codex (`app-server generate-json-schema`) e a ajuda do Claude, e responde por evidência: que pedidos e notificações o Cockpit ignora; se há modelo/effort por turno; se há comando de compactação; o que existe para sandbox e permissões. Produz a tabela "recurso × protocolo estruturado" que a auditoria deixou como "desconhecido".
- **Slug:** `cli-contract`. **Arquivos:** `scripts/cli-contract.ts`, `fixtures/contract/`, `docs/providers/contract-<data>.md`. **Conflito:** nenhum.
- **Ferramentas:** `codex` e `claude` só com subcomandos sem rede (`--version`, `--help`, geração de esquema). **Evidência máxima:** C.
- **Conclusão:** cada linha da tabela tem fonte (arquivo de esquema e caminho) ou "não exposto". **Não** grava frames reais do Claude: isso é HUM-08.

### Onda 2 — Bloqueadores operacionais e confiabilidade

#### INT-01 — Integrar perfis de autenticação, desligados
`DEPENDENTE · P1 · S/high (Integrador) · M · clear`
- **Descrição:** merge de `feat/auth-profiles-p0` em `integration/next` com as correções de INT-01a; teste de equivalência com a flag desligada, documentando os dois comportamentos que mudam mesmo assim; `scripts/cockpit` lista `auth-profiles`.
- **Depende de:** INT-01a, DH-01, FND-02. **Travas:** `msb-transport.ts`, `codex-adapter.ts`, `claude-adapter.ts`, `server.ts`, `index.ts`, `config.ts`, `service.ts`, `app.js`, `scripts/cockpit`.
- **Testes:** G5 na árvore integrada (esperado ≥ 618). **Evidência:** T. **Conclusão:** nenhum caminho novo ativo com a flag desligada além dos dois documentados.

#### REL-01 — `unknown` mantém a exclusividade; "ciente" e `abandoned` (schema v7)
`CRÍTICA · DEPENDENTE · P0 · O/high desenho → S/high · L · clear+compact`
- **Descrição:** DA-11. `unknown` conta como ocupação do projeto (exceto VM comprovadamente parada); `dispatch_unconfirmed` mantém o vínculo para associar `run.started` tardio; novo estado terminal `abandoned` e `acknowledged_at`; índices `runs(status)`, `sessions(project_id)`; migração v6→v7.
- **Depende de:** DATA-02, DATA-04, DH-04. **Slug:** `unknown-holds`. **Arquivos:** `src/execution.ts`, `src/runtime-store.ts` (**travas**), `src/provider.ts`, `src/server.ts` (rota de abandonar), testes.
- **Testes:** G0–G9; novo: fake-codex que responde `turn/start` depois do prazo → projeto bloqueado, evento tardio associado.
- **Conclusão:** teste do invariante "um escritor" cobre os três caminhos de `unknown`. **Revisão:** Opus antes e depois + delta. **Humano:** DH-04.

#### REL-02 — Checagem de órfão fail-closed no envio
`CRÍTICA · DEPENDENTE · P1 · S/medium · S · clear`
- **Descrição:** `startRun` usa a leitura estrita do ledger e recusa com `process_ledger_unavailable`. **Depende de:** REL-01 (fila). **Arquivos:** `src/execution.ts` (**trava**), `src/process-ledger.ts`. **Testes:** ledger ilegível → envio recusado, dashboard continua de pé.

#### REL-03 — Falha de evento visível; aviso de pedido não suportado no journal
`DEPENDENTE · P1 · S/high · M · clear`
- **Descrição:** `eventId` do aviso sem o método cru (hoje contém `/` e é rejeitado); falha ao tratar evento leva o run a `unknown(event_handling_failed)`; `#lost` protegido; registro de rejeição não tratada no processo.
- **Depende de:** REL-02. **Arquivos:** `src/execution.ts` (**trava**), `src/index.ts`. **Testes:** o teste e2e passa a conferir o journal e a conversa, não só o dashboard. Tier critical (máquina de estados).

#### REL-04 — Descoberta tolerante por VM
`PARALELA · P1 · S/medium · M · clear`
- **Descrição:** estado desconhecido do `msb list` vira `unknown` **naquela VM** (não operável), sem derrubar a descoberta. **Arquivos:** `src/parser.ts`, `src/model.ts`, `src/dashboard.ts`, rótulos em `public/`. **Conflito:** baixo. **Testes:** 30 VMs com uma em estado novo. **Nota:** o vocabulário real de estados vem de HUM-01.

#### REL-05 — SQLite: WAL, `busy_timeout` e escrita coalescida
`CRÍTICA · DEPENDENTE · P1 · O/high desenho → S/high · L · clear+compact`
- **Descrição:** DA-15. Inclui revisar a checagem de posse por `/proc` com arquivos `-wal`/`-shm`, o backup e a leitura concorrente de ferramentas; `touchSession` em memória com descarga limitada.
- **Depende de:** DATA-01, REL-03 (fila). **Arquivos:** `src/runtime-store.ts`, `src/execution.ts` (**travas**).
- **Testes:** G8, G9; tempestade de deltas com contagem de transações antes e depois. **Conclusão:** medição registrada; `kill -9` no meio de escrita não perde transição confirmada.

#### REL-06 — Projeções sem N+1, recuperação de SSE limitada, poda do journal
`DEPENDENTE · P2 · S/high · L · clear+compact`
- **Descrição:** uma consulta por janela para "último run por sessão"; projeção memorizada pela sequência do journal; laço de recuperação para ao fechar e envia `resync` acima de um limite; poda com retenção configurável; teste de carga (100 mil linhas de journal, 30 VMs).
- **Depende de:** REL-01. **Arquivos:** `src/dashboard.ts`, `src/mission-control.ts`, `src/runtime-store.ts`, `src/server.ts` (**travas**), `public/app.js` (tratar `resync`). **Conclusão:** número de consultas por atualização medido antes e depois.

#### REL-07 — Itens de confiabilidade de baixa severidade
`DEPENDENTE · P3 · S/medium · M · clear`
- **Descrição:** chave de idempotência em `POST /api/sessions`; marca `delivery_unconfirmed` em aprovação; transbordo do buffer pré-bind leva a `unknown`; vocabulário fechado para erros internos; fechamento de conexões Codex ociosas; `flock` na posse do banco. Pode ser dividida. **Depende de:** REL-03.

#### REL-08 — Transporte Codex robusto
`DEPENDENTE · P1 · S/high · M · clear`
- **Descrição:** limite de stderr por janela, não por vida da conexão; pedidos não suportados recebem recusa explícita quando o esquema permitir (senão aviso persistido, REL-03); prazo por método; aviso de histórico truncado; detalhe de erro RPC classificado.
- **Depende de:** INT-01 (mexe nas mesmas funções), PROV-05 (o que pode ser recusado). **Arquivos:** `src/msb-transport.ts`, `src/codex-adapter.ts` (**travas**), `src/fake-codex.ts`. **Evidência máxima:** T + C; comportamento ao vivo em HUM-08.

### Onda 3 — Integração do existente e costura

#### INT-02 — Integrar o VM Manager, desligado
`CRÍTICA · DEPENDENTE · P1 · S/high (Integrador) + revisão O · L · clear+compact`
- **Descrição:** trazer `feat/vm-manager` (8 commits atrás) para `integration/next`; reconciliar `vmActivity`/`lockVm` com a nova ocupação por `unknown` (REL-01); revisar a exceção da guarda estática de `process.kill`; migrar `vm-audit` para o registro único quando SEC-04 existir.
- **Depende de:** INT-01, REL-01, DH-01. **Travas:** `execution.ts`, `server.ts`, `index.ts`, `config.ts`, `app.js`, `index.html`, `scripts/cockpit`.
- **Testes:** G5 (esperado ≥ soma das suítes); teste de equivalência com a flag desligada. **Evidência:** T + S.

#### INT-03 — Guarda única, flags unificadas e ligação VM ↔ perfil
`CRÍTICA · DEPENDENTE · P1 · O/high desenho → S/high · L · clear+compact`
- **Descrição:** um `guard` decide "pode mexer nesta VM agora" para ciclo de vida e troca de vínculo; `COCKPIT_FEATURES` aceito no arquivo de ambiente do serviço; criar VM resolve o perfil, excluir desfaz o vínculo; teste de intercalação entre troca de vínculo e operação de VM.
- **Depende de:** INT-02. **Travas:** `execution.ts`, `config.ts`, `service.ts`.

#### SEC-03 — Política de aprovação enviada pelo Cockpit
`CRÍTICA · DEPENDENTE · P0 · O/high desenho → S/high · L · clear+compact`
- **Descrição:** DA-12, segunda metade. Codex: política de sandbox e de aprovação explícitas por thread. Claude: configuração de permissões controlada pelo Cockpit, sem herdar regras de permissão da VM. Detecção de "executou sem pedir" também no Codex. Campos obrigatórios por versão (hoje ausência passa).
- **Depende de:** PROV-05 (o que os protocolos aceitam), INT-01, DH-05. **Arquivos:** adaptadores (**travas**).
- **Evidência máxima:** T + C. **Só é declarada efetiva depois de HUM-08**, com provider real.

#### SEC-04 — Registro único de decisões humanas
`CRÍTICA · DEPENDENTE · P1 · O/high desenho → S/high · L · clear+compact`
- **Descrição:** DA-18. `ledger.sqlite` append-only com encadeamento por hash: ator (sessão), ato, alvo, HMAC da entrada exata, hora; espelho no journald; fora da retenção; aprovações, interrupções, abandono, grants, operações de VM e trocas de vínculo escrevem nele.
- **Depende de:** INT-03. **Arquivos:** `src/ledger.ts` (novo), ganchos em `execution.ts` (**trava**) e módulos. **Testes:** adulteração de uma linha é detectada; retenção não toca o registro.

#### SEC-05 — Defesa em profundidade
`DEPENDENTE · P2 · S/medium · M · clear`
- **Descrição:** ambiente mínimo em `msb list`; guarda de VM reservada no argv do Codex; diretórios do `PATH` do serviço com dono e modo; limite de login que rejeita antes de comparar; endurecimento systemd proposto como **comentário e roteiro** (ativação só depois de teste no Arch); GETs com efeito colateral passam a POST.
- **Depende de:** INT-01. Tier critical na revisão.

#### SEAM-01 — Contrato `CockpitModule` e manifesto de arquivos públicos
`CRÍTICA · DEPENDENTE · P1 · O/high desenho → S/high · L · clear+compact`
- **Descrição:** [TARGET-ARCHITECTURE §4.1](TARGET-ARCHITECTURE.md). Migrar Mission Control, perfis e VM Manager para o contrato; rotas de módulo passam obrigatoriamente pela mesma autenticação, CSRF e nonce; a lista fixa de `server.ts:36-43` vira manifesto.
- **Depende de:** INT-03. **Travas:** `server.ts`, `index.ts` (última vez).
- **Testes:** G0–G8; teste gerado que percorre **todas** as rotas de módulo sem credencial, sem CSRF e sem nonce e espera recusa. **Conclusão:** um módulo de exemplo entra sem editar `server.ts` nem `index.ts`.

#### SEAM-02 — Registro de telas, rotas por hash, `core.js`, `checkJs`
`DEPENDENTE · P1 · S/high · L · clear+compact`
- **Descrição:** [TARGET-ARCHITECTURE §9](TARGET-ARCHITECTURE.md). Migrar Mission Control, catálogo, sessão e painel de VMs. **Depende de:** SEAM-01. **Travas:** `app.js`, `index.html` (última vez).
- **Testes:** todos os checks Chromium existentes sem alteração de expectativa; novo: Voltar e link direto. **Evidência:** T + S.

#### STR-01 — Limpeza estrutural
`DEPENDENTE · P3 · H/medium (mecânico) + S revisão · M · clear`
- **Descrição:** remover `run-coordinator.ts`; `SnapshotStore` fora do runtime; runners de homologação para `tools/`; pastas `core/`, `providers/`, `modules/`. Só `git mv` e imports. **Depende de:** SEAM-01 (nenhuma branch antiga pendente).

### Onda 4 — Visibilidade e continuidade

#### MEM-01 — Contrato da memória operacional (ADR + schema v8)
`CRÍTICA · PARALELA · P1 · O/high · M · clear · só documento`
- **Descrição:** ADR-0008 com tabelas, invariantes ("nada sem fonte"), API, regras de retenção e o teste de preservação de contexto. Parte da [TARGET-ARCHITECTURE §5.B](TARGET-ARCHITECTURE.md). **Saída:** ADR + tipos TypeScript + casos de teste descritos. **Humano:** aprovação do ADR.

#### MEM-02 — Frentes de trabalho: store, API e tela
`DEPENDENTE · P2 · S/high · L · clear+compact`
- **Depende de:** MEM-01, SEAM-02, DATA-02. **Arquivos:** módulo `memory` (novo), `src/runtime-store.ts` (**trava**, migração v8), `public/workstreams.js`. **Testes:** G0–G9, G6. **Conclusão:** criar frente, associar sessão, escrever nota; sobrevive a restart.

#### MEM-03 — "Ciente", abandonar e trabalho parado como fato
`DEPENDENTE · P2 · S/medium · M · clear`
- **Descrição:** ações na fila de atenção; marca "sem eventos há X" e "frente sem execução há Y" com limiar configurável; nota de bloqueio. **Depende de:** REL-01, MEM-02. **Teste obrigatório:** nenhum texto de julgamento ("travado", "abandonado") sem ação do operador.

#### MEM-04 — Próxima ação e bloco de contexto para sessão nova
`DEPENDENTE · P2 · S/medium · M · clear`
- **Descrição:** ao abrir sessão numa frente, o operador vê e edita um bloco (objetivo, últimas decisões, próxima ação) antes de enviar; nada é injetado sem ele ver. **Depende de:** MEM-02.

#### MEM-05 — Plano relatado pelo agente e subagentes
`DEPENDENTE · P2 · S/high · M · clear`
- **Descrição:** `TodoWrite` (Claude) e itens de plano (Codex) viram `run_tasks`; `parent_tool_use_id` separa subagentes. Lição registrada: itens concluídos do Claude trazem o **resultado** em `text`; nunca usá-lo como progresso. **Depende de:** MEM-01, SEC-03 (fila dos adaptadores). **Arquivos:** `claude-protocol.ts`, `codex-adapter.ts` (**travas**), `run-progress.ts`.

#### MEM-06 — Histórico observado do Codex guardado no Cockpit
`DEPENDENTE · P2 · S/high · M · clear`
- **Descrição:** itens do Codex passam pela mesma transcrição sanitizada e limitada do Claude, para que recriar a VM não apague a conversa vista. **Depende de:** MEM-01. **Atenção:** retenção e volume (medir).

#### MEM-07 — Exportação de frente
`DEPENDENTE · P3 · H/medium · S · clear`
- **Descrição:** `GET` em Markdown e JSON; sem segredos (mesma sanitização). **Depende de:** MEM-02.

#### MC-02 — Lista de execuções, linha do tempo, todas as sessões ativas
`DEPENDENTE · P2 · S/medium · M · clear`
- **Depende de:** SEAM-02, REL-06. **Evidência:** T + S.

#### HUM-07 — Dia de uso real e registro
`HUMANA · P2`
- **Descrição:** critério 1 da V1 (ainda aberto) mais a memória: um dia com Codex e Claude em ≥ 2 projetos; no dia seguinte, conferir se as frentes dizem onde tudo parou. **Evidência:** `docs/evidence/` com contadores `reliability` e capturas.

### Onda 5 — VMs e contas em produção

#### VM-01 — Arquivo de vínculo real e roteiro de homologação
`DEPENDENTE · P2 · S/medium · M · clear`
- **Depende de:** HUM-01 (A3), INT-03. **Saída:** exemplo de vínculo preenchido a partir da auditoria, para o operador ratificar; roteiro de HUM-03. **Humano:** DH-14.

#### VM-02 — Ajustes do VM Manager depois da auditoria
`CRÍTICA · DEPENDENTE · P2 · S/high + revisão O · M · clear`
- **Descrição:** remover ou vincular `create` conforme existir caminho sem TTY; resolver a trava que persiste quando o comando deixa processo na sessão; simplificar o que a auditoria mostrar desnecessário. **Depende de:** VM-01.

#### VM-03 — Tela de VMs como módulo, com facetas
`DEPENDENTE · P2 · S/medium · M · clear`
- **Depende de:** SEAM-02. **Descrição:** um cartão por VM com estado, conta, saúde, recursos e ações.

#### AUTH-01 — Tipo de cobrança por perfil e recusa por divergência
`CRÍTICA · DEPENDENTE · P0 · O/high desenho → S/high · M · clear`
- **Descrição:** P-AUTH6. Vale para Codex e Claude, **com ou sem perfil** (usar `apiKeySource` do Claude e o método de conta do Codex); padrão: recusar chave de API. **Depende de:** INT-01, DH-10. **Testes:** adversarial com variável de ambiente plantada na VM simulada.

#### AUTH-02 — Montagem e instalação do launcher a partir dos launchers reais
`DEPENDENTE · P2 · S/medium · M · clear`
- **Depende de:** HUM-01 (A4). **Saída:** comandos exatos e roteiro H1–H7 de HUM-02.

#### AUTH-03 — Tela "Contas"
`DEPENDENTE · P2 · S/medium · M · clear`
- **Depende de:** SEAM-02, INT-03. **Regra de texto:** dizer o que cada verificação prova ("token presente" ≠ "autenticado").

#### HUM-02 — Homologação de contas (instância isolada, login real)
`HUMANA · P2` · **Depende de:** AUTH-01, AUTH-02, DH-12. Inclui renovação simultânea por duas VMs sobre virtiofs.

#### HUM-03 — Homologação do VM Manager (VM descartável)
`HUMANA · P2` · **Depende de:** VM-02, DH-12. Inclui o teste A7 (matar `msb exec` e observar o CLI dentro da VM), que decide se DA-11 pode ser relaxada.

#### HUM-06 — Habilitar em produção
`HUMANA · P2` · **Depende de:** HUM-02 e HUM-03 `PASS`, DH-14.

### Ondas 6, 7 e 8

Detalhadas em brief na abertura de cada onda; os campos essenciais já estão fixados.

| ID | Título | Classe · Pri | Modelo/effort · Orç. · Contexto | Depende de | Arquivos principais | Aceite | Evid. máx. |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CTRL-01 | Contrato de provider v2 (`RunOptions`, capabilities, limpar vazamentos JSON-RPC) | CRÍTICA · P2 | O/high · M · clear · só desenho | PROV-05 | `src/provider.ts`, ADR-0009 | cada opção nova aponta para uma linha de PROV-05 | — |
| CTRL-02 | Modelo e effort por sessão e por turno | DEPENDENTE · P2 | S/high · L · clear+compact | CTRL-01, SEC-03 | adaptadores, `execution.ts`, tela de sessão | escolha registrada no journal; provider recusa valor inválido sem derrubar a sessão | T + C; H em HUM-08 |
| CTRL-03 | `/compact` e `/clear` como ações nomeadas | DEPENDENTE · P3 | S/medium · M · clear | CTRL-02 | adaptadores | só se PROV-05 mostrar suporte; ação no journal | idem |
| CTRL-04 | Spike de terminal (sessão separada, atrás de flag) | CRÍTICA · HUMANA · P3 | O/high · M · só relatório | DH-06 + lista concreta do que fez falta | — | relatório com custo, risco e recomendação; nenhum código em `develop` | — |
| UX-01 | Dado velho, rolagem, foco, erros persistentes | DEPENDENTE · P2 | S/medium · M · clear | SEAM-02 | telas | stream caído marca os dados; leitura não é interrompida | T + S |
| UX-02 | Teclado e acessibilidade | DEPENDENTE · P3 | S/medium · M · clear | SEAM-02 | telas, CSS | aprovar/rejeitar por teclado com confirmação; `main`, `h1`, regiões vivas pontuais | T + S |
| UX-03 | Escala da conversa e das listas | DEPENDENTE · P3 | S/high · M · clear | SEAM-02 | `session.js` | 10 mil itens sem travar; DOM limitado | T + S |
| OBS-01 | Módulo Recursos (host) e saúde com profundidade | DEPENDENTE · P2 | S/medium · M · clear | SEAM-01, ORCH-00 | módulo `resources` | "não medido" quando a fonte falta; `/api/health` cobre banco, `msb`, módulos | T |
| OBS-02 | Uso, custo informado e janela de contexto | DEPENDENTE · P2 | S/medium · M · clear | SEC-03 (fila) | adaptadores, `run_metrics` | custo só quando o provider informa; assinatura e API separados | T; H em HUM-08 |
| OBS-03 | CPU e memória por VM | DEPENDENTE · P3 | S/medium · M · clear | HUM-01 (A5) | módulo `resources` | só entra se o processo de VMM for identificável; senão a tarefa é cancelada | H |
| HUM-08 | Homologação real: aprovação e pergunta com frames gravados, Codex 0.167 ao vivo, modelo/effort, política de aprovação | HUMANA · P1 | — | SEC-03, CTRL-02, DH-12 | `docs/evidence/` | fecha P2; SEC-03 passa a "efetiva" | H |
| ORCH-01 | `control-plane.v1`: envio idempotente, fila de decisões, evidência | CRÍTICA · P2 | O/high desenho → S/high · L · clear+compact | REL-01, SEC-04, DH-08 | módulo `control-plane`; extração de `feat/autopilot-1` | um cliente HTTP externo envia, observa e reconcilia sem tocar o banco; não decide aprovações | T |
| ORCH-02 | Admissão por capacidade com histerese e reserva | CRÍTICA · P2 | O/high desenho → S/medium · M · clear | ORCH-01, OBS-01 | módulo `control-plane` | única ação é não iniciar; teste de oscilação | T |
| ORCH-03 | Um escritor por worktree | CRÍTICA · HUMANA · P3 | O/high desenho → S/high · L | DH-07, INT-03 | `execution.ts`, descoberta | dois agentes no mesmo repositório em worktrees distintos; nunca no mesmo | T; H depois |
| ORCH-04 | Tela de capacidade e fila | DEPENDENTE · P3 | S/medium · M · clear | ORCH-02, SEAM-02 | tela | mostra vagas, pressão e motivo | T + S |
| REL-09 | Reconciliar Claude pela transcrição na VM | CRÍTICA · P3 | O/high · só desenho | HUM-03 | — | decisão registrada: fazer ou não | — |
| OPT-01 | OpenCode | HUMANA · P3 | — | DH-15 | — | — | — |
| OPT-02 | Consumo da exportação por um Shared Brain | HUMANA · P3 | — | DH-15, MEM-07 | — | — | — |

## 6. Estado

Mantido só pelo coordenador, neste arquivo, na branch de integração.

| Onda | Abertas | Em curso | Em revisão | Integradas | Homologadas |
| --- | --- | --- | --- | --- | --- |
| 0 | 8 | 0 | 0 | 0 | 0 |
| 1 | 12 | 0 | 0 | 0 | 0 |
| 2 | 9 | 0 | 0 | 0 | 0 |
| 3 | 8 | 0 | 0 | 0 | 0 |
| 4 | 9 | 0 | 0 | 0 | 0 |
| 5 | 9 | 0 | 0 | 0 | 0 |
| 6–8 | 18 | 0 | 0 | 0 | 0 |
