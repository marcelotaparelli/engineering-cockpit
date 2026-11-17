# SEC-01a — Desenho da instalação por release e dos dados fora do repositório (ADR-0011)

**Antecipada pelo operador no GO do Lote 0** (decisão adicional 2). Era do Lote A; só documento, não muda a propriedade de segurança da onda.

| | |
| --- | --- |
| Risco | R3 (só documento; decide o que roda no host do operador) |
| Modelo / effort | Opus / high · sessão nova · sem `/compact` |
| Base / branch / worktree | `int/ok-000` · `task/SEC-01a-release-adr` · `/worktrees/ck-SEC-01a` |
| Arquivos próprios | `docs/adr-0011-instalacao-por-release.md` (novo) |
| Teto de tokens | 250 mil (limite, não meta) |
| Revisão | coordenador lê inteiro; **aprovação do operador exigida antes de SEC-01b** |

## Objetivo
Separar a instalação operacional do código mutável de desenvolvimento, sem mudar como se desenvolve.

## Fatos de partida
- **[A]** A unidade systemd usa o repositório compartilhado como `WorkingDirectory` e `ExecStart`; o serviço estava inativo na consulta. Esse repositório é montado nas VMs de desenvolvimento (virtiofs), onde agentes escrevem.
- **[A] Condição do operador:** preservar integralmente o desenvolvimento via Microsandbox e volumes montados. Separar **apenas** a instalação operacional.
- **DH-03:** release operacional isolado; dados persistentes fora da árvore Git acessível pelos agentes; não migrar a instalação atual sem auditoria e volta.

## Ler (só isto)
- `docs/architecture/TASK-BACKLOG.md` fichas SEC-01a e SEC-01b; `docs/architecture/MASTER-EXECUTION-PLAN.md` seção HUM-04 (linhas 275-280); `docs/architecture/DECISIONS.md` §0.
- `docs/architecture/ARCHITECTURE-AUDIT.md`: só o achado S1 (`grep -n "S1" `).
- Código: `tools/systemd/cockpit.service`, `src/service.ts`, `scripts/service.ts`, `scripts/cockpit`, `src/config.ts` (raiz e diretório de dados), `src/artifact.ts`, `docs/adr-0003-f1-sessao-deslizante-e-servico.md` (só o que trata da unidade).

## Deve decidir
1. Como nasce um release: de que referência (tag, commit), copiado como (`git archive`), para onde, com que dono e modo; como `artifact --check` prova que a cópia é o commit aprovado.
2. Como a unidade aponta para o release; troca de release e volta ao anterior (dois releases lado a lado, ponteiro).
3. Dados: `COCKPIT_DATA_DIR` e seu padrão quando instalado; o que acontece no modo desenvolvimento (não muda).
4. `bun` e `msb` por caminho absoluto, com dono e modo conferidos.
5. O que `doctor` passa a recusar (raiz ou dados dentro de árvore Git gravável) e como se detecta isso sem falso positivo no desenvolvimento.
6. **Roteiro de migração e de volta**, com ensaio em instância isolada: dados **copiados, não movidos**; precondições (backup verificado por DATA-01, HUM-01 arquivada); cada passo com o comando de volta.
7. O que **não** muda: fluxo de desenvolvimento, worktrees, VMs, launchers, volumes.

## Restrições
- Só documento. Nenhum comando no host, nenhuma migração.
- Não decide formato de backup (DATA-01a, em paralelo): só exige "backup verificado" como precondição.
- O que depender de fato do host ainda não coletado (caminho de `bun`/`msb`, `EnvironmentFiles`, se o diretório de dados é montado em VM) fica [H], com o passo de HUM-01 que responde.
- Sem complexidade que não se pague: sem empacotador, sem contêiner, sem atualização automática.

## Aceite
Cada decisão aponta para `arquivo:linha` ou declara hipótese; roteiro de migração e de volta numerado; lista do que SEC-01b implementa e dos testes que terá de ter; lista do que o operador precisa aprovar.
