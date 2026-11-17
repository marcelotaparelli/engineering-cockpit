# ADR-0011 — Instalação operacional por release isolado e dados fora do repositório

**Data:** 2026-11-17 · **Tarefa:** SEC-01a (só documento) · **Base:** `int/ok-000` (`b571f26`) · **Implementa:** SEC-01b · **Migra:** HUM-04.
**Estado:** proposta. **Exige aprovação do operador antes de SEC-01b** (§11).
**Responde a:** achado S1 da auditoria (`docs/architecture/ARCHITECTURE-AUDIT.md:117`), DH-03 e G2 (`docs/architecture/DECISIONS.md` §0.1 e §0.4).

Rótulos: **[V]** lido no código ou verificado por comando nesta sessão · **[I]** inferido · **[H]** hipótese sobre o host, com o passo de HUM-01 que responde · **[A]** atestado do operador.

## 1. Contexto e problema

- **[A]** A unidade systemd usa o repositório compartilhado como `WorkingDirectory` e `ExecStart`. Esse repositório é montado nas VMs de desenvolvimento (virtiofs), onde agentes escrevem. O serviço estava inativo na consulta.
- **[V]** O template faz exatamente isso: `WorkingDirectory=@ROOT@` e `ExecStart=@ROOT@/scripts/cockpit start` (`tools/systemd/cockpit.service:14,19`), com `@ROOT@` = checkout de onde se rodou `install` (`src/service.ts:30,185,188`).
- **[V]** O launcher executa código e binário escolhidos dentro da árvore: prefere `$ROOT/tools/runtime/node_modules/.bin/bun` (`scripts/cockpit:8-11`), põe o diretório do Bun escolhido no início do `PATH` (`scripts/cockpit:25-26`) e grava em `$ROOT/.cache` (`scripts/cockpit:27-31`). `tools/runtime` não é rastreado pelo Git [V por `git ls-files`]: é um binário local, fora de qualquer manifesto (`src/artifact.ts:18-19`).
- **[V]** Sem `COCKPIT_DATA_DIR`, os bancos ficam em `<checkout>/data` (`src/config.ts:43-45,51-52,58`), que o Git ignora (`.gitignore`): um `git clean -fdx` na árvore compartilhada apaga o histórico.
- **[V]** `artifact --check` só compara a árvore com o `docs/artifact.sha256` **da mesma árvore** (`scripts/artifact.ts:4-6`): quem altera um pode alterar o outro. Não prova, sozinho, qual commit roda.

Consequência (S1): um agente com prompt injetado numa VM de desenvolvimento pode editar `scripts/cockpit`, `src/` ou o binário em `tools/runtime` e ganhar execução no host, como o operador, no próximo `start`; pode também ler ou alterar transcrições e grants em `data/`.

## 2. Condição do operador e escopo

**[A] Preservar integralmente o desenvolvimento via Microsandbox e volumes montados; separar apenas a instalação operacional.** Este ADR muda só: de onde o serviço systemd do usuário carrega código e binários, onde ele guarda dados, e o que `service install`/`service doctor` aceitam. Nada mais (§9).

Fora de escopo: formato do backup (DATA-01a), atualização entre lotes (`upgrade`, Lote A), instâncias múltiplas, empacotador, contêiner, atualização automática.

## 3. Disposição no host

Tudo em diretórios do operador, fora de qualquer árvore Git e fora do que é montado nas VMs ([H1], §10). Caminhos resolvidos **na instalação** e gravados absolutos (a unit não expande variáveis; `SAFE_PATH` em `src/service.ts:24` continua valendo).

| Caminho (padrão XDG) | Conteúdo | Dono e modo |
| --- | --- | --- |
| `$XDG_DATA_HOME/engineering-cockpit/` (`~/.local/share/...`) | base dos releases | operador, `0700` |
| `.../source.git` | espelho Git **bare**, só leitura de código aprovado | operador, `0700` |
| `.../releases/<sha40>/` | um release = árvore do commit aprovado, extraída | operador, diretórios `0500`, arquivos `0400`/`0500` (sem bit de escrita para ninguém) |
| `.../runtime/bun-<versão>/bun` | Bun fixado, fora de qualquer repositório | operador, `0500` |
| `$XDG_STATE_HOME/engineering-cockpit/` (`~/.local/state/...`) | `COCKPIT_DATA_DIR` do serviço | operador, `0700` |
| `~/.config/engineering-cockpit/{cockpit.env,token}` | **inalterado** (`src/service.ts:32-38`) | operador, `0600`, diretório `0700` |
| `~/.config/systemd/user/engineering-cockpit.service` | unit; **é o ponteiro** para o release ativo | operador, `0644` |

## 4. Decisões

### D1. Como nasce um release

