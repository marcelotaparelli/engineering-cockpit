# OPS-01 — revisão de segurança independente (rodada 2, delta)

**Revisor:** Opus / high, o mesmo da rodada 1, sessão separada do autor · **Commit revisado:** `1229372` (coletor fixado em `e10fa16`) · **SHA-256 do coletor revisado:** `e4eb6bce46fba74f6ddfda8cf1570c40070ee9b6a84deaf8e9f0d615bc4421b4`
**Veredito:** aprovado com correções obrigatórias (N1 a N4). **O coletor continua não liberado.**

Método: as sondas da rodada 1 reexecutadas e sondas novas, em modo de teste (esta VM roda como root); para os passos 2 e 3, uma cópia do repositório extraída do commit (o manifesto confere) com o Bun real, e um repositório falso com Bun falso. [M] sonda executada · [V] leitura · [I] inferido.

## Achados da rodada 1

| # | Estado | Prova |
| --- | --- | --- |
| 1. Valores nos launchers | parcial | [M] os 13 formatos da rodada 1 não saem mais; formatos novos saem (N3) |
| 2. Launcher que é link simbólico | fechado | [M] ignorado e registrado. Um link físico para a credencial ainda seria lido [I] |
| 3. `msb list` em JSON compacto | parcial | [M] o campo `env` não sai mais; `name` e `state` aninhados em qualquer nível saem (N3) |
| 4. `find` que falha | fechado | [M] `NOT_VERIFIED`, código 2 |
| 5. Cache do Bun no `HOME` | fechado | [M] zero arquivos novos |
| 6. Teste estático | aberto | [M] as 11 mutações antigas são rejeitadas; 10 novas passam (N4) |
| 7. `--print` e documento | parcial | [M] `--print` não executa nada; a ajuda lista o que os passos 2 e 3 fazem por baixo. Faltam a conexão TCP do `doctor` e o `bunfig.toml`; `docs/arch/hum-01.md:58` afirma algo falso (N2) |
| 8. Baixos | fechado | [M] todos |

## Achados novos

| # | Severidade | Onde | Cenário | Correção mínima sugerida |
| --- | --- | --- | --- | --- |
| N1 | alto | `scripts/hum-01-collect.sh:185,308,315` | [M] Um `bunfig.toml` não rastreado no checkout, com `preload`, é executado pelo passo 2 mesmo com o manifesto conferido (o manifesto só lista arquivos rastreados) | Passar configuração vazia ao Bun, ou recusar se o arquivo existir |
| N2 | alto | `:283-287` | [M] Sem `bun` no `PATH`, ou com o `bun` do `PATH` apontando por link para dentro do repositório, o coletor cai no Bun de `tools/runtime`, um binário que o manifesto não cobre. Contraria a decisão "nada executa sem conferência" e o documento | Sem recuo para o repositório; conferir a versão |
| N3 | médio | `:132,162,166,167` | [M] Os padrões de extração capturam valores: `-v` de qualquer comando (`mysql -v -p<senha>` vira "origem de volume"); `src=` dentro de qualquer palavra (`token_src=<valor>`); `-e VALOR` (`echo -e <valor>`) vira "nome de variável"; `name`/`state` aninhados em JSON | Só linhas com `msb`; exigir `origem:destino`; vocabulário fixo para estado; formato de nome de VM |
| N4 | médio | `tests/hum-01-collect.test.ts:83,89,102,118-119` | [M] Dez mutações proibidas passam pelo verificador: comando em segmento terminado em `;;`; `sed` com comando `e` (executa) ou `w` (escreve fora); `sort --compress-program`; variável que recebe o caminho do token e é lida por `grep -f` ou `date -f`; variável aceita como primeira palavra; redirecionamento com `..`; `export LD_PRELOAD`; função com `"$@"` | Examinar segmentos `;;`; proibir `sed` com `e`/`w`/`r`; lista fechada de argumentos; atribuições só a variáveis conhecidas; sem `..` em redirecionamento |
| N5 | baixo | `:115,499,508` | [M] O modo de teste só aparece na saída padrão e no relatório; `status.tsv` e o código de saída são iguais aos de uma leitura real | Marcar o modo em `status.tsv` |
| N6 | baixo | passos 2 e 3 | [I] Corrida entre conferir o manifesto e executar | — |
| N7 | baixo | documento | O procedimento dos passos 2 e 3 depende de um hash que o documento não traz | — |

## Sobre a execução da suíte com 52 falhas relatada pelo autor
O arquivo de teste do coletor tem 35 testes; pelo menos 17 falhas vieram de outros arquivos [M]. Ele não usa porta, usa diretório temporário único e faz cerca de 7 mil `fork` por execução. Hipótese [I]: falta de PIDs (`pid_max` 4096 com mais de mil zumbis) ou estouro de tempo sob carga; não é defeito deste arquivo.

## Não verificado
Arch, `msb` e `systemd` reais; modo normal com usuário não root (só as recusas); passo 3 contra serviço vivo; a corrida de N6.
