# Revisão semântica — `feat/vm-manager` (`d375b55`) contra `develop` (`6cdab84`)

Tarefa INT-02a · revisor somente leitura · 2026-11-17 · base do relatório `int/ok-001` (`80ae6b8`) · base comum da branch `1a214d6`.
Rótulos: **[V]** lido nesta sessão · **[M]** executado/medido nesta sessão · **[I]** inferido · **[H]** hipótese.
Linhas `arquivo:linha` são da ponta da branch (`d375b55`), salvo indicação. Nenhuma afirmação aqui é de comportamento ao vivo: não há `msb`, launcher nem VM nesta máquina.

## 1. Veredito geral

1. **Integrável desligada com ressalvas, não "idêntica a develop"**: com `COCKPIT_VM_MANAGER` ausente nenhum código novo executa `msb`, nenhum arquivo é criado, a descoberta devolve os mesmos `vms`/`ignored` e o núcleo de execução não muda (a trava de VM fica vazia) [V]. Mudam o status HTTP de `POST` nas rotas novas (404 em vez de 405), o campo `vm_manager:false` em `/api/catalog`, a recusa de partida com valor da variável ≠ `on`/`off` e um subcomando novo (`vm-cli-audit`) que roda `msb <sub> --help` fora da flag (§2, V6, V7).
2. **Não pode ser ligada** como está: `delete` passa por cima de execução `unknown` com a "ciência" do operador, contra DH-04/DA-11 (V1, [M]); os comandos de ciclo de vida ficam fora do ledger de processos (V2); o kill de grupo no tempo limite atinge o que o comando deixou no grupo, sem a condição que o comentário promete (V3); a verificação pós-comando só olha a VM alvo, então um verbo mal escopado que toque a VM reservada não é detectado (V4).
3. Antes de INT-02 (desligada) exigem-se só correções de documentação (V6) e testes de "desligado" que hoje não existem (§6). V1–V5 bloqueiam **ligar**; V1 é decisão já tomada (DH-04), não opção.

Achados: **1 alto · 4 médios · 5 baixos · 3 informativos** (13).

## 2. Tabela por arquivo (os 12 arquivos existentes modificados)

