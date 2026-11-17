# FND-01 — Regras do processo dentro do repositório

| | |
| --- | --- |
| Risco | R0 (só documentos) |
| Modelo / effort | Haiku / medium · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-004` · `task/FND-01-rules` · `/worktrees/ck-FND-01` |
| Arquivos próprios | `CLAUDE.md`, `AGENTS.md`, `.claude/agents/builder.md`, `.claude/agents/reviewer.md`, `.claude/agents/architect.md`, `.claude/agents/integrator.md`, `docs/tasks/TEMPLATE-brief.md`, `docs/tasks/TEMPLATE-handoff.md`, `docs/tasks/METRICS.md` (novos) |
| Teto de tokens | 80 mil (limite, não meta) |
| Revisão | o coordenador lê todos os arquivos inteiros |

## Objetivo
Um agente novo, só com esses arquivos e um brief, não precisa perguntar regra nenhuma.

## Você não inventa regra
Você **transcreve e organiza** regras que já existem. Se uma regra parecer faltar ou duas se contradisserem, não decida: liste em "Dúvidas" no handoff. Fontes (leia só estas):
- `docs/tasks/wave-1/COMMON.md` (as regras que os agentes desta onda seguiram: é a base de `CLAUDE.md`).
- `docs/architecture/MULTI-AGENT-EXECUTION.md`: §6.3 (integração), §6.4 (propriedade de arquivos), §6.5 (coordenação e conflitos), §7.1 (risco R0–R3 e quem aprova), §9.1 (preservação), e a seção de papéis. Use `grep -n "^## \|^### "` para achar as seções; não leia o arquivo inteiro.
- `docs/architecture/FIRST-WAVE.md` §6 (parar ou escalar) e §9.1–9.2 (integração).
- Três briefs reais como modelo do formato: `docs/tasks/OPS-01.brief.md`, `docs/tasks/INT-02a.brief.md`, `docs/tasks/FND-04.brief.md`; e um handoff real: `docs/tasks/INT-01a.handoff.md`.
- `AGENTS.example.md` (raiz): só para não contradizer o que já existe.

## O que cada arquivo contém
- `CLAUDE.md` (até 80 linhas, português): o que é o projeto em 5 linhas; proibições (push, merge fora de `integration/next`, `/workspace`, serviço, porta 8787, VMs, credenciais, quota, chave de API, `git worktree prune`, `git gc`, `git clean`, `git stash`, `git reset --hard` fora do próprio worktree); propriedade de arquivos; comandos (Bun fixado pela `.bun-version`, um teste, typecheck, execução pesada sob `flock`); rótulos de evidência [V]/[M]/[I]/[H]/[A]; idioma (documentos em português, commits e código em inglês); quando parar. **Não** escreva caminho de diretório temporário de sessão (o caminho do Bun em `COMMON.md` é desta sessão): diga "Bun na versão de `.bun-version`, no PATH".
- `AGENTS.md` (até 40 linhas): as mesmas proibições, para agentes que não leem `CLAUDE.md`; aponta para `CLAUDE.md`.
- `.claude/agents/*.md` (até 40 linhas cada): cabeçalho YAML com `name`, `description`, `model` e, no corpo, o effort padrão; o que o papel faz, o que nunca faz, o que entrega. Modelos: builder Sonnet; reviewer Sonnet (R1) ou Opus (R3); architect Opus; integrator Sonnet.
- `docs/tasks/TEMPLATE-brief.md` e `TEMPLATE-handoff.md`: os campos dos briefs e handoffs reais, com uma linha de instrução por campo.
- `docs/tasks/METRICS.md`: tabela `tarefa | modelo/effort | teto [H] | tokens medidos [M] | duração | observação`, preenchida com as linhas abaixo e nada mais (não estime o que falta):

| Tarefa | Modelo / effort | Teto | Medido | Duração |
| --- | --- | --- | --- | --- |
| SEC-01a | Opus / high | 250 mil | 164 093 (com delta) | 12 min 43 s |
| DATA-01a | Opus / high | 250 mil | 179 071 (com delta) | 13 min 51 s |
| INT-01a | Opus / high | 250 mil | 183 551 | 13 min 29 s |
| INT-02a | Opus / high | 250 mil | 224 762 | 10 min 3 s |
| OPS-01 | Sonnet / medium | 250 mil | 140 722 | 20 min 4 s |
| FND-04 | Sonnet / low | 80 mil | 61 114 | 17 min 26 s |

## Aceite
Limites de linhas respeitados; nenhuma regra sem fonte; nenhuma contradição com `COMMON.md`; nenhum caminho de sessão, nome de pessoa ou e-mail. Sem testes (só documentos): confira apenas que `git status` mostra só os seus arquivos.
