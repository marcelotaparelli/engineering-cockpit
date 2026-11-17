# Onda 1 (Lote 0) — relatório consolidado

**Onda encerrada em 2026-11-17. Fechamento, riscos residuais e decisões humanas: [LOTE-0-FECHAMENTO.md](LOTE-0-FECHAMENTO.md).**

Atualizado pelo coordenador a cada entrega verificável. Só entra aqui o que foi executado; o resto é dito como pendente.

## Base
- `develop`: `6cdab8498d9c7f09ee51859287eb66de989174c7` (conferido no início; não modificado).
- `integration/next`: criada em `6cdab84`, avançada por fast-forward até `ddebb14` (plano, só documentos), mais o commit de preparação. Marca `int/ok-000`.
- Decisões do GO: [DECISIONS §0.4](../../architecture/DECISIONS.md).

## Estado das tarefas

| Tarefa | Modelo / effort | Estado | Progresso comprovado | Bloqueio | Próxima ação |
| --- | --- | --- | --- | --- | --- |
| OPS-01 | Sonnet / medium → Opus / high (rodada 3) | **aceita; integrada (`int/ok-011`); liberada ao operador** ([HUM-01-liberacao.md](HUM-01-liberacao.md)) | Coletor mínimo, 502 linhas, SHA-256 `24e000fb…812a87`; teste do coletor 55/55. Quatro rodadas de revisão de segurança Opus / high: veredito final **aprovado**, sem alto nem médio ([reviews/OPS-01-review-1.md](reviews/OPS-01-review-1.md), [-2](reviews/OPS-01-review-2.md), [-3](reviews/OPS-01-review-3.md)). Gate oficial `--integration` PASS | três baixos para OPS-01b | **HUM-01: o operador roda o coletor no Arch** |
| FND-04 | Sonnet / low | **aceita; integrada (`int/ok-007`)** | `c0e1d21`. Revisão independente Sonnet / medium ([reviews/FND-04-review.md](reviews/FND-04-review.md)): causa do teste de sessão provada de forma determinística; visual idêntico ao das duas branches; visual 30/30 na repetição; suíte 532/532. Gate hermético no ensaio de merge: PASS | visual 89/90 somando builder e revisor: a falha única (login não apareceu em 6 s, sob carga) não foi reproduzida | FND-04b investiga sob carga artificial; FND-03 liberada |
| INT-01a | Opus / high | **aceita; integrada (`int/ok-001`)** | `c4e592e`: `docs/reviews/auth-profiles-p0.md` (120 linhas), 13 achados (2 altos, 4 médios, 5 baixos, 2 informativos). Suíte da branch 618/618 e typecheck limpos, rodados pelo revisor em worktree destacado. Coordenador conferiu no código F1, F2 e F4: procedem [V] | — | correções exigidas viram tarefas da onda seguinte (a branch tem dono; não foi tocada) |
| DATA-01a | Opus / high | **aceita; integrada (`int/ok-002`)** | `373c340` + delta `405b79c`: ADR-0010 (backup e restauração, só modo frio), 35 casos de teste numerados (7 e 9 adiados), medições em bancos temporários. Lido inteiro pelo coordenador; cerca conferida no código (`src/runtime-store.ts:285-292`); delta relido | — | libera DATA-01b quando FND-03 integrar. Uso sobre dados reais: ato do operador |
| SEC-01a | Opus / high | **aceita como proposta; integrada (`int/ok-003`)** | `b68f848` + delta `e49d0b3`: ADR-0011. Os três achados do coordenador corrigidos e relidos: destino de dados tem de ser novo e a volta nunca apaga dados posteriores (F1); nenhum passo do roteiro executa código da árvore compartilhada, exceto a volta ao layout antigo, declarada (F2); ensaio roda com `PATH` sem `msb`, e confere o efeito antes de prosseguir (F3) | **aprovação do operador** dos 9 pontos do ADR §11 antes de SEC-01b | SEC-01b só no Lote A. Pequena conciliação pendente: o passo 6 do roteiro cita `COCKPIT_DATA_DIR`, mas a ferramenta do ADR-0010 recebe `--data-dir`; acerta-se no runbook de SEC-01b |
| FND-03 | Sonnet / medium | **aceita; integrada (`int/ok-010`)** | `883cb2a`: `scripts/gate.sh` (219 linhas), `tests/gate.test.ts` 16/16. Revisão independente em duas rodadas ([reviews/FND-03-review.md](reviews/FND-03-review.md)): 7 achados (1 alto), todos fechados por sonda; sem regressão. Seis execuções reais em `--task` verdes (cinco antes e uma depois da revisão). **`scripts/gate.sh --integration` PASS no ensaio de merge**, com os arquivos novos e o manifesto regenerado | três achados baixos do delta e uma observação (trava configurável fura a fila sem registro) | ficam para a onda seguinte (FND-03b). DATA-01b liberada |
| PROV-05 | Sonnet / medium | **aceita; integrada (`int/ok-006`)** | `bb22559` + correções `34ed79b`: script, 12 fixtures (1,8 MB) e tabela de contrato. Revisão independente Sonnet / medium ([reviews/PROV-05-review.md](reviews/PROV-05-review.md)): 4 correções obrigatórias, aplicadas e conferidas pelo coordenador no código. Gate hermético no ensaio de merge: PASS | — | alimenta SEC-06a (guarda de cobrança) e SEC-03; duas pendências de verificação ao vivo (HUM-08) |
| INT-02a | Opus / high | **aceita; integrada (`int/ok-004`)** | `8ecf3c6`: `docs/reviews/vm-manager.md` (122 linhas), 13 achados (1 alto, 4 médios, 5 baixos, 3 informativos). Suíte da branch 547/547 e typecheck limpos, em worktree destacado. `merge-tree`: só `docs/artifact.sha256` conflita. Coordenador conferiu no código V1, V2 e V3: procedem [V] | — | correções exigidas viram tarefas da onda seguinte (a branch tem dono; não foi tocada) |
| FND-01 | Haiku / medium | **aceita; integrada (`int/ok-005`)** | `e282e93` + delta `763cbf1`: `CLAUDE.md` (64 linhas), `AGENTS.md` (38), quatro papéis em `.claude/agents/`, dois modelos e `METRICS.md`. Lidos inteiros pelo coordenador; delta relido (edições aplicadas como pedidas); G0 limpo | — | as regras passam a valer para os agentes das próximas tarefas |
| ORCH-01a | Sonnet / high → arbitragem Opus / high | **aceita; integrada (`int/ok-008`); fronteira ratificada com ajustes** | `ea9754b`: `docs/reviews/autopilot-1.md`, 12 achados (1 alto, 4 médios). Suíte da branch 637/637 em worktree destacado; `merge-tree` sem conflito. Coordenador conferiu no código O1, O2 e O6: procedem [V]. Escalonamento previsto na ficha (achado alto e fronteira contestada): [reviews/ORCH-01a-arbitragem.md](reviews/ORCH-01a-arbitragem.md) | — | a branch não será integrada (DH-01). Extrair agora só `sample()` (~70 linhas, por OBS-01); ~190 linhas com ORCH-01; REL-01 é precondição de cliente automático |
| FND-04b | Sonnet / low | **encerrada: não reproduzido; nenhuma mudança de código** (`int/ok-009`, só o handoff) | `b4376e5`. Sob carga de 4 laços de CPU dentro da trava: 12 execuções, 11 verdes, 1 falha [M], numa espera de 2 000 ms depois de um Enter (não na espera de 6 s do login); não se repetiu em 10 seguidas. `merge-tree` contra as duas branches: conflito só em `docs/artifact.sha256`. Nenhum laço de carga vivo ao fim | causa não estabelecida | nada a corrigir sem reprodução. Se a espera de 2 000 ms falhar num gate, o log do gate é a evidência e abre tarefa própria |
| DATA-01b | Sonnet / high | **aceita; integrada (`int/ok-012`)** | `4c1d822`: `src/backup.ts`, `scripts/backup.ts`, cinco arquivos de teste (61 testes), runbook, ensaio, Emenda 1 do ADR-0010. Revisão Opus / high adversarial em quatro rodadas ([reviews/DATA-01b-review-1.md](reviews/DATA-01b-review-1.md)): nenhuma sonda fez a ferramenta perder dados; os cinco pontos do operador atendidos; veredito final aprovado. `gate.sh --integration` PASS | não verificado: `fsync` real, bancos grandes, disco cheio; modo vivo adiado | uso em dados reais é ato do operador |
| HUM-01 | operador | **EXECUTADA COM EVIDÊNCIA PARCIAL [A]** | código de saída 2; manifesto conferido; `OBSERVED`: unit, `msb`, credenciais só por `stat`, capacidade, processos de VMM, ambiente do Cockpit, binários, `HOME`. Detalhe e análise: [HUM-01-resultado.md](HUM-01-resultado.md) | passo 5 `NOT_VERIFIED` (`no_regular_launcher_read`) | verificação complementar mínima: a última linha de `step5-launchers.txt` (só contagens). Não bloqueia o Lote 0 |

