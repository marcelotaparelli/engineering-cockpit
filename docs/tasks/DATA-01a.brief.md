# DATA-01a — Desenho de backup e restauração (ADR-0010)

| | |
| --- | --- |
| Risco | R3 (só documento; decide como dados do operador são copiados e repostos) |
| Modelo / effort | Opus / high · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-000` · `task/DATA-01a-backup-adr` · `/worktrees/ck-DATA-01a` |
| Arquivos próprios | `docs/adr-0010-backup-restauracao.md` (novo) |
| Teto de tokens | 250 mil (limite, não meta) |
| Revisão | coordenador lê inteiro; o operador vê no relatório da onda |

## Objetivo
Um ADR que a tarefa DATA-01b (Sonnet / high) implementa sem precisar decidir nada. Backup e restauração são a precondição de qualquer mudança de schema ou de local dos dados.

## Ler (só isto)
- `docs/architecture/FIRST-WAVE.md` fichas DATA-01a e DATA-01b (o que decidir; o que a implementação não pode tocar).
- `docs/architecture/DECISIONS.md` §0 (DH-03 e ajuste 2).
- Código: onde cada banco SQLite é aberto (`grep -rn "new Database" src`), `src/runtime-store.ts:285-346` (checagem de posse), `src/config.ts` (diretório de dados), migrações e `user_version`.
- Bancos que só existem em branches: `git grep -n "new Database" feat/auth-profiles-p0 feat/vm-manager feat/autopilot-1 -- src` (só para a lista; não revise as branches).
- Formato de ADR: um dos existentes, por exemplo `docs/adr-0004-descoberta-e-autorizacao-de-projetos.md` (só o esqueleto).

## Deve decidir
Os itens da ficha: bancos incluídos; `VACUUM INTO` com o serviço vivo e o que garante (e o que não garante: WAL, transações em curso, consistência **entre** bancos); manifesto (SHA-256, tamanho, `user_version`, linhas por tabela); como `restore` prova que o serviço não está vivo; destino do diretório atual (`.pre-restore-<data>`, nunca apagado); permissões 0700/0600; recusa de destino dentro de árvore Git; plano de testes de falha.

## Restrições
1. **Não decida onde os dados passam a morar.** Isso é SEC-01a (ADR-0011, em paralelo). O backup recebe origem e destino por parâmetro; a única regra de local é: destino fora de qualquer árvore Git.
2. A implementação é **só arquivos novos** (`src/backup.ts`, `scripts/backup.ts`, testes). Não pode exigir mudança em `src/runtime-store.ts`, `src/index.ts` nem `scripts/cockpit`. Se o desenho precisar, diga o que fica para o lote seguinte.
3. Nada do desenho depende de fato do Arch. O que for suposição sobre o host fica marcado [H].
4. Sem dependência nova (o projeto tem zero dependências de execução; `bun:sqlite` basta).
5. Sem complexidade que não se pague: sem agendador, sem retenção automática, sem criptografia, sem backup incremental, a menos que um risco concreto exija. Diga o que ficou de fora e por quê.

## Aceite
Cada decisão aponta para `arquivo:linha` do código atual ou declara hipótese. Lista numerada de casos de teste que DATA-01b terá de cobrir (ida e volta, escrita concorrente, arquivo corrompido, manifesto adulterado, serviço vivo, destino em árvore Git, interrupção no meio da restauração). Riscos residuais ditos.
