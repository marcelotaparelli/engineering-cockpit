'use strict';
// Engineering Cockpit UI. Plain DOM, textContent only (no HTML from data), same-origin fetch with session proof.
const $ = id => document.getElementById(id);
const STATE_LABEL = { working: 'Trabalhando', blocked: 'Travado — precisa de você', awaiting_approval: 'Aguardando você', completed: 'Concluído', failed: 'Falhou', interrupted: 'Interrompido', unknown: 'Não confirmado', idle: 'Ocioso', offline: 'Offline', unsupported: 'Sem suporte' };
const RUN_LABEL = { prepared: 'Preparando', dispatching: 'Enviando', running: 'Executando', awaiting_approval: 'Aguardando aprovação', completed: 'Concluído', failed: 'Falhou', interrupted: 'Interrompido', unknown: 'Não confirmado' };
const REASON = {
  transport_lost: 'A conexão com a VM caiu durante a execução. Nada foi reenviado.',
  dispatch_unconfirmed: 'O envio pode ter chegado ao agente, mas não foi confirmado. Nada foi reenviado.',
  process_restarted: 'O Cockpit reiniciou durante a execução. Nada foi reenviado.',
  not_dispatched_before_restart: 'O Cockpit reiniciou antes do envio; o prompt não chegou ao agente.',
  provider_turn_failed: 'O agente encerrou a tarefa com erro (o provedor não informou a causa).',
  provider_turn_error: 'O agente reportou um erro durante a tarefa (causa não classificada).',
  provider_usage_limit: 'Limite de uso ou quota do agente esgotado. Aguarde a renovação ou troque de plano.',
  provider_auth_failed: 'Falha de autenticação do agente na VM. Refaça o login dentro da VM.',
  provider_transport_error: 'Falha de conexão entre o agente e o serviço do modelo. Tente novamente depois.',
  provider_context_window: 'A conversa excedeu a janela de contexto do modelo.',
  provider_bad_request: 'O modelo recusou a requisição (requisição inválida).',
  provider_overloaded: 'O serviço do modelo está sobrecarregado. Tente novamente depois.',
  provider_sandbox_error: 'Erro no sandbox de execução do agente.',
  provider_internal_error: 'Erro interno do serviço do modelo.',
  approval_delivery_unconfirmed: 'A decisão de aprovação não teve entrega confirmada.',
  reconciled: 'Estado confirmado pelo provedor.',
  target_unavailable: 'VM indisponível (parada, ausente ou órfã).',
  provider_status_unknown: 'O agente retornou um estado não reconhecido.',
  provider_session_lost: 'O processo do agente na VM terminou durante a execução. Nada foi reenviado; confira o resultado na VM antes de repetir.',
  turn_time_limit: 'A execução passou do tempo máximo e foi encerrada pelo Cockpit. Nada foi reenviado.',
  cockpit_shutdown: 'O Cockpit foi encerrado (Ctrl+C/SIGTERM) durante a execução. O que já tinha sido transmitido foi salvo; nada foi reenviado.',
  vm_stopped: 'A VM parou ou deixou de existir durante a execução (verificado logo após a queda). Nada foi reenviado; o que já rodou dentro da VM não é conhecido.',
  provider_handle_lost: 'O agente não está mais esperando por esta decisão (a conexão ou o processo terminou).',
  run_ended: 'A execução terminou antes da decisão.',
  ttl_elapsed: 'O prazo para decidir terminou.',
  provider_resolved: 'O próprio agente encerrou o pedido.',
  provider_run_unbound: 'O envio pode ter chegado ao agente, mas ele nunca devolveu um identificador da execução, então não há o que consultar. Confira na VM antes de repetir.',
  provider_cannot_confirm: 'Este agente só confirma uma execução pelo processo que a executava, e esse processo não existe mais (queda ou reinício). O estado continua não confirmado; confira na VM antes de repetir.',
  provider_reports_unknown: 'O agente não soube informar o estado desta execução. Ela continua não confirmada.',
  orphan_owns_turn: 'O servidor do Codex de antes da queda do Cockpit ainda está ativo nesta VM e pode estar executando esta tarefa. A reconciliação não se reconecta a ele nem consulta o agente enquanto ele existir. Confirme dentro da VM que a tarefa terminou, só então encerre o processo órfão (veja "Processo órfão" em "Precisa de você") e reconcilie de novo.',
  orphan_check_unavailable: 'O Cockpit não conseguiu ler o registro de processos órfãos, então não sabe se um servidor do Codex de antes de uma queda ainda executa esta tarefa. Nada foi consultado nem reatado. Confira na VM e tente reconciliar de novo; se persistir, veja os logs do Cockpit (process.ledger_failed).',
};
const ERROR_TEXT = {
  project_busy: 'Já existe uma execução ativa neste projeto. Aguarde ou interrompa antes de enviar outra.',
  target_unavailable: 'A VM não está em execução ou não está mais disponível. Nada foi enviado.',
  idempotency_key_conflict: 'Esta chave de envio já foi usada com outro conteúdo.',
  approval_conflict: 'A aprovação já foi decidida ou mudou. A lista foi atualizada.',
  approval_expired: 'A aprovação expirou ou o agente não está mais esperando por ela.',
  run_not_interruptible: 'A execução ainda não pode ser interrompida (envio em curso) ou já não está ativa.',
  csrf_denied: 'Sessão desta aba inválida para alterações. Entre novamente.',
  invalid_prompt: 'Prompt vazio ou grande demais.',
  invalid_body: 'Resposta inválida: responda todas as perguntas (até 2000 caracteres cada).',
  orphan_process_alive: 'Um processo de uma execução anterior (de antes de uma queda do Cockpit) ainda está ativo nesta sessão ou VM. Nada foi enviado: veja o alerta "Processo órfão" em "Precisa de você".',
};
const ORPHAN_KIND = { codex_app_server: 'O servidor do Codex', claude_session: 'O processo do Claude Code desta sessão', claude_command: 'Uma verificação do Claude Code' };
const TOOL_TITLE = { command: 'Aprovar comando', file_change: 'Aprovar alteração de arquivos', tool: 'Aprovar uso de ferramenta', question: 'O agente pergunta' };
const PROVIDER_NAME = { codex: 'Codex', claude: 'Claude Code', opencode: 'OpenCode' };
const TERMINAL = new Set(['completed', 'failed', 'interrupted']);
const ACTIVE = new Set(['prepared', 'dispatching', 'running', 'awaiting_approval']);

const state = { csrf: null, proof: null, dashboard: null, vm: null, sessionId: null, sessionData: null, run: null, lastEventId: null, stream: null, refreshTimer: null, liveItems: new Map(), retry: 0,
  // F1 (L5): text streamed per in-progress agent item, kept apart from the DOM so a history reload can never drop it.
  streamed: new Map(), historyText: new Map(), completedItems: new Map(), endedRuns: new Set() };
try { state.proof = sessionStorage.getItem('cockpit_session_proof'); } catch {}
try { const view = JSON.parse(sessionStorage.getItem('cockpit_view') || 'null'); if (view) { state.vm = view.vm || null; state.sessionId = view.sessionId || null; } } catch {}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}
function button(text, onClick, className) {
  const node = el('button', text, className);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}