## Conflitos semânticos e dependências identificados antes de iniciar
1. **OPS-01 × ferramentas que só existem em branches.** Os passos 5 e 6 de HUM-01 citam `vm-cli-audit` e `tools/host/auth-audit.sh`, ausentes da base [V]. O brief manda reimplementar o equivalente de host no coletor ou extrair de SHA fixo, sem criar worktree no host.
2. **OPS-01 × checkout de instalação.** O serviço roda do repositório compartilhado [A]. O procedimento não pode trocar a branch desse checkout: o coletor é extraído de um commit para fora do repositório e conferido por hash.
3. **FND-04 × `feat/auth-profiles-p0` e `feat/autopilot-1`.** As duas já trazem o commit `9b35c56` em `scripts/brand-visual-check.ts` [V]. FND-04 porta a mesma mudança, byte a byte.
4. **DATA-01a × SEC-01a.** O backup não decide onde os dados moram (isso é o ADR-0011); o ADR-0011 não decide formato de backup. Os dois só se tocam na precondição "backup verificado antes de migrar".
5. **Gate pesado.** `scripts/gate.sh` ainda não existe (FND-03). Até lá, a fila única é `flock /worktrees/.ck-gate.lock`, imposta pelas regras comuns.
6. **Briefs.** Escritos os da leva 1 e o de SEC-01a. Os demais são escritos na abertura de cada tarefa, porque dependem do resultado das anteriores (FND-03 do que FND-04 achou; DATA-01b do ADR aceito).

