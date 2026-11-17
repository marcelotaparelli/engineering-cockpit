# Lote 0 — fechamento da primeira onda

**Data:** 2026-11-17 · **Base:** `develop` `6cdab8498d9c7f09ee51859287eb66de989174c7` (não modificado) · **Último commit com gate:** `int/ok-012` = `45f55bb4bf9461e26d0688932ec8e0abd76d0571`
**Estado:** as dez tarefas do plano estão em `integration/next`, mais SEC-01a (antecipada pelo operador) e FND-04b (acrescentada). Nenhum merge em `develop`, nenhum push, nenhum deploy. A decisão de mover `develop` é do operador.

Rótulos: **[V]** verificado por comando ou leitura · **[M]** medido · **[I]** inferido · **[H]** hipótese · **[A]** atestado do operador.

## 1. Commits integrados

| Marca | Commit | Tarefa | Conteúdo | Gate |
| --- | --- | --- | --- | --- |
| `int/ok-000` | `b571f26` | preparação | plano (`ddebb14`), regras comuns, briefs | G0; manifesto confere |
| `int/ok-001` | `80ae6b8` | INT-01a | revisão de `feat/auth-profiles-p0` | só documentos |
| `int/ok-002` | `49e2cb1` | DATA-01a | ADR-0010, backup e restauração | só documentos |
| `int/ok-003` | `3f53154` | SEC-01a | ADR-0011, instalação por release (proposta) | só documentos |
| `int/ok-004` | `811b881` | INT-02a | revisão de `feat/vm-manager` | só documentos |
| `int/ok-005` | `f833e28` | FND-01 | `CLAUDE.md`, `AGENTS.md`, papéis, modelos | só documentos |
| `int/ok-006` | `cd31d8b` | PROV-05 | contrato dos CLIs: script, 12 fixtures, tabela | hermético PASS (trava manual) |
| `int/ok-007` | `674a01a` | FND-04 | dois testes intermitentes | hermético PASS (trava manual) |
| `int/ok-008` | `d427780` | ORCH-01a | revisão de `feat/autopilot-1` e fronteira | só documentos |
| `int/ok-009` | `ac2a1c9` | FND-04b | handoff (não reproduzido, sem mudança de código) | só documentos |
| `int/ok-010` | `cff4add` | FND-03 | `scripts/gate.sh` e teste | `gate.sh --integration` PASS |
| `int/ok-011` | `f59ca1c` | OPS-01 | coletor mínimo da auditoria, teste, procedimento | `gate.sh --integration` PASS |
| `int/ok-012` | `45f55bb` | DATA-01b | backup, verificação e restauração; testes; runbook; Emenda 1 do ADR-0010 | `gate.sh --integration` PASS |

Os commits depois de `int/ok-012` em `integration/next` são só documentos (`docs/tasks/**` e uma linha de estado em `docs/architecture/README.md`). `develop` é ancestral de `integration/next`: um fast-forward é possível [V].

### Conferência de fechamento (FIRST-WAVE §9.4) [V]
1. Arquivos carregados pelo serviço modificados, apagados ou renomeados (`src`, `public`, `tools`, `scripts/cockpit`, `package.json`, `bun.lock`, `tsconfig.json`): **nenhum**.
2. Único arquivo novo em `src/`: `src/backup.ts`. **Não é importado** por `src/index.ts`, `src/server.ts` nem `src/execution.ts`, nem por nenhum outro arquivo de `src/`.
3. Manifesto confere no commit final. Schema continua **v6** (`src/runtime-store.ts:12`).
4. Arquivos já existentes modificados em todo o lote: `docs/artifact.sha256` (integrador), `docs/runbook.md` (só acréscimo), `scripts/brand-visual-check.ts`, `tests/frontend.test.ts`.
5. `/workspace`: `develop` em `6cdab84`, mesmos três arquivos não rastreados do início.