function ago(iso) {
  if (!iso) return 'sem atividade';
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return `há ${seconds}s`;
  if (seconds < 3600) return `há ${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `há ${Math.round(seconds / 3600)} h`;
  return new Date(iso).toLocaleString('pt-BR');
}
function saveView() { try { sessionStorage.setItem('cockpit_view', JSON.stringify({ vm: state.vm, sessionId: state.sessionId })); } catch {} }
function showError(message) { $('error').textContent = message; $('error').hidden = false; }
function clearError() { $('error').hidden = true; $('error').textContent = ''; }
function nonce() { return crypto.randomUUID().replaceAll('-', '') + 'n0'; }

class ApiError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }
async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.proof) headers['X-Session-Proof'] = state.proof;
  let response;
  try { response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...options, headers }); }
  catch (error) { throw new ApiError(error && error.message ? error.message : 'network_error', 0); }
  let data = null;
  try { data = await response.json(); } catch {}
  if (!response.ok) {
    const code = data && data.error && data.error.code ? data.error.code : 'request_failed';
    if (response.status === 401 && path !== '/api/auth/logout') { sessionLost(); }
    throw new ApiError(code, response.status);
  }
  return data;
}
const get = path => request(path);
const post = async (path, body, extra = {}) => {
  const send = () => request(path, { method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.csrf || '', 'X-Request-Nonce': nonce(), ...extra } });
  let result;
  try { result = await send(); }
  catch (error) {
    if (error.status !== 403 || error.code !== 'csrf_denied') throw error;
    // The server closed this CSRF epoch (bounded replay memory) after another request: nothing was executed, because CSRF is
    // checked before any effect. Re-read the token ONCE and resend with a fresh nonce; a second refusal is reported as is.
    const session = await get('/api/auth/session');
    state.csrf = session.csrf;
    applySessionInfo(session);
    result = await send();
  }
  noteServerRenewal(); // a CSRF-verified mutation is operator activity on the server too
  return result;
};

// ---------------------------------------------------------------- F1: sliding session (activity signal, indicator, other tabs)
// The server ends a session after 30 min without operator activity (max. 12 h). Activity is ONLY real input on this page:
// polling, the live stream and timers never send the signal, so an unattended tab expires on its own.
const ACTIVITY_PING_MS = 60_000;
const WARN_BEFORE_MS = 5 * 60_000;
const sessionClock = { expiresAt: null, absoluteAt: null, idleMs: 30 * 60_000, lastInput: 0, lastPing: 0, pinging: false };
function applySessionInfo(info) {
  if (!info) return;
  const expires = Date.parse(info.expires_at); const absolute = Date.parse(info.absolute_expires_at);
  sessionClock.expiresAt = Number.isFinite(expires) ? expires : null;
  sessionClock.absoluteAt = Number.isFinite(absolute) ? absolute : null;
  if (Number.isSafeInteger(info.idle_timeout_seconds) && info.idle_timeout_seconds > 0) sessionClock.idleMs = info.idle_timeout_seconds * 1000;
  renderSessionBadge();
}
function noteServerRenewal() {
  if (sessionClock.expiresAt === null) return;
  const next = Date.now() + sessionClock.idleMs;
  sessionClock.expiresAt = sessionClock.absoluteAt === null ? next : Math.min(next, sessionClock.absoluteAt);
  sessionClock.lastPing = Date.now();
  renderSessionBadge();
}
async function pingActivity() {
  if (!state.proof || !state.csrf || sessionClock.pinging) return;
  sessionClock.pinging = true;
  sessionClock.lastPing = Date.now();
  try { applySessionInfo(await request('/api/auth/session', { headers: { 'X-Session-Activity': 'user' } })); }
  catch { /* 401 already returned to the login */ }
  finally { sessionClock.pinging = false; }
}
function markActivity() {
  sessionClock.lastInput = Date.now();
  if (Date.now() - sessionClock.lastPing >= ACTIVITY_PING_MS) pingActivity();
}
for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) document.addEventListener(type, markActivity, { capture: true, passive: true });
function renderSessionBadge() {
  const badge = $('session');
  if (!badge) return;
  const left = sessionClock.expiresAt === null || !state.proof ? null : sessionClock.expiresAt - Date.now();
  if (left === null || left > WARN_BEFORE_MS) { badge.hidden = true; badge.textContent = ''; return; }
  const minutes = Math.max(0, Math.ceil(left / 60_000));
  const ceiling = sessionClock.absoluteAt !== null && sessionClock.absoluteAt <= sessionClock.expiresAt;
  badge.textContent = ceiling ? `Sessão termina em ${minutes} min (limite de 12 h)` : `Sessão expira em ${minutes} min sem atividade`;
  badge.title = ceiling ? 'A sessão local dura no máximo 12 horas. Depois disso, entre de novo com a credencial local.'
    : 'Sem uso da página (teclado, mouse ou toque) por 30 minutos, a sessão local expira. Qualquer interação a renova.';
  badge.className = 'badge conn warn';
  badge.hidden = false;
}
setInterval(() => {
  if (!state.proof || sessionClock.expiresAt === null) return;
  // Input that arrived inside the throttle window is still reported, once; no input → no signal.
  if (sessionClock.lastInput > sessionClock.lastPing && Date.now() - sessionClock.lastPing >= ACTIVITY_PING_MS) pingActivity();
  if (Date.now() >= sessionClock.expiresAt) { get('/api/auth/session').then(applySessionInfo).catch(() => {}); return; } // the server decides
  renderSessionBadge();
}, 15_000);

// A new tab of this same origin reuses the session of an open tab: the proof travels only over a same-origin
// BroadcastChannel (never the URL, the cookie or storage shared with other ports). Without an open tab, log in again.
const SESSION_PROOF = /^[A-Za-z0-9_-]{22,128}$/;
const peers = typeof BroadcastChannel === 'function' ? new BroadcastChannel('cockpit-session') : null;
let offerWaiter = null;
if (peers) peers.onmessage = event => {
  const message = event.data || {};
  if (message.type === 'request' && state.proof && state.csrf) peers.postMessage({ type: 'offer', proof: state.proof });
  else if (message.type === 'offer' && offerWaiter) offerWaiter(message.proof);
  else if (message.type === 'logout' && state.proof) get('/api/auth/session').catch(() => {}); // 401 → login, if it was ours
};
function adoptPeerSession(exclude) {
  if (!peers) return Promise.resolve(null);
  return new Promise(resolve => {
    const timer = setTimeout(() => { offerWaiter = null; resolve(null); }, 400);
    offerWaiter = proof => {
      if (typeof proof !== 'string' || !SESSION_PROOF.test(proof) || proof === exclude) return;
      clearTimeout(timer); offerWaiter = null; resolve(proof);
    };
    peers.postMessage({ type: 'request' });
  });
}
function useProof(proof) {
  state.proof = proof;
  try { sessionStorage.setItem('cockpit_session_proof', proof); } catch {}
}
let recovering = false;
/** 401: another open tab may hold a newer session (it logged in again); otherwise back to the login form. */
async function sessionLost() {
  const failed = state.proof;
  showLogin();
  if (recovering || !failed) return;
  recovering = true;
  try {
    const proof = await adoptPeerSession(failed);
    if (proof && !state.proof) { useProof(proof); await init(); }
  } finally { recovering = false; }
}

function stopStream() { if (state.stream) { state.stream.abort(); state.stream = null; } }
function showLogin() {
  stopStream();
  if (window.CockpitMission) window.CockpitMission.reset(); // MC-1
  state.csrf = null; state.proof = null; state.dashboard = null;
  sessionClock.expiresAt = null; renderSessionBadge();
  try { sessionStorage.removeItem('cockpit_session_proof'); } catch {}
  $('login').hidden = false; $('logout').hidden = true; $('app').hidden = true; $('refresh').hidden = true; $('live').hidden = true; $('projects-open').hidden = true;
  $('agents').replaceChildren(); $('attention').replaceChildren(); $('conversation').replaceChildren(); $('catalog').replaceChildren();
  catalogState.data = null; catalogState.confirm = null; catalogState.message = null;
  $('source').textContent = 'Acesso local protegido'; $('source').className = 'badge';
  setLive('offline', 'bad');
  $('status').textContent = 'Autenticação local necessária';
}
function showApp() {
  $('login').hidden = true; $('logout').hidden = false; $('app').hidden = false; $('refresh').hidden = false; $('live').hidden = false; $('projects-open').hidden = false;
  if (!state.dashboard) { $('agents').replaceChildren(el('li', 'Carregando agentes…', 'empty-list')); setLive('conectando…', 'warn'); }
  if (window.CockpitMission) window.CockpitMission.appShown(); // MC-1
}
function setLive(text, tone) { $('live').textContent = text; $('live').className = `badge conn ${tone}`; }
function setPane(pane) {
  $('app').dataset.pane = pane;
  for (const tab of document.querySelectorAll('.tabs button')) tab.setAttribute('aria-current', String(tab.dataset.pane === pane));
}
for (const tab of document.querySelectorAll('.tabs button')) tab.addEventListener('click', () => setPane(tab.dataset.pane));
setPane('session');

// MC-1: the start screen is the Mission Control (public/mission.js, the next deferred script). init() awaits the network before
// it gets here, so mission.js is normally loaded already. If it is not (yet), the project picker is shown and mission.js takes
// over the start screen as soon as it loads (startPending); without mission.js at all the picker simply stays the start screen.
let startPending = false;
async function showStart() {
  if (window.CockpitMission) { startPending = false; await window.CockpitMission.show(); }
  else { startPending = true; await loadCatalog(); }
}

async function init() {
  if (!state.proof) {
    const proof = await adoptPeerSession(null);
    if (!proof) { showLogin(); return; }
    useProof(proof);
  }
  try {
    const session = await get('/api/auth/session');
    state.csrf = session.csrf;
    applySessionInfo(session);
    showApp();
    await loadDashboard();
    connectStream();
    if (state.vm) await selectVm(state.vm, state.sessionId);
    else await showStart(); // nothing selected: the Mission Control (MC-1) is the start screen
  } catch (error) { if (error.status !== 401) showError(`Falha ao iniciar: ${error.code}`); }
}

$('login').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('credential');
  const credential = input.value;
  input.value = '';
  $('login-error').hidden = true;
  try {
    const response = await fetch('/api/auth/login', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential }) });
    if (!response.ok) throw new Error('login_failed');
    const session = await response.json();
    state.csrf = session.csrf; useProof(session.proof);
    sessionClock.lastPing = Date.now();
    try { applySessionInfo(await get('/api/auth/session')); } catch {}
    clearError();
    showApp();
    await loadDashboard();
    connectStream();
    if (state.vm) await selectVm(state.vm, state.sessionId);
    else await showStart(); // same start screen as a resumed session
  } catch {
    $('login-error').textContent = 'Credencial recusada ou limite de tentativas atingido.';
    $('login-error').hidden = false;
  }
});

$('logout').addEventListener('click', async () => {
  if (!state.csrf) return;
  try {
    await post('/api/auth/logout', {});
    if (peers) peers.postMessage({ type: 'logout' });
    showLogin();
  } catch (error) {
    if (error.status === 401) {
      showLogin();
      showError('Sessão desta aba inválida. Saída não confirmada; outra aba pode estar autenticada.');
      return;
    }
    showError('Não foi possível confirmar a saída. Tente novamente.');
  }
});

// ---------------------------------------------------------------- dashboard
async function loadDashboard() {
  $('refresh').disabled = true;
  try {
    const data = await get('/api/dashboard');
    state.dashboard = data;
    if (state.lastEventId === null && Number.isSafeInteger(data.cursor)) state.lastEventId = data.cursor;
    $('source').textContent = data.source === 'mock' ? 'SIMULAÇÃO · agente sintético' : 'Host · Microsandbox';
    $('source').className = data.source === 'mock' ? 'badge sim' : 'badge';
    renderAttention(data.attention);
    renderAgents(data);
    renderDiscovery(data);
    $('status').textContent = data.discovery_error ? `Discovery indisponível (${data.discovery_error}); exibindo apenas sessões conhecidas.` : `VMs observadas ${ago(data.observed_at)}`;
    clearError();
  } catch (error) {
    if (error.status === 401) return;
    if (!state.dashboard) $('agents').replaceChildren();
    showError(`Falha ao atualizar: ${error.code}`);
  } finally { $('refresh').disabled = false; }
}

const DISCOVERY_ERROR = {
  msb_timeout: 'o comando msb não respondeu a tempo.', msb_spawn_failed: 'o comando msb não foi encontrado no PATH do Cockpit.',
  project_discovery_failed: 'COCKPIT_PROJECTS_BASE não pôde ser lido.', invalid_vm_json: 'saída do msb não é JSON válido.',
};
function renderDiscovery(data) {
  const box = $('discovery');
  const d = data.discovery || {};
  const lines = [];
  let tone = '';
  if (data.discovery_error) {
    tone = 'bad';
    lines.push(`Não foi possível listar as VMs (${data.discovery_error})${DISCOVERY_ERROR[data.discovery_error] ? ': ' + DISCOVERY_ERROR[data.discovery_error] : '.'}`);
    lines.push('Sessões já conhecidas continuam acessíveis. Diagnóstico local: ./scripts/cockpit discovery-report');
  } else if (!data.vms.length) {
    tone = 'warn';
    lines.push('Nenhuma VM de agente nos projetos autorizados.');
    if (d.outside_grants) lines.push(`${d.outside_grants} VM(s) de agente em projetos não autorizados. Autorize o projeto em Projetos.`);
    if (d.ignored_invalid_project) lines.push(`${d.ignored_invalid_project} VM(s) com nome de projeto fora do padrão (minúsculas, dígitos, - e _).`);
    if (d.ignored_not_agent) lines.push(`${d.ignored_not_agent} sandbox(es) que não são agentes (ignoradas).`);
    lines.push('Detalhes por VM: ./scripts/cockpit discovery-report');
  } else if (d.ignored_invalid_project) {
    tone = 'warn';
    lines.push(`${d.ignored_invalid_project} VM(s) parecem agentes mas têm nome de projeto fora do padrão e foram ignoradas. Veja ./scripts/cockpit discovery-report`);
  }
  box.hidden = !lines.length;
  box.className = `notice ${tone}`;
  box.replaceChildren(...lines.map(line => el('span', line)));
}

function renderAgents(data) {
  const c = data.counts;
  const parts = [[c.working, 'executando'], [c.blocked, 'travado(s)'], [c.awaiting_approval, 'aguardando você'], [c.failed + c.unknown, 'com problema'], [c.completed, c.completed === 1 ? 'concluído' : 'concluídos']].filter(([n]) => n > 0);
  $('counts').textContent = parts.length ? parts.map(([n, label]) => `${n} ${label}`).join(' · ') : `${data.vms.length} agente(s), nenhum em execução`;
  const list = $('agents');
  const filter = $('filter').value.trim().toLowerCase();
  const vms = data.vms.filter(vm => !filter || vm.vm_name.toLowerCase().includes(filter) || String(vm.project || '').toLowerCase().includes(filter));
  list.replaceChildren();
  if (!data.vms.length) { list.append(el('li', data.discovery_error ? 'Sem VMs observadas.' : 'Nenhum agente para mostrar.', 'empty-list')); return; }
  if (!vms.length) { list.append(el('li', 'Nenhum agente corresponde ao filtro.', 'empty-list')); return; }
  const groups = new Map();
  for (const vm of vms) { const key = vm.project || '—'; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(vm); }
  for (const [project, members] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    const group = el('li', null, 'project');
    const head = el('div', null, 'project-name');
    const busy = members.filter(vm => vm.state === 'working' || vm.state === 'blocked' || vm.state === 'awaiting_approval').length;
    head.append(el('span', project), el('span', busy ? `${busy} ativo` : ''));
    const ul = el('ul', null, 'agents');
    for (const vm of members) {
      const item = el('li');
      const node = button('', () => selectVm(vm.vm_name), 'agent');
      node.dataset.vm = vm.vm_name;
      node.setAttribute('aria-pressed', String(vm.vm_name === state.vm));
      const top = el('div', null, 'row');
      top.append(el('span', null, `dot s-${vm.state}`), el('strong', vm.vm_name, 'name'), el('span', STATE_LABEL[vm.state] || vm.state, `chip s-${vm.state}`));
      const where = vm.orphaned ? 'ÓRFÃ: diretório do projeto ausente' : vm.vm_state === 'running' ? 'VM ligada' : vm.vm_state === 'stopped' ? 'VM parada' : 'VM não observada';
      node.append(top, el('div', `${where} · ${ago(vm.last_activity)}`, 'meta'));
      if (vm.state !== 'offline') node.append(el('div', vm.next_step, 'meta'));
      node.title = `${vm.vm_name} — próximo passo: ${vm.next_step}`;
      node.disabled = !vm.runnable && !vm.session_id;
      item.append(node);
      ul.append(item);
    }
    group.append(head, ul);
    list.append(group);
  }
}
$('filter').addEventListener('input', () => { if (state.dashboard) renderAgents(state.dashboard); });

function approvalCard(item, onDone) {
  const li = el('li', null, 'card');
  li.dataset.approval = item.approval_id || item.approvalId || '';
  const summary = item.summary;
  const type = item.action_type || item.actionType;
  const head = el('div', null, 'head');
  const title = type === 'tool' && summary && summary.toolName ? `${TOOL_TITLE.tool}: ${summary.toolName}` : TOOL_TITLE[type] || TOOL_TITLE.command;
  head.append(el('strong', title), el('span', ago(item.created_at || item.createdAt), 'where'));
  li.append(head);
  if (item.vm_name) li.append(el('div', `${item.project || ''} · ${item.vm_name}`, 'where'));
  const id = item.approval_id || item.approvalId;
  const version = item.version;
  const actions = el('div', null, 'actions');
  const submit = body => async () => {
    for (const control of li.querySelectorAll('button, input, textarea')) control.disabled = true;
    try { await post(`/api/approvals/${encodeURIComponent(id)}/decision`, { ...body, expected_version: version }); }
    catch (error) { showError(ERROR_TEXT[error.code] || `Falha na decisão: ${error.code}`); }
    await onDone();
  };
  if (!summary) li.append(el('div', 'Detalhes indisponíveis (conexão perdida).', 'muted'));
  if (type === 'question') {
    // Each question is answered by choosing an offered option or writing a free answer; nothing is pre-selected.
    const readers = [];
    (summary && summary.questions || []).forEach((question, qIndex) => {
      const box = el('fieldset', null, 'question');
      box.append(el('legend', question.header ? `${question.header}: ${question.question}` : question.question));
      const name = `q-${id}-${qIndex}`;
      const choices = [];
      for (const option of question.options || []) {
        const label = el('label', null, 'choice');
        const input = document.createElement('input');
        input.type = question.multiSelect ? 'checkbox' : 'radio';
        input.name = name;
        input.value = option.label;
        choices.push(input);
        label.append(input, el('span', option.label));
        if (option.description) label.append(el('span', ` — ${option.description}`, 'muted small'));
        box.append(label);
      }
      const free = document.createElement('textarea');
      free.rows = 1; free.maxLength = 2000; free.placeholder = 'Outra resposta (opcional)';
      box.append(free);
      readers.push(() => {
        const text = free.value.trim();
        const picked = choices.filter(input => input.checked).map(input => input.value);
        return [question.question, text || picked.join(', ')];
      });
      li.append(box);
    });
    const answer = async () => {
      const entries = readers.map(read => read());
      if (!entries.length || entries.some(([, value]) => !value)) { showError(ERROR_TEXT.invalid_body); return; }
      await submit({ decision: 'approve', answers: Object.fromEntries(entries) })();
    };
    actions.append(button('Responder', answer, 'primary'), button('Não responder', submit({ decision: 'reject' }), 'danger'));
  } else {
    if (summary && summary.command) li.append(el('pre', summary.command));
    if (summary && summary.files && summary.files.length) li.append(el('pre', summary.files.join('\n')));
    if (summary && summary.reason) li.append(el('div', summary.reason, 'muted'));
    if (summary && summary.cwd) li.append(el('div', `cwd: ${summary.cwd}`, 'muted'));
    if (summary && summary.detail) {
      // The exact input that will run if approved (display only, text nodes).
      const details = el('details', null, 'detail');
      details.open = type !== 'command';
      details.append(el('summary', 'Entrada completa da ferramenta'), el('pre', summary.detail));
      li.append(details);
      if (summary.truncated) li.append(el('div', 'Atenção: a entrada é maior do que o exibido. Aprove só se confiar no restante.', 'muted small warn'));
    }
    actions.append(button('Aprovar', submit({ decision: 'approve' }), 'primary'), button('Rejeitar', submit({ decision: 'reject' }), 'danger'));
  }
  if (item.session_id && item.vm_name && item.session_id !== state.sessionId) actions.append(button('Abrir sessão', () => selectVm(item.vm_name, item.session_id)));
  li.append(actions);
  return li;
}

// The selected session already shows its own pending question as a full form: the global inbox keeps only a pointer to it
// (same approval, same count) so the answer is never offered twice. Other sessions keep the full, answerable card.
function shownInSession(item) {
  const id = item.approval_id || item.approvalId;
  const type = item.action_type || item.actionType;
  if (type !== 'question' || !id || !item.session_id || item.session_id !== state.sessionId || !state.sessionData) return false;
  return (state.sessionData.approvals || []).some(a => (a.approval_id || a.approvalId) === id);
}
function sessionPointer(item) {
  const li = el('li', null, 'card pointer');
  const head = el('div', null, 'head');
  head.append(el('strong', 'O agente pergunta'), el('span', ago(item.created_at || item.createdAt), 'where'));
  li.append(head, el('div', `${item.project || ''} · ${item.vm_name}`, 'where'));
  li.append(el('div', 'A pergunta está aberta na sessão selecionada. Responda por lá.', 'muted small'));
  const id = item.approval_id || item.approvalId;
  const actions = el('div', null, 'actions');
  actions.append(button('Ir para a pergunta', () => {
    setPane('session');
    const target = [...document.querySelectorAll('#session-approvals .card')].find(card => card.dataset.approval === id);
    if (!target) return;
    target.scrollIntoView({ block: 'nearest' });
    const first = target.querySelector('input, textarea, button');
    if (first) first.focus();
  }));
  li.append(actions);
  return li;
}

function renderAttention(items) {
  const list = $('attention');
  list.replaceChildren();
  for (const id of ['attention-count', 'tab-count']) { $(id).textContent = String(items.length); $(id).className = items.length ? 'count hot' : 'count'; }
  if (!items.length) { list.append(el('li', 'Nada pendente. Quando um agente pedir aprovação ou travar, aparece aqui.', 'empty-list')); return; }
  for (const item of items) {
    if (item.kind === 'approval') { list.append(shownInSession(item) ? sessionPointer(item) : approvalCard(item, refreshAll)); continue; }
    const li = el('li', null, 'card bad');
    const head = el('div', null, 'head');
    if (item.kind === 'blocked') {
      head.append(el('strong', 'Agente travado'), el('span', ago(item.created_at), 'where'));
      li.append(head, el('div', `${item.project || ''} · ${item.vm_name}`, 'where'));
      li.append(el('div', `O agente pediu algo que o Cockpit não consegue responder com segurança (${item.method}${item.occurrences > 1 ? `, ${item.occurrences}×` : ''}). A tarefa não avança sozinha.`, 'muted small'));
      li.append(el('div', 'O que fazer: abra a sessão, interrompa a execução e reformule o prompt sem exigir essa interação.', 'muted small'));
      const actions = el('div', null, 'actions');
      actions.append(button('Abrir e interromper', () => selectVm(item.vm_name, item.session_id), 'danger'));
      li.append(actions);
      list.append(li);
      continue;
    }
    if (item.kind === 'run_outside_access') {
      head.append(el('strong', 'Execução sem acesso no Cockpit'), el('span', ago(item.created_at), 'where'));
      li.append(head, el('div', `${item.project || ''} · ${item.vm_name}`, 'where'));
      li.append(el('div', `${item.runs} execução(ões) ativa(s) ou não confirmada(s) num projeto ${item.reserved ? 'reservado' : 'cujo acesso foi revogado'}. Ela(s) pode(m) ainda estar rodando na VM; o Cockpit não encerra nada sozinho.`, 'muted small'));
      li.append(el('div', item.reserved ? 'O que fazer: confira na VM. Projeto reservado: o Cockpit não abre sessões nem histórico dele.' : 'O que fazer: autorize o projeto de novo em Projetos para acompanhar, interromper ou reconciliar; ou confira na VM.', 'muted small'));
      list.append(li);
      continue;
    }
    if (item.kind === 'orphan_process') {
      head.append(el('strong', 'Processo órfão de antes de uma queda'), el('span', ago(item.created_at), 'where'));
      li.append(head, el('div', `${item.project || ''} · ${item.vm_name}`, 'where'));
      if (item.reserved || item.outside_access) li.append(el('div', `${item.reserved ? 'Projeto reservado' : 'Projeto sem acesso (revogado)'}: o Cockpit não abre suas sessões nem seu histórico, mas mostra este processo para você decidir.`, 'muted small'));
      li.append(el('div', `${ORPHAN_KIND[item.process_kind] || 'Um processo'} (pid ${item.pid}) continua ativo depois que o Cockpit caiu. Ele pode ainda estar executando uma tarefa, sem supervisão e sem como pedir aprovação.`, 'muted small'));
      li.append(el('div', item.blocks === 'vm' ? 'Novos envios para esta VM ficam bloqueados enquanto ele existir.' : item.blocks === 'session' ? 'Novos envios para esta sessão ficam bloqueados enquanto ele existir.' : 'Não bloqueia envios.', 'muted small'));
      li.append(el('div', `O que fazer: confira o resultado na VM; quando for seguro, encerre-o no host com kill ${item.pid}. O Cockpit nunca o encerra sozinho.`, 'muted small'));
      const actions = el('div', null, 'actions');
      if (item.session_id) actions.append(button('Abrir sessão', () => selectVm(item.vm_name, item.session_id)));
      li.append(actions);
      list.append(li);
      continue;
    }
    head.append(el('strong', item.kind === 'unknown_run' ? 'Execução não confirmada' : 'Execução falhou'), el('span', ago(item.created_at), 'where'));
    li.append(head, el('div', `${item.project || ''} · ${item.vm_name}`, 'where'));
    li.append(el('div', REASON[item.reason_code] || item.reason_code || '', 'muted small'));
    const actions = el('div', null, 'actions');
    actions.append(button(item.kind === 'unknown_run' ? 'Abrir e reconciliar' : 'Abrir sessão', () => selectVm(item.vm_name, item.session_id)));
    li.append(actions);
    list.append(li);
  }
}

// ---------------------------------------------------------------- project picker
// Discovery is not authorization: every project directory is listed, but only an authorized project can be opened. Authorizing
// is an explicit, confirmed act (CSRF-protected, audited on the server). VMs are reused as they are: never created or started.
const AGENT_STATUS = {
  ready: 'VM ligada',
  stopped: 'VM parada: ligue pelo launcher (o Cockpit não liga VMs)',
  absent: 'Sem VM: crie pelo launcher (o Cockpit não cria VMs)',
  reserved: 'VM reservada: o Cockpit não opera esta VM',
  unsupported: 'Provider sem suporte no Cockpit',
  not_authorized: 'Autorize o projeto para usar',
  project_missing: 'Diretório do projeto ausente',
  unobserved: 'VMs não observadas agora',
};
const GRANT_ERROR = {
  project_reserved: 'Projeto reservado: não pode ser autorizado pela interface.',
  grant_from_config: 'Autorizado pela configuração (COCKPIT_ALLOWED_PROJECTS): só pode ser removido lá.',
  project_busy: 'Há uma execução ativa neste projeto. Aguarde ou interrompa antes de revogar.',
  orphan_process_alive: 'Há um processo órfão de uma execução anterior neste projeto. Resolva-o (veja "Precisa de você") antes de revogar.',
  grant_limit_reached: 'Limite de projetos autorizados pela interface atingido.',
  grants_read_only: 'Autorização pela interface desligada neste Cockpit (COCKPIT_UI_GRANTS=off).',
  resource_not_found: 'Projeto não encontrado na pasta de projetos agora (ou já não autorizado). A lista foi atualizada.',
};
const catalogState = { data: null, confirm: null, busy: false, message: null };

function projectsVisible() { return !$('app').hidden && !$('empty').hidden; }
async function showProjects() {
  ++selectToken; // a selection still loading must not reopen a session over the picker
  if (window.CockpitMission) window.CockpitMission.hide(); // MC-1
  state.vm = null; state.sessionId = null; saveView();
  for (const node of document.querySelectorAll('.agent')) node.setAttribute('aria-pressed', 'false');
  $('session-view').hidden = true; $('empty').hidden = false;
  setPane('session');
  await loadCatalog();
}
$('projects-open').addEventListener('click', () => { showProjects(); });
$('projects-back').addEventListener('click', () => { showProjects(); }); // the way back on narrow screens (top bar button hidden)
async function loadCatalog() {
  try { catalogState.data = await get('/api/catalog'); }
  catch (error) {
    if (error.status === 401) return;
    catalogState.message = { text: `Não foi possível listar os projetos (${error.code}).`, tone: 'bad' };
  }
  renderCatalog();
}
function grantChip(project) {
  if (project.grant === 'config') return ['Autorizado · configuração', 's-completed'];
  if (project.grant === 'ui') return ['Autorizado', 's-completed'];
  if (project.reserved) return ['Reservado', 's-unsupported'];
  return ['Não autorizado', 's-idle'];
}
function renderCatalog() {
  const data = catalogState.data;
  const notes = [];
  let tone = '';
  if (catalogState.message) { notes.push(catalogState.message.text); tone = catalogState.message.tone; }
  if (data && data.discovery_error) { notes.push(`Pasta de projetos ou VMs indisponível (${data.discovery_error}): exibindo só projetos autorizados.`); tone = 'bad'; }
  else if (data && !data.projects.length) { notes.push('Nenhum projeto encontrado na pasta de projetos (COCKPIT_PROJECTS_BASE).'); tone = tone || 'warn'; }
  if (data && !data.ui_grants) notes.push('Autorização pela interface desligada neste Cockpit: os projetos vêm de COCKPIT_ALLOWED_PROJECTS.');
  const box = $('catalog-notice');
  box.hidden = !notes.length;
  box.className = `notice ${tone}`;
  box.replaceChildren(...notes.map(line => el('span', line)));
  const list = $('catalog');
  if (!data) { list.replaceChildren(); return; }
  const filter = $('project-filter').value.trim().toLowerCase();
  const projects = data.projects.filter(project => !filter || project.name.includes(filter))
    .sort((a, b) => Number(b.authorized) - Number(a.authorized) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  list.replaceChildren(...projects.map(projectCard));
  if (!projects.length && data.projects.length) list.append(el('li', 'Nenhum projeto corresponde ao filtro.', 'empty-list'));
}
$('project-filter').addEventListener('input', renderCatalog);
function projectCard(project) {
  const li = el('li', null, `catalog-item${project.authorized ? ' authorized' : ''}`);
  li.dataset.project = project.name;
  const head = el('div', null, 'row');
  const [label, tone] = grantChip(project);
  head.append(el('strong', project.name, 'name'), el('span', label, `chip ${tone}`));
  li.append(head);
  if (project.present === false) li.append(el('div', 'Diretório ausente na pasta de projetos: nada pode ser aberto.', 'meta'));
  const picks = el('div', null, 'picks');
  for (const agent of project.agents) {
    const known = state.dashboard && state.dashboard.vms.find(vm => vm.vm_name === agent.vm_name);
    // Ready to open, or a stopped VM whose earlier sessions can still be read.
    const openable = project.authorized && (agent.status === 'ready' || Boolean(known && known.session_id));
    const pick = button('', () => openAgent(agent.vm_name), project.authorized && agent.status === 'ready' ? 'pick primary' : 'pick');
    pick.dataset.vm = agent.vm_name;
    pick.append(el('strong', PROVIDER_NAME[agent.provider] || agent.provider), el('span', AGENT_STATUS[agent.status] || agent.status, 'meta'));
    pick.disabled = !openable || catalogState.busy;
    pick.title = `${agent.vm_name} — ${AGENT_STATUS[agent.status] || agent.status}`;
    picks.append(pick);
  }
  li.append(picks);
  if (catalogState.confirm && catalogState.confirm.project === project.name) { li.append(confirmBox(project, catalogState.confirm.action)); return li; }
  const actions = el('div', null, 'actions');
  if (project.can_authorize) actions.append(button('Autorizar', () => askGrant(project.name, 'grant'), 'grant'));
  if (project.can_revoke) actions.append(button('Revogar acesso', () => askGrant(project.name, 'revoke'), 'ghost revoke'));
  if (project.grant === 'config') actions.append(el('span', 'Definido em COCKPIT_ALLOWED_PROJECTS.', 'muted small'));
  else if (project.config_ignored) actions.append(el('span', 'Projeto reservado: a entrada em COCKPIT_ALLOWED_PROJECTS não tem efeito. Nada é aberto, executado ou exibido.', 'muted small'));
  else if (project.reserved) actions.append(el('span', 'Projeto reservado: não pode ser autorizado, executado nem ter histórico exibido.', 'muted small'));
  if (actions.childNodes.length) li.append(actions);
  return li;
}
function askGrant(project, action) { catalogState.confirm = { project, action }; catalogState.message = null; renderCatalog(); }
function confirmBox(project, action) {
  const box = el('div', null, 'notice warn confirm');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', action === 'grant' ? `Confirmar autorização de ${project.name}` : `Confirmar revogação de ${project.name}`);
  box.append(el('span', action === 'grant'
    ? `Autorizar ${project.name}? O Cockpit poderá abrir sessões e enviar prompts às VMs deste projeto que já existem. Nenhuma VM é criada ou ligada.`
    : `Revogar o acesso a ${project.name}? As sessões e o histórico deixam de aparecer até autorizar de novo; nada é apagado.`));
  const actions = el('span', null, 'actions');
  const confirm = button(action === 'grant' ? 'Confirmar autorização' : 'Confirmar revogação', () => changeGrant(project.name, action), action === 'grant' ? 'primary confirm-yes' : 'danger confirm-yes');
  confirm.disabled = catalogState.busy;
  actions.append(confirm, button('Cancelar', () => { catalogState.confirm = null; renderCatalog(); }, 'confirm-no'));
  box.append(actions);
  return box;
}
async function changeGrant(project, action) {
  if (catalogState.busy) return;
  catalogState.busy = true;
  renderCatalog();
  try {
    await post(`/api/projects/${encodeURIComponent(project)}/${action}`, { confirm: project });
    catalogState.message = { text: action === 'grant' ? `${project} autorizado. Escolha Claude Code ou Codex.` : `Acesso a ${project} revogado.`, tone: '' };
  } catch (error) {
    if (error.status === 401) { catalogState.busy = false; return; }
    catalogState.message = { text: GRANT_ERROR[error.code] || `Não foi possível concluir (${error.code}).`, tone: 'bad' };
  }
  catalogState.confirm = null;
  catalogState.busy = false;
  await loadDashboard();
  await loadCatalog();
}
async function openAgent(vmName) {
  if (!state.dashboard || !state.dashboard.vms.some(vm => vm.vm_name === vmName)) await loadDashboard();
  await selectVm(vmName);
}

// ---------------------------------------------------------------- session workspace
let selectToken = 0;
async function selectVm(vmName, sessionId) {
  const token = ++selectToken;
  state.vm = vmName;
  if (sessionId) { state.sessionId = sessionId; saveView(); }
  for (const node of document.querySelectorAll('.agent')) node.setAttribute('aria-pressed', String(node.dataset.vm === vmName));
  setPane('session');
  const vm = state.dashboard && state.dashboard.vms.find(item => item.vm_name === vmName);
  if (window.CockpitMission) window.CockpitMission.hide(); // MC-1: a session opens over the Mission Control
  $('empty').hidden = true; $('session-view').hidden = false;
  $('vm-title').textContent = vmName;
  $('vm-meta').textContent = vm ? `Projeto ${vm.project} · ${vm.provider} · VM ${vm.vm_state === 'running' ? 'ligada' : vm.vm_state === 'stopped' ? 'parada' : 'não observada'}${vm.orphaned ? ' · órfã' : ''}` : 'VM não observada agora';
  $('new-session').disabled = !(vm && vm.runnable);
  const known = state.dashboard ? state.dashboard.sessions.filter(item => item.vm_name === vmName) : [];
  const select = $('session-select');
  select.replaceChildren();
  for (const item of known) {
    const option = el('option', `Sessão ${item.thread_id.slice(0, 8)} · atividade ${ago(item.last_activity)}`);
    option.value = `s:${item.session_id}`;
    select.append(option);
  }
  // Providers that cannot enumerate their sessions (Claude Code) only offer the Cockpit's own sessions.
  if (vm && vm.runnable && !(vm.capabilities && vm.capabilities.sessionListing === 'cockpit')) {
    try {
      const threads = await get(`/api/vms/${encodeURIComponent(vmName)}/threads`);
      for (const thread of threads.threads.filter(item => !item.sessionId)) {
        const option = el('option', `Retomar thread ${PROVIDER_NAME[vm.provider] || vm.provider} ${thread.id.slice(0, 8)} · ${ago(thread.updatedAt)}`);
        option.value = `t:${thread.id}`;
        select.append(option);
      }
    } catch (error) { if (error.status !== 401) $('composer-note').textContent = `Threads do agente indisponíveis: ${error.code}`; }
    if (token !== selectToken) return; // a newer selection superseded this one while threads loaded
  }
  if (!select.options.length) {
    const option = el('option', 'Nenhuma sessão — crie uma nova');
    option.value = '';
    select.append(option);
  }
  const preferred = sessionId || (vm && vm.session_id) || (known[0] && known[0].session_id);
  if (preferred && [...select.options].some(option => option.value === `s:${preferred}`)) select.value = `s:${preferred}`;
  await openSelected();
  $('run-bar').scrollIntoView && $('run-bar').scrollIntoView({ block: 'nearest' });
}

async function openSelected() {
  const value = $('session-select').value;
  if (value.startsWith('t:')) {
    try {
      const session = await post('/api/sessions', { vm_name: state.vm, mode: 'resume', thread_id: value.slice(2) });
      await loadDashboard();
      await selectVm(state.vm, session.session_id);
    } catch (error) { showError(`Não foi possível retomar: ${ERROR_TEXT[error.code] || error.code}`); }
    return;
  }
  state.sessionId = value.startsWith('s:') ? value.slice(2) : null;
  saveView();
  state.liveItems.clear();
  await loadSession(true);
}
$('session-select').addEventListener('change', openSelected);
$('new-session').addEventListener('click', async () => {
  $('new-session').disabled = true;
  try {
    const session = await post('/api/sessions', { vm_name: state.vm, mode: 'new' });
    await loadDashboard();
    await selectVm(state.vm, session.session_id);
  } catch (error) { showError(`Não foi possível abrir sessão: ${ERROR_TEXT[error.code] || error.code}`); }
  finally { $('new-session').disabled = false; }
});

async function loadSession(withHistory) {
  const conversation = $('conversation');
  renderPending();
  if (!state.sessionId) {
    conversation.replaceChildren(el('li', 'Crie uma sessão para conversar com o agente.', 'msg note'));
    $('run-bar').hidden = true; $('session-approvals').replaceChildren(); updateComposer();
    return;
  }
  try {
    const data = await get(`/api/sessions/${encodeURIComponent(state.sessionId)}`);
    state.sessionData = data;
    state.run = data.runs[0] || null;
    renderRun();
    const approvals = $('session-approvals');
    approvals.replaceChildren(...data.approvals.map(item => approvalCard(item, refreshAll)));
    if (state.dashboard) renderAttention(state.dashboard.attention);
    if (withHistory) await loadHistory();
  } catch (error) {
    if (error.status === 401) return;
    if (error.status === 404) { state.sessionId = null; saveView(); }
    showError(`Falha ao carregar sessão: ${error.code}`);
  }
  updateComposer();
}

const HISTORY_NOTE = 'Histórico registrado pelo Cockpit: mostra o que o Cockpit observou nesta sessão. Saídas de ferramentas não são armazenadas.';
// Renders one history item and indexes it by id, so a later live event for the same item replaces it instead of duplicating it.
function historyNode(item) {
  // A history page read before an answer completed must not replace the completed text this page already shows.
  const completed = item.id && state.completedItems.get(item.id);
  if (completed && item.kind === 'agent_message' && (completed.text || '').length > (item.text || '').length) item = completed;
  if (item.id && item.kind === 'agent_message' && !item.incomplete) state.historyText.set(item.id, item.text || '');
  const streamed = item.id && state.streamed.get(item.id);
  // An answer still streaming: the persisted prefix joined with what this page already received (never shorter, never twice).
  const node = streamed && streamed.sessionId === state.sessionId ? liveNode(item.id) : renderItem(item);
  if (item.id) state.liveItems.set(item.id, node);
  return node;
}

// ---------------------------------------------------------------- F1 (L5): streamed text survives history reloads
const MAX_STREAMED_ITEMS = 64;
const MAX_STREAMED_CHARS = 256 * 1024;
/**
 * Joins a persisted prefix with streamed text that may start before, at or after the prefix's end. Overlaps shorter than
 * MIN_OVERLAP are not trusted (a shared space or letter is not evidence); then the two are only concatenated. Any residual
 * gap is transient: the completed item or the end-of-run history replaces the text.
 */
const MIN_OVERLAP = 8;
function mergeText(persisted, streamed) {
  if (!persisted) return streamed;
  if (streamed.startsWith(persisted)) return streamed;
  if (persisted.startsWith(streamed)) return persisted;
  for (let k = Math.min(persisted.length, streamed.length) - 1; k >= MIN_OVERLAP; k--) {
    if (persisted.endsWith(streamed.slice(0, k))) return persisted + streamed.slice(k);
  }
  return persisted + streamed;
}
function liveNode(itemId) {
  const entry = state.streamed.get(itemId);
  return el('li', mergeText(state.historyText.get(itemId) || '', entry ? entry.text : ''), 'msg agent live');
}
function recordDelta(event) {
  let entry = state.streamed.get(event.itemId);
  if (!entry) {
    if (state.streamed.size >= MAX_STREAMED_ITEMS) state.streamed.delete(state.streamed.keys().next().value);
    entry = { sessionId: event.session_id, text: '' };
    state.streamed.set(event.itemId, entry);
  }
  if (entry.text.length < MAX_STREAMED_CHARS) entry.text += String(event.delta || '');
}
function forgetStreamed(sessionId) { for (const [id, entry] of state.streamed) if (entry.sessionId === sessionId) state.streamed.delete(id); }
function remember(collection, key, value) {
  if (collection instanceof Map) collection.set(key, value); else collection.add(key);
  if (collection.size > 512) collection.delete(collection.keys().next().value);
}
function olderButton(sessionId, cursor) {
  const li = el('li', '', 'msg note older');
  li.append(button('Carregar mensagens anteriores', async () => {
    try {
      const page = await get(`/api/sessions/${encodeURIComponent(sessionId)}/history?before=${encodeURIComponent(cursor)}`);
      if (state.sessionId !== sessionId) return;
      const nodes = page.items.filter(item => !state.liveItems.has(item.id)).map(historyNode);
      li.replaceWith(...(page.next_cursor ? [olderButton(sessionId, page.next_cursor)] : []), ...nodes);
    } catch (error) { if (error.status !== 401) showError(`Falha ao carregar mensagens anteriores: ${error.code}`); }
  }));
  return li;
}

async function loadHistory() {
  const conversation = $('conversation');
  const sessionId = state.sessionId;
  try {
    const page = await get(`/api/sessions/${encodeURIComponent(sessionId)}/history`);
    if (state.sessionId !== sessionId) return;
    conversation.replaceChildren();
    state.liveItems.clear();
    state.historyText.clear();
    const caps = state.sessionData && state.sessionData.session && state.sessionData.session.capabilities;
    if (caps && caps.history === 'cockpit') conversation.append(el('li', HISTORY_NOTE, 'msg note memory'));
    if (page.next_cursor) conversation.append(olderButton(sessionId, page.next_cursor));
    for (const item of page.items) conversation.append(historyNode(item));
    // Answers this page is receiving that the history does not contain yet (a provider that does not persist partials).
    let streaming = 0;
    for (const [id, entry] of state.streamed) {
      if (entry.sessionId !== sessionId || state.liveItems.has(id)) continue;
      const node = liveNode(id);
      state.liveItems.set(id, node);
      conversation.append(node);
      streaming++;
    }
    if (!page.items.length && !streaming) conversation.append(el('li', 'Sessão sem mensagens ainda.', 'msg note'));
  } catch (error) {
    if (error.status === 401) return;
    conversation.replaceChildren(el('li', `Histórico indisponível (${error.code}). A execução continua sendo acompanhada ao vivo.`, 'msg note'));
  }
  syncRunEnd();
  conversation.scrollTop = conversation.scrollHeight;
}

// A permission outcome the operator did not decide: always shown, never folded into the normal status.
const ITEM_NOTICE = {
  auto_denied: 'Negado automaticamente pelo agente, sem pedir aprovação ao Cockpit. Verifique o roteamento de permissões.',
  unapproved_execution: 'Executado sem aprovação do Cockpit (permitido pela configuração dentro da VM).',
};
function withNotice(node, item) {
  if (item.notice && ITEM_NOTICE[item.notice]) node.append(el('div', ITEM_NOTICE[item.notice], 'item-notice small'));
  return node;
}

const APPROVAL_STATE = { pending: 'pendente', approved: 'aprovada', denied: 'rejeitada', expired: 'expirada' };
const QUESTION_STATE = { pending: 'aguardando resposta', approved: 'respondida', denied: 'não respondida', expired: 'expirada' };
function renderApproval(item) {
  const approval = item.approval || {};
  const question = approval.actionType === 'question';
  const label = (question ? QUESTION_STATE : APPROVAL_STATE)[approval.status] || approval.status || '';
  const what = question ? 'Pergunta do agente' : `Aprovação${approval.toolName ? ` · ${approval.toolName}` : ''}`;
  const node = el('li', `${what} [${label}${approval.status === 'expired' && approval.reasonCode ? ` · ${REASON[approval.reasonCode] || approval.reasonCode}` : ''}]`, `msg action approval ${approval.status || ''}`);
  if (approval.command) node.append(el('div', `$ ${approval.command}`, 'muted'));
  if (approval.files && approval.files.length) node.append(el('div', approval.files.join(', '), 'muted'));
  for (const text of approval.questions || []) {
    node.append(el('div', text, 'muted'));
    const answer = approval.answers && Object.hasOwn(approval.answers, text) ? approval.answers[text] : null;
    if (answer !== null) node.append(el('div', `Resposta: ${answer}`, 'answer'));
  }
  return node;
}

function renderItem(item) {
  const node = item.kind === 'approval' ? renderApproval(item) : renderItemBody(item);
  if (item.notice) withNotice(node, item);
  // Persisted history: what never reached its final form is shown as such, never as a finished answer.
  if (item.incomplete) node.append(el('div', item.kind === 'agent_message' ? 'Resposta incompleta: a execução terminou antes de concluí-la.' : 'Incompleto: a execução terminou antes da conclusão.', 'item-incomplete small'));
  if (item.outputOmitted) node.append(el('div', 'Saída não armazenada pelo Cockpit.', 'muted small'));
  if (item.truncated) node.append(el('div', 'Conteúdo cortado no limite de armazenamento.', 'muted small'));
  return node;
}

function renderItemBody(item) {
  if (item.kind === 'user_message') return el('li', item.text || '', 'msg user');
  if (item.kind === 'agent_message') return el('li', item.text || '', 'msg agent');
  if (item.kind === 'command') {
    const status = item.status || 'in_progress';
    const node = el('li', `$ ${item.command || ''}  [${status}${item.exitCode === null || item.exitCode === undefined ? '' : ` · exit ${item.exitCode}`}]`, `msg action ${status}`);
    if (item.text) node.append(el('div', item.text, 'muted'));
    return node;
  }
  if (item.kind === 'file_change') return el('li', `Arquivos (${item.status || 'pendente'}): ${(item.files || []).join(', ')}`, `msg action ${item.status || ''}`);
  if (item.kind === 'plan') return el('li', `Plano: ${item.text || ''}`, 'msg note');
  if (item.kind === 'tool') {
    const status = item.status || 'in_progress';
    const node = el('li', `${item.tool || 'ferramenta'}${item.text && status === 'in_progress' ? ` · ${item.text}` : ''}  [${status}]`, `msg action ${status}`);
    if (item.text && status !== 'in_progress') node.append(el('div', item.text, 'muted'));
    return node;
  }
  if (item.kind === 'reasoning') {
    if (item.text) return el('li', `Raciocínio: ${item.text}`, 'msg note');
    // Empty reasoning is only a transient "thinking" placeholder while a run is active; never after it ended.
    const live = !state.run || ACTIVE.has(state.run.status);
    return live ? el('li', 'Raciocinando…', 'msg note thinking') : el('li', 'Raciocínio (sem resumo)', 'msg note');
  }
  return el('li', item.kind, 'msg note');
}

const END_NOTE = { interrupted: 'Execução interrompida — o agente parou antes de concluir esta resposta.', failed: 'Execução falhou.', unknown: 'Resultado não confirmado.' };
// Settles transient indicators once the run is no longer active; idempotent, never touches real history items.
function syncRunEnd() {
  const conversation = $('conversation');
  const run = state.run;
  const ended = run && !ACTIVE.has(run.status);
  if (ended) for (const node of conversation.querySelectorAll('.thinking')) { node.textContent = 'Raciocínio (sem resumo)'; node.classList.remove('thinking'); }
  for (const node of conversation.querySelectorAll('.run-end')) node.remove();
  if (ended && run.status === 'interrupted') conversation.append(el('li', END_NOTE.interrupted, 'msg note run-end'));
}

function renderRun() {
  const run = state.run;
  $('run-bar').hidden = !run;
  if (!run) return;
  syncRunEnd();
  const blocked = state.dashboard && state.dashboard.attention.some(item => item.kind === 'blocked' && item.run_id === run.run_id);
  $('run-status').textContent = blocked ? 'Travado — precisa de você' : RUN_LABEL[run.status] || run.status;
  $('run-status').className = `chip s-${blocked ? 'blocked' : run.status}`;
  const parts = [];
  if (run.reason_code) parts.push(REASON[run.reason_code] || run.reason_code);
  const metrics = run.metrics || {};
  if (metrics.durationMs !== null && metrics.durationMs !== undefined) parts.push(`duração ${(metrics.durationMs / 1000).toFixed(1)}s`);
  const scope = metrics.tokenScope === 'run' ? 'desta execução' : 'acumulado da sessão';
  parts.push(metrics.inputTokens === null || metrics.inputTokens === undefined ? 'tokens: não medido' : `tokens (${scope}): ${metrics.inputTokens} in / ${metrics.outputTokens ?? 'não medido'} out`);
  $('run-detail').textContent = parts.join(' · ');
  $('interrupt').hidden = !(run.status === 'running' || run.status === 'awaiting_approval');
  $('interrupt').disabled = !run.provider_bound;
  $('reconcile').hidden = run.status !== 'unknown';
}

function updateComposer() {
  const vm = state.dashboard && state.dashboard.vms.find(item => item.vm_name === state.vm);
  const busy = state.run && ACTIVE.has(state.run.status);
  const usable = Boolean(state.sessionId && vm && vm.runnable);
  $('prompt').disabled = !usable;
  $('send').disabled = !usable || busy;
  $('composer-note').textContent = !state.sessionId ? '' : !usable ? 'VM indisponível: envio desabilitado.' : busy ? 'Execução em andamento: aguarde, decida aprovações ou interrompa.' : '';
}

$('interrupt').addEventListener('click', async () => {
  if (!state.run) return;
  $('interrupt').disabled = true;
  try { await post(`/api/runs/${encodeURIComponent(state.run.run_id)}/interrupt`, {}); $('composer-note').textContent = 'Interrupção solicitada; aguardando confirmação do agente.'; }
  catch (error) { showError(ERROR_TEXT[error.code] || `Falha ao interromper: ${error.code}`); $('interrupt').disabled = false; }
});
$('reconcile').addEventListener('click', async () => {
  if (!state.run) return;
  $('reconcile').disabled = true;
  try {
    const result = await post(`/api/runs/${encodeURIComponent(state.run.run_id)}/reconcile`, {});
    const outcome = result && result.reconciliation;
    // Without provider evidence the run stays "não confirmado": say why, never imply success or failure.
    await refreshAll(); await loadHistory();
    if (outcome && outcome.result === 'unconfirmed') showError(`Reconciliação sem evidência: ${REASON[outcome.reason_code] || outcome.reason_code}`);
  }
  catch (error) { showError(`Reconciliação indisponível: ${ERROR_TEXT[error.code] || error.code}`); }
  finally { $('reconcile').disabled = false; }
});

// ---------------------------------------------------------------- sending, exactly once
function readPending() { try { return JSON.parse(sessionStorage.getItem('cockpit_pending_send') || 'null'); } catch { return null; } }
function writePending(value) { try { if (value) sessionStorage.setItem('cockpit_pending_send', JSON.stringify(value)); else sessionStorage.removeItem('cockpit_pending_send'); } catch {} }
function renderPending() {
  const pending = readPending();
  $('pending').hidden = !(pending && pending.sessionId === state.sessionId);
}
async function send(pending) {
  $('send').disabled = true;
  writePending(pending);
  try {
    const run = await post(`/api/sessions/${encodeURIComponent(pending.sessionId)}/runs`, { prompt: pending.prompt }, { 'Idempotency-Key': pending.key });
    writePending(null);
    $('prompt').value = '';
    state.run = run;
    const conversation = $('conversation');
    if (conversation.firstChild && conversation.firstChild.classList.contains('note')) conversation.replaceChildren();
    if (!run.replayed) conversation.append(el('li', pending.prompt, 'msg user'));
    conversation.scrollTop = conversation.scrollHeight;
    renderRun();
    await refreshAll();
  } catch (error) {
    if (error.status === 0) { $('composer-note').textContent = 'Sem confirmação do servidor. Use "Confirmar envio" — a mesma chave impede duplicação.'; }
    else { writePending(null); showError(ERROR_TEXT[error.code] || `Envio recusado: ${error.code}`); }
  }
  renderPending();
  updateComposer();
}
$('composer').addEventListener('submit', event => {
  event.preventDefault();
  const prompt = $('prompt').value;
  if (!prompt.trim() || !state.sessionId) return;
  send({ sessionId: state.sessionId, key: crypto.randomUUID().replaceAll('-', ''), prompt });
});
$('prompt').addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) $('composer').requestSubmit(); });
$('pending-confirm').addEventListener('click', () => { const pending = readPending(); if (pending) send(pending); });
$('pending-discard').addEventListener('click', () => { writePending(null); renderPending(); });

// ---------------------------------------------------------------- live stream
function scheduleRefresh() {
  if (state.refreshTimer) return;
  state.refreshTimer = setTimeout(async () => { state.refreshTimer = null; await refreshAll(); }, 250);
}
async function refreshAll() {
  await loadDashboard();
  if (window.CockpitMission) await window.CockpitMission.refresh(); // MC-1 (only while it is visible)
  if (projectsVisible() && !catalogState.busy && !catalogState.confirm) await loadCatalog();
  if (state.sessionId) await loadSession(false);
}
function onJournal(event) {
  scheduleRefresh();
  // A run that ended — including one that became "não confirmado" — is redrawn from the persisted history (incomplete items).
  if (event.payload && (TERMINAL.has(event.payload.to) || event.payload.to === 'unknown')) {
    forgetStreamed(event.session_id);
    if (event.run_id) remember(state.endedRuns, event.run_id); // late deltas of an ended run are ignored
  }
  if (event.session_id === state.sessionId && event.payload && (TERMINAL.has(event.payload.to) || event.payload.to === 'unknown')) {
    setTimeout(() => { if (state.sessionId === event.session_id) loadHistory(); }, 300);
  }
}
function onLive(event) {
  if (window.CockpitMission) window.CockpitMission.onLive(event); // MC-1: debounced refresh of the overview, never on text deltas
  // Deltas are recorded for every visible session (bounded), so switching sessions mid-answer loses nothing.
  if (event.kind === 'delta' && event.itemId && !state.completedItems.has(event.itemId) && !state.endedRuns.has(event.run_id)) recordDelta(event);
  if (event.kind === 'item' && event.phase === 'completed' && event.item && event.item.id) {
    state.streamed.delete(event.item.id);
    remember(state.completedItems, event.item.id, event.item);
  }
  if (event.session_id !== state.sessionId) return;
  const conversation = $('conversation');
  if (conversation.firstChild && conversation.firstChild.classList.contains('note') && conversation.children.length === 1) conversation.replaceChildren();
  if (event.kind === 'delta') {
    if (!state.streamed.has(event.itemId)) return; // late delta of an answer already completed
    const existing = state.liveItems.get(event.itemId);
    if (existing && existing.classList.contains('live')) {
      const entry = state.streamed.get(event.itemId);
      existing.textContent = mergeText(state.historyText.get(event.itemId) || '', entry.text);
    } else {
      const node = liveNode(event.itemId);
      if (existing) existing.replaceWith(node); else conversation.append(node);
      state.liveItems.set(event.itemId, node);
    }
  } else if (event.kind === 'item') {
    const item = event.item;
    if (item.kind === 'user_message') return; // already shown on send
    const rendered = renderItem(item);
    const existing = state.liveItems.get(item.id);
    if (item.kind === 'agent_message' && event.phase === 'started') return;
    if (existing) existing.replaceWith(rendered); else conversation.append(rendered);
    if (event.phase === 'completed' && item.kind === 'agent_message') rendered.classList.remove('live');
    state.liveItems.set(item.id, rendered);
  } else if (event.kind === 'error') {
    conversation.append(el('li', `Erro do agente${event.willRetry ? ' (tentando novamente)' : ''}: ${event.message || 'sem detalhe'}`, 'msg error'));
  } else if (event.kind === 'status' && event.errorMessage) {
    conversation.append(el('li', event.errorMessage, 'msg error'));
  } else if (event.kind === 'notice' && event.code === 'provider_request_unsupported') {
    conversation.append(el('li', 'O agente pediu uma interação que o Cockpit ainda não suporta. Interrompa e reformule a tarefa.', 'msg error'));
  } else if (event.kind === 'approval') {
    scheduleRefresh();
  }
  syncRunEnd(); // a late live event must not resurrect a "thinking" indicator after the run ended
  conversation.scrollTop = conversation.scrollHeight;
}

async function connectStream() {
  stopStream();
  if (!state.proof) return;
  const controller = new AbortController();
  state.stream = controller;
  const headers = { 'X-Session-Proof': state.proof };
  if (state.lastEventId !== null) headers['Last-Event-ID'] = String(state.lastEventId);
  try {
    const response = await fetch('/api/events', { credentials: 'same-origin', cache: 'no-store', headers, signal: controller.signal });
    if (response.status === 401) { showLogin(); return; }
    if (!response.ok || !response.body) throw new Error('stream_failed');
    setLive('ao vivo', 'ok');
    state.retry = 0;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        let type = 'message'; let id = null; let data = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event: ')) type = line.slice(7);
          else if (line.startsWith('id: ')) id = line.slice(4);
          else if (line.startsWith('data: ')) data += line.slice(6);
        }
        if (!data) continue;
        let payload;
        try { payload = JSON.parse(data); } catch { continue; }
        if (id !== null && /^\d+$/.test(id)) state.lastEventId = Number(id);
        if (type === 'journal') onJournal(payload); else if (type === 'live') onLive(payload);
      }
    }
  } catch (error) {
    if (controller.signal.aborted) return;
  }
  if (state.stream !== controller || !state.proof || !$('live')) return; // page gone or logged out
  // Reconnect with backoff; the cursor guarantees no durable event is lost meanwhile.
  setLive('reconectando…', 'warn');
  state.retry = Math.min(state.retry + 1, 5);
  setTimeout(() => { if (state.stream === controller) { scheduleRefresh(); connectStream(); } }, 500 * 2 ** state.retry);
}

$('refresh').addEventListener('click', refreshAll);
init();
