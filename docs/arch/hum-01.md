# HUM-01 — auditoria somente leitura no host Arch (procedimento verificável)

Escopo aprovado por DH-11: só leitura, só no host, sem reiniciar serviço, sem operar VM, sem acessar conteúdo de credencial. Plano: `docs/architecture/MASTER-EXECUTION-PLAN.md` §6 (HUM-01). Rodada 3 de OPS-01: coletor **mínimo**, que não executa nada do repositório e só grava contagens, palavras de vocabulário fechado e caminhos validados. Este documento não afirma nada sobre o Arch além do que está marcado **[A]**.

## O que é identificado (o operador confere antes de rodar)

| Item | Valor |
| --- | --- |
| Coletor | `scripts/hum-01-collect.sh` (POSIX `sh`; testado com `dash` e com `bash` invocado como `sh`, que é o `/bin/sh` do Arch) |
| Commit que fixa o coletor | `fd6296e` (SHA completo `fd6296eda6d224751cca1c95847e5bbb591c004e`), branch `task/OPS-01-hum01`. Se a integração reescrever commits, vale o SHA-256 abaixo |
| SHA-256 do coletor | `24e000fbf72c1dbd9084b9f40e3167be3fc5e8d37e7d6386460f9fcb5c812a87` |
| Este documento | commit posterior; o operador compara o SHA-256 acima com o do relatório de aprovação |

## Fatos atestados [A]

- A unidade systemd usa o repositório compartilhado como `WorkingDirectory` e `ExecStart`; o serviço estava inativo na consulta do operador. [A]
- O checkout de instalação é o repositório compartilhado, em `develop`. [A]

Consequência de projeto: o coletor não precisa do serviço ativo nem do repositório; ele não recebe o caminho do repositório.

## Procedimento do operador

1. Extrair o coletor de um commit para **fora** do repositório e conferir o hash:
   ```
   mkdir -m 700 ~/hum01 && cd ~/hum01
   git -C <repo-compartilhado> show fd6296e:scripts/hum-01-collect.sh > hum-01-collect.sh
   sha256sum hum-01-collect.sh    # tem de ser 24e000fbf72c1dbd9084b9f40e3167be3fc5e8d37e7d6386460f9fcb5c812a87
   ```
   Valor diferente do relatório de aprovação: parar. Opcional: `sh -n hum-01-collect.sh`.
2. Ver tudo o que será executado, sem executar nada: `sh hum-01-collect.sh --print`. Não há nada "por baixo": cada comando que o coletor executa aparece ali (com `<L>`, `<path>`, `<target>` onde o valor só existe na hora).
3. Rodar com a conta do operador (uid 0 é recusado), num ambiente limpo, saída num diretório **novo**, absoluto, fora de qualquer árvore Git (o pai é resolvido com `realpath` antes da conferência):
   ```
   command -v msb bun      # anote os diretórios; não use nenhum que esteja dentro do repositório
   env -i HOME="$HOME" XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR" PATH="/usr/bin:/bin:<diretório do msb>:<diretório do bun>" \
     sh hum-01-collect.sh --out ~/hum01/out-$(date +%Y%m%d-%H%M)
   ```
   Por quê: `env -i` impede que funções exportadas do shell (`BASH_FUNC_nome%%`) ou variáveis do ambiente interativo mudem o que roda. `PATH` precisa de `/usr/bin:/bin` (ferramentas do sistema), do diretório do `msb` (passo 4; sem ele o passo vira `NOT_VERIFIED`) e do diretório do `bun` (só para o h3 dizer de onde ele vem; o `bun` não é executado). `HOME` localiza launchers, credenciais e `cockpit.env`; `XDG_RUNTIME_DIR` é o que o `systemctl --user` usa para falar com o gerenciador do usuário [I] (sem ele o passo 1 tende a sair `NOT_VERIFIED`).
   Se o próprio `HOME` estiver dentro de uma árvore Git, essa saída é recusada; use outro diretório fora de Git.
4. Conferir antes de entregar: `cd <out> && sha256sum --check --strict MANIFEST.sha256`, e ler os arquivos (poucos e curtos).

