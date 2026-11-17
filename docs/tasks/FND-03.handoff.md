# FND-03 — handoff

**Estado:** bloqueado (parcial): gate e testes prontos; prova das cinco execuções NÃO feita. Parei na execução 1, como o brief manda.

## O que foi feito
- `scripts/gate.sh` (bash): `--task` / `--integration`, `--out DIR`; fila por `flock` em `/worktrees/.ck-gate.lock` (padrão quando `/worktrees` existe; senão `${TMPDIR:-/tmp}/ck-gate-<uid>.lock`; troca por `GATE_LOCK`); avisa que espera e registra a espera.
- Mede: duração, espera da trava, menor `MemAvailable` (amostra a cada 2 s), carga no início/fim, zumbis de Chromium, commit, árvore suja. Grava `gate-result.json` e `gate-result.md` ao lado do `report.json` do aceite e imprime resumo de uma tela.
- Resultado derivado dos passos de `report.json`; `--task` ignora só o passo `artifact`; vermelho com menor MemAvailable < 400 MB vira NOT_VERIFIED (2). Códigos 0/1/2.
- Não alterei `scripts/f1-acceptance.ts` nem nenhum arquivo proibido.
- `tests/gate.test.ts`: aceite falso por `GATE_TEST_ACCEPT_CMD`, memória por `GATE_TEST_MEMINFO`, processos por `GATE_TEST_PROCS`.

## Comandos e resultado
- `bun --no-env-file test tests/gate.test.ts`: 9 pass / 0 fail [V].
- `bun --no-env-file run typecheck`: limpo [V].
- `scripts/gate.sh --integration --out .cache/gate-runs/run-1` (execução real 1): FAIL, exit 1. Sete passos PASS; passo `artifact` FAIL (`artifact_manifest_mismatch`). Log: `docs/evidence/gate-2026-11-17/run-1/artifact.log`.

| # | Resultado | Duração | Espera trava | Min MemAvailable | Carga 1 min (ini/fim) |
| --- | --- | --- | --- | --- | --- |
| 1 | FAIL (artifact) | 252 s | 8 s | 2192 MB | 0,82 / 0,22 |
| 2-5 | não executadas | | | | |

Zumbis de Chromium ao fim da execução 1: 877 [M].

## Causa da falha (leitura de código [V], não é teste intermitente)
`src/artifact.ts` linha 19 inclui `scripts/` e `tests/` no manifesto. `scripts/gate.sh` e `tests/gate.test.ts` são arquivos novos desta tarefa e não existem em `docs/artifact.sha256` (base `int/ok-008`, que só o integrador regenera). Logo `--integration` não pode dar verde numa branch que adiciona arquivos nesses diretórios, sem eu mexer no manifesto (proibido). Não reexecutei (regra do brief).

## Não verificado
Cinco execuções verdes em `--integration`; `--task` com aceite real; efeito de a trava ser a mesma sob disputa real com outro agente (testado só com dois gates de teste e a execução 1 que esperou 8 s).

## Bloqueios / decisão do coordenador
Escolher: (a) provar as cinco em `--task` na minha branch (artifact ignorado) e deixar `--integration` ser provado pelo integrador após regenerar o manifesto; ou (b) integrar a branch, regenerar o manifesto e rodar as cinco em `--integration` nela. Também: 877 zumbis de Chromium numa única execução sugerem acúmulo na VM (fora de escopo).

## Próxima ação
Coordenador decide (a) ou (b); executar as cinco, uma trava por execução.

## Medidas
- `MemAvailable` início 2878 MB · fim 2985 MB (execução 1).
- Tokens: não medido. Duração da tarefa: cerca de 25 min.
