import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { backup } from "../src/backup.ts";
import { GrantStore } from "../src/grant-store.ts";
import { RuntimeStore } from "../src/runtime-store.ts";
import {
  buildData, counts, dropRoot, guardTestPath, dumpDatabase, integrity, makeDest, makeRoot, mvT, runbookMove, REPO, runCli, runInline, snapshotDir, STORE_MODULE, type Built, type Ran,
} from "./backup-support.ts";

/** ADR-0010 s9: the CLI as a real subprocess — cases 1, 5, 26, 27, 30, 31 — and the round trip (ensaio). */
let root: string;
let source: Built;
let dest: string;

beforeEach(() => { root = makeRoot(); source = buildData(root); dest = makeDest(root); });
afterEach(() => dropRoot(root));

const BACKUP_MODULE = join(REPO, "src", "backup.ts");
const KILL_SELF = `
  const { ${"restore"}, backup } = require(process.env.BACKUP_MODULE);
  const hook = step => { if (step === process.env.KILL_AT) process.kill(process.pid, "SIGKILL"); };
  if (process.env.WHAT === "backup") backup({ dataDir: process.env.DATA_DIR, mode: "host", dest: process.env.DEST }, { hook });
  else restore({ from: process.env.FROM, dataDir: process.env.DATA_DIR, mode: "host" }, { hook });
`;

/** A one-line JSON refusal or result, nothing on stderr. */
function oneJsonLine(ran: Ran): Record<string, unknown> {
  expect(ran.err).toBe("");
  expect(ran.out.endsWith("\n")).toBe(true);
  expect(ran.out.trimEnd().includes("\n")).toBe(false);
  expect(ran.json).not.toBeNull();
  return ran.json!;
}

