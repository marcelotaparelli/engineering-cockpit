# DATA-01b — revisão crítica e adversarial (rodada 1)

**Revisor:** Opus / high, sessão separada do autor · **Commit revisado:** `c1b7f0e` (base `6b2915a`) · **Veredito:** aprovado com correções obrigatórias (A1, A2, A3). **Nenhuma sonda conseguiu fazer a ferramenta perder dados.**
Restrições: sem gate, sem suíte completa, sem Chromium (tabela de processos finita); só os quatro arquivos de teste de backup e sondas próprias em temporário. [M] sonda executada · [V] leitura · [I] inferido.

## Conformidade com o ADR-0010
§4 interface, §5 backup, §5.1 manifesto, §6.1-6.3 verify e restore, §6.4 interrupção, §7 permissões, §8 códigos: **cumpre** (com `arquivo:linha` no relatório do revisor). §9: 32 de 33 casos com teste; o caso 12 do lado do backup é vácuo (A1) e o caso 6 não restaura (A5). Testes de mutação: quatro mutações pegas; duas passam sem teste falhar (A6).

## Hipóteses de perda de dados
1. **Restauração que deixa o operador sem nada:** Cockpit real partindo entre os dois `rename` → `runtime_dir_appeared`, `.pre-restore` com SHA-256 iguais e staging inteiro [M]. `pre_restore` existente, staging antigo e `SIGKILL` cobertos pelos casos 28-32 [M]. **Sem perda.** O único caminho que dá errado é o `mv` do runbook (A2).
2. **Backup que parece válido e não é:** origem truncada, cópia truncada com manifesto recalculado, link físico, link simbólico em qualquer componente, `nlink` 2: todos recusados com o código certo [M]. Fonte em WAL: conteúdo entra, mas o `-shm` é escrito (A4). Processo que não é o Cockpit escrevendo em `grants.sqlite`: não é visto (A3).
3. **Serviço vivo:** o Cockpit é recusado durante a restauração pela cerca do staging [M]. Um processo segurando só `grants.sqlite` não é visto (A3).
**Nunca apaga [V]:** sem remoção, sem `copyFile` sem `COPYFILE_EXCL`, sem `writeFile` sobre existente. `digest.key` nunca na saída.

## Achados
| # | Severidade | Onde | Achado |
| --- | --- | --- | --- |
| A1 | alto | `src/backup.ts:184`, `tests/backup.test.ts:77` | `prepare("VACUUM INTO ?")` sem `finalize()` mantém um descritor aberto na fonte até o GC. O caso 12 do backup passa mesmo sem a cerca, porque quem barra o Cockpit é esse descritor; com o hook antes da cópia, sem a cerca, o Cockpit abre a fonte [M] |
| A2 | alto | `docs/runbook.md:111-112` | `mv` sem `-T` com `runtime-<modo>` já existente põe o diretório dentro dele, sai 0, e o Cockpit parte com banco vazio [M]. O ensaio afirma que os `mv` foram executados no teste, mas o teste usa `renameSync` |
| A3 | médio | `:352`, `:468` | A sonda olha só `runtime.sqlite`; processo segurando só `grants.sqlite` não é visto. O risco R3 do ADR diz o contrário [M] |
| A4 | baixo | — | Fonte em WAL: o `-shm` é modificado ou criado; banco e `-wal` ficam iguais [M] |
| A5 | baixo | — | O caso 6 não testa a restauração (funciona pela CLI [M]) |
| A6 | baixo | `:493`, `:499` | Sem teste para a segunda sonda antes da troca e para a verificação do staging |
| A7 | baixo | ADR §6.3.7 | `runtime_dir_appeared` também ocorre quando havia diretório atual |
| A8 | baixo | `:402`, `:520` | `fsync` falhando depois do `rename` produz `*.refused`, mas a troca já aconteceu |

**Interpretações do autor:** 1 a 10 aceitas; a 11 (comportamento do Bun) está invertida: `query()`+`close()` libera o descritor, `prepare()` sem `finalize()` o mantém [M].

## Decisões do coordenador
A1, A2, A5, A6, A8 e o ponto 11: corrigir. **A3: a sonda e a cerca passam a cobrir todo banco da lista fechada presente**, em `backup` e em `restore`. A3, A4, A7 e A8 entram no ADR-0010 como "Emenda 1", escrita pelo autor de DATA-01b, sem reescrever o corpo.

## Não verificado
Disco cheio; `EXDEV` real; outro uid ou root; bancos grandes; durabilidade em queda de energia; corrida em `--from` (só leitura de código).

---

# Rodada 2 (delta, `c1b7f0e..6e0f289`)

**Veredito:** aprovado, sem alto nem médio aberto. A1 a A8 fechados, com as sondas reexecutadas [M] (sem a cerca, os dois testes do caso 12 reprovam; `mv -T` na ordem conclui e fora de ordem falha com `Directory not empty` sem pôr nada dentro de nada; processo segurando só `grants.sqlite` dá `service_running` em backup, em restore e entre a primeira sonda e a troca). As três hipóteses de perda de dados continuam sem perda [M]. Testes de backup 47/47; typecheck limpo.

Achados novos, baixos: **N1** `src/backup.ts:510-511`: a nova sonda roda antes da segunda verificação do staging (`integrity_check`, pode levar segundos), então deixa de ser "imediatamente antes da troca"; **N2**: a Emenda 1 não registra a segunda verificação do staging. A8 sem teste no nível da CLI (leitura de código indica que não há como sair 0 com `durability_unconfirmed`).

# HOLD pedido pelo operador antes do gate (2026-11-17)

