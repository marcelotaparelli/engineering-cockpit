import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { applyItem, emptyProgress, excerpt, objectiveExcerpt, PROGRESS_LIMITS } from "../src/run-progress.ts";
import { RuntimeStore } from "../src/runtime-store.ts";
import type { ActivityItem } from "../src/provider.ts";

/** MC-1: the progress transition is pure and conservative; the store keeps it bounded, validated and migrates additively. */
const at = (n: number) => new Date(Date.UTC(2026, 10, 9, 12, 0, n)).toISOString();
const item = (over: Partial<ActivityItem>): ActivityItem => ({ id: "i1", kind: "command", status: "in_progress", text: null, command: null, exitCode: null, files: [], ...over });
const work = await mkdtemp(join(tmpdir(), "cockpit-progress-"));
afterAll(() => rm(work, { recursive: true, force: true }));
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

test("excerpts are redacted BEFORE they are cut, whitespace-collapsed and bounded; nothing to show is null", () => {
  const secret = `${"x".repeat(190)} sk-ant-abcdefghijklmnopqrstuvwx resto`;
  const cut = objectiveExcerpt(secret)!;
  expect(cut.text).not.toContain("sk-ant-abc"); // a cut-first excerpt would keep a prefix of the token
  expect(cut.text.length).toBeLessThanOrEqual(PROGRESS_LIMITS.objective);
  expect(cut.truncated).toBe(true);
  expect(objectiveExcerpt("  Corrigir\n\n  o   parser  ")).toEqual({ text: "Corrigir o parser", truncated: false });
  expect(objectiveExcerpt("   \n ")).toBeNull();
  expect(excerpt(undefined, 10)).toBeNull();
  expect(excerpt("password=hunter2 ok", 100)!.text).toBe("password=[REDACTED] ok");
});

test("started → current (what the agent reported doing); completed → last, counts; the same completion is never counted twice", () => {
  const seen = new Set<string>();
  let p = emptyProgress("run-1", at(0), { text: "Objetivo", truncated: false });
  p = applyItem(p, item({ id: "c1", command: "bun test" }), "started", at(1), seen)!;
  expect(p.current).toEqual({ itemId: "c1", kind: "command", tool: null, hint: "bun test", since: at(1) });
  p = applyItem(p, item({ id: "c1", command: "bun test", status: "completed", exitCode: 1 }), "completed", at(2), seen)!;
  expect(p.current).toBeNull();
  expect(p.last).toEqual({ kind: "command", tool: null, hint: "bun test", status: "completed", at: at(2) });
  expect([p.commands, p.commandsFailed, p.itemsCompleted]).toEqual([1, 1, 1]);
  expect(applyItem(p, item({ id: "c1", status: "completed", exitCode: 0 }), "completed", at(3), seen)).toBeNull(); // duplicate
  p = applyItem(p, item({ id: "f1", kind: "file_change", files: ["src/a.ts", "src/b.ts"], status: "completed" }), "completed", at(4), seen)!;
  p = applyItem(p, item({ id: "f2", kind: "file_change", files: ["src/a.ts"], status: "completed" }), "completed", at(5), seen)!;
  expect(p.fileChanges).toBe(2);
  expect(p.files).toEqual(["src/a.ts", "src/b.ts"]);
  expect(p.last?.hint).toBe("src/a.ts");
  expect(p.objective).toEqual({ text: "Objetivo", truncated: false }); // never touched by items
});