| Arquivo | Desligada idêntica a `develop`? | Invariante tocado | Veredito |
| --- | --- | --- | --- |
| `src/execution.ts` | **sim por leitura** — `#vmLocks` só é preenchido por `lockVm` (`:270-279`); `lockVm`, `releaseIdleVm` e `vmActivity` só são chamados por `src/vm-manager.ts` [V `git grep`]; com o conjunto vazio, `projectBusy` (`:205`), `revalidate` (`:304,306`) e `#ensure` (`:598`) não mudam. A recusa em `#ensure` vem antes de `sent = true` (`:556-563`), então nunca gera `unknown` [V]. Sem teste que compare as duas versões; suíte existente verde (§8) | envio no máximo uma vez; `unknown` sem evidência; aprovação | ok desligada; V1, V5 ligada |
| `src/parser.ts` | **sim** — a validação de cada linha é byte a byte a de `develop` (`:28-38`); só acrescenta `details` (imagem cortada em 256, `created_at`) ao retorno (`:55,66`). Mesmo conjunto aceito/recusado, mesmos `vms` e `ignored` [V]. Testes de parser da suíte verdes [M] | descoberta de todos | ok |
| `src/discovery.ts` | **sim** — guarda `details` só em memória (`:21-22,49`); o `Snapshot` gravado é o mesmo [V]. Único leitor de `details`: `vm-manager.ts:189,448` [V `git grep`] | descoberta de todos | ok |
| `src/index.ts` | **sim por leitura, não provado por teste** — sem flag: `vmHost = null` → `readOutput` igual (`:56-57`); nenhum `VmAuditStore`, `VmManager` ou `HostVmRunner` (`:76-94`); `startServer` sem `vmManager` (`:95`). Os módulos novos são importados sempre (`:24-29`), mas não têm efeito no carregamento [V]. O teste de processo real (`tests/vm-audit-and-startup.test.ts:90`) só confere `GET /api/vm-manager` = 404 e `vm_manager:false` [M]; não compara o inventário do mock, ao contrário do que diz `docs/vm-manager.md:195` (R10) | ambiente do `spawn` (inalterado desligado) | ok; V2 ligada; falta teste (§6) |
| `src/server.ts` | **não** — `POST /api/vm-manager`, `…/plans`, `…/execute` desligadas → **404**; em `develop` qualquer `POST` sem rota → **405** com `Allow: GET` [M sonda P2: `post_plans 404`, `post_unknown 405`]. `/api/catalog` ganha `vm_manager` (`:401`). Os códigos novos em `CONFLICTS`/`errorStatus` (`:132-149`) só são produzidos pelo VM Manager [V `git grep`] | — | aceitável; V6 |
| `src/config.ts` | **não** — ausente = `off` (teste [M]); valor ≠ `on`/`off` (inclusive vazio, `false`, `ON`) recusa a partida com `invalid_vm_manager` (`:54-55`) [M sonda P3]; `develop` ignoraria. `COCKPIT_VM_LAUNCHERS_FILE` é ignorada desligada (`:56-57,71`) [V + teste] | — | ok; V6 |
| `src/catalog.ts` | **não** — campo novo `vm_manager:false` em toda resposta (`:80`) [V + teste] | — | ok |
| `scripts/cockpit` | **não** — subcomando novo `vm-cli-audit` (`:54`), disponível com a flag desligada; no Arch com `COCKPIT_MODE=host COCKPIT_HOST_CONFIRMED=yes` executa `msb` (V7) | `msb` com verbo que altera estado (só `--help`) | corrigir/documentar; V7 |
| `public/app.js` | **sim no visível** — com `vm_manager` falso os textos caem nos de `develop` (`:574`, `:611-613` repete a frase do HTML) e `/api/vm-manager` não é pedido (`:595`); teste "with the manager off nothing is fetched" [M] | honestidade do dado exibido | ok desligada; texto da ciência (`:900`) errado ligado (V1, V5) |
| `public/index.html` | **sim no visível** — a frase vira `<span id="catalog-vm-note">` com o mesmo texto; a seção nova nasce `hidden` [V] | — | ok |
| `public/style.css` | **sim** — só classes novas `.vm-*` [V] | — | ok |
| `tests/f2-m1-adversarial.test.ts` | não se aplica ao produto. A guarda estática passa a aceitar `vm-runner.ts` com **exatamente uma** chamada, de texto fixo `process.kill(-child.pid, "SIGKILL")` (`:53-56`). Passa [M] | guarda de `process.kill` | aceitável como guarda textual; a semântica revisada é V3 |

Prova agregada: suíte completa na ponta da branch sob `flock` (§8). Ela prova que os testes de `develop` (na base `1a214d6`) continuam verdes; **não** prova identidade desligada (nenhum teste compara as duas versões) e **não** cobre os 8 commits de `develop` que a branch não tem (§5).

**O que a exceção nova da guarda permite, exatamente** [V]: SIGKILL a um **grupo de processos inteiro** (pid negativo), não a um filho; em um único ponto, `killGroup` (`src/vm-runner.ts:174-177`), cujo único chamador é `HostVmRunner.run` dentro de `if (timedOut)` (`:141-142`); só alcançável com a flag ligada, em modo host, no Arch (`assertArchHost`, `:82`). O grupo é o que o próprio runner criou: Bun com `detached: true` faz `setsid` (filho = líder de sessão e de grupo) [M sonda p1-detached: `pgrp = session = pid do filho`]. A guarda é textual: não confere quem chama `killGroup`, nem impede `child.kill(` em arquivos novos (a lista de `.kill(` proibido continua só com os seis arquivos antigos) nem aliases (`const k = process.kill`) — limite já existente, não introduzido aqui.

## 3. Achados

