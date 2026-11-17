# Engineering Cockpit — Arquitetura-alvo

**Data:** 2026-11-17 (revisão 2) · **Base:** `develop` `6cdab84` · **Estado:** direção aprovada para planejamento, com as condições de [DECISIONS §0](DECISIONS.md); nada implementado
**Documentos irmãos:** [ARCHITECTURE-AUDIT](ARCHITECTURE-AUDIT.md) · [MASTER-EXECUTION-PLAN](MASTER-EXECUTION-PLAN.md) · [MULTI-AGENT-EXECUTION](MULTI-AGENT-EXECUTION.md) · [TASK-BACKLOG](TASK-BACKLOG.md) · [DECISIONS](DECISIONS.md) · [FIRST-WAVE](FIRST-WAVE.md)

## 1. Tese

**Manter o núcleo, fechar as fronteiras, dar memória ao produto.**

O Cockpit continua sendo um **monólito modular local**: um processo Bun, TypeScript strict, SQLite, zero dependências de runtime, um operador, loopback. Não há serviço novo, fila externa, barramento nem pilha de observabilidade. A arquitetura-alvo muda quatro coisas:

1. **Fronteira de instalação:** o serviço roda de uma cópia imutável e guarda dados fora de qualquer árvore que uma VM enxergue.
2. **Costura de módulos:** VM Manager, contas, memória e recursos entram como módulos com o mesmo contrato, não como edições em `server.ts`, `index.ts` e `app.js`.
3. **Modelo de domínio explícito:** projeto, frente de trabalho, VM (com instância), agente, sessão, execução, tarefa, decisão. Hoje o banco só conhece sessão, execução e aprovação.
4. **Plano de controle com contrato:** envio idempotente, fila de decisões humanas, evidência observada e capacidade ficam disponíveis por uma API versionada, para o operador hoje e para um orquestrador externo (Forge) depois.

O que **não** muda: linguagem, runtime, banco, ausência de build no frontend, regra "nada é reenviado", regra "`unknown` só sai com evidência", regra "nenhuma aprovação automática", regra "só dado com fonte na tela".

## 2. Contexto e fronteiras de confiança

```mermaid
flowchart TB
  subgraph HOST["Host Arch — usuário do operador"]
    BR["Navegador<br/>127.0.0.1"]
    subgraph SVC["Serviço systemd de usuário (cópia imutável da release)"]
      HTTP["HTTP + SSE<br/>cookie + prova + CSRF + nonce"]
      CORE["Núcleo de execução<br/>idempotência · estados · aprovações"]
      MODS["Módulos<br/>Mission Control · Memória · VM Manager · Contas · Recursos · Plano de controle"]
      DB[("Diretório de dados<br/>fora do repositório, 0700")]
    end
    MSB["msb (caminho absoluto fixado)"]
    LAUNCH["Launchers do operador<br/>fixados por SHA-256"]
    PROF["Perfis de conta<br/>0700, um diretório por perfil"]
    REPO["Repositório de desenvolvimento<br/>(montado nas VMs)"]
  end
  subgraph VMS["Micro-VMs Microsandbox — não confiáveis"]
    VM1["VM de projeto<br/>codex / claude + credencial do perfil montado"]
    VMDEV["VM de desenvolvimento do Cockpit<br/>(reservada)"]
  end
  PROVIDERS["Provedores (Anthropic, OpenAI)"]

  BR <--> HTTP --> CORE --> MODS
  CORE --> DB
  MODS --> DB
  CORE -->|"msb exec --stream, argv fixo, env mínimo"| MSB --> VM1
  MODS -->|"start / stop / remove, só com plano confirmado"| MSB
  MODS --> LAUNCH
  PROF -.->|"montagem por VM"| VM1
  REPO -.->|"virtiofs"| VMDEV
  VM1 --> PROVIDERS
  REPO -.->|"release: tag + manifesto conferido pelo operador"| HTTP
```

Regras de fronteira:

| Fronteira | Regra | Estado |
| --- | --- | --- |
| VM → host | tudo que vem da VM é dado não confiável: limitado em tamanho, validado, nunca vira argv, caminho, SQL ou HTML | vigente [V]; manter |
| Repositório de desenvolvimento → serviço | **só por release**: o serviço não executa código nem lê dados de uma árvore montada em VM | **novo** (DA-03, SEC-01) |
| Navegador → serviço | loopback, Host/Origin exatos, cookie + prova, CSRF + nonce em toda mutação | vigente [V] |
| Serviço → `msb` | lista fechada de subcomandos; argv em array; `msb` por caminho absoluto; VMs reservadas recusadas em todas as camadas | parcial; completar (SEC-05) |
| Serviço → credenciais | o Cockpit **nunca** abre arquivo de credencial; registra e verifica a conta, não faz login | desenho da branch de perfis [V]; manter |
| Agente → ação | o que executa sem perguntar é definido por política **enviada pelo Cockpit**, não pela configuração da VM | **novo** (DA-12, SEC-03) |
| Orquestrador externo → Cockpit | só pela API do plano de controle; nunca pelo banco | **novo** (DA-07) |
| Cockpit ↔ Forge (DH-01) | o Cockpit supervisiona, controla e admite; **não** prioriza, não mantém grafo de tarefas, não reparte orçamento de tokens, não escolhe modelo, não repara. Isso é do Forge | **decidido** |
| Segurança ↔ modelo (DH-05) | nenhum controle é texto de prompt. O que restringe é mecanismo: isolamento da VM, sandbox e permissões do CLI definidos pelo Cockpit, recusa no servidor, aprovação com conteúdo completo | **decidido**; SEC-02, SEC-03 |
| Cobrança (ajuste 5) | nenhum envio com chave de API ou com método indeterminado sem escolha explícita do operador, registrada | **decidido**; DA-19, SEC-06 |

## 3. Modelo de domínio

Os sete termos que a visão pede para distinguir, mais os que faltavam:

| Termo | Definição | Identidade | Existe hoje? |
| --- | --- | --- | --- |
| **Projeto** | diretório autorizado sob a base de projetos | nome | sim, como string |
| **Frente de trabalho** | objetivo durável do operador dentro de um projeto ("migrar o módulo de cobrança"), que agrupa sessões e execuções ao longo de dias | `ws_<id>` | **não** |
| **VM** | micro-VM `msb` de um provider para um projeto | nome **+ instância** (`created_at` do `msb list`) | nome sim; instância sempre `null` [V] |
| **Processo** | filho `msb exec` no host (ledger) e o CLI dentro da VM | pid + `start_ticks` | sim |
| **Agente** | um provider em uma VM com uma conta: quem recebe execuções | VM × provider × perfil | implícito |
| **Sessão** | conversa do provider (thread ou session id) | `session_id` | sim |
| **Execução (run)** | um turno enviado pelo Cockpit, idempotente, com máquina de estados | `run_id` | sim |
| **Tarefa** | item de plano **relatado** pelo agente (TodoWrite, plano do Codex) ou escrito pelo operador | `task_id` dentro da execução ou da frente | **não** (descartado na leitura) |
| **Aprovação / pergunta** | pedido do agente que só um humano responde | `approval_id` | sim |
| **Decisão** | registro imutável de um ato humano: aprovar, rejeitar, interromper, autorizar, abandonar, operar VM, trocar conta | sequência no registro | **parcial**, em três trilhas |
| **Marco / entrega** | fato concluído com evidência (commit, arquivo, resultado) | — | **não** |
| **Bloqueio** | por que uma frente não anda: aprovação pendente, `unknown`, órfão, falta de login, decisão do operador | derivado + nota | derivado, sem nota |
| **Perfil de conta** | um login de um provider, reutilizado por várias VMs | `prf_<id>` | na branch |

```mermaid
erDiagram
  PROJETO ||--o{ FRENTE : "tem"
  PROJETO ||--o{ VM : "hospeda"
  VM }o--|| PERFIL : "usa conta"
  VM ||--o{ SESSAO : "abre"
  FRENTE ||--o{ SESSAO : "agrupa"
  SESSAO ||--o{ EXECUCAO : "contém"
  EXECUCAO ||--o{ APROVACAO : "pede"
  EXECUCAO ||--o{ TAREFA : "relata"
  EXECUCAO ||--o| PROGRESSO : "resume"
  FRENTE ||--o{ NOTA : "decisão, bloqueio, próxima ação, marco"
  DECISAO }o--|| EXECUCAO : "sobre"
  DECISAO }o--o| VM : "sobre"
```

**Regra de honestidade do modelo:** estado, progresso e próxima ação só existem quando têm fonte. Fontes aceitas: evento do provider, comando observado, registro do Cockpit, texto escrito pelo operador. O Cockpit nunca calcula porcentagem, fase ou estimativa.

## 4. Módulos

### 4.1 Costura

Hoje cada branch acopla-se ao servidor de um jeito (campo de opção, `WeakMap`, função `attach…`) e edita `index.ts`, `server.ts`, `app.js` e `index.html`. A costura unifica isso sem framework:

```ts
// src/module.ts — esboço do contrato; o desenho final é a tarefa SEAM-01
export interface CockpitModule {
  readonly id: string;                      // "vm-manager"
  readonly flag?: string;                   // recurso em COCKPIT_FEATURES; ausente = sempre ligado
  routes(ctx: ModuleContext): readonly Route[];        // mesma autenticação, CSRF e nonce do núcleo
  assets?(): readonly string[];             // arquivos de public/ servidos quando o módulo está ligado
  close?(): void | Promise<void>;
}
```

A interface nasce com esses cinco membros, que é o que os três módulos existentes usam. Ganchos previstos, que só entram quando o primeiro módulo precisar deles (revisão 2, ajuste 7):

- `guard(change)`: veto a mudanças numa VM. Resolve a duplicação entre VM Manager e perfis (INT-03): **um** lugar decide "pode mexer nesta VM agora?".
- `vmFacets(vm)`: dados do módulo no cartão da VM. Resolve as três noções de "estado da VM".
- `attention()`: itens da fila "precisa de você". `health()`: saúde do módulo.

No frontend, o equivalente é um registro de telas (`Views.register`), rotas por hash e `core.js` com os utilitários hoje globais (SEAM-02).

### 4.2 Mapa

```mermaid
flowchart LR
  subgraph NUCLEO["Núcleo (existe; não reescrever)"]
    EX["execution<br/>idempotência · estados · aprovações"]
    RS["runtime-store<br/>schema · migração · recuperação"]
    PV["provider + adapters + transporte"]
    SEC["local-security · grants · reservas"]
    PL["process-ledger"]
  end
  subgraph MODULOS["Módulos (contrato CockpitModule)"]
    MC["Mission Control<br/>projeções"]
    MEM["Memória operacional<br/>frentes · notas · marcos"]
    VMM["VM Manager"]
    ACC["Contas"]
    RES["Recursos<br/>/proc · cgroup · PSI · uso"]
    CP["Plano de controle<br/>dispatch · decisões · capacidade"]
    LEDG["Registro de decisões"]
  end
  MC --> RS
  MC --> MEM
  MC --> RES
  MEM --> RS
  VMM --> EX
  ACC --> PV
  CP --> EX
  CP --> RES
  VMM --> LEDG
  ACC --> LEDG
  EX --> LEDG
  EX --> RS
  EX --> PV
  EX --> PL
```

Layout de arquivos: `src/` continua plano enquanto as três branches não forem integradas (mover arquivos agora só criaria conflito). Depois da integração, a tarefa STR-01 propõe `src/core/`, `src/providers/`, `src/modules/<id>/` e `tools/` para os runners de homologação (~2 100 linhas que hoje ficam em `src/`).

## 5. Módulos da visão

### A. Mission Control

**Princípio:** a tela inicial é uma projeção do modelo da §3. O que MC-1 já faz fica; o que falta vem da Memória (B) e de Recursos (F).

| Pergunta do operador | Fonte | Entrega |
| --- | --- | --- |
| Projetos em andamento | frentes abertas + último evento | MEM-02 |
| VMs ligadas | `msb list` | existe |
| Agentes trabalhando | execuções ativas (todas as sessões, não só a em foco) | MC-02 |
| O que cada um faz agora | item corrente relatado pelo provider | existe; MEM-05 acrescenta o plano |
| Objetivo de cada execução | excerto do prompt + objetivo da frente | existe + MEM-02 |
| O que foi concluído | lista de execuções, marcos, arquivos, resultado | MC-02 |
| Bloqueios | fila de atenção + nota de bloqueio | MEM-03 |
| O que exige minha aprovação | fila global | existe; SEC-02 corrige o cartão |
| Próxima ação | plano relatado pelo agente **ou** nota do operador; nunca inferida | MEM-04, MEM-05 |
| Trabalho parado ou abandonado | **fato**, não julgamento: "sem eventos há 3 h", "frente sem execução há 6 dias", com limiar configurável | MEM-03 |

Desempenho: as projeções passam a ser memorizadas pela sequência do journal (um cálculo por mudança, não por requisição) e a usar uma consulta por janela em vez de N+1 (REL-06).

### B. Memória operacional persistente

**Objetivo:** abrir o Cockpit depois de uma semana e ler, por frente de trabalho: objetivo, estado, último resultado, o que ficou decidido, o que bloqueia e o próximo passo.

Schema v7, **aditivo**, em `runtime.sqlite` (desenho final em MEM-01, tier critical):