1. **Referência:** a marca do lote (`lote-X`, MASTER §5, linha 244) **e** o SHA completo de 40 caracteres que o operador aprovou. A marca é só conveniência: marcas são refs mutáveis num repositório que as VMs escrevem. Se `lote-X^{commit}` ≠ SHA aprovado, para.
2. **Origem: espelho bare próprio**, nunca `git archive` direto no repositório compartilhado:
   `git --git-dir=$BASE/source.git fetch file://$REPO refs/tags/lote-X:refs/tags/lote-X`.
   Por quê **[I]**: (a) pelo transporte `file://` o Git recebe um pack e o `index-pack` recalcula o hash de cada objeto, então um objeto adulterado no repositório compartilhado é recusado; (b) `git archive` passa a ler a configuração e os atributos (`info/attributes`, `export-subst`) do espelho, não os do `.git` que os agentes escrevem; (c) o Git recusa sobrescrever uma marca já existente no espelho sem `--force`. Custo: um diretório e um comando. [V] nesta VM, em diretório temporário: `fetch file://` de `int/ok-000` para um bare novo resolveu para `b571f26…`; a recusa de objeto adulterado **não** foi testada.
3. **Cópia:** `git --git-dir=$BASE/source.git archive --format=tar <sha40> | tar -x -C releases/<sha40>.tmp`, depois `chmod -R u-w,go-rwx`, depois `mv` para `releases/<sha40>`. Sem `node_modules`: o serviço não tem dependência de execução (`package.json` só tem `devDependencies`; nenhum import fora de `node:`/relativo em `src/`) [V].
4. **Prova de que a cópia é o commit aprovado**, com ferramentas do sistema, antes de executar qualquer código do release:
   - `sha256sum --check --strict --quiet docs/artifact.sha256` dentro do release: o formato do manifesto (`src/artifact.ts:21`) é o do `sha256sum` [V: passou em cópia de `b571f26`; alterar 1 byte de `src/config.ts` foi detectado].
   - `sha256sum docs/artifact.sha256` = **hash do manifesto aprovado**, que o relatório do gate do lote publica junto do SHA (MASTER §5 exige `artifact --check` no commit instalado). A aprovação passa a ser o par **(SHA40, hash do manifesto)**.
   - Nenhum link simbólico na árvore (`find -type l` vazio) e nenhum `bunfig.toml` na raiz (o Bun o lê do diretório de trabalho e ele não está no manifesto; hoje não existe [V]).
   - O manifesto não cobre `docs/`, `.agents/`, `.codex/`, `assets/`: o serviço não os executa nem lê [I, conferido por `grep import.meta.url` em `src/`: lê só `public/`, `fixtures/` e `.bun-version`].
5. `service install --release` (D2) **refaz as mesmas verificações** pelo código do próprio release (defesa em profundidade), nunca pelo checkout de desenvolvimento.

### D2. Unit, troca de release e volta

- **ExecStart direto, sem launcher:** `WorkingDirectory=@ROOT@` e `ExecStart=@BUN@ --no-env-file @ROOT@/src/index.ts`, com `@ROOT@` = release e `@BUN@` = caminho absoluto do Bun (D4). Elimina, no serviço, a escolha de Bun pelo `PATH`/`tools/runtime` e a escrita em `$ROOT/.cache` de `scripts/cockpit`. A verificação de versão continua no processo (`src/runtime.ts:4`) [V]. Demais diretivas inalteradas (`tools/systemd/cockpit.service:8-34`).
- **[I]** Acrescentar `Environment=BUN_RUNTIME_TRANSPILER_CACHE_PATH=0` para o Bun não executar código transpilado guardado fora do release. SEC-01b confirma o nome da variável no Bun fixado; se não existir, retira e registra.
- **Ponteiro = a própria unit**, sem link simbólico (o código já recusa links em todos os caminhos sensíveis: `src/service.ts:194,212`, `src/artifact.ts:15`). A unit diz exatamente qual release roda; o `doctor` a lê.
- **Lado a lado:** release atual e anterior ficam em `releases/`. Nada apaga release automaticamente; remover é ação manual do operador (`chmod -R u+w` + `rm -r`).
- **Instalar/trocar:** `$BUN --no-env-file $REL/scripts/service.ts install --release --manifest-sha256 <hash>` **executado a partir do release** a instalar. Grava unit e `cockpit.env`, faz `daemon-reload`; como hoje, não habilita nem inicia (`src/service.ts:180-218`). O token não é tocado. A cópia de segurança da unit e de `cockpit.env` anteriores é passo explícito do roteiro (§6 passo 1), não do instalador.
- **`cockpit.env` na troca:** parte do arquivo existente (`parseEnvFile`, `src/service.ts:58-70`) e altera só `PATH` e `COCKPIT_DATA_DIR`; sem arquivo, usa o shell, como hoje (`src/service.ts:119-138`). Hoje o arquivo só é regravado com `--force` (`src/service.ts:207`).
- **Volta N → N-1:** rodar o `install --release` do release N-1 (que continua verificado no disco) e `restart`. Se N mudou schema, a volta de código exige restaurar o backup de antes de N (regra L2, MASTER linha 241).

