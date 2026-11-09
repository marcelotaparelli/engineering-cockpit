import { expect, test } from "bun:test";
import { apiClient, startMissionCockpit, waitFor } from "./support/mission-cockpit.ts";

/**
 * MC-1 over HTTP, real security stack and ExecutionService with simulated Codex/Claude (tests/support/mission-cockpit.ts).
 * Nothing is spawned; no VM, no msb, no quota.
 */
type View = { status: number; body: any };
const agent = (view: View, vm: string) => view.body.projects.flatMap((project: any) => project.agents).find((item: any) => item.vm_name === vm);

test("GET only, authenticated, query-free; unauthorized and reserved projects never appear", async () => {
  const cockpit = await startMissionCockpit();
  try {
    expect((await fetch(cockpit.url + "api/mission-control")).status).toBe(401);
    const api = await apiClient(cockpit);
    expect((await api.post("api/mission-control", {})).status).toBe(405);
    const noGrant = await api.get("api/mission-control");
    expect(noGrant.status).toBe(200);
    expect(noGrant.body.projects).toEqual([]); // nothing authorized yet: no VM, no project is listed
    expect(noGrant.body.summary).toMatchObject({ vms_running: 0, agents_active: 0, runs_active: 0 });
    expect((await fetch(cockpit.url + "api/mission-control?x=1", { headers: { Cookie: "" } })).status).not.toBe(200);
    await api.grant("alpha");
    const view = await api.get("api/mission-control");
    expect(view.body.projects.map((project: any) => project.name)).toEqual(["alpha"]);
    expect(JSON.stringify(view.body)).not.toContain("engineering-cockpit"); // reserved (D8, P-D4)
    expect(JSON.stringify(view.body)).not.toContain("gamma");
  } finally { await cockpit.stop(); }
});

test("four facts are kept apart: VM on, agent active, run in progress, run completed (with its result excerpt)", async () => {
  const cockpit = await startMissionCockpit();
  try {
    const api = await apiClient(cockpit);
    for (const project of ["alpha", "beta", "gamma"]) await api.grant(project);
    // gamma: a completed run; its VM is then stopped. beta: VM on, no session. alpha: a run waiting for approval.
    const done = await api.send("codex-gamma", "Gerar a fixture do msb list");
    await waitFor(() => cockpit.runtime.getRun(done.runId)!.status === "completed");
    cockpit.vms.find(vm => vm.name === "codex-gamma")!.status = "Stopped";
    const waiting = await api.send("codex-alpha", "Precisa de aprovação: rodar os testes do parser");
    await waitFor(() => cockpit.runtime.getRun(waiting.runId)!.status === "awaiting_approval");
    await Bun.sleep(3100); // past the 3 s discovery display cache: the stopped VM is observed
    const view = await api.get("api/mission-control");
    expect(view.body.summary).toMatchObject({ vms_running: 2, agents_active: 1, runs_active: 1, recent: { completed: 1, failed: 0, interrupted: 0, unknown: 0 } });
    const gamma = agent(view, "codex-gamma");
    expect(gamma.vm.state).toBe("stopped");
    expect(gamma.agent).toMatchObject({ state: "completed", active: false });
    expect(gamma.run).toMatchObject({ status: "completed", current: null, objective: { text: "Gerar a fixture do msb list", truncated: false } });
    expect(gamma.run.result.text.length).toBeGreaterThan(0);
    expect(gamma.run.metrics.duration_ms).toBeGreaterThanOrEqual(0);
    const alpha = agent(view, "codex-alpha");
    expect(alpha.vm.state).toBe("running");
    expect(alpha.agent).toMatchObject({ state: "awaiting_approval", active: true });
    expect(alpha.run).toMatchObject({ status: "awaiting_approval", result: null, current: { kind: "command", hint: "bun test" } });
    const beta = agent(view, "claude-beta");
    expect(beta).toMatchObject({ vm: { state: "running" }, agent: { state: "idle", active: false }, run: null, sessions: 0 });
    expect(view.body.attention.map((item: any) => item.kind)).toEqual(["approval"]);
    expect(view.body.projects.find((project: any) => project.name === "alpha").attention).toBe(1);
  } finally { await cockpit.stop(); }
});

