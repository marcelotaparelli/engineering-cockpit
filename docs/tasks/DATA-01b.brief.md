# DATA-01b — Implementação de backup e restauração (ADR-0010), com ensaio

| | |
| --- | --- |
| Risco | R3 (dados do operador) |
| Modelo / effort | Sonnet / high · sessão nova |
| Contexto | sem `/compact` no meio de um passo. Se o contexto ficar longo, pare **num marco verde commitado** com o handoff atualizado: uma sessão nova continua dali (é o equivalente permitido de `/compact`) |
| Base / branch / worktree | `int/ok-010` (depois de FND-03) · `task/DATA-01b-backup` · `/worktrees/ck-DATA-01b` |
| Arquivos próprios | `src/backup.ts`, `scripts/backup.ts`, `tests/backup*.test.ts` (novos); `docs/runbook.md` (**só** uma seção nova no fim); `docs/evidence/backup-ensaio-2026-11-17.md` (novo) |
| Teto de tokens | 600 mil (limite, não meta) |
| Revisão | Opus / high + rodada adversarial (três hipóteses de perda de dados tentadas com teste) + delta |

## Objetivo
A ferramenta de backup e restauração descrita no ADR-0010, exatamente como ele a descreve, com os casos de teste dele e um ensaio de ida e volta em processo real. É a precondição de qualquer mudança de schema ou de local dos dados.

## A especificação é o ADR
`docs/adr-0010-backup-restauracao.md`. Você **não decide** nada que ele já decidiu: interface (§4), passos de `backup` (§5), manifesto (§5.1), `verify` e `restore` (§6), local e permissões (§7), códigos de recusa (§8), casos de teste (§9; os casos 7 e 9 estão adiados e não são implementados). Só modo frio: não existe `--live`. Se o ADR estiver errado, ambíguo ou impossível de cumprir num ponto, **pare nesse ponto**, registre no handoff com `arquivo:linha` do ADR e a evidência, e siga com o resto; não invente a decisão.

## Ler (só isto)
- `CLAUDE.md`; `docs/tasks/wave-1/COMMON.md` (ambiente).
- `docs/adr-0010-backup-restauracao.md` inteiro.
- No código, só o que o ADR cita por `arquivo:linha`, à medida que precisar: `src/runtime-store.ts:285-346` (`procDatabaseHolders`, importada e não alterada), `src/model.ts:11-15` (`SafeError`, `safeCode`), `src/paths.ts:6-18` (`assertNoSymlinks`), os trechos de `src/grant-store.ts` e `src/execution.ts` que definem as regras de dono, modo e `nlink`.
- `docs/runbook.md`: só o índice e o fim, para saber onde a seção nova entra.

## Restrições
1. **Só arquivos novos em `src/`, `scripts/` e `tests/`.** Não toca `src/runtime-store.ts`, `src/index.ts`, `src/config.ts`, `scripts/cockpit`, `package.json`. Invocação nesta onda: `bun --no-env-file scripts/backup.ts`.
2. **Nenhum dado do operador.** Nunca abra, liste ou copie `data/` de nenhum checkout, nem `/workspace`. Todos os bancos dos testes são criados pelos próprios testes, em diretório temporário novo, fora de árvore Git, **menores que 5 MB cada** (`/tmp` aqui é tmpfs e tem menos de 200 MB livres; um teste que o encha derruba os outros agentes). Cada teste apaga o que criou.
3. **A ferramenta nunca apaga:** `src/backup.ts` e `scripts/backup.ts` sem nenhuma chamada de remoção (ADR §4; o caso 26 confere o texto).
4. Sem dependência nova. Sem rede. Sem `msb`, sem `systemctl`, sem iniciar o Cockpit em porta nenhuma.
5. **Execução pesada:** rode arquivos de teste individuais à vontade (`bun --no-env-file test tests/backup…`). O gate completo roda **uma vez**, no fim, com `scripts/gate.sh --task` (ele faz a fila sozinho). Nesta VM cada gate deixa cerca de 70 processos zumbis e a tabela de processos é finita (`pid_max` 4096): não repita o gate sem necessidade, e nunca até passar.
6. Testes com processo filho (`SIGKILL` real, processo segurando o banco): cada teste recolhe os filhos que criou (`await proc.exited`), para não deixar zumbi.

## Ordem sugerida, com commit `wip:` a cada marco verde
1. `verifyBackup` e o manifesto, com os casos 13 a 19.
2. `backup` frio, com os casos 1 a 6, 8, 10, 20 a 25.
3. `restore`, com os casos 11, 12, 28 a 35.
4. CLI e regras da ferramenta (casos 26, 27); caso 21 e os de `SIGKILL` (30, 31).
5. Ensaio: ida e volta por subprocesso real da CLI sobre um diretório de dados criado pelas APIs reais (`RuntimeStore`, `GrantStore`), com contagens por tabela e `PRAGMA integrity_check` antes e depois, registrado em `docs/evidence/backup-ensaio-2026-11-17.md` (comandos, saídas JSON, contagens; sem conteúdo de linha).
6. Seção do runbook: como fazer backup, como verificar, como restaurar, o que fazer em cada linha da tabela de interrupção do ADR §6.4 (com o `mv` exato), e o aviso de que usar sobre os dados reais é ato do operador depois de aprovar o ADR.

## Aceite
- Cada caso do ADR §9 (menos 7 e 9) tem um teste com o número do caso no nome; a lista de casos e o teste de cada um vão no handoff.
- Ida e volta em processo real com contagens e `integrity_check` iguais; backup com processo segurando o banco é recusado; arquivo corrompido e manifesto adulterado são recusados; restauração com o serviço vivo é recusada; destino dentro de árvore Git é recusado.
- Typecheck limpo; `scripts/gate.sh --task` verde uma vez, com o resultado no handoff.
- O handoff lista todo ponto em que o ADR precisou de interpretação.

## Parar e escalar
Segunda falha pela mesma causa; qualquer necessidade de tocar arquivo existente de `src/`; qualquer teste que só passe com espera arbitrária (`sleep`) em concorrência: pare com a evidência (vai para Opus).
