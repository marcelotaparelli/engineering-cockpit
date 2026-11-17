# Engineering Cockpit — Primeira onda de execução multiagente (Lote 0)

**Data:** 2026-11-17 · **Base:** `develop` `6cdab8498d9c7f09ee51859287eb66de989174c7` · **Estado:** **aprovada pelo operador (GO do Lote 0, revisão `ddebb14`)**; em execução. Estado vivo, decisões do GO e medições: [docs/tasks/wave-1/REPORT.md](../tasks/wave-1/REPORT.md)
**Documentos irmãos:** [DECISIONS](DECISIONS.md) · [MASTER-EXECUTION-PLAN](MASTER-EXECUTION-PLAN.md) · [MULTI-AGENT-EXECUTION](MULTI-AGENT-EXECUTION.md) · [TASK-BACKLOG](TASK-BACKLOG.md) · [TARGET-ARCHITECTURE](TARGET-ARCHITECTURE.md) · [ARCHITECTURE-AUDIT](ARCHITECTURE-AUDIT.md)

Procedência: **[V]** verificado por comando ou leitura de código nesta sessão · **[M]** medido · **[H]** hipótese a calibrar · **[A]** atestado do operador.

## 1. O que é esta onda

Dez tarefas que produzem o **Lote 0**: o primeiro conjunto integrável, escolhido para ser pequeno e para não poder quebrar nada que esteja rodando.

**Propriedade de segurança da onda (critério de aceite do lote):** nenhum arquivo que o serviço instalado carrega ou executa é modificado.

| Fato | Evidência |
| --- | --- |
| O serviço executa `scripts/cockpit start`, que carrega `src/index.ts` e o que ele importa | `tools/systemd/cockpit.service`, `scripts/cockpit` [V] |
| Os arquivos de `public/` são lidos **uma vez, na partida**, e servidos da memória | `src/server.ts:35-50` [V] |
| Esta onda só **acrescenta** arquivos em `src/`, `scripts/`, `tests/`, `fixtures/` e `docs/`, e modifica apenas `tests/frontend.test.ts` e `scripts/brand-visual-check.ts` (e, se o builder preferir, `scripts/f1-acceptance.ts`), nenhum deles carregado pelo serviço | escopo das tarefas, §4; conferido no fechamento pelo comando da §9.4 |

Consequência: o Lote 0 entra em `develop` sem restart, sem mudança de schema (continua v6), sem flag e sem tocar dados. Reverter é mover um ponteiro de branch.

**O que a onda entrega ao operador:**

1. O procedimento verificável da auditoria somente leitura no Arch, que define a gravidade do achado S1 (ajuste 1).
2. Backup e restauração verificados, como ferramenta pronta e ensaiada, antes de qualquer mudança de schema ou de local dos dados (ajuste 2).
3. A revisão semântica das três branches paradas, com veredito por arquivo (ajuste 4).
4. A resposta, por evidência e sem quota, sobre o que os CLIs expõem para cobrança, sandbox e permissões (ajustes 5 e DH-05).
5. Um gate confiável em fila única e as regras do processo dentro do repositório (ajustes 3 e 6).

**O que fica fora, de propósito:** qualquer mudança em `src/execution.ts`, `src/runtime-store.ts`, adaptadores, `public/`, `scripts/cockpit`, `tools/systemd/`; integração de qualquer branch antiga; qualquer coisa que rode no Arch por iniciativa de um agente.

## 2. Tarefas

`B` = vaga de builder (roda gate pesado) · `L` = vaga de leitura ou documento (não roda gate pesado). Risco R0–R3 conforme [MULTI-AGENT-EXECUTION §7.1](MULTI-AGENT-EXECUTION.md).