Saída: diretório 0700, arquivos 0600: `status.tsv`, `REPORT.md`, um arquivo por passo e `MANIFEST.sha256`, que cobre todos os outros. Código de saída: **0** tudo `OBSERVED`; **2** algum `NOT_VERIFIED`; **3** modo de teste que, fora dele, terminaria 0; **64** uso inválido ou recusa. Não existe mais `FAIL` (o que podia falhar executava código do repositório e saiu).

**Modo de teste** (`HUM01_TEST=1`, só para a VM de desenvolvimento, que roda como root): aceita uid 0 e os ganchos `HUM01_OS_RELEASE` e `HUM01_PROC` (fora dele os ganchos são recusados). Fica visível em todo artefato: a primeira linha de cada arquivo de saída, exceto o manifesto (que cobre todos), é `mode=TEST` (numa leitura real, `mode=HOST`), inclusive `status.tsv`; a saída padrão e o `REPORT.md` dizem **MODO DE TESTE**; uma execução limpa termina com código 3, nunca 0.

## O que sai, por fonte

Nenhuma linha de nenhuma fonte é gravada. A saída bruta de cada comando fica só em variáveis `R_*` na memória do shell, e nenhuma delas é gravada, impressa ou copiada para variável que não seja `R_*` (o verificador estático confere; os validadores `ok`, `parse_stat` e os `case` de vocabulário são o único caminho para a saída). O que sai:

| Fonte | O que sai |
| --- | --- |
| `systemctl --user show` | `WorkingDirectory`, caminho do `EnvironmentFiles` e, do `ExecStart`, só o caminho do executável (primeiro campo `path=`), como caminho absoluto validado (`[A-Za-z0-9._/@+-]`, até 200 caracteres) ou `unrecognised_format`; `ActiveState` e `LoadState` por vocabulário fechado, senão `other_value` |
| `msb --version` | só um número de versão (`[0-9.]`), senão `unrecognised_format` |
| `msb --help` | só o número de linhas |
| `msb list` | número de linhas de VM, número de cabeçalhos e contagem por estado do vocabulário `running`, `stopped`, `created`, `paused`, `exited`, `error` (também com inicial maiúscula); linha sem nenhuma ou com mais de uma dessas palavras conta em `state_other_or_ambiguous`. Nenhum nome. Saída em JSON não é contada (`NOT_VERIFIED`) |
| launchers | por launcher: número de ordem, diretório (`sandboxes_agent`, `bin`, `local_bin`), campos de `stat` e contagens de linhas que casam com padrões fixos (`msb run`, `msb exec`, `msb start`, `msb stop`, `msb remove`, `msb create`, `--volume`, ` -v `, `--mount`, `--env`, ` -e `, `.local/share`, `.local/state`, `.config`) e total de linhas. Nenhum texto, nome de arquivo, nome de variável ou origem de volume |
| credenciais | por arquivo: o tipo (`codex_auth_json`, `claude_credentials_json`, `claude_oauth_token`, `cockpit_token`, `sandboxes_agent_*`) e os campos de `stat`; nunca o caminho (poderia conter nome de VM) |
| `stat` | tipo, modo, dono, grupo, número de links, tamanho, `mtime` em segundos |
| `cockpit.env` | `COCKPIT_DATA_DIR=absent`; ou `present value=<caminho>` quando a última linha `COCKPIT_DATA_DIR=` traz um caminho absoluto de uma linha com caracteres de caminho; ou `present value_format=unrecognised` (aspas, espaço, várias linhas, relativo, `export`, ou **qualquer** linha do arquivo com número ímpar de `"` ou de `'`, porque aí uma linha `COCKPIT_DATA_DIR=` pode estar dentro do valor de outra chave). Das demais chaves, só a contagem de linhas `NOME=`; nenhum nome de chave |
| `/proc` | número de CPUs, `MemTotal`, `MemAvailable`, `avg10/avg60/avg300` de pressão |
| `ps` | por processo de VMM de nome conhecido (`msb`, `microsandbox`, `libkrun`, `krun`, `qemu-system-*`, `firecracker`, `cloud-hypervisor`, `crosvm`): o nome do vocabulário e o RSS; e a contagem. Sem pid, sem argumentos, sem nome de VM |
| `bun`/`msb` (h3) | caminho e alvo resolvido (validados), dono, modo e se o alvo está numa árvore Git. Nenhum dos dois é executado neste passo |
| `git` (h4) | `true` ou `false` e o código de saída |

