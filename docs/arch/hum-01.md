# HUM-01 — auditoria somente leitura no host Arch (procedimento verificável)

Escopo aprovado por DH-11: só leitura, só no host, sem reiniciar serviço, sem operar VM, sem abrir credencial. Plano: `docs/architecture/MASTER-EXECUTION-PLAN.md` §6 (HUM-01). Este documento não afirma nada sobre o Arch além do que está marcado **[A]** (atestado do operador).

## O que é identificado (o operador confere antes de rodar)

| Item | Valor |
| --- | --- |
| Coletor | `scripts/hum-01-collect.sh` (POSIX `sh`) |
| Commit que fixa o coletor | `5fe0d9b` (SHA completo: `5fe0d9badb3c5db7b45827837ae7bbbf0a3f1e4f`), branch `task/OPS-01-hum01`. Se a integração reescrever commits, vale o SHA-256 abaixo, não o do commit. |
| SHA-256 do coletor | `4f27912d89b9e3c8edfa230c1d986f3553040d4e350d61404dbb3b3406bee7af` |
| Este documento | commit posterior; o SHA-256 acima é o que o operador compara com o relatório de aprovação |

## Fatos atestados [A]

- A unidade systemd usa o repositório compartilhado como `WorkingDirectory` e `ExecStart`; o serviço estava inativo na consulta do operador. [A]
- O checkout de instalação é o repositório compartilhado, em `develop`. [A]

Consequência de projeto (não é fato sobre o Arch): o coletor funciona com o serviço inativo; o que exige processo vivo vira `NOT_VERIFIED`.

## Procedimento do operador (nada é escrito no repositório compartilhado)

1. Extrair o coletor de um commit **para fora** do repositório e conferir o hash:
   ```
   mkdir -m 700 ~/hum01 && cd ~/hum01
   git -C <repo-compartilhado> show 5fe0d9b:scripts/hum-01-collect.sh > hum-01-collect.sh
   sha256sum hum-01-collect.sh        # deve ser 4f27912d89b9e3c8edfa230c1d986f3553040d4e350d61404dbb3b3406bee7af
   ```
   Se o valor diferir do relatório de aprovação, parar. Opcional: `sh -n hum-01-collect.sh`.
2. Ler o que seria executado, sem executar nada: `sh hum-01-collect.sh --print`.
3. Rodar, com o caminho do repositório como argumento e a saída em diretório **novo**, fora de qualquer árvore Git e fora do repositório:
   ```
   sh hum-01-collect.sh --repo <repo-compartilhado> --out ~/hum01/out-$(date +%Y%m%d-%H%M)
   ```
   Passos 2 e 3 ficam `NOT_VERIFIED` (ver abaixo). Para incluí-los, só com decisão expressa: acrescentar `--allow-token-format-read`.
4. Conferir `REPORT.md` e `MANIFEST.sha256` (`cd <out> && sha256sum -c MANIFEST.sha256`), ler a saída antes de compartilhar (o mascaramento é heurístico) e entregar o diretório.

Código de saída: 0 tudo observado; 1 algum `FAIL`; 2 algum `NOT_VERIFIED`; 64 erro de uso. O coletor recusa `--out` existente, relativo, dentro do repositório ou dentro de uma árvore Git. O diretório sai com modo 0700 e os arquivos com 0600.

## Passos, comandos e o que cada um responde

Cada passo é independente; pré-requisito ausente dá `NOT_VERIFIED`, nunca `PASS`. Fora de um host com `ID=arch` em `/etc/os-release`, todos os passos dão `NOT_VERIFIED` (é o caso da VM de desenvolvimento).

