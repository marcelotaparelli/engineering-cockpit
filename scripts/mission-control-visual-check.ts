import { join } from "node:path";
import { apiClient, startMissionCockpit, waitFor } from "../tests/support/mission-cockpit.ts";
import { findChromium, launchBrowser, type Page } from "../tests/support/browser.ts";

/**
 * MC-1 acceptance in a real Chromium (docs/mission-control.md §F.2, criteria 1–8; criterion 9 is the suite).
 * SIMULATED Cockpit only (tests/support/mission-cockpit.ts): simulated Codex/Claude, no VM, no msb, no quota, own port.
 * A second local session (API client) authorizes projects and sends prompts, as another tab would; the browser under test only
 * watches and acts from the Mission Control. Every fetch of the page is recorded by a script injected before load (CDP).
 * Usage: CHROMIUM=/usr/bin/chromium bun scripts/mission-control-visual-check.ts <output dir>. Exit 0 = all PASS.
 */
const out = process.argv[2];
if (!out) { console.error("usage: mission-control-visual-check.ts <output dir>"); process.exit(64); }
const chromium = findChromium();
if (!chromium) { console.log(JSON.stringify({ check: "chromium", result: "NOT_VERIFIED" })); process.exit(2); }

const RECORDER = `(() => {
  window.__requests = [];
  const original = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const headers = init.headers || {};
    const activity = Object.keys(headers).some(key => key.toLowerCase() === 'x-session-activity');
    const entry = { url: String(input), method: init.method || 'GET', activity, body: typeof init.body === 'string' ? init.body : null, at: Date.now(), status: null };
    window.__requests.push(entry);
    return original(input, init).then(response => { entry.status = response.status; return response; });
  };
})();`;

const results: Array<{ check: string; result: "PASS" | "FAIL"; detail?: string }> = [];
const check = (name: string, ok: boolean, detail?: string) => { results.push({ check: name, result: ok ? "PASS" : "FAIL", ...(detail ? { detail } : {}) }); };
type Recorded = { url: string; method: string; activity: boolean; body: string | null; at: number };
const requests = (page: Page) => page.js<Recorded[]>("window.__requests");
const card = (vm: string) => `#mission [data-vm="${vm}"]`;

