# PROV-05 handoff

**Estado:** pronto para revisão. Typecheck limpo; suíte completa sob flock: 532 pass, 0 fail (53 arquivos).
Base real do worktree: `d3e4658` (a branch `int/ok-001` não existe localmente; usei o commit em que a branch nasceu).

## Feito
- `scripts/cli-contract.ts`: único ponto que invoca `codex`/`claude`. `env -i`, `HOME`/`XDG_*`/`CODEX_HOME`/`CLAUDE_CONFIG_DIR` em diretório temporário novo e vazio por chamada (apagado ao fim), `PATH` mínimo, stdin fechado, 20 s, conferência de nomes `API_KEY|TOKEN|AUTH` no ambiente filho, lista de argumentos fechada por regex (recusa login/exec/mcp/-p etc. fora de `--help`). Gera tudo num diretório temporário e copia para `fixtures/contract/` só uma lista fechada (12 arquivos, ~1,8 MB: versões, ajudas citadas, os dois pacotes agregados `codex_app_server_protocol.schemas.json`) + `INDEX.json` (SHA-256) + `INVOCATIONS.txt`.
- `docs/providers/contract-2026-11-17.md`: tabela com 6 perguntas por CLI, arquivo e caminho ou "não exposto".

## Invocações (todas exit 0, nenhuma estourou 20 s, nenhuma pediu login/rede/entrada)
codex: `--version`; `--help`; `app-server --help`; `exec --help`; `login --help`; `app-server generate-json-schema --help`; `app-server generate-ts --help`; `app-server generate-json-schema --out <fixtures/contract/codex/schema-stable>`; `... --out <schema-experimental> --experimental`.
claude: `--version`; `--help`; `auth --help`; `auth status --help`.
Total 13 distintas. O script foi executado 4 vezes (a lista foi estendida por etapas, depois de ler a ajuda da etapa anterior); as primeiras execuções repetiram as invocações anteriores. Cada execução usou HOME novo.
Ajudas de app-server, generate-json-schema e generate-ts foram lidas mas não ficam nas fixtures; `generate-ts` só teve o `--help` lido (não gerei os bindings; o JSON Schema basta).

## Não verificado
- Comportamento ao vivo (HUM-08). `claude auth status` e `codex login status` não executados (fora da lista fechada).
- Esquema de mensagens do Claude (stream-json): não exposto por `--help`.
- Que o app-server 0.169.0 seja recusado pelo adaptador: inferido.

## Bloqueios
Nenhum. Fixtures reduzidas a pedido do coordenador; branch refeita em um único commit sobre d3e4658.

## Próxima ação
Revisão; decidir sobre Codex 0.169.0 e `--permission-mode default` no Claude 2.1.326.
MemAvailable início 3060 MiB, fim 3083 MiB. Duração ~25 min.

## Delta da revisão independente
- Falha ou timeout não toca mais `fixtures/contract/`: `generate()` só troca o diretório (copia para `fixtures/contract.new` e renomeia) depois de todas as invocações OK e de todos os `KEEP` existirem no stage. Prova: sonda fora do repo (binário falso que sai com 1 em `--help`, chamando `generate()` apontada para o `fixtures/contract` real): retornou false, `git status` sem alteração além das minhas mudanças, 12 arquivos, nenhum `.new` restante.
- Lista fechada por igualdade exata com `INVOCATIONS` (`{OUT}` só dentro do stage); regex e `DENIED_WORDS` removidos.
- Doc: `--permission-prompt-tool` não é opção própria; `permissionMode` ausente é aceito; `initialized` citada. `INDEX.json` lista `INVOCATIONS.txt` e fica de fora de si mesmo.
