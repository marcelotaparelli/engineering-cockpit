# Travas de arquivo (só o coordenador edita)

Um dono por arquivo por vez. Ninguém escreve fora da própria linha.

| Tarefa | Branch | Worktree | Arquivos próprios | Estado |
| --- | --- | --- | --- | --- |
| OPS-01 | `task/OPS-01-hum01` | `/worktrees/ck-OPS-01` | `docs/arch/hum-01.md`, `scripts/hum-01-collect.sh`, `tests/hum-01-collect.test.ts`, `docs/tasks/OPS-01.handoff.md` | aberta |
| FND-04 | `task/FND-04-flakes` | `/worktrees/ck-FND-04` | `scripts/brand-visual-check.ts`, `tests/frontend.test.ts`, `docs/tasks/FND-04.handoff.md` | aberta |
| INT-01a | `task/INT-01a-auth-review` | `/worktrees/ck-INT-01a` | `docs/reviews/auth-profiles-p0.md`, `docs/tasks/INT-01a.handoff.md` | aberta |
| DATA-01a | `task/DATA-01a-backup-adr` | `/worktrees/ck-DATA-01a` | `docs/adr-0010-backup-restauracao.md`, `docs/tasks/DATA-01a.handoff.md` | aberta |
| SEC-01a | `task/SEC-01a-release-adr` | `/worktrees/ck-SEC-01a` | `docs/adr-0011-instalacao-por-release.md`, `docs/tasks/SEC-01a.handoff.md` | brief pronto; abre na primeira vaga |
| coordenador | `integration/next` | `/worktrees/ck-integration` | `docs/tasks/*.brief.md`, `docs/tasks/LOCKS.md`, `docs/tasks/wave-1/**`, `docs/architecture/**` | — |
| Integrador | `integration/next` | `/worktrees/ck-integration` | `docs/artifact.sha256` | — |

Ninguém, sem decisão do operador: `package.json`, `bun.lock`, `tsconfig.json`, `scripts/cockpit`, `tools/systemd/**`, `src/**` já existente, `public/**`.

Sobreposições conhecidas com branches paradas (não são travas desta onda, mas viram conflito depois):
- `scripts/brand-visual-check.ts`: `feat/auth-profiles-p0` e `feat/autopilot-1` trazem o commit `9b35c56`, que FND-04 porta. Mudança idêntica, sem conflito esperado.
- `src/artifact.ts`: modificado por `feat/auth-profiles-p0`; nenhuma tarefa desta onda o toca.
