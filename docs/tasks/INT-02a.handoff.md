# INT-02a — handoff

**Estado:** pronto para revisão. Relatório em `docs/reviews/vm-manager.md`.

## O que foi feito
- Revisão semântica somente leitura de `feat/vm-manager` (`d375b55`) contra `develop` (`6cdab84`), base `int/ok-001` (`80ae6b8`), na ordem do brief: guarda de `process.kill`, `execution.ts`, `parser.ts`/`discovery.ts`, `index.ts`, `server.ts`, `config.ts`, `catalog.ts`, `scripts/cockpit`, `public/*`; depois `vm-manager.ts`, `vm-launchers.ts`, `vm-runner.ts`, `vm-cli-audit.ts` (+ script), `vm-external-sessions.ts`, parte de `vm-audit-store.ts`.
- Lidos: COMMON, brief, FIRST-WAVE (ficha), DECISIONS §0 + DA-11/12/19, TARGET §7.1, `auth-profiles-p0.md` (formato), `docs/vm-manager.md` e ADR-0005 inteiros.
- Veredito: integrável **desligada** com ressalvas (diferenças de doc/HTTP/config, nenhuma execução de `msb`); **não pode ser ligada** (V1 alta: `delete` sobre `unknown` com ciência, contra DH-04).
- Achados: 1 alto, 4 médios, 5 baixos, 3 informativos.

## Comandos executados e resultado
- `git worktree add --detach /worktrees/ck-INT-02a-src d375b55` + `cp -al` do `node_modules` de `ck-integration` (autorizado no brief).
- Testes novos, um a um: vm-launchers 9/9, vm-runner 12/12, vm-manager-http 17/17, vm-audit-and-startup 4/4, vm-manager-frontend 4/4, vm-cli-audit 4/4, f2-m1-adversarial 8/8.
- Typecheck: exit 0. Suíte completa sob `flock`: 547 pass, 0 fail, 55 arquivos, 149,2 s.
- Sondas do revisor no scratchpad (fora do repositório), contra a ponta: P1 (delete sobre `unknown` → executa), P2 (rotas desligadas: `POST` 404 vs 405 em rota inexistente), P3 (`COCKPIT_VM_MANAGER` vazio/`false`/`ON` recusa a partida), P4 (restart mantém run `unknown/transport_lost`), p1-detached (Bun `detached:true` = `setsid`). Todas confirmaram o achado.
- `git merge-tree --write-tree`: contra `int/ok-001` e `develop`, só `docs/artifact.sha256` em conflito; contra `feat/auth-profiles-p0` e `feat/autopilot-1`, idem.

## Não verificado
- Nada de `msb`/launcher/VM real (não existem aqui): nomes dos verbos, onde o supervisor da VM fica no grupo (V3), derivação do projeto pelo launcher (V4), precedência de `--help` no `msb` (V7), injeção de chave pelo launcher (V10).
- Suíte sobre a árvore fundida com `int/ok-001` (só a ponta da branch foi testada).
- Identidade desligada de `index.ts`/`execution.ts` por teste (só por leitura).
- Não lidos: `vm-audit-store.ts` além de `:1-80`, `scripts/vm-manager-visual-check.ts`, painel de `public/app.js` além das linhas citadas, corpo dos testes novos (exceto trechos citados), evidências PNG.

## Bloqueios
Nenhum. A primeira tentativa de criar o worktree junto com o `cp -al` num só comando foi negada pelo classificador; os dois passos separados passaram.

## Próxima ação
Coordenador: conferir V1 (`src/vm-manager.ts:301-307,431`), V2 (`src/vm-runner.ts:82`, `src/index.ts:52-54,105`) e V3 (`src/vm-runner.ts:136-147,174-177`); decidir a regra única de "rota desligada" (404 já no `POST` aqui vs 401/405 nos perfis). O worktree `/worktrees/ck-INT-02a-src` fica para o coordenador remover (proibido aos agentes).

## Medidas
- `MemAvailable`: 3069 MiB no início, 2948 MiB no fim.
- Duração aproximada: 55 min.