| Passo | Comando | Responde |
| --- | --- | --- |
| 1 | `systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState -p LoadState` | A1 |
| 2 | `<bun fixado> --no-env-file scripts/service.ts doctor` (cwd = repositório) — **opt-in** | A1, saúde |
| 3 | `<bun fixado> --no-env-file scripts/f1-acceptance.ts real-readonly <out>/f1-real-readonly` — **opt-in**, sem login | A2 |
| 4 | `msb --version`; `msb --help`; `msb list --format json` (só linhas de nome/status/estado) | A6 |
| 5 | `stat` e `grep` (texto, valores mascarados) dos launchers `*sandbox*.sh` em `~/sandboxes/agent`, `~/bin`, `~/.local/bin` | A3 |
| 6 | `stat` de `~/.codex/auth.json`, `~/.claude/.credentials.json`, `~/.claude/oauth-token` e dos achados por `find` em `~/sandboxes/agent` | A4 (host) |
| 7 | `nproc`; `grep` em `/proc/meminfo`; `cat /proc/pressure/{cpu,memory,io}`; `systemd-cgls --user --no-pager` (40 linhas) | A5 |
| 8 | `ps -eo pid=,rss=,etimes=,comm=` filtrado por nomes conhecidos de VMM, só se o passo 4 listou VM ligada | A5 |
| h1 | `grep` da linha `COCKPIT_DATA_DIR=` em `~/.config/engineering-cockpit/cockpit.env` (nome exato da chave); `grep -o` só dos **nomes** das demais chaves; `stat` do arquivo `token` ao lado (nunca aberto) | ADR-0011 H1 (parcial): diretório de dados em uso |
| h3 | `command -v bun/msb`; `stat -c '%U %a %n'` do arquivo e do alvo de `realpath`; `<bun\|msb> --version` | ADR-0011 H3: de onde vêm `bun` e `msb`, dono e modo |
| h4 | `git -C "$HOME" rev-parse --is-inside-work-tree` (registra só `true`/`false`) | ADR-0011 H4: `$HOME` dentro de árvore Git |
| h5 | `grep` de texto dos launchers: caminhos de **origem** dos volumes (`--volume`, `-v`, `--mount src=`), sem valores de variáveis, e `grep` de `.local`/`.config` nessa lista | ADR-0011 H5: `~/.local` ou `~/.config` montados em VM |

Em h1 o valor de `COCKPIT_DATA_DIR` é um caminho e é registrado; nenhum outro valor do `cockpit.env` é lido para a saída. Em h5 os caminhos aparecem como estão escritos no launcher (por exemplo `$HOME/.config/x`); nada é expandido nem executado. Os passos h1/h3/h4/h5 também dão `NOT_VERIFIED` fora de um host Arch.

Mais: verificação de que nada dentro do repositório ficou mais novo que a marca de início (`find <repo> -newer <out>/.mark`), só quando os passos 2/3 rodaram. Qualquer arquivo novo vira `FAIL`.

Nunca: `msb exec`, `msb run`, `msb start/stop/remove`, `systemctl` com verbo que não seja `show`, qualquer comando dentro de VM, login, prompt, rede, escrita fora de `--out`.

## Decisões de projeto

**Passos 5 e 6: reimplementação no coletor (opção a), não extração das ferramentas (opção b).** `vm-cli-audit` (feat/vm-manager) e `auth-audit.sh` (feat/auth-profiles-p0) não existem na base. Extrair de um SHA fixo exigiria um diretório temporário com checkout no host, mais código executando lá, e um segundo hash a conferir; o equivalente de host cabe em poucas linhas de `stat`/`grep`, cabe na lista fechada e é verificável pelo `--print`. Custo: o coletor não reproduz o relatório completo das duas ferramentas (A3 e A4 saem só da parte de host); o que falta fica como lacuna declarada.

**Passos 2 e 3 ficam desligados por padrão.** `service doctor` valida o formato do arquivo de token local do próprio Cockpit (`readLocalCredentialFile`, `src/service.ts:357`), isto é, abre o arquivo (conteúdo não exibido); `f1-accept real-readonly` chama o mesmo `doctor` e, com o serviço vivo, lê `/proc/<pid>/environ` do serviço em memória (só nomes de variáveis são usados) e faz GETs no loopback. Isso conflita com "arquivo de credencial só recebe `stat`". O operador decide: sem `--allow-token-format-read`, os dois passos são `NOT_VERIFIED` (`needs_allow_token_format_read`). Ambos usam o `bun` direto, nunca `scripts/cockpit`, porque esse wrapper faz `mkdir -p .cache/tmp` **dentro** do repositório compartilhado; `BUN_TMPDIR` e o cache do bun apontam para `<out>/.work`. As ferramentas também chamam `journalctl --user -u` e `loginctl show-user` (leitura; lidos do código, não executados aqui).

## Limites desta evidência

- O coletor só foi executado contra stand-ins nesta VM (Debian, sem `msb`, sem sessão systemd do usuário). O formato real de `msb list --format json` e os nomes reais dos processos de VMM são hipóteses (filtros por `"name"`, `"status"`, `"state"` e por nomes conhecidos); se não casarem, os passos 4/8 dão `NOT_VERIFIED`, nunca `PASS`.
- O mascaramento de saída (Bearer, credenciais em URL, prefixos de token, cadeias longas, valores de `NOME=valor` nos launchers) é heurístico.
- Resultado real: HUM-01 (H).
