# OPS-01 — revisão de segurança independente (rodada 1)

**Revisor:** Opus / high, sessão separada do autor · **Commit revisado:** `5732a85` (`task/OPS-01-hum01`) · **SHA-256 do coletor revisado:** `4f27912d89b9e3c8edfa230c1d986f3553040d4e350d61404dbb3b3406bee7af`
**Veredito:** aprovado com correções obrigatórias (achados 1 a 7). **O coletor não está liberado para o operador.**

Método: binários falsos registrados num `PATH` de teste, `HOME`, repositório e serviço falsos (processo com segredo no ambiente e na linha de comando), e as ferramentas reais `doctor` e `f1-accept real-readonly` executadas pelo coletor. Rótulos: [M] sonda executada · [V] leitura · [H] hipótese.

## O que se sustenta [M]
- Nenhum caminho encontrado que pare, inicie ou reinicie serviço, opere VM, ou execute código vindo de nome de arquivo ou de variável de ambiente (testado sob `dash` e `bash --posix`).
- Nenhum valor de `environ`, de argumentos, do ambiente do gerenciador, do journal ou do token aparece na saída nem no relatório do `f1-accept`.
- O `doctor` lê até 257 bytes do token e só revela válido ou inválido (`src/config.ts:67-87`).
- `--print` não executa nada. O código de saída bate com o estado dos passos. O `MANIFEST.sha256` cobre tudo, exceto `.work/`.
- Teste do coletor 15/15; typecheck limpo.

## Achados

| # | Severidade | Onde | Cenário (verificado por sonda) | Correção mínima |
| --- | --- | --- | --- | --- |
| 1 | alto | `scripts/hum-01-collect.sh:84,206,218` | O passo dos launchers grava a linha inteira e mascara por heurística. Saíram em claro: `curl -u usuário:senha`; chave em heredoc; chave em comentário; chave em JSON; `--env NOME valor`; valor por `echo … \| msb run`; valores com aspas ou `$'…'` (o resto do valor sobrevive); chave de 32 hex (só 40 ou mais é mascarado); base64 com `/` | Não gravar a linha. Gravar só o que for extraído por padrão positivo: nomes de variável sem valor, nomes de flag, origem de volume |
| 2 | alto | `:212`, `:328` | Launcher que é link simbólico para um arquivo de credencial: `[ -f ]` segue o link e o conteúdo vai para o relatório | Recusar link simbólico e alvo fora do diretório esperado |
| 3 | alto | `:83` | `msb list` em JSON compacto (uma linha): a linha inteira casa com `"name"` e todos os campos, inclusive um `env`, vão para a saída. O formato real é [H] | Extrair só os pares `name`, `status`, `state` |
| 4 | alto | `:355-357` | A conferência "nada mudou no repositório" sai `OBSERVED` mesmo quando o `find` falha (permissão negada, timeout): o código de retorno é ignorado | Retorno diferente de zero vira `NOT_VERIFIED` |
| 5 | médio | `:99` | Com a opção dos passos 2 e 3, o Bun grava cache do transpilador em `$HOME/.bun/…`, fora do diretório de saída; contradiz o cabeçalho e o documento | Exportar `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0` (medido: zero arquivos no `HOME`) |
| 6 | médio | `tests/hum-01-collect.test.ts:75,84,90,105` | O teste estático só examina linhas que começam com `x`. Onze mutações passam: `find … -delete`, `systemctl mask`, `. "$ENV_FILE"`, `sed -i`, `git checkout`, `…; systemctl --user try-restart`, `head -c 200` de credencial, `eval`, `sort -o`, `msb pull` fora do `x`, `/usr/bin/rmdir`. O teste de credencial casa `stat` com o nome do arquivo de saída | Lista fechada da primeira palavra de **toda** linha, inclusive builtins; proibir `eval`, `.`, `sh -c`, `command`, caminho absoluto, `find -delete/-exec/-fprint`, `sed -i`, `sort -o`; casamento exato no teste de credencial |
| 7 | médio | `:8,11,160`; `docs/arch/hum-01.md:69` | `--print` e o documento não mostram tudo. Com a opção dos passos 2 e 3, as ferramentas também rodam `systemctl --user show-environment`, `<cada diretório do PATH do cockpit.env>/bun --version` (executa binários), `git rev-parse`, `journalctl -n 5000` e GETs no loopback (cada um gera uma linha `auth_failed` no journal se o serviço estiver ativo, `src/server.ts:482-488`). O próprio coletor executa `<repo>/tools/runtime/…/bun --version` fora do `x`, sem limite de tempo e fora do `--print`. O código executado nesses passos é o do checkout de instalação, não o conferido por hash | Descrever no documento e na ajuda; ver decisões do coordenador abaixo |
| 8 | baixo | vários | `ExecStart` com `--token …` sai em claro (`:146`); valor multilinha em `cockpit.env` vaza um pedaço como "nome de chave" (`:286`); chave indentada dá "não definida"; VM chamada `running-old` parada abre o passo 8 (`:264`); a checagem "fora do repositório" é textual (`:51`); rodar como root não é recusado; `.work/` fica no diretório entregue e fora do manifesto; os ganchos `HUM01_PROC` e `HUM01_OS_RELEASE` redirecionam leituras para qualquer caminho | Mascarar argumentos de `ExecStart`; comparar caminhos resolvidos; recusar uid 0; ganchos só com `HUM01_TEST=1` |

## Não verificado pelo revisor
Nada em Arch real; formato real de `msb list`; nomes reais dos processos de VMM; GETs contra serviço vivo; `git` com `safe.directory` ou `fsmonitor` no host; token maior que o corte de 240 caracteres; suíte completa.

## Decisões do coordenador para a correção
1. **Princípio:** tudo que vai para a saída é extraído por padrão positivo (lista do que pode sair). Mascaramento por lista do que não pode sair está proibido no coletor.
2. **Passos 2 e 3** passam a exigir, além da opção explícita, `--manifest-sha256 <hash>`: antes de executar qualquer código do checkout de instalação, o coletor confere, só com `sha256sum` do sistema, `docs/artifact.sha256` contra a árvore e o hash do próprio manifesto contra o valor informado (publicado no relatório de liberação). Diferença: `NOT_VERIFIED`, nada é executado. A opção muda de nome para dizer o que faz (executa código e o Bun do checkout de instalação, lê o formato do token, consulta o journal, faz GETs no loopback).
3. Fora dessa opção, o coletor **não executa nenhum binário de dentro do repositório**, nem para `--version`.
4. Modo de teste (`HUM01_TEST=1`) fica visível: cabeçalho da saída e do relatório dizem "MODO DE TESTE".
