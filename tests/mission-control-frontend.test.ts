import { expect, test } from "bun:test";
import { Window } from "happy-dom";

/**
 * MC-1 front end (happy-dom, synthetic API). app.js and mission.js are evaluated as ONE script, which is what two classic
 * scripts sharing the global scope are in a browser. Text only, no invented values, no duplicated inbox, no polling.
 */
const html = await Bun.file(new URL("../public/index.html", import.meta.url)).text();
const app = await Bun.file(new URL("../public/app.js", import.meta.url)).text();
const mission = await Bun.file(new URL("../public/mission.js", import.meta.url)).text();
const staticImages = (html.match(/<img\b/g) ?? []).length;
const iso = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();

const metrics = (over: Record<string, unknown> = {}) => ({ input_tokens: null, output_tokens: null, cached_input_tokens: null, token_scope: "not_measured", duration_ms: null, ...over });
const approval = { kind: "approval", approval_id: "apr-1", run_id: "run-a", session_id: "ses-a", project: "alpha", vm_name: "codex-alpha", provider: "codex", version: 1, action_type: "command",
  created_at: iso(5), summary: { actionType: "command", itemId: null, command: "bun test", cwd: "/workspace", reason: "Rodar testes", files: [] } };
// The inbox list is rendered by app.js from /api/dashboard; on the server both payloads come from the same buildDashboard.
const dashboard = { source: "mock", host_verification: "not_verified", observed_at: iso(1), discovery_error: null, projects: ["alpha"], vms: [], cursor: 3, attention: [approval], sessions: [],
  counts: { working: 0, blocked: 0, awaiting_approval: 1, completed: 0, failed: 0, unknown: 0, interrupted: 0 } };
function missionView(over: Record<string, unknown> = {}) {
  return {
    source: "mock", host_verification: "not_verified", generated_at: iso(0), observed_at: iso(1), discovery_error: null,
    summary: { vms_running: 2, vms_observed: 3, agents_active: 1, runs_active: 1, recent: { window_ms: 86_400_000, since: iso(86_400), completed: 1, failed: 0, interrupted: 0, unknown: 1 }, attention: 1 },
    attention: [approval],
    projects: [
      { name: "alpha", attention: 1, agents: [{ vm_name: "codex-alpha", provider: "codex", project: "alpha", vm: { state: "running", orphaned: false, runnable: true, unsupported: null },
        agent: { state: "awaiting_approval", next_step: "Decidir aprovação pendente", active: true }, session_id: "ses-a", sessions: 1, last_activity: iso(5),
        run: { run_id: "run-a", status: "awaiting_approval", reason_code: null, created_at: iso(60), started_at: iso(59), ended_at: null,
          objective: { text: "Rodar a suíte <img src=x onerror=alert(1)>", truncated: false }, current: { kind: "command", tool: null, hint: "bun test", since: iso(5) },
          last: null, counts: { items_completed: 0, commands: 0, commands_failed: 0, file_changes: 0, files_total: 0 }, files: [], result: null, progress_recorded: true, metrics: metrics() } }] },
      { name: "gamma", attention: 0, agents: [{ vm_name: "codex-gamma", provider: "codex", project: "gamma", vm: { state: "running", orphaned: false, runnable: true, unsupported: null },
        agent: { state: "unknown", next_step: "Reconciliar: estado não confirmado, nada foi reenviado", active: false }, session_id: "ses-g", sessions: 1, last_activity: iso(30),
        run: { run_id: "run-g", status: "unknown", reason_code: "transport_lost", created_at: iso(300), started_at: iso(299), ended_at: iso(30),
          objective: null, current: null, last: { kind: "command", tool: null, hint: "npm ci", status: "completed", at: iso(40) },
          counts: { items_completed: 1, commands: 1, commands_failed: 0, file_changes: 0, files_total: 0 }, files: [], result: null, progress_recorded: true, metrics: metrics({ token_scope: "session_cumulative", input_tokens: 1200, output_tokens: 80 }) } }] },
      { name: "omega", attention: 0, agents: [{ vm_name: "claude-omega", provider: "claude", project: "omega", vm: { state: "stopped", orphaned: false, runnable: false, unsupported: null },
        agent: { state: "offline", next_step: "VM parada ou ausente: iniciar pelo launcher", active: false }, session_id: null, sessions: 0, last_activity: null, run: null }] },
    ],
    health: { since: iso(3600), reliability: { since: iso(3600), runs_dispatched: 4, dispatch_failed: 0, dispatch_unconfirmed: 0, dispatch_blocked_orphan: 0, transport_lost: 1, provider_session_lost: 0,
      vm_stopped: 0, approval_delivery_unconfirmed: 0, transitions_rejected: 0, transcript_write_failed: 0, reconcile_confirmed: 0, reconcile_unconfirmed: 0, orphan_processes: 0, provider_connections: 1 },
      discovery: { ok: true, observed_vms: 4, outside_grants: 1, ignored_not_agent: 0, ignored_invalid_project: 0 } },
    cursor: 3, ...over,
  };
}