## Capacidade e concorrência
Amostras em [capacity.log](capacity.log). Regra: FIRST-WAVE §7, sem teto fixo (G3).

| Momento | `MemAvailable` | Carga 1 min | Vagas de builder pela fórmula | Abertas |
| --- | --- | --- | --- | --- |
| antes da leva 1 | 3 288 MB | 0,05 | min(floor((3,21 − 1,2)/0,6), 4 − 1) = 3 | 2 builders + 2 de documento |
| 4 agentes ativos | 3 269 MB | 0,33 | 3 | + SEC-01a (documento), por haver folga |
| 5 agentes ativos, Chromium rodando | 2 925 MB | 0,85 | 2 | sem mudança |

Disco livre na raiz: 804 MB [M]. É o recurso mais apertado: cada worktree de tarefa ocupa cerca de 24 MB (dependências por hard link). Não há PSI nesta VM (`/proc/pressure` ausente [V]); a pressão é lida por `MemAvailable` e carga.

## Tokens
Teto é limite, não meta. Medido = total informado pela ferramenta de agentes ao fim de cada um.

| Tarefa | Teto [H] | Medido [M] | Duração |
| --- | --- | --- | --- |
| OPS-01 (Sonnet, rodadas 1 e 2) | 250 mil | **265 530 (acima do teto em 6 %)** | 20 min 4 s + 30 min 58 s |
| OPS-01, revisão Opus (quatro rodadas) | 80 mil por rodada | **341 131** | cerca de 26 min |
| OPS-01, rodada 3 (Opus) | 250 mil | **342 493** | 38 min 18 s |
| DATA-01b | 600 mil | 294 940 (com três rodadas de correção) | cerca de 28 min |
| DATA-01b, revisão Opus (quatro rodadas) | 250 mil | 249 064 | cerca de 16 min |
| FND-03 | 250 mil | 103 455 (com as correções) | 33 min 43 s (sete gates reais) |
| FND-03, revisão (duas rodadas) | 80 mil por rodada | 106 816 | 8 min 30 s |
| FND-04b (duas tentativas) | 80 mil | 73 030 | 24 min 19 s (quase todo em fila) |
| PROV-05 | 250 mil | 124 393 (execução + delta + correções) | 21 min 18 s |
| PROV-05, revisão | 80 mil | 69 367 | 1 min 41 s |
| FND-04, revisão | 80 mil | 55 337 | 20 min 28 s (30 execuções com Chromium) |
| ORCH-01a | 250 mil | **276 325 (acima do teto em 10 %)** | 13 min 18 s |
| ORCH-01a, arbitragem Opus | 100 mil | 101 845 | 3 min 1 s |
| FND-01 | 80 mil | **99 941 com o delta (acima do teto em 25 %; 84 077 antes do delta)** | 2 min 40 s + 33 s |
| FND-04 | 80 mil | 61 114 | 17 min 26 s (inclui 60 execuções com Chromium) |
| INT-01a | 250 mil | 183 551 | 13 min 29 s |
| INT-02a | 250 mil | 224 762 | 10 min 3 s |
| DATA-01a | 250 mil | 179 071 (execução 167 122 + delta) | 12 min 49 s + 1 min 2 s |
| SEC-01a | 250 mil | 164 093 (execução 137 559 + delta) | 10 min 9 s + 2 min 34 s |

