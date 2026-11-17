import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { assertNoSymlinks } from "../src/paths.ts";
import { GrantStore } from "../src/grant-store.ts";
import { RuntimeStore } from "../src/runtime-store.ts";
import { emptyProgress } from "../src/run-progress.ts";
import { activityEntry, userMessageEntry } from "../src/transcript.ts";
import type { Mode } from "../src/backup.ts";

/** Shared fixtures of the ADR-0010 tests. Test-only code: it creates and removes its own temporary directories. */
export const REPO = resolve(import.meta.dir, "..");
export const CLI = join(REPO, "scripts", "backup.ts");
const AT = "2026-11-17T10:00:00.000Z";
const AUDIT = { actor: "ui_user:0123456789abcdef", requestId: "req-1", at: AT };

/** The real path of `path`, or of its nearest existing ancestor followed by the missing tail (so a link anywhere cannot hide the target). */
function realOf(path: string): string {
  const tail: string[] = [];
  let current = resolve(path);
  for (;;) {
    try { return join(realpathSync(current), ...tail.reverse()); }
    catch {
      tail.push(basename(current));
      const parent = dirname(current);
      if (parent === current) return current;
      current = parent;
    }
  }
}

/**
 * Guard of every directory a test creates, writes or removes. Runs BEFORE anything is created: the path must be under the real
 * temporary directory, with no symbolic link in any component of the path or of the temporary directory, outside any Git tree
 * (`.git` directory or file in any ancestor of the real path), outside `/workspace` and this checkout, and never the `data`
 * directory of a checkout. Throws with a clear message.
 */
export function guardTestPath(path: string): void {
  const given = resolve(path);
  const within = (child: string, base: string) => child === base || child.startsWith(base === "/" ? "/" : `${base}/`);
  assertNoSymlinks(resolve(tmpdir())); // a link anywhere in the temporary directory's own path
  assertNoSymlinks(given);
  const real = realOf(given);
  const realTmp = realOf(tmpdir());
  if (within(real, "/workspace") || within(given, "/workspace")) throw new Error(`test path ${real} is under /workspace`);
  if (within(real, realOf(REPO))) throw new Error(`test path ${real} is inside this checkout`);
  if (!within(real, realTmp)) throw new Error(`test path ${real} is not under the temporary directory ${realTmp}`);
  for (const base of [realTmp, real]) {
    for (let current = base; ; current = resolve(current, "..")) {
      if (existsSync(join(current, ".git"))) throw new Error(`test path ${real} is inside a Git tree (${current}): the backup tests need one outside any`);
      if (basename(current) === "data" && existsSync(join(resolve(current, ".."), "scripts", "cockpit"))) throw new Error(`test path ${real} is the data directory of a checkout`);
      if (current === "/") break;
    }
  }
}

/** The only way to get a temporary root: validates the temporary directory first, creates only then. */
export function safeTmpRoot(): string {
  guardTestPath(join(tmpdir(), "ck-backup-probe"));
  const root = mkdtempSync(join(realpathSync(tmpdir()), "ck-backup-"));
  guardTestPath(root);
  return root;
}
export function makeRoot(): string { return safeTmpRoot(); }
/** Every removal of the tests goes through here: the path is guarded first. */
export function removeInTest(path: string, options: { recursive?: boolean } = {}): void {
  guardTestPath(path);
  rmSync(path, { recursive: options.recursive ?? false, force: true });
}
export function dropRoot(root: string): void {
  guardTestPath(root);
  if (!basename(root).startsWith("ck-backup-") || realOf(dirname(root)) !== realOf(tmpdir())) throw new Error(`refusing to remove ${root}: not a root made by safeTmpRoot`);
  rmSync(root, { recursive: true, force: true });
}

export interface Built { root: string; dataDir: string; runtimeDir: string; key: Buffer | null; runningRun: string }
export interface BuildOptions { mode?: Mode; grants?: boolean; key?: boolean; pendingApproval?: boolean }