describe("CLI and the round trip (ADR-0010 s9)", () => {
  test("caso 1: cold round trip by subprocess (backup, then restore into another <dataDir>): every row, integrity_check and digest.key equal", async () => {
    const log: { step: string; argv: string[]; exit: number | null; stdout: unknown }[] = [];
    const step = async (name: string, args: string[]) => {
      const ran = await runCli(args);
      log.push({ step: name, argv: ["bun", "--no-env-file", "scripts/backup.ts", ...args], exit: ran.code, stdout: ran.json });
      return ran;
    };
    const originalCounts = {
      runtime: counts(join(source.runtimeDir, "runtime.sqlite")), grants: counts(join(source.runtimeDir, "grants.sqlite")),
    };
    const integrityBefore = { runtime: integrity(join(source.runtimeDir, "runtime.sqlite")), grants: integrity(join(source.runtimeDir, "grants.sqlite")) };

    const made = await step("backup", ["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest]);
    expect(made.code).toBe(0);
    const done = oneJsonLine(made);
    expect(done.event).toBe("backup.done");
    const backupDir = done.path as string;
    const verified = await step("verify", ["verify", "--from", backupDir]);
    expect([verified.code, oneJsonLine(verified).event]).toEqual([0, "backup.verified"]);

    const fresh = join(root, "restored");
    mkdirSync(fresh, { mode: 0o700 });
    const restored = await step("restore", ["restore", "--from", backupDir, "--data-dir", fresh, "--mode", "host"]);
    expect(restored.code).toBe(0);
    expect(oneJsonLine(restored).event).toBe("restore.done");
    expect(oneJsonLine(restored).pre_restore).toBeNull();

    const restoredDir = join(fresh, "runtime-host");
    for (const name of ["runtime.sqlite", "grants.sqlite"]) {
      expect(dumpDatabase(join(restoredDir, name))).toEqual(dumpDatabase(join(source.runtimeDir, name)));
      expect(integrity(join(restoredDir, name))).toBe(integrityBefore[name === "runtime.sqlite" ? "runtime" : "grants"]);
    }
    expect(integrityBefore.runtime).toBe('[{"integrity_check":"ok"}]');
    expect(readFileSync(join(restoredDir, "digest.key")).equals(source.key!)).toBe(true);
    expect(counts(join(restoredDir, "runtime.sqlite"))).toEqual(originalCounts.runtime);
    expect(counts(join(restoredDir, "grants.sqlite"))).toEqual(originalCounts.grants);

    // The way back: change the original, restore the backup over it; the changed directory is kept beside it, never removed.
    const change = await runInline(`
      const { RuntimeStore } = require(process.env.STORE_MODULE);
      const store = new RuntimeStore(process.env.DB_PATH);
      store.createSession({ sessionId: "s9", target: { provider: "claude", projectId: "alpha", vmName: "claude-alpha", vmInstanceId: null, discoveryVersion: "v1" }, providerSessionId: "p9", createdAt: "2026-11-17T11:00:00.000Z", lastObservedAt: "2026-11-17T11:00:00.000Z" });
      store.close();
    `, { STORE_MODULE, DB_PATH: join(source.runtimeDir, "runtime.sqlite") });
    expect(change.code).toBe(0);
    const changed = snapshotDir(source.runtimeDir);
    const volta = await step("restore over the original", ["restore", "--from", backupDir, "--data-dir", source.dataDir, "--mode", "host"]);
    expect(volta.code).toBe(0);
    const aside = oneJsonLine(volta).pre_restore as string;
    expect(snapshotDir(aside)).toEqual(changed);
    expect(counts(join(source.runtimeDir, "runtime.sqlite"))).toEqual(originalCounts.runtime);
    expect(integrity(join(source.runtimeDir, "runtime.sqlite"))).toBe(integrityBefore.runtime);
    expect(counts(join(aside, "runtime.sqlite")).sessions).toBe(originalCounts.runtime.sessions! + 1);

    const out = process.env.CK_BACKUP_EVIDENCE;
    if (out) {
      const tables = (name: string, dir: string) => ({ name, counts: counts(join(dir, name)), integrity_check: integrity(join(dir, name)) });
      writeFileSync(out, JSON.stringify({
        steps: log,
        source_counts_before_backup: originalCounts,
        restored: [tables("runtime.sqlite", restoredDir), tables("grants.sqlite", restoredDir)],
        original_after_way_back: [tables("runtime.sqlite", source.runtimeDir), tables("grants.sqlite", source.runtimeDir)],
        changed_kept_aside: tables("runtime.sqlite", aside),
        integrity_before_on_original: integrityBefore,
        digest_key_bytes_equal: true,
        manifest_files: JSON.parse(readFileSync(join(backupDir, "manifest.json"), "utf8")).files.map((file: { name: string; bytes: number; user_version?: number; copy_ms?: number }) => ({ name: file.name, bytes: file.bytes, user_version: file.user_version ?? null, copy_ms: file.copy_ms ?? null })),
        backup_dir_mode: (statSync(backupDir).mode & 0o777).toString(8),
      }, null, 2));
    }
  });

  test("caso 5: backup directory 0700 and every file 0600 with nlink 1, even with umask 022 in the parent", async () => {
    const previous = process.umask(0o022);
    let ran: Ran;
    try { ran = await runCli(["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest]); }
    finally { process.umask(previous); }
    expect(ran.code).toBe(0);
    const path = ran.json!.path as string;
    expect(statSync(path).mode & 0o777).toBe(0o700);
    for (const name of readdirSync(path)) {
      const info = statSync(join(path, name));
      expect([name, info.mode & 0o777, info.nlink]).toEqual([name, 0o600, 1]);
    }
  });

  test("caso 26: src/backup.ts and scripts/backup.ts contain none of the removal patterns of ADR s4", () => {
    const patterns = ["rmSync", "rm(", "unlinkSync", "unlink(", "rmdirSync", "rmdir(", "truncate"];
    for (const file of [join(REPO, "src", "backup.ts"), join(REPO, "scripts", "backup.ts")]) {
      const text = readFileSync(file, "utf8");
      for (const pattern of patterns) expect([file, pattern, text.includes(pattern)]).toEqual([file, pattern, false]);
    }
  });

  test("caso 27: usage errors exit 2 with usage_invalid; refusals exit 1 with one JSON line; the output never carries digest.key", async () => {
    const usage: string[][] = [
      [], ["bogus"], ["backup"], ["verify"], ["verify", "--from"],
      ["backup", "--data-dir", source.dataDir, "--mode", "host", "--mode", "host"],
      ["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest, "--dest", dest],
      ["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest, "--live", "x"],
      ["backup", "--data-dir", source.dataDir, "--mode", "other", "--dest", dest],
      ["verify", "--from", dest, "--from", dest],
    ];
    for (const args of usage) {
      const ran = await runCli(args);
      expect([args, ran.code, oneJsonLine(ran).code]).toEqual([args, 2, "usage_invalid"]);
    }
    expect(readdirSync(dest)).toEqual([]);

    const refusal = await runCli(["backup", "--data-dir", source.dataDir, "--mode", "mock", "--dest", dest]);
    expect(refusal.code).toBe(1);
    expect(oneJsonLine(refusal)).toEqual({ event: "backup.refused", code: "runtime_dir_unsafe" });
    const missing = await runCli(["verify", "--from", join(root, "nothing")]);
    expect([missing.code, oneJsonLine(missing).code]).toEqual([1, "backup_incomplete"]);

    const key = source.key!;
    const outputs: string[] = [];
    const made = await runCli(["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest]);
    outputs.push(made.out, made.err);
    const backupDir = made.json!.path as string;
    outputs.push((await runCli(["verify", "--from", backupDir])).out);
    const target = join(root, "target");
    mkdirSync(target, { mode: 0o700 });
    const restored = await runCli(["restore", "--from", backupDir, "--data-dir", target, "--mode", "host"]);
    outputs.push(restored.out, restored.err, refusal.out, missing.out);
    outputs.push((await runCli(["restore", "--from", backupDir, "--data-dir", target, "--mode", "mock"])).out);
    for (const text of outputs) {
      for (const secret of [key.toString("hex"), key.toString("base64"), key.toString("base64url"), key.toString("latin1")]) expect(text.includes(secret)).toBe(false);
    }
  });

  test("caso 30: SIGKILL during restore at restore:staged and at restore:moved_aside -> the on-disk state of ADR s6.4, no original byte lost", async () => {
    const original = snapshotDir(source.runtimeDir);
    const fresh = join(root, "backup-src");
    mkdirSync(fresh, { mode: 0o700 });
    const other = buildData(fresh, { key: true });
    const from = (await runCli(["backup", "--data-dir", other.dataDir, "--mode", "host", "--dest", dest])).json!.path as string;
    const env = (killAt: string) => ({ BACKUP_MODULE, KILL_AT: killAt, WHAT: "restore", FROM: from, DATA_DIR: source.dataDir });

    // after `.restore-staging` is created, before `moved_aside`: the current data are intact, the service starts on them
    const staged = await runInline(KILL_SELF, env("restore:staged"));
    expect(staged.signal).toBe("SIGKILL");
    expect(snapshotDir(source.runtimeDir)).toEqual(original);
    const stagingA = readdirSync(source.dataDir).filter(name => name.startsWith(".restore-staging-"));
    expect(stagingA.length).toBe(1);
    expect(readdirSync(join(source.dataDir, stagingA[0]!)).sort()).toEqual(["digest.key", "grants.sqlite", "runtime.sqlite"]);
    const again = await runCli(["restore", "--from", from, "--data-dir", source.dataDir, "--mode", "host"]);
    expect([again.code, oneJsonLine(again).code]).toEqual([1, "restore_leftover"]);
    // runbook, row 1: put the leftover out of the way, then restore works
    expect(await runbookMove(join(source.dataDir, stagingA[0]!), join(source.dataDir, `leftover-${stagingA[0]!.slice(1)}`))).toBe("moved");
    expect(snapshotDir(source.runtimeDir)).toEqual(original);

    // after `moved_aside`, before the second rename: no runtime-<mode>; the data are in .pre-restore and in the staging
    const moved = await runInline(KILL_SELF, env("restore:moved_aside"));
    expect(moved.signal).toBe("SIGKILL");
    expect(existsSync(source.runtimeDir)).toBe(false);
    const entries = readdirSync(source.dataDir);
    const pre = entries.filter(name => name.startsWith("runtime-host.pre-restore-"));
    const stagingB = entries.filter(name => name.startsWith(".restore-staging-"));
    expect([pre.length, stagingB.length]).toEqual([1, 1]);
    expect(snapshotDir(join(source.dataDir, pre[0]!))).toEqual(original);
    const next = await runCli(["restore", "--from", from, "--data-dir", source.dataDir, "--mode", "host"]);
    expect([next.code, oneJsonLine(next).code]).toEqual([1, "restore_leftover"]);
    // a service starting now creates an empty runtime and loses nothing (the data are beside it)
    const empty = await runInline(`const { RuntimeStore } = require(process.env.STORE_MODULE); new RuntimeStore(process.env.DB_PATH).close(); console.log("started")`,
      { STORE_MODULE, DB_PATH: join(source.runtimeDir, "runtime.sqlite") });
    expect([empty.code, empty.out.trim()]).toEqual([0, "started"]);
    expect(snapshotDir(join(source.dataDir, pre[0]!))).toEqual(original);
    // runbook, row 2 (go back): move the empty runtime aside, put the previous one back, move the staging out of the way
    expect(await runbookMove(source.runtimeDir, join(source.dataDir, "runtime-host.empty"))).toBe("moved");
    expect(await runbookMove(join(source.dataDir, pre[0]!), source.runtimeDir)).toBe("moved");
    expect(await runbookMove(join(source.dataDir, stagingB[0]!), join(source.dataDir, `leftover-second-${stagingB[0]!.slice(1)}`))).toBe("moved");
    expect(snapshotDir(source.runtimeDir)).toEqual(original);
    const redo = await runCli(["restore", "--from", from, "--data-dir", source.dataDir, "--mode", "host"]);
    expect([redo.code, oneJsonLine(redo).event]).toEqual([0, "restore.done"]);
    expect(dumpDatabase(join(source.runtimeDir, "runtime.sqlite"))).toEqual(dumpDatabase(join(from, "runtime.sqlite")));
  });

  test("caso 30 (runbook, concluir): after SIGKILL at moved_aside, moving the staging to runtime-<mode> finishes the restore", async () => {
    const original = snapshotDir(source.runtimeDir);
    const other = buildData(join(root, "backup-src"));
    const from = (await runCli(["backup", "--data-dir", other.dataDir, "--mode", "host", "--dest", dest])).json!.path as string;
    const moved = await runInline(KILL_SELF, { BACKUP_MODULE, KILL_AT: "restore:moved_aside", WHAT: "restore", FROM: from, DATA_DIR: source.dataDir });
    expect(moved.signal).toBe("SIGKILL");
    const staging = readdirSync(source.dataDir).filter(name => name.startsWith(".restore-staging-"));
    const pre = readdirSync(source.dataDir).filter(name => name.startsWith("runtime-host.pre-restore-"));
    // a Cockpit started meanwhile and made an empty runtime: `mv -T` onto it must FAIL (without -T it would nest the staging inside)
    const started0 = await runInline(`const { RuntimeStore } = require(process.env.STORE_MODULE); new RuntimeStore(process.env.DB_PATH).close(); console.log("started")`,
      { STORE_MODULE, DB_PATH: join(source.runtimeDir, "runtime.sqlite") });
    expect(started0.out.trim()).toBe("started");
    expect(await runbookMove(join(source.dataDir, staging[0]!), source.runtimeDir)).toBe("stopped_destination_exists"); // stops at `test ! -e`
    expect(existsSync(join(source.dataDir, staging[0]!, "runtime.sqlite"))).toBe(true);
    // destination exists AND is empty: still stops at the `test` (mv -T alone would have replaced it)
    const emptyDestination = join(source.dataDir, "runtime-host.vazio");
    mkdirSync(emptyDestination);
    expect(await runbookMove(join(source.dataDir, staging[0]!), emptyDestination)).toBe("stopped_destination_exists");
    expect(readdirSync(emptyDestination)).toEqual([]);
    expect(existsSync(join(source.dataDir, staging[0]!, "runtime.sqlite"))).toBe(true);
    expect(await runbookMove(source.runtimeDir, join(source.dataDir, "runtime-host.vazio2"))).toBe("moved");
    expect(await runbookMove(join(source.dataDir, staging[0]!), source.runtimeDir)).toBe("moved");
    expect(dumpDatabase(join(source.runtimeDir, "runtime.sqlite"))).toEqual(dumpDatabase(join(from, "runtime.sqlite")));
    expect(snapshotDir(join(source.dataDir, pre[0]!))).toEqual(original);
    const started = await runInline(`const { RuntimeStore } = require(process.env.STORE_MODULE); new RuntimeStore(process.env.DB_PATH).close(); console.log("started")`,
      { STORE_MODULE, DB_PATH: join(source.runtimeDir, "runtime.sqlite") });
    expect([started.code, started.out.trim()]).toEqual([0, "started"]);
  });

  test("runbook: what mv -T does with an existing destination — empty directory replaced, non-empty directory refused, file refused", async () => {
    const make = (name: string) => { const dir = join(root, name); mkdirSync(dir); writeFileSync(join(dir, "payload"), "data"); return dir; };
    const empty = join(root, "dest-empty"); mkdirSync(empty);
    expect(await mvT(make("a"), empty)).toBe(0);
    expect(readFileSync(join(empty, "payload"), "utf8")).toBe("data");
    const full = make("dest-full");
    const b = make("b");
    expect(await mvT(b, full)).not.toBe(0);
    expect([existsSync(join(b, "payload")), readFileSync(join(full, "payload"), "utf8")]).toEqual([true, "data"]);
    const file = join(root, "dest-file"); writeFileSync(file, "precious");
    const c = make("c");
    expect(await mvT(c, file)).not.toBe(0);
    expect([existsSync(join(c, "payload")), readFileSync(file, "utf8")]).toEqual([true, "precious"]);
  });

  test("ponto 3: a change applied whose flush fails reports applied/durability_unconfirmed/note and exits 1 (backup and restore, through main())", async () => {
    const { main } = await import("../scripts/backup.ts");
    const failAfter = (step: string) => ({ hook: (name: string) => { if (name === step) throw new Error("flush failed"); } });
    const made = main(["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest], failAfter("backup:renamed"));
    const done = JSON.parse(made.line) as Record<string, unknown>;
    expect(made.code).toBe(1);
    expect([done.event, done.durability_unconfirmed, done.applied]).toEqual(["backup.done", true, true]);
    expect(done.note).toBe("the change is in place; durability was not confirmed; do not retry, verify");
    expect(done.partial_left).toBeNull();
    expect(main(["verify", "--from", done.path as string]).code).toBe(0);

    const fresh = join(root, "fresh");
    mkdirSync(fresh, { mode: 0o700 });
    const restored = main(["restore", "--from", done.path as string, "--data-dir", fresh, "--mode", "host"], failAfter("restore:swapped"));
    const body = JSON.parse(restored.line) as Record<string, unknown>;
    expect(restored.code).toBe(1);
    expect([body.event, body.durability_unconfirmed, body.applied, body.note]).toEqual(["restore.done", true, true, done.note]);
    expect(existsSync(join(fresh, "runtime-host", "runtime.sqlite"))).toBe(true);

    // control: without the failure the same call exits 0 and carries none of the three fields; usage and refusals keep their codes
    const clean = main(["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest], { now: () => new Date(Date.now() + 3_600_000) });
    expect(clean.code).toBe(0);
    expect(Object.keys(JSON.parse(clean.line))).not.toContain("applied");
    expect(main([]).code).toBe(2);
    expect(main(["verify", "--from", join(root, "nothing")]).code).toBe(1);
  });

  test("R3-1: through main(), a restore that fails between its two renames is a failure event that says the directory was already moved (applied: partial, note, pre_restore, staging_left), exit 1", async () => {
    const { main } = await import("../scripts/backup.ts");
    const { PARTIAL_NOTE_MISSING } = await import("../src/backup.ts");
    const from = (await runCli(["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest])).json!.path as string;
    const target = buildData(join(root, "target"));
    const before = snapshotDir(target.runtimeDir);
    const failing = main(["restore", "--from", from, "--data-dir", target.dataDir, "--mode", "host"], { hook: step => { if (step === "restore:moved_aside") throw new Error("injected"); } });
    const line = JSON.parse(failing.line) as Record<string, unknown>;
    expect(failing.code).toBe(1);
    expect([line.event, line.code, line.applied, line.note]).toEqual(["restore.refused", "internal_error", "partial", PARTIAL_NOTE_MISSING]);
    expect(snapshotDir(line.pre_restore as string)).toEqual(before); // nothing was lost
    expect(existsSync(line.staging_left as string)).toBe(true);
    expect(existsSync(target.runtimeDir)).toBe(false);
    // control: a failure before the first rename carries neither field; a failed backup reports only its partial
    const other = buildData(join(root, "other"));
    const early = JSON.parse(main(["restore", "--from", from, "--data-dir", other.dataDir, "--mode", "host"], { hook: step => { if (step === "restore:staged") throw new Error("injected"); } }).line) as Record<string, unknown>;
    expect(Object.keys(early)).not.toContain("applied");
    expect(Object.keys(early)).not.toContain("note");
    const failedBackup = main(["backup", "--data-dir", source.dataDir, "--mode", "host", "--dest", dest], { now: () => new Date(Date.now() + 7_200_000), hook: step => { if (step === "backup:partial_created") throw new Error("injected"); } });
    const backupLine = JSON.parse(failedBackup.line) as Record<string, unknown>;
    expect([failedBackup.code, backupLine.event, typeof backupLine.partial_left, Object.keys(backupLine).includes("applied")]).toEqual([1, "backup.refused", "string", false]);
  });

  test("ponto 4 — escopo da restauração: every table identical row by row, digest.key byte for byte, and the restored state behaves as the start rules say", async () => {
    const full = buildData(join(root, "scope"), { pendingApproval: true });
    const runtimeTables = ["approvals", "child_processes", "journal", "run_metrics", "run_progress", "runs", "sessions", "transcript_items"];
    const grantTables = ["grant_audit", "grants"];
    const original = dumpDatabase(join(full.runtimeDir, "runtime.sqlite"));
    for (const table of runtimeTables) expect([table, original[table]!.length > 0]).toEqual([table, true]); // the fixture really covers every table
    expect(new Set((original.runs ?? []).map(row => (JSON.parse(row) as { status: string }).status))).toEqual(new Set(["completed", "failed", "running"]));
    expect(Object.keys(original).sort()).toEqual(runtimeTables);
    expect(Object.keys(dumpDatabase(join(full.runtimeDir, "grants.sqlite"))).sort()).toEqual(grantTables);

    const made = await runCli(["backup", "--data-dir", full.dataDir, "--mode", "host", "--dest", dest]);
    expect(made.code).toBe(0);
    const fresh = join(root, "scope-restored");
    mkdirSync(fresh, { mode: 0o700 });
    const back = await runCli(["restore", "--from", made.json!.path as string, "--data-dir", fresh, "--mode", "host"]);
    expect(back.code).toBe(0);
    const restoredDir = join(fresh, "runtime-host");
    expect(readdirSync(restoredDir).sort()).toEqual(["digest.key", "grants.sqlite", "runtime.sqlite"]);
    expect(dumpDatabase(join(restoredDir, "runtime.sqlite"))).toEqual(original);
    expect(dumpDatabase(join(restoredDir, "grants.sqlite"))).toEqual(dumpDatabase(join(full.runtimeDir, "grants.sqlite")));
    expect(readFileSync(join(restoredDir, "digest.key")).equals(full.key!)).toBe(true);

    // R3-3: the whole schema survives (tables, indexes, triggers), identity and version too, and the audit triggers still refuse changes
    const schemaOf = (path: string) => {
      const db = new Database(path, { readonly: true, strict: true });
      try {
        return {
          master: db.query("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name").all(),
          user_version: db.query("PRAGMA user_version").get(), application_id: db.query("PRAGMA application_id").get(),
        };
      } finally { db.close(); }
    };
    for (const name of ["runtime.sqlite", "grants.sqlite"]) expect([name, schemaOf(join(restoredDir, name))]).toEqual([name, schemaOf(join(full.runtimeDir, name))]);
    const grantSchema = schemaOf(join(restoredDir, "grants.sqlite")).master as { type: string; name: string }[];
    expect(grantSchema.filter(row => row.type === "trigger").map(row => row.name).sort()).toEqual(["grant_audit_append_only_delete", "grant_audit_append_only_update"]);
    expect((schemaOf(join(restoredDir, "runtime.sqlite")).master as { type: string }[]).some(row => row.type === "index")).toBe(true);
    const audit = new Database(join(restoredDir, "grants.sqlite"), { strict: true });
    try {
      expect(() => audit.exec("UPDATE grant_audit SET actor = 'ui_user:ffffffffffffffff'")).toThrow(/grant_audit_append_only/);
      expect(() => audit.exec("DELETE FROM grant_audit")).toThrow(/grant_audit_append_only/);
    } finally { audit.close(); }
    expect(dumpDatabase(join(restoredDir, "grants.sqlite"))).toEqual(dumpDatabase(join(full.runtimeDir, "grants.sqlite")));

    // operational state when the real stores reopen the restored data
    const store = new RuntimeStore(join(restoredDir, "runtime.sqlite"));
    try {
      expect(store.getRun("r3")?.status).toBe("unknown"); // the run in flight is never resumed or resent
      expect([store.getRun("r1")?.status, store.getRun("r2")?.status]).toEqual(["completed", "failed"]);
      expect(store.getApproval("a2")).toMatchObject({ status: "expired", reasonCode: "process_restarted" }); // pending approvals follow the start rule
      expect(store.getApproval("a1")).toMatchObject({ status: "approved" });
      expect(store.pendingApprovals()).toEqual([]);
      const again = store.beginRun({ runId: "r-again", sessionId: "s1", idempotencyKey: "key-1", requestDigest: createHash("sha256").update("digest-1").digest("hex"), createdAt: "2026-11-17T12:00:00.000Z" });
      expect(again.created).toBe(false); // the restored idempotency record answers; nothing is executed a second time
      expect(again.run.runId).toBe("r1");
      expect(store.runsWithStatus(["prepared", "dispatching", "running", "awaiting_approval"])).toEqual([]);
      expect(store.listRuns("s1").length + store.listRuns("s2").length).toBe(3);
    } finally { store.close(); }
    const grants = new GrantStore(join(restoredDir, "grants.sqlite"));
    try { expect([grants.list().map(row => row.project), grants.audit().length]).toEqual([["beta"], 3]); } finally { grants.close(); }
  });

  test("ponto 5 — no test reaches a real database: COCKPIT_DATA_DIR/COCKPIT_MODE pointing at a bait are ignored; the bait stays byte for byte equal", async () => {
    const bait = buildData(join(root, "bait"));
    const baitState = () => ({ files: snapshotDir(bait.runtimeDir), entries: readdirSync(bait.dataDir).sort(), runtime: readdirSync(bait.runtimeDir).sort() });
    const before = baitState();
    const env = { COCKPIT_DATA_DIR: bait.dataDir, COCKPIT_MODE: "host" };
    const none = await runCli(["backup", "--mode", "host", "--dest", dest], env);
    expect([none.code, oneJsonLine(none).code]).toEqual([2, "usage_invalid"]);
    expect(readdirSync(dest)).toEqual([]);
    const noMode = await runCli(["restore", "--from", dest, "--data-dir", bait.dataDir], env);
    expect([noMode.code, oneJsonLine(noMode).code]).toEqual([2, "usage_invalid"]);
    expect(baitState()).toEqual(before);
    const other = buildData(join(root, "other"));
    const explicit = await runCli(["backup", "--data-dir", other.dataDir, "--mode", "host", "--dest", dest], env);
    expect(explicit.code).toBe(0);
    expect((explicit.json!.path as string).startsWith(dest)).toBe(true);
    const target = join(root, "target");
    mkdirSync(target, { mode: 0o700 });
    expect((await runCli(["restore", "--from", explicit.json!.path as string, "--data-dir", target, "--mode", "host"], env)).code).toBe(0);
    expect(baitState()).toEqual(before);
    // the guard of the fixtures refuses paths that are not under the test's own temporary directory
    expect(() => guardTestPath("/workspace/data")).toThrow();
    expect(() => guardTestPath(join(REPO, "data"))).toThrow();
    expect(() => guardTestPath("/var/lib/data")).toThrow();
    expect(() => guardTestPath(root)).not.toThrow();
    mkdirSync(join(root, "checkout", ".git"), { recursive: true });
    expect(() => guardTestPath(join(root, "checkout", "data"))).toThrow();
    expect(() => buildData(join(REPO, "tmp-never"))).toThrow();
    expect(() => makeDest("/workspace", "never")).toThrow();
  });

  test("caso 31: SIGKILL during backup (at backup:copied:runtime.sqlite) -> only .partial-* in <dest>, source intact, verify refuses with backup_incomplete", async () => {
    const original = snapshotDir(source.runtimeDir);
    const killed = await runInline(KILL_SELF, { BACKUP_MODULE, KILL_AT: "backup:copied:runtime.sqlite", WHAT: "backup", DATA_DIR: source.dataDir, DEST: dest });
    expect(killed.signal).toBe("SIGKILL");
    const entries = readdirSync(dest);
    expect(entries.length).toBe(1);
    expect(entries[0]!.startsWith(".partial-cockpit-backup-host-")).toBe(true);
    expect(snapshotDir(source.runtimeDir)).toEqual(original);
    const verified = await runCli(["verify", "--from", join(dest, entries[0]!)]);
    expect([verified.code, oneJsonLine(verified).code]).toEqual([1, "backup_incomplete"]);
    // the fence died with the process: a backup now works, beside the leftover (which is not touched)
    const retry = backup({ dataDir: source.dataDir, mode: "host", dest }, { now: () => new Date(Date.now() + 3_600_000) });
    expect(retry.partial_left).toBeNull();
    expect(readdirSync(dest).length).toBe(2);
  });
});
