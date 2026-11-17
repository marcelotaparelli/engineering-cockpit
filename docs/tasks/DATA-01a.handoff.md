# DATA-01a — handoff

**Estado:** pronto para revisão (coordenador lê o ADR inteiro; operador vê no relatório da onda).
**Branch / worktree:** `task/DATA-01a-backup-adr` · `/worktrees/ck-DATA-01a` · base `int/ok-000` (`b571f26`).
**Arquivos:** `docs/adr-0010-backup-restauracao.md` (novo), este handoff. Nenhum código.

## O que foi feito
- Lidos: COMMON, brief, FIRST-WAVE (fichas DATA-01a/b), DECISIONS §0, e o código da lista do brief (aberturas de banco, `src/runtime-store.ts:279-407`, `src/config.ts`, migrações e `user_version`), mais trechos de `src/index.ts`, `src/execution.ts` (`digest.key`), `src/discovery.ts`, `src/store.ts`, `src/grant-store.ts`, `src/service.ts`, `src/paths.ts` para fundamentar decisões. Branches: só `git grep` dos nomes e `application_id` (sem revisão).
- ADR-0010 escrito: inventário e decisão por arquivo; garantias e limites de `VACUUM INTO`; modos frio/`--live`; interface exata (CLI, API, hooks, códigos); algoritmo de backup, manifesto, verify e restore; prova de serviço parado + cerca por descritor; `.pre-restore-<stamp>`; permissões; recusa em árvore Git; 35 casos de teste numerados; fora de escopo; hipóteses; riscos; 4 pontos de decisão.

## Comandos executados e resultado (todos em bancos temporários no scratchpad; nenhum `data/` nem banco do operador)
- `bun:sqlite` 1.4.4 / SQLite 3.53.4: `busy_timeout` padrão 0, `journal_mode` padrão `delete` [M].
- Escritor com leitor segurando SHARED: `SQLITE_BUSY` em 0 ms [M]. Banco de 100 MB: `VACUUM INTO` 225 ms (tmpfs); escritor concorrente a cada 2 ms: 1250 ok / 96 `SQLITE_BUSY` [M].
- `VACUUM INTO` em conexão somente leitura funciona; parâmetro ligado (`VACUUM INTO ?`) funciona; destino existente → `output file already exists`; dentro de transação → recusado; fonte WAL → saída em `delete` [M].
- Journal quente (escritor morto com `SIGKILL`): abertura somente leitura → `SQLITE_READONLY_ROLLBACK`; banco e journal com SHA-256 iguais antes e depois [M].
- `process.umask(0o077)` → saída do `VACUUM INTO` 0600 (sem ele, 0644) [M]; `fsync` de diretório funciona; `copyFileSync` com `COPYFILE_EXCL` → `EEXIST` [M].
- `procDatabaseHolders` (importada de `src/`, sem alterar) enxerga descritor comum aberto por outro processo e exclui o próprio [M].
- Incidente: o teste de 100 MB encheu `/tmp` (tmpfs de 512 MB) por alguns segundos; arquivos apagados logo em seguida, só os meus no scratchpad. Por isso o ADR exige fixtures < 5 MB.

## Não verificado
- Comportamento no Arch (disco real, tempos, uid do serviço): H1-H5 do ADR.
- Reação do Cockpit a um `SQLITE_BUSY` no meio de um run (inferida: erro propaga; nenhum `busy_timeout` em `src/`).
- Consistência de transação no instantâneo: semântica documentada do SQLite, não medida (caso 7 do ADR prova).
- Typecheck e testes: não se aplicam (só documento).

## Bloqueios
Nenhum.

## Próxima ação
Coordenador revisa o ADR e decide D1-D4 (§12). Depois, DATA-01b implementa exatamente §4-§9.

**MemAvailable:** início 3260 MiB · fim 3039 MiB. **Duração:** ~15 min de relógio.
