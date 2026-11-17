# OPS-01 — handoff (rodada 3: coletor mínimo, com os 5 baixos da revisão delta)

**Estado:** pronto para revisão do diff. Branch `task/OPS-01-hum01`. Coletor fixado em `fd6296e`; SHA-256 `24e000fbf72c1dbd9084b9f40e3167be3fc5e8d37e7d6386460f9fcb5c812a87`; 512 linhas na rodada 2 → 479 no coletor mínimo (`88524f9`) → 502 com as correções.

## O que foi feito
- `scripts/hum-01-collect.sh` reescrito: não executa nada de árvore Git (ferramenta localizada por `command -v` + `realpath`; sob `.git` não é usada); executor único `x`; saída só contagens, vocabulário fechado e caminhos validados; saída bruta só em variáveis `R_*`, nunca gravadas.
- `tests/hum-01-collect.test.ts` reescrito: verificador estático novo (tokenizador com `case … ;;`, funções, `$((…))`; `x` fixado; listas fechadas de argumentos; variáveis declaradas; rastreio de variável com caminho de credencial; regra de `R_*`); mutações; vazamentos; guardas; modo de teste; `dash` e `bash` como `sh`.
- `docs/arch/hum-01.md` reescrito: procedimento, o que sai, lista fechada, alcance do verificador, "Fora deste coletor", perda de cobertura.

## Decisões 1-9 e o teste que prova (`tests/hum-01-collect.test.ts`)
1. Nada do repositório: "decision 1: a tool inside a Git tree is never executed" e "a realpath that is a link…"; `bun` só como nome em h3 ("bun appears…"). Passos 2/3, opção, hash, `--repo` saíram (`--repo` dá 64 em "guards").
2. Launchers: só `stat` + 15 contagens: teste principal (linha exata; nada plantado sai) e link físico (`not_read=hard_link`, só `stat` no log de chamadas).
3. `msb list` sem nomes: contagem por estado; JSON compacto/aninhado não contado ("msb list as compact or nested JSON…"). Passo 8: `ps -eo rss=,comm=` com vocabulário de VMM (teste principal).
4. `cockpit.env`: "cockpit.env: quoted, spaced or multi-line…" (5 casos) e "…symbolic or hard link is not read".
5. `ExecStart` só `path=`: `step1-unit.txt` exato no teste principal (`PLANT-EXEC` ausente).
6. Lista fechada: "the static check finds nothing", "no sed, awk, sort, find…". Fora da lista do brief só embutidos: `cd` (`cd -P` resolve o diretório do `realpath` sem executar nada; `cd` na saída para o manifesto relativo), `set -f/+f`, `umask`, `continue/break`. Sem `timeout`.
7. Verificador: 11 + 10 testes "round N mutation is rejected" (cada um reprova pelo motivo certo, conferido com `DEBUG_MUT=1`), "the 21 mutations… are all there", "more mutations" (+16). Alcance descrito com honestidade no documento.
8. Modo de teste: `mode=TEST` na 1ª linha de cada arquivo, inclusive `status.tsv`; exit 3 numa execução limpa (teste principal, nas duas shells).
9. `--print` (nada executa; globs de credencial não expandidos), uid 0, saída fora de Git com caminho resolvido, `..`, manifesto que confere com `sha256sum --check`, código 2 nesta VM: "--print…", "guards", "criterion 5" (3 testes).

## Revisão delta (5 baixos) e teste que cobre
1. Verificador: aspas removidas antes de `CRED_RE`; variáveis protegidas só no bloco e nas atribuições/laços enumerados; `put` só literal; chamadas de validador enumeradas com contagem → 10 testes "review 3 mutation is rejected". O argumento de `ok` não pode vir só de variável sem saída bruta (o validador existe para isso); a regra adotada é a lista exata de chamadas.
2. `unset -f` de `command`, `printf`, `cd`, `umask` e das ferramentas no início; `command -V` recusa função/alias (64); documento manda `env -i` e explica o `PATH` e o `XDG_RUNTIME_DIR` → "finding 2 (review 3)" (bash como `sh`, `BASH_FUNC_msb%%`/`grep`/`command`: nada executa, exit 3).
3. Linha com número ímpar de `"` ou `'` → `value_format=unrecognised` → 2 casos novos em "cockpit.env: quoted…"; limite do valor em forma de caminho no documento.
4. Frase do `mode=TEST` exclui o manifesto (documento).
5. Diretório de launchers comparado por `realpath` com `<realpath de HOME>/<dir>` → "finding 5 (review 3)".

## Comandos executados e resultado
- `sh -n scripts/hum-01-collect.sh` → 0; `bash --posix -n` → 0 (dentro do teste).
- `bun --no-env-file test tests/hum-01-collect.test.ts` → 55 pass, 0 fail (era 43 antes da revisão delta).
- `bun --no-env-file run typecheck` → exit 0.
- Suíte completa (uma vez, sob `flock`): resultado na seção seguinte.

## Suíte completa (antes da revisão delta; não repetida, por decisão do coordenador)
`flock /worktrees/.ck-gate.lock bun --no-env-file test` no commit `e364e86` (o mesmo código e documento do commit final; só este handoff mudou depois): **575 pass, 0 fail**, 54 arquivos, 158 s, exit 0. Log: scratchpad `ops01-r3/full-suite.log`.

## O que a auditoria deixa de responder
Saúde pelo `doctor` e aceite real da F1 (ato separado do operador); nomes de variável, de flag, origens de volume e nomes de arquivo dos launchers (H5 parcial: só contagens de `.local/share`, `.local/state`, `.config`); nomes de VM e de subcomando do `msb`; contagens se `msb list` for JSON; caminho das credenciais em `~/sandboxes/agent`; nomes das outras chaves do `cockpit.env`; unidades do `systemd-cgls`; pid e tempo de vida dos VMM.

## Não verificado
- Arch, `msb` e `systemd` reais; formato real de `msb list` e de `systemctl show` e nomes de VMM são [H].
- Execução como usuário não root no modo normal (só a recusa de uid 0).
- Que `git rev-parse --is-inside-work-tree` não execute nada configurado no repositório de `HOME` [I]; troca de ferramenta entre a localização e a execução [I].

## Bloqueios
Nenhum.

## Próxima ação
Revisão do diff `8c49bcf..HEAD`.

## Dúvidas
Sem `timeout` (não está na lista do brief): um `msb` travado trava o coletor; documentado. O coordenador pode querer reavaliar.

## Medidas
- `MemAvailable` no início: 2886 MiB · no fim: 2985 MiB.
- Tokens medidos: não medido.
- Duração aproximada: 25 min.