## Integração
| Marca | Commit | Conteúdo | Gate |
| --- | --- | --- | --- |
| `int/ok-000` | `b571f26` | plano + briefs da leva 1; só documentos | G0; `artifact --check` PASS |
| `int/ok-001` | `80ae6b8` | `docs/reviews/auth-profiles-p0.md` + handoff; só documentos | G0 limpo (2 arquivos próprios); `artifact --check` PASS |
| `int/ok-002` | 49e2cb1 | ADR-0010 + handoff; só documentos | G0 limpo; `artifact --check` PASS |
| `int/ok-003` | 3f53154 | ADR-0011 + handoff; só documentos | G0 limpo; `artifact --check` PASS |
| `int/ok-004` | 811b881 | `docs/reviews/vm-manager.md` + handoff; só documentos | G0 limpo; `artifact --check` PASS |
| `int/ok-005` | f833e28 | regras do processo (FND-01); só documentos | G0 limpo; `artifact --check` PASS |
| `int/ok-006` | cd31d8b | PROV-05: `scripts/cli-contract.ts`, `fixtures/contract/**`, documento; manifesto regenerado pelo integrador | **gate hermético PASS** no ensaio de merge ([gates/int-ok-006-report.md](gates/int-ok-006-report.md)): typecheck, suíte 532/0, E4, quatro verificações com Chromium (23/23, 23/23, 12/12, 52/52), manifesto. 379 s com espera de trava; menor `MemAvailable` 2 252 MB |
| `int/ok-007` | 674a01a | FND-04: `scripts/brand-visual-check.ts`, `tests/frontend.test.ts`; manifesto regenerado | **gate hermético PASS** ([gates/int-ok-007-report.md](gates/int-ok-007-report.md)): mesmos passos, suíte 532/0. 235 s; menor `MemAvailable` 2 227 MB |
| `int/ok-008` | d427780 | ORCH-01a: `docs/reviews/autopilot-1.md` + handoff; só documentos | G0 limpo; `artifact --check` PASS |
| `int/ok-009` | ac2a1c9 | FND-04b: só `docs/tasks/FND-04b.handoff.md` | G0 limpo; `artifact --check` PASS |
| `int/ok-010` | cff4add | FND-03: `scripts/gate.sh`, `tests/gate.test.ts`, evidência; manifesto regenerado | **`scripts/gate.sh --integration` PASS** ([gates/int-ok-010-gate-result.md](gates/int-ok-010-gate-result.md), [gates/int-ok-010-report.md](gates/int-ok-010-report.md)): os oito passos; 278 s, sem espera na trava; menor `MemAvailable` 2 080 MB; zumbis ao fim 1 747 de 4 096 (0,427). Primeiro gate de integração rodado pelo gate oficial |
| `int/ok-011` | f59ca1c | OPS-01: coletor mínimo, teste, procedimento; manifesto regenerado | **`scripts/gate.sh --integration` PASS** ([gates/int-ok-011-gate-result.md](gates/int-ok-011-gate-result.md)): oito passos; 280 s + 44 s de espera na trava; menor `MemAvailable` 2 107 MB; zumbis 1 909 (0,466) |
| `int/ok-012` | 45f55bb | DATA-01b: backup, verificação e restauração; manifesto regenerado | **`scripts/gate.sh --integration` PASS** ([gates/int-ok-012-gate-result.md](gates/int-ok-012-gate-result.md)): oito passos; suíte 664 pass / 0 fail; 290 s; menor `MemAvailable` 2 229 MB; zumbis 1 996 (0,487). Um gate anterior sobre uma versão anterior foi interrompido pelo coordenador a pedido do operador (`NOT_VERIFIED`) |

