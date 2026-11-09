import { describe, expect, test } from "bun:test";
import { CodexAppServerAdapter, SUPPORTED_CODEX_APP_SERVER_VERSIONS } from "../src/codex-adapter.ts";
import { compareShapes, runProtocolDiagnosis, type DiagnoseOverrides } from "../src/protocol-diagnose.ts";
import { MsbStdioTransport, type MsbChild, type MsbSpawn } from "../src/msb-transport.ts";
import type { ExecutionTarget, ProviderEvent, RpcId, RpcInboundMessage, RpcTransport } from "../src/provider.ts";

/**
 * Hotfix: Codex app-server 0.167.0. Evidence lives in docs/codex-0167-hotfix.md. These tests pin
 *  (1) the exact supported set, so unknown versions stay rejected;
 *  (2) the 0.167.0 identity/list shape through the same transport + adapter the Cockpit uses;
 *  (3) that the contracts the adapter relies on (streaming, approvals, interrupt, history, reconcile) are unchanged.
 */
const fixture = await Bun.file(new URL("../fixtures/m0b/codex-0.167.0.json", import.meta.url)).json() as {
  initialize: Record<string, unknown>; listResponse: Record<string, unknown>; sectionChanged: Record<string, unknown>;
};
const target: ExecutionTarget = { provider: "codex", projectId: "demo", vmName: "codex-demo", vmInstanceId: null, discoveryVersion: "fixture" };
const encoder = new TextEncoder();

class FakeRpc implements RpcTransport {
  readonly requests: Array<{ method: string; params: Record<string, unknown> }> = [];
  readonly responses: Array<{ id: RpcId; result: unknown }> = [];
  readonly inbound: RpcInboundMessage[] = [];
  constructor(readonly handle: (method: string, params: Record<string, unknown>) => unknown) {}
  async request(method: string, params: Record<string, unknown>): Promise<unknown> { this.requests.push({ method, params }); return this.handle(method, params); }
  async notify(): Promise<void> { /* initialized */ }
  async respond(id: RpcId, result: unknown): Promise<void> { this.responses.push({ id, result }); }
  async *messages(): AsyncIterable<RpcInboundMessage> { for (const message of this.inbound) yield message; }
  async close(): Promise<void> { /* nothing */ }
}

describe("Codex 0.167.0 support is explicit and version gating is not relaxed", () => {
  test("the supported set is exactly the homologated versions", () => {
    expect([...SUPPORTED_CODEX_APP_SERVER_VERSIONS].sort()).toEqual(["0.163.0", "0.164.0", "0.166.0", "0.167.0"]);
  });

  test("neighbouring, malformed and unknown versions are rejected with provider_version_unsupported", async () => {
    for (const version of ["0.165.0", "0.168.0", "0.167.1", "0.167", "1.167.0", "0.167.0-beta", "0.167.00", "00.167.0", "0.0.167"]) {
      const rpc = new FakeRpc(() => ({ ...fixture.initialize, userAgent: `engineering-cockpit/${version} (x)` }));
      const connection = await new CodexAppServerAdapter(() => rpc).connect(target);
      await expect(connection.initialize()).rejects.toMatchObject({ code: "provider_version_unsupported" });
    }
  });

  test("the strict token rules still apply to 0.167.0 (duplicate, prefixed, other product)", async () => {
    for (const userAgent of [
      "engineering-cockpit/0.166.0 engineering-cockpit/0.167.0 (x)", "engineering-cockpit/0.167.0 engineering-cockpit/0.167.0 (x)",
      "prefixengineering-cockpit/0.167.0 (x)", "other-product/0.167.0 (x)", "engineering-cockpit/0.167.0!evil (x)",
    ]) {
      const connection = await new CodexAppServerAdapter(() => new FakeRpc(() => ({ ...fixture.initialize, userAgent }))).connect(target);
      await expect(connection.initialize()).rejects.toMatchObject({ code: "provider_version_unsupported" });
    }
  });

  test("an initialize shape change on 0.167.0 is still refused (no relaxed validators)", async () => {
    for (const extra of [{ serverInfo: "x" }, { codexHome: undefined }, { platformOs: "darwin" }]) {
      const connection = await new CodexAppServerAdapter(() => new FakeRpc(() => ({ ...fixture.initialize, ...extra }))).connect(target);
      await expect(connection.initialize()).rejects.toMatchObject({ code: expect.stringMatching(/^provider_(initialize|platform)/) });
    }
  });
});

