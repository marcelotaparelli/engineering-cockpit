import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, constants, copyFileSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync,
  readSync, renameSync, writeSync,
} from "node:fs";
import type { Stats } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { SafeError, safeCode } from "./model.ts";
import { assertNoSymlinks } from "./paths.ts";
import { procDatabaseHolders, type DatabaseHolders } from "./runtime-store.ts";

/**
 * ADR-0010 — cold backup and restore of the Cockpit's SQLite databases. Everything is synchronous. This module never removes
 * anything: leftovers of an interrupted run are reported, not cleaned (ADR s4).
 */
export type Mode = "host" | "mock";

export interface BackupDeps {
  /** Holder probe (default: `procDatabaseHolders`, the check that keeps two Cockpits off one database). */
  holders?: DatabaseHolders;
  now?: () => Date;
  /** Tests only: a failure or a pause injected at a named point. */
  hook?: (step: string) => void;
}

const FORMAT = "cockpit-backup/1";
const MANIFEST = "manifest.json";
const MANIFEST_MAX_BYTES = 1024 * 1024;
const KEY_BYTES = 32;

interface Entry { name: string; kind: "sqlite" | "opaque"; applicationId: number | null; required: boolean }
/** The closed list of `runtime-<mode>/` (copy order and manifest order). */
const ENTRIES: readonly Entry[] = [
  { name: "runtime.sqlite", kind: "sqlite", applicationId: 0x4352544d, required: true },
  { name: "grants.sqlite", kind: "sqlite", applicationId: 0x43475254, required: false },
  { name: "vm-audit.sqlite", kind: "sqlite", applicationId: 0x43564d41, required: false },
  { name: "autopilot.sqlite", kind: "sqlite", applicationId: 0x4341504c, required: false },
  { name: "digest.key", kind: "opaque", applicationId: null, required: false },
];
const SIDECARS = ["-journal", "-wal", "-shm"];

export interface ManifestSqliteFile {
  name: string; kind: "sqlite"; bytes: number; sha256: string; application_id: number; user_version: number; copy_ms: number;
  tables: Record<string, number>;
}
export interface ManifestOpaqueFile { name: string; kind: "opaque"; bytes: number; sha256: string }
export type ManifestFile = ManifestSqliteFile | ManifestOpaqueFile;
export interface Manifest {
  format: string; created_at: string; mode: Mode; source_data_dir: string; sqlite_version: string; files: ManifestFile[];
}

export interface BackupReport {
  path: string; mode: Mode; files: { name: string; bytes: number; user_version: number | null; copy_ms: number | null }[];
  partial_left: string | null;
  /** The backup was published but the final flush failed: it exists, and may not survive a crash. The CLI exits 1. */
  durability_unconfirmed?: true; applied?: true; note?: string;
}
export interface VerifyReport {
  path: string; mode: Mode; created_at: string; source_data_dir: string; sqlite_version: string;
  files: { name: string; kind: "sqlite" | "opaque"; bytes: number; user_version: number | null }[];
}
export interface RestoreReport {
  from: string; data_dir: string; mode: Mode; pre_restore: string | null; files: { name: string; user_version: number | null }[];
  staging_left: string | null;
  /** The swap happened but the final flush failed. The CLI exits 1. */
  durability_unconfirmed?: true; applied?: true; note?: string;
}

/** Fields of a report whose operation WAS applied but whose final flush failed: never to be read as "nothing happened". */
export const UNCONFIRMED_NOTE = "the change is in place; durability was not confirmed; do not retry, verify";
const UNCONFIRMED = { durability_unconfirmed: true as const, applied: true as const, note: UNCONFIRMED_NOTE };

/** A refusal or failure: a `SafeError` that also says what was left on disk (names and paths only, never content). */
export class BackupError extends SafeError {
  detail: string | null = null;
  partial_left: string | null = null;
  staging_left: string | null = null;
  pre_restore: string | null = null;
  /** "partial": the first rename of a restore happened and the second did not; `note` says what state that leaves. */
  applied: "partial" | null = null;
  note: string | null = null;
  constructor(code: string, detail?: string) { super(code); if (detail !== undefined) this.detail = detail; }
}
function refuse(code: string, detail?: string): BackupError { return new BackupError(code, detail); }

