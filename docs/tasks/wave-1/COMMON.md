# Onda 1 (Lote 0) — regras comuns a todas as tarefas

Leia este arquivo e o seu brief (`docs/tasks/<ID>.brief.md`). Não leia outros documentos além dos que o brief lista.

## Onde você trabalha
- Só no seu worktree e na sua branch (`task/<ID>-<slug>`), nascida de `int/ok-000`.
- Só escreve nos **arquivos próprios** do brief, mais `docs/tasks/<ID>.handoff.md`. Precisa de outro arquivo: pare e reporte.
- `git add` sempre por caminho explícito (nunca `-A` nem `.`). Nunca commite `docs/artifact.sha256`, `node_modules`, `.cache`.
- Commit `wip:` a cada passo verde; commit final com mensagem descritiva em inglês (padrão do repositório).

## Ambiente
- Bun 1.4.4: comece cada comando com `export PATH=/tmp/claude-0/-workspace/cee133f0-7df3-45f9-b096-ffa6107dbaa8/scratchpad/bun144/node_modules/.bin:$PATH;`
- Um arquivo de teste: `bun --no-env-file test tests/<arquivo>`. Typecheck: `bun --no-env-file run typecheck`.
- **Execução pesada** (suíte completa, Chromium, `f1-accept hermetic`): uma por vez na máquina, sempre assim:
  `flock /worktrees/.ck-gate.lock <comando>`. A trava envolve **cada execução**, não um laço inteiro.
- A VM tem 4 vCPU, 3,9 GiB, sem swap. Antes de execução pesada: `awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo`; abaixo de 1000, espere.

## Proibido (pare imediatamente e reporte se algo exigir)
- Escrever em `/workspace`, em worktree ou branch de outro, em qualquer `data/`.
- `git push`, merge, rebase de branch alheia, `git worktree prune`, `git gc`, `git clean`, `git stash`, `git reset --hard` fora do seu worktree, apagar branch, marca ou worktree.
- Rede; `msb`; `systemctl` (exceto como **texto** dentro de script que você escreve); iniciar o Cockpit na porta 8787; `claude` ou `codex` com prompt ou login; qualquer variável de chave de API.
- Abrir, imprimir, copiar ou resumir arquivo de credencial (`~/.claude/.credentials*`, `~/.codex/auth.json`, `.env`, chaves) ou banco de dados do operador.
- Corrigir teste que falha fora do seu escopo: registre e pare.

## Parar e devolver
- Segunda falha pela mesma causa. Escopo que não cabe nos arquivos próprios. Contexto longo demais: não continue no escuro, feche com handoff.
- Tokens são limite, não meta: leia trechos (`grep -n`, `sed -n`), não arquivos inteiros sem necessidade.

## Evidência
Rótulos: **[V]** verificado por comando ou leitura de código nesta sessão · **[M]** medido · **[I]** inferido · **[H]** hipótese · **[A]** atestado do operador. Só afirme o que executou. `NOT_VERIFIED` nunca vira `PASS`.

## Handoff (`docs/tasks/<ID>.handoff.md`, em português, até 60 linhas)
Estado (pronto para revisão / bloqueado / parcial) · o que foi feito · comandos executados e resultado · o que **não** foi verificado · bloqueios · próxima ação · `MemAvailable` no início e no fim · duração aproximada.

## Resposta final ao coordenador (até 30 linhas)
Branch, SHA do último commit, arquivos alterados, testes executados com resultado, o que não foi verificado, bloqueios, e qualquer coisa que o coordenador precise decidir.