### D3. Dados

- **Instalado:** `install --release` grava `COCKPIT_DATA_DIR` explícito em `cockpit.env`; padrão `$XDG_STATE_HOME/engineering-cockpit` (ou `~/.local/state/engineering-cockpit`), criado `0700`. O operador pode passar outro no shell, sujeito às recusas de D5.
- **Desenvolvimento: não muda.** O padrão de `src/config.ts:45` (`<checkout>/data`) continua; testes e checagens visuais continuam usando `COCKPIT_DATA_DIR` em diretórios temporários ou em `.cache/`. `src/config.ts` **não ganha recusa nova**: uma regra "dados dentro do código" em `config()` daria falso positivo nos usos legítimos em `.cache/` (`src/e4-homologation.ts:121`, `src/f1-systemd-smoke.ts:219`).
- Se o serviço for iniciado sem passar pelo `install` (unit editada à mão, sem `COCKPIT_DATA_DIR`), o padrão cairia em `<release>/data`, que não tem bit de escrita: a partida falha, não grava em lugar errado [I].
- Token e `cockpit.env` continuam em `~/.config/engineering-cockpit/` (`src/service.ts:36-37`).

### D4. `bun` e `msb` por caminho absoluto

- **Bun:** binário em `$BASE/runtime/bun-<pin>/bun`, copiado (nunca link) de uma origem que o operador aprova, com SHA-256 conferido contra a lista de checksums publicada no release oficial da versão [I sobre o formato da publicação]. **Não** copiar de `$REPO/tools/runtime` sem essa conferência: está na árvore que as VMs escrevem. O `install` usa o caminho do Bun que o executa (`process.execPath`) e o grava na unit.
- **msb:** continua sendo chamado pelo nome `msb` (`src/adapter.ts:4`, `src/msb-transport.ts:43`, `src/claude-protocol.ts:44`), porque o registro de órfãos reconhece processos por `argv[0] === "msb"` (`src/process-ledger.ts:43`): trocar por caminho absoluto mexeria em quatro arquivos sem ganho. Em vez disso, o `PATH` do serviço passa a ser **exatamente** `dirname(msb):/usr/bin:/bin` (hoje inclui o diretório do Bun do shell e `/usr/local/bin`, `src/service.ts:73-94`), e o `doctor` prova que `msb` resolve para o caminho absoluto esperado. O serviço só lança `msb` por nome [V por `grep spawn` em `src/`; filhos recebem o `PATH` do serviço, `src/msb-transport.ts:46-52`].
- **Conferência de dono e modo (Bun, `msb`, cada diretório do `PATH`):** caminho absoluto; arquivo regular executável; resolvido com `realpath`, e a regra vale para o link e para o alvo; dono = operador ou root; sem escrita de grupo/outros no arquivo **e em cada diretório ancestral**; fora de árvore Git, de `COCKPIT_PROJECTS_BASE`, do release e do diretório de dados. Bun: `--version` = `.bun-version` do release.

### D5. O que o `doctor` passa a recusar, sem falso positivo no desenvolvimento

O `doctor` passa a avaliar **a instalação que o systemd carrega** (raiz lida de `WorkingDirectory` da unit instalada e dados lidos de `cockpit.env`), não o checkout de onde é chamado (hoje compara com "este checkout", `src/service.ts:340-342`). Novos itens, todos em `BLOCKING_CHECKS` (`src/service.ts:393`), portanto `service start/restart` recusa:

| Item | FAIL quando |
| --- | --- |
| `release_root` | raiz da unit tem um ancestral com `.git` (diretório ou arquivo, cobre worktrees) que seja um checkout do Cockpit (`scripts/cockpit` + `.bun-version`) ou esteja dentro de `COCKPIT_PROJECTS_BASE`; raiz dentro de `COCKPIT_PROJECTS_BASE`; raiz fora de `$BASE/releases/<sha40>`; link simbólico; algum arquivo com bit de escrita; manifesto não confere |
| `data_dir` | `COCKPIT_DATA_DIR` ausente com raiz de release; dentro de árvore Git (mesma regra), do release ou de `COCKPIT_PROJECTS_BASE`; não `0700` ou de outro dono |
| `bun`, `msb`, `service_path` | regra de D4 |

**WARN (não bloqueia):** ancestral com `.git` que **não** é checkout do Cockpit nem está em `COCKPIT_PROJECTS_BASE` (ex.: `$HOME` versionado como dotfiles) — informa o caminho; [H5]. `data_dir` vazio com instalação existente (aviso de histórico novo). `doctor` chamado de fora do release instalado.