| ID | Entrega | Classe | Risco | Vaga | Modelo / effort | Revisão | Contexto | Depende de |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **OPS-01** | Procedimento verificável e coletor da auditoria somente leitura no Arch (só host) | CRÍTICA · PARALELA | R3 (roda no host do operador) | B | Sonnet / medium | Opus / high + delta | `/clear`; sem `/compact` | — |
| **FND-04** | Corrigir os dois testes intermitentes | PARALELA | R1 | B | Sonnet / low | Sonnet / medium | `/clear`; sem `/compact` | — |
| **FND-01** | Regras no repositório: `CLAUDE.md`, `AGENTS.md`, papéis, modelos de brief, handoff e métricas | PARALELA | R0 | L | Haiku / medium | coordenador (Fable) lê inteiro | `/clear`; sem `/compact` | — |
| **DATA-01a** | Desenho de backup e restauração (ADR-0010) | CRÍTICA · PARALELA | R3 (só documento) | L | Opus / high | coordenador + operador no relatório da onda | `/clear`; sem `/compact` | — |
| **INT-01a** | Revisão semântica de `feat/auth-profiles-p0` | CRÍTICA · PARALELA · somente leitura | R3 (revisão) | L | Opus / high | coordenador confere amostra | `/clear`; sem `/compact` | — |
| **INT-02a** | Revisão semântica de `feat/vm-manager` | CRÍTICA · PARALELA · somente leitura | R3 (revisão) | L | Opus / high | coordenador confere amostra | `/clear`; sem `/compact` | — |
| **ORCH-01a** | Revisão semântica de `feat/autopilot-1` e fronteira de extração | PARALELA · somente leitura | R1 (a branch não será integrada) | L | Sonnet / high | coordenador confere amostra | `/clear`; sem `/compact` | — |
| **PROV-05** | Contrato contra os CLIs reais, sem login e sem prompt | PARALELA | R1 | B | Sonnet / medium | Sonnet / medium | `/clear`; sem `/compact` | — |
| **FND-03** | Gate oficial em fila única, com medição (absorve FND-02) | DEPENDENTE | R1 | B | Sonnet / medium | Sonnet / medium | `/clear`; sem `/compact` | FND-04 integrada |
| **DATA-01b** | Implementação de backup e restauração, com ensaio | CRÍTICA · DEPENDENTE | R3 (dados) | B | Sonnet / high | Opus / high + adversarial + delta | `/clear`; `/compact` permitido só depois de marco verde commitado e handoff atualizado | DATA-01a aceita; FND-03 integrada |

Coordenação: Fable / high (briefs, conferência por amostra, relatório da onda). Integração: Sonnet / medium (papel Integrador). Nenhuma tarefa da onda exige decisão humana para começar.

### 2.1 Independentes e dependentes

- **Independentes entre si** (arquivos disjuntos, podem rodar ao mesmo tempo): OPS-01, FND-04, FND-01, DATA-01a, INT-01a, INT-02a, ORCH-01a, PROV-05.
- **Dependentes:** FND-03 (precisa dos testes intermitentes corrigidos para provar cinco execuções verdes) e DATA-01b (precisa do desenho aceito e de um gate confiável).
- **Humana, em paralelo:** HUM-01 (o operador roda o coletor no Arch) depende de OPS-01 revisada e integrada em `integration/next`.

## 3. Grafo de dependências

```mermaid
flowchart LR
  classDef hum fill:#fde68a,stroke:#92400e,color:#111
  classDef crit fill:#fecaca,stroke:#991b1b,color:#111
  classDef par fill:#bbf7d0,stroke:#166534,color:#111
  classDef later fill:#e5e7eb,stroke:#6b7280,color:#111

  AP(["Aprovação final do operador"]):::hum
  PREP["Preparação: integration/next, briefs, travas"]
  AP --> PREP

  PREP --> OPS01["OPS-01"]:::crit
  PREP --> FND04["FND-04"]:::par
  PREP --> FND01["FND-01"]:::par
  PREP --> D1A["DATA-01a"]:::crit
  PREP --> I1A["INT-01a"]:::crit
  PREP --> I2A["INT-02a"]:::crit
  PREP --> O1A["ORCH-01a"]:::par
  PREP --> P5["PROV-05"]:::par

  FND04 --> FND03["FND-03"]
  D1A --> D1B["DATA-01b"]:::crit
  FND03 --> D1B

  OPS01 --> HUM01(["HUM-01: operador no Arch"]):::hum

  D1B --> L0(["Lote 0: decisão do operador"]):::hum
  FND01 --> L0
  P5 --> L0
  I1A --> L0
  I2A --> L0
  O1A --> L0

  HUM01 -.->|"A1"| S1A["SEC-01a"]:::later
  P5 -.-> S6A["SEC-06a"]:::later
  I1A -.-> S6A
  I2A -.-> R1A["REL-01a"]:::later
  D1B -.-> D2["DATA-02"]:::later
```

Verde = paralela · vermelho = crítica · amarelo = humana · cinza = abertura da onda seguinte (não faz parte desta). Diagrama revisado à mão; não foi renderizado.

## 4. Fichas

