# Mission Control — MC-1 (registro de implementação)

**Data:** 2026-11-09 · **Branch:** `feat/mission-control-1` (worktree `/worktrees/cockpit-mission-control-1`, a partir de `develop` `1a214d6`) · **Estado:** implementado e testado em simulação; **não integrado**, **não homologado no Arch**.
**Decisões aplicadas:** P-MC1 (Mission Control = tela inicial da F4) e P-MC2 (schema v6 aditivo com excerto do objetivo e progresso), ambas aprovadas pelo Tech Lead. Planejamento: [mission-control.md](mission-control.md), incluído nesta branch por cherry-pick do commit de docs.
**Fora desta entrega:** MC-2 (Execuções, Atividade, plano do Claude, "ciente"), MC-3 (carga do host, subagentes), VM Manager, F3, qualquer VM real, o serviço da 8787, merge, push e deploy.

## 1. O que foi entregue

| Área | Entrega | Arquivos |
| --- | --- | --- |
| Persistência | Schema **v6**, aditivo: tabela `run_progress` com excerto do objetivo, atividade corrente e última (tipo, ferramenta, dica curta), contagens, caminhos tocados e excerto da última mensagem do agente. Migração exata v5→v6 numa transação; retenção igual à do transcript (180 dias) | `src/runtime-store.ts` |
| Regras de progresso | Transição pura `applyItem`: redação **antes** do corte, limites, conclusão nunca contada duas vezes, nenhuma saída de ferramenta | `src/run-progress.ts` (novo) |
| Execução | `startRun` grava o objetivo junto com o run (mesma transação), para **todo** provider. `#onEvent` (`run.item`) mantém o progresso; uma falha aí é registrada no log e nunca afeta o run | `src/execution.ts` |
| Agregado | `buildMissionControl`, construído **a partir do** `buildDashboard`: mesma autorização, mesmas pendências, mesmos estados. Só lê `RuntimeStore`, o cache de descoberta e contadores em memória | `src/mission-control.ts` (novo) |
| HTTP | `GET /api/mission-control`: autenticado, sem query, sem efeito. Assets `/mission.js` e `/mission.css`, com a mesma CSP | `src/server.ts` |
| Interface | Tela inicial **Mission Control**, com quatro partes: resumo (VMs ligadas, agentes ativos, execuções em andamento, terminadas em 24 h por status); faixa "Precisa de você", com a mesma lista da coluna direita, **movida e não copiada**; cartões por projeto e agente (máquina, execução, motivo, objetivo, agora, última atividade, feito, arquivos, resultado, uso, sua ação); saúde do sistema. Botão "Mission Control" no topo. Sessão como drill-in. Mobile em coluna única | `public/mission.js`, `public/mission.css` (novos); ganchos mínimos em `public/app.js` e `public/index.html` |

## 2. Regras de honestidade (verificadas por teste)

- **Quatro fatos que não se misturam.** Cada agente tem linhas distintas para "máquina" (o `msb`), "estado do agente" (projeção do último run), "execução" (status durável e motivo) e "resultado" (só para run `completed`). Uma VM parada com run concluído aparece assim mesmo.
- **"Agora"** é só o último item que o **próprio provider** relatou como iniciado e ainda não concluído, e só enquanto o run está ativo. Nada de "fase N de M". Sem item, o texto é "nenhuma atividade em andamento relatada pelo agente".
- **Run `unknown`:** "sem confirmação desde…", nunca "terminou", sem "Agora" e com "Abrir e reconciliar". Nada é reconciliado nem reenviado pela tela.
- **Sem percentual, ETA, custo nem "próximo passo do agente".** O único próximo passo exibido é o **do operador** (o `next_step` existente). CPU/memória aparecem como "indisponível: o msb list não informa recursos por VM".
- **Dado ausente é escrito por extenso:** "objetivo não registrado", "tokens não medidos", "nenhuma registrada". Falha da API mostra o código de erro, nunca zeros.
- **Nenhum custo para atualizar:**
  - a tela nunca chama `threads` nem `history`, nunca conecta a provider, nunca inicia turno;
  - recarrega por evento do journal, por evento ao vivo **que não seja delta de texto** (com debounce de 1 s) ou por "Atualizar";
  - não usa temporizador de rede (o de 30 s só redesenha os tempos relativos);
  - nenhuma requisição dela leva o sinal de atividade, então ela não renova a sessão HTTP.
