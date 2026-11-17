# OPS-01, rodada 3 — coletor mínimo (escalonamento)

| | |
| --- | --- |
| Por que existe | Duas rodadas de revisão Opus acharam altos na mesma tarefa, e o achado 1 (valores que vazam pela extração) voltou como N3: segunda falha pela mesma causa. Regra do plano: sessão nova, modelo acima, com handoff |
| Risco | R3 (roda no host do operador) |
| Modelo / effort | **Opus / high** · sessão nova · sem `/compact` |
| Branch / worktree | a mesma: `task/OPS-01-hum01` · `/worktrees/ck-OPS-01` (commits novos por cima de `1229372`; a sessão anterior encerrou) |
| Arquivos próprios | `scripts/hum-01-collect.sh`, `tests/hum-01-collect.test.ts`, `docs/arch/hum-01.md`, `docs/tasks/OPS-01.handoff.md` |
| Teto de tokens | 250 mil (limite, não meta) |
| Revisão | Opus / high (o revisor das rodadas 1 e 2), delta |

## Objetivo
Um coletor **menor**, que não tenha o que as duas revisões acharam, em vez de mais uma camada de correções. O operador autorizou auditoria somente leitura, só no host, sem reiniciar serviços, sem operar VMs e sem acessar conteúdo de credenciais.

## Ler (só isto)
- `CLAUDE.md` e `docs/tasks/wave-1/COMMON.md` (regras e ambiente).
- `docs/tasks/OPS-01.brief.md` (o brief original e os 7 critérios da ficha, que continuam valendo).
- `/worktrees/ck-integration/docs/tasks/wave-1/reviews/OPS-01-review-1.md` e `OPS-01-review-2.md` (os achados, com cenário e sonda).
- `docs/tasks/OPS-01.handoff.md` e o estado atual dos três arquivos no seu worktree.

## Decisões do coordenador (obrigatórias; reduzem o escopo)
1. **O coletor não executa nenhum código nem binário do repositório. Nunca.** Saem os passos 2 e 3 (`service doctor`, `f1-accept real-readonly`), a opção que os ligava, `--manifest-sha256`, a busca de Bun e tudo que existia por causa deles. Com isso desaparecem N1, N2, N6 e N7 e os achados 5 e 7. O documento ganha uma seção curta "Fora deste coletor": o aceite real somente leitura da F1 é ato separado do operador, com o que ele executa (código do checkout de instalação, que é a árvore que as VMs de desenvolvimento alcançam; lê o formato do token; consulta o journal; faz GETs no loopback) e a conferência prévia que o próprio operador pode fazer com `sha256sum`. O coletor não o chama.
2. **Launchers: nenhum texto de launcher vai para a saída.** Para cada launcher (arquivo regular, não link simbólico, um só nome de arquivo, dentro do diretório esperado): `stat` e **contagens** de padrões fixos (`grep -c -F` ou `-c -E` com padrão constante): quantas linhas citam `msb run`, `msb exec`, `msb start`, `msb stop`, `msb remove`, `msb create`; quantas têm `--volume`, ` -v `, `--mount`; quantas têm `--env`, ` -e `; e, para a pergunta do ADR-0011, quantas citam `.local/share`, `.local/state`, `.config`. Só números. Nomes de variável e origens de volume **não** são extraídos (era por aí que os valores saíam).
3. **`msb list`: sem nomes.** Sai o número de VMs e, para os campos de estado, só valores de um vocabulário fechado que você define (por exemplo `running`, `stopped`, `created`, `paused`, `exited`, `error`) com a contagem de cada um, mais a contagem de "outros valores", sem imprimi-los. O passo de recursos por VM usa contagem e RSS por processo de VMM, sem nome de VM e sem argumentos.
4. **`cockpit.env`:** só se a chave `COCKPIT_DATA_DIR` existe e, se existir, o valor quando ele for um caminho absoluto de uma linha com caracteres de caminho (`[A-Za-z0-9._/@+-]`, sem espaço); senão "presente, formato não reconhecido". Das demais chaves, só a **contagem**. Nenhum nome de chave.
5. **`systemctl show`:** só as propriedades pedidas; de `ExecStart`, só o caminho do executável (primeiro campo `path=`), sem argumentos.
6. **Lista de ferramentas fechada e curta.** Use o mínimo: `systemctl --user show`, `stat`, `grep` (só `-c`, `-F`, `-E`, `-q`, com padrão constante), `cut`, `wc`, `cat` (só de `/proc/meminfo`, `/proc/pressure/*`, `/etc/os-release`), `ps`, `nproc`, `command -v`, `realpath`, `git -C "$HOME" rev-parse --is-inside-work-tree`, `msb --version`, `msb --help`, `msb list`, `sha256sum`, `date`, `id`, `mkdir`, `printf`, `test`/`[`. **Sem** `sed`, `awk`, `sort`, `find`, `xargs`, `eval`, `.`/`source`, `sh -c`, `tee`, `env`, `export` de variável que não seja a do modo de teste, função que execute `"$@"` exceto o único executor `x`. Se precisar de algo fora da lista, justifique no handoff e inclua no verificador.
7. **Verificador estático à altura do script menor:** toda linha executável é examinada (inclusive dentro de `case … ;;`, `if`, `for`, `$(…)`); primeira palavra da lista fechada; argumentos por lista fechada para cada ferramenta; atribuições só a variáveis declaradas num bloco inicial; nenhum redirecionamento fora de `"$OUT/…"` e nenhum com `..`; nenhuma variável como primeira palavra; nenhum caminho de credencial como argumento de algo que não seja `stat`, nem por variável intermediária. As 11 mutações da rodada 1 e as 10 da rodada 2 viram testes de regressão: todas têm de reprovar. Diga no documento, com honestidade, que o verificador reduz o risco de uma edição futura e que o controle real é o SHA-256 conferido pelo operador mais a revisão.
8. **Modo de teste visível em todo artefato:** além do cabeçalho, uma linha `mode=TEST` em `status.tsv` e código de saída próprio para execução em modo de teste que terminaria "limpa" (não pode ser confundida com leitura real).
9. Mantêm-se: `--print` (agora mostra tudo, porque não há mais nada por baixo), recusa de uid 0 fora do modo de teste, diretório de saída fora de árvore Git com caminhos resolvidos, `MANIFEST.sha256` cobrindo tudo, cada passo independente, `NOT_VERIFIED` em pré-requisito ausente ou comando que falha, código 2 nesta VM.

## Testes
- Os casos de vazamento das duas rodadas (todos os formatos plantados, o link simbólico, o JSON compacto e o aninhado, `ExecStart` com `--token`, `cockpit.env` multilinha): nenhum valor plantado em nenhum arquivo de saída nem na saída padrão. Acrescente um caso com link físico (hard link) de launcher para um arquivo sentinela: o conteúdo não sai (com contagens, nada de conteúdo sai de qualquer forma; prove).
- As 21 mutações reprovam.
- `sh -n`; teste do coletor; typecheck; suíte completa **uma vez**, sob `flock`, no commit final. Se a suíte mostrar falhas em arquivos que não são seus, não repita até passar: guarde o log completo em `docs/tasks/OPS-01.handoff.md` (resumo) e no seu diretório de sondas, e reporte.

## Aceite
Os 7 critérios da ficha; as 9 decisões acima, cada uma com o teste que a prova; o documento com o SHA-256 novo e sem nenhuma afirmação que o código não cumpra. O handoff diz o que mudou de cobertura: o que a auditoria deixa de responder com este coletor mínimo (saúde pelo `doctor`, aceite real da F1, nomes de variável e origens de volume dos launchers, nomes de VM).
