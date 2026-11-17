# HUM-01 — auditoria somente leitura no host Arch (procedimento verificável)

Escopo aprovado por DH-11: só leitura, só no host, sem reiniciar serviço, sem operar VM, sem abrir credencial. Plano: `docs/architecture/MASTER-EXECUTION-PLAN.md` §6 (HUM-01). Este documento não afirma nada sobre o Arch além do que está marcado **[A]** (atestado do operador).

## O que é identificado (o operador confere antes de rodar)

| Item | Valor |
| --- | --- |
| Coletor | `scripts/hum-01-collect.sh` (POSIX `sh`) |
| Commit que fixa o coletor | `e10fa16` (SHA completo: `e10fa16812668acd33147f9c168babf944156d2a`), branch `task/OPS-01-hum01`. Se a integração reescrever commits, vale o SHA-256 abaixo, não o do commit. |
| SHA-256 do coletor | `e4eb6bce46fba74f6ddfda8cf1570c40070ee9b6a84deaf8e9f0d615bc4421b4` |
| Este documento | commit posterior; o SHA-256 acima é o que o operador compara com o relatório de aprovação |

## Fatos atestados [A]

- A unidade systemd usa o repositório compartilhado como `WorkingDirectory` e `ExecStart`; o serviço estava inativo na consulta do operador. [A]
- O checkout de instalação é o repositório compartilhado, em `develop`. [A]

Consequência de projeto (não é fato sobre o Arch): o coletor funciona com o serviço inativo; o que exige processo vivo vira `NOT_VERIFIED`.

## Procedimento do operador (nada é escrito no repositório compartilhado)

1. Extrair o coletor de um commit **para fora** do repositório e conferir o hash:
   ```
   mkdir -m 700 ~/hum01 && cd ~/hum01
   git -C <repo-compartilhado> show e10fa16:scripts/hum-01-collect.sh > hum-01-collect.sh
   sha256sum hum-01-collect.sh        # deve ser e4eb6bce46fba74f6ddfda8cf1570c40070ee9b6a84deaf8e9f0d615bc4421b4
   ```
   Se o valor diferir do relatório de aprovação, parar. Opcional: `sh -n hum-01-collect.sh`.
2. Ler o que seria executado, sem executar nada: `sh hum-01-collect.sh --print`. `--help` repete o que as ferramentas dos passos 2 e 3 fazem por baixo.
3. Rodar **com a conta do operador** (o coletor recusa uid 0), com o caminho do repositório e a saída em diretório **novo**, fora de qualquer árvore Git e fora do repositório (caminhos reais são comparados, links incluídos):
   ```
   sh hum-01-collect.sh --repo <repo-compartilhado> --out ~/hum01/out-$(date +%Y%m%d-%H%M)
   ```
   Passos 2 e 3 ficam `NOT_VERIFIED`. Para incluí-los (ver "Passos 2 e 3"): `--execute-installation-checkout-code --manifest-sha256 <hash do docs/artifact.sha256 publicado no relatório de liberação>`.
4. Conferir `REPORT.md` e `MANIFEST.sha256` (`cd <out> && sha256sum -c MANIFEST.sha256`; o manifesto cobre também `.work/`), olhar `.work/` (só temporários das ferramentas e estágios já filtrados) antes de entregar o diretório.

Código de saída: 0 tudo observado; 1 algum `FAIL`; 2 algum `NOT_VERIFIED`; 64 erro de uso ou recusa. Diretório 0700, arquivos 0600. Variáveis `HUM01_OS_RELEASE`, `HUM01_PROC` só valem com `HUM01_TEST=1`; nesse modo (e só nele uid 0 é aceito) a saída, o resumo e o `REPORT.md` dizem **MODO DE TESTE**: nunca é leitura de um host real.

## Princípio da saída: extração positiva

Nenhuma linha de launcher, de `msb list`, de `ExecStart`, de `cockpit.env` ou de saída de ferramenta é gravada inteira. Cada fonte tem um filtro que diz o que pode sair; o que não casa vira `unclassified_lines=N`, sem conteúdo. Não existe mascaramento de linha inteira.

| Fonte | O que sai |
| --- | --- |
| `systemctl show` | `WorkingDirectory`, `ActiveState`, `LoadState`, caminho do executável do `ExecStart` (sem argumentos), caminho do `EnvironmentFiles` |
| launchers | nomes de variável (sem valor), nomes de flag, subcomando de `msb`, vocabulário fixo (`auth.json`, `CODEX_HOME`, `OPENAI_API_KEY`…), origem de volume e de `--mount src=`, contagem de linhas |
| `msb list --format json` | só pares `name`/`status`/`state`; contagem de campos vistos |
| `msb --help` | só nomes de subcomando |
| `cockpit.env` | só `COCKPIT_DATA_DIR=<caminho>` (formato diferente: `<unrecognised_value_format>`); das outras chaves só o nome (maiúsculas com `_`) |
| `stat` | tipo, modo, dono, tamanho, data, caminho |
| `doctor` / `f1-accept` | só status e id da verificação (e, no `f1-accept`, o código de motivo e o `overall`) |

Launchers que são link simbólico não são lidos (`skipped_symlink=`). Limites: nomes de variável e de flag aparecem; um valor multilinha em `cockpit.env` pode expor como "nome" uma linha seguinte em maiúsculas com `_` e `=` (só o nome, nunca o valor); o `report.json` que o `f1-accept` grava ele mesmo em `<out>/f1-real-readonly/` não passa por filtro (conferido pelo revisor: sem valores).

## Passos, comandos e o que cada um responde

