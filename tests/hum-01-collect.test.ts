import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * HUM-01 collector (OPS-01). The collector runs on the operator's Arch host; here it runs against stand-ins (always with
 * HUM01_TEST=1, because this VM runs as root). What is proven:
 *  - --print executes nothing; a structural checker over EVERY command of the script (first word of every segment, arguments of
 *    each closed-set command, redirections) passes, and eleven mutations that slipped through the first checker are rejected;
 *  - output is positive extraction only: planted secrets in launchers, `msb list`, ExecStart and cockpit.env never reach any file;
 *  - a credential file only receives `stat`; launchers that are links are not read;
 *  - steps 2 and 3 execute nothing unless the option AND the manifest hash are given and the tree matches the manifest;
 *  - without Arch/systemd/msb every step is NOT_VERIFIED and the exit code is 2; failing probes never become OBSERVED.
 */
const SCRIPT = join(import.meta.dir, "..", "scripts", "hum-01-collect.sh");
const work = await mkdtemp(join(tmpdir(), "hum01-"));
afterAll(async () => { if (!process.env.KEEP) await rm(work, { recursive: true, force: true }); else console.log("KEPT", work); });
const source = await readFile(SCRIPT, "utf8");

const CLOSED_SET = ["systemctl", "msb", "nproc", "grep", "sed", "cut", "head", "sort", "cat", "ps", "stat", "find", "systemd-cgls", "timeout", "sha256sum", "id", "uname", "date", "dirname", "mkdir", "realpath", "git"];
const BUILTINS = new Set(["if", "then", "else", "elif", "fi", "for", "do", "done", "while", "until", "case", "esac", "in", "!", "{", "}", "break", "continue", "return", "exit", "shift", "set", "export", "read", "printf", ":", "[", "cd", "pwd", "umask", "true", "false"]);

// ------------------------------------------------------------------------------------------------------ structural checker
type Segment = { words: string[]; term: string };
function tokenize(text: string, nested: Segment[][] = [], redirects: Array<{ op: string; target: string }> = []): { segments: Segment[]; nested: Segment[][]; redirects: Array<{ op: string; target: string }>; problems: string[] } {
  const segments: Segment[] = []; const problems: string[] = [];
  let words: string[] = []; let cur = "";
  const endWord = () => { if (cur !== "") { words.push(cur); cur = ""; } };
  const endSeg = (term: string) => { endWord(); if (words.length || term === ";;") segments.push({ words, term }); words = []; };
  const readQuoted = (i: number): number => { // returns index after the closing quote; appends raw to cur
    const q = text[i]!; let j = i + 1;
    while (j < text.length && text[j] !== q) {
      if (q === '"' && text[j] === "\\") j++;
      else if (q === '"' && text[j] === "$" && text[j + 1] === "(") { const end = matching(j + 1); const inner = tokenize(text.slice(j + 2, end), nested, redirects); nested.push(inner.segments); problems.push(...inner.problems); j = end; }
      else if (q === '"' && text[j] === "`") problems.push("backtick");
      j++;
    }
    cur += text.slice(i, j + 1); return j + 1;
  };
  const matching = (open: number): number => { let depth = 0; for (let j = open; j < text.length; j++) { if (text[j] === "'") { j = text.indexOf("'", j + 1); if (j < 0) return text.length; } else if (text[j] === "(") depth++; else if (text[j] === ")") { depth--; if (depth === 0) return j; } } return text.length; };
  let i = 0;
  while (i < text.length) {
    const c = text[i]!; const n = text[i + 1];
    if (c === "\\") { if (n === "\n") { i += 2; continue; } cur += c + (n ?? ""); i += 2; continue; }
    if (c === "'" || c === '"') { i = readQuoted(i); continue; }
    if (c === "`") { problems.push("backtick"); i++; continue; }
    if (c === "$" && n === "(") { const end = matching(i + 1); const inner = tokenize(text.slice(i + 2, end), nested, redirects); nested.push(inner.segments); problems.push(...inner.problems); cur += "$()"; i = end + 1; continue; }
    if (c === "#" && cur === "") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === " " || c === "\t") { endWord(); i++; continue; }
    if (c === "\n") { endSeg("\n"); i++; continue; }
    if (c === ";") { if (n === ";") { endSeg(";;"); i += 2; } else { endSeg(";"); i++; } continue; }
    if (c === "&") { if (n === "&") { endSeg("&&"); i += 2; } else { endSeg("&"); i++; } continue; }
    if (c === "|") { if (n === "|") { endSeg("||"); i += 2; } else { endSeg("|"); i++; } continue; }
    if (c === ">" || c === "<") {
      if (/^\d+$/.test(cur)) cur = ""; // file descriptor
      let j = i + 1;
      if (text[j] === "&") { j++; while (/[0-9-]/.test(text[j] ?? "")) j++; i = j; continue; }
      if (text[j] === c) j++;
      while (text[j] === " ") j++;
      let target = "";
      while (j < text.length && !/[\s;|&)]/.test(text[j]!)) {
        if (text[j] === '"' || text[j] === "'") { const q = text[j]!; const e = text.indexOf(q, j + 1); target += text.slice(j, e + 1); j = e + 1; } else { target += text[j]; j++; }
      }
      redirects.push({ op: c, target }); i = j; continue;
    }
    if (c === "(") { endSeg("("); i++; continue; }
    if (c === ")") { endSeg(")"); i++; continue; }
    cur += c; i++;
  }
  endSeg("\n");
  return { segments, nested, redirects, problems };
}