/** Fixed notes of a restore that failed BETWEEN its two renames (the current directory was already moved aside). */
export const PARTIAL_NOTE_MISSING = "the current runtime directory was moved to pre_restore and runtime-<mode> does not exist now; nothing was lost; the next step is in the runbook table of interrupted restores, row moved_aside";
export const PARTIAL_NOTE_APPEARED = "the current runtime directory was moved to pre_restore; runtime-<mode> exists now but was created by another process, not by this restore; the staging is kept; nothing was lost; the next step is in the runbook table of interrupted restores, row runtime_dir_appeared";

interface Context { partial: string | null; staging: string | null; preRestore: string | null; runtimeDir: string | null }
const newContext = (): Context => ({ partial: null, staging: null, preRestore: null, runtimeDir: null });
function asRefusal(error: unknown, ctx: Context): BackupError {
  const out = error instanceof BackupError ? error : new BackupError(safeCode(error));
  out.partial_left = ctx.partial;
  out.staging_left = ctx.staging;
  out.pre_restore = ctx.preRestore;
  if (ctx.preRestore !== null && ctx.runtimeDir !== null) { // a rename already happened: a failure must never read as "nothing changed"
    let exists = false;
    try { exists = lstatOrNull(ctx.runtimeDir) !== null; } catch { exists = false; }
    out.applied = "partial";
    out.note = exists ? PARTIAL_NOTE_APPEARED : PARTIAL_NOTE_MISSING;
  }
  return out;
}

const uid = (): number | undefined => process.getuid?.();
function isMissing(error: unknown): boolean { return error instanceof Error && "code" in error && error.code === "ENOENT"; }
function errorCode(error: unknown): string | undefined { return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined; }
function lstatOrNull(path: string): Stats | null {
  try { return lstatSync(path); } catch (error) { if (isMissing(error)) return null; throw error; }
}
function inside(path: string, base: string): boolean { return path === base || path.startsWith(base.endsWith("/") ? base : `${base}/`); }
function overlaps(a: string, b: string): boolean { return inside(a, b) || inside(b, a); }

function cleanPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.includes("\0") || !isAbsolute(value) || value.split("/").includes("..")) throw refuse("path_invalid");
  const resolved = resolve(value);
  assertNoSymlinks(resolved);
  return resolved;
}
function parseMode(value: unknown): Mode {
  if (value !== "host" && value !== "mock") throw refuse("usage_invalid");
  return value;
}
function stampOf(now: Date): string { return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z"); }

function fsyncPath(path: string): void {
  const fd = openSync(path, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}
/** Creates a new private file (never overwrites), flushed to disk. */
function writeNew(path: string, data: Uint8Array): void {
  const fd = openSync(path, "wx", 0o600);
  try { writeSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
  chmodSync(path, 0o600);
}
function hashFile(path: string): { bytes: number; sha256: string } {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const hash = createHash("sha256");
    const chunk = Buffer.allocUnsafe(1 << 20);
    let bytes = 0;
    for (;;) {
      const n = readSync(fd, chunk, 0, chunk.length, null);
      if (n === 0) break;
      hash.update(chunk.subarray(0, n));
      bytes += n;
    }
    return { bytes, sha256: hash.digest("hex") };
  } finally { closeSync(fd); }
}

/** The descriptor-fence (ADR s3): a Cockpit that starts while it is open sees it and refuses with `runtime_database_in_use`. */
function openFence(path: string): number { return openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW); }
function probe(path: string, holders: DatabaseHolders): void {
  const found = holders(path);
  if (found === null) throw refuse("ownership_not_verifiable");
  if (found.length > 0) throw refuse("service_running");
}
function closeAll(fds: number[]): void {
  for (const fd of fds) { try { closeSync(fd); } catch { /* already closed */ } }
}

// ---------------------------------------------------------------------------------------------------------------------
// SQLite helpers

interface Inspection { applicationId: number; userVersion: number; tables: Record<string, number>; sqliteVersion: string }
/** Opens `path` read-only and reads identity, integrity and per-table row counts. Any SQLite failure is `integrity_check_failed`. */
function inspectSqlite(path: string, expectedApplicationId: number): Inspection {
  let db: Database | null = null;
  try {
    db = new Database(path, { readonly: true, strict: true });
    const applicationId = (db.query("PRAGMA application_id").get() as { application_id: number }).application_id;
    if (applicationId !== expectedApplicationId) throw refuse("unexpected_application_id");
    const userVersion = (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
    const integrity = db.query("PRAGMA integrity_check").all() as Record<string, unknown>[];
    const verdict = integrity.length === 1 && integrity[0] ? Object.values(integrity[0])[0] : null;
    if (verdict !== "ok") throw refuse("integrity_check_failed");
    const names = (db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name").all() as { name: string }[]).map(row => row.name).sort();
    const tables: Record<string, number> = {};
    for (const name of names) tables[name] = (db.query(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get() as { n: number }).n;
    const sqliteVersion = (db.query("SELECT sqlite_version() AS v").get() as { v: string }).v;
    return { applicationId, userVersion, tables, sqliteVersion };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw refuse("integrity_check_failed");
  } finally { db?.close(); }
}

function isHotJournal(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return errorCode(error) === "SQLITE_READONLY_ROLLBACK" || ("errno" in error && error.errno === 776);
}
function isNotDatabase(error: unknown): boolean {
  const code = errorCode(error);
  return code === "SQLITE_NOTADB" || code === "SQLITE_CORRUPT";
}

/** `VACUUM INTO` from a read-only connection: a consistent snapshot; the source is never written. */
function copyDatabase(source: string, destination: string): void {
  let db: Database | null = null;
  try {
    db = new Database(source, { readonly: true, strict: true });
    db.exec("PRAGMA busy_timeout=5000");
    db.run("VACUUM INTO ?", [destination]); // a statement never finalized would keep the source open after `close()`
  } catch (error) {
    if (isHotJournal(error)) throw refuse("source_hot_journal");
    if (isNotDatabase(error)) throw refuse("integrity_check_failed");
    throw error;
  } finally { db?.close(); }
}

// ---------------------------------------------------------------------------------------------------------------------
// Manifest

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...keys].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isInt = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);

/** Reads and validates `manifest.json` of `dir` (ADR s5.1). Every problem is `manifest_invalid`. */
function readManifest(dir: string): Manifest {
  const path = join(dir, MANIFEST);
  const info = lstatOrNull(path);
  if (!info || !info.isFile() || info.size > MANIFEST_MAX_BYTES) throw refuse("manifest_invalid");
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(path, "utf8")); } catch { throw refuse("manifest_invalid"); }
  const bad = () => refuse("manifest_invalid");
  if (!isRecord(raw) || !exactKeys(raw, ["format", "created_at", "mode", "source_data_dir", "sqlite_version", "files"])) throw bad();
  if (raw.format !== FORMAT) throw bad();
  if (raw.mode !== "host" && raw.mode !== "mock") throw bad();
  if (typeof raw.created_at !== "string" || typeof raw.source_data_dir !== "string" || typeof raw.sqlite_version !== "string") throw bad();
  if (!Array.isArray(raw.files) || raw.files.length === 0 || raw.files.length > ENTRIES.length) throw bad();
  const seen = new Set<string>();
  const files: ManifestFile[] = [];
  for (const item of raw.files as unknown[]) {
    if (!isRecord(item) || typeof item.name !== "string") throw bad();
    const entry = ENTRIES.find(candidate => candidate.name === item.name);
    if (!entry || seen.has(entry.name) || item.kind !== entry.kind) throw bad();
    seen.add(entry.name);
    if (entry.kind === "opaque") {
      if (!exactKeys(item, ["name", "kind", "bytes", "sha256"]) || item.bytes !== KEY_BYTES || typeof item.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(item.sha256)) throw bad();
      files.push({ name: entry.name, kind: "opaque", bytes: item.bytes, sha256: item.sha256 });
      continue;
    }
    if (!exactKeys(item, ["name", "kind", "bytes", "sha256", "application_id", "user_version", "copy_ms", "tables"]) || !isCount(item.bytes) ||
      typeof item.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(item.sha256) || !isInt(item.application_id) || !isInt(item.user_version) ||
      !isCount(item.copy_ms) || !isRecord(item.tables) || !Object.values(item.tables).every(isCount)) throw bad();
    files.push({ name: entry.name, kind: "sqlite", bytes: item.bytes, sha256: item.sha256, application_id: item.application_id,
      user_version: item.user_version, copy_ms: item.copy_ms, tables: item.tables as Record<string, number> });
  }
  if (!seen.has("runtime.sqlite")) throw bad();
  return { format: FORMAT, created_at: raw.created_at, mode: raw.mode, source_data_dir: raw.source_data_dir, sqlite_version: raw.sqlite_version, files };
}

