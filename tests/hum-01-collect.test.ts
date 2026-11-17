import { afterAll, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * HUM-01 collector (OPS-01). The collector runs on the operator's Arch host; here it runs against stand-ins. What is proven:
 *  - --print executes nothing; the script text only holds commands of a closed set and none of the forbidden words;
 *  - redirections only go to the output directory; the output directory is private, new, outside any Git tree and the repo;
 *  - a credential file only receives `stat` (a sentinel in its content never appears, no tool is given its path to read);
 *  - without Arch/systemd/msb every step is NOT_VERIFIED and the exit code is 2 (this development VM);
 *  - on a stand-in Arch host the steps are OBSERVED, nothing inside the repo changes, values of variables are masked;
 *  - steps 2 and 3 stay NOT_VERIFIED unless the operator opts in.
 */
const SCRIPT = join(import.meta.dir, "..", "scripts", "hum-01-collect.sh");
const work = await mkdtemp(join(tmpdir(), "hum01-"));
afterAll(async () => { await rm(work, { recursive: true, force: true }); });
const source = await readFile(SCRIPT, "utf8");
const codeLines = source.split("\n").filter(line => !/^\s*#/.test(line)).map(line => line.replace(/\s#\s.*$/, ""));

const CLOSED_SET = ["systemctl", "msb", "nproc", "grep", "sed", "cut", "head", "sort", "cat", "ps", "stat", "find", "systemd-cgls", "timeout", "sha256sum", "id", "uname", "date", "dirname", "mkdir", "realpath", "git"];

async function sh(args: string[], env: Record<string, string>, cwd = work) {
  const child = Bun.spawn(["/bin/sh", SCRIPT, ...args], { cwd, env, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { stdout, stderr, code };
}

/** PATH holding ONLY logging shims for the closed set: any other external command is "not found" and breaks the step. */
async function shims(dir: string, log: string, overrides: Record<string, string> = {}) {
  await mkdir(dir, { recursive: true });
  for (const name of CLOSED_SET) {
    const real = ["/usr/bin/" + name, "/bin/" + name].find(path => Bun.file(path).size > 0);
    const body = overrides[name] ?? `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> '${log}'\nexec ${real ?? "/bin/false"} "$@"\n`;
    await writeFile(join(dir, name), body, { mode: 0o755 });
  }
}

const SENTINEL = "SENTINEL-CREDENTIAL-CONTENT-0123456789abcdef";

async function archFixture(name: string) {
  const root = join(work, name);
  const bin = join(root, "bin"); const log = join(root, "calls.log"); const home = join(root, "home"); const repo = join(root, "repo");
  await mkdir(root, { recursive: true }); await writeFile(log, "");
  const fake = (body: string) => `#!/bin/sh\n${body}\n`;
  await shims(bin, log, {
    systemctl: fake(`printf '%s\\n' "systemctl $*" >> '${log}'\n[ "$1 $2" = "--user show" ] || { echo VIOLATION >> '${log}'; exit 99; }\nprintf 'WorkingDirectory=/srv/shared/cockpit\\nActiveState=inactive\\nLoadState=loaded\\nExecStart={ path=/x/bun ; argv[]=/x/bun src/index.ts }\\nEnvironmentFiles=/home/u/.config/cockpit/env (ignore_errors=no)\\n'`),
    msb: fake(`printf '%s\\n' "msb $*" >> '${log}'\ncase "$*" in "--version") echo 'msb 0.3.0';; "--help") echo 'usage: msb [command]';; "list --format json") printf '[\\n  {\\n    "name": "codex-demo",\\n    "status": "running",\\n    "env": "TOKEN=SENTINEL-ENVVALUE"\\n  }\\n]\\n';; *) echo VIOLATION >> '${log}'; exit 99;; esac`),
    "systemd-cgls": fake(`printf '%s\\n' "systemd-cgls $*" >> '${log}'\ni=1; while [ $i -le 60 ]; do echo "line $i"; i=$((i+1)); done`),
    ps: fake(`printf '%s\\n' "ps $*" >> '${log}'\nprintf '123 4096 77 msb\\n999 1 1 bash\\n'`),
  });
  await mkdir(join(home, ".codex"), { recursive: true }); await mkdir(join(home, "sandboxes", "agent"), { recursive: true });
  await writeFile(join(home, ".codex", "auth.json"), SENTINEL, { mode: 0o600 });
  await mkdir(join(home, ".config", "engineering-cockpit"), { recursive: true });
  await writeFile(join(home, ".config", "engineering-cockpit", "cockpit.env"), `COCKPIT_DATA_DIR=/srv/cockpit-data\nexport COCKPIT_LOCAL_TOKEN_FILE=${SENTINEL}\nOTHER_SECRET=${SENTINEL}\n`, { mode: 0o600 });
  await writeFile(join(home, ".config", "engineering-cockpit", "token"), SENTINEL, { mode: 0o600 });
  await writeFile(join(home, "sandboxes", "agent", "codex-sandbox.sh"), `#!/bin/sh\nexport OPENAI_API_KEY=${SENTINEL}\nmsb -e BAR=hello --volume /a:/b -v $HOME/.config/foo:/c --mount type=bind,src=/m/n,dst=/d run x\nCODEX_HOME=/data/codex\n`, { mode: 0o755 });
  await mkdir(join(repo, "tools", "runtime", "node_modules", ".bin"), { recursive: true }); await mkdir(join(repo, "scripts"), { recursive: true });
  await writeFile(join(repo, ".bun-version"), "1.4.4\n");
  await writeFile(join(repo, "tools", "runtime", "node_modules", ".bin", "bun"), fake(`printf '%s\\n' "bun $*" >> '${log}'\n[ "$1" = "--version" ] && { echo 1.4.4; exit 0; }\necho "tool output; credential_in_process PASS"\n[ "$3" = real-readonly ] && exit 2\nexit 0`), { mode: 0o755 });
  const osr = join(root, "os-release"); await writeFile(osr, 'NAME="Arch Linux"\nID=arch\n');
  const proc = join(root, "proc"); await mkdir(join(proc, "pressure"), { recursive: true });
  await writeFile(join(proc, "meminfo"), "MemTotal: 4000000 kB\nMemAvailable: 3000000 kB\nSwapTotal: 0 kB\n");
  for (const name of ["cpu", "memory", "io"]) await writeFile(join(proc, "pressure", name), "some avg10=0.00 avg60=0.00 avg300=0.00 total=0\n");
  const env = { PATH: bin, HOME: home, HUM01_OS_RELEASE: osr, HUM01_PROC: proc };
  return { root, bin, log, home, repo, env };
}

describe("static", () => {
  test("parses as POSIX sh", async () => {
    const child = Bun.spawn(["/bin/sh", "-n", SCRIPT], { stderr: "pipe" });
    expect(await child.exited).toBe(0);
  });
  test("no forbidden verb appears as a word outside comments", () => {
    const forbidden = ["start", "stop", "restart", "reload", "kill", "remove", "create", "exec", "run", "login", "logout", "enable", "disable", "daemon-reload", "rm", "mv", "chmod", "chown"];
    for (const word of forbidden) {
      const re = new RegExp(`(?<![\\w-])${word}(?![\\w-])`, "i");
      const hits = codeLines.filter(line => re.test(line));
      expect({ word, hits }).toEqual({ word, hits: [] });
    }
  });
  test("every command given to the runner belongs to the closed set (or is the pinned bun)", () => {
    const calls = codeLines.map(line => /^\s*(?:if )?x\s+\S+\s+(\S+)/.exec(line)?.[1]?.replace(/;$/, "")).filter((value): value is string => Boolean(value));
    expect(calls.length).toBeGreaterThan(10);
    for (const command of calls) expect(command === '"$BUN"' || command === '"$_p"' || CLOSED_SET.includes(command)).toBe(true);
    for (const line of codeLines.filter(l => /x \S+ "\$_p"/.test(l))) expect(line).toMatch(/"\$_p" --version$/);
    for (const line of codeLines.filter(l => /x \S+ git /.test(l))) expect(line).toMatch(/git -C "\$HOME_DIR" rev-parse --is-inside-work-tree;/);
    // only `show` is ever given to systemctl; only --version, --help and `list --format json` to msb
    for (const line of codeLines.filter(l => /\bsystemctl\s+--user\b/.test(l))) expect(line).toMatch(/systemctl --user show /);
    const msb = codeLines.filter(l => /x \S+ msb /.test(l)).map(l => /x \S+ msb (.*?);/.exec(l)?.[1]);
    expect(msb.sort()).toEqual(["--help", "--version", "list --format json"]);
  });
  test("redirections only target the output directory or /dev/null", () => {
    for (const line of codeLines.filter(l => !/^\s*-e /.test(l) && !/^f_assign/.test(l))) {
      const stripped = line.replace(/'[^']*'/g, "''").replace(/2>&1|>&2/g, "");
      for (const match of stripped.matchAll(/>>?\s*("?)([^\s;|)]*)/g)) {
        const target = match[2] ?? "";
        expect({ line, ok: /^\$OUT\//.test(target) || target === "/dev/null" || /^\$_rcfile/.test(target) || /^\$OUT\/\.work/.test(target) || /^MANIFEST\.sha256$/.test(target) }).toEqual({ line, ok: true });
      }
    }
  });
  test("a credential path is only ever an argument of stat or find", () => {
    for (const line of codeLines.filter(l => /auth\.json|credentials|oauth-token/.test(l))) {
      expect(/\b(stat|find)\b/.test(line) || /^\s*(for _c in|LAUNCH_PATTERN=)/.test(line) || /\[ -e "\$_c" \]/.test(line)).toBe(true);
    }
    expect(source).not.toMatch(/sha256sum[^\n]*(auth|credential)/);
  });
});

describe("--print", () => {
  test("lists commands and executes nothing", async () => {
    const f = await archFixture("print");
    const outDir = join(work, "print", "never-created");
    const result = await sh(["--print", "--repo", f.repo, "--out", outDir], f.env);
    expect(result.code).toBe(0);
    for (const needle of ["systemctl --user show engineering-cockpit.service", "msb --version", "msb --help", "msb list --format json", "nproc", "pressure/cpu", "systemd-cgls --user --no-pager", "ps -eo pid=,rss=,etimes=,comm=", "scripts/service.ts doctor", "real-readonly"]) expect(result.stdout).toContain(needle);
    expect(await readFile(f.log, "utf8")).toBe("");
    await expect(stat(outDir)).rejects.toThrow();
  });
});

describe("output directory", () => {
  test("refuses: not absolute, existing, inside the repo, inside a Git tree; accepts a new private one", async () => {
    const f = await archFixture("outdir");
    expect((await sh(["--out", "relative"], f.env)).code).toBe(64);
    await mkdir(join(work, "outdir", "exists"));
    expect((await sh(["--out", join(work, "outdir", "exists")], f.env)).code).toBe(64);
    expect((await sh(["--repo", f.repo, "--out", join(f.repo, "out")], f.env)).code).toBe(64);
    await mkdir(join(work, "outdir", "tree", ".git"), { recursive: true });
    const inTree = await sh(["--out", join(work, "outdir", "tree", "out")], f.env);
    expect(inTree.code).toBe(64); expect(inTree.stderr).toContain("Git tree");
    await mkdir(join(work, "outdir", "tree2", ".git"), { recursive: true }); await mkdir(join(work, "outdir", "tree2", "sub"));
    expect((await sh(["--out", join(work, "outdir", "tree2", "sub", "out")], f.env)).code).toBe(64);
    expect((await sh([], f.env)).code).toBe(64);
    const ok = await sh(["--out", join(work, "outdir", "fresh")], f.env);
    expect([0, 2]).toContain(ok.code);
    expect(((await stat(join(work, "outdir", "fresh"))).mode & 0o777).toString(8)).toBe("700");
  });
});

describe("outside an Arch host (this VM): criterion 5", () => {
  test("exit 2 and every step NOT_VERIFIED, with a manifest", async () => {
    const root = join(work, "novm"); await mkdir(root);
    const osr = join(root, "os-release"); await writeFile(osr, "ID=debian\n");
    const result = await sh(["--out", join(root, "out")], { PATH: "/usr/bin:/bin", HOME: root, HUM01_OS_RELEASE: osr });
    expect(result.code).toBe(2);
    const rows = (await readFile(join(root, "out", "status.tsv"), "utf8")).trim().split("\n").map(line => line.split("\t"));
    expect(rows.map(row => row[0])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "h1", "h3", "h4", "h5"]);
    expect(rows.every(row => row[1] === "NOT_VERIFIED")).toBe(true);
    expect(await readFile(join(root, "out", "REPORT.md"), "utf8")).not.toContain("PASS");
    expect(await readFile(join(root, "out", "MANIFEST.sha256"), "utf8")).toContain("REPORT.md");
  });
  test("with the real default os-release of this VM it is also exit 2 (no msb here)", async () => {
    const root = join(work, "novm2"); await mkdir(root);
    const result = await sh(["--out", join(root, "out")], { PATH: "/usr/bin:/bin", HOME: root });
    expect(result.code).toBe(2);
  });
  test("Arch-like host but no msb and no systemd: still NOT_VERIFIED, never a pass", async () => {
    const root = join(work, "noarch-tools"); await mkdir(root);
    const osr = join(root, "os-release"); await writeFile(osr, "ID=arch\n");
    const empty = join(root, "bin"); await mkdir(empty);
    for (const name of ["grep", "sed", "cut", "head", "sort", "cat", "dirname", "mkdir", "date", "id", "uname", "timeout", "stat", "find"]) await symlink(Bun.which(name) ?? "/bin/false", join(empty, name));
    const result = await sh(["--out", join(root, "out")], { PATH: empty, HOME: root, HUM01_OS_RELEASE: osr });
    const rows = (await readFile(join(root, "out", "status.tsv"), "utf8")).trim().split("\n").map(line => line.split("\t"));
    expect(rows.find(row => row[0] === "1")?.[2]).toBe("missing_command_systemctl");
    expect(rows.find(row => row[0] === "4")?.[2]).toBe("missing_command_msb");
    expect(rows.find(row => row[0] === "6")?.[1]).toBe("NOT_VERIFIED");
    expect(result.code).toBe(2);
  });
});

describe("stand-in Arch host", () => {
  test("steps 1 and 4 to 8 observed; 2 and 3 not without the opt-in; no secret value, no credential read", async () => {
    const f = await archFixture("arch");
    const out = join(f.root, "out");
    const result = await sh(["--repo", f.repo, "--out", out], f.env);
    const rows = Object.fromEntries((await readFile(join(out, "status.tsv"), "utf8")).trim().split("\n").map(line => { const c = line.split("\t"); return [c[0]!, c[1]!]; }));
    expect(rows).toMatchObject({ "1": "OBSERVED", "2": "NOT_VERIFIED", "3": "NOT_VERIFIED", "4": "OBSERVED", "5": "OBSERVED", "6": "OBSERVED", "7": "OBSERVED", "8": "OBSERVED", h1: "OBSERVED", h3: "OBSERVED", h4: "OBSERVED", h5: "OBSERVED" });
    expect(await readFile(join(out, "h1-data-dir.txt"), "utf8")).toBe("COCKPIT_DATA_DIR=/srv/cockpit-data\n");
    const names = await readFile(join(out, "h1-env-key-names.txt"), "utf8");
    expect(names).toContain("OTHER_SECRET="); expect(names).not.toContain("SENTINEL");
    expect(await readFile(join(out, "h1-token-stat.txt"), "utf8")).toMatch(/regular file 600 /);
    expect(await readFile(join(out, "h3-resolve.txt"), "utf8")).toMatch(/== msb at (\S+)\nroot 755 \1\n\1\nroot 755 \1\nmsb 0\.3\.0/);
    expect(await readFile(join(out, "h4-home-git.txt"), "utf8")).toContain("false");
    const vols = await readFile(join(out, "h5-volume-sources.txt"), "utf8");
    expect(vols).toContain("/a"); expect(vols).toContain("$HOME/.config/foo"); expect(vols).toContain("src=/m/n");
    expect(await readFile(join(out, "h5-local-or-config.txt"), "utf8")).toContain(".config");
    expect(result.code).toBe(2);
    const all = (await Promise.all((await readdir(out)).filter(n => !n.startsWith(".")).map(n => readFile(join(out, n), "utf8").catch(() => "")))).join("\n") + result.stdout + result.stderr;
    expect(all).not.toContain("SENTINEL");
    expect(all).toContain("WorkingDirectory=/srv/shared/cockpit");
    expect(all).toContain("codex-demo");
    expect(await readFile(join(out, "step5-launchers.txt"), "utf8")).toMatch(/OPENAI_API_KEY=<masked>/);
    expect(await readFile(join(out, "step5-launchers.txt"), "utf8")).toMatch(/-e BAR=<masked>/);
    expect(await readFile(join(out, "step6-credentials-stat.txt"), "utf8")).toMatch(/regular file 600 .*\/auth\.json/);
    expect(await readFile(join(out, "step7-cgls.txt"), "utf8").then(t => t.trim().split("\n").length)).toBe(40);
    expect(await readFile(join(out, "step8-vmm.txt"), "utf8")).toContain("123 4096 77 msb");
    expect(await readFile(join(out, "step8-vmm.txt"), "utf8")).not.toContain("bash");
    const calls = (await readFile(f.log, "utf8")).split("\n").filter(Boolean);
    expect(calls.filter(c => c.includes("VIOLATION"))).toEqual([]);
    expect(calls.filter(c => c.startsWith("systemctl")).every(c => c.startsWith("systemctl --user show "))).toBe(true);
    expect(calls.filter(c => c.startsWith("msb")).sort()).toEqual(["msb --help", "msb --version", "msb --version", "msb list --format json"]);
    expect(calls.filter(c => c.startsWith("git"))).toEqual([`git -C ${f.home} rev-parse --is-inside-work-tree`]);
    // no tool except stat/find is ever handed a credential path
    expect(calls.map(c => c.replace(/^timeout \d+ /, "")).filter(c => /\/(auth\.json|\.credentials\.json|oauth-token|token)(\s|$)/.test(c) && !/^stat\b/.test(c))).toEqual([]);
    expect(calls.some(c => c.startsWith("bun"))).toBe(false);
  });
  test("a VM name list without any recognisable field, or no running VM, leaves steps 4/8 NOT_VERIFIED", async () => {
    const f = await archFixture("arch-novm");
    await writeFile(join(f.bin, "msb"), `#!/bin/sh\ncase "$*" in "--version") echo v;; "--help") echo h;; *) echo '[]';; esac\n`, { mode: 0o755 });
    const out = join(f.root, "out");
    await sh(["--repo", f.repo, "--out", out], f.env);
    const rows = Object.fromEntries((await readFile(join(out, "status.tsv"), "utf8")).trim().split("\n").map(line => { const c = line.split("\t"); return [c[0]!, c[1]!]; }));
    expect(rows["4"]).toBe("NOT_VERIFIED"); expect(rows["8"]).toBe("NOT_VERIFIED");
  });
  test("steps 2 and 3 only with --allow-token-format-read; bun is called directly; nothing is written in the repo", async () => {
    const f = await archFixture("arch-bun");
    const out = join(f.root, "out");
    const before = (await readdir(f.repo, { recursive: true })).sort();
    const result = await sh(["--repo", f.repo, "--out", out, "--allow-token-format-read"], f.env);
    const rows = Object.fromEntries((await readFile(join(out, "status.tsv"), "utf8")).trim().split("\n").map(line => { const c = line.split("\t"); return [c[0]!, c[1]!]; }));
    expect(rows["2"]).toBe("OBSERVED");
    expect(rows["3"]).toBe("NOT_VERIFIED"); // the tool's own overall NOT_VERIFIED (exit 2) never becomes a pass
    expect(rows["repo"]).toBe("OBSERVED");
    expect(result.code).toBe(2);
    const calls = (await readFile(f.log, "utf8")).split("\n");
    expect(calls).toContain("bun --no-env-file scripts/service.ts doctor");
    expect(calls).toContain(`bun --no-env-file scripts/f1-acceptance.ts real-readonly ${out}/f1-real-readonly`);
    expect(calls.some(c => c.includes("with-login"))).toBe(false);
    expect((await readdir(f.repo, { recursive: true })).sort()).toEqual(before);
  });
  test("a write inside the repo is detected as FAIL", async () => {
    const f = await archFixture("arch-dirty");
    await writeFile(join(f.repo, "tools", "runtime", "node_modules", ".bin", "bun"), `#!/bin/sh\n[ "$1" = "--version" ] && { echo 1.4.4; exit 0; }\n: > "${f.repo}/stray-file"\nexit 0\n`, { mode: 0o755 });
    const out = join(f.root, "out");
    const result = await sh(["--repo", f.repo, "--out", out, "--allow-token-format-read"], f.env);
    expect(result.code).toBe(1);
    expect(await readFile(join(out, "repo-touched.txt"), "utf8")).toContain("stray-file");
  });
});

describe("document", () => {
  test("carries the SHA-256 of this script and the verification step (criterion 7)", async () => {
    const doc = await readFile(join(import.meta.dir, "..", "docs", "arch", "hum-01.md"), "utf8");
    const hash = createHash("sha256").update(await readFile(SCRIPT)).digest("hex");
    expect(doc).toContain(hash);
    expect(doc).toMatch(/sha256sum/);
    expect(doc).toMatch(/--print/);
    expect(doc).toMatch(/\b[0-9a-f]{7,40}\b/);
  });
});
void chmod;
