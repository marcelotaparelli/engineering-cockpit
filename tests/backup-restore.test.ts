import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { backup, PARTIAL_NOTE_APPEARED, PARTIAL_NOTE_MISSING, restore } from "../src/backup.ts";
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

  test("A3: a live process holding only grants.sqlite of the current directory -> service_running, <dataDir> untouched", async () => {
    const holder = await holdOpen(join(target.runtimeDir, "grants.sqlite"));
    try {
      expect(codeOf(() => go())).toBe("service_running");
      expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
      expect(dataEntries()).toEqual(["runtime-host"]);
    } finally { await holder.killAndReap(); }
  });

  test("A6: the probe repeated right before the swap — [] first, then a holder -> service_running, nothing moved", () => {
    let staged = false;
    const error = thrown(() => go({ hook: (step: string) => { if (step === "restore:staged") staged = true; }, holders: () => (staged ? [1] : []) }));
    expect(error.code).toBe("service_running");
    expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
    expect(dataEntries()).toEqual(["runtime-host", error.staging_left!.slice(target.dataDir.length + 1)].sort());
    expect(error.pre_restore).toBeNull();
  });

  test("A6: the staging verified again before the swap — tampered by the hook at restore:staged -> manifest_mismatch, nothing moved", () => {
    const error = thrown(() => go({
      hook: (step: string) => {
        if (step !== "restore:staged") return;
        const staging = readdirSync(target.dataDir).find(name => name.startsWith(".restore-staging-"))!;
        const file = join(target.dataDir, staging, "runtime.sqlite");
        const bytes = readFileSync(file);
        bytes[Math.floor(bytes.length / 2)] = bytes[Math.floor(bytes.length / 2)]! ^ 0xff;
        writeFileSync(file, bytes);
      },
    }));
    expect(error.code).toBe("manifest_mismatch");
    expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
    expect(error.pre_restore).toBeNull();
    expect(dataEntries().filter(name => name.includes("pre-restore"))).toEqual([]);
    expect(error.staging_left).not.toBeNull();
  });

  test("A8: a failure after the swap (flush or hook) still returns the report, marked durability_unconfirmed; the data are restored", () => {
    const report = go({ hook: (step: string) => { if (step === "restore:swapped") throw new Error("flush failed"); } });
    expect(report.durability_unconfirmed).toBe(true);
    expect(report.staging_left).toBeNull();
    expect(dumpDatabase(join(target.runtimeDir, "runtime.sqlite"))).toEqual(dumpDatabase(join(from, "runtime.sqlite")));
    expect(snapshotDir(report.pre_restore!)).toEqual(targetBefore);
  });

  test("N1: the staging is verified BEFORE the last probe; between the last probe and the first rename there is nothing else", () => {
    const events: string[] = [];
    go({ hook: (step: string) => { events.push(step); }, holders: (path: string) => { events.push(`probe:${basename(path)}`); return []; } });
    expect(events).toEqual([
      "probe:runtime.sqlite", "probe:grants.sqlite", // step 3: fence and probe of the current databases
      "restore:staged",
      "probe:runtime.sqlite", "probe:grants.sqlite", // step 6: the repeated probe, right before the swap
      "restore:moved_aside", "restore:swapped",
    ]);
  });

  test("N1: a staging tampered at restore:staged is refused by the second verification WITHOUT a probe having run after it", () => {
    const events: string[] = [];
    const error = thrown(() => go({
      hook: (step: string) => {
        events.push(step);
        if (step !== "restore:staged") return;
        const staging = readdirSync(target.dataDir).find(name => name.startsWith(".restore-staging-"))!;
        const file = join(target.dataDir, staging, "grants.sqlite");
        const bytes = readFileSync(file);
        bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 0xff;
        writeFileSync(file, bytes);
      },
      holders: (path: string) => { events.push(`probe:${basename(path)}`); return []; },
    }));
    expect(error.code).toBe("manifest_mismatch");
    expect(events.slice(events.indexOf("restore:staged") + 1)).toEqual([]);
    expect(snapshotDir(target.runtimeDir)).toEqual(targetBefore);
  });

  const kinds: [string, (path: string) => void][] = [
    ["an empty directory", path => mkdirSync(path, { mode: 0o700 })],
    ["a non-empty directory", path => { mkdirSync(path, { mode: 0o700 }); writeFileSync(join(path, "keep"), "precious"); }],
    ["a file", path => writeFileSync(path, "precious")],
  ];
  const intact = (path: string, label: string) => {
    if (label === "a file") expect(readFileSync(path, "utf8")).toBe("precious");
    else if (label === "a non-empty directory") expect(readFileSync(join(path, "keep"), "utf8")).toBe("precious");
    else expect(readdirSync(path)).toEqual([]);
  };

  test("2a: the destination of .pre-restore appearing after the early check (empty dir, non-empty dir, file) -> pre_restore_exists, nothing moved or lost", () => {
    kinds.forEach(([label, make], index) => {
      const own = buildData(join(root, `pre${index}`));
      const before = snapshotDir(own.runtimeDir);
      const taken = join(own.dataDir, "runtime-host.pre-restore-20261117T100000Z");
      const error = thrown(() => restore({ from, dataDir: own.dataDir, mode: "host" }, {
        now: () => new Date("2026-11-17T10:00:00Z"), hook: (step: string) => { if (step === "restore:staged") make(taken); },
      }));
      expect([label, error.code]).toEqual([label, "pre_restore_exists"]);
      expect(snapshotDir(own.runtimeDir)).toEqual(before);
      intact(taken, label);
      expect(error.pre_restore).toBeNull();
      expect(error.staging_left).not.toBeNull();
    });
  });

  test("2a: runtime-<mode> appearing before the swap when there was no current directory (empty dir, non-empty dir, file) -> runtime_dir_appeared", () => {
    kinds.forEach(([label, make], index) => {
      const dataDir = join(root, `fresh${index}`);
      mkdirSync(dataDir, { mode: 0o700 });
      const error = thrown(() => restore({ from, dataDir, mode: "host" }, { hook: (step: string) => { if (step === "restore:staged") make(join(dataDir, "runtime-host")); } }));
      expect([label, error.code]).toEqual([label, "runtime_dir_appeared"]);
      intact(join(dataDir, "runtime-host"), label);
      expect(readdirSync(error.staging_left!).sort()).toEqual(["digest.key", "grants.sqlite", "runtime.sqlite"]);
    });
  });

  test("2a: runtime-<mode> appearing in the gap between the two renames (empty dir, non-empty dir, file) -> runtime_dir_appeared; .pre-restore and staging kept", () => {
    kinds.forEach(([label, make], index) => {
      const own = buildData(join(root, `gap${index}`));
      const before = snapshotDir(own.runtimeDir);
      const error = thrown(() => restore({ from, dataDir: own.dataDir, mode: "host" }, { hook: (step: string) => { if (step === "restore:moved_aside") make(own.runtimeDir); } }));
      expect([label, error.code]).toEqual([label, "runtime_dir_appeared"]);
      expect([label, error.applied, error.note]).toEqual([label, "partial", PARTIAL_NOTE_APPEARED]);
      intact(own.runtimeDir, label);
      expect(snapshotDir(error.pre_restore!)).toEqual(before);
      expect(readdirSync(error.staging_left!).sort()).toEqual(["digest.key", "grants.sqlite", "runtime.sqlite"]);
    });
  });

  test("2a: what rename(2) does if the destination appears AFTER the check (measured): an empty directory is replaced, a non-empty one gives ENOTEMPTY, a file ENOTDIR", () => {
    const make = (name: string) => { const dir = join(root, name); mkdirSync(dir); writeFileSync(join(dir, "payload"), "data"); return dir; };
    const emptyTarget = join(root, "t-empty"); mkdirSync(emptyTarget);
    const source1 = make("s1");
    renameSync(source1, emptyTarget); // replaced: only an EMPTY directory is lost, nothing with data
    expect(readFileSync(join(emptyTarget, "payload"), "utf8")).toBe("data");
    expect(existsSync(source1)).toBe(false);
    const full = make("t-full");
    const source2 = make("s2");
    expect(codeOf(() => renameSync(source2, full))).toBe("ENOTEMPTY");
    expect(readFileSync(join(full, "payload"), "utf8")).toBe("data");
    expect(readFileSync(join(source2, "payload"), "utf8")).toBe("data");
    const file = join(root, "t-file"); writeFileSync(file, "precious");
    const source3 = make("s3");
    expect(codeOf(() => renameSync(source3, file))).toBe("ENOTDIR");
    expect(readFileSync(file, "utf8")).toBe("precious");
    expect(readFileSync(join(source3, "payload"), "utf8")).toBe("data");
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
    expect([error.applied, error.note]).toEqual(["partial", PARTIAL_NOTE_MISSING]); // R3-1: the failure says something already changed
    expect(error.pre_restore).toBe(join(target.dataDir, "runtime-host.pre-restore-20261117T100000Z"));
    expect(snapshotDir(error.pre_restore!)).toEqual(targetBefore);
    const { "manifest.json": _manifest, ...backupFiles } = snapshotDir(from);
    expect(snapshotDir(error.staging_left!)).toEqual(backupFiles);
    expect(codeOf(() => go())).toBe("restore_leftover");
  });

  test("R3-1: no failure after a rename omits that something changed; a failure before the first rename says applied nothing", () => {
    // before any rename: no `applied`, no `note`
    for (const step of ["restore:staged"]) {
      const before = thrown(() => go({ hook: (name: string) => { if (name === step) throw new Error("injected"); } }));
      expect([step, before.applied, before.note]).toEqual([step, null, null]);
    }
    // a failure in the interval between the two renames, whatever its kind (here: the second rename's destination is a file)
    const own = buildData(join(root, "interval"));
    const error = thrown(() => restore({ from, dataDir: own.dataDir, mode: "host" }, { hook: (name: string) => { if (name === "restore:moved_aside") writeFileSync(own.runtimeDir, "x"); } }));
    expect([error.code, error.applied, error.note]).toEqual(["runtime_dir_appeared", "partial", PARTIAL_NOTE_APPEARED]);
    expect(error.pre_restore).not.toBeNull();
    expect(error.staging_left).not.toBeNull();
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
