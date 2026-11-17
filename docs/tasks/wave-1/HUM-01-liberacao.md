# HUM-01 — liberação do coletor para o operador

**Data:** 2026-11-17 · **Liberado pelo coordenador** depois de quatro rodadas de revisão de segurança Opus / high (veredito final: aprovado, sem achado alto nem médio aberto; [reviews/OPS-01-review-3.md](reviews/OPS-01-review-3.md)) e do gate oficial de integração PASS ([gates/int-ok-011-gate-result.md](gates/int-ok-011-gate-result.md)).
**A execução é ato do operador.** Nenhum agente roda nada no Arch.

## Valores de aprovação (o que você confere)

| Item | Valor |
| --- | --- |
| Commit integrado (`int/ok-011`, em `integration/next`) | `f59ca1c179072618b0ee4dfc144e911257039224` |
| Commit que fixou o coletor na branch da tarefa | `fd6296eda6d224751cca1c95847e5bbb591c004e` |
| SHA-256 de `scripts/hum-01-collect.sh` (igual nos dois commits) | `24e000fbf72c1dbd9084b9f40e3167be3fc5e8d37e7d6386460f9fcb5c812a87` |

Os dois commits estão no repositório compartilhado (conferido por `git cat-file -e`).

## Procedimento
O procedimento completo está em `docs/arch/hum-01.md` (seção "Procedimento do operador"). Resumo:

1. `mkdir -m 700 ~/hum01 && cd ~/hum01`
2. `git -C <repositório compartilhado> show f59ca1c179072618b0ee4dfc144e911257039224:scripts/hum-01-collect.sh > hum-01-collect.sh`
3. `sha256sum hum-01-collect.sh` — tem de ser o valor da tabela acima; se não for, **pare**.
4. `sh hum-01-collect.sh --print` — lista cada comando, sem executar nada.
5. `env -i HOME="$HOME" XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR" PATH="/usr/bin:/bin:<dir do msb>:<dir do bun>" sh hum-01-collect.sh --out ~/hum01/out-$(date +%Y%m%d-%H%M)`
6. `cd <out> && sha256sum --check --strict MANIFEST.sha256`; leia os arquivos (poucos e curtos) antes de entregar.

## O que este coletor NÃO responde (escopo reduzido de propósito)
Saúde pelo `doctor` e aceite real da F1 (ato separado, descrito em "Fora deste coletor"); nomes de variável, flags e origens de volume dos launchers (só contagens); nomes de VM (só contagem por estado); nomes das outras chaves do `cockpit.env`; pid e tempo de vida dos processos de VMM. A pergunta do ADR-0011 sobre volumes fica respondida por contagem de linhas que citam `.local` ou `.config`.

## Riscos residuais declarados
- **O passo 2 usa o `git` do host sobre o repositório compartilhado**, cuja configuração (`.git/config`) as VMs de desenvolvimento conseguem escrever. A conferência do SHA-256 pega um arquivo errado, mas não impede que uma configuração adulterada do Git execute algo no momento do `git show`. É a mesma exposição que existe a cada uso do `git` nesse repositório (achado S1, que o ADR-0011 trata). Se quiser evitar: copie o arquivo por outro caminho que não passe pelo `git` desse repositório e confira o SHA-256 do mesmo jeito.
- Hipóteses não verificadas: formato real de `msb list` e de `systemctl show`; nomes dos processos de VMM; `systemctl --user` funcionando sob `env -i` só com `HOME`, `XDG_RUNTIME_DIR` e `PATH`. Em qualquer delas o passo dá `NOT_VERIFIED`, nunca um resultado falso.
- Três achados baixos ficam para a onda seguinte (OPS-01b): `set +xv` na primeira linha; `[`/`test` no `unset -f`; fixar o texto de três funções no verificador. Os dois primeiros já são neutralizados pelo `env -i` do passo 5.
