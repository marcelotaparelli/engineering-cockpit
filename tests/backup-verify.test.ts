import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { backup, restore, verifyBackup } from "../src/backup.ts";
import { buildData, codeOf, dropRoot, removeInTest, makeDest, makeRoot, sha256, snapshotDir, type Built } from "./backup-support.ts";

/** ADR-0010 s9, cases 13-19: a damaged or tampered backup is refused by `verify` AND by `restore`, and `restore` leaves `<dataDir>` untouched. */
let root: string;
let source: Built;
let target: Built;
let dir: string; // the backup under test
let before: { runtime: Record<string, string>; entries: string[] };

beforeEach(() => {
  root = makeRoot();
  source = buildData(join(root, "source"));
  target = buildData(join(root, "target"));
  const created = backup({ dataDir: source.dataDir, mode: "host", dest: makeDest(root) });
  dir = created.path;
  before = { runtime: snapshotDir(target.runtimeDir), entries: readdirSync(target.dataDir).sort() };
});
afterEach(() => dropRoot(root));

/** `verify` and `restore` both refuse with `codes`; the restore target is byte for byte what it was and has no staging. */
function bothRefuse(codes: string[], path = dir): void {
  expect(codes).toContain(codeOf(() => verifyBackup(path)));
  expect(codes).toContain(codeOf(() => restore({ from: path, dataDir: target.dataDir, mode: "host" })));
  expect(snapshotDir(target.runtimeDir)).toEqual(before.runtime);
  expect(readdirSync(target.dataDir).sort()).toEqual(before.entries);
}
const manifestPath = () => join(dir, "manifest.json");
const readManifest = () => JSON.parse(readFileSync(manifestPath(), "utf8")) as Record<string, any>;
const writeManifest = (value: unknown) => writeFileSync(manifestPath(), typeof value === "string" ? value : JSON.stringify(value, null, 2));

describe("backup verification (ADR-0010 s9, cases 13-19)", () => {
  test("a good backup verifies (control)", () => {
    const report = verifyBackup(dir);
    expect(report.mode).toBe("host");
    expect(report.files.map(file => file.name)).toEqual(["runtime.sqlite", "grants.sqlite", "digest.key"]);
  });

  test("caso 13: one byte changed in the middle of runtime.sqlite -> manifest_mismatch", () => {
    const file = join(dir, "runtime.sqlite");
    const bytes = readFileSync(file);
    const middle = Math.floor(bytes.length / 2);
    bytes[middle] = bytes[middle]! ^ 0xff;
    writeFileSync(file, bytes);
    bothRefuse(["manifest_mismatch"]);
  });

  test("caso 14: corrupted database with SHA and size recomputed in the manifest -> integrity_check_failed (or count mismatch)", () => {
    const file = join(dir, "runtime.sqlite");
    const bytes = readFileSync(file);
    bytes.fill(0xab, 8192, 8192 + 8192); // two whole pages
    writeFileSync(file, bytes);
    const manifest = readManifest();
    const entry = manifest.files.find((item: { name: string }) => item.name === "runtime.sqlite");
    entry.bytes = statSync(file).size;
    entry.sha256 = sha256(file);
    writeManifest(manifest);
    bothRefuse(["integrity_check_failed", "manifest_mismatch"]);
  });

  test("caso 15: one table count altered in the manifest -> manifest_mismatch", () => {
    const manifest = readManifest();
    manifest.files[0].tables.runs += 1;
    writeManifest(manifest);
    bothRefuse(["manifest_mismatch"]);
  });

  test("caso 16: extra key, missing key, invalid JSON, or more than 1 MiB -> manifest_invalid", () => {
    const original = readFileSync(manifestPath(), "utf8");
    const variants: Record<string, () => unknown> = {
      "extra top-level key": () => ({ ...readManifest(), extra: 1 }),
      "missing top-level key": () => { const m = readManifest(); delete m.mode; return m; },
      "extra key in a file entry": () => { const m = readManifest(); m.files[0].extra = 1; return m; },
      "missing key in a file entry": () => { const m = readManifest(); delete m.files[0].copy_ms; return m; },
      "wrong format": () => ({ ...readManifest(), format: "cockpit-backup/2" }),
      "unknown file name": () => { const m = readManifest(); m.files[1].name = "other.sqlite"; return m; },
      "duplicate file name": () => { const m = readManifest(); m.files[1].name = "runtime.sqlite"; return m; },
      "invalid JSON": () => "{ not json",
      "larger than 1 MiB": () => `${original.trimEnd()}${" ".repeat(1024 * 1024)}\n`,
    };
    for (const [label, make] of Object.entries(variants)) {
      writeManifest(make());
      expect([label, codeOf(() => verifyBackup(dir))]).toEqual([label, "manifest_invalid"]);
      expect([label, codeOf(() => restore({ from: dir, dataDir: target.dataDir, mode: "host" }))]).toEqual([label, "manifest_invalid"]);
      writeManifest(original);
    }
    expect(snapshotDir(target.runtimeDir)).toEqual(before.runtime);
    expect(readdirSync(target.dataDir).sort()).toEqual(before.entries);
    expect(codeOf(() => verifyBackup(dir))).toBe("no_error");
  });

  test("caso 17: an extra file, or a file of the manifest missing -> manifest_mismatch", () => {
    const extra = join(dir, "extra.txt");
    writeFileSync(extra, "x", { mode: 0o600 });
    chmodSync(extra, 0o600);
    bothRefuse(["manifest_mismatch"]);
    removeInTest(extra);
    removeInTest(join(dir, "grants.sqlite"));
    bothRefuse(["manifest_mismatch"]);
  });

  test("caso 18: a .partial-* directory, or one without manifest.json -> backup_incomplete", () => {
    removeInTest(manifestPath());
    bothRefuse(["backup_incomplete"]);
    writeFileSync(manifestPath(), "{}", { mode: 0o600 });
    const partial = join(root, "dest", ".partial-cockpit-backup-host-20261117T000000Z");
    renameSync(dir, partial);
    bothRefuse(["backup_incomplete"], partial);
  });

  test("caso 19: a 0644 file, a 0755 directory, or a file with nlink 2 -> backup_unsafe", () => {
    chmodSync(join(dir, "runtime.sqlite"), 0o644);
    bothRefuse(["backup_unsafe"]);
    chmodSync(join(dir, "runtime.sqlite"), 0o600);
    chmodSync(dir, 0o755);
    bothRefuse(["backup_unsafe"]);
    chmodSync(dir, 0o700);
    mkdirSync(join(root, "elsewhere"));
    linkSync(join(dir, "grants.sqlite"), join(root, "elsewhere", "alias"));
    expect(statSync(join(dir, "grants.sqlite")).nlink).toBe(2);
    bothRefuse(["backup_unsafe"]);
  });
});