test("only the hint of a tool is kept, never its result; agent text only becomes the result excerpt; prompts and approvals are ignored", () => {
  const seen = new Set<string>();
  let p = emptyProgress("run-2", at(0));
  p = applyItem(p, item({ id: "t1", kind: "tool", tool: "WebFetch", text: "https://example.com/docs" }), "started", at(1), seen)!;
  expect(p.current).toMatchObject({ kind: "tool", tool: "WebFetch", hint: "https://example.com/docs" });
  p = applyItem(p, item({ id: "t1", kind: "tool", tool: "WebFetch", text: "<html>RESULT BODY</html>", status: "completed" }), "completed", at(2), seen)!;
  expect(JSON.stringify(p)).not.toContain("RESULT BODY");
  expect(p.last).toMatchObject({ kind: "tool", tool: "WebFetch", hint: "https://example.com/docs" }); // the hint it started with
  // A completion never seen started keeps no hint at all (its text may be the result).
  const lone = applyItem(emptyProgress("run-x", at(0)), item({ id: "t9", kind: "tool", tool: "Read", text: "SECRET FILE CONTENT", status: "completed" }), "completed", at(1), new Set())!;
  expect(lone.last).toMatchObject({ kind: "tool", tool: "Read", hint: null });
  p = applyItem(p, item({ id: "m1", kind: "agent_message", text: "Pronto: 3 testes corrigidos. token=abcd1234efgh", status: "completed" }), "completed", at(3), seen)!;
  expect(p.result).toEqual({ text: "Pronto: 3 testes corrigidos. token=[REDACTED]", truncated: false });
  expect(p.last).toMatchObject({ kind: "agent_message", hint: null }); // message text is never an activity hint
  expect(applyItem(p, item({ id: "u1", kind: "user_message", text: "prompt" }), "completed", at(4), seen)).toBeNull();
  expect(applyItem(p, item({ id: "a1", kind: "approval" }), "started", at(4), seen)).toBeNull();
});

test("bounded: at most 50 paths and 5000 remembered completions; long commands are cut with a marker", () => {
  const seen = new Set<string>();
  let p = emptyProgress("run-3", at(0));
  for (let i = 0; i < 60; i++) p = applyItem(p, item({ id: `f${i}`, kind: "file_change", files: [`src/file-${i}.ts`], status: "completed" }), "completed", at(1), seen)!;
  expect(p.files).toHaveLength(PROGRESS_LIMITS.files);
  expect(p.fileChanges).toBe(60);
  p = applyItem(p, item({ id: "long", command: "x".repeat(500) }), "started", at(2), seen)!;
  expect(p.current!.hint!.length).toBe(PROGRESS_LIMITS.hint);
  expect(p.current!.hint!.endsWith("…")).toBe(true);
});

test("store: objective written with the run (same transaction), progress round-trips, a tampered row is never half-trusted", async () => {
  const dir = join(work, "store"); await mkdir(dir, { recursive: true, mode: 0o700 });
  const store = new RuntimeStore(join(dir, "runtime.sqlite"));
  try {
    store.createSession({ sessionId: "ses-1", target: { provider: "codex", projectId: "alpha", vmName: "codex-alpha", vmInstanceId: null, discoveryVersion: at(0) }, providerSessionId: "thr-1", createdAt: at(0), lastObservedAt: at(0) });
    store.beginRun({ runId: "run-1", sessionId: "ses-1", idempotencyKey: "key-0001-abcdefgh", requestDigest: digest("a"), createdAt: at(1), objective: { text: "Corrigir o parser", truncated: false } });
    expect(store.runProgress("run-1")).toMatchObject({ objective: { text: "Corrigir o parser", truncated: false }, current: null, last: null, itemsCompleted: 0 });
    // An oversize objective is refused (stored as null), never written past its bound.
    store.beginRun({ runId: "run-2", sessionId: "ses-1", idempotencyKey: "key-0002-abcdefgh", requestDigest: digest("b"), createdAt: at(2), objective: { text: "y".repeat(300), truncated: true } });
    expect(store.runProgress("run-2")!.objective).toBeNull();
    // A run begun without the field (code before MC-1, or a replay) has no row at all.
    store.beginRun({ runId: "run-3", sessionId: "ses-1", idempotencyKey: "key-0003-abcdefgh", requestDigest: digest("c"), createdAt: at(3) });
    expect(store.runProgress("run-3")).toBeNull();
    const seen = new Set<string>();
    let p = store.runProgress("run-1")!;
    p = applyItem(p, item({ id: "c1", command: "bun test" }), "started", at(4), seen)!;
    store.saveRunProgress(p);
    expect(store.runProgress("run-1")).toEqual(p);
    // Created on first item for a run without a row (begun before the migration).
    store.saveRunProgress(applyItem(emptyProgress("run-3", at(5)), item({ id: "c9", command: "ls", status: "completed" }), "completed", at(5), new Set())!);
    expect(store.runProgress("run-3")).toMatchObject({ objective: null, commands: 1 });
    store.db.exec("UPDATE run_progress SET files_json='{\"not\":\"a list\"}' WHERE run_id='run-1'");
    expect(store.runProgress("run-1")).toBeNull();
    expect(() => store.db.exec("UPDATE run_progress SET current_kind='rm -rf' WHERE run_id='run-3'")).toThrow(); // CHECK
    expect(() => store.db.exec(`UPDATE run_progress SET objective_excerpt='${"z".repeat(401)}' WHERE run_id='run-3'`)).toThrow();
  } finally { store.close(); }
});

