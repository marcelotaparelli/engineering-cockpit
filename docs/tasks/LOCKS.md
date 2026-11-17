# Travas de arquivo (só o coordenador edita)

Um dono por arquivo por vez. Ninguém escreve fora da própria linha.

| Tarefa | Branch | Worktree | Arquivos próprios | Estado |
| --- | --- | --- | --- | --- |
| OPS-01 | `task/OPS-01-hum01` | `/worktrees/ck-OPS-01` | `docs/arch/hum-01.md`, `scripts/hum-01-collect.sh`, `tests/hum-01-collect.test.ts`, `docs/tasks/OPS-01.handoff.md` | integrada (`int/ok-011`) |
| FND-04 | `task/FND-04-flakes` | `/worktrees/ck-FND-04` | `scripts/brand-visual-check.ts`, `tests/frontend.test.ts`, `docs/tasks/FND-04.handoff.md` | integrada (`int/ok-007`) |
| INT-01a | `task/INT-01a-auth-review` | `/worktrees/ck-INT-01a` | `docs/reviews/auth-profiles-p0.md`, `docs/tasks/INT-01a.handoff.md` | integrada (`int/ok-001`) |
| DATA-01a | `task/DATA-01a-backup-adr` | `/worktrees/ck-DATA-01a` | `docs/adr-0010-backup-restauracao.md`, `docs/tasks/DATA-01a.handoff.md` | integrada (`int/ok-002`) |
| SEC-01a | `task/SEC-01a-release-adr` | `/worktrees/ck-SEC-01a` | `docs/adr-0011-instalacao-por-release.md`, `docs/tasks/SEC-01a.handoff.md` | integrada (`int/ok-003`) |
| INT-02a | `task/INT-02a-vm-review` | `/worktrees/ck-INT-02a` | `docs/reviews/vm-manager.md`, `docs/tasks/INT-02a.handoff.md` | integrada (`int/ok-004`) |
| ORCH-01a | `task/ORCH-01a-autopilot-review` | `/worktrees/ck-ORCH-01a` | `docs/reviews/autopilot-1.md`, `docs/tasks/ORCH-01a.handoff.md` | integrada (`int/ok-008`) |
| FND-03 | `task/FND-03-gate` | `/worktrees/ck-FND-03` | `scripts/gate.sh`, `tests/gate.test.ts`, `scripts/f1-acceptance.ts` (opcional), `docs/evidence/gate-2026-11-17/**`, `docs/tasks/FND-03.handoff.md` | integrada (`int/ok-010`) |
| FND-04b | `task/FND-04b-visual-wait` | `/worktrees/ck-FND-04b` | `scripts/brand-visual-check.ts` (exceto a linha do `until()` vinda de `9b35c56`), `docs/tasks/FND-04b.handoff.md` | encerrada sem mudança de código (`int/ok-009`) |
| FND-01 | `task/FND-01-rules` | `/worktrees/ck-FND-01` | `CLAUDE.md`, `AGENTS.md`, `.claude/agents/*.md`, `docs/tasks/TEMPLATE-*.md`, `docs/tasks/METRICS.md`, `docs/tasks/FND-01.handoff.md` | integrada (`int/ok-005`) |
| PROV-05 | `task/PROV-05-cli-contract` | `/worktrees/ck-PROV-05` | `scripts/cli-contract.ts`, `fixtures/contract/**`, `docs/providers/contract-2026-11-17.md`, `docs/tasks/PROV-05.handoff.md` | integrada (`int/ok-006`) |
| DATA-01b | `task/DATA-01b-backup` | `/worktrees/ck-DATA-01b` | `src/backup.ts`, `scripts/backup.ts`, `tests/backup*.test.ts`, `tests/backup-support.ts` (aceito pelo coordenador), `docs/runbook.md` (só a seção nova no fim), `docs/evidence/backup-ensaio-2026-11-17.md`, `docs/tasks/DATA-01b.handoff.md`, `docs/adr-0010-backup-restauracao.md` (só a Emenda 1) | integrada (`int/ok-012`) |
| coordenador | `integration/next` | `/worktrees/ck-integration` | `docs/tasks/*.brief.md`, `docs/tasks/LOCKS.md`, `docs/tasks/wave-1/**`, `docs/architecture/**` | — |
| Integrador | `integration/next` | `/worktrees/ck-integration` | `docs/artifact.sha256` | — |

Ninguém, sem decisão do operador: `package.json`, `bun.lock`, `tsconfig.json`, `scripts/cockpit`, `tools/systemd/**`, `src/**` já existente, `public/**`.

Sobreposições conhecidas com branches paradas (não são travas desta onda, mas viram conflito depois):
- `scripts/brand-visual-check.ts`: `feat/auth-profiles-p0` e `feat/autopilot-1` trazem o commit `9b35c56`, que FND-04 porta. Mudança idêntica, sem conflito esperado.
- `src/artifact.ts`: modificado por `feat/auth-profiles-p0`; nenhuma tarefa desta onda o toca.
