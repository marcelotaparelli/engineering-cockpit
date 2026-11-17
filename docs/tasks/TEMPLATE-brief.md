# <ID> — <título curto>

> Modelo de brief. Copie para `docs/tasks/<ID>.brief.md` e preencha. Remova estas linhas de instrução.

| | |
| --- | --- |
| Risco | _R0 a R3, conforme a tabela da §7.1 de `docs/architecture/MULTI-AGENT-EXECUTION.md`; na dúvida, suba um nível._ |
| Modelo / effort | _modelo e effort do papel (`.claude/agents/`), e "sessão nova · sem `/compact`"._ |
| Base / branch / worktree | _última marca `int/ok-NNN` · `task/<ID>-<slug>` · `/worktrees/ck-<ID>`._ |
| Arquivos próprios | _lista exata de caminhos; arquivo novo marcado "(novo)". Nada fora dela._ |
| Teto de tokens | _classe do papel, com "(limite, não meta)"._ |
| Revisão | _quem revisa e em que nível (R1 Sonnet, R2 Sonnet ou Opus, R3 Opus + delta)._ |

## Objetivo
_Uma ou duas frases: o que a tarefa entrega e por que._

## Ler (só isto)
_Lista de trechos a ler, com linhas ou seções (`grep -n`, `sed -n`). Nada além disto._

## Fatos e restrições
_Fatos já verificados, com rótulo de evidência [V], [M], [I], [H] ou [A], e proibições específicas da tarefa._

## Testes
_Comandos exatos: teste de um arquivo, typecheck e, se houver, execução pesada sob `flock /worktrees/.ck-gate.lock`._

## Parar e escalar
_Condições de parada específicas da tarefa e para quem escalar (ver `CLAUDE.md`, "Quando parar e devolver")._

## Aceite
_Critérios verificáveis. Cada um cita o teste ou o comando que o prova. O que não puder ser verificado é dito no handoff._
