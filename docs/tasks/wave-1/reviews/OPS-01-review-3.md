# OPS-01 — revisões de segurança independentes, rodadas 3 e 4 (coletor mínimo)

**Revisor:** Opus / high, o mesmo das rodadas 1 e 2 · **Autor da rodada 3:** Opus / high, sessão nova (escalonamento: segunda falha pela mesma causa), com escopo reduzido pelo coordenador ([OPS-01.round3.brief.md](../../OPS-01.round3.brief.md))
**Commits revisados:** `8c49bcf` (rodada 3; coletor `64c221fd…dd8b7`) e `ca290f8` (rodada 4, só o diff; coletor fixado em `fd6296e`, SHA-256 `24e000fbf72c1dbd9084b9f40e3167be3fc5e8d37e7d6386460f9fcb5c812a87`, 502 linhas)
**Veredito final:** **aprovado**, sem achado alto nem médio aberto.

## O que mudou de desenho na rodada 3
O coletor não executa nenhum código nem binário de dentro de árvore Git; saíram `service doctor`, `f1-accept real-readonly`, a conferência de manifesto e o Bun. Launchers: só `stat` e contagens de padrões fixos. `msb list`: só contagem por estado de vocabulário fechado. `cockpit.env`: só `COCKPIT_DATA_DIR` validado e a contagem das demais chaves. `ExecStart`: só o caminho do executável. Modo de teste marcado em todo arquivo de saída e com código de saída próprio (3).

## Achados da rodada 2 [M]
N1 (`bunfig.toml`) e N2 (Bun do repositório): fechados por construção; `msb` falso dentro de árvore Git, pelo `PATH` ou por link, é recusado sem executar. N3 (extração captura valores): fechado; nenhum de 50 valores plantados sai. N4 (verificador): ver rodada 3, achado 1. N5 (modo de teste), N6 (corrida, restrita à troca de ferramenta, declarada) e N7: fechados.

## Achados da rodada 3 e estado na rodada 4

| # | Severidade | Achado | Estado |
| --- | --- | --- | --- |
| 1 | baixa | Verificador estático: dez mutações novas passavam; o documento afirmava cobertura que não tinha | fechado no que se propõe [M]: as dez reprovam; cada chamada do validador é conferida contra lista exata. Resta: os **corpos** das funções `ok`, `in_git_tree` e `usable` não são fixados (editá-los faz valor sair ou `msb` de dentro de árvore Git rodar e passa no verificador). Não afeta o script fixado pelo SHA-256 |
| 2 | baixa | Funções exportadas do bash vencem a conferência de localização | fechado [M] para as ferramentas; o procedimento roda com `env -i`. Resíduos fechados pelo `env -i`: `[`/`test` fora do `unset -f`; `SHELLOPTS=xtrace` herdado imprime valores brutos no terminal (nada em arquivo) |
| 3 | baixa | `COCKPIT_DATA_DIR` dentro do valor multilinha de outra chave saía | fechado [M]; efeito colateral: apóstrofo em comentário esconde o valor (falso negativo, não vazamento) |
| 4 | baixa | Documento dizia que todo arquivo começa com a marca de teste | fechado |
| 5 | baixa | Link acima do diretório de launchers não era detectado | fechado [M] |

Regressão [M]: nenhum valor plantado sai; `--print` não executa nada; códigos 3 (teste limpo), 2 (esta VM), 64 (uid 0); teste do coletor 55/55; typecheck limpo.

## Ficam para a onda seguinte (OPS-01b, baixos)
`set +xv` na primeira linha do coletor; `[` e `test` no `unset -f` e na conferência; fixar o texto de `ok`, `in_git_tree` e `usable` no verificador, como já é feito com `x()`. Não foram aplicados agora porque mudariam o SHA-256 e exigiriam nova revisão, e os dois primeiros já estão cobertos pelo `env -i` do procedimento.

## Não verificado
Arch, `msb` e `systemd` reais; formato real de `msb list` e de `systemctl show`; nomes dos processos de VMM; execução fora do modo de teste com usuário não root; que `systemctl --user` funcione sob `env -i` só com `HOME`, `XDG_RUNTIME_DIR` e `PATH` [I] (se não funcionar, o passo dá `NOT_VERIFIED`).
