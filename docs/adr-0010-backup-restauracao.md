# ADR-0010 — Backup e restauração dos bancos SQLite do Cockpit

**Data:** 2026-11-17 · **Tarefa:** DATA-01a (desenho) · **Implementação:** DATA-01b (`src/backup.ts`, `scripts/backup.ts`, `tests/backup*.test.ts`, seção do runbook, evidência do ensaio) · **Base:** `int/ok-000` (`b571f26`)
**Estado:** aceito pelo coordenador em 2026-11-17 com as decisões D1-D4 do §12 (só modo frio nesta onda). A ferramenta pode ser integrada com a aprovação do coordenador; **usá-la sobre os dados reais do operador exige aprovação do operador** (FIRST-WAVE, ficha DATA-01a).
**Relação:** precondição de toda mudança de schema ou de local dos dados (DECISIONS §0.2, ajuste 2; DH-03). **Não decide onde os dados moram** (ADR-0011, SEC-01a): origem e destino entram por parâmetro.

Rótulos: **[V]** lido no código nesta sessão · **[M]** medido nesta sessão (Bun 1.4.4, SQLite 3.53.4, bancos temporários criados no scratchpad; nenhum banco do operador aberto) · **[I]** inferido · **[H]** hipótese.

---

## 1. Inventário: o que existe e o que entra

Layout do diretório de dados, `<dataDir>` = `COCKPIT_DATA_DIR` ou `<repo>/data` (`src/config.ts:43-45`) [V]:

| Arquivo | Aberto em | Identidade | Conteúdo | Decisão |
|---|---|---|---|---|
| `<dataDir>/runtime-<mode>/runtime.sqlite` | `src/index.ts:38` → `src/runtime-store.ts:339` | `application_id` `0x4352544d`, `user_version` 6 (`src/runtime-store.ts:11-12`) | sessões, runs, journal, aprovações, histórico, processos filhos, progresso | **entra (obrigatório)** |
| `<dataDir>/runtime-<mode>/grants.sqlite` | `src/index.ts:40` → `src/grant-store.ts:67` | `0x43475254`, versão 1 (`src/grant-store.ts:12-13`) | concessões da UI e auditoria append-only | **entra se existir** (ausente com `COCKPIT_UI_GRANTS=off`, `src/config.ts:58`) |
| `<dataDir>/runtime-<mode>/digest.key` | `src/index.ts:63` → `src/execution.ts:108-115` | 32 bytes, 0600 | chave HMAC dos `request_digest` e `action_digest` (`src/execution.ts:281-285`, `:681`) | **entra se existir**, cópia de bytes (§1.2) |
| `<dataDir>/cockpit-<mode>.sqlite` | `src/index.ts:36` → `src/store.ts:35` | `0x434f434b`, versão 2 (`src/store.ts:7`, `:39`) | cache de exibição da descoberta | **não entra** (§1.1) |
| `runtime-<mode>/vm-audit.sqlite` | só em `feat/vm-manager` (`src/config.ts:72`, `src/vm-audit-store.ts:19`) | `0x43564d41` | auditoria de VMs | **entra se existir** (pré-listado, §1.3) |
| `runtime-<mode>/autopilot.sqlite` | só em `feat/autopilot-1` (`src/autopilot.ts:28`, `src/autopilot-store.ts:22`) | `0x4341504c` | estado do autopilot | **entra se existir** (pré-listado, §1.3) |
| `<dataDir>/auth-profiles-<mode>/registry.sqlite` e `profiles/` | só em `feat/auth-profiles-p0` (`src/config.ts:70`, `src/auth-profiles.ts:42`, WAL em `:158`) | `0x43415054` | registro de perfis; `profiles/` guarda credenciais | **não entra; a ferramenta recusa se existir** (§1.3) |

`src/e0-recovery.ts:294` abre `runtime.sqlite` só para leitura (sonda); não é banco próprio [V].

**Unidade de backup = o diretório `<dataDir>/runtime-<mode>/`**, com lista fechada de entradas. Isso faz a restauração ser **uma** troca de diretório (§6) e não deixa arquivo desconhecido de fora sem aviso.

### 1.1 Por que `cockpit-<mode>.sqlite` fica de fora
O serviço só escreve nele, e cada descoberta apaga e regrava tudo (`src/discovery.ts:45` → `src/store.ts:59-63`, `DELETE FROM vm_registry; DELETE FROM projects; DELETE FROM snapshot_meta`). O único leitor é o `host-check` (`src/host-check.ts:65`) [V]. Não há estado do operador ali. Ficando de fora: a restauração não toca nele e não precisa de um segundo `rename`. Se um dia ele passar a guardar estado, este ADR é emendado.

### 1.2 Por que `digest.key` entra
Sem a chave original, um reenvio com chave de idempotência antiga é recusado como `idempotency_key_conflict` (`src/execution.ts:285`) [V]: seguro, mas a restauração não reproduziria o estado. A chave já mora ao lado dos bancos, com a mesma proteção (0600 em diretório 0700); no backup fica igual (§7). Ela **nunca** é impressa nem resumida; o manifesto guarda só tamanho e SHA-256. Ver ponto de decisão D1.

### 1.3 Bancos das branches
- `vm-audit.sqlite` e `autopilot.sqlite` moram dentro de `runtime-<mode>/`: entram na lista fechada já agora, opcionais, identificados pelo `application_id`. Quando as branches forem integradas, o backup já os cobre. Os testes usam bancos sintéticos com esse `application_id` (o código das branches não está na base).
- `registry.sqlite` mora **fora** de `runtime-<mode>/`, ao lado de um diretório de credenciais. Cobri-lo exige uma segunda unidade de troca e uma regra sobre credenciais: fica para a integração de `feat/auth-profiles-p0` (emenda deste ADR). Até lá, se `<dataDir>/auth-profiles-<mode>/registry.sqlite` existir, `backup` recusa com `uncovered_database`, em vez de fazer um backup que parece completo e não é.

