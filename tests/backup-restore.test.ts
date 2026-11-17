import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { backup, restore } from "../src/backup.ts";
import { GrantStore } from "../src/grant-store.ts";
import { RuntimeStore } from "../src/runtime-store.ts";
import {
  buildData, codeOf, dropRoot, dumpDatabase, holdOpen, makeDest, makeRoot, snapshotDir, STORE_MODULE, thrown, TRY_RUNTIME_STORE, type Built,
} from "./backup-support.ts";

/** ADR-0010 s9: `restore` — cases 2, 10 (restore side), 11, 12 (restore side), 28, 29, 32-35. */
let root: string;
let source: Built;
let target: Built;
let from: string;
let targetBefore: Record<string, string>;

beforeEach(() => {
  root = makeRoot();
  source = buildData(join(root, "source"));
  target = buildData(join(root, "target"));
  from = backup({ dataDir: source.dataDir, mode: "host", dest: makeDest(root) }).path;
  targetBefore = snapshotDir(target.runtimeDir);
});
afterEach(() => dropRoot(root));

const go = (deps = {}) => restore({ from, dataDir: target.dataDir, mode: "host" }, deps);
const at = (iso: string) => ({ now: () => new Date(iso) });
const dataEntries = () => readdirSync(target.dataDir).sort();