**Por que não há falso positivo no desenvolvimento:** essas regras só existem em `service doctor` e `service install --release`, e só olham a unit instalada. `./scripts/cockpit start` no terminal, testes, `e4-homologation`, `f1-systemd-smoke` (unit de runtime própria, `src/f1-systemd-smoke.ts:232`) e as VMs não chamam o `doctor`. Testes do `doctor` usam diretórios temporários fora de árvore Git, e a detecção de `.git` é injetável.

**Limite honesto:** o `doctor` não sabe o que cada VM monta. Usa duas aproximações concretas (árvore Git do Cockpit e `COCKPIT_PROJECTS_BASE`); a garantia de que `~/.local` e `~/.config` não estão montados vem da auditoria ([H1]).

### D6. Instalação atual e dados antigos

- O diretório antigo **não é apagado nem alterado** (DH-03; backlog HUM-04). Exposição residual: a cópia antiga de `data/` continua legível pelas VMs até o operador decidir arquivá-la (§11, item 7).
- `service install` **sem** `--release` continua existindo (é como se reinstala a unit antiga na volta), mas o `doctor` marca `release_root` como FAIL; a volta ao layout antigo usa `systemctl --user start` direto, ação consciente do operador (§6, V3).

## 5. Ensaio em instância isolada (pré-condição de HUM-04)

Feito pelo operador no host, **com o serviço real parado** e sem tocá-lo. Outra porta (ex.: 8797), dados copiados, unit transitória. Variáveis como em §6.

**O que a instância de ensaio pode fazer contra VMs e processos reais (F3)** [V por leitura]:
- **Modo `host`** (`COCKPIT_MODE=host`, `src/config.ts:28-30`), porque só ele abre os bancos copiados: os nomes dependem do modo (`cockpit-host.sqlite`, `runtime-host/`, `src/config.ts:51-52,58`); o modo `mock` abriria outros arquivos e usaria `fixtures/projects` (`src/config.ts:50`), sem ensaiar nada dos dados reais. Por isso o modo mock não foi adotado.
- **Na partida nada é lançado:** `processes.recover()` (`src/index.ts:69` → `src/process-ledger.ts:75-90`) só lê `/proc/<pid>` das linhas do registro copiado e grava no banco **copiado** (`releaseChild`, `markChildOrphaned`); não mata nada. Os únicos `kill` do código de serviço são sobre filhos que o próprio processo lançou (`src/adapter.ts:48`, `src/claude-process.ts:77,108,139`, `src/msb-transport.ts:367`). A descoberta (`msb list`) é sob demanda da página (`src/discovery.ts:30`, `src/adapter.ts:18`), não na partida. Um órfão vivo do Cockpit antigo é só marcado no banco copiado e bloqueia envios **na cópia**.
- **Envio impossível por mecanismo, não por disciplina:** o código só alcança VM lançando `msb` **pelo nome** (§D4: `src/adapter.ts:4`, `src/msb-transport.ts:43`, `src/claude-protocol.ts:44`; filhos herdam o `PATH` do serviço, `src/msb-transport.ts:46-52`). O ensaio roda com `PATH` = um diretório vazio próprio (`$R/sem-msb`): `msb list` e `msb exec` falham ao lançar (`msb_spawn_failed`) e nenhuma VM é tocada. Não se usa `/usr/bin:/bin` porque o `msb` pode estar lá [H4]. O Bun não precisa de `PATH` (ExecStart absoluto) e o serviço não lança outro executável [V por `grep spawn` em `src/`].
- **Limite declarado:** que o `Bun.spawn` resolve `argv[0]` só pelo `PATH` do ambiente é [I]; por isso E5 **confere** o efeito (journal com `msb_spawn_failed` ao abrir a página e nenhum processo `msb` no cgroup da unit de ensaio) antes de qualquer outra verificação.

**`$R` tem de ser novo:** E2 para se `$R` já existir. Um ensaio anterior é preservado com `mv $R $R.pre-<data>` (renomear, nunca apagar). `$R` só contém cópias e o que o ensaio gerou; nunca é a única cópia de nada.

