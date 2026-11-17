# PROV-05 — revisão independente

**Revisor:** Sonnet / medium, sessão separada do autor · **Commit revisado:** `bb22559` · **Veredito:** aprovado com quatro correções obrigatórias, todas aplicadas em `34ed79b` e conferidas pelo coordenador no código.

**Confirmado:** ponto único de `spawn`, com `env -i`, `HOME` e `XDG_*` temporários e novos por chamada, `PATH` mínimo, stdin fechado e limite de 20 s [V]; conferência de nomes de variável antes de cada chamada, sobre o ambiente realmente passado [V]; alvo de remoção derivado só do local do script [V]; SHA-256 das fixtures recalculados e conferidos [M]; nenhuma ocorrência de caminho de `HOME`, usuário, e-mail ou padrão de token nas fixtures [M]; 14 linhas da tabela conferidas por sonda contra os esquemas e por leitura contra a ajuda e o código; contagens corretas (109 métodos de cliente, 10 pedidos do servidor, 86 notificações); nenhuma linha afirma comportamento ao vivo; script reexecutado com `git status` limpo [M]; typecheck limpo.

| # | Severidade | Achado | Correção em `34ed79b` |
| --- | --- | --- | --- |
| 1 | média | Em falha ou timeout de uma invocação, o script seguia e apagava `fixtures/contract/` versionado | Tudo é gerado num diretório temporário; qualquer falha retorna antes de tocar o destino; a troca só acontece com todos os arquivos presentes. Provado pelo autor com binário falso que sai com erro |
| 2 | baixa | Lista de invocações fechada por expressão regular, não por igualdade | Igualdade exata com a lista; caminho de saída do esquema conferido como interno ao diretório temporário |
| 3 | baixa | `--permission-prompt-tool` descrito como opção própria do Claude | Texto corrigido (só é citado na descrição de `--permission-prompts`); duas imprecisões menores ajustadas |
| 4 | baixa | `INDEX.json` não listava `INVOCATIONS.txt` | Listado; o índice declara que não lista a si mesmo |

**Não verificado pelo revisor:** se os CLIs tocam a rede ou o `HOME` real durante `--help` e a geração de esquema (sem `strace`; a evidência é o isolamento por construção); a suíte completa (roda no gate de integração).