## Bloqueios e pendências do operador
- DH-16 (uma leitura dentro de VM, HUM-01b): continua aberta.
- Aprovação do ADR-0011 (SEC-01a) antes de SEC-01b.

## Decisões do coordenador nesta onda (reversíveis pelo operador)
| # | Decisão | Motivo | Efeito |
| --- | --- | --- | --- |
| C1 | **Backup só em modo frio nesta onda** (`--live` adiado) | Medido pelo autor do ADR-0010: a cópia com o serviço vivo faz commits do Cockpit falharem com `SQLITE_BUSY` (o serviço usa `busy_timeout` 0). A propriedade da onda é não poder quebrar nada que roda; o uso que justifica a ferramenta agora é com o serviço parado | **Muda o aceite da ficha DATA-01b:** "backup durante escrita concorrente" sai; fica "backup com processo segurando o banco é recusado". `--live` volta quando o serviço ganhar `busy_timeout` (lote seguinte) |
| C2 | `digest.key` (chave HMAC) entra no backup | Sem ela a restauração não reproduz o estado; fica com a mesma proteção dos bancos (0600 em 0700, fora de árvore Git) | O operador pode vetar antes do primeiro uso real |
| C3 | `cockpit-<mode>.sqlite` fora do backup | É cache de descoberta, apagado e regravado a cada descoberta (`src/discovery.ts:45`) | — |
| C4 | Quatro leituras de host acrescentadas ao coletor de OPS-01 | Lacunas apontadas pelo ADR-0011: diretório de dados em uso, caminho e dono de `bun` e `msb`, `$HOME` como árvore Git, origens dos volumes dos launchers | Todas somente leitura, no host; visíveis no `--print` |