Cada passo é independente; pré-requisito ausente dá `NOT_VERIFIED`, nunca `PASS`. Fora de um host com `ID=arch` em `/etc/os-release`, todos dão `NOT_VERIFIED` (caso da VM de desenvolvimento). Nenhum comando que resolva para dentro do repositório (ou da saída) é executado.

| Passo | Comando | Responde |
| --- | --- | --- |
| 1 | `systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState -p LoadState` | A1 |
| 2 | `sha256sum` (verificação) e depois `<bun> --no-env-file scripts/service.ts doctor` (cwd = repositório) — **opt-in** | A1, saúde |
| 3 | idem, depois `<bun> --no-env-file scripts/f1-acceptance.ts real-readonly <out>/f1-real-readonly` — **opt-in**, sem login | A2 |
| 4 | `msb --version`; `msb --help`; `msb list --format json` (duas vezes: pares e contagem de campos) | A6 |
| 5 | `stat` e `grep` de texto dos launchers `*sandbox*.sh` em `~/sandboxes/agent`, `~/bin`, `~/.local/bin` | A3 |
| 6 | `stat` de `~/.codex/auth.json`, `~/.claude/.credentials.json`, `~/.claude/oauth-token` e dos achados por `find` em `~/sandboxes/agent`; falha do `find` dá `NOT_VERIFIED` | A4 (host) |
| 7 | `nproc`; `grep` em `/proc/meminfo`; `cat /proc/pressure/{cpu,memory,io}`; `systemd-cgls --user --no-pager` (só nomes de unidade) | A5 |
| 8 | `ps -eo pid=,rss=,etimes=,comm=`, só linhas de nomes exatos de VMM, só se o passo 4 registrou `status=` ou `state=` `running`/`started` | A5 |
| h1 | linha `COCKPIT_DATA_DIR=` de `~/.config/engineering-cockpit/cockpit.env`; nomes das outras chaves; `stat` do `token` (nunca aberto) | ADR-0011 H1 (parcial) |
| h3 | `command -v bun/msb`; `stat -c '%U %a %n'` do arquivo e do alvo de `realpath`; `--version` só se o binário está fora do repositório | ADR-0011 H3 |
| h4 | `git -C "$HOME" rev-parse --is-inside-work-tree` (config global e do sistema do Git desligadas; `true`/`false`) | ADR-0011 H4 |
| h5 | origens de volume dos launchers (`-v`, `--volume`, `--mount src=`), sem expandir variáveis, e se alguma menciona `.local` ou `.config` | ADR-0011 H5 |

Mais: com os passos 2/3 executados, `find <repo> -newer <out>/.mark`: qualquer arquivo novo é `FAIL`; falha do próprio `find` é `NOT_VERIFIED`.

Nunca: `msb exec`, `msb run`, `msb start/stop/remove`, `systemctl` com verbo que não seja `show`, comando dentro de VM, login, prompt, rede, escrita fora de `--out`. O teste estático examina a primeira palavra de **todo** segmento de comando do coletor, os argumentos de cada comando da lista fechada e todos os redirecionamentos, e rejeita onze mutações mostradas pela revisão.

## Passos 2 e 3: executam código do checkout de instalação

Só rodam com `--execute-installation-checkout-code` **e** `--manifest-sha256 <hash>`. Antes de qualquer código do checkout, e só com ferramentas do sistema: `sha256sum --check --strict --quiet docs/artifact.sha256` dentro do repositório, e o SHA-256 do próprio `docs/artifact.sha256` tem de ser igual ao valor informado (publicado no relatório de liberação). Diferença ou falha: `NOT_VERIFIED` e nada é executado. O manifesto não cobre `node_modules` nem `tools/runtime` (o binário do bun); por isso o coletor prefere um `bun` do `PATH` fora do repositório e só então o do checkout (`bun_source` no relatório). O bun é chamado direto, nunca por `scripts/cockpit` (que faz `mkdir -p .cache/tmp` dentro do repositório); cache e temporários do bun ficam em `<out>/.work` e o cache do transpilador é desligado (`BUN_RUNTIME_TRANSPILER_CACHE_PATH=0`).

O que essas ferramentas fazem por baixo (lido do código, não executado nesta VM): `systemctl --user show-environment` e `show`; `journalctl --user -u <unidade> -n 5000` (lido em memória, não impresso); `loginctl show-user` (Linger); `git rev-parse`; abrem o arquivo de token local do Cockpit para validar o formato (até 257 bytes; só válido/inválido é mantido); com o serviço ativo, leem `/proc/<pid>/environ` e `cmdline` (só nomes são usados); executam `<cada diretório do PATH do cockpit.env>/bun --version`; e fazem GETs sem autenticação em `127.0.0.1`, cada um deixando uma linha `auth_failed` no journal do serviço se ele estiver ativo.

## Decisões de projeto

**Passos 5 e 6: reimplementação no coletor (opção a), não extração das ferramentas (opção b).** `vm-cli-audit` e `auth-audit.sh` não existem na base; extrair de um SHA fixo exigiria checkout e código executando no host e um segundo hash. O equivalente de host cabe na lista fechada e é verificável pelo `--print`. A3 e A4 saem só da parte de host.

## Limites desta evidência

- O coletor só foi executado contra stand-ins nesta VM (Debian, sem `msb`, sem sessão systemd do usuário). O formato real de `msb list --format json`, de `systemctl show` no Arch e os nomes reais dos processos de VMM são hipóteses; se não casarem, o passo dá `NOT_VERIFIED` (ou só `unclassified_lines`), nunca `PASS`.
- `git` pode recusar por `safe.directory`/dono: h4 vira `NOT_VERIFIED`.
- Resultado real: HUM-01 (H).