---

## 2. O que `VACUUM INTO` garante aqui

Método de cópia de **todo** arquivo SQLite: conexão `new Database(path, { readonly: true, strict: true })` (padrão de `src/e0-recovery.ts:294`), `PRAGMA busy_timeout=5000` **na conexão da ferramenta**, `db.prepare("VACUUM INTO ?").run(destino)` (parâmetro ligado; sem montar SQL com caminho) [M].

Garante:
1. **Instantâneo consistente** de cada banco: só transações confirmadas até o início da leitura; nada de transação em curso [I: semântica documentada do SQLite, não medida aqui]. No modo frio desta onda não há escritor concorrente; a prova com escritor vivo (caso 7) foi adiada junto com `--live`.
2. A fonte nunca é escrita: conexão somente leitura. Com journal quente (serviço morto no meio de uma escrita), a abertura falha com `SQLITE_READONLY_ROLLBACK` e fonte e journal ficam intactos (SHA-256 iguais antes e depois) [M]. A ferramenta recusa com `source_hot_journal`; quem desfaz o journal é o próprio Cockpit na próxima partida.
3. Saída sem arquivos laterais, em modo `delete`, mesmo se a fonte estiver em WAL (cabeçalho bytes 18-19 = `1,1`) [M]. O conteúdo de um WAL confirmado entra na cópia [M].
4. `VACUUM INTO` recusa destino existente (`output file already exists`) e não roda dentro de transação [M]. A ferramenta nunca sobrescreve.

Não garante:
1. **Consistência entre bancos.** Cada banco é copiado em sequência. O Cockpit também nunca escreve dois bancos numa transação: conexões separadas (`src/runtime-store.ts:339`, `src/grant-store.ts:67`), sem `ATTACH` em `src/` [V]. Com o serviço parado (único modo desta onda) todos estão quietos e o conjunto é coerente [I].
2. **Bytes iguais à fonte.** `VACUUM` reconstrói páginas: o SHA-256 do manifesto é o da **cópia**, e a igualdade com a fonte é provada por conteúdo (contagens, `integrity_check` e, nos testes, linhas).
3. **Inocuidade para o serviço vivo.** O Cockpit usa journal `delete` e `busy_timeout` 0 (padrão do Bun; nenhum `busy_timeout` ou `journal_mode` em `src/`) [V+M]. Enquanto a cópia segura a trava de leitura, **todo commit do serviço falha na hora com `SQLITE_BUSY`** [M: banco de 100 MB, `VACUUM INTO` em 225 ms em tmpfs; um escritor a cada 2 ms teve 96 falhas `SQLITE_BUSY` nesse intervalo]. Por isso, nesta onda, só backup frio (§3); o modo vivo ficou adiado (§10).

---

## 3. Só backup frio: prova de que o serviço está parado

A ferramenta sonda quem segura `runtime.sqlite` com `procDatabaseHolders` (`src/runtime-store.ts:285-303`, importada, não alterada), a mesma checagem que impede dois Cockpits (`src/runtime-store.ts:341-345`).

| Sonda | Resultado |
|---|---|
| `null` (sem `/proc`) | recusa `ownership_not_verifiable` |
| `[]` | backup |
| pids | recusa `service_running` (sempre; não há modo vivo nesta onda) |

**Cerca:** logo **antes** da sonda, a ferramenta abre um descritor `O_RDONLY` em `runtime.sqlite` e o mantém até o fim (a sonda exclui o próprio pid). Um Cockpit que tente partir durante o backup vê esse descritor e recusa com `runtime_database_in_use` (`src/runtime-store.ts:344-345`), código 78, sem reinício pelo systemd (`src/config.ts:24-25`, `src/service.ts:294`) [V]. A sonda enxerga descritor comum de outro processo [M]. Efeito colateral dito no runbook: quem iniciar o serviço durante um backup precisa iniciá-lo de novo depois.

Por que só frio: com o serviço vivo, a cópia faz commits do Cockpit falharem com `SQLITE_BUSY` (§2, medido), e o uso que justifica a ferramenta agora (antes de mudança de schema ou de local dos dados) é com o serviço parado. O desenho do modo vivo está em §10.

---

## 4. Interface (o que DATA-01b implementa)

CLI, sem padrões e sem ler `COCKPIT_*` (o operador diz origem e destino; evita tocar `<repo>/data` por acidente):
```
bun --no-env-file scripts/backup.ts backup  --data-dir <abs> --mode host|mock --dest <abs>
bun --no-env-file scripts/backup.ts verify  --from <abs>
bun --no-env-file scripts/backup.ts restore --from <abs> --data-dir <abs> --mode host|mock
```
Saída: **uma** linha JSON em stdout (`{"event":"backup.done"|"backup.verified"|"restore.done", ...}` ou `{"event":"<cmd>.refused","code":"<código §8>"}`). Código de saída: 0 sucesso, 1 recusa ou falha, 2 uso inválido (`usage_invalid`). Nada de conteúdo de linha, prompt nem chave na saída. Argumento repetido ou desconhecido → 2.