type Call = { method: string; path: string; headers: Record<string, string>; body: string | null };
async function withUi(router: (call: Call) => unknown, run: (ui: Window, calls: Call[], push: (block: string) => void) => Promise<void>, scripts = app + "\n" + mission) {
  const ui = new Window({ url: "http://127.0.0.1:12345/", settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true } });
  const calls: Call[] = [];
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  ui.fetch = (async (input: unknown, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const call = { method: init.method ?? "GET", path: String(input), headers: init.headers ?? {}, body: init.body ?? null };
    calls.push(call);
    if (call.path === "/api/auth/session") return new ui.Response(JSON.stringify({ csrf: "csrf", expires_at: iso(-1800), absolute_expires_at: iso(-36000), idle_timeout_seconds: 1800 }), { status: 200 });
    if (call.path === "/api/events") return { ok: true, status: 200, body: new ReadableStream<Uint8Array>({ start(controller) { streams.push(controller); } }) } as unknown as Response;
    const reply = router(call) as { status: number; body: unknown } | undefined;
    if (!reply) throw new Error(`unexpected_fetch ${call.method} ${call.path}`);
    return new ui.Response(JSON.stringify(reply.body), { status: reply.status, headers: { "Content-Type": "application/json" } });
  }) as typeof ui.fetch;
  ui.document.write(html);
  ui.sessionStorage.setItem("cockpit_session_proof", "synthetic");
  const push = (block: string) => { for (const controller of streams) controller.enqueue(new TextEncoder().encode(block)); };
  try { ui.eval(scripts); await Bun.sleep(80); await run(ui, calls, push); } finally { await ui.happyDOM.close(); }
}
const base = (extra: (call: Call) => unknown = () => undefined) => (call: Call) => extra(call) ?? (
  call.path === "/api/dashboard" ? { status: 200, body: dashboard }
  : call.path === "/api/mission-control" ? { status: 200, body: missionView() }
  : call.path === "/api/catalog" ? { status: 200, body: { source: "mock", projects: [], counts: {}, ui_grants: true } }
  : undefined);
const text = (ui: Window, selector: string) => ui.document.querySelector(selector)?.textContent ?? "";

test("the Mission Control is the start screen; it never asks for threads or history and the inbox list is moved, not copied", async () => {
  await withUi(base(), async (ui, calls) => {
    expect(ui.document.getElementById("mission")!.hasAttribute("hidden")).toBe(false);
    expect(ui.document.getElementById("empty")!.hasAttribute("hidden")).toBe(true);
    expect(calls.some(call => /\/threads$|\/history/.test(call.path))).toBe(false);
    expect(calls.filter(call => call.path === "/api/mission-control")).toHaveLength(1);
    expect(ui.document.querySelectorAll("#attention")).toHaveLength(1);
    expect(ui.document.getElementById("attention")!.closest("#mission")).not.toBeNull();
    expect(ui.document.querySelectorAll('[data-approval="apr-1"]')).toHaveLength(1);
    expect(ui.document.getElementById("attention-moved")!.hasAttribute("hidden")).toBe(false);
    expect((ui.document.getElementById("app") as unknown as HTMLElement).dataset.view).toBe("mission");
  });
});