| # | Passo | Volta |
| --- | --- | --- |
| E1 | Preparar Bun, espelho e release como §6 passos 2–4 (são aditivos e servem à migração real) | §6, voltas 2–4 |
| E2 | `R=~/.local/state/engineering-cockpit-ensaio; C=$R/xdg/engineering-cockpit; test ! -e $R && install -d -m 700 $R $C $R/sem-msb` (se existir: **para**; ver acima); copiar dados com §6 passo 7 trocando `$STATE` por `$R/data` | `rm -r $R` (só o que E2 criou: `$R` não existia) |
| E3 | Token próprio: `(umask 077; head -c32 /dev/urandom \| od -An -tx1 \| tr -d ' \n' > $C/token; echo >> $C/token)`; `$C/cockpit.env` (`0600`) = cópia do atual com `PORT=8797`, `COCKPIT_DATA_DIR=$R/data`, `COCKPIT_LOCAL_TOKEN_FILE=$C/token` | `rm -r $R` |
| E4 | Instalação em configuração isolada: `XDG_CONFIG_HOME=$R/xdg COCKPIT_DATA_DIR=$R/data $BUN --no-env-file $REL/scripts/service.ts install --release --manifest-sha256 $MAN`; conferir a unit gerada em `$R/xdg/systemd/user` (não carregada pelo systemd) e que `cockpit.env` só mudou em `PATH`/`COCKPIT_DATA_DIR`; `doctor` com o mesmo `XDG_CONFIG_HOME` (esperado: `unit_loaded` WARN, o resto PASS) | `rm -r $R/xdg/systemd` |
| E5 | Ambiente sem `msb`: `sed 's\|^PATH=.*\|PATH='"$R"'/sem-msb\|' $C/cockpit.env > $R/ensaio.env` (o `cockpit.env` de E4 tem o diretório do `msb` no `PATH`); `test -z "$(PATH=$R/sem-msb command -v msb)"`. Execução sob systemd: `systemd-run --user --unit=engineering-cockpit-ensaio -p WorkingDirectory=$REL -p EnvironmentFile=$R/ensaio.env -p UnsetEnvironment=COCKPIT_LOCAL_TOKEN -p UMask=0077 -p NoNewPrivileges=yes -p KillMode=process $BUN --no-env-file $REL/src/index.ts`. **Primeiro** conferir o mecanismo: abrir `127.0.0.1:8797`, `journalctl --user -u engineering-cockpit-ensaio` mostra `msb_spawn_failed` e `systemd-cgls --user-unit engineering-cockpit-ensaio` só o processo do Bun; se não, parar a unit e encerrar o ensaio. Depois conferir sessões e histórico iguais aos de antes | `systemctl --user stop engineering-cockpit-ensaio` |
| E6 | Volta ensaiada: parar a unit transitória; reconferir o manifesto de `$OLDDATA` (§6 passo 7) — tem de ser idêntico ao de antes do ensaio | — |

Relatório do ensaio: saídas de E4–E6, manifesto dos dados antes/depois, hash do Bun, SHA e hash do manifesto do release. Sem esse relatório, HUM-04 não começa.

## 6. Roteiro de migração (HUM-04) e de volta

**Pré-condições (todas):** P1 HUM-01 arquivada e §10 respondido; P2 SEC-01b e DATA-01b integradas e marca `lote-X` aprovada com par (SHA40, hash do manifesto); P3 backup verificado (DATA-01; formato fora deste ADR); P4 relatório do ensaio (§5); P5 serviço inativo e nenhum processo segurando arquivo de `$OLDDATA` — verificado no passo 5 **sem executar código de `$REPO`** (F2); P6 janela sem execuções em andamento.

**Variáveis:** `REPO` = raiz atual (WorkingDirectory de HUM-01 passo 1) [H2]; `OLDDATA` = diretório de dados atual [H3]; `SHA`, `MAN`, `TAG` = aprovados; `BASE=~/.local/share/engineering-cockpit`; `STATE=~/.local/state/engineering-cockpit`; `BUN=$BASE/runtime/bun-1.4.4/bun`; `REL=$BASE/releases/$SHA`; `SAVE=~/.config/engineering-cockpit/pre-release-<data>`. Todos os comandos em `bash` com `umask 077` e `set -o pipefail`.

Princípio: **tudo é aditivo até o passo 8**; nada em `$REPO` ou `$OLDDATA` é escrito em nenhum passo; **nenhum passo executa código de `$REPO`**. O roteiro existe para parar de executar a partir da árvore compartilhada, então o diagnóstico de antes não usa `$REPO/scripts/cockpit service doctor`: o estado vem do `systemctl` (binário do sistema), a posse dos dados de uma busca em `/proc` com `find`, e o backup do release já verificado. Por isso o release é preparado antes (passos 2–4, aditivos, não exigem parar nada). A única execução de código de `$REPO` que resta é a volta V3, declarada.