describe("Codex 0.167.0 diagnosis and adapter shape", () => {
  const arch = { platform: "linux", osRelease: 'NAME="Arch Linux"\nID=arch\n', knownGuest: false };
  const env = { COCKPIT_MODE: "host", COCKPIT_HOST_CONFIRMED: "yes", COCKPIT_E0_DIAGNOSE_CONFIRMED: "yes", COCKPIT_DIAGNOSE_VM: "codex-e0-test", SECRET_CANARY: "ENV_MUST_NOT_LEAK" };

  test("protocol-diagnose: PASS and pinned; thread/list additive fields are non-blocking; only read-only methods", async () => {
    const calls: string[] = [];
    const transport: RpcTransport = {
      async request(method) { calls.push(method); return method === "initialize" ? fixture.initialize : fixture.listResponse; },
      async notify(method) { calls.push(method); }, async respond() { throw new Error("respond forbidden"); },
      async *messages() { /* none */ }, async close() { calls.push("close"); },
    };
    const overrides: DiagnoseOverrides = {
      facts: arch, env, transportFactory: () => transport,
      readOutput: async () => JSON.stringify([{ created_at: "2026-10-25T00:00:00Z", image: "synthetic", name: "codex-e0-test", status: "Running" }]),
    };
    const report = await runProtocolDiagnosis(overrides);
    expect(report).toMatchObject({ overall: "PASS", reason: null, server_version: "0.167.0", version_pinned: true });
    expect(report.divergences.length).toBeGreaterThan(0);
    expect(report.divergences.every(item => !item.blocking && item.kind === "additive")).toBe(true);
    expect(calls).toEqual(["initialize", "initialized", "thread/list", "close"]);
    for (const secret of ["session-provider-167", "project-167", "sanitized", "ENV_MUST_NOT_LEAK", "Arch Linux"]) expect(JSON.stringify(report)).not.toContain(secret);
  });

  test("diagnose still FAILs a drifted 0.167.0 and an unpinned neighbour", () => {
    const drifted = compareShapes(fixture.initialize, { data: [{ id: 1, status: { type: "brandNew" }, updatedAt: "x" }], nextCursor: null });
    expect(drifted.divergences.some(item => item.blocking)).toBe(true);
    expect(compareShapes({ ...fixture.initialize, userAgent: "engineering-cockpit/0.168.0 (x)" }, fixture.listResponse).version).toBe("0.168.0");
    expect(SUPPORTED_CODEX_APP_SERVER_VERSIONS.has("0.168.0")).toBe(false);
  });

  test("adapter maps the 0.167.0 thread/list row from id/status/updatedAt only and ignores the additive Thread fields", async () => {
    const rpc = new FakeRpc(method => method === "initialize" ? fixture.initialize : fixture.listResponse);
    const connection = await new CodexAppServerAdapter(() => rpc).connect(target);
    expect(await connection.initialize()).toEqual({ provider: "codex", protocolVersion: "codex-app-server-jsonl-v1", serverVersion: "0.167.0" });
    const page = await connection.listSessions(undefined, 1);
    expect(page).toEqual({ sessions: [{ ref: { id: "session-provider-167" }, status: "idle", updatedAt: "2026-10-25T00:00:00.000Z" }], nextCursor: null });
    expect(JSON.stringify(page)).not.toContain("project-167");
    // The client does NOT opt into 0.167.0's `requiredHumanApproval` capability, so `humanCommand` approvals are never requested.
    expect(rpc.requests[0]).toEqual({ method: "initialize", params: { clientInfo: { name: "engineering-cockpit", title: "Engineering Cockpit", version: "m0b.1a" }, capabilities: {} } });
  });
});

