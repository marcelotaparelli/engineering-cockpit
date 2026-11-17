# Arquitetura e plano mestre do Engineering Cockpit

**Estado:** proposta para aprovação do operador (2026-11-17). Nada aqui foi implementado.
**Base auditada:** `develop` `6cdab8498d9c7f09ee51859287eb66de989174c7` · typecheck limpo · 532 testes, 0 falhas (medido nesta auditoria).

| Ordem de leitura | Documento | Responde |
| --- | --- | --- |
| 1 | [ARCHITECTURE-AUDIT.md](ARCHITECTURE-AUDIT.md) | O que existe de verdade, o que está só simulado, o que está quebrado ou frágil, com `arquivo:linha` |
| 2 | [DECISIONS.md](DECISIONS.md) | O que se recomenda, o que foi rejeitado e **o que depende do operador** (§3.1 bloqueia o início) |
| 3 | [TARGET-ARCHITECTURE.md](TARGET-ARCHITECTURE.md) | Para onde o produto vai: fronteiras, modelo de domínio, módulos, persistência, plano de controle |
| 4 | [MASTER-EXECUTION-PLAN.md](MASTER-EXECUTION-PLAN.md) | Ondas, caminho crítico, lotes de integração, sessões no Arch, critérios GO/NO-GO |
| 5 | [MULTI-AGENT-EXECUTION.md](MULTI-AGENT-EXECUTION.md) | Como vários agentes executam: papéis, modelos, worktrees, revisão, gates, tokens, paralelismo |
| 6 | [TASK-BACKLOG.md](TASK-BACKLOG.md) | Tarefas atômicas, dependências, travas de arquivo e a primeira fila |

Procedência usada em todos: **[V]** verificado no código ou por comando · **[M]** medido · **[I]** inferido · **[H]** hipótese a calibrar · **[A]** atestado do operador.

Relação com `docs/master-plan.md` (v2.0.3): aquele documento **não foi alterado**. Quando este plano for aprovado, a tarefa FND-05 acrescenta a ele uma linha de histórico apontando para cá; o registro D1–D10 permanece lá.