- **Conteúdo sensível:**
  - objetivo e resultado são excertos (200 e 240 caracteres), redigidos **antes** do corte com o mesmo `redactSecrets` do transcript;
  - de ferramentas, só o nome e a dica do **início** (padrão, caminho, URL, descrição);
  - de comandos, só a linha de comando;
  - de arquivos, só o caminho;
  - tudo é exibido como texto puro (`textContent`).
- **Autorização:** herdada do dashboard (grants ∧ não reservado). Projeto revogado ou reservado só aparece como já aparecia, em pendências sem conteúdo ("Execução sem acesso no Cockpit", órfãos).

## 3. Desvios do planejamento (e por quê)

| Plano | Implementado | Motivo |
| --- | --- | --- |
| Coluna `runs.objective_excerpt` | Coluna `objective_excerpt` na **nova tabela** `run_progress` | `ALTER TABLE runs` reescreveria a SQL guardada da tabela, que a verificação estrita de schema compara. Tabela nova = aditivo puro, a mesma informação e a mesma migração exata das versões anteriores |
| Coalescência de 1 s nas gravações de progresso | Uma gravação por **evento de item** (início ou conclusão), nunca por delta de texto | Itens são poucos por turno; a coalescência só se justificaria para deltas, que não tocam o progresso |
| Evento ao vivo `kind: "progress"` (opcional) | Não criado: a tela recarrega no evento `item` existente | Menos contrato novo; mesmo efeito |
| Navegação com cinco áreas | Só **Mission Control** e **Projetos** no topo | Execuções e Atividade são MC-2; VMs & Recursos é o VM Manager. Nenhuma aba desabilitada que prometa o que não existe |
| "Precisa de você" vira faixa | A lista existente é **movida** para a faixa enquanto a tela está aberta; no desktop a coluna direita some, no mobile a aba mostra um aviso | Duplicar os cartões repetiria formulários de pergunta (nomes de rádio iguais), o que a v1.1 já proíbe |
| Front no `app.js` | Arquivos próprios `mission.js`/`mission.css` e ganchos de uma linha no `app.js` | Isolar do `feat/vm-manager`, que altera muitos trechos do `app.js`, `server.ts` e `style.css` |

## 4. Defeito encontrado e corrigido durante os testes

A primeira versão de `applyItem` usava o `text` do item `tool` também na **conclusão**. No adaptador do Claude, o item concluído traz `text = result.text`, que é a saída da ferramenta (por exemplo, o conteúdo de um arquivo lido pelo `Read`). O conteúdo iria para o SQLite e para a linha "Última atividade". Desde a correção, a dica de uma ferramenta vem só do início, e uma conclusão sem início registrado fica sem dica. Há teste para os dois casos (`tests/run-progress.test.ts`).

## 5. Schema v6: migração e volta

- **Migração:** só a partir de um v5 exato, numa transação. Nenhuma linha existente é alterada. Runs anteriores ficam sem linha de progresso, e a tela diz "objetivo não registrado".
- **Volta:** como no E4 (v5), código anterior **não abre** um banco v6 (`foreign_runtime_database_denied`). Antes da primeira partida com o MC-1, guarde uma cópia de `data/` se quiser poder voltar. Nada é apagado na migração.
- **Privacidade (P-MC2):** o excerto do prompt passa a ser guardado também para o Codex, assim como o da última mensagem do agente. Os dois são redigidos e limitados, e seguem a retenção do transcript.

## 6. Testes

**Comando:** `./scripts/cockpit verify`. Resultado na branch: typecheck limpo e todos os testes passando (497 do `develop` + 24 novos, contando os 6 de regressão da revisão).