| # | Sev. | Onde | Cenário de falha concreto | Verificação |
| --- | --- | --- | --- | --- |
| V1 | **alta** | `src/vm-manager.ts:301-307,431`; `public/app.js:900`; `docs/vm-manager.md:87` (C8) | **Ligada.** Execução Codex em `codex-alpha` cai para `unknown` (transporte perdido; o CLI pode estar vivo na VM). O operador pede `delete`, marca a ciência do run e digita `excluir codex-alpha`: o comando de exclusão roda, a VM some, o run fica `unknown` para sempre e a evidência ("VM parada" observada) não existe mais. DH-04/DA-11: `unknown` bloqueia `remove` da VM; "a palavra do operador não libera nada"; "ciente apenas silencia o aviso". A branch é anterior à decisão (P-VM2, `docs/vm-manager.md:200`), mas implementa a opção rejeitada | [M] sonda P1: `outcome:"succeeded"`, `commands:["delete"]`, VM ausente, run `unknown` |
| V2 | média | `src/vm-runner.ts:82`; `src/index.ts:52-54,89,105`; `docs/vm-manager.md:191` (R12) | **Ligada.** Os comandos de ciclo de vida usam `Bun.spawn` direto, fora de `processes.track` — quebra o invariante E4 escrito em `index.ts:52` ("every real msb child is recorded"). O Cockpit recebe SIGTERM (ou morre) durante um `delete`/`stop` de até 120 s ou um `create` de até 900 s: o handler de `index.ts:105` não espera `vmManager.settled()`; o filho (sessão própria) sobrevive; na partida seguinte a trava da VM não existe, `orphans()` não o vê e nada impede abrir sessão, enviar um prompt (`#ensure` conecta numa VM sendo excluída) ou iniciar outra operação de ciclo de vida na mesma VM. O `started` vira `unknown/cockpit_restarted`, mas isso não bloqueia nada | [V] leitura; [I] cenário |
| V3 | média | `src/vm-runner.ts:136-147,174-177`; comentários `:63`, `:171-172` e `tests/f2-m1-adversarial.test.ts:51-52` | **Ligada.** (a) O kill não é condicionado a `exited` não resolvido, como afirmam o comentário e a justificativa da exceção: basta o temporizador vencer a corrida. (b) O alvo é o grupo inteiro, não "o filho" (`:63` ainda diz "SIGKILL of the child only"). Se `msb start`/`msb run -d` (via launcher) deixar o supervisor da microVM no mesmo grupo — não verificado — um `start` lento (puxar imagem > 300 s) ou um `create` > 900 s termina em SIGKILL **na própria VM** a meio caminho, sem passar por `stop`. Diferente da outra exceção (`f1-systemd-smoke`), não há reconferência de pertença antes do sinal. Depois, `#sessionGone` faz varredura de `/proc` a cada 1 s sem limite enquanto qualquer membro da sessão viver (R15) | [V] leitura; [M] `detached` = `setsid` em Bun 1.4.4; [H] onde o `msb` 0.6.8 põe o supervisor |
| V4 | média | `src/vm-manager.ts:359-366,395-408`; `src/vm-launchers.ts:161,243-256`; `docs/vm-manager.md:28,81` | **Ligada, depende do vínculo.** A "última barreira" de reserva (`buildCommand`) só confere os valores que o Cockpit substitui. C2 aceita launcher **sem alvo** (`cwd:"project"`), e a doc admite que como o launcher deriva o projeto é NOT_VERIFIED. O comando recebe `HOME` (`vm-runner.ts:36`) e lê os dotfiles do operador. Um launcher que caia num padrão (`${1:-engineering-cockpit}`, variável do perfil) ou um verbo que afete mais de uma VM age sobre `claude-engineering-cockpit` ou outra VM; a verificação pós-comando observa **só** `plan.vmName`, então o efeito na reservada não é visto (no máximo vira `state_not_reached`). C12 compara a pasta do projeto, não as outras VMs | [V] leitura; [H] comportamento dos launchers reais |
| V5 | baixa | `src/vm-manager.ts:301-307,433`; `public/app.js:900` | **Ligada.** `stop` é a cerca de DH-04, mas a branch exige "ciência" para ele e diz na UI que o resultado "pode nunca mais ser confirmado", quando é justamente o `stop` que dá a evidência. E nada grava essa evidência no run: depois de `stop` ou `restart` o run continua `unknown/transport_lost`; no `restart` a VM volta a `Running` e a observação `Stopped` existiu só dentro de `#observe` (o snapshot é substituído). REL-01a terá de ler `vm-audit.sqlite` como fonte de evidência | [M] sonda P4: `commands:["stop","start"]`, run antes/depois `unknown/transport_lost` |
| V6 | baixa | `src/server.ts:292`; `src/config.ts:54-55`; `src/catalog.ts:80`; `scripts/cockpit:54`; `docs/vm-manager.md:13,195`; `docs/adr-0005-vm-manager.md` (Decisão 2) | **Desligada.** A doc e o ADR afirmam "idêntico ao anterior: rotas 404, nenhum arquivo criado, mock inalterado (teste de processo real)". Diferenças reais: `POST` nas rotas novas 404 (develop 405); `vm_manager:false` no catálogo; `COCKPIT_VM_MANAGER=` (vazio) ou `false` recusa a partida; subcomando novo. O teste citado não compara o mock. "Nenhum arquivo criado" é verdade [V `index.ts:76-94`] | [M] sondas P2, P3; [V] |
| V7 | baixa | `src/vm-cli-audit.ts:34-35,146-147`; `scripts/vm-cli-audit.ts:34-38,52` | **Desligada (independe da flag).** No Arch com confirmação de host, a ferramenta executa `msb <sub> --help` para `create`, `start`, `stop`, `restart`, `rm`, `remove`, `delete`, `run`, `exec`. A segurança depende de o parser do `msb` tratar `--help` antes dos posicionais; um subcomando cujo primeiro posicional aceite valores com hífen (argumentos finais) receberia `--help` como argumento e executaria o verbo. Também acha o `msb` pelo `PATH` (contra C1) e roda `msb exec --help`, que DH-11 manda manter fora de HUM-01 | [V] leitura; [H] parser real do `msb` 0.6.8 |
| V8 | baixa | `src/vm-external-sessions.ts:26-38` | **Ligada.** Sessão externa só é vista como `msb exec … <vm>` em `/proc/*/cmdline`. Com `/proc` montado com `hidepid`, ou um terminal aberto por outro subcomando (`msb shell`, `attach`, `ssh`), a lista volta vazia e conta como "nenhuma sessão": não falha fechado. R6 cobre só o segundo caso | [V] leitura; [H] montagem do `/proc` no Arch |
| V9 | baixa | `develop` `src/dashboard.ts:18,73`; `public/mission.js` (develop) | **Ligada, efeito dos 8 commits.** O Mission Control (tela inicial desde `71f730e`) mostra a VM como pronta durante uma operação de ciclo de vida (não conhece `#vmLocks`; abrir sessão dá 409 `target_unavailable`) e mantém "VM parada ou ausente: iniciar pelo launcher" enquanto o catálogo diz para usar "Máquinas virtuais" | [V] leitura dos dois lados |
| V10 | baixa | `src/vm-runner.ts:33-41`; `src/vm-cli-audit.ts:75-77` | **Cobrança.** A branch não introduz variável de chave: o ambiente do comando é mínimo e nada do Cockpit passa [V]. Mas `create` executa o launcher do operador com `HOME`, e a auditoria estática lista as flags de `msb run` (`-e`/`--env`) sem apontar nomes `*_API_KEY`/`ANTHROPIC_*`/`OPENAI_*`. Um launcher que injete chave na VM cria, pela UI, VMs que cobram por uso, sem nenhum sinal | [V] leitura; [H] conteúdo dos launchers reais |
| V11 | info | `src/vm-manager.ts:61-64,107`; `src/vm-runner.ts:47-59` | Logs do VM Manager vão para o stdout com `vm_name` e códigos (journald), o que está de acordo com a doc; o `output_tail` redigido fica no SQLite e só é servido sem sucesso (`:502`). Sem achado de vazamento; registro aqui porque a redação (`vm-runner.ts:47-59`) é heurística e a saída de um launcher desconhecido pode trazer segredo em formato não previsto | [V]; testes de redação [M] |
| V12 | info | `docs/artifact.sha256` | Único conflito textual com `int/ok-001` e com `develop` (§5). Gerado: regenerar no integrador, nunca fundir à mão | [M] `merge-tree` |
| V13 | info | `src/index.ts:24-29` | Os seis módulos novos são importados mesmo desligado (sem efeito no carregamento [V]); qualquer efeito de topo futuro neles passa a valer para todos | [V] |

