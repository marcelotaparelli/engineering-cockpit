'use strict';
// MC-1 — Mission Control (docs/mission-control.md §B.3). The start screen: what every authorized project's agents are doing,
// without opening a conversation. Loaded after app.js and built on its helpers (get, el, button, ago, selectVm, state…).
//
// Honesty rules, enforced here as in the API:
//  - a VM that is on, an agent with live work, a run that has not ended and a completed run are four separate lines, never merged;
//  - "Agora" is only the activity the agent itself reported as started (command, tool, file), and only while the run is active;
//  - no percentage, ETA, cost or "next step of the agent" exists anywhere: the only next step shown is the operator's own;
//  - "não medido / não registrado / indisponível" is written out, never shown as zero.
// Refresh: on journal events (app.js refreshAll), on live agent events (debounced, never on text deltas) and on "Atualizar".
// Never on a timer: the 30 s timer below only re-renders relative times locally. No request here carries the session
// activity header, so the Mission Control never keeps the HTTP session alive by itself.
(() => {
  const KIND_NOW = { agent_message: 'Escrevendo resposta', reasoning: 'Raciocinando', command: 'Comando', file_change: 'Alterando arquivo', tool: 'Ferramenta', plan: 'Atualizando o plano', other: 'Outra atividade' };
  const KIND_DONE = { agent_message: 'Mensagem do agente', reasoning: 'Raciocínio', command: 'Comando', file_change: 'Alteração de arquivo', tool: 'Ferramenta', plan: 'Plano', other: 'Outra atividade' };
  const ITEM_STATUS = { completed: 'concluído', failed: 'falhou', declined: 'recusado' };
  const VM_STATE = { running: 'VM ligada', stopped: 'VM parada', unknown: 'VM não observada agora' };
  const ATTENTION_STATES = new Set(['blocked', 'awaiting_approval', 'unknown', 'failed']);
  const ACTIVE_RUN = new Set(['prepared', 'dispatching', 'running', 'awaiting_approval']);
  const LIVE_KINDS = new Set(['item', 'status', 'approval', 'error', 'notice']);
  const mc = { data: null, error: null, visible: false, liveTimer: null, tick: null, loading: null, home: null };

  const $m = id => document.getElementById(id);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const quote = excerpt => `“${excerpt.text}”${excerpt.truncated ? ' (trecho)' : ''}`;
  const duration = ms => ms === null || ms === undefined ? null : ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1).replace('.', ',')} h`;

  // ------------------------------------------------------------------ view switching (the inbox list is MOVED, never duplicated)
  function moveAttention(intoMission) {
    const list = $m('attention');
    if (!list) return;
    if (!mc.home) mc.home = { parent: list.parentNode, next: list.nextSibling };
    if (intoMission) $m('mission-attention-slot').append(list);
    else if (list.parentNode !== mc.home.parent) mc.home.parent.insertBefore(list, mc.home.next);
    $m('attention-moved').hidden = !intoMission;
  }
  async function show() {
    ++selectToken; // a selection still loading must not open a session over the Mission Control
    state.vm = null; state.sessionId = null; saveView();
    for (const node of document.querySelectorAll('.agent')) node.setAttribute('aria-pressed', 'false');
    $m('session-view').hidden = true; $m('empty').hidden = true; $m('mission').hidden = false;
    $m('app').dataset.view = 'mission';
    mc.visible = true;
    $m('mission-open').setAttribute('aria-current', 'page');
    moveAttention(true);
    setPane('session');
    if (!mc.tick) mc.tick = setInterval(() => { if (mc.visible && mc.data) render(); }, 30_000);
    await load();
  }
  function hide() {
    if (!mc.visible && $m('mission').hidden) return;
    mc.visible = false;
    $m('mission').hidden = true;
    delete $m('app').dataset.view;
    $m('mission-open').removeAttribute('aria-current');
    moveAttention(false);
    if (mc.tick) { clearInterval(mc.tick); mc.tick = null; }
    if (mc.liveTimer) { clearTimeout(mc.liveTimer); mc.liveTimer = null; }
  }
  function reset() { hide(); mc.data = null; mc.error = null; $m('mission-open').hidden = true; $m('mission-projects').replaceChildren(); }
  function appShown() { $m('mission-open').hidden = false; }
  function load() {
    if (mc.loading) return mc.loading;
    mc.loading = (async () => {
      try { mc.data = await get('/api/mission-control'); mc.error = null; }
      catch (error) { if (error.status === 401) return; mc.error = error.code; }
      if (mc.visible) render();
    })().finally(() => { mc.loading = null; });
    return mc.loading;
  }
  async function refresh() { if (mc.visible) await load(); }
  function onLive(event) {
    if (!mc.visible || !event || !LIVE_KINDS.has(event.kind)) return; // text deltas never trigger a request
    if (mc.liveTimer) return;
    mc.liveTimer = setTimeout(() => { mc.liveTimer = null; load(); }, 1000);
  }

  // ------------------------------------------------------------------ rendering (text nodes only)
  function chip(text, tone, extra = '') { return el('span', text, `chip ${tone}${extra}`); }
  function summary(data) {
    const s = data.summary;
    const r = s.recent;
    $m('mission-summary').replaceChildren(
      s.vms_running === null ? chip('VMs não observadas agora', 's-unknown', ' mc-fact') : chip(plural(s.vms_running, 'VM ligada', 'VMs ligadas'), 's-idle', ' mc-fact'),
      chip(plural(s.agents_active, 'agente ativo', 'agentes ativos'), s.agents_active ? 's-working' : 's-idle', ' mc-fact'),
      chip(plural(s.runs_active, 'execução em andamento', 'execuções em andamento'), s.runs_active ? 's-running' : 's-idle', ' mc-fact'),
      el('span', `Últimas 24 h: ${plural(r.completed, 'concluída', 'concluídas')} · ${plural(r.failed, 'falhou', 'falharam')} · ${plural(r.interrupted, 'interrompida', 'interrompidas')} · ${plural(r.unknown, 'não confirmada', 'não confirmadas')}`, 'muted small mc-recent'),
    );
    const status = $m('mission-status');
    // A failed refresh keeps the last data on screen, but says so: nothing below is presented as current.
    const stale = mc.error ? `Atualização falhou (${mc.error}): exibindo dados de ${ago(data.generated_at)}. ` : '';
    status.textContent = stale + (data.discovery_error ? `VMs não observadas agora (${data.discovery_error}): o estado das máquinas pode estar desatualizado.` : `VMs observadas ${ago(data.observed_at)} · painel gerado ${ago(data.generated_at)}`);
    status.className = data.discovery_error || mc.error ? 'notice bad' : 'muted small';
  }
  function rank(project) {
    if (project.attention > 0) return 0;
    let best = 3;
    for (const agent of project.agents) {
      const s = agent.agent.state;
      if (ATTENTION_STATES.has(s)) best = Math.min(best, 0);
      else if (s === 'working') best = Math.min(best, 1);
      else if (agent.run && agent.run.ended_at && Date.now() - Date.parse(agent.run.ended_at) < 24 * 3_600_000) best = Math.min(best, 2);
    }
    return best;
  }
  function counts(run) {
    const c = run.counts;
    if (!c) return 'atividade não registrada para esta execução';
    return `${plural(c.commands, 'comando', 'comandos')}${c.commands_failed ? ` (${c.commands_failed} com erro)` : ''} · ${plural(c.file_changes, 'alteração de arquivo', 'alterações de arquivo')}`;
  }
  function tokens(metrics) {
    if (metrics.input_tokens === null && metrics.output_tokens === null) return 'tokens não medidos';
    const scope = metrics.token_scope === 'run' ? 'desta execução' : metrics.token_scope === 'session_cumulative' ? 'acumulados da sessão' : '';
    const fmt = n => n === null ? '—' : n.toLocaleString('pt-BR');
    return `tokens ${scope}: ${fmt(metrics.input_tokens)} entrada · ${fmt(metrics.output_tokens)} saída`;
  }
  function activity(item, now) {
    const label = (now ? KIND_NOW : KIND_DONE)[item.kind] || item.kind;
    const what = [item.kind === 'tool' ? item.tool : null, item.hint].filter(Boolean).join(': ');
    return what ? `${label} · ${what}` : label;
  }
  function fact(label, value, extra) {
    const row = el('div', null, `mc-row${extra ? ` ${extra}` : ''}`);
    row.append(el('span', label, 'mc-label'), el('span', value, 'mc-value'));
    return row;
  }
  function agentBlock(agent) {
    const box = el('div', null, 'mc-agent');
    box.dataset.vm = agent.vm_name;
    box.dataset.state = agent.agent.state;
    const head = el('div', null, 'row');
    head.append(el('span', null, `dot s-${agent.agent.state}`), el('strong', agent.vm_name, 'name'),
      el('span', PROVIDER_NAME[agent.provider] || agent.provider || '', 'muted small'), chip(STATE_LABEL[agent.agent.state] || agent.agent.state, `s-${agent.agent.state}`, ' mc-agent-state'));
    box.append(head);
    const vmText = agent.vm.orphaned ? 'VM órfã: diretório do projeto ausente' : VM_STATE[agent.vm.state] || agent.vm.state;
    box.append(fact('Máquina', `${vmText} · ${plural(agent.sessions, 'sessão no Cockpit', 'sessões no Cockpit')}`, 'mc-vm'));
    const run = agent.run;
    if (!run) box.append(fact('Execução', agent.sessions ? 'nenhuma execução registrada nas sessões' : 'nenhuma sessão aberta pelo Cockpit', 'mc-run mc-missing'));
    else {
      // An unknown run has not "ended": the Cockpit only lost the means to confirm it. Say when that happened, nothing more.
      const when = run.status === 'unknown' ? `sem confirmação desde ${ago(run.ended_at || run.started_at || run.created_at)}`
        : run.ended_at ? `terminou ${ago(run.ended_at)}` : run.started_at ? `iniciada ${ago(run.started_at)}` : `criada ${ago(run.created_at)}`;
      const took = duration(run.metrics.duration_ms);
      box.append(fact('Execução', `${RUN_LABEL[run.status] || run.status} · ${when}${took ? ` · durou ${took}` : ''}`, `mc-run s-${run.status}`));
      if (run.reason_code && (run.status === 'failed' || run.status === 'unknown' || run.status === 'interrupted')) box.append(fact('Motivo', REASON[run.reason_code] || run.reason_code, 'mc-reason'));
      box.append(fact('Objetivo', run.objective ? quote(run.objective) : 'não registrado (execução anterior a este registro ou fora da retenção)', run.objective ? 'mc-objective' : 'mc-objective mc-missing'));
      if (ACTIVE_RUN.has(run.status)) box.append(fact('Agora', run.current ? `${activity(run.current, true)} · desde ${ago(run.current.since)}` : 'nenhuma atividade em andamento relatada pelo agente', run.current ? 'mc-now' : 'mc-now mc-missing'));
      box.append(fact('Última atividade', run.last ? `${activity(run.last, false)}${run.last.status ? ` (${ITEM_STATUS[run.last.status]})` : ''} · ${ago(run.last.at)}` : 'nenhuma registrada', run.last ? 'mc-last' : 'mc-last mc-missing'));
      box.append(fact('Feito', `${counts(run)}${run.progress_partial ? ' — só o que o Cockpit observou antes de perder a execução' : ''}`, 'mc-counts'));
      if (run.files.length) box.append(fact('Arquivos', `${run.files.join(', ')}${run.counts && run.counts.files_total > run.files.length ? ` (+${run.counts.files_total - run.files.length})` : ''}`, 'mc-files'));
      if (run.result) box.append(fact('Resultado', `${quote(run.result)} — ${run.progress_partial ? 'última mensagem observada pelo Cockpit; pode não ser a final' : 'última mensagem do agente'}`, 'mc-result'));
      box.append(fact('Uso', tokens(run.metrics), 'mc-tokens'));
    }
    box.append(fact('Sua ação', agent.agent.next_step, 'mc-next'));
    const actions = el('div', null, 'actions');
    const open = button(run && run.status === 'unknown' ? 'Abrir e reconciliar' : 'Abrir sessão', () => selectVm(agent.vm_name, agent.session_id || undefined), agent.agent.active ? 'primary mc-open' : 'mc-open');
    open.disabled = !agent.vm.runnable && !agent.session_id;
    actions.append(open);
    box.append(actions);
    return box;
  }
  function projectCard(project) {
    const card = el('li', null, `catalog-item authorized mc-project${project.attention ? ' mc-hot' : ''}`);
    card.dataset.project = project.name;
    const head = el('div', null, 'row');
    head.append(el('strong', project.name, 'name'));
    if (project.attention) head.append(chip(plural(project.attention, 'pendência', 'pendências'), 's-awaiting_approval'));
    card.append(head);
    const engaged = project.agents.filter(agent => agent.run || agent.sessions > 0);
    const others = project.agents.filter(agent => !(agent.run || agent.sessions > 0));
    for (const agent of engaged) card.append(agentBlock(agent));
    if (!project.agents.length) card.append(el('div', mc.data && mc.data.discovery_error ? 'VMs deste projeto não observadas agora.' : 'Nenhuma VM deste projeto observada.', 'meta mc-others'));
    if (others.length) {
      card.append(el('div', `Sem sessão no Cockpit: ${others.map(agent => `${agent.vm_name} (${agent.vm.orphaned ? 'órfã' : agent.agent.state === 'unsupported' ? 'sem suporte' : VM_STATE[agent.vm.state] || agent.vm.state})`).join(', ')}`, 'meta mc-others'));
    }
    return card;
  }
  function health(data) {
    const r = data.health.reliability;
    const d = data.health.discovery || {};
    const tile = (title, value, detail) => { const t = el('div', null, 'mc-tile'); t.append(el('span', title, 'mc-tile-title'), el('strong', value, 'mc-tile-value'), el('span', detail, 'muted small')); return t; };
    const tiles = [];
    if (!r) tiles.push(tile('Confiabilidade', '—', 'contadores indisponíveis neste Cockpit'));
    else {
      tiles.push(tile('Execuções enviadas', String(r.runs_dispatched), `${r.dispatch_failed} falha(s) de envio · ${r.dispatch_unconfirmed} envio(s) não confirmado(s)`));
      tiles.push(tile('Perdas de conexão', String(Number(r.transport_lost) + Number(r.provider_session_lost)), `${r.vm_stopped} classificada(s) como VM parada`));
      tiles.push(tile('Reconciliações', `${r.reconcile_confirmed} / ${r.reconcile_unconfirmed}`, 'com evidência / sem evidência'));
      tiles.push(tile('Processos órfãos', String(r.orphan_processes), r.orphan_processes ? 'veja "Precisa de você"' : 'nenhum vivo'));
      tiles.push(tile('Conexões com agentes', String(r.provider_connections), 'abertas por este Cockpit'));
    }
    tiles.push(tile('Descoberta', d.ok ? String(d.observed_vms) : '—', d.ok ? `VMs observadas · ${d.outside_grants ?? 0} fora dos projetos autorizados` : 'VMs não observadas agora'));
    tiles.push(tile('CPU / memória', '—', 'indisponível: o msb list não informa recursos por VM'));
    $m('mission-health').replaceChildren(...tiles);
    $m('mission-health-since').textContent = r && r.since ? `Contadores desde o início deste Cockpit (${ago(r.since)}); zeram a cada reinício.` : '';
  }
  function render() {
    const data = mc.data;
    const list = $m('mission-projects');
    if (mc.error && !data) { list.replaceChildren(el('li', `Não foi possível carregar o Mission Control (${mc.error}).`, 'empty-list')); return; }
    if (!data) { list.replaceChildren(el('li', 'Carregando…', 'empty-list')); return; }
    summary(data);
    $m('mission-attention-count').textContent = String(data.summary.attention);
    $m('mission-attention-count').className = data.summary.attention ? 'count hot' : 'count';
    const ranked = data.projects.map(project => ({ project, rank: rank(project) }));
    const live = ranked.filter(item => item.rank < 3).sort((a, b) => a.rank - b.rank || a.project.name.localeCompare(b.project.name));
    const quiet = ranked.filter(item => item.rank === 3);
    list.replaceChildren(...live.map(item => projectCard(item.project)));
    if (!live.length) list.append(el('li', data.discovery_error ? `VMs não observadas agora (${data.discovery_error}); nenhuma execução registrada pelo Cockpit precisa de atenção.`
      : data.projects.length ? 'Nenhum projeto com execução em andamento, pendência ou resultado nas últimas 24 h.' : 'Nenhum projeto autorizado. Abra "Projetos" para autorizar um.', 'empty-list'));
    $m('mission-idle').hidden = !quiet.length;
    $m('mission-idle-title').textContent = plural(quiet.length, 'projeto sem atividade recente', 'projetos sem atividade recente');
    $m('mission-idle-list').replaceChildren(...quiet.map(item => projectCard(item.project)));
    health(data);
  }

  $m('mission-open').addEventListener('click', () => { show(); });
  window.CockpitMission = Object.freeze({ show, hide, reset, refresh, onLive, appShown, visible: () => mc.visible });
  // Loaded after the app was already shown (or after it fell back to the picker as start screen): catch up.
  if (!$m('app').hidden) appShown();
  if (startPending && !state.vm) { startPending = false; show(); }
})();