| Tabela | Conteúdo | Observação |
| --- | --- | --- |
| `workstreams` | `id`, `project_id`, `title`, `objective`, `status` (`open`/`paused`/`done`/`dropped`), `created_at`, `updated_at`, `closed_at` | objetivo escrito pelo operador |
| `workstream_sessions` | `workstream_id`, `session_id` | uma sessão pertence a no máximo uma frente |
| `workstream_notes` | `seq`, `workstream_id`, `kind` (`decision`/`blocker`/`next_action`/`milestone`/`evidence`/`note`), `body`, `ref` (run, commit, arquivo), `author` (`operator`/`agent_reported`), `created_at`, `resolved_at` | append-only; "resolver" é uma nova linha |
| `run_tasks` | `run_id`, `task_id`, `text`, `status`, `source` (`todowrite`/`codex_plan`), `updated_at` | plano relatado pelo agente |
| `runs.acknowledged_at`, estado `abandoned` | "ciente" do operador e saída explícita de `unknown` | L10 e B6 da auditoria |
| `sessions.vm_instance_id` | preenchido com o `created_at` da VM | distingue VM recriada |

Garantias:

- **Recriar a VM, trocar de conta ou atualizar o provider não apaga contexto**: a frente referencia projeto e sessões do Cockpit, não a VM. O histórico do Claude já é do Cockpit; o do Codex vive na VM, então MEM-06 passa a guardar no Cockpit o que foi **observado** (mesma sanitização e limites da transcrição do Claude).
- **Continuidade entre sessões:** ao abrir uma sessão nova numa frente, o Cockpit oferece ao operador um bloco de contexto (objetivo, últimas decisões, próxima ação) para **ele** colar ou enviar. Nada é injetado sem o operador ver.
- **Exportação:** `GET` em Markdown/JSON de uma frente (MEM-07). É a ponte de mão única para um futuro Shared Brain, sem acoplar os produtos.
- **Retenção:** frentes, notas e decisões não expiram; transcrição segue a retenção atual; journal ganha poda com resumo (REL-06).

### C. VM Manager

Mantém o desenho da branch (plano emitido pelo servidor, uso único, frase de confirmação, trava por VM, vínculo ratificado pelo operador, lista de permissão de `msb`, auditoria) e o encaixa na costura:

| Capacidade | Como | Condição |
| --- | --- | --- |
| Iniciar, parar, reiniciar | `msb start/stop` pela lista de permissão | sintaxe confirmada no Arch (HUM-01) |
| Parar como **cerca** | `stop` é permitido numa VM cujo único trabalho vivo é uma execução `unknown`; a confirmação lista as execuções que serão encerradas. É o que produz a evidência exigida por DA-11 | REL-01a, INT-02 |
| Criar | launcher do operador fixado por hash | só se existir caminho não interativo; senão continua manual |
| Excluir | confirmação digitada + lista do que será apagado | nunca com execução ativa ou `unknown` ainda sem evidência de término, aprovação pendente, órfão ou VM reservada |
| Inspecionar e configurar | `msb list` + facetas dos módulos | — |
| Associar a projeto e worktree | VM ↔ projeto pelo nome; **worktree como "projeto derivado"** (DH-07) | decisão sobre um escritor por worktree |
| Associar a perfil | `create` chama a resolução de perfil; `delete` desfaz o vínculo | INT-03 |
| Saúde e recursos | faceta do módulo Recursos | OBS-01, OBS-03 |

O `guard` único (§4.1) substitui os dois guardas independentes. A VM de desenvolvimento do Cockpit continua reservada em todas as camadas.

### D. Contas e autenticação

Mantém o desenho da branch de perfis e fecha o que falta:

- **Perfis independentes** por provider (pessoal, profissional), diretório 0700 por perfil, sem cópia de credencial; uma VM monta **só** o seu perfil.
- **Perfil padrão** por provider para VMs novas, aplicado na criação pelo VM Manager.
- **Estado de autenticação** como faceta da VM, com o que cada verificação realmente prova (o `auth status` do Claude não valida o token: a tela diz "token presente", não "autenticado").
- **Guarda de cobrança (DA-19, SEC-06):** fica no **núcleo**, não no módulo de contas, e vale com qualquer flag desligada. Antes de enviar, o Cockpit lê o método de autenticação da VM; chave de API ou método indeterminado resultam em recusa. A exceção é uma escolha explícita do operador por VM, com confirmação digitada, registrada e visível no cartão da VM. Como o método é lido em cada CLI, e se é possível lê-lo antes do primeiro envio, é o que PROV-05 responde.
- **Tipo de cobrança por perfil** (`subscription`/`api_key`, AUTH-01): camada acima da guarda; recusa quando o método observado diverge do declarado no perfil.
- **Sem mistura:** conversa presa ao perfil em que começou; troca de vínculo exige VM sem trabalho vivo.
- **Renovação:** o Cockpit não renova nada. O risco de duas VMs renovarem o mesmo `auth.json` sobre virtiofs é verificado no Arch antes de habilitar (HUM-02).

### E. Terminal e controle de agentes

Três caminhos avaliados:

| Critério | Adaptador estruturado (hoje) | Terminal integrado (PTY) | **Híbrido (recomendado)** |
| --- | --- | --- | --- |
| Segurança | aprovação, auditoria e idempotência passam pelo Cockpit | canal bruto: contorna aprovação, registro e a regra de não reenviar; o navegador ganha um shell na VM | o caminho estruturado continua único para o que o Cockpit registra |
| Fidelidade ao CLI | só o que o adaptador mapeia | total | amplia o estruturado onde o protocolo permite; TTY só para o que é exclusivo de TUI |
| Manutenção | dois adaptadores, sensíveis à versão | emulador de terminal + WebSocket + PTY: primeira dependência de runtime | contrato v2 pequeno; terminal fica opcional |
| Dezenas de agentes | bom: estado normalizado | ruim: uma tela por agente, nada agregável | bom |

**Recomendação (DA-06):**

1. **Contrato de provider v2** (CTRL-01): `RunOptions { model?, effort? }`, `SessionOptions`, capabilities novas (`models`, `effort`, `nativeCommands`, `plan`, `fork`), e resposta fail-closed a pedidos não suportados em vez de turno pendurado.
2. **Antes de desenhar, descobrir sem gastar quota** o que cada protocolo estruturado expõe: `codex app-server generate-json-schema` e `claude --help`/documentação, na VM de desenvolvimento (PROV-05). A auditoria não conseguiu afirmar se comandos slash, troca de modelo e effort funcionam em modo estruturado: nada no repositório os exercita.
3. **Expor só o que tiver evidência**: seleção de modelo e effort por sessão ou turno; `/compact` e `/clear` como ações nomeadas, registradas no journal.
4. **Terminal como válvula de escape, depois e separado** (DH-06): se, após duas semanas de uso, restarem recursos exclusivos de TUI que façam falta, um spike avalia abrir uma **sessão interativa separada** (nunca anexada a uma execução do Cockpit), atrás de flag, registrada como "sessão externa" (o VM Manager já detecta `msb exec` externo). Até lá o terminal do operador continua sendo essa válvula, a custo zero.

### F. Observabilidade e recursos

Sem pilha externa. Tudo é leitura local, mostrada no Mission Control e, quando útil, gravada como amostra esparsa.

| Sinal | Fonte | Estado |
| --- | --- | --- |
| CPU, memória e pressão do host | `/proc/meminfo`, `/proc/loadavg`, PSI, cgroup v2 do serviço | código existe em `src/autopilot-resources.ts` (branch) [V]; extrair (OBS-01) |
| CPU e memória **por VM** | `msb list` 0.6.8 não informa [V]. Hipótese: ler `/proc/<pid>` do processo de VMM de cada VM no host | **a validar no Arch** (HUM-01 A5); sem isso a tela diz "não medido" |
| Processos ativos | ledger de processos + `/proc` | existe |
| Saúde | `/api/health` passa a incluir banco, `msb`, módulos e idade da última descoberta | OBS-01 |
| Tokens | eventos de uso dos providers; `run_metrics` | existe; ampliar (OBS-02) |
| Custo | **só** quando o provider informa (`total_cost_usd` do Claude) | OBS-02; nunca calculado por tabela de preços |
| Latência | carimbos do run (`created`, `started`, `ended`) e da aprovação | dado existe; exibir |
| Erros e bloqueios | journal + contadores `reliability` | existe |
| Histórico operacional | journal + registro de decisões | SEC-04 |

## 6. Persistência

| Tema | Hoje | Alvo |
| --- | --- | --- |
| Local | `<checkout>/data` [V] | `$XDG_STATE_HOME/engineering-cockpit/` (padrão novo quando instalado como serviço), 0700, **fora** de qualquer árvore montada em VM |
| Arquivos | 3 bancos em `develop`, 6 com as branches | `runtime.sqlite` (operação, memória e registro de decisões), `grants.sqlite`, registro de perfis. `cockpit-<modo>.sqlite` deixa de ser gravado em runtime; `vm-audit` e `autopilot` não nascem como bancos próprios |
| Convenção | cada store reimplementa `application_id`, schema exato, permissões | um utilitário comum de store (`open`, impressão digital, migração transacional, 0600) |
| Pragmas | padrões do SQLite + `secure_delete` | WAL + `synchronous=NORMAL` + `busy_timeout` (REL-05), **depois** de o backup existir e de revisar o efeito na checagem de posse por `/proc` |
| Migração | automática, no lugar, sem cópia | cópia verificada automática antes de migrar (DATA-02); teste com fixture de banco real anonimizado (DATA-04) |
| Backup | inexistente | `./scripts/cockpit backup` (`VACUUM INTO` por banco, manifesto com SHA-256, `integrity_check`) e `restore` que recusa com o serviço vivo (DATA-01) |
| Registro de decisões | três trilhas; journal sem ator | tabela append-only em `runtime.sqlite`, com encadeamento por hash: quem, quando, o quê, HMAC da entrada exata; cabeça espelhada no journald; fora da retenção (SEC-04). Não é um banco novo (revisão 2) |
| Posse do banco | varredura de `/proc` | manter agora; `flock` em arquivo auxiliar como melhoria (REL-07) |