test("the objective is the operator's prompt, redacted and cut; Claude tool activity is counted without any tool output", async () => {
  const cockpit = await startMissionCockpit();
  try {
    const api = await apiClient(cockpit);
    await api.grant("beta");
    const prompt = `approve: rode o comando com a chave sk-ant-abcdefghijklmnopqrstuv e depois ${"descreva ".repeat(40)}`;
    const run = await api.send("claude-beta", prompt);
    // The simulated CLI asks to run Bash: approve it from the API (as the operator would) and let the turn finish.
    await waitFor(() => cockpit.runtime.pendingApprovals().length === 1);
    const approval = cockpit.runtime.pendingApprovals()[0]!;
    expect((await api.post(`api/approvals/${approval.approvalId}/decision`, { decision: "approve", expected_version: approval.version })).status).toBe(200);
    await waitFor(() => cockpit.runtime.getRun(run.runId)!.status === "completed");
    const view = await api.get("api/mission-control");
    const beta = agent(view, "claude-beta");
    expect(beta.run.objective.truncated).toBe(true);
    expect(beta.run.objective.text.length).toBeLessThanOrEqual(200);
    expect(beta.run.objective.text).not.toContain("sk-ant-abc");
    expect(beta.run.counts).toMatchObject({ commands: 1, commands_failed: 0 });
    expect(beta.run.metrics).toMatchObject({ token_scope: "run" });
    // Nothing the tool returned is in the payload (the simulated Bash result is "feito").
    const raw = JSON.stringify(beta.run);
    expect(raw).not.toContain('"feito"');
    expect(JSON.stringify(cockpit.runtime.runProgress(run.runId))).not.toContain("feito\"");
  } finally { await cockpit.stop(); }
});

test("an unknown run (transport lost) has no 'current' activity; nothing is resent; a revoked project leaves only content-free attention", async () => {
  const cockpit = await startMissionCockpit({ codexDelayMs: 80 });
  try {
    const api = await apiClient(cockpit);
    for (const project of ["alpha", "gamma"]) await api.grant(project);
    const run = await api.send("codex-gamma", "Tarefa lenta: atualizar dependências e rodar os testes");
    await waitFor(() => cockpit.runtime.getRun(run.runId)!.providerRunId !== null);
    for (const transport of cockpit.codexTransports.get("codex-gamma") ?? []) transport.crash();
    await waitFor(() => cockpit.runtime.getRun(run.runId)!.status === "unknown");
    const view = await api.get("api/mission-control");
    const gamma = agent(view, "codex-gamma");
    expect(gamma.run).toMatchObject({ status: "unknown", reason_code: "transport_lost", current: null, result: null });
    expect(gamma.agent.state).toBe("unknown");
    expect(cockpit.runtime.getRun(run.runId)!.executionCount).toBe(1);
    expect((await api.revoke("gamma")).status).toBe(200);
    const after = await api.get("api/mission-control");
    expect(after.body.projects.map((project: any) => project.name)).toEqual(["alpha"]);
    const outside = after.body.attention.find((item: any) => item.kind === "run_outside_access");
    expect(outside).toMatchObject({ project: "gamma", vm_name: "codex-gamma", runs: 1 });
    expect(JSON.stringify(outside)).not.toContain("Tarefa lenta"); // content-free
    expect(JSON.stringify(after.body)).not.toContain(run.runId);
  } finally { await cockpit.stop(); }
});

