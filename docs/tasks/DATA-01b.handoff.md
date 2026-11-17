# DATA-01b — handoff

**Estado:** pronto para delta da revisão (correções A1-A9 feitas; revisão R3 aprovou com correções).

## O que foi feito
- `src/backup.ts` (novo): `backup`, `verifyBackup`, `restore`, `BackupError` (SafeError com `detail`, `partial_left`, `staging_left`, `pre_restore`). Sem nenhum padrão de remoção. Nenhum arquivo existente de `src/` foi alterado.
- `scripts/backup.ts` (novo): CLI do ADR §4 (uma linha JSON, saída 0/1/2, `process.umask(0o077)`).
- Testes: `tests/backup-verify.test.ts` (13-19), `backup.test.ts` (3, 4, 6, 8, 10, 12, 20-25), `backup-restore.test.ts` (2, 10, 11, 12, 28, 29, 32-35), `backup-cli.test.ts` (1, 5, 26, 27, 30, 31 e o ensaio). `tests/backup-support.ts` é arquivo novo de apoio (não casa com o glob `tests/backup*.test.ts` do brief; o coordenador decide se o G0 o aceita).
- `docs/runbook.md`: seção nova no fim. `docs/evidence/backup-ensaio-2026-11-17.md`: ensaio.

## Comandos e resultado
- `bun --no-env-file test tests/backup`: ver resposta final (rodada de correções). Gate `--task` abaixo é da versão original (999d73b); não foi repetido (ordem do coordenador).
- `scripts/gate.sh --task` (uma vez, commit 999d73b): PASS (exit 0): typecheck, suite, e4-drill, visual-check, brand-visual-check, f1-visual-check, f1-browser-acceptance PASS; `artifact` IGNORED(FAIL) (modo task). 282 s. Zumbis (`ps -eo stat | grep -c '^Z'`): antes 1749, depois 1829 (+80); ratio 0,447 de `pid_max`. MemAvailable início 2910, mínimo 2226, fim 2993 MiB.
- Zumbis antes e depois dos testes de backup: 1749 e 1749 (todo filho é recolhido).

## Interpretações do ADR (nenhuma impossibilidade encontrada)
1. §5.3: `runtime-<modo>` ausente (ou `<dataDir>` não diretório) em `backup` -> `runtime_dir_unsafe` (leitura literal de "existe, é diretório (senão runtime_dir_unsafe)").
2. §5.2/§6.3.1: `<dest>`/`<dataDir>` inexistente, não diretório, de outro dono ou com escrita de grupo -> `destination_unsafe` (o ADR não nomeia o código do dono).
3. §5.3: sidecars `-journal/-wal/-shm` passam pela mesma checagem (regular, nlink 1, dono) -> `runtime_dir_unsafe`. Não está no ADR; evita seguir link simbólico.
4. §5.3: `unknown_entry` é checado antes de `runtime_database_missing`. Nome do arquivo vai em `detail`.
5. §6.3 passo 4: `restore` verifica o backup de origem inteiro (§6.1 passos 1-4) antes de criar o staging, e de novo a cópia do staging (§6.3 passo 5). Assim backup corrompido deixa `<dataDir>` sem staging. O `pre_restore_exists` também é checado antes do staging (e de novo no passo 6).
6. §6.1 passo 3 aplicado ao staging: entradas = nomes do manifesto, sem `manifest.json` (ele não vai para `runtime-<modo>`, senão o próximo backup o chamaria de `unknown_entry`).
7. `application_id` de cada arquivo conferido também contra a lista fechada (`unexpected_application_id`), além do manifesto. Erro do SQLite ao abrir/inspecionar cópia -> `integrity_check_failed`; `SQLITE_NOTADB/CORRUPT` na fonte -> `integrity_check_failed`.
8. Relatórios: `partial_left` só em `BackupReport`, `staging_left` só em `RestoreReport`; `VerifyReport` sem eles. Recusa carrega os campos extras `detail`, `partial_left`, `staging_left`, `pre_restore` (só caminhos e nomes). Qualquer erro não-SafeError (inclusive do hook) vira `internal_error` com esses campos.
9. Caminho: aceito se absoluto e sem `..`; é normalizado com `resolve` (barra final e `.` aceitos). Ordem dos `files` do manifesto não é exigida na leitura.
10. `stamp` tem resolução de 1 s: dois backups no mesmo segundo -> `destination_exists`.
11. Mecanismo do Bun (corrigido na revisão): `prepare()` sem `finalize()` mantém a conexão (e o descritor) aberta mesmo depois de `Database.close()`; `query()` é liberada pelo `close()`. Era o `VACUUM INTO` da própria ferramenta (A1, corrigido com `db.run`) e os `prepare()` dos stores reais; por isso os fixtures dos testes são construídos num processo filho curto.

## Rodada de correções (A1-A9) e teste que cobre
- A1 `VACUUM INTO` via `db.run`; sem `prepare()` em `src/backup.ts`: `backup.test` "A1: after backup() returns..." (falhava antes da correção, passa depois) e "caso 12 (backup side, A1)" com hook em `backup:partial_created`.
- A2 runbook com `mv -T`, conferência do destino e `runtime_dir_appeared`; evidência corrigida: `backup-cli.test` casos 30 usam `mv -T` reais (`Bun.spawn`), inclusive `mv -T` sobre `runtime-host` existente que falha.
- A3 sonda/cerca em todo banco presente: `backup.test` "A3" e `backup-restore.test` "A3" (processo segurando só `grants.sqlite`).
- A4/A7/A8 (texto): Emenda 1 no fim do ADR. A5 `backup.test` "caso 6 (A5)" agora restaura. A6 `backup-restore.test` dois testes "A6".
- A8 código: `durability_unconfirmed` + CLI sai 1. Teste: `backup.test`/`backup-restore.test` "A8" com hook que lança depois do rename/troca. NÃO injetei falha real de `fsync` e o código de saída 1 da CLI neste caso não tem teste (só leitura de código).
- Acréscimo meu, fora da lista: `restore` verifica o staging uma segunda vez logo antes da troca (necessário para o teste A6 de staging adulterado, pois o hook `restore:staged` roda depois da primeira verificação).
- A9: chave `restored` (e `source_counts_before_backup`) no JSON do ensaio.

## Não verificado
- Nada foi executado sobre dados do operador (regra). Tempo de cópia em bancos reais; `cross_device` e disco cheio (sem teste, conforme ADR §9); modo vivo (adiado). Resultado do gate vale para o commit 999d73b; este handoff é commit posterior, só docs.

## Bloqueios
Nenhum.

## Próxima ação
Revisão R3 (Opus/high + adversarial com três hipóteses de perda de dados + delta). Decidir se `tests/backup-support.ts` e o `leftover-*` do runbook estão ok.

## Dúvidas
Nenhuma.

## Medidas
- `MemAvailable` início: 2972 MiB · fim do gate: 2993 MiB. Tokens: não medido. Duração: ~2 h.