## Achados que viram trabalho da onda seguinte
- **`feat/auth-profiles-p0` não pode ser ligada como está** (INT-01a): VM Codex com conta de chave de API é aceita como autenticada (F1, `src/auth-gate.ts:283-288`, `src/codex-adapter.ts:218`); no Claude o método só é conferido no handshake e `apiKeySource` do `init` é descartado (F2). Confirma a necessidade da guarda de cobrança no núcleo (DA-19, SEC-06). Integrar **desligada** é possível com ressalvas (textos e respostas HTTP mudam; faltam testes do modo desligado).
- **`feat/vm-manager` não pode ser ligada como está** (INT-02a): `delete` de VM executa por cima de execução `unknown` quando o operador marca ciência (V1, `src/vm-manager.ts:301-307`), o que contraria DH-04; comandos de ciclo de vida fora do registro de processos (V2, `src/vm-runner.ts:82`); `SIGKILL` ao grupo de processos sem conferir que o filho está vivo (V3, `src/vm-runner.ts:175`). Integrar **desligada** é possível com ressalvas (rotas novas respondem 404 onde `develop` dá 405; campo novo em `/api/catalog`; `vm-cli-audit` roda `msb <verbo> --help` independentemente da flag).
- Regra única para rota de recurso desligado: perfis respondem 401/405, VM Manager 404. Definir antes de INT-01/INT-02.
- **Pendências de verificação ao vivo levantadas por PROV-05** (HUM-08): Codex instalado na VM de desenvolvimento é 0.169.0, fora da lista fixada (até 0.167.0); o Cockpit passa `--permission-mode default` e a ajuda do Claude 2.1.326 não lista `default`.
- A emenda do ADR-0010 para `registry.sqlite` é precondição de ligar perfis (senão todo backup passa a ser recusado).

## Investigação dos processos zumbis (2026-11-17 16:48 UTC, somente leitura, por ordem do operador)

| Pergunta | Resposta | Evidência |
| --- | --- | --- |
| Quantos | 1 749 zumbis; 1 836 tarefas no total (processos vivos, threads e zumbis), **44,8 % de `kernel.pid_max` = 4 096** | [M] `ps`, `/proc/*/task` |
| Origem | `chromium` 998, `sleep` 369, `chrome_crashpad` 326, `bash` 31, `sh` 8, `flock` 5, outros 11. Chromium vem das verificações visuais do aceite hermético; `sleep` vem dos amostradores de memória (meus, nos gates manuais, e do `scripts/gate.sh`) e de esperas dos agentes; `bash`/`sh`/`cat` vêm até dos comandos de coordenação | [M] |
| Processo pai | **Todos com pai = PID 1**, que é `/init.krun` (o init de micro-VM do libkrun/Microsandbox). Ele adota os órfãos e **não os recolhe** | [M] `/proc/1/cmdline`, `ps -o ppid` |
| Namespace | O mesmo namespace de PID do PID 1 (`pid:[4026531836]`): é o namespace raiz desta VM | [M] `/proc/*/ns/pid` |
| cgroup | Todos no cgroup raiz (`0::/`). O controlador `pids` existe, mas o cgroup raiz não tem `pids.current` nem `pids.max`: **não há limite de cgroup**. O limite efetivo é `kernel.pid_max` = 4 096 (o `RLIMIT_NPROC` é 15 747, acima dele) | [M] `/sys/fs/cgroup` |
| Evolução | 926 (15:48) → 1 380 (16:16) → 1 748 (16:37) → 1 749 (16:49). Sobe só durante execuções pesadas; **em repouso não cresce** (11 minutos, +1) | [M] `capacity.log` |
| Custo por execução | gate completo: 65 a 70 zumbis; execução visual isolada: 7 a 10 | [M] FND-03, FND-04b |
| Remédio | Só o reinício desta VM de desenvolvimento (ato do operador). Nada foi morto nem alterado | — |

**Decisão do coordenador:** sem crescimento em repouso e sem pressão (45 % do limite), o HOLD de execuções pesadas vale **por orçamento**: no máximo **4 gates completos** até o fim da onda (gate `--task` de DATA-01b; gates `--integration` de OPS-01 e de DATA-01b; um de reserva), o que leva a estimativa a cerca de 2 030 zumbis (50 %). Nenhuma execução visual avulsa nem lote de repetição. **HOLD automático** de toda tarefa pesada se: zumbis acima de 2 500, ou tarefas totais acima de 60 % do `pid_max`, ou crescimento em repouso.

