import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Discovery } from "../../src/discovery.ts";
import { SnapshotStore } from "../../src/store.ts";
import { startServer, type RequestLog } from "../../src/server.ts";
import { LocalSecurity } from "../../src/local-security.ts";
import { RuntimeStore } from "../../src/runtime-store.ts";
import { EventHub } from "../../src/event-hub.ts";
import { ExecutionService } from "../../src/execution.ts";
import { CodexAppServerAdapter } from "../../src/codex-adapter.ts";
import { ClaudeCodeAdapter } from "../../src/claude-adapter.ts";
import { FakeCodexTransport, FakeCodexWorld } from "../../src/fake-codex.ts";
import { fakeClaudeSpawn, newFakeWorld, type FakeClaudeWorld } from "../../src/fake-claude.ts";
import { GrantStore } from "../../src/grant-store.ts";
import { ProjectGrants } from "../../src/project-grants.ts";
import { reservations } from "../../src/reservations.ts";

/**
 * MC-1: a SIMULATED Cockpit with several projects at once, composed in-process like `src/index.ts` composes mock mode (the
 * fixture inventory of mock mode has a single operable project, and one writer per project means one run at a time there).
 * Simulated Codex App Server and Claude Code CLI, a temporary projects base, an MSB inventory held in memory, UI grants in a
 * real GrantStore. Nothing is spawned, no VM, no msb, no quota. Every HTTP request is recorded (route and status only).
 */
export interface MissionCockpit {
  url: string; origin: string; token: string; base: string;
  runtime: RuntimeStore; execution: ExecutionService; requests: RequestLog[];
  codexTransports: Map<string, FakeCodexTransport[]>;
  vms: Array<{ name: string; status: "Running" | "Stopped" }>;
  /** When true, the simulated `msb list` fails (discovery unavailable). */
  discoveryDown: { value: boolean };
  stop(): Promise<void>;
}

export const MISSION_PROJECTS = ["alpha", "beta", "gamma", "delta", "omega", "engineering-cockpit"] as const;
export const MISSION_VMS: Array<{ name: string; status: "Running" | "Stopped" }> = [
  { name: "codex-alpha", status: "Running" }, { name: "claude-alpha", status: "Stopped" },
  { name: "claude-beta", status: "Running" },
  { name: "codex-gamma", status: "Running" },
  { name: "codex-delta", status: "Stopped" },
  { name: "claude-engineering-cockpit", status: "Running" },
];