test("store: runCounts separates active runs from those that ENDED in the window, per status, only for the given projects", async () => {
  const dir = join(work, "counts"); await mkdir(dir, { recursive: true, mode: 0o700 });
  const store = new RuntimeStore(join(dir, "runtime.sqlite"));
  try {
    for (const [sessionId, project] of [["ses-a", "alpha"], ["ses-b", "beta"]] as const) {
      store.createSession({ sessionId, target: { provider: "codex", projectId: project, vmName: `codex-${project}`, vmInstanceId: null, discoveryVersion: at(0) }, providerSessionId: `thr-${project}`, createdAt: at(0), lastObservedAt: at(0) });
    }
    const begin = (runId: string, sessionId: string, n: number) => store.beginRun({ runId, sessionId, idempotencyKey: `key-${runId}-abcdefghij`, requestDigest: digest(runId), createdAt: at(n) });
    begin("r1", "ses-a", 1); store.transition("r1", 1, "dispatching", at(2)); store.transition("r1", 2, "running", at(3)); store.transition("r1", 3, "completed", at(10));
    begin("r2", "ses-a", 11); store.transition("r2", 1, "dispatching", at(12)); store.transition("r2", 2, "running", at(13));
    begin("r3", "ses-b", 14); store.transition("r3", 1, "dispatching", at(15)); store.transition("r3", 2, "running", at(16)); store.transition("r3", 3, "failed", at(17));
    expect(store.runCounts(["alpha"], at(0))).toEqual({ active: 1, completed: 1, failed: 0, interrupted: 0, unknown: 0 });
    expect(store.runCounts(["alpha", "beta"], at(0))).toEqual({ active: 1, completed: 1, failed: 1, interrupted: 0, unknown: 0 });
    expect(store.runCounts(["alpha", "beta"], at(16))).toEqual({ active: 1, completed: 0, failed: 1, interrupted: 0, unknown: 0 }); // r1 ended before the window
    expect(store.runCounts([], at(0))).toEqual({ active: 0, completed: 0, failed: 0, interrupted: 0, unknown: 0 });
    expect(store.runCounts(["Not Valid'; DROP TABLE runs; --"], at(0))).toEqual({ active: 0, completed: 0, failed: 0, interrupted: 0, unknown: 0 });
  } finally { store.close(); }
});