/**
 * A data directory made by the real stores: sessions, runs (terminal and one left running), journal, approvals, history, grants.
 * Built in a short-lived child process: `Database.close()` of Bun keeps the file descriptor while cached statements are alive, and
 * a lingering descriptor in the test process would be seen by the CLI's holder probe as a running Cockpit.
 */
export function buildData(root: string, options: BuildOptions = {}): Built {
  guardTestPath(root);
  const child = Bun.spawnSync([process.execPath, "--no-env-file", "-e", `require(process.env.SUPPORT).buildInProcess(process.env.ROOT, JSON.parse(process.env.OPTS))`], {
    env: { ...process.env, SUPPORT: import.meta.path, ROOT: root, OPTS: JSON.stringify(options) }, stdout: "pipe", stderr: "pipe", cwd: REPO,
  });
  if (child.exitCode !== 0) throw new Error(`fixture build failed: ${child.stderr.toString()}`);
  const dataDir = join(root, "data");
  const runtimeDir = join(dataDir, `runtime-${options.mode ?? "host"}`);
  return { root, dataDir, runtimeDir, key: options.key === false ? null : readFileSync(join(runtimeDir, "digest.key")), runningRun: "r3" };
}
/** The in-process builder (used by `buildData` inside its child). */
export function buildInProcess(root: string, options: BuildOptions = {}): Built {
  const mode = options.mode ?? "host";
  const dataDir = join(root, "data");
  guardTestPath(dataDir);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  chmodSync(dataDir, 0o700);
  const runtimeDir = join(dataDir, `runtime-${mode}`);
  const store = new RuntimeStore(join(runtimeDir, "runtime.sqlite"));
  const target = { provider: "claude" as const, projectId: "alpha", vmName: "claude-alpha", vmInstanceId: null, discoveryVersion: "v1" };
  const other = { provider: "codex" as const, projectId: "beta", vmName: "codex-beta", vmInstanceId: "vm-1", discoveryVersion: "v1" };
  store.createSession({ sessionId: "s1", target, providerSessionId: "p1", createdAt: AT, lastObservedAt: AT });
  store.createSession({ sessionId: "s2", target: other, providerSessionId: "p2", createdAt: AT, lastObservedAt: AT });
  const digest = (n: number) => createHash("sha256").update(`digest-${n}`).digest("hex");
  const begin = (runId: string, sessionId: string, n: number) => store.beginRun({ runId, sessionId, idempotencyKey: `key-${n}`, requestDigest: digest(n), createdAt: AT, objective: { text: `objective ${n}`, truncated: false } });
  const walk = (runId: string, ...steps: ("dispatching" | "running" | "completed" | "failed")[]) => {
    let version = 1;
    for (const step of steps) version = store.transition(runId, version, step, AT).lifecycleVersion;
  };
  begin("r1", "s1", 1); walk("r1", "dispatching", "running", "completed");
  begin("r2", "s2", 2); walk("r2", "dispatching", "running", "failed");
  begin("r3", "s1", 3); walk("r3", "dispatching", "running"); // left running: recovery marks it `unknown` on the next open
  store.createApproval({ approvalId: "a1", runId: "r1", actionType: "command", actionDigest: digest(11), createdAt: AT, expiresAt: "2026-11-17T11:00:00.000Z" });
  store.resolveApproval("a1", 1, "approved", AT);
  if (options.pendingApproval) store.createApproval({ approvalId: "a2", runId: "r3", actionType: "command", actionDigest: digest(12), createdAt: AT, expiresAt: "2999-01-01T00:00:00.000Z" });
  store.recordTranscript("s1", "r1", userMessageEntry("r1", "hello"), AT);
  store.recordTranscript("s1", "r1", activityEntry({ id: "item-1", kind: "command", status: "completed", text: null, command: "ls", exitCode: 0, files: [] }, "completed")!, AT);
  store.recordUsage("r1", { inputTokens: 10, outputTokens: 20, cachedInputTokens: 1 }, AT);
  store.saveRunProgress(emptyProgress("r1", AT, { text: "objective 1", truncated: false }));
  store.recordChild({ pid: 4242, startTicks: "123", ownerPid: 4243, ownerStartTicks: "456", kind: "claude_session", vmName: "claude-alpha", providerSessionId: null, createdAt: AT });
  store.appendJournal({ eventId: "notice-1", runId: null, type: "operation.notice", occurredAt: AT, payload: { reasonCode: "fixture" } });
  store.close();
  if (options.grants !== false) {
    const grants = new GrantStore(join(runtimeDir, "grants.sqlite"));
    grants.grant("alpha", AUDIT);
    grants.grant("beta", { ...AUDIT, requestId: "req-2" });
    grants.revoke("alpha", { ...AUDIT, requestId: "req-3" });
    grants.close();
  }
  let key: Buffer | null = null;
  if (options.key !== false) {
    key = randomBytes(32);
    writeFileSync(join(runtimeDir, "digest.key"), key, { mode: 0o600 });
    chmodSync(join(runtimeDir, "digest.key"), 0o600);
  }
  return { root, dataDir, runtimeDir, key, runningRun: "r3" };
}

