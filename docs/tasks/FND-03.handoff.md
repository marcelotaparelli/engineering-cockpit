# FND-03 — handoff

**Estado:** pronto para revisão.

## O que foi feito
- `scripts/gate.sh` (bash): `--task` / `--integration`, `--out DIR`; fila por `flock` em `/worktrees/.ck-gate.lock` (`GATE_LOCK` troca; fora daqui `${TMPDIR:-/tmp}/ck-gate-<uid>.lock`); avisa que espera e registra a espera.
- Mede: duração, espera da trava, menor `MemAvailable` (amostra a cada 2 s), carga ini/fim, zumbis de Chromium, total de zumbis, `pid_max`, razão, commit, árvore suja. Grava `gate-result.json`/`.md` ao lado do `report.json`; resumo de uma tela. Aviso de uma linha se zumbis > 60 % de `pid_max` (só leitura; não muda o código de saída).
- Resultado vem dos passos de `report.json`; `--task` ignora só o `artifact`; vermelho com menor MemAvailable < 400 MB vira NOT_VERIFIED (2). Códigos 0/1/2.
- `tests/gate.test.ts` com aceite falso (`GATE_TEST_ACCEPT_CMD`), memória (`GATE_TEST_MEMINFO`), processos (`GATE_TEST_PROCS`), `pid_max` (`GATE_TEST_PIDMAX`).
- Nenhum arquivo proibido tocado.

## Comandos e resultado
- `bun --no-env-file test tests/gate.test.ts`: 10 pass / 0 fail [V]. Typecheck limpo [V].
- `--integration` na execução 1: FAIL só no `artifact` (`artifact_manifest_mismatch`): `src/artifact.ts` inclui `scripts/` e `tests/` e os arquivos novos não estão no manifesto da base. Evidência de por que o modo tarefa existe: `docs/evidence/gate-2026-11-17/integration-1-manifest-fail/`. Os 7 outros passos PASS (252 s, espera 8 s, min 2192 MB, carga 0,82/0,22, 877 zumbis de Chromium).
- Cinco execuções reais consecutivas em `--task` (commit `b38385b`, árvore limpa), todas exit 0, uma trava por execução; `artifact` aparece como IGNORED(FAIL) pelo motivo acima:

| # | Resultado | Duração | Espera trava | Min MemAvailable | Carga 1 min (ini/fim) | Zumbis Chromium / total ao fim |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | PASS | 255 s | 66 s | 2182 MB | 1,05 / 2,31 | 934 / 1019 |
| 2 | PASS | 256 s | 164 s | 2204 MB | 0,94 / 0,65 | 991 / 1106 |
| 3 | PASS | 255 s | 0 s | 2180 MB | 0,60 / 0,26 | 1042 / 1176 |
| 4 | PASS | 255 s | 0 s | 2182 MB | 0,24 / 0,34 | 1095 / 1247 |
| 5 | PASS | 255 s | 0 s | 2184 MB | 0,34 / 0,48 | 1144 / 1314 |

As cinco execuções acima são do script ANTES da revisão (`b38385b`). `pid_max` 4096; razão final 0,321; sem aviso de 60 %. Cada gate deixa cerca de 65 a 70 zumbis (Chromium) [M]: em torno de 16 execuções até o aviso, cerca de 29 até lotar a tabela [I].

## Correções da revisão (commit `5f31f1e`)
Sete achados corrigidos, cada um com teste em `tests/gate.test.ts` (16 pass / 0 fail, typecheck limpo): trava herdada pelo aceite e amostrador que morre com o pai (teste 1, SIGKILL); TERM/INT encerram o grupo do aceite e gravam NOT_VERIFIED (2); `GATE_TEST_*` registrados, `--integration` recusado sem `GATE_TEST_ALLOW_INTEGRATION=1`, resumo diz TEST (3); opções repetidas ou sem valor dão 2 (4); `--out` reaproveitado recusado e, em `--task`, saída 1 exige passo `artifact` não verde (5); leituras ilegíveis com padrão -1, `mem_readable`, caminho escapado (6); resumo separa arquivos do gate e relatório do aceite (7).
Uma execução real após a revisão: `docs/evidence/gate-2026-11-17/task-6-after-review/`, PASS, 277 s, espera 0 s, min 2112 MB, carga 0,37/0,63, zumbis Chromium/total 1276/1569 (razão 0,383).

## Não verificado
- `--integration` verde com os arquivos novos: fica com o coordenador, no ensaio de merge com o manifesto regenerado.
- Gate com o aviso de 60 % em máquina real (só em teste com leituras substituídas).

## Bloqueios
Nenhum.

## Próxima ação
Revisão; integrador regenera o manifesto e roda `--integration`. Tarefa à parte: recolher zumbis de Chromium (init não os recolhe).

## Dúvidas
Nenhuma.

## Medidas
- `MemAvailable` ini/fim: 2878/2985 MB (execução integration), 2872/2884 MB (task 1), 2936/2967 MB (task 5).
- Tokens: não medido. Duração da tarefa: cerca de 1 h 10 min.