test("read-only by construction: no provider connection is opened and the HTTP session is never renewed", async () => {
  const cockpit = await startMissionCockpit();
  try {
    const api = await apiClient(cockpit);
    for (const project of ["alpha", "beta", "gamma", "delta"]) await api.grant(project);
    const connections = () => [...cockpit.codexTransports.values()].reduce((sum, list) => sum + list.length, 0);
    const before = await api.get("api/auth/session");
    await Bun.sleep(50);
    for (let i = 0; i < 5; i++) expect((await api.get("api/mission-control")).status).toBe(200);
    expect(connections()).toBe(0);
    expect(cockpit.execution.reliability()).toMatchObject({ provider_connections: 0, runs_dispatched: 0 });
    const after = await api.get("api/auth/session");
    expect(after.body.expires_at).toBe(before.body.expires_at); // idle deadline untouched by the Mission Control
    expect(cockpit.requests.filter(entry => entry.route === "/api/mission-control").every(entry => entry.status === 200)).toBe(true);
    expect(cockpit.requests.some(entry => entry.route === "/api/vms/:id/threads" || entry.route === "/api/sessions/:id/history")).toBe(false);
  } finally { await cockpit.stop(); }
});

test("the static assets are served with the same CSP and nothing else is reachable", async () => {
  const cockpit = await startMissionCockpit();
  try {
    for (const path of ["mission.js", "mission.css"]) {
      const response = await fetch(cockpit.url + path);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toContain("script-src 'self'");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect((await fetch(cockpit.url + "mission.ts")).status).toBe(404);
    expect((await fetch(cockpit.url + "../src/mission-control.ts")).status).toBe(404);
    const html = await (await fetch(cockpit.url)).text();
    expect(html).toContain('<script src="/mission.js" defer></script>');
  } finally { await cockpit.stop(); }
});

test("review: discovery down → VMs 'not observed' (null, never 0) and every authorized project still listed", async () => {
  const cockpit = await startMissionCockpit();
  try {
    const api = await apiClient(cockpit);
    for (const project of ["alpha", "beta", "omega"]) await api.grant(project);
    const up = await api.get("api/mission-control");
    expect(up.body.projects.map((project: any) => project.name)).toEqual(["alpha", "beta", "omega"]); // omega: authorized, no VM
    expect(up.body.projects.find((project: any) => project.name === "omega").agents).toEqual([]);
    expect(up.body.summary.vms_running).toBe(2);
    cockpit.discoveryDown.value = true;
    await Bun.sleep(3100); // past the 3 s display cache
    const down = await api.get("api/mission-control");
    expect(down.body.discovery_error).not.toBeNull();
    expect(down.body.summary).toMatchObject({ vms_running: null, vms_observed: null });
    expect(down.body.projects.map((project: any) => project.name)).toEqual(["alpha", "beta", "omega"]);
  } finally { await cockpit.stop(); }
});

test("review: a run that went unknown keeps a PARTIAL record without 'current'; a reconcile never makes it whole again", async () => {
  const cockpit = await startMissionCockpit({ codexDelayMs: 60 });
  try {
    const api = await apiClient(cockpit);
    await api.grant("gamma");
    const run = await api.send("codex-gamma", "Tarefa lenta: revisar o módulo");
    await waitFor(() => (cockpit.runtime.runProgress(run.runId)?.current ?? null) !== null, 8000); // the agent message started
    for (const transport of cockpit.codexTransports.get("codex-gamma") ?? []) transport.crash();
    await waitFor(() => cockpit.runtime.getRun(run.runId)!.status === "unknown");
    expect(cockpit.runtime.runProgress(run.runId)).toMatchObject({ partial: true, current: null });
    // The simulated provider finishes the turn on its side; the operator reconciles from the session.
    await Bun.sleep(1500);
    const reconciled = await api.post(`api/runs/${run.runId}/reconcile`, {});
    expect(reconciled.status).toBe(200);
    const view = await api.get("api/mission-control");
    const gamma = agent(view, "codex-gamma");
    expect(gamma.run.progress_partial).toBe(true);
    expect(gamma.run.current).toBeNull();
    expect(cockpit.runtime.getRun(run.runId)!.executionCount).toBe(1);
  } finally { await cockpit.stop(); }
});
