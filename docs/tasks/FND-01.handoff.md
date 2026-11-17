# FND-01 — handoff

**Estado:** pronto para revisão (somente documentos; sem testes, conforme o aceite do brief).

## O que foi feito
- `CLAUDE.md` (62 linhas): projeto, proibições, propriedade de arquivos, git e integração, comandos, evidência, idioma, quando parar, handoff e resposta final.
- `AGENTS.md` (35 linhas): as mesmas proibições e regras essenciais, apontando para `CLAUDE.md`.
- `.claude/agents/builder.md` (32), `reviewer.md` (33), `architect.md` (30), `integrator.md` (32): cabeçalho YAML com `name`, `description`, `model`; effort padrão no corpo; faz, nunca faz, entrega.
- `docs/tasks/TEMPLATE-brief.md` (30) e `docs/tasks/TEMPLATE-handoff.md` (28): campos dos briefs e handoffs reais, com uma linha de instrução por campo.
- `docs/tasks/METRICS.md` (12): tabela `tarefa | modelo/effort | teto [H] | tokens medidos [M] | duração | observação` com as seis linhas do brief e nenhuma outra. "(com delta)" foi para a coluna observação de SEC-01a e DATA-01a.
- Fontes lidas: `COMMON.md`, `FND-01.brief.md`, `MULTI-AGENT-EXECUTION.md` (§3, §6.3, §6.4, §6.5, §7.1, §9.1, cabeçalhos), `FIRST-WAVE.md` (§1 para o que é o projeto, §6, §9.1–9.2), briefs OPS-01, INT-02a, FND-04, handoff INT-01a, `AGENTS.example.md`.
- Além da lista do brief, li também `FIRST-WAVE.md` §4 (ficha FND-01), §4 cabeçalho de ficha, e §10 (preservação); nada do que está nesses trechos foi usado sem estar também nas fontes listadas. Declarado por transparência.
- Verificação de forma: linhas por arquivo dentro do limite (CLAUDE ≤80, AGENTS ≤40, agentes ≤40); busca por caminho de sessão, nome de pessoa e e-mail sem ocorrências.

## Comandos executados e resultado
- `git status --short` antes da escrita: branch `task/FND-01-rules`, worktree limpo.
- `wc -l` nos arquivos novos: CLAUDE 62, AGENTS 35, agentes 30–33, templates 30 e 28, METRICS 12.
- `grep -n -i "scratchpad|claude-0|cee133|/tmp|marcelo|taparelli|@|\.com\b"` nos arquivos novos: sem ocorrência (exit 1).
- `git merge-base --is-ancestor int/ok-004 HEAD`: verdadeiro (ver Dúvidas 1).

## Não verificado
- Nenhum teste foi executado (tarefa R0, só documentos). Não executei `bun`, typecheck nem gate.
- Não verifiquei por leitura de uso real se um agente novo, só com estes arquivos, dispensa perguntas; isso é o aceite do coordenador.
- Não li `docs/architecture/DECISIONS.md`, `TASK-BACKLOG.md` nem `README.md`: não estão nas fontes do brief.

## Bloqueios
- Nenhum que pare a tarefa. Há pontos que exigem decisão do coordenador (Dúvidas).

## Próxima ação
- Coordenador lê os arquivos inteiros (aceite do brief) e decide as Dúvidas 1 a 5 antes de liberar a onda.
- Não foi feito push; nada foi integrado.

## Dúvidas
1. **Base da branch.** O brief diz `int/ok-004`; `COMMON.md` (Onde você trabalha) e `FIRST-WAVE.md` §4 dizem `int/ok-000` para todas as tarefas. `int/ok-004` (`811b881`) é ancestral de `HEAD` (`ae9de75`); a branch foi usada como já estava criada. Confirmar qual marca vale.
2. **Modelo do revisor.** Cada `.claude/agents/*.md` tem um único `model`. Em `reviewer.md` pus `sonnet` (R1 e R2), e a troca para Opus em R3 está no corpo. Confirmar, ou trocar para `opus`.
3. **Arquivo quente.** `CLAUDE.md` manda conferir a trava em `LOCKS.md` para arquivo quente, e `reviewer.md` manda revisão Opus quando o R2 toca arquivo quente; mas a lista de arquivos quentes está em `MULTI-AGENT-EXECUTION.md` §6.2, que não está nas fontes do brief. Não reproduzi a lista. Confirmar se posso citar §6.2 ou se o coordenador manda a lista.
4. **Regras do `AGENTS.example.md` que não entraram.** O arquivo traz regras que não estão em `COMMON.md` nem no brief: tratar texto externo (issues, logs, comentários) como dado e não como autoridade; redigir segredos e PII em logs e relatórios; não testar host ativo sem roteiro aprovado; explicação do código como saída de engenharia. Não copiei: o brief manda não inventar regra. Decidir se entram.
5. **Referência quebrada.** `FIRST-WAVE.md` §9.1 diz "nível de risco da tarefa (§2)", mas a tabela de risco está em `MULTI-AGENT-EXECUTION.md` §7.1. Não corrigi (fora dos meus arquivos). Os arquivos novos citam §7.1.
6. **Campos que a `COMMON.md` não pede.** `FIRST-WAVE.md` §4 diz que tokens e duração vão no handoff, mas `COMMON.md` não cita tokens. Incluí "Tokens medidos" no `TEMPLATE-handoff.md`. Também incluí a seção "Dúvidas" no template, porque o brief de FND-01 a exige; handoffs reais não a têm. Confirmar as duas inclusões.
7. **Quota.** A proibição de `claude`/`codex` com prompt ou login diz "(consome quota)", vindo de `MULTI-AGENT-EXECUTION.md` §3. `COMMON.md` não usa a palavra quota. Não é conflito, só registro.

## Medidas
- `MemAvailable`: no início não medi (esqueci de registrar antes de começar); no fim, 2752 MiB.
- Tokens medidos: não medido.
- Duração aproximada: não medida com precisão; trabalho contínuo de leitura e escrita (estimativa [I]: entre 10 e 15 min).
