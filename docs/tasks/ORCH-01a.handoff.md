# Handoff ORCH-01a — revisão semântica de `feat/autopilot-1` e fronteira de extração

**Estado:** pronto para revisão. **ESCALAR: Opus / high** (achado alto O1; fronteira diverge de AUDIT §5.3 em mais de um trecho).
**Branch:** `task/ORCH-01a-autopilot-review` · base do brief `int/ok-004` (`811b881`) · revisado `feat/autopilot-1` `44e61b2` contra `develop` `6cdab84`.

## O que foi feito
- Relatório `docs/reviews/autopilot-1.md` (formato de `vm-manager.md`): veredito, tabela dos 8 arquivos existentes, 12 achados, perguntas 1–5 do brief, tabela do núcleo reaproveitável, fronteira em 7 linhas, correções exigidas, o que não foi lido/provado.
- Achados: 1 alto, 4 médios, 3 baixos, 4 informativos. Alto (O1): `unknown` não bloqueia o projeto; o motor despacha outra execução na mesma VM sem humano e permite "Tentar de novo" sobre `run_unconfirmed` (DH-04).
- Nenhuma escrita em `/worktrees/cockpit-autopilot` nem em `/workspace`.

## Comandos executados e resultado
- `git worktree add --detach /worktrees/ck-ORCH-01a-src 44e61b2`; `cp -al .../ck-integration/node_modules` (dois comandos separados). O worktree destacado continua lá (apagar é proibido para mim).
- `bun --no-env-file run typecheck` na ponta: exit 0.
- `flock /worktrees/.ck-gate.lock bun --no-env-file test` na ponta: 637 pass, 0 fail, 60 arquivos, 174,3 s.
- Cinco sondas fora do repositório (`/tmp/claude-0/-workspace/cee133f0-7df3-45f9-b096-ffa6107dbaa8/scratchpad/orch01a-probes/`): status das rotas desligadas (P1), `unknown` não ocupa o projeto (P2), tarefa independente despachada com HOLD aberto (P3), variáveis que recusam a partida desligada (P4), cobertura do alarme de comando crítico e do portão por palavras (P5). Todas confirmam os achados.
- `git merge-tree --write-tree int/ok-004 feat/autopilot-1`: árvore `39554a8`, exit 0, sem conflito (nem em `docs/artifact.sha256`). Contra `develop`: árvore `b64d86f`, sem conflito.

## Não verificado
- Qualquer comportamento com provider, VM ou `msb` reais (tudo é simulado).
- Efeito visual de O7 (CSS de `#source` em ≤ 900 px sem a flag): só por leitura da cascata.
- Suíte sobre a árvore fundida (só a ponta da branch); `f1-accept hermetic`; Chromium.
- Não lidos: corpo dos métodos de `autopilot-store.ts`, `public/autopilot.js:140-505`, `scripts/autopilot-visual-check.ts`, a maioria dos testes novos, `docs/autopilot.md` §5/§7/§10, evidências e diffs de README/runbook/master-plan.

## Bloqueios
Nenhum.

## Próxima ação (coordenador)
1. Conferir no código ao menos três achados: O1 (`src/autopilot-agents.ts:34-42`, `src/autopilot-engine.ts:306-322,759-760`), O2 (`src/autopilot-protocol.ts:30-35` + `src/autopilot-contract.ts:247-254`), O6 (`src/server.ts:276,332,462-474`; `src/autopilot.ts:21-26`).
2. Decidir se a revisão Opus / high roda (marcada `ESCALAR`) e se a fronteira do §5 (~500 linhas a extrair, não ~1 100) substitui a de AUDIT §5.3.
3. O1 só se resolve no núcleo (REL-01); a branch não será integrada.

## Recursos
`MemAvailable` no início: 2 897 MiB; no fim: 2 951 MiB (2 546 MiB logo antes da suíte; não amostrei durante). Duração aproximada: 15 min de relógio (suíte 3 min).