function violations(text: string): string[] {
  const out: string[] = [];
  const functions = new Set([...text.matchAll(/^([A-Za-z_][A-Za-z0-9_]*)\(\)/gm)].map(m => m[1]!));
  const { segments, nested, redirects, problems } = tokenize(text);
  out.push(...problems);
  for (const r of redirects) {
    const t = r.target;
    const okWrite = /^"?\$OUT\//.test(t) || /^"?\$_stage"?$/.test(t) || t === "/dev/null" || t === "MANIFEST.sha256";
    const okRead = t === "/dev/null" || /^"\$OUT\/(\.work\/rc|status\.tsv|manifest-hash\.txt)"$/.test(t);
    if (r.op === ">" && !okWrite) out.push(`redirect write to ${t}`);
    if (r.op === "<" && !okRead) out.push(`redirect read from ${t}`);
  }
  const check = (seg: Segment) => {
    if (seg.term === ")" || seg.term === ";;") return;
    let w = [...seg.words];
    for (;;) { // strip assignments and leading keywords
      if (w[0] !== undefined && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]) || ["if", "then", "else", "elif", "while", "until", "do", "!", "{", "}"].includes(w[0]))) w = w.slice(1); else break;
    }
    if (w.length === 0) return;
    const first = w[0]!;
    if (seg.term === "(" && functions.has(first)) return;
    if (["case", "for", "esac", "fi", "done", "in"].includes(first)) { if (first === "for" && /(_cred|_cp)\b/.test(w.join(" ")) === false) return; return; }
    let cmd = first; let args = w.slice(1);
    if (first === "x") { if (w.length < 3) { out.push("x needs a file and a command"); return; } cmd = w[2]!; args = w.slice(3); }
    else if (first === "timeout") { if (!(w[1] === '"$_t"' && w[2] === '"$@"')) out.push(`timeout misuse: ${w.join(" ")}`); return; }
    else if (first === "command") { if (w[1] !== "-v") out.push(`command other than -v: ${w.join(" ")}`); return; }
    else if (functions.has(first) || first === "$FILTER" || first === '"$@"') return;
    if (cmd === '"$BUN"') { const a = args.join(" "); if (!(a === "--no-env-file scripts/service.ts doctor" || a === '--no-env-file scripts/f1-acceptance.ts real-readonly "${OUT:-OUTPUT_DIR}/f1-real-readonly"')) out.push(`bun misuse: ${a}`); return; }
    if (cmd === '"$_p"') { if (args.join(" ") !== "--version" || first !== "x") out.push(`binary other than --version: ${w.join(" ")}`); return; }
    if (BUILTINS.has(cmd)) { if (cmd === "export" || cmd === "set" || cmd === "read" || cmd === "printf" || cmd === ":" || cmd === "[" || cmd === "cd" || cmd === "pwd" || cmd === "umask") { /* builtins */ } 
      if (cmd === "read" && /(_cred|_cp)\b/.test(w.join(" ")) === false) { /* ok */ }
      if (/auth\.json|\.credentials|oauth-token|TOKEN_FILE|_cred\b|_cp\b/.test(w.join(" ")) && !["[", "for", "case", "read"].includes(cmd) && first !== "for") out.push(`credential reference in builtin ${cmd}`);
      return; }
    if (!CLOSED_SET.includes(cmd)) { out.push(`command outside the closed set: ${cmd}`); return; }
    const a = args.join(" ");
    const nonRegexArgs = args.filter(x => !x.startsWith("'")).join(" "); // single-quoted words are patterns, not paths
    if (/auth\.json|\.credentials|oauth-token|TOKEN_FILE|(^|[^A-Za-z_])\$\{?_cred|(^|[^A-Za-z_])\$\{?_cp/.test(nonRegexArgs) && !["stat", "find"].includes(cmd)) out.push(`credential reference given to ${cmd}`);
    switch (cmd) {
      case "systemctl": if (!a.startsWith("--user show ")) out.push(`systemctl: ${a}`); break;
      case "msb": if (!["--version", "--help", "list --format json"].includes(a)) out.push(`msb: ${a}`); break;
      case "git": if (a !== '-C "$HOME_DIR" rev-parse --is-inside-work-tree') out.push(`git: ${a}`); break;
      case "find": if (args.some(x => /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/.test(x))) out.push(`find action: ${a}`); break;
      case "sed": if (args.some(x => /^(-i|--in-place|-[A-Za-z]*i[A-Za-z]*)$/.test(x) || x.startsWith("-i") || x === "-s")) out.push(`sed in place: ${a}`); break;
      case "sort": if (args.some(x => /^(-o|--output.*|-[A-Za-z]*o)$/.test(x))) out.push(`sort output: ${a}`); break;
      case "cat": if (!args.every(x => /^"\$PROC\/pressure\/(cpu|memory|io)"$/.test(x))) out.push(`cat of something else: ${a}`); break;
      case "sha256sum": if (!(a === "--check --strict --quiet docs/artifact.sha256" || /^-- \S+$/.test(a))) out.push(`sha256sum: ${a}`); break;
      case "mkdir": if (!/^-m 700 -- "\$OUT(\/\.work)?"$/.test(a)) out.push(`mkdir: ${a}`); break;
      case "head": if (!/^-n 1 "\$OUT\/[A-Za-z0-9_.-]+"$/.test(a)) out.push(`head: ${a}`); break;
      default: break;
    }
  };
  for (const s of segments) check(s);
  for (const group of nested) for (const s of group) check(s);
  return out;
}