Padrões de todas: base `int/ok-000` (ponta verde de `integration/next`), branch `task/<ID>-<slug>`, worktree `/worktrees/ck-<ID>`, duas tentativas pela mesma causa, handoff em `docs/tasks/<ID>.handoff.md` na própria branch, tokens e duração anotados no handoff. Ferramentas permitidas: leitura, edição, `git` local na própria branch, `bun` 1.4.4, Chromium local. Proibido a todas: rede, `msb`, `systemctl`, `claude` ou `codex` com prompt, escrita em `/workspace` ou em worktree alheio, variável de chave de API.

### OPS-01 — Procedimento verificável da auditoria no Arch
- **Slug / arquivos próprios:** `hum01` · `docs/arch/hum-01.md`, `scripts/hum-01-collect.sh`, `tests/hum-01-collect.test.ts` (novos).
- **Escopo (DH-11):** só comandos de leitura **no host**. Passos 1 a 8 de [MASTER-EXECUTION-PLAN §6](MASTER-EXECUTION-PLAN.md). Nenhum `msb exec`, nenhum `msb run`, nenhum comando dentro de VM. `auth-audit.sh` só no nível 1; `f1-accept real-readonly` sem `--with-login`.
- **Aceite:**
  1. `--print` lista cada comando que seria executado, sem executar nada.
  2. Teste estático: todo comando do coletor pertence a uma lista fechada; nenhuma ocorrência de `start`, `stop`, `restart`, `reload`, `kill`, `remove`, `create`, `exec`, `run`, `login`, `logout`, `enable`, `disable`, `daemon-reload`, `rm`, `mv`, `chmod`, `chown`; redirecionamento só para o diretório de saída.
  3. Arquivo de credencial só recebe `stat` (tipo, modo, dono, tamanho, data). Nunca é aberto, impresso, copiado, comparado nem resumido por hash.
  4. Cada passo é independente; pré-requisito ausente resulta em `NOT_VERIFIED`, nunca em `PASS`.
  5. Executado nesta VM, termina com código 2 e tudo `NOT_VERIFIED`.
  6. A saída vai para um diretório com `MANIFEST.sha256`; o relatório traz nomes e estados, nenhum valor de variável de ambiente, token ou caminho de credencial com conteúdo.
  7. O documento traz o SHA do commit, o SHA-256 do coletor e o passo de conferência que o operador faz antes de rodar (o script fica numa árvore que a VM de desenvolvimento enxerga; a conferência do hash contra o relatório de aprovação é o que torna o procedimento verificável).
- **Revisão (Opus / high):** tentar encontrar qualquer mutação de estado, qualquer leitura de conteúdo de credencial e qualquer valor sensível que possa aparecer na saída, inclusive nas ferramentas chamadas (`f1-accept real-readonly` lê `/proc/<pid>/environ` do serviço: conferir que nenhum valor é impresso).
- **Evidência máxima aqui:** T. O resultado real é HUM-01 (H).

### FND-04 — Testes intermitentes
- **Slug / arquivos:** `flakes` · `scripts/brand-visual-check.ts`, `tests/frontend.test.ts`.
- **Escopo:** portar a correção do commit `9b35c56` (hoje só em branches não integradas); fixar o relógio em `tests/frontend.test.ts:754-755`.
- **Aceite:** cada um dos dois testes, 30 execuções seguidas, 30 de 30; suíte completa verde. O handoff declara a causa de cada intermitência, não só o sintoma.
- **Parar e escalar:** se a causa de `sessionIn` não for o relógio, parar e passar para Sonnet / high com a evidência.

### FND-01 — Regras no repositório
- **Slug / arquivos:** `rules` · `CLAUDE.md`, `AGENTS.md`, `.claude/agents/*.md`, `docs/tasks/TEMPLATE-brief.md`, `docs/tasks/TEMPLATE-handoff.md`, `docs/tasks/METRICS.md` (novos).
- **Escopo:** até 80 linhas por arquivo de regras: proibições (push, merge fora de `integration/next`, `/workspace`, serviço, VMs, credenciais, quota, API paga, `git worktree prune`, `git gc --prune`, `git clean`), propriedade de arquivos, comandos, rótulos de evidência, idioma. Papéis com modelo e effort no cabeçalho de cada `.claude/agents/*.md`.
- **Aceite:** um agente novo, só com esses arquivos e um brief, não precisa perguntar regra. O coordenador lê os arquivos inteiros (são as regras; não há amostragem).

