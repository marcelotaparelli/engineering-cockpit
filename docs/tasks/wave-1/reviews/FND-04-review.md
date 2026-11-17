# FND-04 — revisão independente

**Revisor:** Sonnet / medium, sessão separada do autor · **Commit revisado:** `c0e1d21` · **Veredito:** aprovado.

| Item | Executado | Resultado |
| --- | --- | --- |
| Causa do teste de sessão | Cópia temporária do teste com o relógio forçado a avançar 1 ms por chamada dentro do auxiliar | [M] O auxiliar antigo falha no caso "4 min / 4 min" com "Sessão expira em 4 min sem atividade" em vez de "(limite de 12 h)"; o novo passa. O mecanismo está provado; que tenha ocorrido na intermitência real continua [I] |
| Outros usos de relógio real nos testes de sessão | Leitura | [V] Linhas 33-34 e 920 usam prazos de 30 min e 12 h: 1 ms não inverte nada |
| Arquivo do visual | `git diff` contra `feat/auth-profiles-p0` e `feat/autopilot-1` | [V] Vazio nos dois: idêntico byte a byte |
| O `until()` não esconde falha real | Leitura | [V] Condição que nunca se cumpre ainda devolve `false` no prazo e reprova. Não executado com condição forçada |
| Visual, 30 execuções sob trava | 30 execuções com Chromium | [M] 30/30, 23 checks cada, 5,2 a 5,8 s; carga de 1 min de 0,29 a 1,85; menor `MemAvailable` 2 785 MB |
| Suíte completa e typecheck | No commit revisado | [M] 532 pass, 0 fail, 156 s; typecheck sem erros |

**Em aberto:** a falha única do primeiro lote do builder (login não apareceu em 6 s) não foi reproduzida; hipótese de limite de tempo sob carga não testada com carga alta. Vira a tarefa FND-04b.