Launcher ou `cockpit.env` que é link simbólico não é lido; que é link físico (mais de um link) só recebe `stat` (`not_read=hard_link`). Diretório de launchers cujo caminho resolvido (`realpath`) difere de `<realpath de HOME>/<diretório esperado>` é pulado (`skipped_symbolic_link`), seja o link no último componente ou acima (`~/sandboxes`, `~/.local`).

## Passos

Cada passo é independente; pré-requisito ausente ou comando que falha dá `NOT_VERIFIED`, nunca `OBSERVED`. Fora de um host com `ID=arch` em `/etc/os-release`, todos dão `NOT_VERIFIED` (caso desta VM: código 2).

| Passo | Comando | Responde |
| --- | --- | --- |
| 1 | `systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState -p LoadState` | A1 |
| 4 | `msb --version`; `msb --help`; `msb list` | A6 |
| 5 | `realpath` de `HOME` e de cada diretório; `stat`, `wc -l` e 14 `grep -c` de padrão constante em cada `*sandbox*.sh` de `~/sandboxes/agent`, `~/bin`, `~/.local/bin` | A3; ADR-0011 H5 (parcial) |
| 6 | `stat` de `~/.codex/auth.json`, `~/.claude/.credentials.json`, `~/.claude/oauth-token`, `~/.config/engineering-cockpit/token` e dos mesmos nomes em `~/sandboxes/agent/*/` (direto, em `.codex/` e em `.claude/`) | A4 (host) |
| 7 | `nproc`; `cat /proc/meminfo`; `cat /proc/pressure/{cpu,memory,io}` | A5 |
| 8 | `ps -eo rss=,comm=` | A5 |
| h1 | `stat`, dois `grep -c` e `cut -c 1-4096` de `~/.config/engineering-cockpit/cockpit.env` | ADR-0011 H1 (parcial) |
| h3 | `command -v`, `realpath` e `stat -c '%U\|%a'` de `bun` e `msb` | ADR-0011 H3 |
| h4 | `git -C "$HOME" rev-parse --is-inside-work-tree`; se o `git` falha, procura `.git` acima de `HOME` (só `test -e`) | ADR-0011 H4 |

Antes de tudo: `unset -f` de `command`, `printf`, `cd`, `umask` e de cada ferramenta (descarta funções exportadas do bash com esses nomes); depois `command -V` de cada um: se algum ainda for função ou alias, o coletor para (64). Antes dos passos: `command -v` e `realpath` de cada ferramenta; ferramenta cujo caminho ou alvo resolvido está sob um diretório com `.git` **não é usada** (o passo que precisa dela vira `NOT_VERIFIED`). O próprio `realpath` não pode ser link simbólico nem estar em árvore Git (seu diretório é resolvido com `cd -P`); senão o coletor para (64) antes de criar a saída. Depois: `id -u`, `realpath` do pai da saída, `mkdir -m 700`, `date -u`, `cat /etc/os-release`; no fim, `sha256sum` dos arquivos de saída.

## Ferramentas (lista fechada)

`systemctl --user show` (só a linha acima), `stat`, `grep` (só `-c`, `-F`, `-E`, com padrão entre aspas simples), `cut -c 1-4096` (só `cockpit.env`), `wc -l`, `cat` (só `/proc/meminfo`, `/proc/pressure/*`, `/etc/os-release`), `ps -eo rss=,comm=`, `nproc`, `command -v`, `realpath`, `git -C "$HOME" rev-parse --is-inside-work-tree`, `msb --version`, `msb --help`, `msb list`, `sha256sum`, `date -u`, `id -u`, `mkdir -m 700`. Embutidos do shell: `unset -f` (só a lista acima), `printf`, `[`/`test`, `command` (`-v`, `-V`), `set` (`-u`, `-f`, `+f`), `cd` (só `cd -P` no diretório do `realpath` e `cd` na saída, para o manifesto com nomes relativos), `shift`, `exit`, `return`, `continue`, `break`, `umask 077`. Sem `sed`, `awk`, `sort`, `find`, `xargs`, `eval`, `.`, `sh -c`, `tee`, `env`, `export`, `timeout`; nenhuma função executa `"$@"` além do executor único `x`. Sem `timeout`, um `msb` que trave trava o coletor: interromper com Ctrl-C e descartar o diretório (fica sem `MANIFEST.sha256`).

