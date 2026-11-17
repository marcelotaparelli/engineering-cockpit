# ORCH-01a — Revisão semântica de `feat/autopilot-1` e fronteira de extração

| | |
| --- | --- |
| Risco | R1 (a branch **não** será integrada; o Forge fará a orquestração, DH-01) |
| Modelo / effort | Sonnet / high · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-004` · `task/ORCH-01a-autopilot-review` · `/worktrees/ck-ORCH-01a` |
| Arquivos próprios | `docs/reviews/autopilot-1.md` (novo) |
| Teto de tokens | 250 mil (limite, não meta). Medido nas revisões irmãs: 184 mil e 225 mil (Opus) |
| Revisão | coordenador confere no código ao menos três achados, incluindo o mais grave |

## Objetivo
Duas respostas: (1) o que `feat/autopilot-1` (`44e61b2`, 0 commits atrás de `develop`) muda com a flag desligada; (2) que parte dela vale reaproveitar como núcleo do plano de controle do Cockpit, e que parte é orquestração (fica para o Forge).

## Somente leitura
Nada é executado nem escrito em `/worktrees/cockpit-autopilot`. Leia com `git diff develop...feat/autopilot-1 -- <arquivo>` e `git show feat/autopilot-1:<arquivo>`. Para rodar testes da branch: crie o worktree destacado e copie as dependências em **dois comandos separados** (`git worktree add --detach /worktrees/ck-ORCH-01a-src 44e61b2`; depois `cp -al /worktrees/ck-integration/node_modules /worktrees/ck-ORCH-01a-src/`); suíte completa sob `flock`, uma vez. Você **não corrige** a branch. Sondas suas ficam fora do repositório, pequenas.

## Ler (só isto, além do diff)
- `docs/architecture/FIRST-WAVE.md` ficha "INT-01a, INT-02a, ORCH-01a": escopo (8 arquivos existentes modificados, +180 −6), as cinco perguntas por arquivo e o específico de ORCH-01a.
- `docs/architecture/ARCHITECTURE-AUDIT.md` §5.3 (a lista do núcleo reaproveitável, ~1 100 linhas, que você confirma ou corrige) e `docs/architecture/DECISIONS.md` §0.1 (DH-01: fronteira Cockpit × Forge) e §0.3 (plano de controle só com consumidor real).
- `docs/reviews/vm-manager.md` só o §1 e a tabela por arquivo: é o formato a seguir.

## Perguntas adicionais
1. `src/index.ts` e `src/server.ts` com a flag desligada: rotas novas respondem o quê (em `develop`: 404 ou 405)? Algum campo novo em resposta existente? Alguma variável de ambiente que passa a recusar a partida?
2. `public/mission.js`, `public/app.js`, `public/index.html`: o que o operador vê de diferente com a flag desligada?
3. O autopilot envia prompts sozinho: que guardas existem (aprovação, limite, parada), e alguma delas é só texto de instrução ao modelo (proibido por DH-05)?
4. Núcleo reaproveitável: para cada módulo da lista de AUDIT §5.3, `reaproveitar como está` / `reaproveitar com mudança` (qual) / `não reaproveitar` (por quê), com contagem de linhas e dependências de cada um.
5. `git merge-tree --write-tree int/ok-004 feat/autopilot-1`: conflitos além de `docs/artifact.sha256`?

## Entrega: `docs/reviews/autopilot-1.md`
Mesma estrutura de `docs/reviews/vm-manager.md`, mais a tabela do núcleo reaproveitável (pergunta 4) e a fronteira proposta em até 15 linhas.

## Parar e escalar
Achado alto, ou a fronteira de extração contestada (você discorda da lista de AUDIT §5.3 em mais de um módulo): termine o relatório com o que tem, marque `ESCALAR: Opus / high` no topo e diga por quê.

## Aceite
Todo achado tem severidade, `arquivo:linha` e cenário. Nenhuma afirmação de comportamento ao vivo. O que não foi lido é dito.