| Arquivo | Cobre |
| --- | --- |
| `tests/run-progress.test.ts` (7) | Redação antes do corte, transição, duplicatas, limites, nenhuma saída de ferramenta, gravação e validação no store, linha adulterada nunca meio confiada, `runCounts`, migração v5→v6 e recusa de v5 alterado |
| `tests/mission-control-http.test.ts` (6) | Autenticação, só GET, reservados e não autorizados ausentes; quatro fatos separados; objetivo redigido e cortado, contagem de comando do Claude sem saída; `unknown` sem "Agora", nada reenviado, revogação deixa só pendência sem conteúdo; **nenhuma conexão de provider e prazo da sessão HTTP intocado**; assets com CSP |
| `tests/mission-control-frontend.test.ts` (5) | Tela inicial; nenhuma chamada a `threads`/`history`; lista movida e não copiada; textos honestos (incluindo `unknown`, dado ausente, sem `%`/ETA/moeda); objetivo com marcação continua texto; delta não gera requisição, eventos de item geram uma só (debounce); nenhum cabeçalho de atividade; drill-in e volta; falha da API exibida; sem `mission.js`, o seletor continua inicial |
| Migrações (`m0b-runtime`, `e31-transcript`, `e4-process-ledger`) | Ajustadas para v6: o roteiro de downgrade também remove `run_progress` |

**Chromium real** (mock, `CHROMIUM=/usr/bin/chromium`):
- `bun scripts/mission-control-visual-check.ts <dir>`: **33/33 PASS**. Critérios 1–8 do §F.2 do planejamento, com cada requisição da página registrada por script injetado antes do carregamento. Também cobre:
  - VM parada com run concluído;
  - aprovação decidida na faixa com `expected_version`;
  - janela de 2,5 s com só deltas de texto: 0 requisições;
  - revogação;
  - drill-in;
  - 390 px sem overflow.
- Regressão dos roteiros anteriores:
  - `visual-check`: PASS;
  - `brand-visual-check`: 23/23 (cabeçalho móvel continua em 2 linhas);
  - `f1-visual-check`: PASS;
  - `projects-visual-check`: PASS.
  - Os dois últimos foram ajustados porque a tela inicial mudou (P-MC1): o roteiro clica em "Projetos" antes de checar o seletor. A primeira checagem do `projects-visual-check` passou a ser "após o login, a tela inicial é o Mission Control e 'Projetos' abre o seletor".

**Capturas:** `docs/evidence/mission-control-mock-2026-11-09/`.

## 7. Convivência com `feat/vm-manager`

- `git merge-tree` de `feat/vm-manager` com esta branch: **sem conflito**. O front ficou em arquivos próprios, e as inserções em `server.ts`, `execution.ts`, `app.js` e `index.html` ficam longe dos trechos que o VM Manager altera.
- O único conflito é `docs/artifact.sha256`, que é gerado e se resolve com `./scripts/cockpit artifact` depois do merge. A seção do README foi posta fora do ponto que o VM Manager também edita.
- Árvore mesclada (VM Manager + MC-1, montada com `git archive` em diretório temporário, sem branch nem worktree): typecheck limpo e 565/565 testes antes das correções da revisão. O número final está no relatório de entrega.

## 8. Riscos residuais

| # | Risco | Tratamento |
| --- | --- | --- |
| R1 | Provider que não emite itens (resposta só de texto) não tem "Agora" | Dito por extenso; nunca inferido de deltas |
| R2 | O excerto da última mensagem do agente pode conter algo sensível que o agente escreveu | Redigido, 240 caracteres, mesma natureza do transcript do Claude (D6); para o Codex é novo (P-MC2 aprovada) |
| R3 | Contadores de saúde zeram a cada reinício do Cockpit | A tela diz "desde o início deste Cockpit… zeram a cada reinício" |
| R4 | Enquanto visível, a tela relê o agregado a cada evento do journal | Leitura local de SQLite proporcional ao número de VMs; sem provider, sem rede externa |
| R5 | A contagem da faixa (Mission Control) e a lista (dashboard) são duas leituras do mesmo `buildDashboard` e podem divergir por um instante entre dois eventos | Ambas se atualizam no mesmo evento |
| R6 | Código anterior não abre o banco v6 | Cópia de `data/` antes da primeira partida (§5) |

