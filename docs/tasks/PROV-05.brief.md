# PROV-05 — Contrato contra os CLIs reais, sem login e sem prompt

| | |
| --- | --- |
| Risco | R1 |
| Modelo / effort | Sonnet / medium · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-001` · `task/PROV-05-cli-contract` · `/worktrees/ck-PROV-05` |
| Arquivos próprios | `scripts/cli-contract.ts`, `fixtures/contract/**`, `docs/providers/contract-2026-11-17.md` (novos) |
| Teto de tokens | 250 mil (limite, não meta) |
| Revisão | Sonnet / medium |

## Objetivo
Responder, só com o que os binários instalados expõem **sem login e sem enviar prompt**, o que o Cockpit pode saber e controlar em cada CLI. É a base da guarda de cobrança (SEC-06) e da política de aprovação (SEC-03).

## Isolamento obrigatório (não negociável)
Todo comando de `codex` ou `claude` roda **só** pelo script, assim: ambiente vazio (`env -i`), `HOME` e `XDG_*` apontando para um diretório temporário novo e vazio, `PATH` mínimo, e a conferência, antes de cada chamada, de que nenhuma variável com `API_KEY`, `TOKEN` ou `AUTH` no nome existe no ambiente passado. Com isso o CLI não enxerga nenhuma credencial desta máquina e não consegue gravar na configuração real. Você **não** lê `~/.claude`, `~/.codex` nem nenhum arquivo de credencial.

Lista fechada de invocações: `--version`; `--help` (inclusive de subcomandos); geração de esquema que o próprio `--help` documente como local (por exemplo, a do app-server do Codex). **Nunca:** `claude -p`, `claude` interativo, `codex exec`, `login`, `logout`, `mcp`, qualquer subcomando que abra sessão ou converse. Tempo máximo de 20 s por chamada; stdin fechado.

**Parar:** se um subcomando pedir login, abrir navegador, esperar entrada ou tentar rede de forma visível, interrompa, registre e não contorne.

## Ler (só isto)
- `docs/architecture/FIRST-WAVE.md` ficha PROV-05 (as perguntas e o aceite).
- `docs/reviews/auth-profiles-p0.md` §5 (cobrança) e os achados F1–F3: dizem que perguntas de contrato ficaram em aberto (`account/read` do Codex e seus tipos de conta; `apiKeySource` no `init` do Claude; `apiKeyHelper`).
- No código, só o necessário para saber o que o Cockpit usa hoje: `src/codex-protocol.ts` e `src/claude-protocol.ts` (nomes de métodos, pedidos e notificações tratados e ignorados).
- Binários: `/root/.npm-global/bin/codex`, `/root/.npm-global/bin/claude`.

## Deve responder, com fonte ou "não exposto"
Por CLI: (1) como saber o método de autenticação **antes** de enviar o primeiro prompt; (2) opções de sandbox e de permissões que o protocolo estruturado aceita; (3) pedidos e notificações que existem no esquema e o Cockpit ignora; (4) modelo e effort por turno; (5) comando de compactação; (6) versão observada contra a versão que o projeto fixa.

## Entrega
- `scripts/cli-contract.ts`: reexecutável, grava as saídas em `fixtures/contract/` (só texto de ajuda e esquemas; nada do diretório `HOME` temporário), com um índice dos arquivos e SHA-256.
- `docs/providers/contract-2026-11-17.md`: a tabela de respostas; cada linha aponta arquivo de esquema e caminho dentro dele, ou "não exposto".

## Testes
Typecheck; suíte completa uma vez no fim, sob `flock` (os arquivos novos em `fixtures/` e `scripts/` não podem quebrar teste existente).

## Aceite
Cada linha da tabela tem arquivo e caminho, ou "não exposto". Nenhuma afirmação sobre comportamento ao vivo (isso é HUM-08). O handoff lista cada invocação feita.