### DATA-01a — Desenho de backup e restauração (ADR-0010)
- **Slug / arquivos:** `backup-adr` · `docs/adr-0010-backup-restauracao.md` (novo).
- **Deve decidir:** quais bancos entram (os três de `develop` e os das branches); `VACUUM INTO` com o serviço vivo e o que isso garante; formato do manifesto (SHA-256, tamanho, `user_version`, contagem de linhas por tabela); como `restore` prova que o serviço não está vivo (a checagem de posse existente em `src/runtime-store.ts:285-346`); o que acontece com o diretório atual (`.pre-restore-<data>`, nunca apagado); permissões 0700/0600; recusa de destino dentro de árvore Git; plano de testes de falha.
- **Aceite:** cada decisão aponta para `arquivo:linha` do código atual ou declara hipótese; lista de casos de teste que a implementação terá de cobrir; nenhuma decisão depende de fato do Arch.
- **Humano:** o operador vê o ADR no relatório da onda. A aprovação dele é exigida para **usar** o backup em produção, não para integrar a ferramenta.

### DATA-01b — Implementação de backup e restauração
- **Slug / arquivos:** `backup` · `src/backup.ts`, `scripts/backup.ts`, `tests/backup*.test.ts` (novos), `docs/runbook.md` (seção nova), `docs/evidence/backup-ensaio-<data>.md`.
- **Não toca:** `scripts/cockpit` (o atalho `./scripts/cockpit backup` entra no lote seguinte), `src/runtime-store.ts`, `src/index.ts`. Invocação nesta onda: `bun --no-env-file scripts/backup.ts`.
- **Aceite** (ajustado pelo coordenador em 2026-11-17, decisão C1 do [relatório da onda](../tasks/wave-1/REPORT.md); os casos são os 35 do ADR-0010 §9, com 7 e 9 adiados): ida e volta em processo real com contagens e `PRAGMA integrity_check` iguais; ~~backup durante escrita concorrente~~ backup com processo segurando o banco é **recusado** (só modo frio nesta onda: a cópia com o serviço vivo faz commits do serviço falharem, medido); arquivo corrompido ou manifesto adulterado recusado; restauração com o serviço vivo recusada; destino dentro de árvore Git recusado; nenhum dado do operador usado nos testes.
- **Revisão (Opus / high):** três hipóteses de perda de dados tentadas com teste; revisão delta das correções.
- **Evidência máxima aqui:** T. Uso real fica para o lote seguinte, por ato do operador.

### INT-01a, INT-02a, ORCH-01a — Revisões semânticas (somente leitura)
- **Arquivos próprios:** `docs/reviews/auth-profiles-p0.md`, `docs/reviews/vm-manager.md`, `docs/reviews/autopilot-1.md`.
- **Regra:** nada é executado nem escrito dentro dos worktrees das branches revisadas (`/worktrees/cockpit-auth-profiles`, `/worktrees/cockpit-vm-manager`, `/worktrees/cockpit-autopilot`). Se for preciso rodar testes da branch, o revisor cria um worktree **destacado** na ponta dela (`git worktree add --detach /worktrees/ck-<ID>-src <sha>`).
- **Escopo exato**, medido nesta sessão [V] (arquivos **já existentes** em `develop` que cada branch modifica):

| Branch (ponta) | Atrás de `develop` | Arquivos existentes modificados | Linhas |
| --- | --- | --- | --- |
| `feat/auth-profiles-p0` (`e2f3a87`) | 0 commits | `public/app.js`, `scripts/brand-visual-check.ts`, `scripts/cockpit`, `src/artifact.ts`, `src/claude-adapter.ts`, `src/codex-adapter.ts`, `src/config.ts`, `src/execution.ts`, `src/fake-claude.ts`, `src/fake-codex.ts`, `src/index.ts`, `src/msb-transport.ts`, `src/provider.ts`, `src/server.ts`, `src/service.ts` | +183 −18 em 15 arquivos |
| `feat/vm-manager` (`d375b55`) | 8 commits | `public/app.js`, `public/index.html`, `public/style.css`, `scripts/cockpit`, `src/catalog.ts`, `src/config.ts`, `src/discovery.ts`, `src/execution.ts`, `src/index.ts`, `src/parser.ts`, `src/server.ts`, `tests/f2-m1-adversarial.test.ts` | +523 −17 em 12 arquivos |
| `feat/autopilot-1` (`44e61b2`) | 0 commits | `public/app.js`, `public/index.html`, `public/mission.js`, `scripts/brand-visual-check.ts`, `src/fake-claude.ts`, `src/fake-codex.ts`, `src/index.ts`, `src/server.ts` | +180 −6 em 8 arquivos |