test("cards keep VM, agent, run and result apart; unknown is never 'ended'; missing data is written out; text stays text", async () => {
  await withUi(base(), async ui => {
    const alpha = '#mission [data-vm="codex-alpha"]';
    expect(text(ui, `${alpha} .mc-vm`)).toContain("VM ligada");
    expect(text(ui, `${alpha} .mc-agent-state`)).toBe("Aguardando você");
    expect(text(ui, `${alpha} .mc-run`)).toContain("Aguardando aprovação");
    expect(text(ui, `${alpha} .mc-now`)).toContain("Comando · bun test");
    expect(text(ui, `${alpha} .mc-objective`)).toContain("<img src=x onerror=alert(1)>");
    expect(ui.document.querySelectorAll("img")).toHaveLength(staticImages); // the objective never became markup
    expect(text(ui, `${alpha} .mc-tokens`)).toContain("tokens não medidos");
    expect(ui.document.querySelector(`${alpha} .mc-result`)).toBeNull(); // no result before completion
    const gamma = '#mission [data-vm="codex-gamma"]';
    expect(text(ui, `${gamma} .mc-run`)).toContain("Não confirmado · sem confirmação desde");
    expect(text(ui, `${gamma} .mc-run`)).not.toContain("terminou");
    expect(ui.document.querySelector(`${gamma} .mc-now`)).toBeNull();
    expect(text(ui, `${gamma} .mc-objective`)).toContain("não registrado");
    expect(text(ui, `${gamma} .mc-tokens`)).toContain("acumulados da sessão");
    expect([...ui.document.querySelectorAll(`${gamma} button`)].map(node => node.textContent)).toEqual(["Abrir e reconciliar"]);
    // A project with only a stopped VM and no session is collapsed, never shown as work.
    expect(ui.document.querySelector('#mission-projects [data-project="omega"]')).toBeNull();
    expect(text(ui, "#mission-idle-title")).toBe("1 projeto sem atividade recente");
    expect(text(ui, "#mission-health")).toContain("indisponível: o msb list não informa recursos por VM");
    expect(text(ui, "#mission-summary")).toContain("2 VMs ligadas");
    expect(text(ui, "#mission-summary")).toContain("1 agente ativo");
    expect(text(ui, "#mission-summary")).toContain("1 execução em andamento");
    expect(text(ui, "#mission-summary")).not.toMatch(/%|ETA|R\$|US\$/);
  });
});

test("live updates: text deltas never fetch; an item event refreshes once after a debounce; no request carries the activity signal", async () => {
  await withUi(base(), async (ui, calls, push) => {
    const count = () => calls.filter(call => call.path === "/api/mission-control").length;
    expect(count()).toBe(1);
    for (let i = 0; i < 20; i++) push(`event: live\ndata: ${JSON.stringify({ kind: "delta", project: "alpha", session_id: "ses-a", run_id: "run-a", itemId: "m1", delta: "x" })}\n\n`);
    await Bun.sleep(1300);
    expect(count()).toBe(1);
    for (let i = 0; i < 3; i++) push(`event: live\ndata: ${JSON.stringify({ kind: "item", project: "alpha", session_id: "ses-a", run_id: "run-a", phase: "started", item: { id: `c${i}`, kind: "command" } })}\n\n`);
    await Bun.sleep(1300);
    expect(count()).toBe(2); // three events, one debounced request
    expect(calls.every(call => !Object.keys(call.headers).some(key => key.toLowerCase() === "x-session-activity"))).toBe(true);
  });
});