| # | Passo | Volta |
| --- | --- | --- |
| 1 | `install -d -m 700 $SAVE && cp -a ~/.config/systemd/user/engineering-cockpit.service ~/.config/engineering-cockpit/cockpit.env $SAVE/ && systemctl --user show engineering-cockpit.service -p ActiveState -p SubState -p MainPID -p UnitFileState -p FragmentPath -p WorkingDirectory > $SAVE/estado-antes.txt` (o token **não** é copiado) | `rm -r $SAVE` |
| 2 | `install -d -m 700 $BASE/runtime/bun-1.4.4 && install -m 500 <bun aprovado> $BUN && $BUN --version` (= `1.4.4`) `&& sha256sum $BUN >> $SAVE/evidencia.txt` | `rm -r $BASE/runtime/bun-1.4.4` |
| 3 | `test -d $BASE/source.git \|\| git init --bare $BASE/source.git`; `git --git-dir=$BASE/source.git fetch file://$REPO refs/tags/$TAG:refs/tags/$TAG`; `test "$(git --git-dir=$BASE/source.git rev-parse "$TAG^{commit}")" = "$SHA"` | `git --git-dir=$BASE/source.git tag -d $TAG` (ou `rm -r $BASE/source.git` se foi criado agora) |
| 4 | `install -d -m 700 $BASE/releases $REL.tmp && git --git-dir=$BASE/source.git archive --format=tar $SHA \| tar -x -C $REL.tmp && (cd $REL.tmp && sha256sum --check --strict --quiet docs/artifact.sha256) && test "$(sha256sum < $REL.tmp/docs/artifact.sha256 \| cut -d' ' -f1)" = "$MAN" && test ! -e $REL.tmp/bunfig.toml && test -z "$(find $REL.tmp -type l)" && chmod -R u-w,go-rwx $REL.tmp && mv $REL.tmp $REL` | `chmod -R u+w $REL* && rm -r $REL $REL.tmp` |
| 5 | Parar e provar que ninguém segura os dados: se `systemctl --user is-active engineering-cockpit.service` ≠ `inactive`, `systemctl --user stop engineering-cockpit.service`; depois `test -z "$(find /proc/[0-9]*/fd -lname "$OLDDATA/*" 2>/dev/null)"` (mesmo critério de `procDatabaseHolders`, `src/service.ts:378`; cobre os processos do operador, que é quem roda o Cockpit) [V nesta VM: lista um descritor aberto em subdiretório e nada quando não há; no host, controle positivo em E5: o mesmo `find` sobre `$R/data` com a unit de ensaio ativa tem de listar o processo dela] | se foi parado: `systemctl --user start engineering-cockpit.service` |
| 6 | Backup verificado com o comando de DATA-01b **executado do release** (`$BUN --no-env-file $REL/...`), com `COCKPIT_DATA_DIR=$OLDDATA` explícito (o padrão do release seria `$REL/data`, D3) [depende da interface de DATA-01b] | nada a desfazer (aditivo) |
| 7 | **Copiar, não mover, para destino novo:** `test ! -e $STATE` — se existir, **para** (ver "Segunda tentativa"). Então `(cd $OLDDATA && find . -type f -print0 \| sort -z \| xargs -0 sha256sum) > $SAVE/dados.sha256 && install -d -m 700 $STATE && cp -a $OLDDATA/. $STATE/ && (cd $STATE && sha256sum --check --strict --quiet $SAVE/dados.sha256)` — inclui `-wal`/`-shm`, copiados juntos com nenhum processo segurando o banco (passo 5) | **Só antes do passo 10** (antes disso `$STATE` contém apenas a cópia): conferir `(cd $STATE && sha256sum --check --strict --quiet $SAVE/dados.sha256) && test "$(find $STATE -type f \| wc -l)" = "$(wc -l < $SAVE/dados.sha256)"` e só então `rm -r $STATE`; se não conferir, `mv $STATE $STATE.pre-<data>`. Depois do passo 10, `$STATE` nunca é removido (V4). Reconferir `(cd $OLDDATA && sha256sum --check --strict --quiet $SAVE/dados.sha256)` |
| 8 | `COCKPIT_DATA_DIR=$STATE $BUN --no-env-file $REL/scripts/service.ts install --release --manifest-sha256 $MAN` (grava unit e `cockpit.env`; `daemon-reload`) | `cp -a $SAVE/engineering-cockpit.service ~/.config/systemd/user/ && cp -a $SAVE/cockpit.env ~/.config/engineering-cockpit/ && systemctl --user daemon-reload` |
| 9 | `$BUN --no-env-file $REL/scripts/service.ts doctor \| tee $SAVE/doctor-depois.txt`: tudo PASS, `release_root` com `$SHA`, `data_dir` = `$STATE` | volta 8 |
| 10 | `$BUN --no-env-file $REL/scripts/service.ts start`; conferir na interface as mesmas sessões e histórico; `doctor`: `runtime_database` "em uso apenas por este serviço" | `systemctl --user stop engineering-cockpit.service` + volta 8 |
| 11 | Repetir o estado de habilitação anterior (`UnitFileState` em `estado-antes.txt`): `systemctl --user enable engineering-cockpit.service` se estava | `systemctl --user disable engineering-cockpit.service` |
| 12 | Conferir que nada mudou na origem: `(cd $OLDDATA && sha256sum --check --strict --quiet $SAVE/dados.sha256)`; arquivar `$SAVE/*.txt` e o relatório | — |