Os três mais graves para a amostra do coordenador: **V1** (`src/vm-manager.ts:301-307` + `:431`), **V2** (`src/vm-runner.ts:82` + `src/index.ts:52-54,105`), **V3** (`src/vm-runner.ts:136-147,174-177`). V4 empata com V3 em severidade; depende do vínculo real.

## 4. Caminhos até um verbo de `msb` que altera estado (pergunta 2 e 3)

Único executor real: `HostVmRunner.run` (`src/vm-runner.ts:112-153`), construído só em `src/index.ts:89` dentro de `if (settings.vmManager)` e só com `source = host` (no mock o runner é `FakeVmHost`, sem spawn). Único chamador: `VmManager.#run` (`src/vm-manager.ts:350`), alcançado só por `execute` (`:317`), alcançado só por `POST /api/vm-manager/plans/:id/execute` (`src/server.ts:444`) [V `git grep`].

| Ação | Confirmação | VM reservada | Bloqueios destrutivos | `unknown` na VM | Conforme DH-04? |
| --- | --- | --- | --- | --- | --- |
| `create` | plano do servidor (sessão, uso único, 2 min, impressão digital) + nome da VM | recusa em `plan` (`:227-232`), `execute` (`:284,298`) e `buildCommand` (`vm-launchers.ts:243,254`) → 403 auditado | nenhum (não destrutiva) | ignorado | não se aplica |
| `start` | idem | idem | nenhum | ignorado | sim |
| `stop` | idem | idem | `vm_busy`, requisição em voo, órfão, sessão externa, ledger/`/proc` ilegível | exige ciência por id, depois roda | sim no efeito (é a cerca); texto e evidência errados (V5) |
| `restart` | idem | idem | idem | idem; religa a VM | cerca sim; evidência perdida (V5) |
| `delete` | idem + `excluir <vm>` digitado | idem | idem | **exige ciência e roda** | **não** (V1) |

