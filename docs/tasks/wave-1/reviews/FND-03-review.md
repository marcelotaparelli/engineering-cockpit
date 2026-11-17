# FND-03 — revisão independente (duas rodadas)

**Revisor:** Sonnet / medium, sessão separada do autor · **Commits revisados:** `065b7f3` (rodada 1) e `883cb2a` (delta; script em `5f31f1e`) · **Veredito final:** aprovado.
Restrição dada ao revisor: nada com Chromium nem gate real (tabela de processos finita nesta VM); só o aceite substituto de teste e sondas. [M] sonda executada · [V] leitura.

## Rodada 1: aprovado com correções obrigatórias

Confirmado [M]: três gates juntos entram em série, sem sobreposição; o uso manual `flock <arquivo> <comando>` e o gate se excluem nos dois sentidos; códigos 0, 1 e 2 em todos os casos testados (aceite sem relatório, relatório truncado ou malformado, morte do aceite: nunca 0); regra dos 400 MB nos limites exatos; aviso de 60 % sem alterar o código de saída; as cinco execuções `--task` registradas são coerentes; nada sensível na evidência.

| # | Severidade | Achado | Estado no delta |
| --- | --- | --- | --- |
| 1 | alta | `SIGKILL` no gate libera a trava enquanto o aceite órfão continua; um segundo gate entra em paralelo; o amostrador sobrevive em laço | fechado [M]: o aceite herda a trava; o segundo gate só entra depois que o aceite órfão termina; nenhum amostrador vivo |
| 2 | média | `TERM`/`INT` só tratados depois que o aceite termina | fechado [M]: `NOT_VERIFIED`, código 2, resultado válido, trava liberada. Um neto que se isola em sessão própria escapa do grupo, mas herda a trava (comportamento seguro) |
| 3 | média | Variáveis `GATE_TEST_*` fazem um gate mentir sem rastro | fechado com ressalva [M]: `test_overrides` no JSON, no `.md` e no resumo; `--integration` recusado com qualquer uma. Ressalva: ver achado novo 1 |
| 4 | média | Modos conflitantes ou repetidos e `--out` sem valor passam em silêncio | fechado [M]: código 2 com mensagem |
| 5 | baixa-média | `--out` reaproveitado lê relatório antigo como atual | fechado [M]: recusado, nada é apagado; em `--task`, aceite que sai com 1 sem passo do manifesto não verde dá FAIL |
| 6 | baixa | Leituras ilegíveis geram JSON inválido | fechado [M]: JSON sempre válido; `mem_readable` |
| 7 | baixa | Resumo cita o relatório do aceite como se fosse do gate | fechado [M] |

Regressões procuradas no delta: nenhuma encontrada [M] (fila, códigos, código de saída e saída do aceite preservados, caminho com espaço, nenhum processo vivo depois de um gate normal). `tests/gate.test.ts` 16/16; typecheck limpo.

## Achados novos do delta (não bloqueiam; ficam para a onda seguinte)

| # | Severidade | Onde | Achado |
| --- | --- | --- | --- |
| 1 | baixa-média | `scripts/gate.sh:143-149` | Em modo de teste com `GATE_TEST_ALLOW_INTEGRATION=1`, o JSON grava `"result":"PASS"` e o código de saída é 0, como num gate real; só `test_overrides` não vazio distingue |
| 2 | baixa | `:196,199-202` | Depois de `TERM`/`INT`, o gate demora cerca de 5 s a mais para sair (o vigia herda o trap que ignora o sinal) |
| 3 | baixa | `:48,105` | `pid_max` absurdamente grande pode estourar a aritmética da checagem de 60 %; sem efeito prático |
| — | observação [V] | — | `GATE_LOCK` apontando para outro arquivo fura a fila e não é marcado como substituição; `GATE_SAMPLE_SECS`, `PATH` e `CHROMIUM` não são registrados no resultado |

## Não verificado pelo revisor
O gate real com Chromium; processos reais do Chromium sob sessão própria; o caminho padrão da trava (só lido); `--integration` verde com os arquivos novos (provado pelo coordenador no ensaio de merge).
