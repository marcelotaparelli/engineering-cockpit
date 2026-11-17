# DATA-01b — handoff

**Estado:** pronto para nova revisão delta (revisão R3 aprovou; rodadas A1-A9 e N1/pontos 1-5 do operador feitas). EM HOLD antes do gate, por ordem do operador.

## O que foi feito
- `src/backup.ts` (novo): `backup`, `verifyBackup`, `restore`, `BackupError`. `scripts/backup.ts` (novo): CLI, agora com `export function main(argv, deps)` que devolve `{code, line}`. Nenhum arquivo existente de `src/` alterado; nenhum padrão de remoção; nenhum `prepare()`.
- Testes: `backup-verify` (13-19), `backup` (3, 4, 6, 8, 10, 12, 20-25), `backup-restore` (2, 10, 11, 12, 28, 29, 32-35), `backup-cli` (1, 5, 26, 27, 30, 31, ensaio). `tests/backup-support.ts` é arquivo novo de apoio (fora do glob do brief; decisão do coordenador).
- `docs/runbook.md` (seção no fim), `docs/evidence/backup-ensaio-2026-11-17.md`, ADR-0010 (só Emenda 1 e complemento, no fim).

## Rodada atual: ponto -> teste
1. Verificar o staging ANTES da última sonda; nada entre a sonda e o `rename` além da conferência de existência: `backup-restore` "N1" (sequência de `holders`/`hook`; staging adulterado é recusado sem sonda depois). Janela restante e N2 (segunda verificação do staging) na Emenda.
2a. Conferência de existência antes de CADA `rename`: `backup` "2a: final backup name..." e `backup-restore` três testes "2a" (pre-restore; runtime sem diretório atual; runtime na lacuna entre os dois `rename`), cada um com destino vazio / não vazio / arquivo. `rename(2)` medido: vazio substituído, não vazio `ENOTEMPTY`, arquivo `ENOTDIR` (teste "2a: what rename(2) does...").
2b/2c. Runbook com três passos (`test ! -e`, `mv -T`, conferência) e o que `mv -T` faz com destino vazio/não vazio/arquivo. `backup-cli` caso 30 (três testes) executa os três passos por `Bun.spawn` (`runbookMove`), inclusive "destino existe e está vazio" -> para no `test`; "runbook: what mv -T does..." documenta o comportamento.
3. `applied: true`, `durability_unconfirmed: true`, `note` fixa; CLI sai 1: `backup-cli` "ponto 3" por `main()` (backup e restore, controle sem falha). A falha injetada é um hook que lança depois do `rename`/troca, não um `fsync` real que falha. Runbook: seção "Se aparecer `durability_unconfirmed`".
4. `backup-cli` "ponto 4 — escopo da restauração" (CLI real; todas as 8+2 tabelas não vazias, linhas idênticas, `digest.key` byte a byte, run em voo -> `unknown`, aprovação pendente -> `expired/process_restarted`, `beginRun` com a mesma chave devolve `created:false`, concessões e auditoria). Lista do que NÃO volta: runbook e Emenda (token: não conferido no código).
5a. `guardTestPath` em `tests/backup-support.ts` (sob tmp, fora de Git, de `/workspace`, do checkout e de `data` de checkout), chamado por `makeRoot`, `makeDest`, `buildData` e `runCli`. 5b. `backup-cli` "ponto 5": `COCKPIT_DATA_DIR`/`COCKPIT_MODE` com isca -> `usage_invalid`, isca byte a byte igual, também com `--data-dir` explícito para outro lugar; o guarda recusa `/workspace/data`, `REPO/data` etc.
5c. `grep -nE "systemctl|msb|cockpit start|Bun\.serve|\.listen\(|8787|port:" tests/backup*.ts src/backup.ts scripts/backup.ts` -> nenhuma ocorrência (exit 1). Filhos criados pelos testes: só `bun`, `mv`, `test`, `sh`, todos com `await ... exited` (ou `spawnSync`).

## Comandos e resultado
- `bun --no-env-file test tests/backup`: 58 pass, 0 fail, 548 asserções (4 arquivos). Typecheck: limpo. Zumbis antes e depois: 1919 e 1919. `/tmp`: nenhum `ck-backup-*` sobrando.
- Gate `--task` rodado uma vez em 999d73b (versão original): PASS; zumbis 1749 -> 1829. Não repetido (ordem do coordenador).

## Interpretações do ADR (resumo; detalhes no histórico do git)
Códigos nomeados por mim onde o ADR não nomeia (`runtime_dir_unsafe` sem `runtime-<modo>`; `destination_unsafe` para dono/escrita de grupo de `<dest>`/`<dataDir>`); sidecars checados como arquivo regular; `restore` verifica o backup de origem inteiro antes do staging e o staging duas vezes; staging sem `manifest.json`; `application_id` conferido contra a lista fechada; erro do SQLite ao inspecionar -> `integrity_check_failed`; `partial_left`/`staging_left`/`detail`/`pre_restore` na recusa; sonda e cerca em todo banco presente (A3, na Emenda); `stamp` de 1 s. Bun: `prepare()` sem `finalize()` mantém o descritor após `close()`; fixtures são montados em processo filho.

## Não verificado / Bloqueios / Próxima ação
- Não verificado: nada sobre dados do operador; tempo de cópia em bancos reais; `cross_device`; disco cheio; `fsync` real falhando; modo vivo; o token fora do diretório de dados. Gate só vale para 999d73b.
- Bloqueios: nenhum (HOLD do gate é decisão do operador). Próxima: revisão delta e gate de integração pelo coordenador. Dúvidas: nenhuma.
- Medidas: `MemAvailable` início 2972 MiB; tokens não medidos.