`src/backup.ts`, tudo síncrono (fs síncrono e `bun:sqlite` são síncronos; não há ganho em assíncrono):
```ts
export type Mode = "host" | "mock";
export interface BackupDeps {                       // padrão de RuntimeOwnership (src/runtime-store.ts:305-308)
  holders?: DatabaseHolders;                        // padrão: procDatabaseHolders
  now?: () => Date;
  hook?: (step: string) => void;                    // só testes: falha ou pausa injetada em pontos nomeados
}
export function backup(o: { dataDir: string; mode: Mode; dest: string }, deps?: BackupDeps): BackupReport;
export function verifyBackup(dir: string, deps?: BackupDeps): VerifyReport;
export function restore(o: { from: string; dataDir: string; mode: Mode }, deps?: BackupDeps): RestoreReport;
```
`BackupReport`, `VerifyReport` e `RestoreReport` são exatamente o objeto que a CLI imprime (sem o campo `event`), com os campos citados em §5 passo 10 e §6.3 passo 8, mais `partial_left` / `staging_left` (caminho ou `null`).
Pontos de `hook`, exatamente estes: `backup:partial_created`, `backup:copied:<nome>` (um por banco), `backup:renamed`, `restore:staged`, `restore:moved_aside` (só se havia diretório atual), `restore:swapped`. O padrão é não fazer nada.

Erros: `SafeError(code)` (`src/model.ts:11-13`). Primeira linha executável de `scripts/backup.ts`: `process.umask(0o077)` (todo arquivo nasce 0600 e todo diretório 0700, inclusive a saída do `VACUUM INTO`, que sem isso nasce 0644) [M]. Mesmo assim, cada arquivo e diretório criado recebe `chmod` explícito e é conferido.

**Regra de nunca apagar:** `src/backup.ts` e `scripts/backup.ts` não contêm `rmSync`, `rm(`, `unlinkSync`, `unlink(`, `rmdirSync`, `rmdir(`, `truncate`. Sobras de execução interrompida são relatadas, não limpas. O caso 26 do §9 confere o texto dos dois arquivos.

Lista fechada de `runtime-<mode>/` (ordem de cópia e do manifesto):

| Nome | Tipo | `application_id` | Obrigatório |
|---|---|---|---|
| `runtime.sqlite` | sqlite | `0x4352544d` | sim (`runtime_database_missing`) |
| `grants.sqlite` | sqlite | `0x43475254` | não |
| `vm-audit.sqlite` | sqlite | `0x43564d41` | não |
| `autopilot.sqlite` | sqlite | `0x4341504c` | não |
| `digest.key` | opaco, 32 bytes | — | não |

Também aceitos, **nunca copiados**: `<banco>-journal`, `<banco>-wal`, `<banco>-shm` de um banco da lista. Qualquer outra entrada → `unknown_entry` (com o nome).

---

## 5. `backup` passo a passo

1. Validar argumentos: caminhos absolutos, sem `..`, sem link simbólico em nenhum componente (`assertNoSymlinks`, `src/paths.ts:6-18`).
2. `<dest>`: existe, é diretório, dono = uid atual, `(mode & 0o022) === 0` (padrão de `src/config.ts:72`); **fora de árvore Git** (§7); não está dentro de `<dataDir>` e `<dataDir>` não está dentro dele (`destination_overlaps_source`).
3. `<dataDir>/runtime-<mode>`: existe, é diretório (senão `runtime_dir_unsafe`), dono = uid (senão `ownership_mismatch`), `(mode & 0o077) === 0` (mesma regra de `src/runtime-store.ts:329-330` e `src/grant-store.ts:38-39`; senão `runtime_dir_unsafe`). Listar entradas contra a lista fechada (§4). Cada arquivo da lista: `lstat` regular, `nlink === 1`, dono = uid (como `src/runtime-store.ts:177-182`) → senão `runtime_dir_unsafe`. Guarda de `registry.sqlite` (§1.3).
4. Abrir o descritor-cerca em `runtime.sqlite`; sonda e decisão do §3.
5. `stamp` = UTC `YYYYMMDDTHHMMSSZ` de `deps.now`. Criar `<dest>/.partial-cockpit-backup-<mode>-<stamp>` (0700, `mkdirSync` sem `recursive`; existe → `destination_exists`). Hook `backup:partial_created`.
6. Para cada banco presente, na ordem: abrir só leitura, `busy_timeout=5000`, `VACUUM INTO` para `<partial>/<nome>` medindo `copy_ms`; `SQLITE_READONLY_ROLLBACK` → `source_hot_journal`; fechar. Abrir a **cópia** só leitura: `application_id` igual ao da tabela (`unexpected_application_id`), `PRAGMA integrity_check` = exatamente uma linha `ok` (`integrity_check_failed`), ler `user_version` e contar linhas de cada tabela (`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite\_%' ESCAPE '\'`, nome entre aspas duplas com `"` dobrada). `chmod 0600`, `fsync`. Hook `backup:copied:<nome>`.
7. `digest.key`: `openSync(O_RDONLY | O_NOFOLLOW)`, `fstat` regular, `nlink 1`, dono = uid, `(mode & 0o077) === 0`, tamanho 32 (as regras de `src/execution.ts:113`) → senão `runtime_dir_unsafe`; gravar em `<partial>/digest.key` com flag `wx` 0600, `fsync`; o buffer é zerado depois (como `src/config.ts:83`).
8. Escrever `<partial>/manifest.json` (`wx`, 0600, `fsync`), `fsync` do diretório `<partial>`.
9. Verificar o `<partial>` com §6.1 passos 2-4 (o mesmo código de `verify`; o passo 1 não se aplica porque o nome ainda é `.partial-`). Falhou → recusa, `.partial-*` fica.
10. `rename` para `<dest>/cockpit-backup-<mode>-<stamp>` (existe → `destination_exists`), `fsync` de `<dest>`. Hook `backup:renamed`. Só então fechar a cerca e imprimir `backup.done` com caminho e, por banco, `bytes`, `user_version`, `copy_ms`. Um diretório sem prefixo `.partial-` é, portanto, sempre um backup já verificado.

Falha em qualquer passo: a cerca é fechada, `.partial-*` fica onde está e entra no relatório (`partial_left`). A fonte nunca foi aberta para escrita.