/** ADR s6.1 steps 3-4: the entries of `dir` are exactly the manifest's, and every file matches it. */
function checkContents(dir: string, manifest: Manifest, withManifestFile: boolean): Inspection[] {
  const wanted = manifest.files.map(file => file.name);
  if (withManifestFile) wanted.push(MANIFEST);
  const actual = readdirSync(dir).sort();
  wanted.sort();
  if (actual.length !== wanted.length || actual.some((name, index) => name !== wanted[index])) throw refuse("manifest_mismatch");
  const inspected: Inspection[] = [];
  for (const file of manifest.files) {
    const path = join(dir, file.name);
    const { bytes, sha256 } = hashFile(path);
    if (bytes !== file.bytes || sha256 !== file.sha256) throw refuse("manifest_mismatch");
    if (file.kind === "opaque") continue;
    const entry = ENTRIES.find(candidate => candidate.name === file.name)!;
    const found = inspectSqlite(path, entry.applicationId!);
    if (found.applicationId !== file.application_id || found.userVersion !== file.user_version) throw refuse("manifest_mismatch");
    const names = Object.keys(found.tables).sort();
    const listed = Object.keys(file.tables).sort();
    if (names.length !== listed.length || names.some((name, index) => name !== listed[index] || found.tables[name] !== file.tables[name])) throw refuse("manifest_mismatch");
    inspected.push(found);
  }
  return inspected;
}

/** ADR s6.1 steps 1-4 on a finished backup directory (or, with `partial`, steps 2-4 on the directory being written). */
function verifyDirectory(dir: string, partial: boolean): Manifest {
  const base = dir.slice(dir.lastIndexOf("/") + 1);
  const root = lstatOrNull(dir);
  if (!partial && (base.startsWith(".partial-") || !root || !root.isDirectory() || !lstatOrNull(join(dir, MANIFEST)))) throw refuse("backup_incomplete");
  if (!root || !root.isDirectory()) throw refuse("backup_incomplete");
  const owner = uid();
  if ((owner !== undefined && root.uid !== owner) || (root.mode & 0o077) !== 0) throw refuse("backup_unsafe");
  for (const name of readdirSync(dir)) {
    const info = lstatSync(join(dir, name));
    if (!info.isFile() || info.nlink !== 1 || (owner !== undefined && info.uid !== owner) || (info.mode & 0o077) !== 0) throw refuse("backup_unsafe");
  }
  const manifest = readManifest(dir);
  checkContents(dir, manifest, true);
  return manifest;
}

function describe(manifest: Manifest): VerifyReport["files"] {
  return manifest.files.map(file => ({ name: file.name, kind: file.kind, bytes: file.bytes, user_version: file.kind === "sqlite" ? file.user_version : null }));
}

export function verifyBackup(dir: string, _deps: BackupDeps = {}): VerifyReport {
  const ctx: Context = newContext();
  try {
    const path = cleanPath(dir);
    const manifest = verifyDirectory(path, false);
    return { path, mode: manifest.mode, created_at: manifest.created_at, source_data_dir: manifest.source_data_dir, sqlite_version: manifest.sqlite_version, files: describe(manifest) };
  } catch (error) { throw asRefusal(error, ctx); }
}

// ---------------------------------------------------------------------------------------------------------------------
// backup