## 7. Execução, recuperação e streaming

### 7.1 Máquina de estados do run (mudança mínima)

```mermaid
stateDiagram-v2
  [*] --> prepared
  prepared --> dispatching
  prepared --> failed
  dispatching --> running
  dispatching --> unknown
  dispatching --> failed
  running --> awaiting_approval
  awaiting_approval --> running
  running --> completed
  running --> failed
  running --> interrupted
  running --> unknown
  awaiting_approval --> unknown
  unknown --> running : evidência do provider
  unknown --> completed : evidência
  unknown --> failed : evidência
  unknown --> interrupted : evidência
  unknown --> abandoned : evidência de término + decisão do operador (novo)
  completed --> [*]
  failed --> [*]
  interrupted --> [*]
  abandoned --> [*]
```

Mudanças (desenho em REL-01a, código em REL-01; DH-04 aprovada com ressalva):

- `unknown` **mantém a exclusividade do projeto** e bloqueia operações conflitantes: novo envio no mesmo projeto, troca de vínculo de perfil, exclusão da VM. Hoje um segundo agente pode começar no mesmo projeto com o primeiro possivelmente vivo.
- `dispatch_unconfirmed` mantém o vínculo em memória para que um `run.started` tardio seja associado.
- **"Ciente"** (`acknowledged_at`) só silencia o aviso. Não libera nada.
- **`abandoned` não é evidência de término.** A transição `unknown → abandoned` só existe quando há, registrada, uma evidência de que o escritor acabou. A decisão do operador é necessária e não é suficiente.

**Evidências de término aceitas** (vocabulário fechado, gravado com fonte e hora):

| Evidência | Fonte | Aceita |
| --- | --- | --- |
| turno terminal | resposta do provider na reconciliação | sim; leva ao estado real (`completed`, `failed`, `interrupted`), não a `abandoned` |
| interrupção confirmada | o provider confirma a interrupção daquele turno | sim |
| VM parada | a descoberta observa a VM `Stopped` depois do início da execução, por qualquer causa | sim: é a cerca |
| VM recriada | a identidade da instância mudou | sim, se `msb list` der como distinguir instâncias (a confirmar em HUM-01, A6) |
| transporte morto | o processo `msb exec` do ledger (pid + `start_ticks`) não existe mais | **não**, até HUM-03 provar que o CLI dentro da VM morre junto (A7) |
| palavra do operador | — | **nunca** |

**Cerca (fencing).** O risco de `unknown` é um segundo escritor nos arquivos do projeto. Um token lógico não o impede: o escritor antigo grava no sistema de arquivos, que não confere token. A cerca tem de ser física, e a única disponível hoje sem superfície nova é **parar a VM**: pelo terminal do operador (o Cockpit só observa o estado) ou, quando habilitado, pelo `stop` do VM Manager com confirmação. Matar o processo do CLI dentro da VM por um comando fixo seria uma cerca mais fina, mas abre um comando novo de execução na VM; fica como alternativa a avaliar em REL-01a, com revisão de segurança.

**Recuperação segura depois da cerca:**

1. O prompt da execução abandonada nunca é reenviado. Recomeçar é um envio novo, explícito, do operador.
2. Aprovações pendentes daquela execução expiram e não podem mais ser decididas.
3. Eventos tardios da execução abandonada são descartados e contados (o CAS de `lifecycle_version` já garante isso).
4. A próxima sessão no projeto mostra um aviso com fonte: "execução abandonada em tal hora; a árvore de trabalho pode conter alterações parciais". O aviso fica até o operador dar ciência.
5. Tudo vai para o registro de decisões: evidência, quem decidiu, quando.

**Custo conhecido:** depois de um restart do serviço com execuções do Claude em voo, cada projeto afetado fica bloqueado até a VM ser parada e iniciada, porque o Claude não oferece reconciliação. O gatilho para relaxar é A7.

### 7.2 Recuperação