### 5.1 Manifesto (`manifest.json`, formato exato; `tables` abreviado no exemplo)
```json
{
  "format": "cockpit-backup/1",
  "created_at": "2026-11-17T15:04:05.123Z",
  "mode": "host",
  "source_data_dir": "/abs/data",
  "sqlite_version": "3.53.4",
  "files": [
    { "name": "runtime.sqlite", "kind": "sqlite", "bytes": 81920, "sha256": "<64 hex>",
      "application_id": 1129469005, "user_version": 6, "copy_ms": 12,
      "tables": { "approvals": 0, "child_processes": 0, "journal": 40, "run_metrics": 3 } },
    { "name": "digest.key", "kind": "opaque", "bytes": 32, "sha256": "<64 hex>" }
  ]
}
```
Regras: `files` na ordem da lista fechada, só os presentes; chaves de `tables` ordenadas; `bytes` e `sha256` são da cópia. Na leitura: tamanho ≤ 1 MiB, JSON válido, **chaves exatamente estas** (sobra ou falta → `manifest_invalid`), `format` igual, `mode` válido, nomes da lista fechada sem repetição, `runtime.sqlite` presente.

---

## 6. `verify` e `restore`

### 6.1 `verifyBackup(dir)` (também usado por `backup` e `restore`)
1. `dir` absoluto, sem link; nome não começa com `.partial-` e contém `manifest.json` → senão `backup_incomplete`.
2. `dir`: dono = uid, `(mode & 0o077) === 0`. Cada entrada: regular, `nlink 1`, dono = uid, `(mode & 0o077) === 0` → senão `backup_unsafe`.
3. Entradas do diretório = `manifest.json` + nomes do manifesto, nem mais nem menos → senão `manifest_mismatch`.
4. Por arquivo: `bytes` e `sha256` iguais. SQLite: abrir só leitura; `application_id`, `user_version`, `integrity_check` = `ok`, conjunto de tabelas e contagens iguais ao manifesto. Qualquer diferença → `manifest_mismatch` (SHA/tamanho/contagem) ou `integrity_check_failed`.

### 6.2 Como `restore` prova que o serviço não está vivo
1. `<dataDir>/runtime-<mode>/runtime.sqlite` existe → abrir o **descritor-cerca** nele, depois `procDatabaseHolders(caminho)`: `null` → `ownership_not_verifiable`; não vazio → `service_running`. Nada foi criado ainda.
2. Por que basta: o Cockpit abre `runtime.sqlite` na partida e o mantém aberto a vida toda (`src/index.ts:38`; a regra "um Cockpit por banco" é exatamente essa sonda, `src/runtime-store.ts:341-346`) [V]. O diretório é 0700 e do uid atual (conferido): só este uid ou root abrem arquivos ali, e a sonda vê todos os processos deste uid [I]. A ferramenta não chama `systemctl`, não testa porta e não depende do host.
3. A cerca impede que um Cockpit parta durante a restauração (§3), antes e depois da troca: **antes** da troca, a ferramenta abre também um descritor no `runtime.sqlite` do staging. O descritor segue o inode no `rename`, então não há instante em que o arquivo novo esteja no lugar sem cerca.
4. A sonda é repetida imediatamente antes da troca (passo 6 abaixo).

### 6.3 `restore` passo a passo
1. Argumentos como em §5 passo 1; `<dataDir>` existe, diretório, dono = uid, `(mode & 0o022) === 0`.
2. Sobras: existe em `<dataDir>` alguma entrada `.restore-staging-*` → `restore_leftover` (lista os nomes e o que fazer, conforme o runbook). Nada é tocado.
3. `<dataDir>/runtime-<mode>` existe → mesmas regras de dono e modo do §5 passo 3 (`runtime_dir_unsafe`; outro dono → `ownership_mismatch`, inclusive quando quem roda é root e o diretório é do operador). Cerca e sonda (§6.2).
4. Ler e validar o manifesto do backup (§5.1); `mode` do manifesto ≠ `--mode` → `mode_mismatch`. `<from>` não pode estar dentro de `<dataDir>` nem o contrário (`destination_overlaps_source`).
5. Staging: `mkdirSync(<dataDir>/.restore-staging-<stamp>, 0o700)`, no mesmo diretório pai da troca (mesmo sistema de arquivos). Copiar cada arquivo com `copyFileSync(..., COPYFILE_EXCL)` — **cópia, nunca `link`** (o Cockpit recusa `nlink ≠ 1`, `src/runtime-store.ts:181`, `src/grant-store.ts:50-51`, e um hardlink faria o serviço escrever dentro do backup) —, `chmod 0600`, `fsync`. Rodar §6.1 passos 3-4 **sobre o staging** (o que é verificado é o que será instalado). `fsync` do staging. Abrir o descritor-cerca no `runtime.sqlite` do staging (§6.2.3). Hook `restore:staged`.
6. Repetir a sonda (passo 3). Destino `<dataDir>/runtime-<mode>.pre-restore-<stamp>` já existe → `pre_restore_exists` (o `rename` de diretório sobre diretório vazio não falharia sozinho).
7. Troca: se o diretório atual existe, `renameSync(runtime-<mode>, runtime-<mode>.pre-restore-<stamp>)` (hook `restore:moved_aside`); `renameSync(staging, runtime-<mode>)`; `fsync` de `<dataDir>`. Hook `restore:swapped`. `EXDEV` → `cross_device`; o segundo `rename` falhando com `EEXIST`/`ENOTEMPTY` (um Cockpit criou `runtime-<mode>` no intervalo, possível só quando não havia diretório atual a cercar) → `runtime_dir_appeared`, staging fica.
8. Fechar descritores. Imprimir `restore.done` com o caminho `pre_restore` (ou `null` se não havia diretório), o backup usado e, por banco, `user_version`.

**Diretório atual:** vira `runtime-<mode>.pre-restore-<stamp>`, ao lado, com tudo dentro inclusive journal quente, bytes intocados. **Nunca é apagado** pela ferramenta. `cockpit-<mode>.sqlite` não é tocado (§1.1).

