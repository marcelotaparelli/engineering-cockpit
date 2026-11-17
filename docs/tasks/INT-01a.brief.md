# INT-01a — Revisão semântica de `feat/auth-profiles-p0`

| | |
| --- | --- |
| Risco | R3 (revisão; a branch muda contas, cobrança e `spawn`) |
| Modelo / effort | Opus / high · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-000` · `task/INT-01a-auth-review` · `/worktrees/ck-INT-01a` |
| Arquivos próprios | `docs/reviews/auth-profiles-p0.md` (novo) |
| Teto de tokens | 250 mil (limite, não meta) |
| Revisão | coordenador confere no código ao menos três achados, incluindo o mais grave |

## Objetivo
Dizer, arquivo por arquivo, se `feat/auth-profiles-p0` (`e2f3a87`, 0 commits atrás de `develop`) pode ser integrada **desligada** sem mudar o comportamento de `develop`, e o que tem de ser corrigido antes.

## Somente leitura
Nada é executado nem escrito em `/worktrees/cockpit-auth-profiles`. Leia com `git diff develop...feat/auth-profiles-p0 -- <arquivo>` e `git show feat/auth-profiles-p0:<arquivo>`. Se precisar rodar testes da branch: `git worktree add --detach /worktrees/ck-INT-01a-src e2f3a87` e `cp -al /worktrees/ck-integration/node_modules /worktrees/ck-INT-01a-src/` (execução pesada sob `flock`). Você **não corrige** a branch.

## Ler (só isto, além do diff)
- `docs/architecture/FIRST-WAVE.md` ficha "INT-01a, INT-02a, ORCH-01a": o escopo exato (15 arquivos existentes modificados, +183 −18), as cinco perguntas por arquivo e o específico de INT-01a.
- `docs/architecture/DECISIONS.md` §0 e as entradas DA-11, DA-12, DA-19 (as decisões contra as quais o trecho é confrontado).
- Na branch, o documento que lista as correções A1–A16 (procure em `git diff --name-only develop...feat/auth-profiles-p0 -- docs`).

## Ordem sugerida (do mais arriscado ao menos)
`src/execution.ts`, `src/msb-transport.ts`, `src/provider.ts`, adaptadores, `src/index.ts`, `src/server.ts`, `src/config.ts`, `src/service.ts`, `scripts/cockpit`, `src/artifact.ts`, resto. Depois os arquivos **novos** da branch, só no que os 15 chamam.

## Entrega: `docs/reviews/auth-profiles-p0.md`
1. Veredito geral em três linhas.
2. Tabela por arquivo: flag desligada idêntica a `develop`? (`sim` + teste que prova · `não` + diferença · `não provado`) · invariante tocado · veredito.
3. Achados: severidade, `arquivo:linha` (da branch), cenário de falha concreto, como foi verificado ([V] lido, [M] teste executado, [I] inferido).
4. A1–A16: para cada uma, `resiste` / `refutada` / `não testável aqui`, com o motivo.
5. Cobrança: todo caminho em que a branch permite, facilita ou esconde uso de chave de API (inclusive Codex com chave).
6. Correções exigidas antes de INT-01 e testes que faltam.
7. Conflitos previsíveis com esta onda: `scripts/brand-visual-check.ts` (FND-04 porta o commit `9b35c56`) e `src/artifact.ts`.

## Aceite
Todo achado tem severidade, `arquivo:linha` e cenário. Nenhuma afirmação de comportamento ao vivo (não há provider aqui). O que não foi lido é dito.
