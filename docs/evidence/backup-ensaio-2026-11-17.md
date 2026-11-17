# Ensaio de ida e volta do backup (ADR-0010) — 2026-11-17

Tarefa DATA-01b. Rótulos: **[M]** medido nesta sessão. Bun 1.4.4, SQLite 3.53.4. Nenhum dado do operador: o diretório de dados foi criado pelas APIs reais (`RuntimeStore`, `GrantStore`) num diretório temporário novo (`/tmp/ck-backup-*`, fora de árvore Git), com bancos de 100 KiB e 16 KiB, apagado pelo teste ao fim. Nenhum conteúdo de linha, prompt ou chave aparece abaixo, só contagens por tabela.

## Como foi gerado
`CK_BACKUP_EVIDENCE=<arquivo.json> bun --no-env-file test tests/backup-cli.test.ts -t "caso 1:"` (1 teste, 40 asserções, passou). O teste roda a CLI como **subprocesso real** (`bun --no-env-file scripts/backup.ts ...`), cada filho recolhido com `await proc.exited`, e grava o log estruturado abaixo. As asserções do próprio teste comparam **todas as linhas de todas as tabelas** (ordenadas), `integrity_check` e os bytes de `digest.key`; este documento mostra só o resumo.

## Passos e saídas [M]
| # | Comando (resumo) | Saída |
| --- | --- | --- |
| 1 | `backup --data-dir <D>/data --mode host --dest <D>/dest` | exit 0, `backup.done`, `runtime.sqlite` 102400 B v6 (copy 3 ms), `grants.sqlite` 16384 B v1 (copy 1 ms), `digest.key` 32 B, `partial_left: null` |
| 2 | `verify --from <D>/dest/cockpit-backup-host-20261117T164939Z` | exit 0, `backup.verified`, `sqlite_version 3.53.4` |
| 3 | `restore --from <backup> --data-dir <D>/restored --mode host` (diretório de dados novo, vazio) | exit 0, `restore.done`, `pre_restore: null`, `staging_left: null` |
| 4 | muda o original (uma sessão a mais, por um processo filho) e `restore --from <backup> --data-dir <D>/data --mode host` | exit 0, `restore.done`, `pre_restore: <D>/data/runtime-host.pre-restore-20261117T164939Z` |

Diretório do backup: modo 0700. Linhas JSON completas: ver o teste; todas têm uma linha só e stderr vazio.

## Contagens por tabela e `integrity_check`
| Banco / tabela | Original | Restaurado (passo 3) | Original após a volta (passo 4) | Original alterado (guardado em `.pre-restore`) |
| --- | --- | --- | --- | --- |
| runtime: approvals | 1 | 1 | 1 | 1 |
| runtime: child_processes | 1 | 1 | 1 | 1 |
| runtime: journal | 14 | 14 | 14 | 15 |
| runtime: run_metrics | 1 | 1 | 1 | 1 |
| runtime: run_progress | 3 | 3 | 3 | 3 |
| runtime: runs | 3 | 3 | 3 | 3 |
| runtime: sessions | 2 | 2 | 2 | 3 |
| runtime: transcript_items | 2 | 2 | 2 | 2 |
| grants: grants | 1 | 1 | 1 | — |
| grants: grant_audit | 3 | 3 | 3 | — |
| `integrity_check` (todos) | `ok` | `ok` | `ok` | `ok` |

Também verificado pelo teste: conteúdo de todas as linhas igual entre original e restaurado (passo 3); `digest.key` com bytes iguais; o diretório alterado foi preservado com os mesmos SHA-256 que tinha antes da restauração (a ferramenta não apaga); depois da volta o original tem de novo 2 sessões.

## Outros ensaios com subprocesso real (nos testes, não repetidos aqui)
- Processo filho segurando `runtime.sqlite`: `backup` e `restore` recusados com `service_running` (casos 8 e 11).
- `SIGKILL` real durante `restore` (em `restore:staged` e em `restore:moved_aside`) e durante `backup`: estados em disco conforme o ADR §6.4, nenhum byte original perdido (casos 30 e 31). Os passos de recuperação do runbook foram executados nesses testes como **`mv -T` reais** (`Bun.spawn(["mv", "-T", ...])`, filho recolhido): sair do `restore_leftover` movendo o staging, voltar ao estado anterior, e concluir a restauração; o teste também mostra que `mv -T` do staging sobre um `runtime-<modo>` já existente e não vazio **falha** (código diferente de 0) sem mover nada.
- Journal quente deixado por escritor morto com `SIGKILL`: `source_hot_journal`, banco e journal com SHA-256 iguais antes e depois (caso 21).

## Limites [M]/[I]
Bancos de ~100 KiB: `copy_ms` de 1-3 ms não diz nada sobre o tempo nos bancos reais (hipótese H4/H5 do ADR segue aberta). Nada foi executado sobre dados do operador; isso é ato do operador.

## Nota da segunda rodada
Os passos de recuperação manual do runbook agora são três (`test ! -e`, `mv -T`, conferência) e o teste do caso 30 os executa como processos filhos reais (`Bun.spawn`), inclusive o caso "destino já existe e está vazio", em que o procedimento para no `test`. O ensaio de ida e volta acima não mudou.