**Volta completa ao layout antigo (a qualquer momento depois do passo 8):**
- V1 `systemctl --user stop engineering-cockpit.service`.
- V2 Volta 8 (restaura unit e `cockpit.env` salvos; `daemon-reload`).
- V3 `systemctl --user start engineering-cockpit.service` direto: o `doctor` novo recusa o layout antigo de propósito (D6).
- V4 Os dados escritos depois da migração ficam em `$STATE`, intactos, e **não** voltam sozinhos para `$OLDDATA`. Para levá-los, o operador faz backup de `$OLDDATA` e copia `$STATE` por cima (cópia, nunca movimento) — decisão do operador na hora (§11, item 6).
- V5 Ao voltar, a exposição S1 volta. Release, espelho, Bun e `$STATE` ficam no disco para nova tentativa.
- V3 é o único ponto em que o roteiro volta a executar código de `$REPO`: é a própria definição da volta ao layout antigo, decidida pelo operador.

**Segunda tentativa depois de uma volta:** `$STATE` existe e guarda os dados escritos durante a tentativa anterior (V4); `$OLDDATA` guarda os escritos depois da volta. O passo 7 recusa `$STATE` existente justamente para não sobrescrever dados mais novos com os antigos. O operador:
1. decide, antes, se os dados de `$STATE` precisam ir para `$OLDDATA` (V4; fundir os dois períodos é fora deste ADR);
2. preserva a tentativa anterior com `mv $STATE $STATE.pre-<data>` — renomear, **nunca apagar** (mesmo sistema de arquivos, não toca `$OLDDATA`);
3. recomeça o roteiro do passo 1 com um `SAVE` novo. Os passos 2–4 são idempotentes (Bun, espelho e release já existentes e verificados: só reconferir).

## 7. O que SEC-01b implementa

1. `tools/systemd/cockpit.service`: `ExecStart=@BUN@ --no-env-file @ROOT@/src/index.ts`; `Environment=BUN_RUNTIME_TRANSPILER_CACHE_PATH=0` [I]; demais diretivas iguais.
2. `src/service.ts`: `renderUnit(root, envFile, bun)`; `install({ release: true, manifestSha256 })` com as verificações de D1.4 e D4, preservação de `cockpit.env` (D2), padrão de dados de D3; `servicePath` reduzido a `dirname(msb):/usr/bin:/bin`; `doctor` lendo a raiz da unit instalada e com os itens de D5; `BLOCKING_CHECKS` ampliado.
3. `scripts/service.ts`: opções `--release` e `--manifest-sha256`. **Não está na lista de arquivos de SEC-01b no backlog** (§11, item 9).
4. `src/f1-systemd-smoke.ts:232`: chamada de `renderUnit` com o Bun que executa o smoke (continua renderizando a partir do checkout: diagnóstico do operador, não a instalação). **Também fora da lista.**
5. `src/config.ts`: sem mudança de comportamento (D3). `scripts/cockpit`: sem mudança.
6. `docs/runbook.md`: §5 e §6 deste ADR como procedimento do operador.

## 8. Testes que SEC-01b tem de ter (tier critical, G0–G9)

Base: `tests/f1-service.test.ts`, `tests/f1-service-process.test.ts`, `tests/support/fake-systemd.ts`, `tests/f1-systemd-smoke.test.ts`; diretórios temporários fora de árvore Git.

1. **Instalação feliz:** release em `releases/<sha40>` temporário → unit com `@BUN@` e raiz absolutos; `cockpit.env` com `COCKPIT_DATA_DIR` fora; nenhum byte gravado no release; reinstalar o mesmo release não muda a unit.
2. **Recusas de `install --release`:** raiz fora de `releases/<sha40>`; nome não-hex; ancestral `.git` (diretório e arquivo); raiz dentro de `COCKPIT_PROJECTS_BASE`; **link simbólico na raiz** e dentro da árvore; arquivo com bit de escrita; 1 byte alterado (manifesto); hash do manifesto ≠ argumento; `bunfig.toml` presente; **binário plantado em `tools/runtime` do release** (ignorado: o Bun é o da unit); dados dentro do release, de árvore Git, de `COCKPIT_PROJECTS_BASE`, ou não `0700`; **dados dentro do repositório**.
3. **Confiança de caminhos:** Bun de outra versão; Bun em diretório gravável por grupo; ancestral gravável; dono diferente (stat injetado); **`PATH` com diretório gravável**; `PATH` relativo; `msb` link para alvo em diretório gravável; `msb` resolvendo para caminho diferente do esperado.
4. **`doctor`:** unit instalada apontando para checkout Git → `release_root` FAIL e `service start` recusa (preflight, `scripts/service.ts:28-33`); `.git` alheio (dotfiles) → WARN; `doctor` chamado de outro checkout avalia a unit instalada; sem falso positivo em instalação de release válida.
5. **Troca e volta:** instalar A, B, A → unit final idêntica byte a byte à primeira; A e B intactos (manifesto); `cockpit.env` preserva modo, projetos, reservas, grants e porta.
6. **Conclusão do backlog:** processo do serviço instalado (modo mock, release temporário) não tem `cwd`, descritor aberto nem mapeamento sob o checkout de desenvolvimento (`/proc/<pid>/{cwd,fd,maps}`).
7. **Desenvolvimento intacto:** suíte completa verde; `config()` sem `COCKPIT_DATA_DIR` continua em `<root>/data`; testes do `f1-systemd-smoke` verdes com a nova assinatura de `renderUnit`.
8. **Variável do Bun:** o nome de `BUN_RUNTIME_TRANSPILER_CACHE_PATH` confirmado no Bun fixado, ou a linha sai.