describe("Codex 0.167.0 contracts the adapter depends on (streaming, approvals, interrupt, history, reconcile)", () => {
  function harness() {
    let stdout!: ReadableStreamDefaultController<Uint8Array>; const writes: string[] = [];
    const out = new ReadableStream<Uint8Array>({ start(c) { stdout = c; } });
    const child: MsbChild = {
      stdout: out, stderr: new ReadableStream<Uint8Array>({ start() { /* silent */ } }), exited: new Promise<number>(() => {}),
      stdin: { write(data) { writes.push(new TextDecoder().decode(data)); return data.byteLength; }, end() { /* closed */ } }, kill() { /* noop */ },
    };
    const spawn: MsbSpawn = () => child;
    const send = (frame: unknown): void => stdout.enqueue(encoder.encode(`${JSON.stringify(frame)}\n`));
    const written = async (index: number): Promise<Record<string, unknown>> => {
      for (let i = 0; i < 200 && !writes[index]; i++) await Bun.sleep(1);
      return JSON.parse(writes[index] ?? "null") as Record<string, unknown>;
    };
    return { spawn, send, written, writes };
  }

  test("through the real MSB transport: handshake, list, streaming, new notification, approval, interrupt and completion", async () => {
    const h = harness();
    const transport = new MsbStdioTransport("codex-demo", h.spawn, { shutdownGraceMs: 5 });
    const connection = await new CodexAppServerAdapter(() => transport).connect(target);

    const init = connection.initialize();
    h.send({ id: (await h.written(0)).id, result: fixture.initialize });
    expect((await init).serverVersion).toBe("0.167.0");
    expect(await h.written(1)).toEqual({ method: "initialized" });

    const list = connection.listSessions(undefined, 1);
    h.send({ id: (await h.written(2)).id, result: fixture.listResponse });
    expect((await list).sessions).toHaveLength(1);

    const sid = "session-provider-167", tid = "turn-167";
    h.send({ method: "turn/started", emittedAtMs: 1, params: { threadId: sid, turn: { id: tid, status: "inProgress", items: [] } } });
    h.send(fixture.sectionChanged); // new in 0.167.0: valid frame, not consumed, must not break the stream
    h.send({ method: "item/agentMessage/delta", emittedAtMs: 2, params: { threadId: sid, turnId: tid, itemId: "i1", delta: "olá" } });
    h.send({ id: 7, method: "item/commandExecution/requestApproval", params: { threadId: sid, turnId: tid, itemId: "i2", startedAtMs: 3, command: "ls", cwd: "/workspace", kind: "command" } });
    h.send({ method: "serverRequest/resolved", emittedAtMs: 4, params: { threadId: sid, requestId: 7 } });
    h.send({ method: "turn/completed", emittedAtMs: 5, params: { threadId: sid, turn: { id: tid, status: "interrupted", items: [] } } });

    const events: ProviderEvent[] = [];
    const iterator = connection.events()[Symbol.asyncIterator]();
    for (let i = 0; i < 5; i++) { const next = await iterator.next(); if (next.done) break; events.push(next.value); }
    expect(events.map(event => event.type)).toEqual(["run.started", "run.output_delta", "approval.requested", "approval.resolved", "run.status_changed"]);
    expect(events[1]).toMatchObject({ delta: "olá", runId: tid });
    expect(events[4]).toMatchObject({ status: "interrupted", runId: tid });
    expect((connection as unknown as { droppedEvents: number }).droppedEvents).toBe(0);

    const interrupt = connection.interrupt({ sessionId: sid, id: tid });
    const request = await h.written(3);
    expect(request).toMatchObject({ method: "turn/interrupt", params: { threadId: sid, turnId: tid } });
    h.send({ id: request.id, result: {} });
    await interrupt;
    await connection.close();
  });

  test("approval decisions keep the accept/decline wire contract and refuse unknown handles", async () => {
    const rpc = new FakeRpc(method => method === "initialize" ? fixture.initialize : {});
    rpc.inbound.push({ method: "item/fileChange/requestApproval", params: { threadId: "s", turnId: "t", itemId: "i" }, requestId: "a-1" });
    const connection = await new CodexAppServerAdapter(() => rpc).connect(target); await connection.initialize();
    for await (const _event of connection.events()) { /* register */ }
    await expect(connection.decideApproval({ sessionId: "s", runId: "t", requestId: "other" }, { decision: "approve" })).rejects.toMatchObject({ code: "provider_approval_invalid" });
    await connection.decideApproval({ sessionId: "s", runId: "t", requestId: "a-1" }, { decision: "approve" });
    expect(rpc.responses).toEqual([{ id: "a-1", result: { decision: "accept" } }]);
  });

  test("an unknown command-approval kind (humanCommand) fails closed as request.unsupported, never as an approval", async () => {
    const rpc = new FakeRpc(method => method === "initialize" ? fixture.initialize : {});
    rpc.inbound.push(
      { method: "item/commandExecution/requestApproval", params: { threadId: "s", turnId: "t", itemId: "i", kind: "humanCommand" }, requestId: "h-1" },
      { method: "item/commandExecution/requestApproval", params: { threadId: "s", turnId: "t", itemId: "i", kind: "writeStdin" }, requestId: "w-1" },
    );
    const connection = await new CodexAppServerAdapter(() => rpc).connect(target); await connection.initialize();
    const events: ProviderEvent[] = [];
    for await (const event of connection.events()) events.push(event);
    expect(events.map(event => event.type)).toEqual(["request.unsupported", "approval.requested"]);
    await expect(connection.decideApproval({ sessionId: "s", runId: "t", requestId: "h-1" }, { decision: "approve" })).rejects.toMatchObject({ code: "provider_approval_invalid" });
    expect(rpc.responses).toEqual([]);
  });

  test("history and reconciliation read the unchanged thread/read turn shape", async () => {
    const turns = [
      { id: "t1", status: "completed", items: [{ type: "userMessage", id: "u1", content: [{ type: "text", text: "q", text_elements: [] }, { type: "image", url: "x" }] }, { type: "agentMessage", id: "a1", text: "r", phase: null }] },
      { id: "t2", status: "interrupted", items: [] },
    ];
    const rpc = new FakeRpc(method => method === "initialize" ? fixture.initialize : { thread: { turns }, nextCursor: null });
    const connection = await new CodexAppServerAdapter(() => rpc).connect(target); await connection.initialize();
    const page = await connection.history({ id: "s" });
    expect(page.runs).toEqual([{ id: "t1", status: "completed" }, { id: "t2", status: "interrupted" }]);
    expect(page.items.map(item => [item.kind, item.text])).toEqual([["user_message", "q"], ["agent_message", "r"]]);
    expect(await connection.reconcile({ sessionId: "s", id: "t2" })).toMatchObject({ status: "interrupted" });
    expect(await connection.reconcile({ sessionId: "s", id: "missing" })).toMatchObject({ status: "unknown" });
  });
});