/** An empty, private destination directory for backups. */
export function makeDest(root: string, name = "dest"): string {
  const dest = join(root, name);
  guardTestPath(dest);
  mkdirSync(dest, { mode: 0o700 });
  chmodSync(dest, 0o700);
  return dest;
}

export function sha256(path: string): string { return createHash("sha256").update(readFileSync(path)).digest("hex"); }
/** name -> SHA-256 of every entry of a directory (all entries are regular files in the cases that use it). */
export function snapshotDir(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) out[name] = sha256(join(dir, name));
  return out;
}

/** Every row of every table, as sorted JSON lines per table: equal across databases iff the content is equal. */
export function dumpDatabase(path: string): Record<string, string[]> {
  const db = new Database(path, { readonly: true, strict: true });
  try {
    const out: Record<string, string[]> = {};
    const names = (db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name").all() as { name: string }[]).map(row => row.name);
    for (const name of names) out[name] = (db.query(`SELECT * FROM "${name}"`).all() as unknown[]).map(row => JSON.stringify(row)).sort();
    return out;
  } finally { db.close(); }
}
export function counts(path: string): Record<string, number> {
  return Object.fromEntries(Object.entries(dumpDatabase(path)).map(([name, rows]) => [name, rows.length]));
}
export function integrity(path: string): string {
  const db = new Database(path, { readonly: true });
  try { return JSON.stringify(db.query("PRAGMA integrity_check").all()); } finally { db.close(); }
}

export interface Ran { code: number | null; signal: string | null; out: string; err: string; json: Record<string, unknown> | null }
async function collect(proc: Bun.Subprocess<"ignore", "pipe", "pipe">): Promise<Ran> {
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  await proc.exited; // every child is reaped
  let json: Record<string, unknown> | null = null;
  try { json = JSON.parse(out.trim().split("\n").at(-1) ?? "") as Record<string, unknown>; } catch { json = null; }
  return { code: proc.exitCode, signal: proc.signalCode === null ? null : String(proc.signalCode), out, err, json };
}
/** The CLI as a real subprocess. */
export async function runCli(args: string[], env: Record<string, string> = {}): Promise<Ran> {
  args.forEach((arg, index) => { if (["--data-dir", "--dest", "--from"].includes(arg) && args[index + 1]?.startsWith("/")) guardTestPath(args[index + 1]!); });
  return collect(Bun.spawn([process.execPath, "--no-env-file", CLI, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env }, cwd: REPO }));
}
/** An inline script as a real subprocess (it may kill itself). Inputs travel in `env`, never in the script text. */
export async function runInline(script: string, env: Record<string, string> = {}): Promise<Ran> {
  return collect(Bun.spawn([process.execPath, "--no-env-file", "-e", script], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env }, cwd: REPO }));
}