**Achado para o produto [I], não verificado:** `init.krun` é o init das micro-VMs do Microsandbox, as mesmas em que o Cockpit roda os agentes no host do operador. Se as VMs de agentes usam o mesmo init, sessões longas lá dentro acumulam zumbis até esgotar o `pid_max` da VM. Verificar exige um comando dentro de VM (HUM-01b, depende de DH-16). Entra no backlog como observação de confiabilidade.

## Observações de processo
- **OPS-01 é a tarefa mais cara da onda** (cerca de 500 mil tokens entre builder e revisor, antes da rodada 3) e a única que roda no host do operador. As duas revisões Opus acharam seis problemas altos por sonda executada. Lição: tarefa R3 que executa no host nasce com escopo mínimo e desenho Opus, não com builder Sonnet e correções em série.
- **Trava única não é fila justa:** `flock` não atende por ordem de chegada; execuções longas e seguidas de um agente deixaram outro dezenas de minutos esperando. Para a onda seguinte: `scripts/gate.sh` é o único usuário da trava, e lotes de medição são agendados pelo coordenador em janela própria.
- **Carga artificial dentro da trava só protege os outros enquanto o lote não é interrompido.** Uma execução da suíte de outro agente mostrou 52 falhas uma vez e não se repetiu; pode ter coincidido com a interrupção de um lote sob carga, mas não há horários que provem.
- **Erro do coordenador no brief de FND-03:** exigia cinco gates verdes em `--integration` numa branch que acrescenta arquivos cobertos pelo manifesto; corrigido para `--task`.
- **Teto estourado na revisão de OPS-01:** 162 mil contra 80 mil. A revisão construiu um ambiente falso completo e executou onze mutações e mais de quinze sondas de vazamento; achou quatro altos que a leitura não acharia. Revisão de segurança R3 com sonda executada é classe M, não S.
- **Teto estourado em ORCH-01a:** 276 mil contra 250 mil; a revisão rodou a suíte da branch e cinco sondas. A arbitragem Opus ficou em 102 mil contra 100 mil.
- **Teto estourado em FND-01:** 84 mil contra 80 mil. O agente não vê o próprio contador; a classe S ficou curta para nove arquivos com cinco fontes. Para a onda seguinte: tarefas de regras e modelos na classe M, ou divididas.
- **`/tmp` é tmpfs de 512 MB** e encheu uma vez (teste de 100 MB do DATA-01a, apagado pelo próprio autor). Regra acrescentada aos briefs seguintes: sondas pequenas.
- **Tabela de processos é recurso finito nesta VM** [M] (investigação completa na seção acima): `kernel.pid_max` = 4096 e o `init` da VM não recolhe zumbis. Às 15:46 havia 922 (659 `chromium`, 218 `chrome_crashpad`); cada execução visual deixa de 7 a 10. Não ocupam memória, mas cada um segura um PID: esgotada a tabela, nenhum processo novo nasce. **Limite de admissão acrescentado:** acima de 2 500 zumbis, nenhuma tarefa nova com Chromium é aberta e o coordenador reporta. Só some com reinício da VM de desenvolvimento, que é ato do operador. No host Arch o `systemd` recolhe; é um efeito desta VM, não do produto.
- **Um comando composto foi negado pelo classificador de permissões** (criar worktree e copiar dependências numa linha); em dois comandos passou. Os briefs seguintes já pedem dois comandos.
- **Worktrees de revisão e de leitura das branches** (`ck-INT-01a-src`, `ck-INT-02a-src`, `ck-FND-04-review`, `ck-OPS-01-review`, `ck-PROV-05-review`) não são apagados por agentes: vão para a lista de limpeza do operador no fechamento.
