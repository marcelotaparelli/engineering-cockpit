# FND-04b — Espera do login no teste visual sob carga

| | |
| --- | --- |
| Risco | R1 |
| Modelo / effort | Sonnet / low · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-008` · `task/FND-04b-visual-wait` · `/worktrees/ck-FND-04b` |
| Arquivos próprios | `scripts/brand-visual-check.ts` |
| Teto de tokens | 80 mil (limite, não meta) |
| Revisão | Sonnet / medium |

## Objetivo
Saber, por medição, se o teste visual de marca falha por limite de tempo quando a máquina está carregada, e corrigir só isso.

## Fatos
- Em FND-04, o visual deu 89 de 90 execuções verdes. A única falha [M]: a tela de login não apareceu em 6 s depois do `Page.navigate` (checks de logo e favicon falharam, depois exceção em `credential`), com outros agentes usando a máquina. O revisor não reproduziu com carga baixa (carga de 1 min até 1,85).
- A espera é o `until(...)` das linhas 68-69 de `scripts/brand-visual-check.ts`, com o limite padrão de 6000 ms [V pelo revisor; confira].
- A correção de FND-04 (o `until()` trata exceção durante o carregamento como "ainda não") já está na base e é idêntica à de `feat/auth-profiles-p0` e `feat/autopilot-1`. **Não toque nessa linha**: mude só outros trechos, para a junção com aquelas branches continuar limpa (confira com `git merge-tree --write-tree HEAD feat/auth-profiles-p0`).

## Ler (só isto)
`CLAUDE.md`; `scripts/brand-visual-check.ts`; como `scripts/f1-acceptance.ts:77` o chama (`CHROMIUM=/usr/bin/chromium`).

## Método
1. **Reproduzir antes de mexer.** Rode o visual sob carga artificial de CPU: quatro laços ocupados (`sh -c 'while :; do :; done' &`, um por vCPU), **criados e encerrados dentro da mesma trava** de cada execução (`flock /worktrees/.ck-gate.lock sh -c '…'`), para a carga nunca vazar para o gate de outra tarefa. Confira que os laços morreram ao fim de cada execução (`pgrep`). 20 execuções. Registre resultado, duração e a espera que estourou.
2. Se reproduzir: aumente só o limite das esperas de carregamento da página (o mínimo que resolver; o revisor sugeriu 15000 ms nas linhas 68-69) e repita as 20 execuções sob a mesma carga. Depois 20 sem carga.
3. Se **não** reproduzir em 20 sob carga: não mude nada, registre "não reproduzido sob carga de CPU" e pare. Não invente outra causa.

## Testes
As execuções acima; typecheck. Não rode a suíte completa (o arquivo é um script visual; o gate de integração cobre).

## Aceite
Tabela das execuções (antes e depois, com e sem carga) no handoff; a causa dita como [M] se reproduzida, ou "não reproduzido"; `merge-tree` contra as duas branches sem conflito no arquivo; nenhum laço de carga vivo ao terminar.
