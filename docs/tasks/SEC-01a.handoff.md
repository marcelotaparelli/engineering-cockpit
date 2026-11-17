# SEC-01a — handoff

**Estado:** pronto para revisão (coordenador lê inteiro; **aprovação do operador exigida antes de SEC-01b**).
**Branch:** `task/SEC-01a-release-adr` (base `int/ok-000` `b571f26`) · **Arquivo:** `docs/adr-0011-instalacao-por-release.md`.

## O que foi feito
ADR-0011 com as sete decisões do brief, cada uma apontando para `arquivo:linha` ou marcada [H]/[I]:
- D1 release nasce de espelho bare próprio (`fetch file://` da marca, conferida contra o SHA40 aprovado), `git archive` → `releases/<sha40>` só leitura; prova por `sha256sum -c docs/artifact.sha256` + hash do manifesto aprovado.
- D2 `ExecStart=<bun absoluto> --no-env-file <release>/src/index.ts`; a unit é o ponteiro (sem symlink); troca/volta = `install --release` do release desejado.
- D3 `COCKPIT_DATA_DIR` explícito, padrão `$XDG_STATE_HOME/engineering-cockpit`; padrão de dev (`<checkout>/data`) intacto.
- D4 Bun copiado para fora dos repositórios; `msb` por nome com `PATH` mínimo verificado (o ledger exige `argv[0] === "msb"`).
- D5 `doctor` avalia a unit instalada; FAIL bloqueante para raiz/dados em checkout Git do Cockpit ou em `COCKPIT_PROJECTS_BASE`; só em `service doctor`/`install --release`, logo sem falso positivo no dev.
- §5 ensaio isolado (porta 8797, unit transitória, dados copiados); §6 roteiro de 12 passos com volta por passo e volta completa V1–V5; §7 o que SEC-01b implementa; §8 testes; §10 hipóteses; §11 aprovações.

## Comandos executados (todos na VM, só leitura do repositório ou em scratchpad)
- `sed`/`grep`/`cat` nos arquivos da lista do brief; leituras extras pequenas, declaradas: `scripts/artifact.ts`, `.gitignore`, `package.json`, `MASTER-EXECUTION-PLAN.md` 240-268 (passos de HUM-01, necessários para citar o passo que responde cada [H]), audit 274-285 (A1–A8), `grep` de `spawn`/`import.meta.url`/`minimalChildEnv` em `src/`.
- `git ls-files tools` → só `tools/systemd/cockpit.service` (`tools/runtime` não é rastreado). `ls bunfig.toml` → ausente.
- Em scratchpad: `git init --bare` + `git fetch file:///worktrees/ck-SEC-01a refs/tags/int/ok-000` → resolveu `b571f26…` [V]; `git archive | tar -x` + `sha256sum --check --strict` de `docs/artifact.sha256` → PASS [V]; 1 byte alterado em `src/config.ts` → FAILED [V]; `chmod -R u-w,go-rwx` → 0 arquivos graváveis, 0 links [V]. Hash do manifesto em `b571f26`: `a8a25ddc…1d4ded`.
- Nenhum `systemctl`, `msb`, rede, `/workspace` ou `data/`.

## Não verificado
- Recusa do `index-pack` a objeto adulterado via `fetch file://` [I]; recusa do Git a sobrescrever marca sem `--force` [I].
- Nome `BUN_RUNTIME_TRANSPILER_CACHE_PATH` no Bun 1.4.4 [I] (teste 8 de SEC-01b).
- `systemd-run --user -p EnvironmentFile=…` aceito em unit transitória [I].
- Comportamento de `tar` como não root (aplica umask) [I]; aqui rodou como root.
- Tudo que é do host: H1–H7 (§10).

## Bloqueios / decisões para o coordenador
- **Lacuna em HUM-01:** nenhum passo dá o diretório de dados atual (H3), o caminho e `stat` de `bun`/`msb` (H4), nem se `$HOME` é árvore Git (H5); a não montagem de `~/.local`/`~/.config` em VM (H1) só fecha com `findmnt` em HUM-01b. Proposta em §11 item 8 (fora dos meus arquivos: OPS-01).
- **Lista de arquivos de SEC-01b** precisa incluir `scripts/service.ts`, `src/f1-systemd-smoke.ts` e testes (`tests/f1-service*.test.ts`, `tests/support/fake-systemd.ts`, `tests/f1-systemd-smoke.test.ts`).
- Exposição residual: a cópia antiga de `data/` segue na árvore montada nas VMs até decisão do operador (§11 item 7).

## Próxima ação
Coordenador revisa; operador aprova §11; respostas de HUM-01 substituem H2–H4/H7 no roteiro; só então SEC-01b.

**MemAvailable:** 3154 MiB no início, 3082 MiB no fim · **Duração:** ~15 min.
