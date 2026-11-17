# INT-01a — handoff

**Estado:** pronto para revisão (revisão concluída; somente leitura da branch revisada).

## O que foi feito
- Revisão semântica de `feat/auth-profiles-p0` (`e2f3a87`) contra `develop` (`6cdab84`), arquivo por arquivo, nos 15 arquivos existentes modificados e no que eles chamam (`src/auth-gate.ts`, `src/launcher-codes.ts`, `tools/guest/cockpit-agent-launcher.sh`, trechos de `src/auth-profiles.ts` e `src/auth-profiles-http.ts`).
- Relatório: `docs/reviews/auth-profiles-p0.md` (veredito, tabela por arquivo, 13 achados, A1–A16, cobrança, correções, conflitos).
- Veredito: integrável **desligada com ressalvas** (não idêntica a `develop`: códigos/textos de erro, 200 ms, status das rotas, manifesto); **não pode ser ligada** (F1 Codex com chave de API aceito; F2 método do Claude só no handshake; F4 turno vazado prende a VM).
- Achados: 2 altos, 4 médios, 5 baixos, 2 informativos.

## Comandos executados e resultado
- `git worktree add --detach /worktrees/ck-INT-01a-src e2f3a87` + `cp -al /worktrees/ck-integration/node_modules …` (autorizado pelo brief).
- `bun --no-env-file test tests/auth-{gate,profiles-http,profiles,launcher,profiles-cli}.test.ts`: 21/21, 14/14, 15/15, 23/23, 13/13.
- `flock /worktrees/.ck-gate.lock bun --no-env-file test` (suíte completa na ponta): 618 pass, 0 fail, 58 arquivos, 160,7 s (318 s com espera da trava).
- `bun --no-env-file run typecheck`: exit 0.
- Sondas do revisor (rascunho fora do repositório, `scratchpad/int01a/probe.test.ts`, importando a ponta): P1 (Codex `apiKey`/tipo desconhecido aceitos), P2 (Claude: método trocado após handshake não é visto), P3 (rotas desligadas 401/405), P4 (terminal antes do `startRun` → conexão nunca fecha): 4/4.
- `git merge-tree` (modo trivial, sem escrita) `int/ok-000` × branch: 0 conflitos.

## Não verificado
- Comportamento com CLIs reais (proibido/indisponível): precedência real de `apiKeyHelper`/`env` no Claude (F2), variáveis de chave no `codex app-server` (F3), ordem real de eventos (F4).
- `f1-accept hermetic` não rodado. Nenhum teste prova a identidade desligada de `src/index.ts` (só leitura).
- Não lidos: `tools/host/*.sh`, maior parte de `src/auth-profiles*.ts`, corpo dos testes novos, evidências, ADR-0006, `docs/auth-audit-arch.md`, §8.2 da doc.

## Bloqueios
- Nenhum. Observação: o disco `/tmp` acusou "cheio" uma vez durante a sessão (transitório; depois 388 MB livres).

## Próxima ação
- Coordenador confere a amostra (F1 `src/auth-gate.ts:283-288`, F2 `src/auth-gate.ts:263-273` + `src/claude-adapter.ts:393-397`, F4 `src/auth-gate.ts:321-322`).
- Decidir se as correções de honestidade (F6, F7, F8, doc) entram antes de INT-01 na própria branch de perfis.
- O worktree destacado `/worktrees/ck-INT-01a-src` ficou criado (limpo); removê-lo é decisão do coordenador (não apaguei worktree, por regra).

## Medidas
- `MemAvailable`: início 3263 MiB; fim 3043 MiB.
- Duração aproximada: 50 min.