const cockpit = await startMissionCockpit({ codexDelayMs: 60 });
const api = await apiClient(cockpit);
const browser = await launchBrowser(chromium, out);
try {
  for (const project of ["alpha", "beta", "gamma", "delta"]) await api.grant(project);
  // A run that completed earlier, in its own project; its VM is then stopped (simulated inventory): a COMPLETED run on a
  // STOPPED VM — two facts the Mission Control must keep apart.
  const delta = cockpit.vms.find(vm => vm.name === "codex-delta")!;
  delta.status = "Running";
  const finished = await api.send("codex-delta", "Gerar a fixture do msb list 0.6.8 a partir do registro sanitizado");
  await waitFor(() => cockpit.runtime.getRun(finished.runId)!.status === "completed", 10_000);
  delta.status = "Stopped";

  const page = await browser.newPage();
  await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: RECORDER });
  await page.goto(cockpit.url);
  await page.until(`!document.getElementById('login').hidden`);
  await page.js(`(() => { document.getElementById('credential').value = ${JSON.stringify(cockpit.token)}; document.getElementById('login').requestSubmit(); return true; })()`);

  // 1. Start screen = Mission Control; no provider-touching request.
  check("1_start_screen_is_mission_control", await page.until(`!document.getElementById('mission').hidden && document.getElementById('empty').hidden && document.getElementById('session-view').hidden`, 8000));
  await page.until(`document.querySelectorAll('#mission .mc-project').length >= 1`, 8000);
  let recorded = await requests(page);
  check("1_no_threads_or_history_request", !recorded.some(r => /\/threads$|\/history/.test(r.url)), recorded.map(r => r.url).join(" "));

  // Work starts elsewhere (another session): an approval in alpha; a long Codex run in gamma that loses its transport; a long
  // Claude run in beta (text deltas only for ~6 s).
  const alpha = await api.send("codex-alpha", "Precisa de aprovação: rodar a suíte de testes do módulo de sessões deslizantes");
  const gamma = await api.send("codex-gamma", "Tarefa lenta: atualizar dependências do projeto e rodar os testes");
  await waitFor(() => cockpit.runtime.getRun(alpha.runId)!.status === "awaiting_approval", 8000);
  await waitFor(() => cockpit.runtime.getRun(gamma.runId)!.providerRunId !== null, 8000);
  for (const transport of cockpit.codexTransports.get("codex-gamma") ?? []) transport.crash();
  const gammaUnknown = await waitFor(() => cockpit.runtime.getRun(gamma.runId)!.status === "unknown", 8000);
  const beta = await api.send("claude-beta", "slow: revisar o README e propor melhorias de clareza para o operador");
  await waitFor(() => cockpit.runtime.getRun(beta.runId)!.status === "running", 8000);

  // 6 (part 1). No polling, and text deltas never trigger a refresh: a 2.5 s window while claude-beta only streams text. The
  // window opens 1.8 s after the run started, so the (legitimate, 1 s debounced) refresh for its start has already happened.
  await Bun.sleep(1800);
  if (process.env.MC_DEBUG) await page.js(`(() => { window.__ev = []; const o = onLive; onLive = e => { window.__ev.push(['live', e.kind, e.run_id, Date.now()]); return o(e); }; const j = onJournal; onJournal = e => { window.__ev.push(['journal', JSON.stringify(e).slice(0, 160), Date.now()]); return j(e); }; return true; })()`);
  const before = (await requests(page)).filter(r => r.url.endsWith("/api/mission-control")).length;
  await Bun.sleep(2500);
  const quiet = (await requests(page)).filter(r => r.url.endsWith("/api/mission-control")).length;
  if (process.env.MC_DEBUG) console.error(JSON.stringify(await page.js("window.__ev.filter(e => e[1] !== 'delta')")));
  check("6_no_polling_and_no_refresh_on_deltas", quiet === before && cockpit.runtime.getRun(beta.runId)!.status === "running", `${before} → ${quiet}`);

  // 2. Objective, current activity and last activity of each agent, without opening a conversation.
  check("2_alpha_objective", await page.until(`(document.querySelector('${card("codex-alpha")} .mc-objective') || {}).textContent?.includes('rodar a suíte de testes do módulo de sessões')`, 8000));
  check("2_alpha_now_is_the_reported_command", (await page.text(`${card("codex-alpha")} .mc-now`)).includes("Comando · bun test"));
  check("2_beta_objective_and_running", await page.until(`(document.querySelector('${card("claude-beta")} .mc-objective') || {}).textContent?.includes('revisar o README') && document.querySelector('${card("claude-beta")} .mc-run').textContent.includes('Executando')`, 8000));
  check("2_delta_completed_with_result", await page.until(`(document.querySelector('${card("codex-delta")} .mc-result') || {}).textContent?.includes('última mensagem do agente')`) &&
    !(await page.visible(`${card("codex-delta")} .mc-now`)));
  check("2_delta_vm_stopped_but_run_completed", (await page.text(`${card("codex-delta")} .mc-vm`)).includes("VM parada") && (await page.text(`${card("codex-delta")} .mc-run`)).includes("Concluído"));
  const summaryText = await page.text("#mission-summary");
  check("2_distinct_vm_agent_run_lines", /VMs? ligadas?/.test(summaryText) && /agentes? ativos?/.test(summaryText) && /execuç(ão|ões) em andamento/.test(summaryText), summaryText);

  // 4. The run that lost its transport is unknown: dashed, offers reconcile, has no "Agora", and nothing was resent.
  check("4_unknown_reached", gammaUnknown);
  check("4_unknown_never_said_to_have_ended", await page.until(`(document.querySelector('${card("codex-gamma")} .mc-run') || {}).textContent?.includes('sem confirmação desde') && !document.querySelector('${card("codex-gamma")} .mc-run').textContent.includes('terminou')`, 8000));
  check("4_unknown_shown_with_reconcile", await page.until(`(document.querySelector('${card("codex-gamma")} .mc-run') || {}).textContent?.includes('Não confirmado') && [...document.querySelectorAll('${card("codex-gamma")} button')].some(b => b.textContent === 'Abrir e reconciliar')`, 8000));
  check("4_unknown_has_no_now_line", !(await page.visible(`${card("codex-gamma")} .mc-now`)));
  check("4_nothing_resent", cockpit.runtime.getRun(gamma.runId)!.executionCount === 1);
  recorded = await requests(page);
  check("2_still_no_threads_or_history_request", !recorded.some(r => /\/threads$|\/history/.test(r.url)));
  await page.shot("1-mission-control-1440.png");

  // 3. The approval is decided from the Mission Control strip, with its exact expected_version.
  check("3_approval_in_strip", await page.until(`Boolean(document.querySelector('#mission-attention-slot [data-approval]'))`));
  check("3_inbox_column_hidden_on_desktop", !(await page.visible(".pane-inbox")));
  await page.clickByText("#mission-attention-slot [data-approval] button", "Aprovar");
  check("3_run_continues_after_decision", await waitFor(() => cockpit.runtime.getRun(alpha.runId)!.status === "completed", 8000));
  recorded = await requests(page);
  const decision = recorded.find(r => r.url.includes("/decision"));
  check("3_decision_with_expected_version", Boolean(decision && /"expected_version":\d+/.test(decision.body ?? "") && decision.body!.includes('"decision":"approve"')), decision?.body ?? "none");
  check("3_alpha_completed_card", await page.until(`(document.querySelector('${card("codex-alpha")} .mc-run') || {}).textContent?.includes('Concluído') && (document.querySelector('${card("codex-alpha")} .mc-counts') || {}).textContent?.includes('1 comando')`, 8000));
  await page.shot("2-mission-control-after-approval.png");

  // 5. A revoked project disappears from the cards and stays visible as "execução sem acesso".
  const revoke = await api.revoke("gamma");
  check("5_revoke_accepted", revoke.status === 200, JSON.stringify(revoke.body));
  await page.click("#refresh");
  check("5_gamma_card_gone", await page.until(`!document.querySelector('#mission [data-project="gamma"]')`, 8000));
  check("5_outside_access_listed", await page.until(`document.getElementById('mission-attention-slot').textContent.includes('Execução sem acesso no Cockpit')`, 8000));

  // 6 (part 2). No request of the page ever carried the session activity signal (no real input happened).
  recorded = await requests(page);
  check("6_no_session_activity_header", recorded.every(r => !r.activity), String(recorded.filter(r => r.activity).length));

  // 7. Health tiles: unavailable data is written out; counters say since when.
  const healthText = await page.text("#mission-health");
  check("7_cpu_memory_marked_unavailable", healthText.includes("CPU / memória") && healthText.includes("indisponível"));
  check("7_counters_since_restart", (await page.text("#mission-health-since")).includes("zeram a cada reinício"));
  check("7_tokens_not_invented", (await page.text(`${card("claude-beta")} .mc-tokens`)).length > 0);
  await page.js(`(() => { const box = document.getElementById('mission'); box.scrollTop = box.scrollHeight; return true; })()`);
  await Bun.sleep(100);
  await page.shot("3-mission-control-health.png");

  // Drill-in and back: the session opens over the Mission Control and the inbox list returns to its column.
  await page.clickByText(`${card("claude-beta")} button`, "Abrir sessão");
  check("drill_in_opens_session", await page.until(`!document.getElementById('session-view').hidden && document.getElementById('mission').hidden`, 8000));
  check("inbox_list_back_in_column", await page.js<boolean>(`document.getElementById('attention').closest('.pane-inbox') !== null`));
  await page.click("#mission-open");
  check("back_to_mission_control", await page.until(`!document.getElementById('mission').hidden && document.getElementById('attention').closest('#mission') !== null`, 8000));

  // 8. Mobile 390: attention first, active agents next, idle projects collapsed.
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 1400, deviceScaleFactor: 1, mobile: true });
  await Bun.sleep(300);
  const order = await page.js<number[]>(`[document.querySelector('.mission-attention'), document.getElementById('mission-projects'), document.getElementById('mission-health')].map(n => n.getBoundingClientRect().top)`);
  check("8_mobile_order_attention_projects_health", order[0]! < order[1]! && order[1]! < order[2]!, order.join(","));
  check("8_mobile_no_horizontal_overflow", await page.js<boolean>(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
  await page.js(`document.getElementById('mission').scrollTop = 0`);
  await page.shot("4-mission-control-390.png");
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });

  const failed = (await page.js<Array<{ url: string; status: number | null }>>("window.__requests")).filter(r => r.status !== null && r.status >= 400).map(r => `${r.status} ${r.url}`);
  check("console_clean", page.consoleErrors.length === 0, `${page.consoleErrors.join(" | ").slice(0, 200)} ${failed.join(" ")}`.trim());
  void beta;
} catch (error) { check("run", false, String(error).slice(0, 400)); }
finally {
  await browser.close();
  await cockpit.stop();
}
for (const result of results) console.log(JSON.stringify(result));
console.log(JSON.stringify({ overall: results.every(result => result.result === "PASS") ? "PASS" : "FAIL", checks: results.length, screenshots: join(out) }));
process.exitCode = results.every(result => result.result === "PASS") ? 0 : 1;