/** ADR s5 step 3 (directory part), shared with `restore`: owner and mode of `<dataDir>/runtime-<mode>`. */
function checkRuntimeDirectory(info: Stats): void {
  if (!info.isDirectory()) throw refuse("runtime_dir_unsafe");
  const owner = uid();
  if (owner !== undefined && info.uid !== owner) throw refuse("ownership_mismatch");
  if ((info.mode & 0o077) !== 0) throw refuse("runtime_dir_unsafe");
}

export function backup(o: { dataDir: string; mode: Mode; dest: string }, deps: BackupDeps = {}): BackupReport {
  const ctx: Context = newContext();
  const fences: number[] = [];
  try { return runBackup(o, deps, ctx, fences); }
  catch (error) { throw asRefusal(error, ctx); }
  finally { closeAll(fences); }
}

function runBackup(o: { dataDir: string; mode: Mode; dest: string }, deps: BackupDeps, ctx: Context, fences: number[]): BackupReport {
  const hook = deps.hook ?? (() => {});
  const holders = deps.holders ?? procDatabaseHolders;
  const now = deps.now ?? (() => new Date());
  const owner = uid();

  // 1. arguments
  const mode = parseMode(o.mode);
  const dataDir = cleanPath(o.dataDir);
  const dest = cleanPath(o.dest);

  // 2. destination
  const destInfo = lstatOrNull(dest);
  if (!destInfo || !destInfo.isDirectory() || (owner !== undefined && destInfo.uid !== owner) || (destInfo.mode & 0o022) !== 0) throw refuse("destination_unsafe");
  for (let current = dest; ; current = resolve(current, "..")) {
    if (lstatOrNull(join(current, ".git"))) throw refuse("destination_in_git_tree");
    if (current === "/") break;
  }
  if (overlaps(dest, dataDir)) throw refuse("destination_overlaps_source");

  // 3. the runtime directory and its entries
  const runtimeDir = join(dataDir, `runtime-${mode}`);
  const dirInfo = lstatOrNull(runtimeDir);
  if (!dirInfo) throw refuse("runtime_dir_unsafe");
  checkRuntimeDirectory(dirInfo);
  const names = readdirSync(runtimeDir).sort();
  const databases = ENTRIES.filter(entry => entry.kind === "sqlite").map(entry => entry.name);
  for (const name of names) {
    const known = ENTRIES.some(entry => entry.name === name) || databases.some(db => SIDECARS.some(suffix => name === db + suffix));
    if (!known) throw refuse("unknown_entry", name);
    const info = lstatSync(join(runtimeDir, name));
    if (!info.isFile() || info.nlink !== 1 || (owner !== undefined && info.uid !== owner)) throw refuse("runtime_dir_unsafe");
  }
  if (lstatOrNull(join(dataDir, `auth-profiles-${mode}`, "registry.sqlite"))) throw refuse("uncovered_database");
  if (!names.includes("runtime.sqlite")) throw refuse("runtime_database_missing");
  const present = ENTRIES.filter(entry => names.includes(entry.name));

  // 4. fence, then probe: every database of the closed list that is present, runtime.sqlite first
  for (const entry of present) {
    if (entry.kind !== "sqlite") continue;
    const guarded = join(runtimeDir, entry.name);
    fences.push(openFence(guarded));
    probe(guarded, holders);
  }

  // 5. partial directory
  const stamp = stampOf(now());
  const finalPath = join(dest, `cockpit-backup-${mode}-${stamp}`);
  const partial = join(dest, `.partial-cockpit-backup-${mode}-${stamp}`);
  if (lstatOrNull(finalPath)) throw refuse("destination_exists");
  try { mkdirSync(partial, 0o700); }
  catch (error) { throw errorCode(error) === "EEXIST" ? refuse("destination_exists") : error; }
  ctx.partial = partial;
  chmodSync(partial, 0o700);
  hook("backup:partial_created");

  // 6-7. copies
  const files: ManifestFile[] = [];
  let sqliteVersion = "";
  for (const entry of present) {
    const target = join(partial, entry.name);
    if (entry.kind === "sqlite") {
      const started = performance.now();
      copyDatabase(join(runtimeDir, entry.name), target);
      const copyMs = Math.round(performance.now() - started);
      const found = inspectSqlite(target, entry.applicationId!);
      chmodSync(target, 0o600);
      fsyncPath(target);
      const { bytes, sha256 } = hashFile(target);
      sqliteVersion = found.sqliteVersion;
      files.push({ name: entry.name, kind: "sqlite", bytes, sha256, application_id: found.applicationId, user_version: found.userVersion, copy_ms: copyMs, tables: found.tables });
      hook(`backup:copied:${entry.name}`);
    } else {
      const secret = readKey(join(runtimeDir, entry.name), owner);
      try {
        writeNew(target, secret);
        files.push({ name: entry.name, kind: "opaque", bytes: secret.length, sha256: createHash("sha256").update(secret).digest("hex") });
      } finally { secret.fill(0); }
    }
  }

  // 8. manifest
  const manifest: Manifest = { format: FORMAT, created_at: now().toISOString(), mode, source_data_dir: dataDir, sqlite_version: sqliteVersion, files };
  writeNew(join(partial, MANIFEST), Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8"));
  fsyncPath(partial);

  // 9. the same verification `verify` runs
  verifyDirectory(partial, true);

  // 10. publish: a directory without the `.partial-` prefix is always a verified backup
  if (lstatOrNull(finalPath)) throw refuse("destination_exists");
  renameSync(partial, finalPath);
  ctx.partial = null;
  // Past this point the backup exists. A failure of the flush (or of the hook) must not read as "nothing happened".
  let durabilityUnconfirmed = false;
  try { fsyncPath(dest); hook("backup:renamed"); } catch { durabilityUnconfirmed = true; }
  return {
    path: finalPath, mode,
    files: files.map(file => ({ name: file.name, bytes: file.bytes, user_version: file.kind === "sqlite" ? file.user_version : null, copy_ms: file.kind === "sqlite" ? file.copy_ms : null })),
    partial_left: null,
    ...(durabilityUnconfirmed ? UNCONFIRMED : {}),
  };
}

/** ADR s5 step 7: the rules of `loadDigestKey` (`src/execution.ts`), on the descriptor actually read. The caller zeroes the buffer. */
function readKey(path: string, owner: number | undefined): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || (owner !== undefined && info.uid !== owner) || (info.mode & 0o077) !== 0 || info.size !== KEY_BYTES) throw refuse("runtime_dir_unsafe");
    const secret = Buffer.alloc(KEY_BYTES);
    let read = 0;
    while (read < KEY_BYTES) {
      const n = readSync(fd, secret, read, KEY_BYTES - read, null);
      if (n === 0) break;
      read += n;
    }
    if (read !== KEY_BYTES) { secret.fill(0); throw refuse("runtime_dir_unsafe"); }
    return secret;
  } finally { closeSync(fd); }
}

