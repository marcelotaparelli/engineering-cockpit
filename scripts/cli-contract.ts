#!/usr/bin/env bun
// PROV-05: record what the installed `codex` and `claude` CLIs expose WITHOUT login and WITHOUT sending a prompt.
// Every call goes through run(): empty env, fresh empty HOME/XDG_*, minimal PATH, stdin closed, 20 s limit.
// Closed list of invocations (see INVOCATIONS below): `--version`, `--help` (also of subcommands) and local schema generation.
// Never: `claude -p`, interactive `claude`, `codex exec`, login/logout/mcp, or anything that opens a session or talks.
import { copyFileSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
// Only these argument shapes are ever allowed; anything else throws before spawning.
const ALLOWED_ARGS = [/^--version$/, /^--help$/, /^(?:[a-z][a-z0-9-]*)(?: [a-z][a-z0-9-]*)* --help$/, /^app-server generate-(?:json-schema|ts) --out \S+(?: --experimental)?$/];
const DENIED_WORDS = /(^| )(login|logout|mcp|exec|-p|--print|resume|review|apply|cloud|app-server (?:--listen|proxy)|setup-token|install|update|doctor|auth)( |$)/;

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

function assertAllowed(args: string): void {
  if (!ALLOWED_ARGS.some(r => r.test(args))) throw new Error(`invocation not on the closed list: ${args}`);
  const head = args.replace(/ --help$/, "");
  // `<sub> --help` only prints usage, so the denied words (login, exec, ...) are allowed there; they are refused for anything else.
  if (!args.endsWith("--help") && args !== "--version" && DENIED_WORDS.test(head) && !args.startsWith("app-server generate-")) throw new Error(`denied subcommand: ${args}`);
}

export interface Result { cli: Cli; args: string; exit: number | null; timedOut: boolean; stdout: string; stderr: string }

async function run(cli: Cli, args: string, home: string): Promise<Result> {
  assertAllowed(args);
  const env: Record<string, string> = {
    PATH: "/root/.npm-global/bin:/usr/local/bin:/usr/bin:/bin", HOME: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local/share"),
    XDG_CACHE_HOME: join(home, ".cache"), XDG_STATE_HOME: join(home, ".local/state"), XDG_RUNTIME_DIR: join(home, "run"), TMPDIR: join(home, "tmp"),
    LANG: "C", NO_COLOR: "1", CI: "1", CODEX_HOME: join(home, ".codex"), CLAUDE_CONFIG_DIR: join(home, ".claude"), DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
  for (const k of Object.keys(env)) if (FORBIDDEN_ENV.test(k)) throw new Error(`forbidden variable name in child env: ${k}`);
  for (const d of [".config", ".local/share", ".cache", ".local/state", "run", "tmp", ".codex", ".claude"]) mkdirSync(join(home, d), { recursive: true });
  const argv = args.split(" ");
  const proc = Bun.spawn(["env", "-i", ...Object.entries(env).map(([k, v]) => `${k}=${v}`), BIN[cli], ...argv], { cwd: home, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; proc.kill("SIGKILL"); }, TIMEOUT_MS);
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const exit = await proc.exited; clearTimeout(timer);
  return { cli, args, exit: timedOut ? null : exit, timedOut, stdout, stderr };
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
}

async function main(): Promise<void> {
  const log: string[] = [];
  const stage = mkdtempSync(join(tmpdir(), "cli-contract-stage-"));
  for (const inv of INVOCATIONS) {
    const home = mkdtempSync(join(tmpdir(), "cli-contract-home-"));   // fresh, empty, per call
    try {
      const target = inv.kind === "schema" ? join(stage, inv.file) : null;
      let args = inv.args;
      if (target) { rmSync(target, { recursive: true, force: true }); mkdirSync(target, { recursive: true }); args = args.replace("{OUT}", target); }
      const r = await run(inv.cli, args, home);
      const line = `${inv.cli} ${inv.args.replace(stage, "<stage>")} -> exit=${r.exit} timedOut=${r.timedOut}`;
      log.push(line); console.log(line);
      if (r.timedOut) { console.error("STOP: timeout"); process.exitCode = 2; break; }
      if (inv.kind !== "schema") {
        mkdirSync(join(stage, inv.file, ".."), { recursive: true });
        writeFileSync(join(stage, inv.file), r.stdout + (r.stderr ? `\n--- stderr ---\n${r.stderr}` : ""));
      }
      if (r.exit !== 0) { console.error(`STOP: non-zero exit for ${inv.cli} ${inv.args}; recorded, not worked around`); process.exitCode = 3; break; }
    } finally { rmSync(home, { recursive: true, force: true }); }
  }
  try {
    rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
    for (const f of KEEP) { mkdirSync(join(OUT, f, ".."), { recursive: true }); copyFileSync(join(stage, f), join(OUT, f)); }
  } finally { rmSync(stage, { recursive: true, force: true }); }
  const files = walk(OUT).sort();
  const index = files.map(p => ({ file: relative(OUT, p), bytes: statSync(p).size, sha256: createHash("sha256").update(readFileSync(p)).digest("hex") }));
  writeFileSync(join(OUT, "INDEX.json"), JSON.stringify(index, null, 2) + "\n");
  writeFileSync(join(OUT, "INVOCATIONS.txt"), log.join("\n") + "\n");
}
if (import.meta.main) await main();