Furos da proteção da reservada: V4 (launcher sem alvo/padrão; pós-verificação só da alvo) e V2 (comando sobrevivente sem trava). Nenhum caminho do navegador escolhe programa ou argumento: só `action ∈ {create,start,stop,restart,delete}`, `provider ∈ {claude,codex}` e `project` pela gramática estrita (`:218-226`) [V].

**Com a flag desligada** (pergunta 3): nenhum caminho automático executa `msb` com verbo que altera estado [V: nada constrói `HostVmRunner`; rotas 404]. O único caminho manual é `./scripts/cockpit vm-cli-audit`, que no Arch roda `msb <verbo> --help` (V7).

**Cobrança** (pergunta 4): ver V10. A branch não cria nem muda launcher, não acrescenta variável de chave e não passa o ambiente do Cockpit adiante; ela passa a **executar** o launcher do operador pela UI, sem auditar o que ele injeta na VM.

## 5. O atraso de 8 commits

- `git merge-tree --write-tree int/ok-001 feat/vm-manager` → árvore `433156c`, **1 conflito**: `docs/artifact.sha256`. Fusão automática em `README.md`, `public/app.js`, `public/index.html`, `src/execution.ts`, `src/server.ts` [M]. Contra `develop` o resultado é o mesmo (árvore `1dce2d5`, só `docs/artifact.sha256`) [M].
- Arquivos tocados pelos dois lados desde `1a214d6`: `README.md`, `docs/artifact.sha256`, `public/app.js`, `public/index.html`, `src/execution.ts`, `src/server.ts` [M].
- Mudança de sentido sem conflito textual [V]:
  - `src/execution.ts`: `develop` acrescenta progresso por run (`#progress`, `objective` em `beginRun`, limpeza do progresso ao ir para `unknown`). Não interage com `#vmLocks`/`vmActivity`; `vmActivity` usa `runsWithStatus`, `pendingApprovals`, `listSessions`, `getRun`, que `develop` não mudou. O schema do runtime sobe para v6 (`runtime-store.ts`); a branch não toca o runtime store.
  - `src/server.ts`: rotas `/mission.js`, `/mission.css`, `/api/mission-control` (só GET) entram na mesma tabela; sem colisão com `VM_ROUTES`.
  - `public/index.html`/`app.js`: Mission Control vira a tela inicial; o painel de VMs continua dentro de `#empty` (tela "Projetos"). O Mission Control e o painel antigo ignoram a trava de ciclo de vida e mantêm o texto "iniciar pelo launcher" (V9).