| Situação | Comportamento-alvo |
| --- | --- |
| Restart do serviço com run em voo | como hoje: `unknown`, nada reenviado; o projeto continua bloqueado até haver evidência de término (§7.1) |
| Falha ao tratar um evento | o run vai para `unknown(event_handling_failed)` e aparece; nunca fica "trabalhando" em silêncio (REL-03) |
| Ledger de processos ilegível | envio recusado (falha fechada), não liberado (REL-02) |
| Uma VM em estado desconhecido | só ela fica `unknown` e não operável; as outras seguem (REL-04) |
| Pedido do provider que o Cockpit não sabe responder | resposta de recusa quando o protocolo permite; senão aviso visível na conversa e na fila de atenção (REL-03, REL-08) |
| Upgrade do Cockpit | `service upgrade`: recusa com execução ativa, faz backup, confere manifesto, reinicia, confere saúde (DATA-03) |

### 7.3 Streaming

Mantém journal durável com cursor + eventos ao vivo. Correções: recuperação limitada com evento `resync` quando o atraso é grande; laço interrompido quando o cliente fecha; projeções com versão (o cliente só refaz a consulta se a versão mudou); coalescência das escritas por evento (REL-05, REL-06). No cliente: reconciliação por chave dos cartões de aprovação, indicador de dado velho, rolagem que respeita a leitura (SEC-02, UX-01).

## 8. Plano de controle e escalonador

**Pergunta:** o escalonador adaptativo pertence ao Cockpit, ao Forge ou a uma camada compartilhada?

**Resposta (DA-07): os três, com uma linha de corte nítida.**

| Responsabilidade | Dono | Por quê |
| --- | --- | --- |
| **Admissão**: "esta execução pode começar agora?" — capacidade da máquina, um escritor por projeto/worktree, autorização, VM reservada, órfão | **Cockpit** | é função de segurança do plano de controle; o Cockpit é o único que vê o host e é dono do envio. Vale para o operador e para qualquer orquestrador |
| **Política**: o que fazer primeiro — prioridade, caminho crítico, dependências, orçamento de tokens, escolha de modelo, distribuição de worktrees, reparo | **Orquestrador** (Forge; ou o operador, manualmente) | exige o grafo de tarefas, que o Cockpit não tem e não deve ter |
| **Contrato**: como os dois conversam | **camada compartilhada** = API versionada `control-plane.v1`, de fio (HTTP local), não uma biblioteca | mantém os produtos separados e substituíveis |

```mermaid
sequenceDiagram
  participant O as Orquestrador (Forge ou operador)
  participant CP as Cockpit · plano de controle
  participant AD as Admissão
  participant EX as ExecutionService
  participant H as Operador
  O->>CP: POST /dispatch {vm, sessão, prompt, chave idempotente, opções}
  CP->>AD: pode iniciar?
  AD-->>CP: sim | adiar(motivo, sem vaga) | recusar(motivo)
  CP->>EX: startRun (no máximo uma vez)
  EX-->>CP: eventos, comandos observados
  EX->>H: aprovação pendente
  H-->>EX: decisão (registrada)
  CP-->>O: estado + evidência observada
  O->>CP: GET /capacity
  CP-->>O: vagas, pressão, motivo
```

`control-plane.v1` (ORCH-01), extraído do que a branch do Autopilot já provou em simulação:

- `POST /dispatch` idempotente · `GET /dispatch/:id` · `POST /dispatch/:id/interrupt` · `POST /dispatch/:id/reconcile`
- `GET /holds` · `POST /holds/:id/decision` (só sessão humana autenticada)
- `GET /capacity` (amostra, vagas, motivo)
- `GET /evidence/:run` (comandos observados com código de saída, arquivos)

O orquestrador **nunca** decide aprovações e nunca fala com o banco.

**Admissão (ORCH-02), a menor que atende:**

```
teto        = COCKPIT_MAX_PARALLEL ou min(8, CPUs efetivas)
pressão     = pior entre: load/CPU, MemAvailable, folga do cgroup, PSI some avg10 (cpu, memória, io)
vagas       = teto (ok) · teto/2 (elevada) · 0 (alta) · 1 (ilegível)
histerese   = subir só após N amostras consecutivas "ok"; descer na primeira amostra pior
reserva     = memória mínima livre para o sistema e o Cockpit, configurável
única ação  = não iniciar execução nova; nunca suspender nem matar
```

O que fica **fora** do Cockpit de propósito: prioridade entre tarefas, caminho crítico, orçamento de tokens, limites de quota por conta (o Cockpit só **relata** o erro de limite do provider e o orquestrador decide), alocação de worktrees.

Enquanto o Forge não existir como contrato (DH-08), o "orquestrador" é o operador com a tela do Mission Control, e o processo de desenvolvimento usa a regra da [MULTI-AGENT-EXECUTION §14](MULTI-AGENT-EXECUTION.md). Não se constrói um motor local para ocupar esse lugar.

