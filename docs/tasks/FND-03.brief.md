# FND-03 — Gate oficial em fila única, com medição

| | |
| --- | --- |
| Risco | R1 |
| Modelo / effort | Sonnet / medium · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-008` · `task/FND-03-gate` · `/worktrees/ck-FND-03` |
| Arquivos próprios | `scripts/gate.sh`, `tests/gate.test.ts` (novos); opcionalmente `scripts/f1-acceptance.ts` (só para uma opção que pule o passo do manifesto); `docs/evidence/gate-2026-11-17/**` (novo) |
| Teto de tokens | 250 mil (limite, não meta) |
| Revisão | Sonnet / medium |

## Objetivo
Um único comando, `scripts/gate.sh`, que roda o aceite hermético do projeto **um por vez na máquina**, mede o que custou e diz o resultado em uma tela. É o que builders e o integrador passam a usar no lugar do `flock` manual.

## Ler (só isto)
- `CLAUDE.md` (regras) e `docs/architecture/FIRST-WAVE.md` ficha FND-03 e §7 (medições e limites).
- `scripts/f1-acceptance.ts` (o que o nível `hermetic` roda e como reporta; o passo `artifact` é o último) e `scripts/cockpit` (como `f1-accept` é chamado).
- `docs/tasks/wave-1/REPORT.md`, seções "Integração" e "Observações de processo" (como o gate foi rodado à mão nesta onda: `flock /worktrees/.ck-gate.lock`, amostra de `MemAvailable` a cada 5 s; duração medida de 379 s com espera de trava, menor `MemAvailable` 2 252 MB).

## Escopo
1. `scripts/gate.sh` (POSIX `sh` ou `bash`; declare qual), dois modos:
   - `--task`: para branch de tarefa. O passo do manifesto **não reprova** (o manifesto nunca é commitado em branch de tarefa; quem o regenera é o integrador). Todo o resto vale.
   - `--integration`: completo, manifesto incluído.
2. Fila única por `flock`. A trava tem de ser **a mesma** que os agentes desta onda já usam (`/worktrees/.ck-gate.lock`) quando ela existir; fora deste ambiente, um padrão sensato sob o diretório temporário do usuário, com variável para trocar. Quem espera a trava diz que está esperando e por quanto tempo esperou.
3. Medição, gravada num arquivo de resultado ao lado do relatório do aceite e impressa no resumo: duração total, tempo esperando a trava, menor `MemAvailable` durante a execução, carga de 1 min no início e no fim, número de processos zumbis de Chromium ao fim (nesta VM eles ficam na tabela de processos), commit e se a árvore estava suja.
4. Regra de resultado (FIRST-WAVE §7): gate vermelho com menor `MemAvailable` abaixo de 400 MB sai como `NOT_VERIFIED` (código 2), não como `FAIL`. Códigos: 0 PASS, 1 FAIL, 2 NOT_VERIFIED.
5. Resumo de uma tela: uma linha por passo, o total e as medições.

## Fora do escopo
`scripts/cockpit`, `src/artifact.ts`, `package.json`, qualquer arquivo de `src/`. O gate não instala nada e não usa rede.

## Testes
- `tests/gate.test.ts`: com um aceite falso (o script aceita um comando substituto só para teste, por variável com nome explícito de teste), prove: dois gates disparados juntos, o segundo espera e os dois terminam; modo tarefa ignora só o passo do manifesto; códigos 0, 1 e 2; a regra dos 400 MB (com leitura de memória substituível em teste).
- Prova real: **cinco execuções consecutivas verdes em `--integration`** no seu worktree (o manifesto da base confere; você não o altera), com as medições das cinco em `docs/evidence/gate-2026-11-17/`. São cerca de 4 minutos cada: rode uma após a outra, sem laço dentro de uma trava.
- Typecheck. A suíte completa já roda dentro do gate.

## Aceite
Os testes acima; cinco verdes seguidas com duração e memória registradas; a branch não contém commit em `docs/artifact.sha256`; handoff com a tabela das cinco execuções. Se alguma das cinco falhar, **não repita até passar**: registre qual passo falhou, com o log, e pare (é evidência de teste intermitente; outra tarefa cuida disso).