**Propriedade de segurança da onda cumprida:** o Lote 0 entraria em `develop` sem restart, sem mudança de schema, sem flag e sem tocar dados. Reverter é mover um ponteiro de branch.

## 2. Testes e revisões

**Último gate (`45f55bb`) [M]:** typecheck limpo; suíte **664 pass / 0 fail** (eram 532 na base); ensaio de recuperação PASS; quatro verificações com Chromium (23/23, 23/23, 12/12, 52/52); manifesto. 290 s; menor `MemAvailable` 2 229 MB.
**Gates completos na onda [M]:** 12 PASS (2 com trava manual, 6 em `--task`, 3 em `--integration`, 1 `--task` do DATA-01b); 1 com falha só no passo do manifesto, por construção (branch de tarefa em modo integração); 1 interrompido pelo coordenador a pedido do operador (`NOT_VERIFIED`, nada avançou).

| Tarefa | Risco | Revisão | Resultado |
| --- | --- | --- | --- |
| OPS-01 | R3 | Opus / high, **quatro rodadas**, sonda executada | 6 altos nas rodadas 1 e 2; coletor reescrito com escopo mínimo (Opus); final **aprovado**, sem alto nem médio |
| DATA-01b | R3 | Opus / high adversarial, **quatro rodadas** | nenhuma sonda fez a ferramenta perder dados; 2 altos e 3 médios corrigidos; os cinco pontos do operador **atendidos**; final **aprovado** |
| DATA-01a, SEC-01a | R3 (documento) | coordenador leu inteiro; delta relido | 3 achados no ADR-0011 corrigidos; modo vivo retirado do ADR-0010 |
| INT-01a, INT-02a, ORCH-01a | revisão | coordenador conferiu no código 3 achados de cada, incluindo o mais grave | todos procedem; ORCH-01a escalada a Opus, fronteira ratificada com ajustes |
| PROV-05, FND-03, FND-04 | R1 | Sonnet / medium independente | 4, 7 e 0 correções; todas aplicadas e conferidas |
| FND-01 | R0 | coordenador leu todos os arquivos | edições exatas aplicadas |

Revisões arquivadas em `docs/tasks/wave-1/reviews/`; relatórios de gate em `docs/tasks/wave-1/gates/`.

## 3. O que o lote entrega
1. **Auditoria do Arch:** coletor somente leitura, executado pelo operador ([HUM-01-resultado.md](HUM-01-resultado.md)).
2. **Backup e restauração** verificados e ensaiados em dados de teste (`bun --no-env-file scripts/backup.ts`), precondição de qualquer mudança de schema ou de local dos dados.
3. **Revisão semântica das três branches paradas:** nenhuma pode ser **ligada** como está; duas podem ser integradas desligadas, com ressalvas; a terceira não será integrada.
4. **Contrato dos CLIs** sem login e sem prompt: base da guarda de cobrança e da política de aprovação.
5. **Gate oficial em fila única** (`scripts/gate.sh`) e **regras do processo** no repositório.
6. **Desenho da instalação por release** (ADR-0011), aguardando aprovação.

## 4. Riscos residuais

