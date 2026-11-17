import { backup, BackupError, restore, verifyBackup } from "../src/backup.ts";
import type { Mode } from "../src/backup.ts";
import { safeCode } from "../src/model.ts";

process.umask(0o077);

/**
 * ADR-0010 CLI. No defaults and no `COCKPIT_*` variables: the operator names source and destination.
 *   bun --no-env-file scripts/backup.ts backup  --data-dir <abs> --mode host|mock --dest <abs>
 *   bun --no-env-file scripts/backup.ts verify  --from <abs>
 *   bun --no-env-file scripts/backup.ts restore --from <abs> --data-dir <abs> --mode host|mock
 * One JSON line on stdout. Exit: 0 success, 1 refusal or failure, 2 invalid usage. Never removes anything.
 */
const COMMANDS: Record<string, readonly string[]> = {
  backup: ["--data-dir", "--mode", "--dest"],
  verify: ["--from"],
  restore: ["--from", "--data-dir", "--mode"],
};

function say(payload: Record<string, unknown>): void { process.stdout.write(`${JSON.stringify(payload)}\n`); }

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

function main(argv: string[]): number {
  const parsed = parse(argv);
  if (!parsed) {
    say({ event: `${argv[0] !== undefined && Object.hasOwn(COMMANDS, argv[0]) ? argv[0] : "usage"}.refused`, code: "usage_invalid" });
    return 2;
  }
  const { command, options } = parsed;
  const get = (key: string): string => options.get(key)!;
  try {
    let unconfirmed = false;
    if (command === "backup") {
      const report = backup({ dataDir: get("--data-dir"), mode: get("--mode") as Mode, dest: get("--dest") });
      unconfirmed = report.durability_unconfirmed === true;
      say({ event: "backup.done", ...report });
    } else if (command === "verify") {
      say({ event: "backup.verified", ...verifyBackup(get("--from")) });
    } else {
      const report = restore({ from: get("--from"), dataDir: get("--data-dir"), mode: get("--mode") as Mode });
      unconfirmed = report.durability_unconfirmed === true;
      say({ event: "restore.done", ...report });
    }
    // The work was done but the final flush failed: the event says so and the exit code is 1, so nobody reads it as "nothing changed".
    return unconfirmed ? 1 : 0;
  } catch (error) {
    const code = safeCode(error);
    const extra: Record<string, unknown> = {};
    if (error instanceof BackupError) {
      if (error.detail !== null) extra.detail = error.detail;
      if (error.partial_left !== null) extra.partial_left = error.partial_left;
      if (error.staging_left !== null) extra.staging_left = error.staging_left;
      if (error.pre_restore !== null) extra.pre_restore = error.pre_restore;
    }
    say({ event: `${command}.refused`, code, ...extra });
    return code === "usage_invalid" ? 2 : 1;
  }
}

process.exitCode = main(process.argv.slice(2));