- **Perguntas que cada relatório responde, por arquivo modificado:**
  1. Com a flag desligada, o comportamento é idêntico ao de `develop`? Responder `sim` (com o teste que prova), `não` (com a diferença) ou `não provado`.
  2. Que invariante o trecho toca: envio no máximo uma vez, `unknown` sem evidência, aprovação, VM reservada, guarda de `process.kill`, ambiente mínimo do `spawn`?
  3. Como o trecho se comporta com as decisões já tomadas: `unknown` bloqueia o projeto e parar a VM é a cerca (DH-04); política de aprovação enviada pelo Cockpit (DH-05); guarda de cobrança no núcleo (DA-19)?
  4. Há caminho em que a branch permite, facilita ou esconde cobrança por API?
  5. Que testes faltam para integrar desligada com segurança?
- **Específico de INT-01a:** tentar refutar cada correção A1–A16; os dois comportamentos ativos com a flag desligada (`provider_launch_failed`, espera de 200 ms no stderr); Codex com chave de API.
- **Específico de INT-02a:** a exceção nova na guarda estática de `process.kill` (`tests/f2-m1-adversarial.test.ts`); `src/parser.ts` e `src/discovery.ts` (mudam a descoberta de todos); `vmActivity`/`lockVm` contra a nova ocupação por `unknown`; o que os 8 commits de atraso mudam (conferir com `git merge-tree` contra `develop`).
- **Específico de ORCH-01a:** confirmar ou corrigir a lista do núcleo reaproveitável (~1 100 linhas, [AUDIT §5.3](ARCHITECTURE-AUDIT.md)); o que as mudanças em `src/server.ts` e `src/index.ts` fazem com a flag desligada. Escala para Opus / high se aparecer achado alto ou se a fronteira de extração for contestada.
- **Aceite:** todo achado com severidade, `arquivo:linha` e cenário de falha; veredito por arquivo; lista de correções exigidas antes de INT-01 e INT-02. O coordenador confere no código uma amostra de pelo menos três achados por relatório, incluindo o mais grave.

### PROV-05 — Contrato contra os CLIs reais, sem quota
- **Slug / arquivos:** `cli-contract` · `scripts/cli-contract.ts`, `fixtures/contract/`, `docs/providers/contract-<data>.md` (novos).
- **Ferramentas:** `codex` e `claude` instalados nesta VM [V], **sem login**, só com subcomandos que não enviam prompt (`--version`, `--help`, geração de esquema). Variáveis de chave de API ausentes (conferido nesta sessão: nenhuma no ambiente [V]) e conferidas de novo pelo script antes de cada chamada.
- **Deve responder, com fonte ou "não exposto":** como saber o método de autenticação **antes** de enviar o primeiro prompt, em cada CLI; que opções de sandbox e de permissões o protocolo estruturado aceita; que pedidos e notificações o Cockpit ignora; se há modelo e effort por turno; se há comando de compactação.
- **Aceite:** cada linha da tabela tem arquivo de esquema e caminho, ou "não exposto". Nenhuma afirmação sobre comportamento ao vivo (isso é HUM-08).
- **Parar:** se algum subcomando pedir login, abrir navegador ou tentar rede, interromper e registrar; não contornar.

### FND-03 — Gate oficial em fila única
- **Slug / arquivos:** `gate` · `scripts/gate.sh` (novo), opcionalmente `scripts/f1-acceptance.ts`, `docs/evidence/gate-<data>/`.
- **Escopo:** `scripts/gate.sh` roda `f1-accept hermetic` sob `flock` (um por vez na máquina), imprime resumo de uma tela, grava duração e o menor `MemAvailable` observado durante a execução. Dois modos: **tarefa** (o passo do manifesto não reprova a branch; o manifesto nunca é commitado em branch de tarefa) e **integração** (completo). Não altera `scripts/cockpit` nem `src/artifact.ts`.
- **Aceite:** dois gates disparados juntos, o segundo espera; cinco execuções consecutivas verdes em modo integração, com duração e memória registradas; a branch não contém commit em `docs/artifact.sha256`.
- **Absorve FND-02:** a regra "manifesto só na integração" vira modo do gate mais regra de G0, sem mudar como o manifesto é calculado.

## 5. Orçamento de tokens

**Estimativa** (teto por classe: S 80 mil, M 250 mil, L 600 mil; são hipóteses [H]) separada de **consumo medido**, que só existe para leitura.