Depois da restauração, a partida do serviço faz a validação final: identidade, schema e migração (`src/runtime-store.ts:353-400`, `src/grant-store.ts:84`; versão desconhecida → recusa, código 78) e marca como `unknown` os runs que estavam em voo no momento do backup (`src/runtime-store.ts:404`, `:911-920`) [V]. A ferramenta **não** checa compatibilidade de versão: `SCHEMA_VERSION` não é exportado (`src/runtime-store.ts:12`) e exportá-lo mudaria um arquivo proibido. A volta é o `.pre-restore`.

### 6.4 Interrupção: estados possíveis e saída
| Morreu depois de | Estado | Serviço partindo agora | Próxima `restore` |
|---|---|---|---|
| `.restore-staging` criado, antes de `moved_aside` | atual intacto + staging | parte com os dados atuais | `restore_leftover` |
| `moved_aside`, antes do segundo `rename` | sem `runtime-<mode>`; `.pre-restore` + staging | **cria um runtime vazio** (nada se perde: os dados estão nos dois diretórios ao lado) | `restore_leftover` |
| `swapped` | restaurado | parte com os dados restaurados | normal |

O runbook (DATA-01b) traz o `mv` exato para cada linha. Sem `--resume`: o caso é raro, e um retomador automático decidiria sozinho entre dois diretórios.

---

## 7. Local e permissões

- **Destino fora de qualquer árvore Git.** Em `backup`, a partir do caminho absoluto de `<dest>` até `/`, nenhum nível pode conter uma entrada `.git` (diretório **ou** arquivo; worktrees usam arquivo) → `destination_in_git_tree`. Sem `git` em subprocesso. Repositório *bare* não é detectado (não é árvore de trabalho; dito em §11). Esta é a **única** regra de local deste ADR.
- `restore` aceita `<dataDir>` dentro de árvore Git: é onde os dados estão hoje (DECISIONS §0.4, G1). Mudar isso é do ADR-0011.
- Diretório de backup 0700, arquivos 0600, dono = uid; `<dest>` sem escrita de grupo ou outros; staging 0700; arquivos restaurados 0600, `nlink 1`, dono = uid (exigências de `src/runtime-store.ts:329-331`, `src/grant-store.ts:38-51`, `src/execution.ts:113`).
- Copiar um backup para outro disco: `cp -a` (preserva modos). Um backup com modos abertos é recusado (`backup_unsafe`), de propósito: ele contém transcrições e a chave HMAC.

---

## 8. Códigos de recusa (lista fechada)
`usage_invalid` (saída 2) · `path_invalid` · `symlink_path_denied` · `destination_unsafe` · `destination_in_git_tree` · `destination_overlaps_source` · `destination_exists` · `runtime_dir_unsafe` · `ownership_mismatch` · `runtime_database_missing` · `unknown_entry` · `uncovered_database` · `ownership_not_verifiable` · `service_running` · `source_hot_journal` · `unexpected_application_id` · `integrity_check_failed` · `backup_incomplete` · `backup_unsafe` · `manifest_invalid` · `manifest_mismatch` · `mode_mismatch` · `restore_leftover` · `pre_restore_exists` · `runtime_dir_appeared` · `cross_device`. Erro inesperado: `internal_error` (`safeCode`, `src/model.ts:14-15`), saída 1.

---

## 9. Casos de teste que DATA-01b tem de cobrir

Regras de todos: fixtures só em `mkdtempSync(join(tmpdir(), "ck-backup-"))`; o teste confere que a raiz temporária **não** está em árvore Git (senão falha com mensagem clara); nunca `data/`; bancos pequenos (< 5 MB cada: `/tmp` aqui é tmpfs de 512 MB [M]); dados criados pelas APIs reais (`RuntimeStore`, `GrantStore`) quando o caso fala de runtime/grants; sonda real (processo filho segurando o arquivo) onde o caso diz "vivo", `deps.holders` só onde dito. Os testes podem apagar seus próprios diretórios temporários (a regra de nunca apagar é da ferramenta).

**Ida e volta**
1. Frio, ida e volta por subprocesso (`bun --no-env-file scripts/backup.ts backup` e depois `restore` para outro `<dataDir>`): sessões, runs terminais, journal, aprovações, histórico, grants e auditoria criados pelas APIs reais. Conteúdo de cada tabela (todas as linhas, ordenadas por chave) igual entre fonte e restaurado; `integrity_check` ok nos dois; `digest.key` com bytes iguais.
2. O restaurado abre nos stores reais: `new RuntimeStore(path)` e `new GrantStore(path)` sem erro e com as mesmas contagens. Um run deixado em `running` na fonte vira `unknown` na abertura (prova que a recuperação roda sobre dados restaurados, `src/runtime-store.ts:911`).
3. Backup frio não altera a fonte: SHA-256 de cada arquivo de `runtime-<mode>/` igual antes e depois; nenhuma entrada nova ali.
4. Manifesto: chaves exatas, `sha256`/`bytes` batem com os arquivos, `user_version` 6 e 1, `application_id` corretos, contagens iguais às da fonte.
5. Permissões: diretório do backup 0700; todos os arquivos 0600 e `nlink 1`, mesmo com `umask` 022 no processo pai.
6. Sem `grants.sqlite` nem `digest.key` (UI desligada): backup e restore funcionam; o manifesto lista só `runtime.sqlite`.