**Revisão 2 (DH-01 aprovada, ajuste 7):** a divisão acima está decidida. `control-plane.v1` e a admissão automática (ORCH-01, ORCH-02) **não são construídos sem consumidor**: entram quando o Forge, ou um cliente do próprio operador, for usá-los. Até lá a admissão é a regra de um escritor por projeto, que já existe, mais `unknown` bloqueando.

## 9. Frontend

Continua JS puro, sem build e sem dependências (DA-14). Mudanças estruturais, na ordem:

1. `public/core.js`: utilitários hoje globais (`el`, `button`, `ago`, `request`, rótulos) + barramento `Cockpit.on('journal' | 'live')`.
2. `public/views.js`: `Views.register(id, { show, hide, refresh, onJournal, onLive })` + rotas por hash (`#/mission`, `#/vm/<nome>/<sessão>`, `#/frentes/<id>`, `#/vms`, `#/contas`). Dá botão Voltar e link direto.
3. Uma tela por arquivo (`mission.js`, `session.js`, `workstreams.js`, `vms.js`, `accounts.js`), cada uma abaixo de ~300 linhas.
4. Lista de arquivos públicos por manifesto de módulo, não por array fixo em `server.ts`.
5. `// @ts-check` + JSDoc e inclusão de `public/*.js` no `tsconfig` com `checkJs`.

Regras de interface que viram teste: cartão de aprovação sem detalhes **não** tem botão de aprovar; atualização não destrói formulário nem foco; todo número tem fonte ou diz "não medido"; quando o stream cai, a tela marca os dados como possivelmente velhos.

## 10. Infraestrutura

| Tema | Alvo |
| --- | --- |
| Instalação | `service install --release <tag>`: copia a árvore da tag para um diretório do operador fora das montagens, confere `artifact --check`, grava a unidade apontando para a cópia; `doctor` recusa raiz ou dados visíveis a VM (SEC-01). A instalação atual **não é migrada** sem HUM-01 arquivada, backup verificado e volta ensaiada em instância isolada (DH-03) |
| Unidade systemd | mantém `KillMode=process`, `NoNewPrivileges`, `UMask=0077`; acrescenta só o endurecimento que o `msb` tolerar, testado no Arch (SEC-05) |
| Binários | `msb` e `bun` por caminho absoluto gravado na instalação, com dono e modo conferidos |
| Flags | uma tabela única de recursos (`COCKPIT_FEATURES=vm-manager,accounts,…`) aceita no arquivo de ambiente do serviço; hoje são três variáveis e só parte entra em `SERVICE_ENV_KEYS` [V] |
| Diagnóstico | `doctor` cobre release, dados, módulos, `msb`, perfis; `/api/health` com profundidade |
| Backup e migração | §6 |
| Logs | journald; retenção documentada no runbook; registro de decisões espelhado |
| Bootstrap de VM | fora do Cockpit: launchers do operador, fixados por hash. O Cockpit só os invoca |

## 11. Decisões e trocas (resumo)

Detalhe, alternativas e o que depende do operador em [DECISIONS](DECISIONS.md).

| Decisão | Escolha | Principal troca |
| --- | --- | --- |
| DA-01 Plataforma | manter Bun/TS/SQLite/zero dependências | dependência de um runtime jovem, mitigada por versão fixada e gate |
| DA-02 Forma | monólito modular com costura | disciplina de contrato em vez de isolamento por processo |
| DA-03 Instalação | release imutável, dados fora do repositório | um passo a mais no upgrade |
| DA-05 Memória | frentes + notas append-only no banco de runtime | schema v8; o operador precisa escrever o objetivo |
| DA-06 Controle | híbrido, estruturado primeiro | recursos exclusivos de TUI ficam fora por ora |
| DA-07 Escalonador | admissão no Cockpit, política no orquestrador, contrato de fio | sem automação de prioridade até existir orquestrador |
| DA-08 Autopilot | extrair o núcleo, não integrar o motor | ~1 400 linhas da branch não entram |
| DA-11 `unknown` | bloqueia o projeto; `abandoned` só com evidência de término; a cerca é parar a VM | mais atrito depois de uma queda, em troca do invariante de um escritor |
| DA-12 Aprovação | fail-closed de ponta a ponta + política enviada pelo Cockpit; nenhum controle por texto de prompt | mais pedidos de aprovação no dia a dia |
| DA-19 Cobrança | guarda no núcleo; chave de API ou método indeterminado recusados sem escolha explícita | uma VM de método ilegível fica bloqueada até o operador escolher |
| DA-13 Observabilidade | leitura local, sem pilha | sem séries históricas ricas |
| DA-14 Frontend | JS puro com registro de telas | sem componentes reativos |
