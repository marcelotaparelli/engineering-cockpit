# HUM-01 — executada com evidência parcial

**Estado:** EXECUTADA COM EVIDÊNCIA PARCIAL. **Fonte:** atestado do operador **[A]** (2026-11-17). O diretório de saída fica no host, fora de árvore Git e fora do que as VMs de desenvolvimento alcançam (conferido daqui: o caminho não existe nesta VM), então o coordenador **não leu os arquivos**; o que segue é o resumo atestado.

| Item | Valor [A] |
| --- | --- |
| Coletor | o liberado em `int/ok-011` (SHA-256 `24e000fb…812a87`) |
| Código de saída | 2 (algum passo `NOT_VERIFIED`) |
| Diretório de saída | `/home/dev/hum01/out-20261117-140952-612478` |
| `MANIFEST.sha256` | todos os arquivos conferidos |
| `OBSERVED` | unit (passo 1), `msb` (passo 4), credenciais só por `stat` (passo 6), capacidade (passo 7), processos de VMM (passo 8), ambiente do Cockpit (`COCKPIT_DATA_DIR`), binários (`bun`, `msb`), localização do `HOME` |
| `NOT_VERIFIED` | passo 5: `no_regular_launcher_read` |

## O passo 5: o que o resultado quer dizer [V pelo código do coletor, `scripts/hum-01-collect.sh:302-330`]
O passo só olha arquivos chamados `*sandbox*.sh` em três diretórios (`~/sandboxes/agent`, `~/bin`, `~/.local/bin`). `no_regular_launcher_read` sai quando nenhum arquivo regular foi lido. São três causas possíveis, e a própria saída já distingue entre elas: a última linha de `step5-launchers.txt` é `launchers_found=N not_read_hard_link=X skipped_symbolic_link=Y` (só números).

| Linha | Significado | Consequência |
| --- | --- | --- |
| `N=0` e `Y=0` | não há arquivo com esse nome nesses três diretórios: os launchers têm outro nome ou moram em outro lugar | a hipótese de nome e local do coletor estava errada [H]; basta o operador dizer o caminho ou o padrão de nome |
| `Y>0` | há launchers, mas são links simbólicos, ou o diretório é um link (o coletor não segue links, de propósito) | o operador diz para onde apontam; o coletor não lê |
| `N>0` e `X=N` | os launchers têm mais de um nome de arquivo (link físico) | idem |

## Verificação complementar proposta (não é nova auditoria)
1. **Um comando, sobre a saída que já existe:** ler a última linha de `step5-launchers.txt` (só contagens).
2. Conforme a linha, **uma** informação do operador: onde ficam e como se chamam os launchers. Com isso, uma tarefa pequena (OPS-01b) ajusta o padrão do passo 5 e o operador roda **só o passo 5** de novo, se quiser a contagem.

## O que depende do passo 5, e o que não depende
- **Não bloqueia o Lote 0** nem a decisão de mover `develop`.
- Depende dele: A3 (verbos do `msb` usados pelos launchers), necessário para o vínculo real do VM Manager (VM-01, VM-02); e a hipótese H1 do ADR-0011 (se `~/.local` ou `~/.config` são montados em alguma VM), necessária **antes de migrar a instalação** (HUM-04), não antes de aprovar o ADR.

## O que os passos observados destravam (quando o operador trouxer os valores)
A1 confirmado por medição; A5 e A6 (capacidade e estados do `msb list`); H3, H4 e H5 do ADR-0011 (diretório de dados em uso, origem de `bun` e `msb`, `HOME` em árvore Git). Os valores estão nos arquivos de saída; para usá-los no plano, o operador os informa ou copia os arquivos (que não contêm segredo, por construção) para `docs/evidence/`.
