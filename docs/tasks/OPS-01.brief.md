# OPS-01 — Procedimento verificável da auditoria somente leitura no Arch

| | |
| --- | --- |
| Risco | R3 (roda no host do operador) |
| Modelo / effort | Sonnet / medium · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-000` · `task/OPS-01-hum01` · `/worktrees/ck-OPS-01` |
| Arquivos próprios | `docs/arch/hum-01.md`, `scripts/hum-01-collect.sh`, `tests/hum-01-collect.test.ts` (novos) |
| Teto de tokens | 250 mil (limite, não meta) |
| Revisão | Opus / high + delta |

## Objetivo
Um coletor que o operador roda **no host Arch** e que só lê, e o documento que torna isso verificável antes de rodar.

## Ler (só isto)
- `docs/architecture/MASTER-EXECUTION-PLAN.md` linhas 246-266 (HUM-01: os 8 passos e o que cada um responde).
- `docs/architecture/FIRST-WAVE.md` ficha OPS-01 (os 7 critérios de aceite; são o seu aceite).
- `src/f1-acceptance-real.ts` e `scripts/f1-acceptance.ts` só o necessário para saber o que `real-readonly` imprime.
- Referência dos passos 5 e 6 (ferramentas que só existem em branches): `git show feat/vm-manager:scripts/vm-cli-audit.ts`, `git show feat/auth-profiles-p0:tools/host/auth-audit.sh`.

## Fatos e restrições que o plano não traz
1. **[A] Já atestado pelo operador:** a unidade systemd usa o repositório compartilhado como `WorkingDirectory` e `ExecStart`; o serviço estava **inativo** na consulta. O passo 1 fica no coletor como confirmação barata, mas o coletor tem de funcionar com o serviço inativo: passo que precisa de processo vivo dá `NOT_VERIFIED`. Nunca iniciar o serviço.
2. **O checkout de instalação é o repositório compartilhado, em `develop`.** O procedimento não pode mudar a branch dele, nem criar worktree, nem escrever dentro dele. O operador extrai o coletor de um commit (`git show <sha>:scripts/hum-01-collect.sh`) para um diretório **fora** do repositório, confere o SHA-256 e roda dali, passando o caminho do repositório como argumento. Saída em diretório fora da árvore Git, modo 0700.
3. **Passos 5 e 6:** `tools/host/auth-audit.sh` e `vm-cli-audit` não existem na base. Escolha, e justifique no documento, entre (a) reimplementar no coletor o equivalente de host (preferido, se couber: `stat` dos arquivos de credencial, leitura dos launchers como texto com valores mascarados, `msb --version`, `msb --help`, `msb list`), ou (b) extrair a ferramenta de um SHA fixo (`e2f3a87`, `d375b55`) para diretório temporário fora do repositório. Nunca criar worktree no host. `auth-audit.sh` só nível 1.
4. Nenhum comando dentro de VM: nada de `msb exec`, `msb run`, `msb start/stop/remove`.
5. `shellcheck` não está instalado aqui: use `sh -n` e o teste estático. POSIX `sh` ou `bash`, declare qual.
6. O teste roda sem `msb` e sem `systemd` (esta VM não tem): é o caso do critério 5 (código 2, tudo `NOT_VERIFIED`).

## Testes
`bun --no-env-file test tests/hum-01-collect.test.ts`; typecheck; suíte completa uma vez no fim (execução pesada, com `flock`).

## Aceite
Os 7 critérios da ficha, cada um com o teste ou o comando que o prova, citados no handoff. O documento não afirma nada sobre o Arch além do que está marcado [A].
