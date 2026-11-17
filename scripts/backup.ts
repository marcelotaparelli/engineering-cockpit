import { backup, BackupError, restore, verifyBackup } from "../src/backup.ts";
import type { BackupDeps, Mode } from "../src/backup.ts";
import { safeCode } from "../src/model.ts";

if (import.meta.main) process.umask(0o077);

/**
 * ADR-0010 CLI. No defaults and no `COCKPIT_*` variables: the operator names source and destination.
 *   bun --no-env-file scripts/backup.ts backup  --data-dir <abs> --mode host|mock --dest <abs>
 *   bun --no-env-file scripts/backup.ts verify  --from <abs>
 *   bun --no-env-file scripts/backup.ts restore --from <abs> --data-dir <abs> --mode host|mock
 * One JSON line on stdout. Exit: 0 success, 1 refusal or failure (or an applied change whose flush is unconfirmed), 2 invalid usage.
 * Never removes anything.
 */
const COMMANDS: Record<string, readonly string[]> = {
  backup: ["--data-dir", "--mode", "--dest"],
  verify: ["--from"],
  restore: ["--from", "--data-dir", "--mode"],
};

function parse(argv: string[]): { command: string; options: Map<string, string> } | null {
  const command = argv[0];
  if (command === undefined || !Object.hasOwn(COMMANDS, command)) return null;
  const allowed = COMMANDS[command]!;
  const options = new Map<string, string>();
  const rest = argv.slice(1);
  if (rest.length !== allowed.length * 2) return null;
  for (let index = 0; index < rest.length; index += 2) {
    const key = rest[index]!;
    const value = rest[index + 1];
    if (!allowed.includes(key) || options.has(key) || value === undefined || value.startsWith("--")) return null;
    options.set(key, value);
  }
  return { command, options };
}

/** The whole CLI as a function: the exit code and the one JSON line it prints (without the newline). `deps` is for tests. */
export function main(argv: string[], deps: BackupDeps = {}): { code: number; line: string } {
  const out = (code: number, payload: Record<string, unknown>) => ({ code, line: JSON.stringify(payload) });
  const parsed = parse(argv);
  if (!parsed) return out(2, { event: `${argv[0] !== undefined && Object.hasOwn(COMMANDS, argv[0]) ? argv[0] : "usage"}.refused`, code: "usage_invalid" });
  const { command, options } = parsed;
  const get = (key: string): string => options.get(key)!;
  try {
    if (command === "backup") {
      const report = backup({ dataDir: get("--data-dir"), mode: get("--mode") as Mode, dest: get("--dest") }, deps);
      // The work was done but the final flush failed: the event says so and the exit code is 1, so nobody reads it as "nothing changed".
      return out(report.durability_unconfirmed ? 1 : 0, { event: "backup.done", ...report });
    }
    if (command === "verify") return out(0, { event: "backup.verified", ...verifyBackup(get("--from"), deps) });
    const report = restore({ from: get("--from"), dataDir: get("--data-dir"), mode: get("--mode") as Mode }, deps);
    return out(report.durability_unconfirmed ? 1 : 0, { event: "restore.done", ...report });
  } catch (error) {
    const code = safeCode(error);
    const extra: Record<string, unknown> = {};
    if (error instanceof BackupError) {
      if (error.detail !== null) extra.detail = error.detail;
      if (error.partial_left !== null) extra.partial_left = error.partial_left;
      if (error.staging_left !== null) extra.staging_left = error.staging_left;
      if (error.pre_restore !== null) extra.pre_restore = error.pre_restore;
      if (error.applied !== null) extra.applied = error.applied;
      if (error.note !== null) extra.note = error.note;
    }
    return out(code === "usage_invalid" ? 2 : 1, { event: `${command}.refused`, code, ...extra });
  }
}

if (import.meta.main) {
  const result = main(process.argv.slice(2));
  process.stdout.write(`${result.line}\n`);
  process.exitCode = result.code;
}