- **Não provado:** a suíte sobre o resultado da fusão não foi rodada (só a ponta da branch). Com a fusão, os testes de Mission Control de `develop` passariam a ver `vm_manager` no catálogo; nenhum deles foi executado contra a árvore fundida.

## 6. Correções exigidas e testes que faltam

**Antes de INT-02 (integrar desligada):**
1. `docs/vm-manager.md:13,195` e ADR-0005 (Decisão 2): listar as diferenças desligadas reais (404 em `POST`, campo do catálogo, valores inválidos da variável, subcomando `vm-cli-audit`) e tirar "teste de processo real" como prova do mock inalterado — V6.
2. `src/vm-runner.ts:63,171-172` e `tests/f2-m1-adversarial.test.ts:51-52`: comentários fiéis (grupo, não filho; sem condição sobre `exited`) — V3. Só texto; não muda comportamento desligado.
3. `docs/artifact.sha256`: regenerar depois da fusão — V12.
4. Testes: (a) processo real desligado comparando `GET /api/vms` e `/api/catalog` (menos o campo novo) com o mock de `develop`; (b) status de `GET`/`POST` em cada rota nova desligada, comparado com uma rota inexistente (a sonda P2 serve de modelo); (c) teste estático: nenhum módulo além de `index.ts` constrói `HostVmRunner`/`VmManager`; (d) suíte completa sobre a árvore fundida com `int/ok-001`.

**Antes de ligar (fora de INT-02):**
5. V1: `delete` (e qualquer troca de vínculo) bloqueado com run `unknown` na VM, sem ciência que libere; `stop` permitido sem exigir ciência (só aviso), com teste espelhando a sonda P1.
6. V5: registrar a observação "VM parada" pelo VM Manager como evidência consumível por REL-01 (ou documentar que REL-01a lê `vm-audit.sqlite`); `restart` só depois disso.
7. V2: comandos de ciclo de vida no ledger (`processes.track` ou tipo novo no schema, depois de DATA-01b), bloqueando a VM após reinício; o desligamento ordenado espera `settled()` ou registra o filho vivo.
8. V3: matar o grupo só se a sessão ainda for a do runner e o líder não tiver saído; decidir (com HUM-01/A6) se SIGKILL no supervisor da VM é aceitável ou se o tempo limite deve só soltar a espera e travar a VM.
9. V4: verificação pós-comando de **todas** as VMs do snapshot (qualquer mudança fora da alvo → `failed` + alarme, com destaque para reservadas); recusar vínculo sem alvo enquanto a derivação por `cwd` não for atestada.
10. V7: restringir a sondagem a `--version`/`--help` de topo e `list`/`inspect`, ou usar a forma `msb help <sub>`; nunca `exec`/`run`/`create`/`rm` com argumento.
11. V8: tratar `/proc` com `hidepid` (ver o próprio processo filho do Cockpit é sinal mínimo de leitura) como "indisponível".
12. V10: a auditoria estática do launcher aponta nomes de variáveis de chave; a guarda de cobrança no núcleo (DA-19, SEC-06) vale para VMs criadas pelo VM Manager.

## 7. Conflitos previsíveis com `feat/auth-profiles-p0` (e `feat/autopilot-1`)