**Serviço vivo** (casos 7 e 9 adiados; os números não mudam)
7. **Adiado junto com `--live`** (§10): backup com escritor concorrente; o desenho do caso fica registrado lá.
8. Processo filho segurando `runtime.sqlite` → `service_running`; nenhuma entrada criada em `<dest>`.
9. **Adiado junto com `--live`** (§10): recusa por run ativo.
10. Sonda `null` (`deps.holders`) → `ownership_not_verifiable` em `backup` e em `restore`.
11. `restore` com processo filho segurando `runtime.sqlite` → `service_running`; `<dataDir>` byte a byte igual e sem staging.
12. Cerca: hook em `restore:swapped` roda `Bun.spawnSync` de um filho que faz `new RuntimeStore(path)` → o filho falha com `runtime_database_in_use`. Mesmo teste com hook em `backup:copied:runtime.sqlite`.

**Arquivo corrompido e manifesto adulterado** (todos recusados por `verify` e por `restore`; em `restore`, `<dataDir>` fica intacto)
13. Um byte trocado no meio de `runtime.sqlite` do backup → `manifest_mismatch`.
14. Banco do backup corrompido **e** manifesto com SHA/tamanho recalculados → `integrity_check_failed` (ou `manifest_mismatch` por contagem; o teste aceita só esses dois).
15. Manifesto com uma contagem alterada → `manifest_mismatch`.
16. Manifesto com chave extra, chave faltando, JSON inválido ou > 1 MiB → `manifest_invalid`.
17. Arquivo extra no diretório do backup, ou arquivo do manifesto ausente → `manifest_mismatch`.
18. Diretório `.partial-*` ou sem `manifest.json` → `backup_incomplete`.
19. Arquivo do backup 0644, ou diretório 0755, ou arquivo com `nlink 2` → `backup_unsafe`.
20. `grants.sqlite` na fonte com outro `application_id` → `unexpected_application_id`; `.partial-*` relatado.
21. Journal quente na fonte (filho abre transação grande com `cache_size=10` e leva `SIGKILL`) → `source_hot_journal`; SHA-256 do banco e do `-journal` iguais antes e depois.

**Destino e origem**
22. `<dest>` dentro de árvore com `.git` diretório (dois níveis acima) → `destination_in_git_tree`; idem com `.git` **arquivo**; `<dest>` fora → aceito.
23. `<dest>` com link simbólico em um componente → `symlink_path_denied`; `<dest>` com escrita de grupo → `destination_unsafe`; `<dest>` dentro de `<dataDir>` e o inverso → `destination_overlaps_source`; caminho relativo ou com `..` → `path_invalid`.
24. Entrada desconhecida em `runtime-<mode>/` → `unknown_entry`; `<dataDir>/auth-profiles-<mode>/registry.sqlite` presente → `uncovered_database`; `vm-audit.sqlite` sintético com `0x43564d41` → entra no manifesto.
25. `runtime-<mode>/` com modo 0755 → `runtime_dir_unsafe`; `runtime.sqlite` ausente → `runtime_database_missing`.

**Regras da ferramenta**
26. Texto de `src/backup.ts` e `scripts/backup.ts` sem nenhum dos padrões de remoção do §4.
27. CLI: sem argumento, subcomando desconhecido, opção repetida → saída 2 e `usage_invalid`; recusa → saída 1 e uma linha JSON; a saída nunca contém os bytes (hex ou base64) de `digest.key`.

**Interrupção da restauração**
28. Hook lança em `restore:staged` → `runtime-<mode>/` intacto (SHA-256 iguais), staging relatado; nova `restore` → `restore_leftover`.
29. Hook lança em `restore:moved_aside` → `runtime-<mode>/` ausente, `.pre-restore-*` com os bytes originais, staging completo; nova `restore` → `restore_leftover`.
30. `SIGKILL` real: subprocesso chama `restore` com hook que faz `process.kill(process.pid, "SIGKILL")` em `restore:staged` e, em outra execução, em `restore:moved_aside`; o estado em disco é o da tabela do §6.4 e nenhum byte original se perdeu.
31. `SIGKILL` real durante `backup` (hook em `backup:copied:runtime.sqlite`) → só `.partial-*` em `<dest>`, fonte intacta, `verify` recusa com `backup_incomplete`.
32. `.pre-restore-<stamp>` já existente (relógio fixo em `deps.now`) → `pre_restore_exists`, nada movido.
33. Duas restaurações seguidas com relógios diferentes → dois `.pre-restore-*`, ambos preservados.
34. `restore` num `<dataDir>` sem `runtime-<mode>/` → restaura; `pre_restore: null`.
35. `mode` do manifesto ≠ `--mode` → `mode_mismatch`.

`cross_device` e falta de espaço em disco não têm teste (exigiriam montar sistemas de arquivos); ficam ditos em §11.

---

## 10. Fora deste lote

| Item | Por quê | Onde |
|---|---|---|
| Atalho `./scripts/cockpit backup` | `scripts/cockpit` é intocável nesta onda | lote seguinte |
| Modo vivo (`--live`): com sonda não vazia, contar runs ativos (`ACTIVE_RUN_STATUSES`, `src/runtime-store.ts:151`; consulta de `src/e0-recovery.ts:297`), recusar `active_runs` se > 0, senão copiar e gravar `"service": "running"` no manifesto. Casos 7 (escritor em `journal` em transações de 10 linhas, `busy_timeout=5000`, contagem na cópia múltiplo de 10) e 9 | medido: `busy_timeout` 0 no serviço faz seus commits falharem durante a cópia (96 `SQLITE_BUSY` em 225 ms, 100 MB). **Precondição:** `busy_timeout` (ou WAL) nas conexões do serviço, `src/runtime-store.ts:339` e `src/grant-store.ts:67`, com teste próprio | lote seguinte (D2) |
| Checagem de versão de schema no `restore` | exige exportar `SCHEMA_VERSION` de `src/runtime-store.ts` | lote seguinte (hoje a partida do serviço recusa) |
| `registry.sqlite` de auth-profiles e o que fazer com `profiles/` | outra unidade de troca e regra de credenciais | emenda deste ADR, **precondição de integrar `feat/auth-profiles-p0` ligada** (senão todo backup passa a ser recusado com `uncovered_database`) |
| Troca atômica com `renameat2(RENAME_EXCHANGE)` | só via `bun:ffi`; o intervalo entre dois `rename` é de microssegundos e a falha não perde dados (§6.4) | só se acontecer |
| Agendador, retenção automática, criptografia, incremental, cópia para fora da máquina | nenhum risco concreto agora; retenção automática apagaria backups, contra a regra de nunca apagar; criptografia exige guarda de chave; o banco é pequeno [H] | não planejado |
| Assinatura do manifesto | quem escreve no diretório do backup forja backup e manifesto juntos; a proteção é o dono e 0700 | não planejado (§11) |
| Uso sobre os dados reais | ato do operador, depois de aprovar este ADR | HUM |

