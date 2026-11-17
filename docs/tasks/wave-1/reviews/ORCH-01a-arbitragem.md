# ORCH-01a — arbitragem da fronteira de extração (escalonamento)

**Árbitro:** Opus / high, sessão separada do revisor, escopo estreito (três trechos contestados e a tabela do núcleo reaproveitável) · **Objeto:** `docs/reviews/autopilot-1.md` (Sonnet / high), sobre `feat/autopilot-1` (`44e61b2`) · **Motivo do escalonamento:** achado alto (O1) e fronteira contestada, como previa a ficha.
**Veredito:** fronteira do revisor **ratificada com ajustes**. Somente leitura; nenhuma sonda reexecutada (a confirmação de O1 aqui é por leitura de código).

## 1. O1 procede, e é alto

- **`unknown` deixa de bloquear o projeto para o motor.** `src/autopilot-agents.ts:34-42` só considera o projeto ocupado por `activeRunForProject` ou `projectBusy`. O HOLD de tarefa não para o objetivo (`src/autopilot-engine.ts:270`); o motor escolhe a próxima tarefa pronta (`:322`) e a despacha (`:360`) na mesma VM, sem humano.
- **"Tentar de novo" abre conversa nova** onde a execução perdida pode estar viva: `run_unconfirmed` aceita `retry` (`src/autopilot-contract.ts:73`) e a nova tentativa zera a sessão (`src/autopilot-engine.ts:729,750,759-760`).
- **Causa raiz em `develop`:** `ACTIVE_RUN_STATUSES` não inclui `unknown` (`src/runtime-store.ts:151`, usado por `activeRunForProject`, `:632-636`); `projectBusy` só olha holds, execuções ativas e aprovações (`src/execution.ts:186-195`). É o achado B1 da auditoria, corrigido por REL-01. A branch acrescenta a automação e a política de permitir `retry` sem evidência de término, que contraria DH-04.

## 2. Os três trechos contestados

| Trecho | Quem tem razão | Motivo |
| --- | --- | --- |
| Envio, adoção e seguimento do motor (`src/autopilot-engine.ts:349-516`) | o revisor: não reaproveitar | Cada passo grava estado de objetivo, tarefa ou envio. O envio idempotente por chave já existe em `develop` (`startRun`); adotar depois de exceção é papel do cliente. Serve de especificação. Exceção: a classificação "não enviado × incerto" (`:60-62`) usa códigos internos do núcleo e deve sair do Cockpit como campo da execução |
| Aplicação de decisões de HOLD (`:702-776`) | o revisor: não reaproveitar | Todos os ramos mexem em tarefa ou objetivo; é decidir o que fazer em seguida. Contém O1 |
| `decide()` do governador (`src/autopilot-resources.ts:114-138`) | veredito certo, dono errado | Não extrair agora está certo (limiares sem medição, sem histerese nem reserva, sem consumidor). Mas admitir execução nova conforme a pressão da máquina é admissão operacional: é do Cockpit (ORCH-02), não do Forge. A auditoria §5.3 nunca listou `decide()`, só `sample()` |

## 3. A tabela do revisor

- **Contado a mais:** a abertura endurecida do banco (sem arquivo novo, não há o que abrir); a tabela de observações (duplica `transcript_items` e `run_progress` de `develop`; basta uma consulta); `commandMatches`/`extractJson` (só servem ao aceite de tarefa: Forge); as portas `AgentPort`/`AgentObserver` "como está" (são interface interna; valem como especificação do contrato de fio, não como código).
- **HOLD, decisão e trilha:** dividir. A trilha nasce em SEC-04 (tabela só de acréscimo em `runtime.sqlite`, com consumidores reais); da branch fica só a semântica de `decideHold`. A fila genérica de pendências só entra com ORCH-01 e o Forge como consumidor.
- **Contado a menos:** `NOT_SENT_REASONS`/`AUTH_REASONS` (`src/autopilot-engine.ts:60-62`), que deve virar o campo de entrega do lado do Cockpit; e `uncertain_execution` não pode permitir `retry` sem evidência de término.
- **Porta de agente e `unknown`:** tratar como ocupado **por herança do núcleo** (depois de REL-01), com um teste na porta, não por regra local, que divergiria com o tempo. Na mesma porta: o novo estado `abandoned` passaria sem tratamento (`src/autopilot-agents.ts:66-70`) e `reconcile` engole o erro (`:81`).

**Conta honesta do que extrair:** agora, só `sample()` (cerca de 70 linhas, por OBS-01, que é consumidor real). Com ORCH-01, depois de REL-01 e SEC-04, cerca de 190 linhas portadas com mudança. O restante é especificação para o Forge. Tanto 1 100 quanto 500 linhas estavam altos.

## 4. Fronteira ratificada

1. **Cockpit:** sessão, envio idempotente por chave, consulta, reconciliação e interrupção de execução; ocupação do projeto definida num só lugar do núcleo, `unknown` incluído.
2. **Cockpit:** expõe por execução se ela "não foi enviada" ou está "incerta"; o cliente não interpreta código interno.
3. **Cockpit:** a evidência observada é a transcrição já existente; `criticalCommand` é só sinal, nunca guarda.
4. **Cockpit:** registro único de decisões humanas (SEC-04) em `runtime.sqlite`; nenhuma decisão humana libera `unknown` sem evidência de término.
5. **Cockpit:** admissão. Agora, um escritor por projeto mais `unknown`; depois, capacidade com histerese e reserva (ORCH-02, reescrito com dado medido).
6. **Cockpit:** `sample()` somente leitura (OBS-01).
7. **Forge:** objetivo, plano, tarefas, dependências, estados, tentativas, orçamento, prazo, reparo, papéis, prompts, aceite, os motivos de HOLD, a aplicação de decisões, a divisão de vagas entre objetivos, a intenção durável do envio e a adoção.
8. **Forge:** cliente do `control-plane.v1`; não decide aprovações do provider.

**Não extrair agora, por falta de consumidor real:** `CockpitAgents`, `observeAgents`, as portas, a fila genérica de HOLD, o vocabulário, `criticalCommand`, `decide()`, a abertura endurecida, a tabela de observações. Motor, HTTP, front-end e simuladores ficam de fora.

## Não lido pelo árbitro
`TARGET-ARCHITECTURE.md` §8; `src/autopilot-http.ts`; a maior parte de `autopilot-protocol.ts`, `autopilot-contract.ts` e `autopilot-store.ts`; o corpo de `#conclude`/`#planned` do motor; todos os testes; `src/execution.ts` de `develop` fora dos trechos citados.

## Efeito no plano (coordenador)
- AUDIT §5.3 fica corrigida por esta arbitragem: o "núcleo reaproveitável" não é um bloco a extrair; é `sample()` agora e cerca de 190 linhas com ORCH-01.
- REL-01 (ocupação por `unknown` no núcleo) é precondição de qualquer cliente automático.
- ORCH-02 passa a ser o dono de `decide()`, reescrito, adiado.