test("schema: an exact v5 database migrates to v6 additively in one open; rows preserved; an altered v5 stays refused", async () => {
  const dir = join(work, "migrate"); await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "runtime.sqlite");
  const store = new RuntimeStore(path);
  store.createSession({ sessionId: "ses-1", target: { provider: "claude", projectId: "alpha", vmName: "claude-alpha", vmInstanceId: null, discoveryVersion: at(0) }, providerSessionId: "00000000-0000-4000-8000-000000000001", createdAt: at(0), lastObservedAt: at(0) });
  store.beginRun({ runId: "run-old", sessionId: "ses-1", idempotencyKey: "key-old-abcdefghij", requestDigest: digest("old"), createdAt: at(1) });
  store.db.exec("DROP TABLE run_progress; PRAGMA user_version=5;");
  store.close();
  const migrated = new RuntimeStore(path);
  try {
    expect((migrated.db.query("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(6);
    expect(migrated.getRun("run-old")?.status).toBe("prepared"); // the row itself is untouched by the migration
    expect(migrated.runProgress("run-old")).toBeNull(); // no invented objective for runs before the migration
  } finally { migrated.close(); }
  const altered = new RuntimeStore(join(dir, "..", "migrate", "runtime.sqlite"));
  altered.db.exec("DROP TABLE run_progress; CREATE TABLE intruder (x TEXT); PRAGMA user_version=5;");
  altered.close();
  expect(() => new RuntimeStore(path)).toThrow("foreign_runtime_database_denied");
});

test("review: Claude re-emits the same message id with accumulated text — the latest replaces the result, nothing is counted twice", () => {
  const seen = new Set<string>();
  let p = emptyProgress("run-c", at(0));
  p = applyItem(p, item({ id: "t:msg:text", kind: "agent_message", text: "Parte 1.", status: "completed" }), "completed", at(1), seen)!;
  p = applyItem(p, item({ id: "t:msg:text", kind: "agent_message", text: "Parte 1. Parte 2.", status: "completed" }), "completed", at(2), seen)!;
  expect(p.result).toEqual({ text: "Parte 1. Parte 2.", truncated: false });
  expect(p.last!.at).toBe(at(2));
  expect(p.itemsCompleted).toBe(1);
  expect(applyItem(p, item({ id: "t:msg:text", kind: "command", command: "x", status: "completed" }), "completed", at(3), seen)).toBeNull();
});

test("review: entering unknown (transition or restart recovery) marks the progress partial for good and drops 'current'", async () => {
  const dir = join(work, "partial"); await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "runtime.sqlite");
  const store = new RuntimeStore(path);
  store.createSession({ sessionId: "ses-p", target: { provider: "codex", projectId: "alpha", vmName: "codex-alpha", vmInstanceId: null, discoveryVersion: at(0) }, providerSessionId: "thr-p", createdAt: at(0), lastObservedAt: at(0) });
  const begin = (runId: string, n: number) => store.beginRun({ runId, sessionId: "ses-p", idempotencyKey: `key-${runId}-abcdefghij`, requestDigest: digest(runId), createdAt: at(n), objective: { text: "obj", truncated: false } });
  const busy = (runId: string, n: number) => store.saveRunProgress(applyItem(store.runProgress(runId)!, item({ id: `c-${runId}`, command: "bun test" }), "started", at(n), new Set())!);
  begin("r-t", 1); store.transition("r-t", 1, "dispatching", at(2)); store.transition("r-t", 2, "running", at(3)); busy("r-t", 4);
  store.transition("r-t", 3, "unknown", at(5), { reasonCode: "transport_lost" });
  expect(store.runProgress("r-t")).toMatchObject({ partial: true, current: null });
  store.transition("r-t", 4, "completed", at(6), { reasonCode: "reconciled" });
  // A later full save from a stale copy can never clear the flag.
  store.saveRunProgress({ ...store.runProgress("r-t")!, partial: false, updatedAt: at(7) });
  expect(store.runProgress("r-t")!.partial).toBe(true);
  begin("r-r", 8); store.transition("r-r", 1, "dispatching", at(9)); store.transition("r-r", 2, "running", at(10)); busy("r-r", 11);
  store.close();
  const reopened = new RuntimeStore(path, at(12)); // restart: running → unknown (process_restarted)
  try {
    expect(reopened.getRun("r-r")!.status).toBe("unknown");
    expect(reopened.runProgress("r-r")).toMatchObject({ partial: true, current: null });
  } finally { reopened.close(); }
});