| Tarefa | Execução (teto) | Revisão (teto) | Medido |
| --- | --- | --- | --- |
| OPS-01 | M · Sonnet | S · Opus | — |
| FND-04 | S · Sonnet | S · Sonnet | — |
| FND-01 | S · Haiku | — (coordenador) | — |
| DATA-01a | M · Opus | — (coordenador) | — |
| INT-01a | M · Opus | — | — |
| INT-02a | M · Opus | — | — |
| ORCH-01a | M · Sonnet | — | — |
| PROV-05 | M · Sonnet | S · Sonnet | — |
| FND-03 | M · Sonnet | S · Sonnet | — |
| DATA-01b | L · Sonnet | M + S (delta) · Opus | — |
| Integração | 6 × S · Sonnet | — | — |
| Coordenação | não estimada (sem amostra) | — | — |

- **Soma dos tetos [H]:** cerca de 3,6 milhões de tokens (Sonnet ≈ 2,4 M · Opus ≈ 1,2 M · Haiku ≈ 0,1 M). É teto, não previsão.
- **Única medição existente [M]:** sete leituras profundas por subagentes Sonnet na auditoria: 129 mil, 141 mil, 163 mil, 175 mil, 200 mil, 208 mil e 230 mil tokens (≈ 1,25 M no total, 2 a 3 minutos cada). Tarefas de escrita, de revisão Opus e de integração **não têm amostra**.
- **Como medir:** o total de tokens e a duração de cada agente vão para o handoff e para `docs/tasks/METRICS.md`. No fechamento da onda os tetos são recalculados com o que foi observado.
- **Preço e quota:** nenhum número é afirmado. Cada erro de limite do provider é registrado (hora, modelo, sessões ativas) e reduz o teto de paralelismo em 1 pelo resto do dia.
- **Regra de parada da onda:** se o consumo medido passar de metade da soma dos tetos com menos de metade das tarefas integradas, o coordenador para de abrir tarefas e reporta.
- **Sem API paga:** os agentes rodam na sessão do operador. Nenhuma tarefa usa chave de API; revisor de outro fornecedor (DH-09) continua desligado.

## 6. Critérios para interromper ou escalar

| Situação | Ação |
| --- | --- |
| Segunda falha pela mesma causa | parar, handoff, sessão nova com o modelo acima |
| Haiku precisa decidir comportamento, ou o diff saiu do escopo | Haiku → Sonnet |
| Falha em concorrência ou recuperação sem causa em uma sessão; necessidade de mudar contrato, schema ou máquina de estados; achado alto contestado | Sonnet → Opus |
| Conflito entre duas decisões de arquitetura; achado que invalida algo já integrado | Opus → coordenador |
| Estouro do teto da classe | parar; replanejar ou dividir |
| Teste que passava começa a falhar fora do escopo | parar; não "consertar de passagem" |
| Necessidade de tocar arquivo que não é próprio | parar; pedir ao coordenador |
| Qualquer comando que alcance serviço, VM, credencial, rede ou `/workspace` | parar imediatamente e reportar |
| Qualquer tarefa passaria a modificar arquivo carregado pelo serviço | sai da onda; volta ao backlog |
| Achado bloqueador numa revisão de branch | registrar; **não** corrigir a branch (ela tem dono); vira tarefa da onda seguinte |
| `NOT_VERIFIED` onde o aceite exige `PASS` | não integra; decisão do operador |

Escalar é handoff mais sessão nova, nunca a mesma sessão com outro modelo.

## 7. CPU, memória e concorrência adaptativa

**Linha de base medida nesta sessão [M]:** 4 vCPU; 3,94 GiB de RAM; sem swap; sem PSI (`/proc/pressure` não existe); `MemAvailable` ≈ 3,2 GiB e carga de 1 minuto ≈ 0,03 com uma sessão ociosa; um processo `claude` ocupa de 0,33 GiB (ocioso) a 0,44 GiB (com sete subagentes de leitura). A suíte completa levou 155 s com leitura concorrente. **Não medido:** memória da suíte, do typecheck e do Chromium; é o que FND-03 passa a registrar.

**Amostra** (somente leitura, sem instalar nada), anexada a `docs/tasks/wave-1/capacity.log`:

```bash
printf '%s load1=%s mem_avail_mb=%s claude_rss_mb=%s bun_rss_mb=%s\n' "$(date -u +%FT%TZ)" \
  "$(cut -d' ' -f1 /proc/loadavg)" "$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)" \
  "$(ps -C claude -o rss= | awk '{s+=$1}END{print int(s/1024)}')" "$(ps -C bun -o rss= | awk '{s+=$1}END{print int(s/1024)}')"
```

Quando: antes de abrir cada vaga; antes de cada gate pesado; a cada 10 minutos com dois builders ativos; no início e no fim de cada tarefa (vai para o handoff).