test("opening a session hides the Mission Control and returns the inbox to its column; the button brings it back", async () => {
  await withUi(base(call => call.path === "/api/sessions/ses-g" ? { status: 200, body: { session: { session_id: "ses-g" }, runs: [], approvals: [] } }
    : call.path.startsWith("/api/sessions/ses-g/history") ? { status: 200, body: { items: [], runs: [], next_cursor: null } }
    : call.path === "/api/vms/codex-gamma/threads" ? { status: 200, body: { vm_name: "codex-gamma", threads: [] } } : undefined), async ui => {
    (ui.document.querySelector('#mission [data-vm="codex-gamma"] button') as unknown as { click(): void }).click();
    await Bun.sleep(80);
    expect(ui.document.getElementById("mission")!.hasAttribute("hidden")).toBe(true);
    expect(ui.document.getElementById("session-view")!.hasAttribute("hidden")).toBe(false);
    expect(ui.document.getElementById("attention")!.closest(".pane-inbox")).not.toBeNull();
    expect(ui.document.getElementById("attention-moved")!.hasAttribute("hidden")).toBe(true);
    expect((ui.document.getElementById("app") as unknown as HTMLElement).dataset.view).toBeUndefined();
    (ui.document.getElementById("mission-open") as unknown as { click(): void }).click();
    await Bun.sleep(80);
    expect(ui.document.getElementById("mission")!.hasAttribute("hidden")).toBe(false);
    expect(ui.document.getElementById("attention")!.closest("#mission")).not.toBeNull();
    expect(ui.sessionStorage.getItem("cockpit_view")).toContain('"vm":null');
  });
});

test("an API failure is reported, never replaced by empty or zero data; without mission.js the project picker stays the start screen", async () => {
  await withUi(base(call => call.path === "/api/mission-control" ? { status: 500, body: { error: { code: "internal_error" } } } : undefined), async ui => {
    expect(text(ui, "#mission-projects")).toContain("Não foi possível carregar o Mission Control (internal_error)");
    expect(text(ui, "#mission-summary")).toBe("");
  });
  await withUi(base(), async (ui, calls) => {
    expect(ui.document.getElementById("mission")!.hasAttribute("hidden")).toBe(true);
    expect(ui.document.getElementById("empty")!.hasAttribute("hidden")).toBe(false);
    expect(calls.some(call => call.path === "/api/mission-control")).toBe(false);
  }, app);
});

test("review: a failed refresh keeps the last data but says it is stale; missing VM observation is never 0; partial runs are labelled", async () => {
  let fail = false;
  const partial = missionView({ discovery_error: "msb_timeout", summary: { ...missionView().summary, vms_running: null, vms_observed: null } });
  const gammaRun = (partial.projects[1] as any).agents[0];
  gammaRun.run = { ...gammaRun.run, status: "completed", reason_code: "reconciled", progress_partial: true, result: { text: "Vou começar inspecionando", truncated: false } };
  gammaRun.agent = { ...gammaRun.agent, state: "completed" };
  await withUi(base(call => call.path === "/api/mission-control" ? (fail ? { status: 503, body: { error: { code: "runtime_unavailable" } } } : { status: 200, body: partial }) : undefined), async (ui, _calls, push) => {
    expect(text(ui, "#mission-summary")).toContain("VMs não observadas agora");
    expect(text(ui, "#mission-summary")).not.toContain("0 VMs");
    const gamma = '#mission [data-vm="codex-gamma"]';
    expect(text(ui, `${gamma} .mc-result`)).toContain("última mensagem observada pelo Cockpit; pode não ser a final");
    expect(text(ui, `${gamma} .mc-counts`)).toContain("só o que o Cockpit observou antes de perder a execução");
    fail = true;
    push(`event: live\ndata: ${JSON.stringify({ kind: "status", project: "alpha", session_id: "ses-a", run_id: "run-a" })}\n\n`);
    await Bun.sleep(1300);
    expect(text(ui, "#mission-status")).toContain("Atualização falhou (runtime_unavailable)");
    expect(text(ui, gamma)).toContain("codex-gamma"); // old data still visible, flagged
  });
});

test("review: if mission.js loads after the start screen was decided, it takes over the start screen and shows its button", async () => {
  await withUi(base(), async ui => {
    expect(ui.document.getElementById("empty")!.hasAttribute("hidden")).toBe(false); // picker first (mission.js not loaded yet)
    await Bun.sleep(400);
    expect(ui.document.getElementById("mission")!.hasAttribute("hidden")).toBe(false);
    expect(ui.document.getElementById("mission-open")!.hasAttribute("hidden")).toBe(false);
  }, `${app}\nsetTimeout(() => {\n${mission}\n}, 250);`);
});