---

## 11. Hipóteses e riscos residuais

Hipóteses:
- **H1** O serviço roda com o uid do operador (`systemctl --user`, `src/service.ts:13`) [V hoje]; o desenho de release isolado (ADR-0011) pode mudar isso. Se mudar, a sonda não enxerga o serviço e a regra "diretório do uid atual" passa a recusar tudo: emendar este ADR junto com SEC-01b.
- **H2** Nenhum processo root mantém os bancos abertos (a sonda de um uid comum não vê descritores de root).
- **H3** `<dataDir>` e `<dest>` em sistema de arquivos local com travas POSIX e `rename` atômico (não NFS/FUSE); `runtime-<mode>/` não é ponto de montagem.
- **H4** O tempo de `VACUUM INTO` no disco do host é da mesma ordem do medido em tmpfs (225 ms/100 MB). `copy_ms` no manifesto mede o real.
- **H5** O tamanho dos bancos do operador é desconhecido (não foram abertos, por regra). `VACUUM INTO` escreve direto no arquivo, sem carregar o banco na RAM [I].

Riscos residuais:
- **R1** O backup exige o serviço parado; quem iniciá-lo durante o backup precisa iniciá-lo de novo depois (cerca, §3).
- **R2** Interrupção entre os dois `rename` deixa `runtime-<mode>` ausente; um serviço iniciado então cria um runtime vazio. Nada se perde; recuperação manual pelo runbook.
- **R3** A cerca só barra quem faz a checagem de `RuntimeStore`. Um processo que abra o banco sem ela (ex.: `sqlite3` na mão) depois da sonda não é impedido; se já estava aberto antes, a sonda o vê.
- **R4** Um backup pode estar fiel ao manifesto e ainda assim ser antigo ou do lugar errado: o manifesto traz `created_at` e `source_data_dir`, e o operador escolhe. Nada impede restaurar um backup velho de propósito.
- **R5** Repositório Git *bare* acima de `<dest>` não é detectado. Fora de árvore Git não quer dizer fora do alcance dos agentes (isso é ADR-0011).
- **R6** Sem teste para `cross_device` e disco cheio; nos dois casos a falha acontece antes da troca ou no staging, e o atual fica intacto [I].

---

## 12. Decisões do coordenador (2026-11-17)
- **D1 — aceito:** `digest.key` entra no backup (§1.2). **Registrado para o operador:** é um segredo (chave HMAC) copiado para o diretório de backup; o operador pode vetar antes do primeiro uso real. Sem ela, depois de uma restauração, reenvios antigos recebem `idempotency_key_conflict` (seguro, mas o estado muda).
- **D2 — decidido:** só modo frio nesta onda. `--live` adiado (§10), com a medição e a precondição. Casos 7 e 9 adiados sem renumerar; nenhum outro caso dependia de `--live` (o 12 usa a cerca, que existe no modo frio).
- **D3 — aceito:** `cockpit-<mode>.sqlite` fora (§1.1).
- **D4 — aceito:** `vm-audit.sqlite` e `autopilot.sqlite` pré-listados; a emenda para `registry.sqlite` é precondição de integrar `feat/auth-profiles-p0` ligada (§10).

---

## Emenda 1 (2026-11-17, DATA-01b, decidida pelo coordenador)

Resultado da revisão crítica da implementação. O corpo acima não foi reescrito; onde divergir, vale esta emenda.

- **A3 — sonda e cerca cobrem todo banco presente (§3, §5 passo 4, §6.2, §6.3 passos 3, 5 e 6).** Em vez de só `runtime.sqlite`, a ferramenta abre um descritor-cerca e roda a sonda em **cada banco da lista fechada presente** em `runtime-<mode>/` (`runtime.sqlite`, `grants.sqlite`, `vm-audit.sqlite`, `autopilot.sqlite`, nesta ordem), em `backup` e em `restore`, inclusive na repetição da sonda antes da troca. Um processo segurando só `grants.sqlite` dá `service_running`. No staging da restauração a cerca também cobre todos os bancos. **Corrige R3 de §11:** "se já estava aberto antes, a sonda o vê" vale agora para todos os bancos da lista, não só para `runtime.sqlite`. Continua valendo que só `RuntimeStore` faz a checagem da cerca na partida; `GrantStore` não.
- **A4 — fonte em WAL (§2, garantia 2).** "A fonte nunca é escrita" vale para o arquivo do banco e para o journal/`-wal`, que ficam byte a byte iguais. Numa fonte em modo WAL, o `-shm` pode ser criado ou modificado pela abertura mesmo com conexão somente leitura. Sem mudança de código. (O Cockpit hoje usa journal `delete`, §2; a fonte em WAL só aparece se alguém a converter.)
- **A7 — `runtime_dir_appeared` (§6.3 passo 7).** Também ocorre quando havia diretório atual: entre o `rename` do atual para `.pre-restore` e o `rename` do staging, um Cockpit pode criar `runtime-<mode>` com arquivos (a cerca acompanha o inode do atual para o `.pre-restore`, não impede a criação de um diretório novo). O segundo `rename` falha com `ENOTEMPTY`/`EEXIST`; o staging e o `.pre-restore` ficam, nada se perde.
- **A8 — falha de `fsync` depois do `rename` (§4, §8).** Se o `fsync` do diretório (ou o hook posterior) falhar **depois** que a publicação do backup (`backup` passo 10) ou a troca (`restore` passo 7) já aconteceu, a ferramenta não responde `*.refused`: devolve o relatório de sucesso com `"durability_unconfirmed": true`, a CLI imprime o evento de sucesso (`backup.done` / `restore.done`) com esse campo e **sai com código 1**, para quem lê não concluir que nada mudou. Não há código novo em §8.