describe("restore (ADR-0010 s9)", () => {
  test("caso 2: the restored directory opens in the real stores; a run left running becomes unknown on open", () => {
    const report = go();
    const runtime = join(target.runtimeDir, "runtime.sqlite");
    expect(report.pre_restore).not.toBeNull();
    expect(dumpDatabase(runtime)).toEqual(dumpDatabase(join(from, "runtime.sqlite")));
    const sourceCounts = Object.fromEntries(Object.entries(dumpDatabase(runtime)).map(([name, rows]) => [name, rows.length]));
    const store = new RuntimeStore(runtime);
    try {
      expect(store.getRun(source.runningRun)?.status).toBe("unknown");
      expect(store.getRun("r1")?.status).toBe("completed");
      const after = Object.fromEntries(Object.entries(dumpDatabase(runtime)).map(([name, rows]) => [name, rows.length]));
      expect(after.runs).toBe(sourceCounts.runs!);
      expect(after.sessions).toBe(sourceCounts.sessions!);
      expect(after.approvals).toBe(sourceCounts.approvals!);
      expect(after.transcript_items).toBe(sourceCounts.transcript_items!);
      expect(after.journal).toBeGreaterThan(sourceCounts.journal!); // the recovery wrote its own journal row
    } finally { store.close(); }
    const grants = new GrantStore(join(target.runtimeDir, "grants.sqlite"));
    try {
      expect(grants.list().map(row => row.project)).toEqual(["beta"]);
      expect(grants.audit().length).toBe(3);
    } finally { grants.close(); }
  });

  test("caso 10 (restore side): a probe that cannot tell (null) -> ownership_not_verifiable, <dataDir> untouched", () => {
    expect(codeOf(() => go({ holders: () => null }))).toBe("ownership_not_verifiable");
    expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
    expect(dataEntries()).toEqual(["runtime-host"]);
  });

  test("caso 11: a live process holding runtime.sqlite -> service_running, <dataDir> byte for byte equal, no staging", async () => {
    const holder = await holdOpen(join(target.runtimeDir, "runtime.sqlite"));
    try {
      expect(codeOf(() => go())).toBe("service_running");
      expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
      expect(dataEntries()).toEqual(["runtime-host"]);
    } finally { await holder.killAndReap(); }
  });

  test("caso 12 (restore side): the fence — after the swap a Cockpit that starts refuses with runtime_database_in_use", () => {
    let seen = "";
    go({
      hook: (step: string) => {
        if (step !== "restore:swapped") return;
        const child = Bun.spawnSync([process.execPath, "--no-env-file", "-e", TRY_RUNTIME_STORE], {
          env: { ...process.env, DB_PATH: join(target.runtimeDir, "runtime.sqlite"), STORE_MODULE }, stdout: "pipe", stderr: "pipe",
        });
        seen = child.stdout.toString().trim();
      },
    });
    expect(seen).toBe("runtime_database_in_use");
    // and the fence is gone with the restore: a start now succeeds
    const store = new RuntimeStore(join(target.runtimeDir, "runtime.sqlite"));
    store.close();
  });

  test("caso 28: a failure at restore:staged -> runtime-<mode>/ intact, staging reported, the next restore -> restore_leftover", () => {
    const error = thrown(() => go({ hook: (step: string) => { if (step === "restore:staged") throw new Error("injected"); } }));
    expect(error.code).toBe("internal_error");
    expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
    expect(error.staging_left).not.toBeNull();
    expect(readdirSync(error.staging_left!).sort()).toEqual(["digest.key", "grants.sqlite", "runtime.sqlite"]);
    const next = thrown(() => go());
    expect([next.code, next.detail]).toEqual(["restore_leftover", error.staging_left!.slice(target.dataDir.length + 1)]);
    expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
  });

  test("caso 29: a failure at restore:moved_aside -> runtime-<mode>/ absent, .pre-restore-* with the original bytes, staging complete, the next restore -> restore_leftover", () => {
    const error = thrown(() => go({ ...at("2026-11-17T10:00:00Z"), hook: (step: string) => { if (step === "restore:moved_aside") throw new Error("injected"); } }));
    expect(error.code).toBe("internal_error");
    expect(existsSync(target.runtimeDir)).toBe(false);
    expect(error.pre_restore).toBe(join(target.dataDir, "runtime-host.pre-restore-20261117T100000Z"));
    expect(snapshotDir(error.pre_restore!)).toEqual(targetBefore);
    const { "manifest.json": _manifest, ...backupFiles } = snapshotDir(from);
    expect(snapshotDir(error.staging_left!)).toEqual(backupFiles);
    expect(codeOf(() => go())).toBe("restore_leftover");
  });

  test("caso 32: a .pre-restore-<stamp> that already exists (fixed clock) -> pre_restore_exists, nothing moved", () => {
    const taken = join(target.dataDir, "runtime-host.pre-restore-20261117T100000Z");
    mkdirSync(taken, { mode: 0o700 });
    expect(codeOf(() => go(at("2026-11-17T10:00:00Z")))).toBe("pre_restore_exists");
    expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
    expect(readdirSync(taken)).toEqual([]);
    expect(dataEntries()).toEqual(["runtime-host", "runtime-host.pre-restore-20261117T100000Z"]);
  });

  test("caso 33: two restores in a row with different clocks -> two .pre-restore-*, both preserved", () => {
    const first = go(at("2026-11-17T10:00:00Z"));
    const restoredOnce = snapshotDir(target.runtimeDir);
    const second = go(at("2026-11-17T10:00:05Z"));
    expect(first.pre_restore).toBe(join(target.dataDir, "runtime-host.pre-restore-20261117T100000Z"));
    expect(second.pre_restore).toBe(join(target.dataDir, "runtime-host.pre-restore-20261117T100005Z"));
    expect(snapshotDir(first.pre_restore!)).toEqual(targetBefore);
    expect(snapshotDir(second.pre_restore!)).toEqual(restoredOnce);
    expect(dataEntries()).toEqual(["runtime-host", "runtime-host.pre-restore-20261117T100000Z", "runtime-host.pre-restore-20261117T100005Z"]);
  });

  test("caso 34: restore into a <dataDir> without runtime-<mode>/ -> restored, pre_restore null", () => {
    const empty = join(root, "empty");
    mkdirSync(empty, { mode: 0o700 });
    const report = restore({ from, dataDir: empty, mode: "host" });
    expect(report.pre_restore).toBeNull();
    expect(readdirSync(empty)).toEqual(["runtime-host"]);
    expect(readdirSync(join(empty, "runtime-host")).sort()).toEqual(["digest.key", "grants.sqlite", "runtime.sqlite"]);
  });

  test("caso 35: the manifest's mode differs from --mode -> mode_mismatch, nothing created", () => {
    const empty = join(root, "empty");
    mkdirSync(empty, { mode: 0o700 });
    expect(codeOf(() => restore({ from, dataDir: empty, mode: "mock" }))).toBe("mode_mismatch");
    expect(readdirSync(empty)).toEqual([]);
  });

  test("extras: restored files are copies (0600, nlink 1, not the backup's inodes), the directory is 0700; <from> inside <dataDir> is refused", () => {
    go();
    for (const name of readdirSync(target.runtimeDir)) {
      const restored = statSync(join(target.runtimeDir, name));
      expect([restored.mode & 0o777, restored.nlink]).toEqual([0o600, 1]);
      expect(restored.ino).not.toBe(statSync(join(from, name)).ino);
      expect(statSync(join(from, name)).nlink).toBe(1);
    }
    expect(statSync(target.runtimeDir).mode & 0o777).toBe(0o700);
    expect(readdirSync(target.runtimeDir)).not.toContain("manifest.json"); // the next backup would call it an unknown entry
    expect(codeOf(() => restore({ from: join(target.dataDir, "runtime-host"), dataDir: target.dataDir, mode: "host" }))).toBe("destination_overlaps_source");
    expect(codeOf(() => restore({ from, dataDir: join(root, "missing"), mode: "host" }))).toBe("destination_unsafe");
  });
});