// ---------------------------------------------------------------------------------------------------------------------
// restore

export function restore(o: { from: string; dataDir: string; mode: Mode }, deps: BackupDeps = {}): RestoreReport {
  const ctx: Context = newContext();
  const fences: number[] = [];
  try { return runRestore(o, deps, ctx, fences); }
  catch (error) { throw asRefusal(error, ctx); }
  finally { closeAll(fences); }
}

function runRestore(o: { from: string; dataDir: string; mode: Mode }, deps: BackupDeps, ctx: Context, fences: number[]): RestoreReport {
  const hook = deps.hook ?? (() => {});
  const holders = deps.holders ?? procDatabaseHolders;
  const now = deps.now ?? (() => new Date());
  const owner = uid();

  // 1. arguments and the data directory
  const mode = parseMode(o.mode);
  const from = cleanPath(o.from);
  const dataDir = cleanPath(o.dataDir);
  const dataInfo = lstatOrNull(dataDir);
  if (!dataInfo || !dataInfo.isDirectory() || (owner !== undefined && dataInfo.uid !== owner) || (dataInfo.mode & 0o022) !== 0) throw refuse("destination_unsafe");

  // 2. leftovers of an interrupted restore
  const leftovers = readdirSync(dataDir).filter(name => name.startsWith(".restore-staging-")).sort();
  if (leftovers.length > 0) throw refuse("restore_leftover", leftovers.join(","));

  // 3. the current runtime directory: owner, mode, fence and probe
  const runtimeDir = join(dataDir, `runtime-${mode}`);
  const current = lstatOrNull(runtimeDir);
  const guarded: string[] = []; // every database of the closed list present in the current directory, runtime.sqlite first
  if (current) {
    checkRuntimeDirectory(current);
    for (const entry of ENTRIES) {
      if (entry.kind !== "sqlite") continue;
      const path = join(runtimeDir, entry.name);
      const database = lstatOrNull(path);
      if (!database) continue;
      if (!database.isFile()) throw refuse("runtime_dir_unsafe");
      fences.push(openFence(path));
      probe(path, holders);
      guarded.push(path);
    }
  }

  // 4. the backup: complete, intact, of this mode, outside `<dataDir>`
  if (overlaps(from, dataDir)) throw refuse("destination_overlaps_source");
  const manifest = verifyDirectory(from, false);
  if (manifest.mode !== mode) throw refuse("mode_mismatch");

  // 5. staging, in the directory that holds the swap (same file system). Copies, never links.
  const stamp = stampOf(now());
  const staging = join(dataDir, `.restore-staging-${stamp}`);
  const preRestore = join(dataDir, `runtime-${mode}.pre-restore-${stamp}`);
  if (current && lstatOrNull(preRestore)) throw refuse("pre_restore_exists");
  try { mkdirSync(staging, 0o700); }
  catch (error) { throw errorCode(error) === "EEXIST" ? refuse("restore_leftover", staging) : error; }
  ctx.staging = staging;
  chmodSync(staging, 0o700);
  for (const file of manifest.files) {
    const target = join(staging, file.name);
    copyFileSync(join(from, file.name), target, constants.COPYFILE_EXCL);
    chmodSync(target, 0o600);
    fsyncPath(target);
  }
  checkContents(staging, manifest, false); // what is verified is what will be installed
  fsyncPath(staging);
  for (const file of manifest.files) if (file.kind === "sqlite") fences.push(openFence(join(staging, file.name))); // the descriptors follow the inodes through the rename
  hook("restore:staged");

  // 6. verify the staging once more (what the hook left is what would be installed; it can take seconds), THEN probe again.
  // Between the last probe and the first rename there is nothing but the existence check of the destination.
  checkContents(staging, manifest, false);
  for (const path of guarded) probe(path, holders);
  if (current ? lstatOrNull(preRestore) : lstatOrNull(runtimeDir)) throw refuse(current ? "pre_restore_exists" : "runtime_dir_appeared");

  // 7. the swap: the current directory is moved aside, never removed. `rename(2)` replaces an EMPTY directory and refuses a
  // non-empty one or a file; so each destination is checked for existence right before its rename.
  try {
    if (current) {
      renameSync(runtimeDir, preRestore);
      ctx.preRestore = preRestore;
      ctx.runtimeDir = runtimeDir;
      hook("restore:moved_aside");
      if (lstatOrNull(runtimeDir)) throw refuse("runtime_dir_appeared"); // someone made it in the gap: the staging and .pre-restore stay
    }
    try { renameSync(staging, runtimeDir); }
    catch (error) {
      const code = errorCode(error);
      if (code === "EEXIST" || code === "ENOTEMPTY") throw refuse("runtime_dir_appeared");
      throw error;
    }
  } catch (error) {
    if (errorCode(error) === "EXDEV") throw refuse("cross_device");
    throw error;
  }
  ctx.staging = null;
  // Past this point the swap is done. A failure of the flush (or of the hook) must not read as "nothing happened".
  let durabilityUnconfirmed = false;
  try { fsyncPath(dataDir); hook("restore:swapped"); } catch { durabilityUnconfirmed = true; }

  // 8. report
  return {
    from, data_dir: dataDir, mode, pre_restore: ctx.preRestore,
    files: manifest.files.map(file => ({ name: file.name, user_version: file.kind === "sqlite" ? file.user_version : null })),
    staging_left: null,
    ...(durabilityUnconfirmed ? UNCONFIRMED : {}),
  };
}