## 9. Revisão independente

Um agente independente recebeu o código e os requisitos, sem as conclusões do executor. Ele não achou bloqueador, vazamento nem falha de autorização, e confirmou como corretos:
- autorização herdada do dashboard;
- nenhum contato com provider e nenhuma renovação de sessão;
- nenhuma saída de ferramenta guardada;
- redação antes do corte;
- separação dos quatro fatos;
- migração v6 exata e transacional;
- ausência de `innerHTML`;
- lista de pendências movida e nunca duplicada.

Os seis achados foram corrigidos, cada um com teste de regressão:

| # | Sev. | Achado | Correção |
| --- | --- | --- | --- |
| 1 | média | Com a descoberta fora do ar, projetos autorizados sem sessão sumiam e o resumo dizia "0 VMs ligadas". Reproduzido | `vms_running`/`vms_observed` = `null` sem observação ("VMs não observadas agora"); todo projeto autorizado é listado, mesmo sem VM; texto vazio próprio para descoberta indisponível |
| 2 | média | Run perdido e depois reconciliado como `completed` mostrava como fato a mensagem intermediária ("Resultado") e as contagens parciais. Reproduzido | O progresso ganha `observed_partial`, marcado ao entrar em `unknown` e nunca limpo (nem por reconcile nem por gravação de cópia antiga). A UI rotula: "só o que o Cockpit observou antes de perder a execução" e "última mensagem observada pelo Cockpit; pode não ser a final" |
| 3 | baixa-média | Depois de reconciliar para `running`, o "Agora" de antes da perda voltava. Reproduzido | Ao entrar em `unknown` (transição normal ou recuperação na partida), o "current" gravado é apagado e o cache em memória descartado |
| 4 | baixa | O Claude reemite o mesmo id de mensagem com texto acumulado; o resultado ficava preso ao primeiro bloco | Conclusões repetidas de mensagem ou raciocínio atualizam "última atividade" e resultado, sem contar de novo |
| 5 | baixa | Uma atualização que falhava deixava dados antigos na tela sem aviso | `#mission-status` vira aviso: "Atualização falhou (código): exibindo dados de há X" |
| 6 | baixa | A espera por `DOMContentLoaded` não esperava de fato (o `readyState` já é `interactive` nos scripts deferidos) | Removida. Se `mission.js` chega depois da escolha da tela inicial, ele assume (`startPending`) e mostra seu botão |

Notas do revisor sem defeito:
- o tile "Processos órfãos" diz "nenhum vivo" também quando o ledger não tem identidade, que é o comportamento herdado do dashboard;
- o resultado tem 240 caracteres (o plano dizia 160), e não há coalescência (§3).

## 10. Verificações finais (commit `6d06e01`, executadas nesta VM Debian, só simulação)

| Verificação | Resultado |
| --- | --- |
| `./scripts/cockpit f1-accept hermetic` | **PASS**: typecheck limpo; suíte **521/521**; drill E4 PASS; `visual-check` 23/23; `brand-visual-check` 23/23; `f1-visual-check` 12/12; `f1-browser-acceptance` 52/52; `artifact --check` PASS |
| `scripts/mission-control-visual-check.ts` (Chromium) | **33/33 PASS**; capturas em `docs/evidence/mission-control-mock-2026-11-09/` |
| `scripts/projects-visual-check.ts` (Chromium) | PASS (21 checagens) |
| Árvore mesclada `feat/vm-manager` + `feat/mission-control-1` (`git merge-tree` + `git archive`, manifesto regenerado) | typecheck limpo, **571/571** |

Nada foi executado no Arch. Nenhuma VM, nenhum `msb`, nenhum prompt real; o serviço da 8787 não foi tocado.