describe("static", () => {
  test("parses as POSIX sh", async () => {
    const child = Bun.spawn(["/bin/sh", "-n", SCRIPT], { stderr: "pipe" });
    expect(await child.exited).toBe(0);
  });
  test("the structural checker finds nothing in the collector", () => {
    expect(violations(source)).toEqual([]);
  });
  const mutate = (from: string, to: string) => { expect(source).toContain(from); return source.replace(from, to); };
  const STEP1 = "heading 'step 1 - where the service runs";
  const insertAfterStep1 = (line: string) => source.replace(STEP1, `${line}\n${STEP1}`);
  const mutants: Record<string, () => string> = {
    "find -delete": () => mutate("-name oauth-token ')' -print", "-name oauth-token ')' -delete"),
    "systemctl mask": () => insertAfterStep1("x step1-unit.txt systemctl mask engineering-cockpit.service"),
    "source of the env file": () => insertAfterStep1('. "$ENV_FILE"'),
    "sed -i": () => insertAfterStep1('x h1-data-dir.txt sed -i s/a/b/ "$ENV_FILE"'),
    "git checkout": () => insertAfterStep1("git checkout main"),
    "chained try-restart": () => mutate("-p LoadState\n", "-p LoadState; systemctl --user try-restart engineering-cockpit.service\n"),
    "head -c of a credential": () => mutate('FILTER=f_stat; x step6-credentials-stat.txt stat -c \'%F %a %U:%G %s bytes %y %n\' -- "$_cred"', 'head -c 200 "$_cred"'),
    "eval": () => insertAfterStep1('eval "$ENV_FILE"'),
    "sort -o": () => insertAfterStep1('sort -o "$OUT/x" "$OUT/y"'),
    "msb pull outside x": () => insertAfterStep1("msb pull image"),
    "absolute path command": () => insertAfterStep1('/usr/bin/rmdir "$OUT"'),
  };
  for (const [name, make] of Object.entries(mutants)) {
    test(`mutation is rejected: ${name}`, () => { expect(violations(make()).length).toBeGreaterThan(0); });
  }
  test("more mutations: credential given to cat/grep through x, redirect outside the output, sh -c, env", () => {
    expect(violations(insertAfterStep1('x step6-credentials-stat.txt cat "$TOKEN_FILE"')).length).toBeGreaterThan(0);
    expect(violations(insertAfterStep1('x step6-credentials-stat.txt grep -E . "$_cp"')).length).toBeGreaterThan(0);
    expect(violations(insertAfterStep1('printf x > /tmp/outside')).length).toBeGreaterThan(0);
    expect(violations(insertAfterStep1("sh -c 'x'")).length).toBeGreaterThan(0);
    expect(violations(insertAfterStep1("env FOO=1 true")).length).toBeGreaterThan(0);
    expect(violations(insertAfterStep1('x step1-unit.txt msb exec vm ls')).length).toBeGreaterThan(0);
  });
  test("no forbidden verb appears as a word outside comments", () => {
    const codeLines = source.split("\n").filter(line => !/^\s*#/.test(line)).map(line => line.replace(/\s#\s.*$/, ""));
    const forbidden = ["start", "stop", "restart", "reload", "kill", "remove", "create", "exec", "run", "login", "logout", "enable", "disable", "daemon-reload", "rm", "mv", "chmod", "chown"];
    for (const word of forbidden) {
      const re = new RegExp(`(?<![\\w-])${word}(?![\\w-])`, "i");
      const hits = codeLines.filter(line => re.test(line));
      expect({ word, hits }).toEqual({ word, hits: [] });
    }
  });
  test("no whole-line masking helper is left: output is positive extraction only", () => {
    expect(source).not.toMatch(/f_mask|masked/);
    expect(source).toMatch(/UNCLASSIFIED/);
  });
});

// -------------------------------------------------------------------------------------------------------------- fixtures
async function sh(args: string[], env: Record<string, string>, cwd = work) {
  const child = Bun.spawn(["/bin/sh", SCRIPT, ...args], { cwd, env, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { stdout, stderr, code };
}
async function shims(dir: string, log: string, overrides: Record<string, string> = {}) {
  await mkdir(dir, { recursive: true });
  for (const name of CLOSED_SET) {
    const real = ["/usr/bin/" + name, "/bin/" + name].find(path => Bun.file(path).size > 0);
    const body = overrides[name] ?? `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> '${log}'\nexec ${real ?? "/bin/false"} "$@"\n`;
    await writeFile(join(dir, name), body, { mode: 0o755 });
  }
}
const SENTINEL = "SENTINEL-CREDENTIAL-CONTENT-0123456789abcdef";
const PLANTED = ["PLANT-A1", "PLANT-A2", "PLANT-A3", "PLANT-A4", "PLANT-A5", "PLANT-A6", "PLANT-A7", "PLANT A8", "PLANT-A9", "0123456789abcdef0123456789abcdef", "PLANTb64", "hello", "PLANT-ENV", "PLANT-LABEL", "PLANT-EXEC", "PLANT-E1", "PLANT-E2", "PLANT-E3", "PLANT-DOC", SENTINEL];

const LAUNCHER = [
  "#!/bin/sh", "export OPENAI_API_KEY=PLANT-A1", "curl -u admin:PLANT-A2 https://example.invalid", "cat <<EOF", "api_key: PLANT-A3", "EOF",
  "# token=PLANT-A4", '{"api_key": "PLANT-A5"}', "msb --env MYTOKEN PLANT-A6 run x", "echo PLANT-A7 | msb run y", 'KEY2="PLANT A8 spaced"', "KEY3=$'PLANT-A9\\n'",
  "SECRET_HEX=0123456789abcdef0123456789abcdef", "B64=QUJD/REVGR0hJSktMTU5PUFFSU1RVVldYWVo/PLANTb64",
  "msb -e BAR=hello --volume /a:/b -v $HOME/.config/foo:/c --mount type=bind,src=/m/n,dst=/d run x", "CODEX_HOME=/data/codex", "",
].join("\n");

async function archFixture(name: string, opts: { msbList?: string } = {}) {
  const root = join(work, name);
  const bin = join(root, "bin"); const log = join(root, "calls.log"); const home = join(root, "home"); const repo = join(root, "repo");
  await mkdir(root, { recursive: true }); await writeFile(log, "");
  const fake = (body: string) => `#!/bin/sh\n${body}\n`;
  const list = opts.msbList ?? '[{"name":"codex-demo","status":"running","env":"TOKEN=PLANT-ENV","labels":{"k":"PLANT-LABEL"}},{"name":"running-old","status":"stopped"}]';
  await shims(bin, log, {
    systemctl: fake(`printf '%s\\n' "systemctl $*" >> '${log}'\n[ "$1 $2" = "--user show" ] || { echo VIOLATION >> '${log}'; exit 99; }\nprintf 'WorkingDirectory=/srv/shared/cockpit\\nActiveState=inactive\\nLoadState=loaded\\nExecStart={ path=/x/bun ; argv[]=/x/bun src/index.ts --token PLANT-EXEC ; ignore_errors=no ; start_time=[n/a] }\\nEnvironmentFiles=/home/u/.config/cockpit/env (ignore_errors=no)\\n'`),
    msb: fake(`printf '%s\\n' "msb $*" >> '${log}'\ncase "$*" in "--version") echo 'msb 0.3.0';; "--help") printf 'usage: msb [command]\\n\\n  list      show VMs\\n  --token PLANT-A1\\n';; "list --format json") echo '${list}';; *) echo VIOLATION >> '${log}'; exit 99;; esac`),
    "systemd-cgls": fake(`printf '%s\\n' "systemd-cgls $*" >> '${log}'\nprintf '%s\\n' 'Control group /user.slice' '├─engineering-cockpit.service' '│ └─1234 /x/bun src/index.ts --token PLANT-A1' '└─app.slice'`),
    ps: fake(`printf '%s\\n' "ps $*" >> '${log}'\nprintf '123 4096 77 msb\\n999 1 1 bash\\n'`),
  });
  await mkdir(join(home, ".codex"), { recursive: true }); await mkdir(join(home, "sandboxes", "agent"), { recursive: true }); await mkdir(join(home, ".config", "engineering-cockpit"), { recursive: true }); await mkdir(join(home, "bin"), { recursive: true });
  await writeFile(join(home, ".config", "engineering-cockpit", "cockpit.env"), `COCKPIT_DATA_DIR=/srv/cockpit-data\n  COCKPIT_OTHER_KEY=PLANT-E1\nAPI_BLOB="line1\nSECRET_PART_UPPER=PLANT-E2\nend"\nOTHER_SECRET=PLANT-E3\n`, { mode: 0o600 });
  await writeFile(join(home, ".config", "engineering-cockpit", "token"), SENTINEL, { mode: 0o600 });
  await writeFile(join(home, ".codex", "auth.json"), SENTINEL, { mode: 0o600 });
  await writeFile(join(home, "sandboxes", "agent", "codex-sandbox.sh"), LAUNCHER, { mode: 0o755 });
  await symlink(join(home, ".codex", "auth.json"), join(home, "bin", "evil-sandbox.sh"));
  await mkdir(join(repo, "docs"), { recursive: true }); await mkdir(join(repo, "scripts"), { recursive: true });
  await writeFile(join(repo, "scripts", "a.ts"), "export {}\n");
  const manifest = `${createHash("sha256").update("export {}\n").digest("hex")}  scripts/a.ts\n`;
  await writeFile(join(repo, "docs", "artifact.sha256"), manifest);
  const manifestSha = createHash("sha256").update(manifest).digest("hex");
  await writeFile(join(bin, "bun"), fake(`printf '%s\\n' "bun $*" >> '${log}'\ncase "$*" in *service.ts*) printf 'PASS token_file  tem PLANT-DOC (conteudo nao exibido)\\nWARN manager_env  PLANT-DOC\\n';; *) printf 'PASS preconditions\\nNOT_VERIFIED service_running  service_not_active: nothing below (PLANT-DOC)\\n\\noverall: NOT_VERIFIED; state changed: none\\nreport: /x\\n'; exit 2;; esac`), { mode: 0o755 });
  const osr = join(root, "os-release"); await writeFile(osr, 'NAME="Arch Linux"\nID=arch\n');
  const proc = join(root, "proc"); await mkdir(join(proc, "pressure"), { recursive: true });
  await writeFile(join(proc, "meminfo"), "MemTotal: 4000000 kB\nMemAvailable: 3000000 kB\nSwapTotal: 0 kB\n");
  for (const n of ["cpu", "memory", "io"]) await writeFile(join(proc, "pressure", n), "some avg10=0.00 avg60=0.00 avg300=0.00 total=0\n");
  const env = { PATH: bin, HOME: home, HUM01_TEST: "1", HUM01_OS_RELEASE: osr, HUM01_PROC: proc };
  return { root, bin, log, home, repo, env, manifestSha };
}
async function allText(out: string, extra = ""): Promise<string> {
  const names = (await readdir(out, { recursive: true, withFileTypes: true })).filter(e => e.isFile());
  const parts = await Promise.all(names.map(e => readFile(join(e.parentPath, e.name), "utf8").catch(() => "")));
  return parts.join("\n") + extra;
}
const rowsOf = async (out: string) => Object.fromEntries((await readFile(join(out, "status.tsv"), "utf8")).trim().split("\n").map(line => { const c = line.split("\t"); return [c[0]!, c[1]!]; }));

describe("--print and --help", () => {
  test("--print lists commands and executes nothing", async () => {
    const f = await archFixture("print");
    const outDir = join(work, "print", "never-created");
    const result = await sh(["--print", "--repo", f.repo, "--out", outDir], f.env);
    expect(result.code).toBe(0);
    for (const needle of ["MODO DE TESTE", "systemctl --user show engineering-cockpit.service", "msb --version", "msb --help", "msb list --format json", "nproc", "pressure/cpu", "systemd-cgls --user --no-pager", "ps -eo pid=,rss=,etimes=,comm=", "sha256sum --check --strict --quiet docs/artifact.sha256", "scripts/service.ts doctor", "real-readonly", "auth_failed", "journalctl", "show-environment", "bun --version", "GETs", "git -C", "realpath", "find <repo> -newer"]) expect(result.stdout).toContain(needle);
    expect(await readFile(f.log, "utf8")).toBe("");
    await expect(stat(outDir)).rejects.toThrow();
  });
  test("--help states what the opt-in tools execute", async () => {
    const result = await sh(["--help"], { PATH: "/usr/bin:/bin" });
    expect(result.code).toBe(0);
    for (const needle of ["auth_failed", "journalctl", "show-environment", "bun --version", "loopback".slice(0, 0) + "127.0.0.1", "FORMAT"]) expect(result.stdout).toContain(needle);
  });
});

describe("guards", () => {
  test("refuses uid 0 outside the test mode, hooks without the test mode, a bad hash, relative or reused or git-tree output", async () => {
    const f = await archFixture("guards");
    const noTest = { PATH: f.env.PATH, HOME: f.home };
    expect((await sh(["--out", join(work, "guards", "o1")], noTest)).code).toBe(64); // uid 0 here
    expect((await sh(["--out", join(work, "guards", "o2")], { ...noTest, HUM01_PROC: "/tmp" })).stderr).toContain("HUM01_TEST=1");
    expect((await sh(["--out", join(work, "guards", "o3"), "--manifest-sha256", "xyz"], f.env)).code).toBe(64);
    expect((await sh(["--out", "relative"], f.env)).code).toBe(64);
    await mkdir(join(work, "guards", "exists"));
    expect((await sh(["--out", join(work, "guards", "exists")], f.env)).code).toBe(64);
    await mkdir(join(work, "guards", "tree", ".git"), { recursive: true });
    const inTree = await sh(["--out", join(work, "guards", "tree", "out")], f.env);
    expect(inTree.code).toBe(64); expect(inTree.stderr).toContain("Git tree");
    expect((await sh([], f.env)).code).toBe(64);
  });
  test("output inside the repo is refused even through a symbolic link or a relative-looking path", async () => {
    const f = await archFixture("guards2");
    expect((await sh(["--repo", f.repo, "--out", join(f.repo, "out")], f.env)).code).toBe(64);
    await symlink(f.repo, join(work, "guards2", "alias"));
    expect((await sh(["--repo", f.repo, "--out", join(work, "guards2", "alias", "out")], f.env)).code).toBe(64);
    expect((await sh(["--repo", f.repo, "--out", join(f.repo, "..", "repo", "out2")], f.env)).code).toBe(64);
    await expect(stat(join(f.repo, "out"))).rejects.toThrow();
  });
  test("a new private output directory is accepted and says MODO DE TESTE", async () => {
    const f = await archFixture("guards3");
    const out = join(f.root, "fresh");
    const ok = await sh(["--out", out], f.env);
    expect([0, 2]).toContain(ok.code);
    expect(((await stat(out)).mode & 0o777).toString(8)).toBe("700");
    expect(ok.stdout.split("\n")[0]).toContain("MODO DE TESTE");
    expect(await readFile(join(out, "REPORT.md"), "utf8")).toContain("MODO DE TESTE");
    expect(ok.stdout).toContain("MODO DE TESTE: summary");
  });
});

describe("outside an Arch host (this VM): criterion 5", () => {
  test("exit 2 and every step NOT_VERIFIED, with a manifest", async () => {
    const root = join(work, "novm"); await mkdir(root);
    const osr = join(root, "os-release"); await writeFile(osr, "ID=debian\n");
    const result = await sh(["--out", join(root, "out")], { PATH: "/usr/bin:/bin", HOME: root, HUM01_TEST: "1", HUM01_OS_RELEASE: osr });
    expect(result.code).toBe(2);
    const rows = (await readFile(join(root, "out", "status.tsv"), "utf8")).trim().split("\n").map(line => line.split("\t"));
    expect(rows.map(row => row[0])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "h1", "h3", "h4", "h5"]);
    expect(rows.every(row => row[1] === "NOT_VERIFIED")).toBe(true);
    expect(await readFile(join(root, "out", "REPORT.md"), "utf8")).not.toContain("PASS");
    expect(await readFile(join(root, "out", "MANIFEST.sha256"), "utf8")).toContain("REPORT.md");
  });
  test("with the real os-release of this VM it is also exit 2", async () => {
    const root = join(work, "novm2"); await mkdir(root);
    const result = await sh(["--out", join(root, "out")], { PATH: "/usr/bin:/bin", HOME: root, HUM01_TEST: "1" });
    expect(result.code).toBe(2);
  });
  test("Arch-like host but no msb and no systemd: still NOT_VERIFIED", async () => {
    const root = join(work, "noarch-tools"); await mkdir(root);
    const osr = join(root, "os-release"); await writeFile(osr, "ID=arch\n");
    const empty = join(root, "bin"); await mkdir(empty);
    for (const name of ["grep", "sed", "cut", "head", "sort", "cat", "dirname", "mkdir", "date", "id", "uname", "timeout", "stat", "find", "realpath", "sha256sum"]) await symlink(Bun.which(name) ?? "/bin/false", join(empty, name));
    const result = await sh(["--out", join(root, "out")], { PATH: empty, HOME: root, HUM01_TEST: "1", HUM01_OS_RELEASE: osr });
    const rows = (await readFile(join(root, "out", "status.tsv"), "utf8")).trim().split("\n").map(line => line.split("\t"));
    expect(rows.find(row => row[0] === "1")?.[2]).toBe("missing_command_systemctl");
    expect(rows.find(row => row[0] === "4")?.[2]).toBe("missing_command_msb");
    expect(rows.find(row => row[0] === "6")?.[1]).toBe("NOT_VERIFIED");
    expect(result.code).toBe(2);
  });
});

describe("stand-in Arch host", () => {
  test("steps observed, nothing planted leaves, the credential is only stat-ed, the symlink launcher is skipped", async () => {
    const f = await archFixture("arch");
    const out = join(f.root, "out");
    const result = await sh(["--repo", f.repo, "--out", out], f.env);
    const rows = await rowsOf(out);
    expect(rows).toMatchObject({ "1": "OBSERVED", "2": "NOT_VERIFIED", "3": "NOT_VERIFIED", "4": "OBSERVED", "5": "OBSERVED", "6": "OBSERVED", "7": "OBSERVED", "8": "OBSERVED", h1: "OBSERVED", h3: "OBSERVED", h4: "OBSERVED", h5: "OBSERVED" });
    expect(result.code).toBe(2);
    const all = await allText(out, result.stdout + result.stderr);
    for (const planted of PLANTED) expect({ planted, leaked: all.includes(planted) }).toEqual({ planted, leaked: false });
    const unit = await readFile(join(out, "step1-unit.txt"), "utf8");
    expect(unit).toContain("WorkingDirectory=/srv/shared/cockpit"); expect(unit).toContain("ExecStart_executable=/x/bun"); expect(unit).not.toContain("argv");
    const vms = await readFile(join(out, "step4-vms.txt"), "utf8");
    expect(vms).toContain('name=codex-demo'); expect(vms).toContain("status=running"); expect(vms).not.toContain("env");
    expect(vms).toMatch(/json_fields_seen=\d+/);
    const launchers = await readFile(join(out, "step5-launchers.txt"), "utf8");
    expect(launchers).toContain("env_name=OPENAI_API_KEY"); expect(launchers).toContain("flag=-u"); expect(launchers).toContain("msb_subcommand=run");
    expect(launchers).toContain("skipped_symlink="); expect(launchers).toMatch(/unclassified_lines=\d+/);
    const vol = await readFile(join(out, "h5-volume-sources.txt"), "utf8");
    expect(vol).toContain("volume_source=/a"); expect(vol).toContain("volume_source=$HOME/.config/foo"); expect(vol).toContain("mount_source=/m/n");
    expect(await readFile(join(out, "h5-local-or-config.txt").replace("h5-local-or-config", "REPORT").replace("REPORT.txt", "REPORT.md"), "utf8")).toContain("a source mentioning .local or .config: yes");
    expect(await readFile(join(out, "step6-credentials-stat.txt"), "utf8")).toMatch(/type=regular file mode=600 .*path=.*\/auth\.json/);
    expect(await readFile(join(out, "h1-data-dir.txt"), "utf8")).toBe("COCKPIT_DATA_DIR=/srv/cockpit-data\n");
    expect(await readFile(join(out, "h1-env-key-names.txt"), "utf8")).toContain("env_key=COCKPIT_OTHER_KEY");
    expect(await readFile(join(out, "step7-cgls.txt"), "utf8")).toContain("unit=engineering-cockpit.service");
    expect(await readFile(join(out, "step8-vmm.txt"), "utf8")).toContain("pid=123 rss_kb=4096 etimes_s=77 comm=msb");
    const rawCalls = (await readFile(f.log, "utf8")).split("\n").filter(Boolean);
    const calls = rawCalls.filter(c => !c.startsWith("timeout "));
    expect(calls.filter(c => c.includes("VIOLATION"))).toEqual([]);
    expect(calls.filter(c => c.startsWith("systemctl")).every(c => c.startsWith("systemctl --user show "))).toBe(true);
    expect(calls.filter(c => c.startsWith("git"))).toEqual([`git -C ${f.home} rev-parse --is-inside-work-tree`]);
    expect(calls.filter(c => /\/(auth\.json|\.credentials\.json|oauth-token|token)(\s|$)/.test(c) && !/^stat\b/.test(c))).toEqual([]);
    expect(calls.some(c => c.startsWith("bun"))).toBe(false);
    expect(((await stat(join(out, ".work"))).mode & 0o777).toString(8)).toBe("700");
  });
  test("the manifest covers .work too", async () => {
    const f = await archFixture("arch-manifest");
    const out = join(f.root, "out");
    await sh(["--repo", f.repo, "--out", out], f.env);
    expect(await readFile(join(out, "MANIFEST.sha256"), "utf8")).toContain("./.work/");
  });
  test("an indented COCKPIT_DATA_DIR is found; an odd value format is not echoed", async () => {
    const f = await archFixture("arch-indent");
    await writeFile(join(f.home, ".config", "engineering-cockpit", "cockpit.env"), `  COCKPIT_DATA_DIR='/srv/d1'\n`);
    let out = join(f.root, "out1"); await sh(["--out", out], f.env);
    expect(await readFile(join(out, "h1-data-dir.txt"), "utf8")).toBe("COCKPIT_DATA_DIR=/srv/d1\n");
    await writeFile(join(f.home, ".config", "engineering-cockpit", "cockpit.env"), `COCKPIT_DATA_DIR=PLANT-E1 more\n`);
    out = join(f.root, "out2"); await sh(["--out", out], f.env);
    expect(await readFile(join(out, "h1-data-dir.txt"), "utf8")).toBe("COCKPIT_DATA_DIR=<unrecognised_value_format>\n");
  });
  test("compact JSON, plain text, and a VM called running-old that is stopped", async () => {
    let f = await archFixture("arch-json1", { msbList: '[{"name":"running-old","status":"stopped","env":"PLANT-ENV"}]' });
    let out = join(f.root, "out"); await sh(["--repo", f.repo, "--out", out], f.env);
    let rows = await rowsOf(out);
    expect(rows["4"]).toBe("OBSERVED"); expect(rows["8"]).toBe("NOT_VERIFIED");
    expect(await allText(out)).not.toContain("PLANT-ENV");
    f = await archFixture("arch-json2", { msbList: "NAME STATUS PLANT-ENV" });
    out = join(f.root, "out"); await sh(["--repo", f.repo, "--out", out], f.env);
    rows = await rowsOf(out);
    expect(rows["4"]).toBe("NOT_VERIFIED"); expect(rows["8"]).toBe("NOT_VERIFIED");
    expect(await allText(out)).not.toContain("PLANT-ENV");
  });
  test("a failing find never becomes OBSERVED (step 6)", async () => {
    const f = await archFixture("arch-find6");
    await writeFile(join(f.bin, "find"), `#!/bin/sh\nexit 1\n`, { mode: 0o755 });
    const out = join(f.root, "out"); await sh(["--out", out], f.env);
    const rows = await rowsOf(out);
    expect(rows["6"]).toBe("NOT_VERIFIED");
  });
});

describe("steps 2 and 3: execute checkout code only with the option and a matching manifest", () => {
  const callsOf = async (log: string) => (await readFile(log, "utf8")).split("\n").filter(Boolean);
  test("without the option, or without the hash, nothing from the checkout runs", async () => {
    const f = await archFixture("exec-none");
    let out = join(f.root, "o1"); await sh(["--repo", f.repo, "--out", out], f.env);
    expect((await rowsOf(out))["2"]).toBe("NOT_VERIFIED");
    out = join(f.root, "o2"); await sh(["--repo", f.repo, "--out", out, "--execute-installation-checkout-code"], f.env);
    const rows = await rowsOf(out);
    expect(rows["2"]).toBe("NOT_VERIFIED"); expect(rows["3"]).toBe("NOT_VERIFIED");
    expect((await readFile(join(out, "status.tsv"), "utf8"))).toContain("needs_manifest_sha256");
    out = join(f.root, "o3"); await sh(["--repo", f.repo, "--out", out, "--manifest-sha256", f.manifestSha], f.env);
    expect((await readFile(join(out, "status.tsv"), "utf8"))).toContain("needs_execute_installation_checkout_code_option");
    expect((await callsOf(f.log)).some(c => c.startsWith("bun"))).toBe(false);
  });
  test("a wrong hash, or a tree that differs from the manifest, executes nothing", async () => {
    const f = await archFixture("exec-bad");
    let out = join(f.root, "o1");
    await sh(["--repo", f.repo, "--out", out, "--execute-installation-checkout-code", "--manifest-sha256", "0".repeat(64)], f.env);
    expect(await readFile(join(out, "status.tsv"), "utf8")).toContain("manifest_hash_differs_from_the_given_value");
    await writeFile(join(f.repo, "scripts", "a.ts"), "export const tampered = 1\n");
    out = join(f.root, "o2");
    await sh(["--repo", f.repo, "--out", out, "--execute-installation-checkout-code", "--manifest-sha256", f.manifestSha], f.env);
    expect(await readFile(join(out, "status.tsv"), "utf8")).toContain("manifest_check_failed_the_tree_differs");
    expect((await callsOf(f.log)).some(c => c.startsWith("bun"))).toBe(false);
  });
  test("with both, the tools run directly with bun, only status/id survive, nothing is written in the repo", async () => {
    const f = await archFixture("exec-ok");
    const out = join(f.root, "out");
    const before = (await readdir(f.repo, { recursive: true })).sort();
    const result = await sh(["--repo", f.repo, "--out", out, "--execute-installation-checkout-code", "--manifest-sha256", f.manifestSha], f.env);
    const rows = await rowsOf(out);
    expect(rows["2"]).toBe("OBSERVED"); expect(rows["3"]).toBe("NOT_VERIFIED"); expect(rows["repo"]).toBe("OBSERVED");
    expect(result.code).toBe(2);
    const calls = await callsOf(f.log);
    expect(calls).toContain("bun --no-env-file scripts/service.ts doctor");
    expect(calls).toContain(`bun --no-env-file scripts/f1-acceptance.ts real-readonly ${out}/f1-real-readonly`);
    expect(calls.some(c => c.includes("with-login"))).toBe(false);
    expect(await readFile(join(out, "step2-doctor.txt"), "utf8")).toBe("PASS token_file\nWARN manager_env\n");
    expect(await readFile(join(out, "step3-f1-real-readonly.txt"), "utf8")).toContain("overall=NOT_VERIFIED");
    expect(await allText(out, result.stdout)).not.toContain("PLANT-DOC");
    expect((await readdir(f.repo, { recursive: true })).sort()).toEqual(before);
    expect(await readFile(join(out, "REPORT.md"), "utf8")).toContain("bun_source: path");
  });
  test("a write inside the repo is a FAIL; a find that fails is NOT_VERIFIED, not OBSERVED", async () => {
    let f = await archFixture("exec-dirty");
    await writeFile(join(f.bin, "bun"), `#!/bin/sh\n: > "${f.repo}/stray-file"\nexit 0\n`, { mode: 0o755 });
    let out = join(f.root, "out");
    let result = await sh(["--repo", f.repo, "--out", out, "--execute-installation-checkout-code", "--manifest-sha256", f.manifestSha], f.env);
    expect(result.code).toBe(1);
    expect(await readFile(join(out, "repo-touched.txt"), "utf8")).toContain("stray-file");
    f = await archFixture("exec-findfail");
    await writeFile(join(f.bin, "find"), `#!/bin/sh\ncase "$*" in *-newer*) exit 1;; esac\nexec /usr/bin/find "$@"\n`, { mode: 0o755 });
    out = join(f.root, "out");
    result = await sh(["--repo", f.repo, "--out", out, "--execute-installation-checkout-code", "--manifest-sha256", f.manifestSha], f.env);
    expect((await rowsOf(out))["repo"]).toBe("NOT_VERIFIED");
  });
  test("a bun inside the repo is used only inside the option, and PATH binaries inside the repo are never executed", async () => {
    const f = await archFixture("exec-repobin");
    await rm(join(f.bin, "bun"));
    await mkdir(join(f.repo, "tools", "runtime", "node_modules", ".bin"), { recursive: true });
    await writeFile(join(f.repo, "tools", "runtime", "node_modules", ".bin", "bun"), `#!/bin/sh\nprintf 'repo-bun %s\\n' "$*" >> '${f.log}'\nexit 0\n`, { mode: 0o755 });
    // without the option: not even --version
    let out = join(f.root, "o1"); await sh(["--repo", f.repo, "--out", out], f.env);
    expect(await readFile(f.log, "utf8")).not.toContain("repo-bun");
    // msb that resolves inside the repo is refused
    await writeFile(join(f.repo, "msb"), `#!/bin/sh\nprintf 'repo-msb\\n' >> '${f.log}'\n`, { mode: 0o755 });
    out = join(f.root, "o2"); await sh(["--repo", f.repo, "--out", out], { ...f.env, PATH: `${f.repo}:${f.env.PATH}` });
    expect(await readFile(f.log, "utf8")).not.toContain("repo-msb");
    expect((await rowsOf(out))["4"]).toBe("NOT_VERIFIED");
  });
});

describe("document", () => {
  test("carries the SHA-256 of this script, the manifest option and the verification step (criterion 7)", async () => {
    const doc = await readFile(join(import.meta.dir, "..", "docs", "arch", "hum-01.md"), "utf8");
    const hash = createHash("sha256").update(await readFile(SCRIPT)).digest("hex");
    expect(doc).toContain(hash);
    for (const needle of ["sha256sum", "--print", "--manifest-sha256", "--execute-installation-checkout-code", "MODO DE TESTE", "auth_failed"]) expect(doc).toContain(needle);
    expect(doc).toMatch(/\b[0-9a-f]{7,40}\b/);
  });
});