### Emenda 1, complemento (segunda rodada de revisão e verificações do operador)

- **N1 — ordem no `restore` (§6.3 passos 5-7).** A segunda sonda deixou de ser "imediatamente antes da troca" no sentido literal porque a nova verificação do staging (abaixo) é demorada (`integrity_check` de todos os bancos). A ordem passou a ser: verificação do staging, **depois** a sonda de todos os bancos, depois a conferência de existência do destino, depois o primeiro `rename`. Entre a última sonda e o primeiro `rename` não há mais nenhuma operação além dessa conferência de existência. **Janela que sobra:** o intervalo entre a última sonda e o `rename`, de microssegundos (um Cockpit que partir nele já encontra as cercas abertas nos inodes e recusa com `runtime_database_in_use`, como em §3). Teste: "N1" em `tests/backup-restore.test.ts` (sequência registrada por `deps.holders` e `deps.hook`).
- **N2 — segunda verificação do staging.** Além da verificação do passo 5, o `restore` verifica o staging de novo (§6.1 passos 3-4) imediatamente antes das sondas finais, para que o que o hook `restore:staged` (ou qualquer outro processo) tenha deixado no staging seja o que é verificado antes de ser instalado. É um acréscimo ao §6.3; não muda os pontos de `hook`.
- **`rename` sobre destino existente (§5 passo 10, §6.3 passo 7).** `rename(2)` não impede sobrescrever. **Medido nesta sessão (Linux, tmpfs, teste "2a: what rename(2) does..."):** diretório sobre diretório **vazio** substitui o vazio e sai com sucesso; sobre diretório **não vazio** falha com `ENOTEMPTY`; diretório sobre **arquivo** falha com `ENOTDIR`. Por isso a ferramenta confere, imediatamente antes de **cada** `rename` (`.partial-*` para o backup final; `runtime-<modo>` para `.pre-restore-<stamp>`; staging para `runtime-<modo>`), que o destino não existe, de qualquer tipo, e recusa com o código do ADR (`destination_exists`, `pre_restore_exists`, `runtime_dir_appeared`). Entre a conferência e o `rename` resta uma corrida de microssegundos, e **o pior caso dela é substituir um diretório vazio, nunca dados** (destino não vazio ou arquivo: o `rename` falha e nada se perde). Testes "2a" nos três cenários (diretório vazio, não vazio, arquivo) para os três `rename`.
- **A8, complemento (§4, §8).** Além de `durability_unconfirmed: true`, o relatório e a linha da CLI trazem `"applied": true` e `"note": "the change is in place; durability was not confirmed; do not retry, verify"`, e a CLI sai com 1. Teste pela função `main(argv, deps)` exportada de `scripts/backup.ts` (sem variável de ambiente de teste na CLI).
- **O que a restauração não traz (§1).** O cache de descoberta `cockpit-<mode>.sqlite` (§1.1), o registro de perfis `auth-profiles-<mode>/registry.sqlite` e `profiles/` (o backup é recusado, §1.3), o token de acesso e `~/.config/engineering-cockpit/cockpit.env` (fora do diretório de dados). Teste de escopo: "ponto 4 — escopo da restauração" em `tests/backup-cli.test.ts`.

### Emenda 1, complemento 2 (terceira rodada de revisão)

- **R3-1 — falha entre os dois `rename` (§6.3 passo 7, §4).** Toda saída de falha do `restore` em que o primeiro `rename` (diretório atual para `.pre-restore-<stamp>`) já aconteceu e o segundo não traz `"applied": "partial"`, `pre_restore` e `staging_left` (caminhos) e uma `note` fixa: se `runtime-<mode>` não existe, que o diretório atual foi movido para `pre_restore`, que `runtime-<mode>` não existe agora, que nada foi perdido e que o próximo passo está na linha `moved_aside` da tabela de interrupção do runbook; se existe (criado por outro processo, inclusive o caso `runtime_dir_appeared`), a nota diz isso e aponta a linha `runtime_dir_appeared`. O evento continua sendo de falha (`restore.refused`, com o `code` original) e a saída é 1. **Regra geral:** nenhuma saída de falha depois de qualquer `rename` omite que algo mudou (falha depois do último `rename` é o caso `durability_unconfirmed`, acima; falha antes do primeiro `rename` não leva `applied`). Testes: "R3-1" em `tests/backup-restore.test.ts` (biblioteca) e `tests/backup-cli.test.ts` (por `main()`).
- **R3-2 — escopo dos testes (§9, regras de todos os casos).** Os testes só criam, escrevem ou removem sob o diretório temporário real (`realpath`), sem link simbólico em nenhum componente, fora de árvore Git (`.git` diretório ou arquivo em qualquer ancestral), fora de `/workspace` e do checkout e fora de qualquer `data/` de checkout; a validação roda **antes** de criar qualquer coisa (`safeTmpRoot()` em `tests/backup-support.ts`) e todo `rm` dos testes passa pela mesma guarda. Teste: `tests/backup-guard.test.ts` (subprocesso com `TMPDIR` em árvore Git falsa, em `data/` de checkout falso e em link para ele: falha antes de criar entrada).