export interface Child { pid: number; killAndReap(): Promise<void> }
async function untilReady(proc: Bun.Subprocess<"ignore", "pipe", "pipe">): Promise<void> {
  const reader = proc.stdout.getReader();
  let seen = "";
  while (!seen.includes("ready\n")) {
    const { value, done } = await reader.read();
    if (done) throw new Error("the helper process ended before it was ready");
    seen += new TextDecoder().decode(value);
  }
  reader.releaseLock();
}
export async function spawnReady(script: string, env: Record<string, string>): Promise<Child> {
  const proc = Bun.spawn([process.execPath, "--no-env-file", "-e", script], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env }, cwd: REPO });
  try { await untilReady(proc); }
  catch (error) { proc.kill("SIGKILL"); await proc.exited; throw error; }
  return {
    pid: proc.pid,
    async killAndReap() {
      proc.kill("SIGKILL");
      await proc.exited;
      await new Response(proc.stderr).text().catch(() => "");
    },
  };
}
/** A live process holding `path` open, as a running Cockpit would. */
export function holdOpen(path: string): Promise<Child> {
  return spawnReady(`const { openSync } = require("node:fs"); openSync(process.env.HOLD_PATH, "r"); console.log("ready"); setInterval(() => {}, 1000);`, { HOLD_PATH: path });
}
/** A process that dies (SIGKILL by the caller) in the middle of a big write transaction, leaving a hot rollback journal. */
export function leaveHotJournal(path: string): Promise<Child> {
  return spawnReady(`
    const { Database } = require("bun:sqlite");
    const db = new Database(process.env.DB_PATH);
    db.exec("PRAGMA cache_size=10");
    db.exec("BEGIN");
    const insert = db.prepare("INSERT INTO journal(event_id, run_id, type, occurred_at, payload_json) VALUES (?, NULL, 'operation.notice', '2026-11-17T00:00:00.000Z', ?)");
    for (let i = 0; i < 400; i++) insert.run("hot-" + i, "x".repeat(2000));
    console.log("ready");
    setInterval(() => {}, 1000);
  `, { DB_PATH: path });
}
/** The script a child uses to try to start a store on `DB_PATH`: prints the refusal code. */
export const TRY_RUNTIME_STORE = `
  const { RuntimeStore } = require(process.env.STORE_MODULE);
  try { new RuntimeStore(process.env.DB_PATH).close(); console.log("opened"); } catch (error) { console.log(error.code ?? String(error)); }
`;
export const STORE_MODULE = join(REPO, "src", "runtime-store.ts");
export const BACKUP_MODULE = join(REPO, "src", "backup.ts");

/** The refusal code a call ends with ("no_error" if it returned, the raw text for a foreign error). */
export function codeOf(fn: () => unknown): string {
  try { fn(); } catch (error) { return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : String(error); }
  return "no_error";
}
/** The error a call throws (fails the test if it does not). */
export function thrown(fn: () => unknown): Error & { code?: string; partial_left?: string | null; staging_left?: string | null; pre_restore?: string | null; detail?: string | null; applied?: string | null; note?: string | null } {
  try { fn(); } catch (error) { if (error instanceof Error) return error; throw error; }
  throw new Error("expected the call to throw");
}

/** `mv -T <from> <to>` exactly as the runbook says; returns the exit code (the child is reaped). */
export async function mvT(from: string, to: string): Promise<number> {
  const proc = Bun.spawn(["mv", "-T", from, to], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  return await proc.exited;
}

/** The runbook's three steps for one manual move, as real child processes: `test ! -e`, `mv -T`, then the check of the result. */
export async function runbookMove(from: string, to: string): Promise<"stopped_destination_exists" | "mv_failed" | "check_failed" | "moved"> {
  const run = async (...argv: string[]) => await Bun.spawn(argv, { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exited;
  if ((await run("test", "!", "-e", to)) !== 0) return "stopped_destination_exists";
  if ((await run("mv", "-T", from, to)) !== 0) return "mv_failed";
  const checked = await run("sh", "-c", 'test -f "$1/runtime.sqlite" && test ! -e "$2"', "sh", to, from);
  return checked === 0 ? "moved" : "check_failed";
}