| # | Risco | Estado |
| --- | --- | --- |
| R1 | **A exposição S1 continua:** o serviço carrega código da árvore que as VMs de desenvolvimento alcançam [A]. O Lote 0 só entrega o desenho da correção | fecha com SEC-01b e HUM-04, depois da aprovação do ADR-0011 |
| R2 | **`unknown` não bloqueia o projeto em `develop`** [V] (`src/runtime-store.ts:151`, `src/execution.ts:186-195`); confirmado pela arbitragem Opus | REL-01a e REL-01 são precondição de qualquer cliente automático |
| R3 | **Cobrança por API:** `feat/auth-profiles-p0` aceita Codex com chave de API como autenticado e não reconfere o método no Claude [V]. Em `develop` não há guarda de cobrança no núcleo | SEC-06a e SEC-06b; a branch não pode ser ligada antes |
| R4 | **`feat/vm-manager`:** `delete` de VM passa por cima de execução `unknown` com ciência do operador [V], contra DH-04 | corrigir antes de INT-02 |
| R5 | **Backup nunca usado em dados reais.** Não verificado: falha real de `fsync`, bancos grandes, disco cheio, outro sistema de arquivos. Modo vivo adiado. A emenda para o registro de perfis é precondição de ligar perfis | primeiro uso real é ato do operador |
| R6 | **Coletor do Arch:** três achados baixos em aberto (OPS-01b), neutralizados pelo `env -i` do procedimento. O passo 5 não leu launchers | ver §6 |
| R7 | **Teste visual:** duas falhas isoladas em esperas diferentes (1 em 90 e 1 em 12 sob carga), nenhuma reproduzível; os 12 gates completos passaram | se falhar num gate, o log é a evidência e abre tarefa |
| R8 | **Nenhum provider real foi exercitado** (sem quota, por regra). O gate hermético usa simuladores. Duas pendências ao vivo: Codex 0.169.0 instalado na VM de desenvolvimento, fora da lista fixada; `--permission-mode default` ausente da ajuda do Claude 2.1.326 | HUM-08 |
| R9 | **Gate oficial:** três achados baixos (FND-03b); apontar a trava para outro arquivo fura a fila sem registro | onda seguinte |
| R10 | **Diagramas Mermaid** dos documentos de arquitetura continuam revisados só à mão | — |

## 5. Processos zumbis e pressão de PIDs [M]

| Medida | Valor (2026-11-17, fim da onda) |
| --- | --- |
| Zumbis | **1 997** (`chromium` 1 109, `sleep` 458, `chrome_crashpad` 362, `bash` 39, outros) |
| Tarefas totais (processos, threads e zumbis) | **2 082 de 4 096 (`kernel.pid_max`): 50,8 %** |
| Processo pai de todos | PID 1, `/init.krun`, que adota órfãos e não os recolhe |
| Limite de cgroup | nenhum (cgroup raiz sem `pids.max`); o limite real é o `pid_max` |
| Evolução | 926 (15:48) → 1 380 → 1 748 → 1 909 → 1 919 → 1 997. **Só cresce durante execução pesada** (65 a 80 por gate completo); estável em repouso |
| Memória e carga | 2,97 GiB livres; carga 0,5. Sem pressão |
| Disco | 277 MB livres na raiz; `/tmp` (tmpfs de 512 MB) com 227 MB |

Orçamento de gates fixado na investigação: quatro; usados três completos e um interrompido. **Margem restante até o limite de admissão (2 500 zumbis): cerca de seis gates completos. Até esgotar o `pid_max`: cerca de 25.** Nada foi morto nem alterado; só o reinício desta VM de desenvolvimento (ato do operador) zera a contagem. **Recomendação: reiniciar a VM de desenvolvimento antes da onda seguinte.**
Possível efeito no produto [I], não verificado: se as VMs de agentes no host usam o mesmo init, sessões longas acumulam zumbis da mesma forma.

## 6. Evidência HUM-01
**EXECUTADA COM EVIDÊNCIA PARCIAL [A].** Código de saída 2; manifesto conferido; `OBSERVED`: unit, `msb`, credenciais só por `stat`, capacidade, processos de VMM, ambiente do Cockpit, binários, `HOME`. `NOT_VERIFIED`: passo 5 (`no_regular_launcher_read`). Diretório no host: `/home/dev/hum01/out-20261117-140952-612478` (fora do alcance desta VM; o coordenador não leu os arquivos). Análise e verificação complementar mínima em [HUM-01-resultado.md](HUM-01-resultado.md): a última linha de `step5-launchers.txt` (só contagens) diz qual das três causas ocorreu. Não bloqueia o Lote 0.

