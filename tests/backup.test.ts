import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { backup, restore, verifyBackup } from "../src/backup.ts";
import { procDatabaseHolders } from "../src/runtime-store.ts";
import {
  BACKUP_MODULE, buildData, codeOf, removeInTest, counts, dropRoot, holdOpen, leaveHotJournal, makeDest, makeRoot, sha256, snapshotDir, spawnReady, STORE_MODULE, thrown,
  TRY_RUNTIME_STORE, type Built,
} from "./backup-support.ts";

/** ADR-0010 s9: `backup` (cold) — cases 3, 4, 6, 8, 10, 12 (backup side), 20-25. */
let root: string;
let built: Built;
let dest: string;

beforeEach(() => { root = makeRoot(); built = buildData(root); dest = makeDest(root); });
afterEach(() => dropRoot(root));

const run = () => backup({ dataDir: built.dataDir, mode: "host", dest });

describe("backup (ADR-0010 s9)", () => {
  test("caso 3: the source is not altered (SHA-256 of every file equal before and after, no new entry)", () => {
    const before = snapshotDir(built.runtimeDir);
    const names = readdirSync(built.runtimeDir).sort();
    run();
    expect(snapshotDir(built.runtimeDir)).toEqual(before);
    expect(readdirSync(built.runtimeDir).sort()).toEqual(names);
  });

  test("caso 4: manifest with exact keys, matching sha256/bytes, identity, user_version and counts equal to the source", () => {
    const report = run();
    const manifest = JSON.parse(readFileSync(join(report.path, "manifest.json"), "utf8"));
    expect(Object.keys(manifest)).toEqual(["format", "created_at", "mode", "source_data_dir", "sqlite_version", "files"]);
    expect(manifest.format).toBe("cockpit-backup/1");
    expect(manifest.mode).toBe("host");
    expect(manifest.source_data_dir).toBe(built.dataDir);
    expect(manifest.files.map((file: { name: string }) => file.name)).toEqual(["runtime.sqlite", "grants.sqlite", "digest.key"]);
    const [runtime, grants, key] = manifest.files;
    expect(Object.keys(runtime)).toEqual(["name", "kind", "bytes", "sha256", "application_id", "user_version", "copy_ms", "tables"]);
    expect(Object.keys(key)).toEqual(["name", "kind", "bytes", "sha256"]);
    for (const file of manifest.files) {
      expect(file.sha256).toBe(sha256(join(report.path, file.name)));
      expect(file.bytes).toBe(statSync(join(report.path, file.name)).size);
    }
    expect([runtime.application_id, runtime.user_version]).toEqual([0x4352544d, 6]);
    expect([grants.application_id, grants.user_version]).toEqual([0x43475254, 1]);
    expect(key.bytes).toBe(32);
    expect(runtime.tables).toEqual(counts(join(built.runtimeDir, "runtime.sqlite")));
    expect(grants.tables).toEqual(counts(join(built.runtimeDir, "grants.sqlite")));
    expect(Object.keys(runtime.tables)).toEqual([...Object.keys(runtime.tables)].sort());
  });

  test("caso 6 (A5): without grants.sqlite and digest.key backup AND restore work; the manifest lists only runtime.sqlite", () => {
    dropRoot(root);
    root = makeRoot();
    built = buildData(root, { grants: false, key: false });
    dest = makeDest(root);
    const report = run();
    expect(report.files.map(file => file.name)).toEqual(["runtime.sqlite"]);
    expect(readdirSync(report.path).sort()).toEqual(["manifest.json", "runtime.sqlite"]);
    const fresh = join(root, "restored");
    mkdirSync(fresh, { mode: 0o700 });
    const restored = restore({ from: report.path, dataDir: fresh, mode: "host" });
    expect(restored.files.map(file => file.name)).toEqual(["runtime.sqlite"]);
    expect(readdirSync(join(fresh, "runtime-host"))).toEqual(["runtime.sqlite"]);
    expect(counts(join(fresh, "runtime-host", "runtime.sqlite"))).toEqual(counts(join(built.runtimeDir, "runtime.sqlite")));
  });

  test("caso 8: a live process holding runtime.sqlite -> service_running, nothing created in <dest>", async () => {
    const holder = await holdOpen(join(built.runtimeDir, "runtime.sqlite"));
    try {
      expect(codeOf(run)).toBe("service_running");
      expect(readdirSync(dest)).toEqual([]);
    } finally { await holder.killAndReap(); }
    expect(codeOf(run)).toBe("no_error"); // the very same call works once the holder is gone
  });

  test("A3: a live process holding only grants.sqlite -> service_running in backup, nothing created in <dest>", async () => {
    const holder = await holdOpen(join(built.runtimeDir, "grants.sqlite"));
    try {
      expect(codeOf(run)).toBe("service_running");
      expect(readdirSync(dest)).toEqual([]);
    } finally { await holder.killAndReap(); }
  });

  test("caso 10: a probe that cannot tell (null) -> ownership_not_verifiable, nothing created in <dest>", () => {
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest }, { holders: () => null }))).toBe("ownership_not_verifiable");
    expect(readdirSync(dest)).toEqual([]);
  });

  test("caso 12 (backup side): the fence — a Cockpit starting during the copy refuses with runtime_database_in_use", () => {
    let seen = "";
    backup({ dataDir: built.dataDir, mode: "host", dest }, {
      hook: step => {
        if (step !== "backup:copied:runtime.sqlite") return;
        const child = Bun.spawnSync([process.execPath, "--no-env-file", "-e", TRY_RUNTIME_STORE], {
          env: { ...process.env, DB_PATH: join(built.runtimeDir, "runtime.sqlite"), STORE_MODULE }, stdout: "pipe", stderr: "pipe",
        });
        seen = child.stdout.toString().trim();
      },
    });
    expect(seen).toBe("runtime_database_in_use");
  });

  test("caso 12 (backup side, A1): the fence alone — a Cockpit starting right after the partial directory is created (before any copy) refuses", () => {
    let seen = "";
    backup({ dataDir: built.dataDir, mode: "host", dest }, {
      hook: step => {
        if (step !== "backup:partial_created") return;
        const child = Bun.spawnSync([process.execPath, "--no-env-file", "-e", TRY_RUNTIME_STORE], {
          env: { ...process.env, DB_PATH: join(built.runtimeDir, "runtime.sqlite"), STORE_MODULE }, stdout: "pipe", stderr: "pipe",
        });
        seen = child.stdout.toString().trim();
      },
    });
    expect(seen).toBe("runtime_database_in_use");
  });

  test("A1: after backup() returns, the still-living process holds no descriptor on any source database", async () => {
    const alive = await spawnReady(`
      const { backup } = require(process.env.BACKUP_MODULE);
      backup({ dataDir: process.env.DATA_DIR, mode: "host", dest: process.env.DEST });
      console.log("ready");
      setInterval(() => {}, 1000);
    `, { BACKUP_MODULE, DATA_DIR: built.dataDir, DEST: dest });
    try {
      for (const name of ["runtime.sqlite", "grants.sqlite"]) {
        expect([name, procDatabaseHolders(join(built.runtimeDir, name))]).toEqual([name, []]);
      }
    } finally { await alive.killAndReap(); }
  });

  test("caso 20: grants.sqlite with another application_id -> unexpected_application_id, the .partial-* is reported", () => {
    const db = new Database(join(built.runtimeDir, "grants.sqlite"));
    db.exec("PRAGMA application_id=1234");
    db.close();
    const error = thrown(run);
    expect(error.code).toBe("unexpected_application_id");
    expect(error.partial_left).not.toBeNull();
    expect(error.partial_left!.startsWith(join(dest, ".partial-cockpit-backup-host-"))).toBe(true);
    expect(existsSync(error.partial_left!)).toBe(true);
    expect(readdirSync(dest)).toEqual([error.partial_left!.slice(dest.length + 1)]); // only the leftover; no finished backup
  });

  test("caso 21: a hot journal in the source (writer killed with SIGKILL) -> source_hot_journal, source and journal byte for byte equal", async () => {
    const database = join(built.runtimeDir, "runtime.sqlite");
    const writer = await leaveHotJournal(database);
    await writer.killAndReap();
    expect(existsSync(`${database}-journal`)).toBe(true);
    const before = { db: sha256(database), journal: sha256(`${database}-journal`) };
    expect(codeOf(run)).toBe("source_hot_journal");
    expect({ db: sha256(database), journal: sha256(`${database}-journal`) }).toEqual(before);
    expect(readdirSync(built.runtimeDir).sort()).toEqual(["digest.key", "grants.sqlite", "runtime.sqlite", "runtime.sqlite-journal"]);
  });

  test("caso 22: <dest> inside a Git tree (.git directory two levels up, or a .git file) -> destination_in_git_tree; outside -> accepted", () => {
    const repo = join(root, "repo");
    mkdirSync(join(repo, ".git"), { recursive: true });
    const deep = join(repo, "a", "b");
    mkdirSync(deep, { recursive: true, mode: 0o700 });
    chmodSync(deep, 0o700);
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest: deep }))).toBe("destination_in_git_tree");
    const worktree = join(root, "worktree");
    mkdirSync(join(worktree, "sub"), { recursive: true, mode: 0o700 });
    chmodSync(join(worktree, "sub"), 0o700);
    writeFileSync(join(worktree, ".git"), "gitdir: /nowhere\n");
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest: join(worktree, "sub") }))).toBe("destination_in_git_tree");
    expect(codeOf(run)).toBe("no_error");
  });

  test("caso 23: symlink component, group-writable <dest>, overlap both ways, relative path and '..' are refused", () => {
    symlinkSync(dest, join(root, "link"));
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest: join(root, "link") }))).toBe("symlink_path_denied");
    symlinkSync(built.dataDir, join(root, "datalink"));
    expect(codeOf(() => backup({ dataDir: join(root, "datalink"), mode: "host", dest }))).toBe("symlink_path_denied");
    chmodSync(dest, 0o770);
    expect(codeOf(run)).toBe("destination_unsafe");
    chmodSync(dest, 0o700);
    const inside = join(built.dataDir, "inside");
    mkdirSync(inside, { mode: 0o700 });
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest: inside }))).toBe("destination_overlaps_source");
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest: root }))).toBe("destination_overlaps_source");
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest: "relative/dest" }))).toBe("path_invalid");
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest: `${dest}/../dest` }))).toBe("path_invalid");
    expect(codeOf(() => backup({ dataDir: "data", mode: "host", dest }))).toBe("path_invalid");
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "other" as never, dest }))).toBe("usage_invalid");
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest: join(root, "missing") }))).toBe("destination_unsafe");
    expect(readdirSync(dest)).toEqual([]);
  });

  test("caso 24: an unknown entry, an uncovered registry.sqlite, and a synthetic vm-audit.sqlite that enters the manifest", () => {
    writeFileSync(join(built.runtimeDir, "junk.txt"), "x", { mode: 0o600 });
    const unknown = thrown(run);
    expect([unknown.code, unknown.detail]).toEqual(["unknown_entry", "junk.txt"]);
    removeInTest(join(built.runtimeDir, "junk.txt"));

    const registry = join(built.dataDir, "auth-profiles-host");
    mkdirSync(registry, { mode: 0o700 });
    writeFileSync(join(registry, "registry.sqlite"), "", { mode: 0o600 });
    expect(codeOf(run)).toBe("uncovered_database");
    removeInTest(join(registry, "registry.sqlite"));

    for (const [name, id] of [["vm-audit.sqlite", 0x43564d41], ["autopilot.sqlite", 0x4341504c]] as const) {
      const db = new Database(join(built.runtimeDir, name));
      db.exec(`PRAGMA application_id=${id}; PRAGMA user_version=1; CREATE TABLE events (id INTEGER PRIMARY KEY, note TEXT); INSERT INTO events(note) VALUES ('a'), ('b');`);
      db.close();
      chmodSync(join(built.runtimeDir, name), 0o600);
    }
    const report = run();
    expect(report.files.map(file => file.name)).toEqual(["runtime.sqlite", "grants.sqlite", "vm-audit.sqlite", "autopilot.sqlite", "digest.key"]);
    const manifest = JSON.parse(readFileSync(join(report.path, "manifest.json"), "utf8"));
    const audit = manifest.files.find((file: { name: string }) => file.name === "vm-audit.sqlite");
    expect([audit.application_id, audit.tables]).toEqual([0x43564d41, { events: 2 }]);
  });

  test("caso 25: runtime-<mode>/ with mode 0755 -> runtime_dir_unsafe; runtime.sqlite missing -> runtime_database_missing", () => {
    chmodSync(built.runtimeDir, 0o755);
    expect(codeOf(run)).toBe("runtime_dir_unsafe");
    chmodSync(built.runtimeDir, 0o700);
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "mock", dest }))).toBe("runtime_dir_unsafe"); // no runtime-mock at all
    removeInTest(join(built.runtimeDir, "runtime.sqlite"));
    expect(codeOf(run)).toBe("runtime_database_missing");
    expect(readdirSync(dest)).toEqual([]);
  });

  test("extras: sidecars of a listed database are tolerated and never copied; an existing name is never overwritten", () => {
    writeFileSync(join(built.runtimeDir, "runtime.sqlite-journal"), "", { mode: 0o600 }); // empty: not a hot journal
    chmodSync(join(built.runtimeDir, "runtime.sqlite-journal"), 0o600);
    const fixed = () => new Date("2026-11-17T12:00:00.123Z");
    const report = backup({ dataDir: built.dataDir, mode: "host", dest }, { now: fixed });
    expect(report.path).toBe(join(dest, "cockpit-backup-host-20261117T120000Z"));
    expect(readdirSync(report.path).sort()).toEqual(["digest.key", "grants.sqlite", "manifest.json", "runtime.sqlite"]);
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest }, { now: fixed }))).toBe("destination_exists");
    mkdirSync(join(dest, ".partial-cockpit-backup-host-20261117T130000Z"), { mode: 0o700 });
    expect(codeOf(() => backup({ dataDir: built.dataDir, mode: "host", dest }, { now: () => new Date("2026-11-17T13:00:00Z") }))).toBe("destination_exists");
    expect(statSync(report.path).mode & 0o777).toBe(0o700);
  });

  test("A8: a failure after the rename (flush or hook) still returns the report, marked durability_unconfirmed; the backup verifies", () => {
    const report = backup({ dataDir: built.dataDir, mode: "host", dest }, { hook: step => { if (step === "backup:renamed") throw new Error("flush failed"); } });
    expect(report.durability_unconfirmed).toBe(true);
    expect(report.partial_left).toBeNull();
    expect(readdirSync(dest)).toEqual([report.path.slice(dest.length + 1)]);
    expect(codeOf(() => verifyBackup(report.path))).toBe("no_error");
  });

  test("2a: the final backup name appearing after the early check (empty dir, non-empty dir, file) -> destination_exists, nothing replaced or lost, the partial is kept", () => {
    const kinds: [string, (path: string) => void][] = [
      ["an empty directory", path => mkdirSync(path, { mode: 0o700 })],
      ["a non-empty directory", path => { mkdirSync(path, { mode: 0o700 }); writeFileSync(join(path, "keep"), "precious"); }],
      ["a file", path => writeFileSync(path, "precious")],
    ];
    kinds.forEach(([label, make], index) => {
      const own = makeDest(root, `own${index}`);
      const taken = join(own, "cockpit-backup-host-20261117T120000Z");
      const error = thrown(() => backup({ dataDir: built.dataDir, mode: "host", dest: own }, {
        now: () => new Date("2026-11-17T12:00:00Z"), hook: step => { if (step === "backup:partial_created") make(taken); },
      }));
      expect([label, error.code]).toEqual([label, "destination_exists"]);
      expect(error.partial_left).not.toBeNull();
      if (label === "a file") expect(readFileSync(taken, "utf8")).toBe("precious");
      else if (label === "a non-empty directory") expect(readFileSync(join(taken, "keep"), "utf8")).toBe("precious");
      else expect(readdirSync(taken)).toEqual([]);
    });
  });
});
