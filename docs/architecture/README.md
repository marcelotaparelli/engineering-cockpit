# Arquitetura e plano mestre do Engineering Cockpit

**Estado (2026-11-17):** primeira onda (Lote 0) **aprovada para execução** pelo operador sobre a revisão `ddebb14`. Integração só em `integration/next`; `develop`, push, deploy, serviço, VMs, credenciais e dados continuam fora do alcance dos agentes. Estado vivo: [docs/tasks/wave-1/REPORT.md](../tasks/wave-1/REPORT.md).
**Base auditada:** `develop` `6cdab8498d9c7f09ee51859287eb66de989174c7` · typecheck limpo · 532 testes, 0 falhas (medido na auditoria).

| Ordem de leitura | Documento | Responde |
| --- | --- | --- |
| 1 | [FIRST-WAVE.md](FIRST-WAVE.md) | **O que se pede aprovar agora:** as dez tarefas do Lote 0, modelo e effort de cada uma, orçamento, ordem de execução, o que espera o Arch, como integra |
| 2 | [DECISIONS.md](DECISIONS.md) | O que o operador decidiu e com que condições (§0), o que se recomenda, o que foi rejeitado, o que continua aberto |
| 3 | [ARCHITECTURE-AUDIT.md](ARCHITECTURE-AUDIT.md) | O que existe de verdade, o que está só simulado, o que está quebrado ou frágil, com `arquivo:linha` |
| 4 | [TARGET-ARCHITECTURE.md](TARGET-ARCHITECTURE.md) | Para onde o produto vai: fronteiras, modelo de domínio, módulos, persistência, `unknown` e cerca, plano de controle |
| 5 | [MASTER-EXECUTION-PLAN.md](MASTER-EXECUTION-PLAN.md) | Ondas, caminho crítico, lotes e gates de integração por risco, sessões no Arch, critérios GO/NO-GO |
| 6 | [MULTI-AGENT-EXECUTION.md](MULTI-AGENT-EXECUTION.md) | Como vários agentes executam: papéis, modelos, worktrees, propriedade de arquivos, revisão por risco, tokens, paralelismo |
| 7 | [TASK-BACKLOG.md](TASK-BACKLOG.md) | Todas as tarefas, dependências e travas de arquivo |

Procedência usada em todos: **[V]** verificado no código ou por comando · **[M]** medido · **[I]** inferido · **[H]** hipótese a calibrar · **[A]** atestado do operador.

Os diagramas Mermaid foram revisados à mão; não foram renderizados.

Relação com `docs/master-plan.md` (v2.0.3): aquele documento **não foi alterado**. A tarefa FND-05 acrescenta a ele uma linha de histórico apontando para cá; o registro D1–D10 permanece lá.