**Regra de admissão da onda:**

```
vagas_builder = min( teto, floor((MemAvailable − 1,2 GiB) / 0,6 GiB), vCPU − 1 )
teto = 2 builders + 2 vagas de leitura ou documento
gate pesado (suíte, aceite hermético, Chromium): 1 por vez, sempre, pela trava do gate
```

Com a linha de base: `min(2, 3, 3) = 2` builders.

| Condição | Ação |
| --- | --- |
| `MemAvailable` < 1,0 GiB (25 %) ou carga de 1 min > 4 | não abrir tarefa; adiar o próximo gate pesado |
| `MemAvailable` < 0,4 GiB (10 %) | a tarefa de menor prioridade para num commit `wip:` com handoff |
| Duas janelas de 10 min abaixo de 70 % dos limites | pode subir uma vaga (nunca acima do teto) |
| Cinco tarefas integradas sem falha por recurso | o teto de builders pode ir a 3 na onda seguinte |
| Erro de limite do provider | teto − 1 pelo resto do dia |
| Gate vermelho com `MemAvailable` mínimo < 0,4 GiB | resultado não conta; repetir sozinho antes de concluir qualquer coisa |

Leituras e revisões rodam, de preferência, como subagentes da sessão do coordenador: não criam processo novo [M]. Ninguém abre tarefa "para ocupar vaga". Reservas e divisores são hipóteses [H] e são recalculados com as medições de FND-03.

## 8. Ordem de execução

| Passo | Quem | O quê | Simultâneo com |
| --- | --- | --- | --- |
| **0** | operador | (pode ser já) comando único somente leitura da §11: responde de onde o serviço roda (A1) | tudo |
| **1** | coordenador | criar `integration/next` em `6cdab84` no worktree `/worktrees/ck-integration`; trazer `docs/architecture-master-plan`; marcar `int/ok-000`; escrever os dez briefs e a tabela de travas | — |
| **2** | agentes | **OPS-01 (primeira a ser implementada)** · FND-04 · INT-01a · DATA-01a | 2 builders + 2 leituras |
| **3** | agentes | revisão Opus de OPS-01 → integração · revisão e integração de FND-04 | conforme vagas |
| **4** | agentes | FND-03 (depois de FND-04) · PROV-05 · INT-02a · FND-01 | 2 builders + 2 leituras |
| **5** | operador | **HUM-01** no Arch com o coletor conferido por hash | qualquer passo seguinte |
| **6** | agentes | DATA-01b (depois de DATA-01a aceita e FND-03 integrada) · ORCH-01a | 1 builder + 1 leitura |
| **7** | agentes | revisão Opus e adversarial de DATA-01b → correções → delta → integração | — |
| **8** | coordenador | fechamento: conferência da §9.4, relatório da onda, métricas, tetos recalculados | — |
| **9** | operador | decisão do Lote 0: mover `develop` por fast-forward, ou não | — |

**Primeira tarefa:** OPS-01. Ela abre o caminho crítico humano e atende ao ajuste 1 sem tocar em nada que roda.

**Podem ocorrer ao mesmo tempo:** as oito tarefas independentes da §2.1, respeitado o teto de 2 builders + 2 leituras. Travas: nenhuma tarefa da onda divide arquivo com outra.

**Aguardam evidência do Arch (nenhuma está nesta onda):**

| Tarefa | Evidência | Origem |
| --- | --- | --- |
| SEC-01a (desenho da instalação por release) | A1: diretório do serviço e dos dados; se é montado em VM | passo 0 ou HUM-01 |
| HUM-04 (migrar a instalação) | A1, backup verificado e volta ensaiada | HUM-01 + lote seguinte |
| VM-01, VM-02 (vínculo real do VM Manager) | A3: verbos dos launchers, `msb start/stop/remove` | HUM-01 |
| AUTH-02 (montagem dos perfis) | A4, parte de host | HUM-01 |
| REL-04 (vocabulário de estados) | A6: estados reais de `msb list` | HUM-01 |
| OBS-03 (recursos por VM) | A5: processo de VMM identificável | HUM-01 |
| SEC-03 (política de aprovação) e a parte de VM de SEC-06 | A8 e o método de autenticação por VM: exigem **um comando de leitura dentro de VM** | HUM-01b, que precisa de autorização própria (fora do alcance de DH-11) |
| Relaxar "`unknown` bloqueia" para queda de transporte | A7: matar `msb exec` encerra o CLI na VM? | HUM-03, VM descartável |

