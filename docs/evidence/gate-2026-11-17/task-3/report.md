# F1 acceptance — hermetic

- commit: `b38385b`
- at: 2026-11-17T16:05:31.273Z
- overall: **FAIL**

| step | what | result | time | detail |
| --- | --- | --- | --- | --- |
| typecheck | tsc --noEmit (strict) | PASS | 0.5 s | clean |
| suite | full deterministic suite (bun test) | PASS | 176.4 s | 542 pass / 0 fail |
| e4-drill | E4 recovery drill (real Cockpit processes, kill -9, orphans) | PASS | 3.2 s | overall PASS |
| visual-check | Chromium: Codex flow (login, stream, approval, interrupt, layouts) | PASS | 5.6 s | 23/23 checks |
| brand-visual-check | Chromium: brand and responsive layouts | PASS | 5.5 s | 23/23 checks |
| f1-visual-check | Chromium: two tabs share the session, logout, L5 stream, L6 unsupported | PASS | 2.9 s | 12/12 checks |
| f1-browser-acceptance | Chromium: Claude AskUserQuestion/approval, kill -9 restarts, session timers | PASS | 60.9 s | 52/52 checks |
| artifact | artifact manifest matches the tree | FAIL | 0 s | exit 1:       at /worktrees/ck-FND-03/scripts/artifact.ts:6:62 |  | Bun v1.4.4 (Linux x64) |