O operador pediu, antes de integrar: (1) comportamento exato de cada `rename` com destino existente e proteção contra substituição acidental (`mv -T` não impede genericamente sobrescrever); (2) nenhuma janela perigosa entre a última verificação e a troca; (3) falha de `fsync` depois da troca informada como "alteração feita, durabilidade não confirmada"; (4) restauração preservando bancos, histórico, concessões e estado operacional no escopo previsto; (5) nenhum ensaio toca banco real ou serviço. Um gate de integração já iniciado pelo coordenador foi interrompido (`NOT_VERIFIED`, nada avançou). Correções pedidas ao autor; rodada 3 de revisão a seguir.

---

# Rodadas 3 e 4 (os cinco pontos do operador)

**Revisor:** o mesmo, Opus / high · **Commits:** `6de51ab` (rodada 3) e `4c1d822` (rodada 4, só o diff) · **Veredito final:** **aprovado**; os cinco pontos atendidos; nenhum defeito de segurança ou integridade aberto.

| Ponto do operador | Rodada 3 | Rodada 4 | Evidência |
| --- | --- | --- | --- |
| 1. `mv -T` não impede genericamente sobrescrever; comportamento exato de cada `rename`; proteção contra substituição acidental | atendido | atendido | [M] `renameSync`, `mv -T` e os três passos do runbook medidos contra seis destinos. Inexistente: renomeia. **Diretório vazio: `renameSync` e `mv -T` substituem em silêncio**; os três passos do runbook param no `test ! -e`. Diretório não vazio: `ENOTEMPTY`. Arquivo: `ENOTDIR`. Link para diretório: `ENOTDIR`, o alvo fica intacto. Link pendente: `test ! -e` passa, o `mv -T` falha, nada se move. A ferramenta confere com `lstat` (pega link pendente) antes de cada um dos três `rename` (`src/backup.ts:410→411`, `:517→523`, `:526→528`). Pior caso de corrida entre conferência e `rename`: substituir um diretório **vazio**; nunca dados |
| 2. A verificação imediatamente anterior à troca não introduz janela perigosa | atendido | atendido | [V+M] Sequência: segunda verificação do staging `:515` → sonda de todos os bancos `:516` → conferência do destino `:517` → primeiro `rename` `:523` → conferência `:526` → segundo `rename` `:528`. Cercas do diretório atual (`:482`) e do staging (`:510`) abertas o tempo todo. Cockpit partindo: barrado pela cerca até `:523`; entre os dois `rename` cria diretório novo e a ferramenta recusa com `runtime_dir_appeared`; depois, barrado pela cerca do staging. Resíduo: um processo que não seja o Cockpit abrindo um banco nos microssegundos entre `:516` e `:523` não é visto (registrado na Emenda 1) |
| 3. Falha de `fsync` depois da troca informa que a alteração ocorreu e que a durabilidade não foi confirmada | com ressalva | atendido | [M] pela função `main()` da CLI. Depois da troca completa: evento `*.done` com `applied: true`, `durability_unconfirmed: true` e nota fixa, código 1. **Entre os dois `rename`** (R3-1, corrigido): `restore.refused`, código 1, com `applied: "partial"`, `pre_restore`, `staging_left` e nota que distingue "o diretório de dados não existe agora" de "foi criado por outro processo". Nos quatro cenários o `.pre-restore` ficou intacto e os três passos do runbook concluíram a restauração. Nenhum caminho de falha depois de um `rename` omite que algo mudou [V] |
| 4. A restauração preserva bancos, histórico, concessões e estado operacional no escopo previsto | com ressalva | atendido | [M] Linhas idênticas nas 8 tabelas do runtime e nas 2 de concessões; `digest.key` byte a byte; `sqlite_master` (14 índices, 2 triggers), `user_version` e `application_id` iguais; as triggers de auditoria continuam recusando `UPDATE` e `DELETE`. Ao reabrir pelos stores reais: execução em voo vira `unknown`, aprovação pendente expira, nada é reenviado. Fora do escopo, dito no runbook e na Emenda: cache de descoberta, registro de perfis (recusado), token e `cockpit.env` (em `<configDir>`, `src/service.ts:37`) |
| 5. Nenhum ensaio modifica bancos reais ou o serviço | **não atendido** (R3-2) | atendido | Rodada 3 [M]: com `TMPDIR` apontando por link simbólico para o `data/` de um checkout falso, a guarda dos testes era contornada e agia depois de criar diretórios. Rodada 4 [M]: `safeTmpRoot()` valida o caminho real antes de criar; nove posições de `TMPDIR` testadas: árvore Git falsa, `data/` falso, link para ele, caminho com `..`, pai que é link, relativo e inexistente recusam **antes de criar qualquer entrada**, com a árvore falsa idêntica; `TMPDIR` vazio e um diretório legítimo chamado `data` fora de checkout rodam (sem falso positivo). Todo `rmSync` dos testes passa pela guarda. A CLI não lê `COCKPIT_*` (teste com banco-isca). Nenhum teste abre porta, chama `systemctl`, `msb` ou inicia o serviço |

Ressalva baixa, não bloqueia: quando um diretório **vazio** aparece no intervalo, o passo 3 do runbook acusa `check_failed` ao movê-lo de lado, embora o `mv` tenha funcionado (falso alarme conservador).

Regressão na rodada 4 [M]: verify 8/8, backup 18/18, restore 22/22, cli 12/12, guard 1/1; typecheck limpo; as três hipóteses de perda de dados continuam sem perda.

**Não verificado em nenhuma rodada:** falha real de `fsync` (só injetada); corrida real nos microssegundos entre conferência e `rename`; bancos grandes; outro sistema de arquivos; disco cheio; outro uid; `TMPDIR` apontando para o `data/` real (de propósito). **Nenhum dado do operador foi aberto.**
