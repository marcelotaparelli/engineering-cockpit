# FND-04 — Corrigir os dois testes intermitentes

| | |
| --- | --- |
| Risco | R1 |
| Modelo / effort | Sonnet / low · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-000` · `task/FND-04-flakes` · `/worktrees/ck-FND-04` |
| Arquivos próprios | `scripts/brand-visual-check.ts`, `tests/frontend.test.ts` |
| Teto de tokens | 80 mil (limite, não meta) |
| Revisão | Sonnet / medium |

## Objetivo
Dois testes intermitentes passam a ser determinísticos, com a causa declarada.

## Escopo
1. `scripts/brand-visual-check.ts`: portar a correção do commit `9b35c56` (`git show 9b35c56 -- scripts/brand-visual-check.ts`). Só esse arquivo; **não** traga `docs/artifact.sha256` do commit. As branches `feat/auth-profiles-p0` e `feat/autopilot-1` já têm essa mesma mudança: o resultado tem de ser **idêntico byte a byte** ao trecho delas, para não gerar conflito depois (`git diff feat/auth-profiles-p0 -- scripts/brand-visual-check.ts` deve mostrar só o que aquela branch mudou além disso; registre o resultado).
2. `tests/frontend.test.ts`: o auxiliar `sessionIn` (linhas 754-755) usa `Date.now()` real. Encontre os testes de sessão que falham de forma intermitente por causa disso e fixe o relógio.

## Testes
- Cada um dos dois: 30 execuções seguidas, 30 de 30. O visual usa Chromium (`CHROMIUM=/usr/bin/chromium`; veja como `scripts/f1-acceptance.ts:77` o chama): cada execução sob `flock`.
- Suíte completa uma vez no fim, sob `flock`; typecheck.

## Aceite
30/30 nos dois; suíte verde; handoff declara a **causa** de cada intermitência (não o sintoma) e como foi reproduzida, ou diz que não foi reproduzida.

## Parar e escalar
Se a causa de `sessionIn` não for o relógio: pare com a evidência (vai para Sonnet / high). Se a intermitência não se reproduzir em 30 execuções **antes** da correção, registre isso: a correção continua valendo, mas a evidência é "não reproduzido aqui".
