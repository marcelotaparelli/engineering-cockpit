# FND-04b — handoff

Estado: pronto para revisão (nada alterado: "não reproduzido sob carga de CPU").

## O que foi feito
- Medi `scripts/brand-visual-check.ts` sob carga artificial (4 laços `while :` criados e encerrados dentro da trava de cada execução). Nenhuma linha de código foi alterada; `scripts/brand-visual-check.ts` intacto.

## Execuções [M]
| Fase | Carga | Execuções | Verdes | Falhas | Duração | Espera que estourou |
| --- | --- | --- | --- | --- | --- | --- |
| Antes (tentativa 1, lote interrompido) | sim | 2 | 1 | 1 | 8 s / 6 s | falha única: `until(..., 2000)` após o Enter ("teclado: Enter no ponteiro foca a pergunta", "foco visível com anel azul"); login (6000 ms) não falhou |
| Antes (lote do coordenador, 10 máx.) | sim | 10 | 10 | 0 | 6-7 s | nenhuma |
| Depois | — | 0 (sem correção) | — | — | — | — |
Total sob carga: 12 execuções, 1 falha (8%), em espera diferente da do login (FND-04). Dois relatos distintos, sem repetição em 10 consecutivas.

## Causa
Não reproduzido sob carga de CPU (a falha de FND-04, espera do login em 6 s, não apareceu em 12 execuções; a única falha foi uma espera de 2000 ms, não repetida em 10 execuções seguintes). Não inventei outra causa. [H] a falha isolada de 2000 ms pode ser a mesma família (carga de agentes vizinhos), não comprovado.

## Verificações
- `git merge-tree --write-tree HEAD` contra `feat/auth-profiles-p0` e `feat/autopilot-1`: rc=1 em ambos, único conflito em `docs/artifact.sha256` (preexistente, do Integrador); `scripts/brand-visual-check.ts` sem conflito (não alterado).
- Laços de carga vivos ao fim: 0 (`loops_alive=0` após cada execução).
- Zumbis (`ps -eo stat | grep -c '^Z'`): início 1315; fim 1415 (+100 em 12 execuções com Chromium).
- MemAvailable início ~2896 MiB.

## Não verificado
Typecheck não rodado (sem mudança de código). 20 execuções do método original não completadas (método reduzido a 10 pelo coordenador). Sem execuções sem carga (não havia correção).

## Bloqueios / próxima ação
Nenhum. Se a falha de 2000 ms reaparecer no gate, abrir tarefa para essa espera com mais medições.