**Entram assim que a evidência chegar, na onda seguinte:** SEC-01a (com A1), SEC-06a (com PROV-05 e INT-01a), REL-01a (com INT-02a), DATA-02, DATA-04, SEC-02a, MEM-01.

## 9. Integração

### 9.1 Regras (DH-02, com as restrições do operador)

- Agentes integram **somente** em `integration/next`. Nunca em `develop` ou `main`. Nunca `push`. Nunca deploy.
- `integration/next` **só avança por fast-forward para um commit que já passou no gate**. O Integrador faz o merge em HEAD destacado, a partir da última marca verde, roda o gate ali e só então avança a branch. Ela nunca fica vermelha e nunca precisa de `reset`.
- Toda tarefa nasce da última marca `int/ok-NNN`. Como só há marcas verdes, nenhuma tarefa nasce de base quebrada.
- Entra só o que tem revisão aprovada no nível de risco da tarefa (§2) e G0 limpo (o diff só toca os arquivos próprios).
- `docs/artifact.sha256` é regenerado só pelo Integrador, em commit próprio.

### 9.2 Sequência por tarefa

1. G0: `git diff --name-only int/ok-NNN...task/<ID>` contra a lista de arquivos próprios do brief.
2. `git checkout --detach int/ok-NNN` no worktree de integração; `git merge --no-ff task/<ID>`.
3. Conflito textual: `git merge --abort`; a tarefa volta ao dono, que refaz a base. O Integrador não resolve conflito em código.
4. Regenerar o manifesto se `src/`, `public/`, `tests/`, `fixtures/`, `scripts/` ou `tools/systemd/` mudaram.
5. Gate em modo integração. Só documentos (R0): G0 basta, sem gate pesado.
6. Verde: `git checkout integration/next && git merge --ff-only <commit>`; marca `int/ok-NNN+1`. Vermelho: nada avança; o commit de ensaio fica sem referência; a tarefa volta com o log.

### 9.3 Reversão

- Antes do Lote 0: nada a reverter fora de `integration/next`, que só contém commits verdes.
- Depois do Lote 0 em `develop` (ato do operador): voltar `develop` à marca `pre-lote-0`. Nenhum dado, schema ou serviço foi tocado.
- Branches de tarefa e worktrees não são apagados pelos agentes. A limpeza é lista para o operador (HUM-05).

### 9.4 Conferência de fechamento (coordenador, por comando)

```bash
# 1. nenhum arquivo carregado pelo serviço foi modificado, apagado ou renomeado
git diff --diff-filter=MDR --name-only 6cdab84..integration/next -- src public tools scripts/cockpit package.json bun.lock tsconfig.json
#    esperado: vazio

# 2. os arquivos novos de src/ não são importados pelo serviço
git grep -n "backup" integration/next -- src/index.ts src/server.ts src/execution.ts
#    esperado: vazio

# 3. o manifesto confere e o gate está verde no commit final
./scripts/cockpit artifact --check && scripts/gate.sh --integration
```

### 9.5 O que o operador recebe para decidir o Lote 0

SHA de `integration/next`; lista de merges com a marca de cada um; resultado dos gates; os três relatórios de revisão das branches; ADR-0010 e o ensaio de restauração; a tabela de contrato dos CLIs; tokens medidos por tarefa; resumo de capacidade; pendências. O comando de integração em `develop` é dele e só dele.

## 10. Preservação de contexto e histórico nesta onda

- Estado em arquivos: brief e handoff por tarefa, `LOCKS.md`, `METRICS.md`, `capacity.log`, relatório da onda. Qualquer agente retoma sem a conversa anterior.
- Commit `wip:` a cada passo verde; trabalho não commitado nunca é descartado em silêncio.
- Nenhum agente apaga branch, worktree, marca, evidência ou dado. `git worktree prune`, `git gc --prune`, `git clean`, `git stash` em `/workspace` e `git reset --hard` fora do próprio worktree são proibidos.
- Os dados do operador (`data/` no checkout de instalação) não são lidos nem escritos por nenhuma tarefa. Os testes de backup geram os próprios bancos.
- As branches antigas ficam intactas: as revisões leem, não corrigem.

## 11. Comando único e seguro para o Arch (passo 0)

Somente leitura; não reinicia nada, não toca VM, não abre credencial:

```bash
systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState
```

Responde A1: se `WorkingDirectory` for o checkout compartilhado com a VM de desenvolvimento, o achado S1 está confirmado e SEC-01a passa à frente da fila da onda seguinte.