Fora de §8, por não ser código de SEC-01b: a cópia de dados e suas recusas (§6 passos 5 e 7, §5 E2 e E5) são comandos do operador; são exercitadas no ensaio §5, com saídas no relatório.

Evidência: T. Rótulo **H** só depois de HUM-04.

## 9. O que não muda

Fluxo de desenvolvimento; Microsandbox, VMs, launchers e volumes montados; worktrees e branches; `./scripts/cockpit` e todos os seus subcomandos no terminal; `tools/runtime` como runtime local de desenvolvimento; padrão de dados `<checkout>/data` fora do serviço; `.cache/` dos diagnósticos; `f1-systemd-smoke` e `f1-accept` a partir do checkout; local e regras do token e de `cockpit.env`; política da unit (reinício, `KillMode=process`, `UMask`, `NoNewPrivileges`); nome da unit e porta 8787.

## 10. Hipóteses sobre o host (o que a auditoria responde)

| # | Hipótese | Responde | Se falsa |
| --- | --- | --- | --- |
| H1 | `~/.local/share`, `~/.local/state`, `~/.config` e `$HOME` **não** são montados em nenhuma VM | HUM-01 passo 5 só se o relatório de `vm-cli-audit` listar os volumes dos launchers [H]; definitivo só com `findmnt` dentro da VM (HUM-01b) | escolher outra base, fora de tudo que é montado; o desenho não muda, só os caminhos |
| H2 | O caminho de `$REPO` no host | HUM-01 passo 1 (`WorkingDirectory`) | — |
| H3 | `OLDDATA` = `$REPO/data` (sem `COCKPIT_DATA_DIR` em `cockpit.env`) | **nenhum passo lê esse valor**: o passo 1 dá `EnvironmentFiles`, o passo 2 (`doctor`) não imprime o diretório de dados | roteiro §6 usa o valor real |
| H4 | Origem e dono do Bun 1.4.4 e do `msb` do host | passo 2 diz só se o Bun é "do PATH" ou "runtime local do projeto"; **nenhum passo dá o caminho e o `stat`** | se o único Bun 1.4.4 estiver em `$REPO/tools/runtime`, obter um novo da publicação oficial |
| H5 | `$HOME` não é árvore Git | nenhum passo | `doctor` dá WARN (D5), não bloqueia |
| H6 | `sha256sum`, `tar`, `git` ≥ 2.20, `find` (coreutils/GNU) no host | trivial no Arch; nenhum passo | ajustar comandos |
| H7 | Estado de habilitação e linger atuais | HUM-01 passo 2 (`service_state`, `linger`); no roteiro, `estado-antes.txt` (§6 passo 1) | passo 11 segue o valor real |

## 11. O que o operador precisa aprovar antes de SEC-01b

1. Disposição de §3 (bases XDG; release por SHA40, só leitura; Bun copiado para fora dos repositórios).
2. Unit como ponteiro, sem link simbólico; dois releases lado a lado; remoção sempre manual.
3. `ExecStart` direto com Bun absoluto (o serviço deixa de usar `scripts/cockpit`); `f1-systemd-smoke` acompanha o template.
4. Aprovação de lote passa a ser o par (SHA40, hash do manifesto) e o release nasce do espelho bare (`fetch file://`), nunca do `.git` compartilhado.
5. `msb` por nome com `PATH` mínimo verificado, em vez de `argv[0]` absoluto (D4).
6. Política de dados na volta (V4): por padrão, os dados novos ficam em `$STATE` e não voltam sozinhos.
7. Exposição residual: a cópia antiga de `data/` continua na árvore montada nas VMs. Definir quando arquivá-la e removê-la da árvore (proposta: após backup verificado e N dias de operação estável), em decisão separada.
8. Lacunas de HUM-01 (H3, H4 e a parte de H1): acrescentar ao coletor de OPS-01, somente leitura: a linha `COCKPIT_DATA_DIR` de `cockpit.env` (não secreta), `command -v bun msb` com `stat -c '%U %a %n'` do arquivo e do alvo, e se `$HOME` é árvore Git; `findmnt` dentro da VM em HUM-01b.
9. Lista de arquivos de SEC-01b ampliada com `scripts/service.ts`, `src/f1-systemd-smoke.ts` e os testes de §8.