## 7. Consumo [M]
Tokens informados pela ferramenta de agentes ao fim de cada um; a coordenação não é medida.

| Modelo | Tokens | Tarefas |
| --- | --- | --- |
| Opus | cerca de 1,79 milhão | SEC-01a, DATA-01a, INT-01a, INT-02a, arbitragem de ORCH-01a, OPS-01 (rodada 3 e quatro revisões), revisões de DATA-01b |
| Sonnet | cerca de 1,43 milhão | OPS-01 (rodadas 1 e 2), FND-04, FND-04b, PROV-05, FND-03, ORCH-01a, DATA-01b e as revisões R1 |
| Haiku | cerca de 0,10 milhão | FND-01 |
| **Total** | **cerca de 3,32 milhões** | contra 3,6 milhões de teto estimado [H] para as dez tarefas originais |

OPS-01 sozinha consumiu cerca de 950 mil tokens e DATA-01b, cerca de 545 mil: as duas tarefas R3 com código são 45 % do total. Tetos estourados e lições estão em [REPORT.md](REPORT.md), "Observações de processo". Nenhuma chave de API foi usada; nenhum prompt foi enviado a provider pelo produto.

## 8. Próximas decisões humanas

| # | Decisão | Do que depende | Efeito |
| --- | --- | --- | --- |
| H1 | **Mover `develop` para o Lote 0** (fast-forward até a ponta de `integration/next`), ou não | este relatório | nenhum restart, schema ou dado é tocado |
| H2 | **Aprovar o ADR-0011** (nove pontos do §11) | leitura do ADR | libera SEC-01b; a migração (HUM-04) ainda exige backup verificado e ensaio |
| H3 | **Aprovar o uso do backup em dados reais** (ADR-0010 com a Emenda 1); confirmar ou vetar a chave HMAC no backup e o modo só frio | leitura do ADR | libera o primeiro backup real, ato do operador |
| H4 | **DH-16:** uma leitura dentro de VM (HUM-01b) | — | responde volumes montados, método de autenticação por VM e se as VMs de agentes acumulam zumbis |
| H5 | **Passo 5 da HUM-01:** a linha de contagens e onde ficam os launchers | um comando de leitura | fecha A3 e a hipótese de volumes do ADR-0011 |
| H6 | **Valores da HUM-01** para o plano: informar ou copiar os arquivos de saída para `docs/evidence/` | — | fecha A1, A5, A6 e três hipóteses do ADR-0011 por medição |
| H7 | **Reiniciar a VM de desenvolvimento** e **liberar disco** (lista de worktrees abaixo) | — | zera os zumbis; devolve espaço |
| H8 | **Ordem da onda seguinte:** proposta: SEC-06a (guarda de cobrança), REL-01a (`unknown` e cerca), SEC-02a, DATA-02, DATA-04, e então MEM-01 (memória persistente do Mission Control), com OPS-01b e FND-03b como tarefas pequenas | H1 a H3 | — |
| H9 | Regra única para rota de recurso desligado (perfis respondem 401/405; VM Manager, 404) | — | precondição de INT-01 e INT-02 |

### Worktrees que podem ser removidos pelo operador (agentes não apagam)
Leitura das branches antigas: `ck-INT-01a-src`, `ck-INT-02a-src`, `ck-ORCH-01a-src`. Revisão: `ck-FND-04-review`, `ck-OPS-01-review`, `ck-PROV-05-review`. Tarefas já integradas: `ck-DATA-01a`, `ck-DATA-01b`, `ck-FND-01`, `ck-FND-03`, `ck-FND-04`, `ck-FND-04b`, `ck-INT-01a`, `ck-INT-02a`, `ck-OPS-01`, `ck-ORCH-01a`, `ck-PROV-05`, `ck-SEC-01a`. Manter: `ck-integration`. As doze branches `task/*` estão contidas em `integration/next` e podem ser apagadas depois de H1.
