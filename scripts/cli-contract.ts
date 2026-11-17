#!/usr/bin/env bun
// PROV-05: record what the installed `codex` and `claude` CLIs expose WITHOUT login and WITHOUT sending a prompt.
// Every call goes through run(): empty env, fresh empty HOME/XDG_*, minimal PATH, stdin closed, 20 s limit.
// Closed list of invocations (see INVOCATIONS below): `--version`, `--help` (also of subcommands) and local schema generation.
// Never: `claude -p`, interactive `claude`, `codex exec`, login/logout/mcp, or anything that opens a session or talks.
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const BIN = { codex: "/root/.npm-global/bin/codex", claude: "/root/.npm-global/bin/claude" } as const;
type Cli = keyof typeof BIN;
const OUT = join(import.meta.dir, "..", "fixtures", "contract");
// Everything is generated in a temp stage dir; only this closed list is copied into fixtures/contract/ (the project manifest lists every file there).
const KEEP = [
  "codex/version.txt", "codex/help.txt", "codex/exec.help.txt", "codex/login.help.txt",
  "claude/version.txt", "claude/help.txt", "claude/auth.help.txt", "claude/auth-status.help.txt",
  "codex/schema-stable/codex_app_server_protocol.schemas.json", "codex/schema-experimental/codex_app_server_protocol.schemas.json",
];
const TIMEOUT_MS = 20_000;
const FORBIDDEN_ENV = /API_KEY|TOKEN|AUTH/i;

export interface Invocation { cli: Cli; args: string; file: string; kind: "version" | "help" | "schema" }
// Stage lists are extended only after reading the previous stage's help output.
export const INVOCATIONS: Invocation[] = [
  { cli: "codex", args: "--version", file: "codex/version.txt", kind: "version" },
  { cli: "codex", args: "--help", file: "codex/help.txt", kind: "help" },
  { cli: "claude", args: "--version", file: "claude/version.txt", kind: "version" },
  { cli: "claude", args: "--help", file: "claude/help.txt", kind: "help" },
  { cli: "codex", args: "app-server --help", file: "codex/app-server.help.txt", kind: "help" },
  { cli: "codex", args: "exec --help", file: "codex/exec.help.txt", kind: "help" },
  { cli: "codex", args: "login --help", file: "codex/login.help.txt", kind: "help" },
  { cli: "claude", args: "auth --help", file: "claude/auth.help.txt", kind: "help" },
  { cli: "codex", args: "app-server generate-json-schema --help", file: "codex/generate-json-schema.help.txt", kind: "help" },
  { cli: "codex", args: "app-server generate-ts --help", file: "codex/generate-ts.help.txt", kind: "help" },
  { cli: "claude", args: "auth status --help", file: "claude/auth-status.help.txt", kind: "help" },
  { cli: "codex", args: "app-server generate-json-schema --out {OUT}", file: "codex/schema-stable", kind: "schema" },
  { cli: "codex", args: "app-server generate-json-schema --out {OUT} --experimental", file: "codex/schema-experimental", kind: "schema" },
];

/** The only argv that can ever run: exactly an INVOCATIONS entry, with {OUT} replaced by a path inside the stage. */
function resolveArgs(inv: Invocation, stage: string): string {
  if (!INVOCATIONS.includes(inv)) throw new Error(`invocation not on the closed list: ${inv.args}`);
  if (inv.kind !== "schema") return inv.args;
  const target = join(stage, inv.file);
  if (!target.startsWith(stage + "/")) throw new Error(`--out outside the stage: ${target}`);
  return inv.args.replace("{OUT}", target);
}

export interface Result { cli: Cli; args: string; exit: number | null; timedOut: boolean; stdout: string; stderr: string }

async function run(bin: string, cli: Cli, args: string, home: string): Promise<Result> {
  const env: Record<string, string> = {
    PATH: "/root/.npm-global/bin:/usr/local/bin:/usr/bin:/bin", HOME: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local/share"),
    XDG_CACHE_HOME: join(home, ".cache"), XDG_STATE_HOME: join(home, ".local/state"), XDG_RUNTIME_DIR: join(home, "run"), TMPDIR: join(home, "tmp"),
    LANG: "C", NO_COLOR: "1", CI: "1", CODEX_HOME: join(home, ".codex"), CLAUDE_CONFIG_DIR: join(home, ".claude"), DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
  for (const k of Object.keys(env)) if (FORBIDDEN_ENV.test(k)) throw new Error(`forbidden variable name in child env: ${k}`);
  for (const d of [".config", ".local/share", ".cache", ".local/state", "run", "tmp", ".codex", ".claude"]) mkdirSync(join(home, d), { recursive: true });
  const argv = args.split(" ");
  const proc = Bun.spawn(["env", "-i", ...Object.entries(env).map(([k, v]) => `${k}=${v}`), bin, ...argv], { cwd: home, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; proc.kill("SIGKILL"); }, TIMEOUT_MS);
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const exit = await proc.exited; clearTimeout(timer);
  return { cli, args, exit: timedOut ? null : exit, timedOut, stdout, stderr };
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
}

/** Runs every invocation in a temp stage; on ANY failure returns false and never touches `out`. Otherwise swaps `out` for a fresh directory. */
export async function generate(bins: Record<Cli, string>, out: string): Promise<boolean> {
  const log: string[] = [];
  const stage = mkdtempSync(join(tmpdir(), "cli-contract-stage-"));
  const next = `${out}.new`;
  try {
    for (const inv of INVOCATIONS) {
      const home = mkdtempSync(join(tmpdir(), "cli-contract-home-"));   // fresh, empty, per call
      try {
        if (inv.kind === "schema") mkdirSync(join(stage, inv.file), { recursive: true });
        const r = await run(bins[inv.cli], inv.cli, resolveArgs(inv, stage), home);
        const line = `${inv.cli} ${inv.args} -> exit=${r.exit} timedOut=${r.timedOut}`;
        log.push(line); console.log(line);
        if (r.timedOut || r.exit !== 0) { console.error(`STOP: ${line}; recorded, not worked around, ${out} untouched`); return false; }
        if (inv.kind !== "schema") {
          mkdirSync(join(stage, inv.file, ".."), { recursive: true });
          writeFileSync(join(stage, inv.file), r.stdout + (r.stderr ? `\n--- stderr ---\n${r.stderr}` : ""));
        }
      } finally { rmSync(home, { recursive: true, force: true }); }
    }
    const missing = KEEP.filter(f => !existsSync(join(stage, f)));
    if (missing.length) { console.error(`STOP: missing in stage: ${missing.join(", ")}; ${out} untouched`); return false; }
    rmSync(next, { recursive: true, force: true }); mkdirSync(next, { recursive: true });
    for (const f of KEEP) { mkdirSync(join(next, f, ".."), { recursive: true }); copyFileSync(join(stage, f), join(next, f)); }
    writeFileSync(join(next, "INVOCATIONS.txt"), log.join("\n") + "\n");   // before the index, so the index lists it
    const index = walk(next).sort().map(p => ({ file: relative(next, p), bytes: statSync(p).size, sha256: createHash("sha256").update(readFileSync(p)).digest("hex") }));
    writeFileSync(join(next, "INDEX.json"), JSON.stringify(index, null, 2) + "\n");   // INDEX.json does not list itself
    rmSync(out, { recursive: true, force: true }); renameSync(next, out);
    return true;
  } finally { rmSync(stage, { recursive: true, force: true }); rmSync(next, { recursive: true, force: true }); }
}

if (import.meta.main && !(await generate(BIN, OUT))) process.exit(2);