## Verificador estático (`tests/hum-01-collect.test.ts`)

Examina toda linha executável, inclusive dentro de `case … ;;`, `if`, `for`, funções de uma linha e `$((…))`: primeira palavra só da lista fechada (embutidos acima, funções do próprio script, ou `x <destino> <ferramenta>`); argumentos de cada ferramenta por lista fechada exata (no `grep`: flags permitidas, um padrão constante e o operando `"$L"` ou `"$ENV_FILE"`); atribuições só a variáveis declaradas no bloco inicial e nunca como prefixo de comando; as variáveis que decidem onde se lê, onde se escreve e em que se confia (`OUT`, `FILE`, `TOOLS_OK`, `HOME_DIR`, `ENV_FILE`, `OS_RELEASE`, `PROC`, `L`, `D`, `T`) só recebem valor no bloco inicial e, fora dele, só nas atribuições e laços enumerados no teste, cada um no máximo uma vez; `put` só com nome literal de um arquivo da lista de saída; cada chamada de validador (`ok`, `parse_stat`) sobre texto bruto é uma das chamadas enumeradas no teste, com a mesma contagem (uma chamada nova, ou mais uma cópia de uma existente, reprova); nenhuma variável como primeira palavra; nenhum `$(…)`, crase, subshell, pipe ou `&` fora do executor `x`, cujo texto é fixado pelo teste (é ele que lê `/dev/null` e descarta o stderr); redirecionamento de escrita só para `"$OUT/…"` (por `put` e `status`) e `/dev/null`, nenhum com `..`, nenhum de leitura; caminho de credencial só como argumento de `stat` ou de `[ -e/-L/-f ]`: o verificador reconhece o nome literal depois de remover aspas e barras invertidas da palavra (`auth"".json`, `a"uth.json`, `tok"en`), e as variáveis que o recebem por atribuição ou por lista de `for`, inclusive de outra variável já marcada; passar uma delas a uma função também reprova. Ele não reconhece um caminho montado por expansões (`${…%…}`), por concatenação de duas variáveis sem marca ou por leitura de arquivo; nenhuma variável `R_*` em `printf`, `put`, `status`, `die`, nem copiada para variável que não seja `R_*`; nenhum verbo proibido pelo critério 2 em linha de código (os padrões do passo 5 escrevem o verbo com um colchete, por exemplo `r[u]n`, para que a palavra literal não apareça). As 11 mutações da rodada 1, as 10 da rodada 2 e as 10 da revisão do coletor mínimo são testes que reprovam, mais 16 outras.

Alcance, com honestidade: o verificador é uma análise do texto do script, não um interpretador de shell; ele reduz o risco de uma edição futura introduzir comando ou saída fora do contrato, mas não prova a ausência de todo defeito. O controle real é o **SHA-256 conferido pelo operador** contra o relatório de aprovação, mais a revisão independente deste texto.

## Fora deste coletor

O aceite real somente leitura da F1 (`./scripts/cockpit f1-accept real-readonly`, sem `--with-login`) e o `./scripts/cockpit service doctor` (passos 2 e 3 do plano) são **atos separados do operador**; o coletor não os chama. O que eles executam, segundo as revisões 1 e 2 desta tarefa (que leram o código; não reexecutado nesta sessão): código TypeScript e o Bun **do checkout de instalação**, que é a árvore que as VMs de desenvolvimento alcançam; `systemctl --user show-environment` e `show`; `journalctl --user -u <unidade> -n 5000`; `loginctl show-user`; `git rev-parse`; abrem o arquivo de token do Cockpit para validar o formato (até 257 bytes); com o serviço ativo, leem `/proc/<pid>/environ` e `cmdline`; executam `bun --version` dos diretórios do `PATH` do `cockpit.env`; e fazem GETs sem autenticação no loopback (`127.0.0.1`), cada um deixando uma linha `auth_failed` no journal se o serviço estiver ativo. `scripts/cockpit` cria `.cache/tmp` dentro do repositório.

