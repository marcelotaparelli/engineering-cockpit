# OPS-01 — handoff (rodada 2, após a revisão de segurança)

**Estado:** pronto para nova revisão. Branch `task/OPS-01-hum01`. Coletor fixado no commit `e10fa16`; SHA-256 `e4eb6bce46fba74f6ddfda8cf1570c40070ee9b6a84deaf8e9f0d615bc4421b4`.

## O que há
- `scripts/hum-01-collect.sh`, `docs/arch/hum-01.md`, `tests/hum-01-collect.test.ts` (35 testes). Passos 1 a 8 mais h1, h3, h4, h5 (ADR-0011).

## Correções da revisão (OPS-01-review-1.md) e teste que cobre
1. Saída só por extração positiva (decisão 1): filtros por fonte, `unclassified_lines=N` — teste "steps observed, nothing planted leaves" (20 valores plantados: `curl -u`, heredoc, comentário, JSON, `--env NOME valor`, `echo | msb`, aspas, `$'…'`, 32 hex, base64 com `/`, `msb list` compacto com `env`, `ExecStart --token`, `cockpit.env` multilinha) e "no whole-line masking helper is left".
2. Launcher link simbólico não é lido — mesmo teste (`skipped_symlink=`, sentinela do `auth.json` ausente).
3. `msb list` compacto: só pares `name`/`status`/`state` — mesmo teste e "compact JSON, plain text, and a VM called running-old".
4. `find` que falha vira `NOT_VERIFIED` (conferência do repositório e passo 6) — testes "a write inside the repo is a FAIL; a find that fails…" e "a failing find never becomes OBSERVED (step 6)".
5. `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0`, cache e tmp do bun em `<out>/.work` — o repositório fica intacto em "with both, the tools run directly with bun…" [o zero arquivo em `$HOME` é do revisor, [M]; aqui só o ambiente é conferido pela leitura do código].
6. Teste estrutural de toda palavra de comando, argumentos da lista fechada e redirecionamentos, com as 11 mutações do revisor mais 6 — testes "mutation is rejected: …" e "the structural checker finds nothing".
7. `--print`/`--help`/documento listam o que as ferramentas fazem por baixo; passos 2 e 3 exigem `--execute-installation-checkout-code` e `--manifest-sha256` com `sha256sum --check --strict --quiet docs/artifact.sha256` e hash do manifesto antes de executar; nenhum binário de dentro do repositório fora da opção — testes "steps 2 and 3: execute checkout code only with…" (4) e "--print and --help".
8. Argumentos do `ExecStart` fora; valor multilinha só vira nome; chave indentada achada; `running-old` parada não abre o passo 8 (exige `status=`/`state=` igual a `running`/`started`); caminhos reais comparados (link, `..`); uid 0 recusado; `.work` no manifesto; ganchos só com `HUM01_TEST=1` e "MODO DE TESTE" — testes "guards", "an indented COCKPIT_DATA_DIR…", "the manifest covers .work too".

## Resultados
- `sh -n`: ok. Teste do coletor: 35 pass / 0 fail. Typecheck: ok. Suíte completa sob `flock`: ver resposta ao coordenador.

## Não verificado
- Nada em Arch real; formato real de `msb list`, de `systemctl show` e nomes de VMM são hipóteses [H]. As ferramentas dos passos 2/3 só foram exercitadas com `bun` de mentira. Que o cache do transpilador não escreve em `$HOME` é medição do revisor, não repetida aqui.
- `git` com `safe.directory`; GETs contra serviço vivo; token maior que o corte.

## Limites conhecidos
- O manifesto não cobre `tools/runtime` (binário do bun); o coletor prefere o `bun` do PATH.
- Nomes de variável e de flag aparecem na saída (por desenho).
