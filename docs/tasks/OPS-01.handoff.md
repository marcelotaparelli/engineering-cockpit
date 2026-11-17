# OPS-01 — handoff

**Estado:** pronto para revisão (Opus / high). Branch `task/OPS-01-hum01`.

## O que foi feito
- `scripts/hum-01-collect.sh` (POSIX sh): coletor somente leitura dos passos 1 a 8, `--print`, saída em diretório novo 0700 fora de árvore Git e fora do repositório, `status.tsv`, `REPORT.md`, `MANIFEST.sha256`.
- `docs/arch/hum-01.md`: procedimento do operador, SHA-256 do coletor, tabela de passos, decisões, limites.
- `tests/hum-01-collect.test.ts`: 15 testes (estáticos, `--print`, diretório de saída, fora do Arch, host Arch simulado).

## Critérios de aceite (FIRST-WAVE, ficha OPS-01) e prova
1. `--print`: teste "--print > lists commands and executes nothing" (log dos shims vazio, diretório não criado). [V]
2. Lista fechada e palavras proibidas: testes estáticos "no forbidden verb...", "every command given to the runner...", "redirections only target..."; execução com PATH contendo só shims da lista fechada. [V]
3. Credencial só recebe `stat`: teste "a credential path is only ever an argument of stat or find" + teste do host simulado (sentinela no conteúdo nunca aparece; nenhuma ferramenta além de `stat` recebe o caminho). [V]
4. Passos independentes, `NOT_VERIFIED`: testes "Arch-like host but no msb and no systemd", "no running VM", passos 2/3 sem opt-in. [V]
5. Nesta VM: código 2, passos 1 a 8 `NOT_VERIFIED`: testes "outside an Arch host" (os-release fictício e o real desta VM). [V]
6. Diretório com `MANIFEST.sha256`; sem valores: teste do host simulado (valores `NAME=` mascarados, sem sentinela). [V]
7. Documento com SHA do commit, SHA-256 e conferência: teste "document" compara o SHA-256 do script com o do documento. SHA do commit do coletor: `5fe0d9b` (o commit do documento não pode conter o próprio SHA). [V]

## Acréscimo do coordenador (ADR-0011)
Passos `h1` (COCKPIT_DATA_DIR + nomes das chaves + `stat` do token), `h3` (bun/msb: `stat` do arquivo e do `realpath`, `--version`), `h4` (`git -C $HOME rev-parse --is-inside-work-tree`), `h5` (origens de volumes dos launchers e menção a `.local`/`.config`). Todos cabem; `realpath` e `git` entraram na lista fechada (git só com esses argumentos, travado no teste). Visíveis no `--print` e documentados em `docs/arch/hum-01.md`. SHA-256 do coletor atual: `4f27912d89b9e3c8edfa230c1d986f3553040d4e350d61404dbb3b3406bee7af`. Limite: `git` lê a configuração global do usuário e pode recusar por `safe.directory`; nesse caso h4 é `NOT_VERIFIED`, não `false`.

## Comandos e resultado
- `sh -n scripts/hum-01-collect.sh`: ok. `bun --no-env-file test tests/hum-01-collect.test.ts`: 15 pass (3 execuções seguidas). `bun --no-env-file run typecheck`: ok.
- Suíte completa (com `flock`): 1ª execução 546 pass / 1 fail (ordem de `readdir` no meu teste; corrigido com `sort`); 2ª execução (antes do acréscimo): 547 pass / 0 fail. Após o acréscimo: 547 pass / 0 fail, typecheck ok.

## Não verificado
- Nada rodou em Arch real, nem com `msb` ou `systemd` reais. Formato real de `msb list --format json` e nomes reais de processos de VMM são hipóteses [H].
- `service doctor` e `f1-accept` (passos 2/3) só foram exercitados com `bun` de mentira. Que não escrevem no repositório é [I] (leitura de código); o coletor detecta escrita por `find -newer`.
- Mascaramento é heurístico.

## Decisões para o coordenador
1. Passos 2 e 3 ficam desligados por padrão (`--allow-token-format-read`): `service doctor` abre o arquivo de token local do Cockpit para validar formato (`src/service.ts:357`), o que fere "credencial só recebe stat". Se o operador aceitar essa leitura (conteúdo não exibido), basta o flag.
2. Passos 5/6: reimplementados no coletor (opção a), sem extrair `vm-cli-audit` nem `auth-audit.sh`; cobertura de A3/A4 é só a parte de host.
3. `scripts/cockpit` não é usado: ele faz `mkdir -p .cache/tmp` dentro do repositório compartilhado.
4. Ganchos de teste por variável de ambiente: `HUM01_OS_RELEASE`, `HUM01_PROC`.

## Próxima ação
Revisão Opus; integração em `integration/next`; só então o operador roda HUM-01.

MemAvailable: início 3260 MiB, fim 2809 MiB. Duração aproximada: 1 h.