export async function startMissionCockpit(options: { codexDelayMs?: number } = {}): Promise<MissionCockpit> {
  const dir = await mkdtemp(join(tmpdir(), "cockpit-mc-"));
  const base = join(dir, "projects");
  for (const name of MISSION_PROJECTS) await mkdir(join(base, name), { recursive: true });
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, "0")).join("");
  const vms = MISSION_VMS.map(vm => ({ ...vm }));
  const discoveryDown = { value: false };
  const store = new SnapshotStore(join(dir, "snapshot.sqlite"));
  const discovery = new Discovery({ source: "mock", projectsBase: base, store,
    readOutput: async () => { if (discoveryDown.value) throw new Error("simulated msb failure"); return JSON.stringify(vms.map(vm => ({ created_at: "2026-11-09T08:00:00Z", image: "simulado/agente:1", name: vm.name, status: vm.status }))); } });
  const runtime = new RuntimeStore(join(dir, "runtime", "runtime.sqlite"));
  const reserved = reservations(undefined, undefined);
  const grantStore = new GrantStore(join(dir, "runtime", "grants.sqlite"));
  const grants = ProjectGrants.managed({ config: [], reserved: reserved.projects, store: grantStore });
  const security = new LocalSecurity(token, grants);
  const hub = new EventHub();
  const codexWorlds = new Map<string, FakeCodexWorld>();
  const codexTransports = new Map<string, FakeCodexTransport[]>();
  const codex = new CodexAppServerAdapter(target => {
    let world = codexWorlds.get(target.vmName);
    if (!world) { world = new FakeCodexWorld(); codexWorlds.set(target.vmName, world); }
    const transport = new FakeCodexTransport(world, { delayMs: options.codexDelayMs ?? 35 });
    codexTransports.set(target.vmName, [...(codexTransports.get(target.vmName) ?? []), transport]);
    return transport;
  });
  const claudeWorlds = new Map<string, FakeClaudeWorld>();
  const claude = new ClaudeCodeAdapter({ reservedVms: reserved.vms, spawn: (argv, spawnOptions) => {
    const vm = argv[3] ?? "";
    let world = claudeWorlds.get(vm);
    if (!world) { world = newFakeWorld(); claudeWorlds.set(vm, world); }
    return fakeClaudeSpawn(world)(argv, spawnOptions);
  } });
  const execution = new ExecutionService({ store: runtime, adapters: [codex, claude], hub, refresh: () => discovery.refresh(), reservedVms: reserved.vms, log: () => {} });
  const requests: RequestLog[] = [];
  const server = startServer({ discovery, source: "mock", port: 0, security, runtime, execution, hub, log: entry => { requests.push(entry); }, audit: () => {} });
  const url = server.url.toString();
  return { url, origin: url.slice(0, -1), token, base, runtime, execution, requests, codexTransports, vms, discoveryDown, async stop() {
    server.stop(true); await execution.close().catch(() => {}); runtime.close(); store.close(); grantStore.close(); await rm(dir, { recursive: true, force: true });
  } };
}

/** An API client with its own local session (like a second browser tab after a new login). */
export async function apiClient(cockpit: { url: string; origin: string; token: string }) {
  const login = await fetch(cockpit.url + "api/auth/login", { method: "POST", headers: { Origin: cockpit.origin, "Content-Type": "application/json" }, body: JSON.stringify({ credential: cockpit.token }) });
  const auth = { cookie: login.headers.get("set-cookie")!.split(";")[0]!, ...(await login.json() as { csrf: string; proof: string }) };
  const headers = (extra: Record<string, string> = {}) => ({ Cookie: auth.cookie, "X-Session-Proof": auth.proof, "X-CSRF-Token": auth.csrf,
    "X-Request-Nonce": crypto.randomUUID().replaceAll("-", "") + "xx", Origin: cockpit.origin, "Content-Type": "application/json", ...extra });
  const get = async (path: string) => { const response = await fetch(cockpit.url + path, { headers: headers() }); return { status: response.status, body: await response.json() as any }; };
  const post = async (path: string, body: unknown, extra: Record<string, string> = {}) => {
    const response = await fetch(cockpit.url + path, { method: "POST", body: JSON.stringify(body), headers: headers(extra) });
    return { status: response.status, body: await response.json() as any };
  };
  let keys = 0;
  return {
    get, post,
    grant: (project: string) => post(`api/projects/${project}/grant`, { confirm: project }),
    revoke: (project: string) => post(`api/projects/${project}/revoke`, { confirm: project }),
    async send(vm: string, prompt: string): Promise<{ sessionId: string; runId: string }> {
      const session = await post("api/sessions", { vm_name: vm, mode: "new" });
      if (session.status !== 201) throw new Error(`session ${vm}: ${JSON.stringify(session.body)}`);
      const run = await post(`api/sessions/${session.body.session_id}/runs`, { prompt }, { "Idempotency-Key": `mc-key-${String(++keys).padStart(4, "0")}-abcdefghijk` });
      if (run.status !== 202) throw new Error(`run ${vm}: ${JSON.stringify(run.body)}`);
      return { sessionId: session.body.session_id, runId: run.body.run_id };
    },
  };
}

export async function waitFor(condition: () => boolean | Promise<boolean>, ms = 5000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(10)) if (await condition()) return true;
  return await condition();
}
