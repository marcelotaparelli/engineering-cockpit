# Mission Control MC-1 — evidência em SIMULAÇÃO (2026-11-09)

**Não é homologação no Arch.** Chromium headless numa VM Debian contra um Cockpit **simulado** composto em processo (`tests/support/mission-cockpit.ts`): Codex e Claude simulados, projetos e inventário MSB em memória, porta e dados próprios. Nada executado, nenhuma VM, nenhum `msb`, nenhuma quota. Os textos dos agentes são do simulador.

Comando: `CHROMIUM=/usr/bin/chromium bun scripts/mission-control-visual-check.ts <dir>` na branch `feat/mission-control-1`. Resultado desta rodada: **33/33 PASS** (`visual-check.jsonl`).

| Arquivo | Conteúdo |
| --- | --- |
| `p1-1-mission-control-1440.png` | Tela inicial com quatro situações: execução aguardando aprovação ("Agora: Comando · bun test"), execução do Claude em andamento, execução não confirmada (tracejada, "sem confirmação desde", "Abrir e reconciliar") e execução concluída numa VM parada |
| `p1-2-mission-control-after-approval.png` | Depois de aprovar na faixa: execução concluída, com resultado e contagem |
| `p1-3-mission-control-health.png` | Saúde do sistema: contadores desde o início do Cockpit; CPU/memória "indisponível" |
| `p1-4-mission-control-390.png` | Mobile 390 px: pendências primeiro, depois projetos; cabeçalho em 2 linhas |

Observação honesta: em 2 de 26 rodadas, o console registrou um `404` de rede ("Failed to load resource"), enquanto todas as checagens funcionais passaram. O recurso não foi identificado; depois disso, o roteiro passou a registrar o status de cada requisição e 20 rodadas seguidas passaram limpas. Fica como intermitência não diagnosticada.