Conferência prévia que o próprio operador pode fazer, só com `sha256sum`, dentro do checkout: `sha256sum --check --strict docs/artifact.sha256` (a árvore rastreada confere com o manifesto) e `sha256sum docs/artifact.sha256` comparado com o valor do relatório de liberação. Limite dessa conferência: o manifesto não cobre arquivos não rastreados (um `bunfig.toml` com `preload` seria executado, achado N1 da revisão 2), nem `node_modules`, nem o binário `tools/runtime/…/bun` (N2). Conferir não torna seguro executar código que uma VM pode ter alterado; a decisão de rodar é do operador.

## O que a auditoria deixa de responder com este coletor

- Saúde do serviço pelo `doctor` e aceite real da F1 (A1 saúde, A2): só pelo ato separado acima.
- Dos launchers: nomes de variável, nomes de flag, origens de volume, nomes de arquivo. Sabe-se **quantas** linhas citam cada padrão, não **qual** volume ou variável; ADR-0011 H5 fica parcial (há linhas com `.local/share`, `.local/state`, `.config`, sem saber se são origens de volume).
- Do `msb`: nomes de VM, nomes de subcomando do `--help`, e qualquer contagem se `msb list` imprimir JSON.
- Das credenciais em `~/sandboxes/agent`: o caminho (só o tipo e o `stat`).
- Do `cockpit.env`: os nomes das outras chaves; o valor de `COCKPIT_DATA_DIR` entre aspas.
- Nomes de unidade do `systemd-cgls` (fora da lista de ferramentas); pid e tempo de vida dos processos de VMM.
- A conferência "nada mudou no repositório" (não há mais o que executar nele).

## Limites desta evidência

- Executado só contra stand-ins nesta VM (Debian, sem `msb`, sem sessão systemd do usuário, como root em modo de teste). São hipóteses [H]: o formato de `msb list` (tabela com cabeçalho `NAME`, uma linha por VM; uma mensagem como "nenhuma VM" contaria como uma linha `other`), o formato de `systemctl show` no Arch e os nomes dos processos de VMM. Se não casarem, o passo dá `NOT_VERIFIED` ou conta em `other`, sem mostrar conteúdo.
- Uma linha de VM cujo nome é exatamente uma palavra do vocabulário (por exemplo `running`) conta como esse estado; com duas palavras na linha, conta como `other_or_ambiguous`.
- O `git` pode recusar por `safe.directory`/dono: h4 vira `NOT_VERIFIED` se houver `.git` acima de `HOME`. O `git` lê a configuração do repositório de `HOME`, se houver; que `rev-parse --is-inside-work-tree` não executa nada configurado é [I].
- Funções exportadas do bash: medido [M] nesta VM, com `bash` invocado como `sh` e `BASH_FUNC_msb%%`, `BASH_FUNC_grep%%` e `BASH_FUNC_command%%` definidos, nenhuma das funções executa (o `unset -f` as descarta; teste "finding 2"). O procedimento ainda manda rodar com `env -i`. Uma ferramenta trocada no disco entre a conferência de localização e a execução não é detectada [I].
- Um valor de `COCKPIT_DATA_DIR` com forma de caminho é impresso como está: se o operador guardou um segredo em forma de caminho nessa chave, ele sai.
- Resultado real: HUM-01 (H).

## Decisões de projeto

- **Passos 5 e 6 reimplementados no coletor** (opção a do brief original), não extraídos de outra branch: a extração exigiria checkout e código executando no host.
- **Rodada 3:** saíram os passos 2 e 3, a opção que os ligava e a do hash do manifesto, o argumento do repositório, a busca de Bun, `systemd-cgls`, `find`, `sed`, `timeout` e o diretório `.work`; com eles saíram os achados N1, N2, N6, N7 e os achados 5 e 7 da rodada 1. O antigo passo h5 virou parte das contagens do passo 5.
