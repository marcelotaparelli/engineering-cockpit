# INT-02a — Revisão semântica de `feat/vm-manager`

| | |
| --- | --- |
| Risco | R3 (revisão; a branch opera VMs e muda a descoberta de todos) |
| Modelo / effort | Opus / high · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-001` · `task/INT-02a-vm-review` · `/worktrees/ck-INT-02a` |
| Arquivos próprios | `docs/reviews/vm-manager.md` (novo) |
| Teto de tokens | 250 mil (limite, não meta). Medido em INT-01a: 184 mil |
| Revisão | coordenador confere no código ao menos três achados, incluindo o mais grave |

## Objetivo
Dizer, arquivo por arquivo, se `feat/vm-manager` (`d375b55`, **8 commits atrás** de `develop`, base comum `1a214d6`) pode ser integrada **desligada** sem mudar o comportamento de `develop`, e o que tem de ser corrigido antes.

## Somente leitura
Nada é executado nem escrito em `/worktrees/cockpit-vm-manager`. Leia com `git diff develop...feat/vm-manager -- <arquivo>` e `git show feat/vm-manager:<arquivo>`. Para rodar testes da branch: `git worktree add --detach /worktrees/ck-INT-02a-src d375b55` e `cp -al /worktrees/ck-integration/node_modules /worktrees/ck-INT-02a-src/` (suíte completa sob `flock`, uma vez). Você **não corrige** a branch. Sondas suas ficam fora do repositório, em arquivos pequenos (o `/tmp` é tmpfs de 512 MB e já encheu uma vez nesta onda).

## Ler (só isto, além do diff)
- `docs/architecture/FIRST-WAVE.md` ficha "INT-01a, INT-02a, ORCH-01a": o escopo (12 arquivos existentes modificados, +523 −17), as cinco perguntas por arquivo e o específico de INT-02a.
- `docs/architecture/DECISIONS.md` §0 e as entradas DA-11, DA-12, DA-19; `docs/architecture/TARGET-ARCHITECTURE.md` §7.1 (`unknown`, cerca física = parar a VM, exclusão).
- `docs/reviews/auth-profiles-p0.md` só o §1 e a tabela por arquivo: é o formato a seguir, e mostra o tipo de diferença "desligada" que apareceu lá (códigos de erro, respostas HTTP de rotas novas, textos da UI, afirmações da doc).
- Na branch, o documento que descreve o VM Manager e as correções da revisão dela (procure em `git diff --name-only develop...feat/vm-manager -- docs`).

## Ordem sugerida
`tests/f2-m1-adversarial.test.ts` (a exceção nova na guarda estática de `process.kill`: o que exatamente passa a ser permitido e onde), `src/execution.ts` (`vmActivity`, `lockVm` contra a ocupação por `unknown`), `src/parser.ts` e `src/discovery.ts` (mudam a descoberta com a flag desligada?), `src/index.ts`, `src/server.ts`, `src/config.ts`, `src/catalog.ts`, `scripts/cockpit`, `public/*`. Depois os arquivos novos, só no que esses chamam e em todo ponto que executa `msb` com verbo que altera estado.

## Perguntas adicionais desta revisão
1. O atraso de 8 commits: `git merge-tree --write-tree int/ok-001 feat/vm-manager` dá conflito? Algum dos 8 commits de `develop` muda o sentido de código que a branch altera (mesmo sem conflito textual)?
2. Todo caminho que chega a `msb start/stop/remove/create`: que confirmação exige, o que impede a VM reservada, o que acontece com execução `unknown` naquela VM (DH-04: `remove` tem de ser bloqueado; `stop` é a cerca permitida).
3. Com a flag desligada, existe qualquer caminho que execute `msb` com verbo que altera estado?
4. Cobrança: a branch cria VM ou muda launcher de forma que possa introduzir variável de chave de API?

## Entrega: `docs/reviews/vm-manager.md`
Mesma estrutura de `docs/reviews/auth-profiles-p0.md`: veredito em três linhas; tabela por arquivo (desligada idêntica? `sim` + teste · `não` + diferença · `não provado`; invariante; veredito); achados com severidade, `arquivo:linha` da branch, cenário concreto e como foi verificado; o atraso de 8 commits; correções exigidas antes de INT-02 e testes que faltam; conflitos previsíveis com `feat/auth-profiles-p0` (as duas mexem em `public/app.js`, `scripts/cockpit`, `src/config.ts`, `src/execution.ts`, `src/index.ts`, `src/server.ts`).

## Aceite
Todo achado tem severidade, `arquivo:linha` e cenário. Nenhuma afirmação de comportamento ao vivo (não há `msb` aqui). O que não foi lido é dito.