- `git merge-tree --write-tree feat/auth-profiles-p0 feat/vm-manager` → árvore `7013a01`, **só** `docs/artifact.sha256` em conflito; fusão automática em `public/app.js`, `public/index.html`, `scripts/cockpit`, `src/config.ts`, `src/execution.ts`, `src/index.ts`, `src/server.ts` [M]. Com `feat/autopilot-1`: árvore `ff006e4`, também só `docs/artifact.sha256` [M].
- Semânticos [V/I]:
  - `scripts/cockpit`: o texto de uso (`*)`) da árvore fundida lista `vm-cli-audit`, mas não `auth-profiles` (a branch de perfis não atualizou a linha de uso) [V árvore `7013a01`].
  - `src/server.ts`: as duas "desligam" rotas do mesmo jeito declarado ("as if absent"), com respostas diferentes: perfis dá 401/405 antes do 404 (INT-01a F8); VM dá 404 já no `POST`. Nenhuma é igual a `develop`. Unificar numa regra só (decisão do coordenador).
  - `src/execution.ts`: `projectBusy` conta VM travada, o que recusa troca de vínculo de perfil durante uma operação de VM (bom). `releaseIdleVm` fecha a conexão por `#lost`; com o `AuthGate` envolvendo o adaptador, o vazamento de `#turns` de INT-01a F4 não muda, mas um `stop` pelo VM Manager passa a ser um jeito de soltá-lo [I].
  - Ordem P-AUTH5 (perfis → VM Manager): VM criada pelo launcher do operador via VM Manager não monta perfil por si; com perfis ligados ela nasce sem vínculo [I]. "Launcher" designa coisas diferentes nas duas branches (script do host aqui; `cockpit-agent-launcher.sh` na VM lá): `errorStatus` dá 502 a `launcher_*` na fusão, e os códigos do VM Manager são `vm_launcher_*` — sem colisão hoje [V].
  - `docs/artifact.sha256`: as três branches reescrevem; regenerar uma vez, depois da última fusão.

## 8. Execução, o que não foi lido e o que não foi provado

**Executado** (worktree destacado `/worktrees/ck-INT-02a-src` em `d375b55`, `node_modules` por `cp -al`):
- Arquivos novos de teste, um a um: `vm-launchers` 9/9, `vm-runner` 12/12, `vm-manager-http` 17/17, `vm-audit-and-startup` 4/4, `vm-manager-frontend` 4/4, `vm-cli-audit` 4/4, `f2-m1-adversarial` 8/8 [M].
- Sondas do revisor (arquivo fora do repositório, importando a ponta; harness copiado de `tests/vm-manager-http.test.ts:1-99`): P1 (delete sobre `unknown` com ciência), P2 (status das rotas desligadas), P3 (valores da variável), P4 (restart sobre `unknown`) — 4/4 confirmam V1, V6, V6, V5 [M]. Sonda p1-detached: Bun 1.4.4 `detached:true` = `setsid` [M].
- Typecheck: exit 0 [M]. Suíte completa sob `flock` (`bun --no-env-file test`): **547 pass, 0 fail, 55 arquivos, 149,2 s** (257 s com a espera da trava) [M] — o mesmo número que a branch declara (`docs/vm-manager.md:209`).
- `git merge-tree` contra `int/ok-001`, `develop`, `feat/auth-profiles-p0`, `feat/autopilot-1` [M].

**Não lido:** `src/vm-audit-store.ts` além de `:1-80`; `scripts/vm-manager-visual-check.ts`; `public/app.js` além das linhas citadas (painel inteiro `:740-1000` só por `grep`); os testes novos além dos nomes e de `vm-audit-and-startup.test.ts:60-119`, `vm-manager-http.test.ts:1-99,292-311`; evidências `docs/evidence/vm-manager-mock-2026-11-09/*`; `docs/vm-manager.md` foi lido inteiro; ADR-0005 inteiro.

**Não provado:** tudo que depende do `msb` 0.6.8 e dos launchers reais — se `start`/`stop`/`remove` existem com esses nomes, onde o supervisor da VM fica (V3), como o launcher deriva o projeto (V4), se `--help` sempre vence (V7), se o launcher injeta chave (V10); a suíte sobre a árvore fundida; identidade desligada de `src/index.ts` e `src/execution.ts` por teste (só por leitura); `f1-accept hermetic` não foi rodado.
