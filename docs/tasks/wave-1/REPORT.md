# Onda 1 (Lote 0) — relatório consolidado

Atualizado pelo coordenador a cada entrega verificável. Só entra aqui o que foi executado; o resto é dito como pendente.

## Base
- `develop`: `6cdab8498d9c7f09ee51859287eb66de989174c7` (conferido no início; não modificado).
- `integration/next`: criada em `6cdab84`, avançada por fast-forward até `ddebb14` (plano, só documentos), mais o commit de preparação. Marca `int/ok-000`.
- Decisões do GO: [DECISIONS §0.4](../../architecture/DECISIONS.md).

## Estado das tarefas

| Tarefa | Modelo / effort | Estado | Progresso comprovado | Bloqueio | Próxima ação |
| --- | --- | --- | --- | --- | --- |
| OPS-01 | Sonnet / medium | em execução (leva 1) | — | — | revisão Opus / high |
| FND-04 | Sonnet / low | em execução (leva 1) | — | — | revisão Sonnet / medium |
| INT-01a | Opus / high | em execução (leva 1) | — | — | conferência por amostra do coordenador |
| DATA-01a | Opus / high | em execução (leva 1) | — | — | leitura integral do coordenador |
| SEC-01a | Opus / high | brief pronto | — | — | abre na primeira vaga (antecipada, G2) |
| FND-03 | Sonnet / medium | aguardando | — | FND-04 integrada | brief na abertura |
| PROV-05 | Sonnet / medium | aguardando vaga | — | — | leva 2 |
| INT-02a | Opus / high | aguardando vaga | — | — | leva 2 |
| FND-01 | Haiku / medium | aguardando vaga | — | — | leva 2 |
| ORCH-01a | Sonnet / high | aguardando vaga | — | — | leva 3 |
| DATA-01b | Sonnet / high | aguardando | — | DATA-01a aceita; FND-03 integrada | leva 3 |
| HUM-01 | operador | aguardando | — | OPS-01 revisada e integrada | operador roda o coletor no Arch |

## Conflitos semânticos e dependências identificados antes de iniciar
1. **OPS-01 × ferramentas que só existem em branches.** Os passos 5 e 6 de HUM-01 citam `vm-cli-audit` e `tools/host/auth-audit.sh`, ausentes da base [V]. O brief manda reimplementar o equivalente de host no coletor ou extrair de SHA fixo, sem criar worktree no host.
2. **OPS-01 × checkout de instalação.** O serviço roda do repositório compartilhado [A]. O procedimento não pode trocar a branch desse checkout: o coletor é extraído de um commit para fora do repositório e conferido por hash.
3. **FND-04 × `feat/auth-profiles-p0` e `feat/autopilot-1`.** As duas já trazem o commit `9b35c56` em `scripts/brand-visual-check.ts` [V]. FND-04 porta a mesma mudança, byte a byte.
4. **DATA-01a × SEC-01a.** O backup não decide onde os dados moram (isso é o ADR-0011); o ADR-0011 não decide formato de backup. Os dois só se tocam na precondição "backup verificado antes de migrar".
5. **Gate pesado.** `scripts/gate.sh` ainda não existe (FND-03). Até lá, a fila única é `flock /worktrees/.ck-gate.lock`, imposta pelas regras comuns.
6. **Briefs.** Escritos os da leva 1 e o de SEC-01a. Os demais são escritos na abertura de cada tarefa, porque dependem do resultado das anteriores (FND-03 do que FND-04 achou; DATA-01b do ADR aceito).

## Capacidade e concorrência
Amostras em [capacity.log](capacity.log). Regra: FIRST-WAVE §7, sem teto fixo (G3).

| Momento | `MemAvailable` | Carga 1 min | Vagas de builder pela fórmula | Abertas |
| --- | --- | --- | --- | --- |
| antes da leva 1 | 3 288 MB | 0,05 | min(floor((3,21 − 1,2)/0,6), 4 − 1) = 3 | 2 builders + 2 de documento |

Disco livre na raiz: 804 MB [M]. É o recurso mais apertado: cada worktree de tarefa ocupa cerca de 24 MB (dependências por hard link). Não há PSI nesta VM (`/proc/pressure` ausente [V]); a pressão é lida por `MemAvailable` e carga.

## Tokens
Teto é limite, não meta. Medido = total informado pela ferramenta de agentes ao fim de cada um.

| Tarefa | Teto [H] | Medido [M] | Duração |
| --- | --- | --- | --- |
| OPS-01 | 250 mil | — | — |
| FND-04 | 80 mil | — | — |
| INT-01a | 250 mil | — | — |
| DATA-01a | 250 mil | — | — |

## Integração
| Marca | Commit | Conteúdo | Gate |
| --- | --- | --- | --- |
| `int/ok-000` | (este commit) | plano + briefs da leva 1; só documentos | G0; `artifact --check` PASS |

## Bloqueios e pendências do operador
- DH-16 (uma leitura dentro de VM, HUM-01b): continua aberta.
- Aprovação do ADR-0011 (SEC-01a) antes de SEC-01b.
