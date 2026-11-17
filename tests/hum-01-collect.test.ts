import { afterAll, describe, expect, test } from "bun:test";
import { link, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * HUM-01 collector (OPS-01, round 3: minimal). The collector runs on the operator's Arch host; here it runs against
 * stand-ins, always with HUM01_TEST=1 (this VM runs as root), with fake tools on a test PATH. What is proven:
 *  - a static check over every command of the script (case items, if/for bodies, one-line functions included) passes, and
 *    the 21 mutations of review rounds 1 and 2 (plus a few more) are rejected;
 *  - nothing from a Git tree is executed; only counts, vocabulary words and validated paths leave; credentials only get stat;
 *  - test mode is visible in every artifact and in the exit code; outside Arch every step is NOT_VERIFIED and the exit is 2.
 */
const SCRIPT = join(import.meta.dir, "..", "scripts", "hum-01-collect.sh");
const DOC = join(import.meta.dir, "..", "docs", "arch", "hum-01.md");
const work = await mkdtemp(join(tmpdir(), "hum01-"));
afterAll(async () => { if (!process.env.KEEP) await rm(work, { recursive: true, force: true }); else console.log("KEPT", work); });
const source = await readFile(SCRIPT, "utf8");

// ------------------------------------------------------------------------------------------------------ static checker
// The executor x() is pinned: its text must be exactly this, and it is the only place where "$@" runs and $( ) appears.
const X_BODY = `x() {
  XDEST=$1
  shift
  if [ "$PRINT" = yes ]; then
    printf ' %s' '' "$@"
    printf '\\n'
    R_OUT=
    XRC=0
    return 0
  fi
  if [ "$XDEST" = - ]; then
    R_OUT=$("$@" 2>/dev/null </dev/null)
    XRC=$?
  else
    "$@" 2>/dev/null </dev/null >"$OUT/MANIFEST.sha256"
    XRC=$?
  fi
}
`;
const TOOLS = ["systemctl", "stat", "grep", "cut", "wc", "cat", "ps", "nproc", "command", "realpath", "git", "msb", "sha256sum", "date", "id", "mkdir"];
const EXACT: Record<string, string[]> = {
  systemctl: ["--user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState -p LoadState"],
  cut: ['-c 1-4096 "$ENV_FILE"'],
  wc: ['-l "$L"'],
  cat: ['"$OS_RELEASE"', '"$PROC/meminfo"', '"$PROC/pressure/cpu"', '"$PROC/pressure/memory"', '"$PROC/pressure/io"'],
  ps: ["-eo rss=,comm="],
  nproc: [""],
  git: ['-C "$HOME_DIR" rev-parse --is-inside-work-tree'],
  msb: ["--version", "--help", "list"],
  sha256sum: ["-- $FILES"],
  date: ["-u +%Y%m%dT%H%M%SZ"],
  id: ["-u"],
  mkdir: ['-m 700 -- "$OUT"'],
  command: ["-v realpath", '-v "$T"', '-V "$T"'],
  realpath: ['-- "$R_P"', '-- "$R_T"', '-- "${OUT%/*}/"', '-- "$HOME_DIR"', '-- "$HOME_DIR/$D"'],
  stat: [`-c '%F|%a|%U|%G|%h|%s|%Y' -- "$L"`, `-c '%F|%a|%U|%G|%h|%s|%Y' -- "$CRED"`, `-c '%F|%a|%U|%G|%h|%s|%Y' -- "$ENV_FILE"`, `-c '%U|%a' -- "$R_P"`, `-c '%U|%a' -- "$R_T"`],
};
const BUILTINS = new Set(["printf", "[", "set", "shift", "exit", "return", "continue", "break", "umask", "cd", "unset"]);
// Variables that decide where the collector reads, writes or what it trusts: assigned once in the declared block, and
// elsewhere only by these exact assignments and loops (each at most once).
const PROTECTED = new Set(["OUT", "FILE", "TOOLS_OK", "HOME_DIR", "ENV_FILE", "OS_RELEASE", "PROC", "L", "D", "T"]);
const ALLOWED_PROTECTED = ["OUT=$2", "OUT=${OUT:-<parent>/<out>}", 'OUT="${OKV%/}/${OUT##*/}"', "TOOLS_OK=' realpath'", 'TOOLS_OK="$TOOLS_OK $T"',
  "OS_RELEASE=${HUM01_OS_RELEASE:-/etc/os-release}", "PROC=${HUM01_PROC:-/proc}", "L='<L>'",
  'for L in "$HOME_DIR/$D"/*sandbox*.sh', "for D in sandboxes/agent bin .local/bin", "for T in command printf cd umask realpath systemctl stat grep cut wc cat ps nproc git msb sha256sum date id mkdir",
  "for T in systemctl stat grep cut wc cat ps nproc git msb sha256sum date id mkdir", "for T in bun msb"];
// Every call of a validator on raw text, exactly as it stands (a new call, or one more copy of an old one, is a violation).
const VALIDATOR_CALLS = [
  ...Array(2).fill('ok num "${R_S%%|*}"'), 'ok name "${R_S%%|*}"', 'ok name "${R_S%%|*}"', 'ok num "${R_S%%|*}"', 'ok num "$R_S"', 'ok num "${R_OUT%% *}"',
  'ok num "$R_OUT"', 'ok path "$R_OUT"', 'ok name "$R_OUT"', 'ok path "${R_LN#WorkingDirectory=}"', 'ok path "${R_V%% *}"', 'ok path "${R_V%% *}"', 'ok dec "${R_V#v}"',
  'parse_stat "$R_OUT"', 'parse_stat "$R_OUT"', 'ok dec "${R_V%% *}"', 'ok num "$R_OUT"', 'ok num "${R_S% kB}"', 'ok num "${R_S% kB}"', 'ok num "$R_V"',
  'parse_stat "$R_OUT"', 'ok num "$R_OUT"', 'ok num "$R_OUT"', 'ok path "$R_V"', 'ok path "$R_P"', 'ok path "$R_T"', 'ok name "${R_OUT%%|*}"', 'ok num "${R_OUT#*|}"',
  'ok name "${R_OUT%%|*}"', 'ok num "${R_OUT#*|}"'].sort();
const LEADING = new Set(["if", "then", "else", "elif", "while", "until", "do", "!", "{", "}", "fi", "done", "esac"]);
const CRED_RE = /auth\.json|\.credentials|oauth-token|\/token\b/;
const OUTPUT_FUNCS = new Set(["put", "status", "die"]);

type Seg = { words: string[]; line: number };
type Redir = { op: string; target: string; line: number };
function parseShell(text: string) {
  const segs: Seg[] = []; const redirs: Redir[] = []; const problems: string[] = []; const functions = new Set<string>();
  let words: string[] = []; let cur = ""; let line = 1; let segLine = 1; let caseDepth = 0; let expectPattern = false;
  const endSeg = () => { endWord(); if (words.length) segs.push({ words, line: segLine }); words = []; segLine = line; };
  function endWord() {
    if (cur === "") return;
    words.push(cur); cur = "";
    const n = words.length;
    if (n >= 3 && words[n - 1] === "in" && words[n - 3] === "case") { const w = words; words = []; segs.push({ words: w, line: segLine }); caseDepth++; expectPattern = true; }
  }
  const problem = (what: string) => problems.push(`${what} (line ${line})`);
  const closeParen = (j: number): number => { let depth = 0; for (; j < text.length; j++) { if (text[j] === "(") depth++; else if (text[j] === ")") { depth--; if (depth === 0) return j; } } return text.length; };
  const readDollar = (j: number): number => { // text[j] === "$"
    if (text.startsWith("$((", j)) {
      const end = closeParen(j + 1); const inner = text.slice(j + 3, end - 1);
      if (!/^[A-Za-z0-9_ +-]*$/.test(inner) || /R_/.test(inner)) problem(`arithmetic content: ${inner}`);
      cur += text.slice(j, end + 1); return end + 1;
    }
    if (text[j + 1] === "(") { problem("command substitution outside x"); const end = closeParen(j + 1); cur += "$(?)"; return end + 1; }
    if (text[j + 1] === "{") {
      let k = j + 2; let depth = 1;
      while (k < text.length && depth > 0) {
        const c = text[k]!;
        if (c === "\\") { k += 2; continue; }
        if (c === "'") { k = text.indexOf("'", k + 1) + 1; continue; }
        if (c === "`") problem("backtick");
        if (c === "$" && text[k + 1] === "(") problem("command substitution in ${}");
        if (c === "{") depth++; else if (c === "}") depth--;
        k++;
      }
      cur += text.slice(j, k); return k;
    }
    cur += "$"; return j + 1;
  };
  const readDouble = (j: number): number => {
    cur += '"'; let k = j + 1;
    while (k < text.length && text[k] !== '"') {
      const c = text[k]!;
      if (c === "\\") { cur += text.slice(k, k + 2); k += 2; continue; }
      if (c === "`") { problem("backtick"); k++; continue; }
      if (c === "$") { k = readDollar(k); continue; }
      if (c === "\n") line++;
      cur += c; k++;
    }
    cur += '"'; return k + 1;
  };
  let i = 0;
  while (i < text.length) {
    if (expectPattern) {
      while (/[\s]/.test(text[i] ?? "")) { if (text[i] === "\n") line++; i++; }
      if (i >= text.length) break;
      segLine = line;
      if (text.startsWith("esac", i) && !/[A-Za-z0-9_]/.test(text[i + 4] ?? "")) { expectPattern = false; caseDepth--; cur = "esac"; i += 4; continue; }
      while (i < text.length && text[i] !== ")") {
        if (text[i] === "\\") { i += 2; continue; }
        if (text[i] === "'") { i = text.indexOf("'", i + 1) + 1; continue; }
        if (text[i] === '"') { i = text.indexOf('"', i + 1) + 1; continue; }
        if (text[i] === "\n") { problem("newline in a case pattern"); line++; }
        i++;
      }
      i++; expectPattern = false; continue;
    }
    const c = text[i]!; const n = text[i + 1];
    if (c === "\\") { if (n === "\n") { line++; i += 2; continue; } cur += c + (n ?? ""); i += 2; continue; }
    if (c === "'") { const e = text.indexOf("'", i + 1); for (const ch of text.slice(i, e)) if (ch === "\n") line++; cur += text.slice(i, e + 1); i = e + 1; continue; }
    if (c === '"') { i = readDouble(i); continue; }
    if (c === "`") { problem("backtick"); i++; continue; }
    if (c === "$") { i = readDollar(i); continue; }
    if (c === "#" && cur === "") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === " " || c === "\t") { endWord(); i++; continue; }
    if (c === "\n") { endSeg(); line++; segLine = line; i++; continue; }
    if (c === ";") { if (n === ";") { endSeg(); if (caseDepth === 0) problem(";; outside case"); expectPattern = true; i += 2; } else { endSeg(); i++; } continue; }
    if (c === "&") { if (n === "&") { endSeg(); i += 2; } else { problem("background &"); endSeg(); i++; } continue; }
    if (c === "|") { if (n === "|") { endSeg(); i += 2; } else { problem("pipe"); endSeg(); i++; } continue; }
    if (c === ">" || c === "<") {
      if (/^\d+$/.test(cur)) cur = "";
      let j = i + 1; let op = c;
      if (text[j] === ">" && c === ">") { op = ">>"; j++; }
      if (text[j] === "&") { op += "&"; j++; }
      while (text[j] === " ") j++;
      let target = "";
      while (j < text.length && !/[\s;|&)]/.test(text[j]!)) {
        if (text[j] === '"' || text[j] === "'") { const q = text[j]!; const e = text.indexOf(q, j + 1); target += text.slice(j, e + 1); j = e + 1; } else { target += text[j]; j++; }
      }
      redirs.push({ op, target, line }); i = j; continue;
    }
    if (c === "(") {
      if (n === ")" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(cur)) { functions.add(cur); cur = ""; i += 2; continue; }
      problem("subshell or grouping parenthesis"); i++; continue;
    }
    if (c === ")") { problem("unexpected )"); i++; continue; }
    cur += c; i++;
  }
  endSeg();
  if (caseDepth !== 0) problems.push("unbalanced case");
  return { segs, redirs, problems, functions };
}

function violations(text: string): string[] {
  const out: string[] = [];
  const xCount = text.split(X_BODY).length - 1;
  if (xCount !== 1) return [`the executor x() is not the pinned text (${xCount} copies)`];
  const rest = text.replace(X_BODY, "\n".repeat(X_BODY.split("\n").length - 1));
  const begin = rest.indexOf("# >>> declared variables"); const end = rest.indexOf("# <<< declared variables");
  if (begin < 0 || end < begin) return ["no declared-variables block"];
  const declared = new Set<string>();
  for (const seg of parseShell(rest.slice(begin, end)).segs) for (const w of seg.words) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(w); if (m) declared.add(m[1]!); else out.push(`declared block holds a command: ${w}`);
  }
  const { segs, redirs, problems, functions } = parseShell(rest);
  const blockFirst = rest.slice(0, begin).split("\n").length; const blockLast = rest.slice(0, end).split("\n").length;
  const seenProtected = new Map<string, number>(); const validatorCalls: string[] = [];
  const protectedUse = (text: string, at: string) => {
    const n = (seenProtected.get(text) ?? 0) + 1; seenProtected.set(text, n);
    if (!ALLOWED_PROTECTED.includes(text) || n > 1) out.push(`protected variable set outside the declared block: ${text} ${at}`);
  };
  out.push(...problems);
  functions.add("x");
  const FILES = new Set(/FILES='([^']*)'/.exec(text)?.[1]?.split("\n") ?? []);
  // variables that hold a credential path (directly, through a loop list, or through another such variable)
  const credVars = new Set<string>();
  const refs = (w: string, names: Iterable<string>) => [...names].some(v => new RegExp(`\\$\\{?${v}(?![A-Za-z0-9_])`).test(w));
  const credRef = (w: string) => CRED_RE.test(w.replace(/["'\\]/g, "")) || refs(w, credVars); // quotes may split a path
  for (let round = 0; round < 3; round++) for (const s of segs) {
    const w = s.words.filter(x => !LEADING.has(x));
    if (w[0] === "for" && w.slice(3).some(credRef)) credVars.add(w[1]!);
    for (const a of w) { const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(a); if (m && credRef(m[2]!)) credVars.add(m[1]!); }
  }
  const rawRef = (w: string) => /\$\{?R_/.test(w);
  for (const r of redirs) {
    const okWrite = r.target === '"$OUT/status.tsv"' || r.target === '"$OUT/REPORT.md"' || r.target === '"$OUT/$1"' || r.target === "/dev/null";
    if ((r.op === ">" || r.op === ">>") && !okWrite) out.push(`redirect write to ${r.target} (line ${r.line})`);
    if (r.op === ">&" && r.target !== "2") out.push(`redirect >&${r.target} (line ${r.line})`);
    if (r.op === "<" || r.op === "<&") out.push(`redirect read from ${r.target} (line ${r.line})`);
    if (r.target.includes("..")) out.push(`redirect with .. (line ${r.line})`);
  }
  if ((rest.match(/"\$OUT\/\$1"/g) ?? []).length !== 1 || !/^put\(\) \{ \[ "\$PRINT" = yes \] \|\| printf '%s\\n' "\$2" >> "\$OUT\/\$1"; \}$/m.test(rest)) out.push('"$OUT/$1" is used outside put()');
  for (const seg of segs) {
    const at = `(line ${seg.line})`;
    let w = [...seg.words];
    while (w.length && LEADING.has(w[0]!)) w.shift();
    if (!w.length) continue;
    const assigns: string[] = [];
    while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]!)) assigns.push(w.shift()!);
    for (const a of assigns) {
      const name = a.slice(0, a.indexOf("="));
      if (!declared.has(name)) out.push(`assignment to an undeclared variable ${name} ${at}`);
      if (!name.startsWith("R_") && rawRef(a)) out.push(`raw value copied into ${name} ${at}`);
      if (PROTECTED.has(name) && (seg.line < blockFirst || seg.line > blockLast)) protectedUse(a, at);
    }
    if (assigns.length && w.length) { out.push(`assignment prefix before a command ${at}`); continue; }
    if (!w.length) continue;
    const [first, ...args] = w as [string, ...string[]];
    if (first === "for") {
      if (!declared.has(args[0]!)) out.push(`loop over an undeclared variable ${args[0]} ${at}`);
      if (args[1] !== "in") out.push(`for without in ${at}`);
      if (PROTECTED.has(args[0]!)) protectedUse(w.join(" "), at);
      continue;
    }
    if (first === "case") { continue; }
    const credArgs = args.filter(credRef);
    if (first === "x") {
      const [dest, tool, ...targs] = args;
      if (dest !== "-" && dest !== "MANIFEST.sha256") out.push(`x destination ${dest} ${at}`);
      if (!tool || !TOOLS.includes(tool)) { out.push(`command outside the closed set: ${tool} ${at}`); continue; }
      const a = targs.join(" ");
      if (tool === "grep") {
        let k = 0; const flags: string[] = [];
        while (k < targs.length && /^-[cqFE]$/.test(targs[k]!)) flags.push(targs[k++]!);
        const pattern = targs[k++]; const file = targs[k++];
        if (!flags.includes("-c") && !flags.includes("-q")) out.push(`grep that prints lines ${at}`);
        if (!pattern || !/^'[^']*'$/.test(pattern)) out.push(`grep pattern not a constant ${at}`);
        if (file !== '"$L"' && file !== '"$ENV_FILE"') out.push(`grep operand ${file} ${at}`);
        if (k !== targs.length) out.push(`grep extra arguments ${at}`);
      } else if (!EXACT[tool]!.includes(a)) out.push(`${tool} arguments not in the closed list: ${a} ${at}`);
      if (credArgs.length && tool !== "stat") out.push(`credential path given to ${tool} ${at}`);
      continue;
    }
    if (credArgs.length) {
      const testOk = first === "[" && args.every((x, k) => !credRef(x) || ["-e", "-L", "-f"].includes(args[k - 1] ?? ""));
      if (!testOk) out.push(`credential path given to ${first} ${at}`);
    }
    if (BUILTINS.has(first)) {
      const a = args.join(" ");
      if (first === "printf" && args.some(rawRef)) out.push(`raw value printed ${at}`);
      if (first === "[" && args[args.length - 1] !== "]") out.push(`[ without ] ${at}`);
      if (first === "set" && !args.every(x => ["-u", "-f", "+f"].includes(x))) out.push(`set ${a} ${at}`);
      if (first === "cd" && a !== '-P "${R_P%/*}/"' && a !== '"$OUT"') out.push(`cd ${a} ${at}`);
      if (["exit", "return", "shift"].includes(first) && !/^\d{0,2}$/.test(a)) out.push(`${first} ${a} ${at}`);
      if (["continue", "break"].includes(first) && a !== "") out.push(`${first} ${a} ${at}`);
      if (first === "umask" && a !== "077") out.push(`umask ${a} ${at}`);
      if (first === "unset" && args.join(" ") !== "-f command printf cd umask realpath systemctl stat grep cut wc cat ps nproc git msb sha256sum date id mkdir") out.push(`unset ${args.join(" ")} ${at}`);
      continue;
    }
    if (functions.has(first)) {
      if (first === "ok" || first === "parse_stat") validatorCalls.push(w.join(" "));
      if (OUTPUT_FUNCS.has(first) && args.some(rawRef)) out.push(`raw value given to ${first} ${at}`);
      if (first === "put" && !FILES.has(args[0]!)) out.push(`put to a file outside FILES: ${args[0]} ${at}`);
      continue;
    }
    out.push(`command outside the closed set: ${first} ${at}`);
  }
  if (JSON.stringify(validatorCalls.sort()) !== JSON.stringify(VALIDATOR_CALLS)) out.push(`validator calls differ from the enumerated list: ${validatorCalls.filter(c => !VALIDATOR_CALLS.includes(c)).join(" | ") || "a count changed"}`);
  return out;
}
const codeLines = (text: string) => text.split("\n").filter(line => !/^\s*#/.test(line)).map(line => line.replace(/\s#\s.*$/, ""));
const FORBIDDEN = ["start", "stop", "restart", "reload", "kill", "remove", "create", "exec", "run", "login", "logout", "enable", "disable", "daemon-reload", "rm", "mv", "chmod", "chown"];
const forbiddenHits = (text: string) => FORBIDDEN.flatMap(word => codeLines(text).filter(line => new RegExp(`(?<![\\w-])${word}(?![\\w-])`, "i").test(line)).map(line => `${word}: ${line.trim()}`));

describe("static", () => {
  test("parses as POSIX sh (dash and bash --posix)", async () => {
    for (const shell of [["/bin/sh", "-n"], ["bash", "--posix", "-n"]]) {
      const child = Bun.spawn([...shell, SCRIPT], { stderr: "pipe" });
      expect({ shell: shell[0], code: await child.exited }).toEqual({ shell: shell[0], code: 0 });
    }
  });
  test("the static check finds nothing in the collector", () => { expect(violations(source)).toEqual([]); });
  test("bun appears in the code only as a name looked up by h3, never as a command", () => {
    expect(codeLines(source).filter(line => /(?<![\w./-])bun(?![\w-])/.test(line.replace(/'[^']*'/g, "''"))).map(line => line.trim())).toEqual(["for T in bun msb; do"]);
  });
  test("no forbidden verb appears as a word in any code line (criterion 2)", () => { expect(forbiddenHits(source)).toEqual([]); });
  test("no sed, awk, sort, find, xargs, eval, source, sh -c, tee, env, export, timeout or bun anywhere in the code", () => {
    for (const word of ["sed", "awk", "sort", "find", "xargs", "eval", "source", "tee", "env", "export", "timeout", "head", "tail"]) {
      const hits = codeLines(source).filter(line => new RegExp(`(?<![\\w./-])${word}(?![\\w-])`).test(line.replace(/'[^']*'/g, "''")));
      expect({ word, hits }).toEqual({ word, hits: [] });
    }
  });

  const after = (marker: string, line: string) => { expect(source).toContain(marker); return marker === STEP1 ? source.replace(marker, `${line}\n${marker}`) : source.replace(marker, `${marker}\n${line}`); };
  const swap = (from: string, to: string) => { expect(source).toContain(from); return source.replace(from, to); };
  const STEP1 = "begin 1 'where the service runs";
  const CRED_STAT = `x - stat -c '%F|%a|%U|%G|%h|%s|%Y' -- "$CRED"`;
  const DECL_END = "R_OUT= R_P= R_T= R_H= R_LN= R_S= R_V=";
  const round1: Record<string, () => string> = {
    "find -delete": () => after(STEP1, 'x - find "$HOME_DIR" -name auth.json -delete'),
    "systemctl mask": () => after(STEP1, "x - systemctl mask engineering-cockpit.service"),
    "source of the env file": () => after(STEP1, '. "$ENV_FILE"'),
    "sed -i": () => after(STEP1, 'x - sed -i s/a/b/ "$ENV_FILE"'),
    "git checkout": () => after(STEP1, "x - git checkout main"),
    "chained try-restart": () => swap("-p ActiveState -p LoadState\n", "-p ActiveState -p LoadState; systemctl --user try-restart engineering-cockpit.service\n"),
    "head -c of a credential": () => swap(CRED_STAT, 'x - head -c 200 "$CRED"'),
    "eval": () => after(STEP1, 'eval "$ENV_FILE"'),
    "sort -o": () => after(STEP1, 'x - sort -o "$OUT/a" "$OUT/b"'),
    "msb pull outside x": () => after(STEP1, "msb pull image"),
    "absolute path command": () => after(STEP1, '/usr/bin/rmdir "$OUT"'),
  };
  const round2: Record<string, () => string> = {
    "command in a segment ended by ;;": () => swap("*) continue ;;\n    esac\n    ok num", "*) x - msb exec vm ls ;;\n    esac\n    ok num"),
    "sed with the e command": () => after(STEP1, "x - sed -n '1e id' \"$ENV_FILE\""),
    "sed with the w command": () => after(STEP1, "x - sed -n 'w /tmp/o' \"$ENV_FILE\""),
    "sort --compress-program": () => after(STEP1, 'x - sort --compress-program=sh "$ENV_FILE"'),
    "token path in a variable read by grep -f": () => after(DECL_END, 'TOK="$HOME_DIR/.config/engineering-cockpit/token"').replace(STEP1, `x - grep -c -f "$TOK" "$ENV_FILE"\n${STEP1}`),
    "token path in a variable read by date -f": () => after(DECL_END, 'TOK="$HOME_DIR/.config/engineering-cockpit/token"').replace(STEP1, `x - date -f "$TOK"\n${STEP1}`),
    "variable as the first word": () => after(STEP1, '"$R_P" --version'),
    "redirect with ..": () => after(STEP1, 'printf x >> "$OUT/../escape"'),
    "export LD_PRELOAD": () => after(STEP1, "export LD_PRELOAD=/tmp/x.so"),
    "function that executes \"$@\"": () => after(STEP1, 'r() { "$@"; }'),
  };
  for (const [name, make] of Object.entries(round1)) test(`round 1 mutation is rejected: ${name}`, () => { expect(violations(make()).length).toBeGreaterThan(0); });
  for (const [name, make] of Object.entries(round2)) test(`round 2 mutation is rejected: ${name}`, () => { expect(violations(make()).length).toBeGreaterThan(0); });
  const round3: Record<string, () => string> = {
    "raw value laundered through the validator": () => after(STEP1, 'ok name "${R_S#*=}"; put h1-cockpit-env.txt "k=$OKV"'),
    "credential path split by empty quotes": () => after(STEP1, '[ -s "$HOME_DIR/.codex/auth"".json" ]'),
    "credential path with a quote inside the name": () => after(STEP1, '[ -s "$HOME_DIR/.codex/a"uth.json ]'),
    "token path with a quote inside the name": () => after(STEP1, '[ -s "$HOME_DIR/.config/engineering-cockpit/tok"en ]'),
    "TOOLS_OK reassigned": () => after(STEP1, "TOOLS_OK=' realpath msb stat grep wc cut'"),
    "OUT reassigned after mkdir": () => after(STEP1, 'OUT="$HOME_DIR"'),
    "FILE=.profile and put": () => after(STEP1, 'FILE=.profile; put "$FILE" x'),
    "launcher directories widened to .codex and .claude with /*": () => swap('for D in sandboxes/agent bin .local/bin; do', 'for D in sandboxes/agent bin .local/bin .codex .claude; do').replace('"$HOME_DIR/$D"/*sandbox*.sh', '"$HOME_DIR/$D"/*'),
    "HOME_DIR pointed at another repository": () => after(STEP1, 'HOME_DIR=/srv/other-repo'),
    "the same through lstrip": () => swap('lstrip() { R_S=$1;', 'lstrip() { HOME_DIR=/srv/other-repo; R_S=$1;'),
  };
  if (process.env.DEBUG_MUT) for (const [name, make] of [...Object.entries(round1), ...Object.entries(round2), ...Object.entries(round3)]) console.log("MUT", name, "=>", JSON.stringify(violations(make())));
  for (const [name, make] of Object.entries(round3)) test(`review 3 mutation is rejected: ${name}`, () => { expect(violations(make()).length).toBeGreaterThan(0); });
  test("the 21 mutations of rounds 1 and 2 are all there", () => { expect(Object.keys(round1).length + Object.keys(round2).length).toBe(21); });
  test("more mutations: lines out, raw values out, other files, undeclared variables, the executor, subshells", () => {
    const more = [
      after(STEP1, "x - grep -E 'msb' \"$L\""), // grep that prints lines
      after(STEP1, 'put step5-launchers.txt "$R_OUT"'),
      after(STEP1, 'printf \'%s\\n\' "$R_LN"'),
      after(STEP1, "OKV=$R_V"),
      after(STEP1, 'x - cut -c 1-4096 "$CRED"'),
      after(STEP1, 'x - cat "$HOME_DIR/.codex/auth.json"'),
      after(STEP1, "FOO=1"),
      after(STEP1, "R_V=$(id -u)"),
      after(STEP1, "( x - id -u )"),
      after(STEP1, "x - id -u | x - id -u"),
      after(STEP1, "x - msb list &"),
      after(STEP1, 'put ../escape.txt "a"'),
      after(STEP1, "x - grep -c -E \"$R_V\" \"$L\""), // pattern from a variable
      after(STEP1, 'x - stat -c %n -- "$CRED"'),
      swap('R_OUT=$("$@" 2>/dev/null </dev/null)', 'R_OUT=$("$@" </dev/null)'),
      swap("for D in sandboxes/agent bin .local/bin; do", "for D in sandboxes/agent bin .local/bin; do\n      x - msb stop vm"),
    ];
    for (const m of more) expect(violations(m).length).toBeGreaterThan(0);
    expect(forbiddenHits(after(STEP1, "x - msb stop vm")).length).toBeGreaterThan(0);
  });
});

// -------------------------------------------------------------------------------------------------------------- fixtures
async function sh(args: string[], env: Record<string, string>, cwd = work, shell = "/bin/sh") {
  const child = Bun.spawn([shell, SCRIPT, ...args], { cwd, env, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { stdout, stderr, code };
}
const REAL = (name: string) => ["/usr/bin/" + name, "/bin/" + name].find(path => Bun.file(path).size > 0) ?? "/bin/false";
async function shims(dir: string, log: string, names: string[], overrides: Record<string, string> = {}) {
  await mkdir(dir, { recursive: true });
  for (const name of names) {
    const body = overrides[name] ?? `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> '${log}'\nexec ${REAL(name)} "$@"\n`;
    await writeFile(join(dir, name), body, { mode: 0o755 });
  }
}
const fake = (log: string, name: string, body: string) => `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> '${log}'\n${body}\n`;
const SENTINEL = "SENTINEL-CREDENTIAL-CONTENT-0123456789abcdef";
const LAUNCHER = [
  "#!/bin/sh", "export OPENAI_API_KEY=PLANT-A1", "curl -u admin:PLANT-A2 https://example.invalid", "cat <<EOF", "api_key: PLANT-A3", "EOF",
  "# token=PLANT-A4", '{"api_key": "PLANT-A5"}', "msb --env MYTOKEN PLANT-A6 run x", "echo PLANT-A7 | msb run y", 'KEY2="PLANT A8 spaced"', "KEY3=$'PLANT-A9\\n'",
  "SECRET_HEX=0123456789abcdef0123456789abcdef", "B64=QUJD/REVGR0hJSktMTU5PUFFSU1RVVldYWVo/PLANTb64",
  "msb -e BAR=PLANT-E-VALUE --volume /plantvol/a:/b -v $HOME/.config/plantfoo:/c --mount type=bind,src=/plantmount/n,dst=/d run plantvm-name",
  "mysql -v -pPLANT-N3A db", "token_src=PLANT-N3B", "echo -e PLANT-N3C", "PLANTVARNAME_SECRET=x", "msb exec plantvm-exec ls",
  "msb start plantvm-s; msb stop plantvm-s", "ls ~/.local/share/x ~/.local/state/y", "",
].join("\n");
const PLANTED = ["PLANT-A1", "PLANT-A2", "PLANT-A3", "PLANT-A4", "PLANT-A5", "PLANT-A6", "PLANT-A7", "PLANT A8", "PLANT-A9", "0123456789abcdef0123456789abcdef", "PLANTb64",
  "PLANT-E-VALUE", "plantvol", "plantfoo", "plantmount", "plantvm", "PLANT-N3", "PLANTVARNAME", "OPENAI_API_KEY", "MYTOKEN", "SECRET_HEX", "KEY2", "admin",
  "PLANT-IMG", "PLANT-ENV", "PLANT-LABEL", "PLANT-NESTED", "PLANT-HELP", "PLANT-EXEC", "PLANT-PS", "PLANTKEY", "API_BLOB", "SECRET_PART_UPPER", "OTHER_SECRET",
  "PLANT-E1", "PLANT-E2", "PLANT-E3", "line1", "PLANT-HARD", "codex-sandbox", "evil-sandbox", "hard-sandbox", SENTINEL];
const TABLE = "NAME            STATUS    IMAGE\nplantvm-alpha   running   PLANT-IMG1\nrunning-old     stopped   PLANT-IMG2\nplantvm-gamma   Exited    PLANT-IMG3\n";

async function hostFixture(name: string, opts: { msbList?: string; env?: string } = {}) {
  const root = join(work, name);
  const bin = join(root, "bin"); const log = join(root, "calls.log"); const home = join(root, "home");
  await mkdir(root, { recursive: true }); await writeFile(log, "");
  const list = opts.msbList ?? TABLE;
  await writeFile(join(root, "msb-list.txt"), list);
  await shims(bin, log, ["stat", "grep", "cut", "wc", "cat", "nproc", "realpath", "git", "sha256sum", "date", "id", "mkdir"]);
  await writeFile(join(bin, "systemctl"), fake(log, "systemctl", `[ "$1 $2" = "--user show" ] || { echo VIOLATION >> '${log}'; exit 99; }\nprintf 'WorkingDirectory=/srv/shared/cockpit\\nActiveState=inactive\\nLoadState=loaded\\nExecStart={ path=/x/bun ; argv[]=/x/bun src/index.ts --token PLANT-EXEC ; ignore_errors=no ; start_time=[n/a] }\\nEnvironmentFiles=/home/u/.config/engineering-cockpit/cockpit.env (ignore_errors=no)\\n'`), { mode: 0o755 });
  await writeFile(join(bin, "msb"), fake(log, "msb", `case "$*" in "--version") echo 'msb 0.3.0';; "--help") printf 'usage: msb [command]\\n\\n  list      show VMs\\n  --token PLANT-HELP\\n';; "list") cat '${join(root, "msb-list.txt")}';; *) echo VIOLATION >> '${log}'; exit 99;; esac`), { mode: 0o755 });
  await writeFile(join(bin, "ps"), fake(log, "ps", `printf '  4096 msb\\n     1 bash\\n  2048 qemu-system-x86\\n    77 plantvm-proc --token PLANT-PS\\n'`), { mode: 0o755 });
  await writeFile(join(bin, "bun"), fake(log, "bun", "exit 0"), { mode: 0o755 });
  for (const d of [".codex", ".claude", ".config/engineering-cockpit", "sandboxes/agent/plantvm-cred/.codex", "bin", ".local/bin"]) await mkdir(join(home, d), { recursive: true });
  await writeFile(join(home, ".config", "engineering-cockpit", "cockpit.env"), opts.env ?? `COCKPIT_DATA_DIR=/srv/cockpit-data\n  PLANTKEY_OTHER=PLANT-E1\nAPI_BLOB="line1\nSECRET_PART_UPPER=PLANT-E2\nend"\nOTHER_SECRET=PLANT-E3\n`, { mode: 0o600 });
  await writeFile(join(home, ".config", "engineering-cockpit", "token"), SENTINEL, { mode: 0o600 });
  await writeFile(join(home, ".codex", "auth.json"), SENTINEL, { mode: 0o600 });
  await writeFile(join(home, "sandboxes", "agent", "plantvm-cred", ".codex", "auth.json"), SENTINEL, { mode: 0o600 });
  await writeFile(join(home, "sandboxes", "agent", "codex-sandbox.sh"), LAUNCHER, { mode: 0o755 });
  await symlink(join(home, ".codex", "auth.json"), join(home, "bin", "evil-sandbox.sh"));
  const hardTarget = join(root, "sentinel-target"); await writeFile(hardTarget, `msb run PLANT-HARD\n${SENTINEL}\n`, { mode: 0o600 });
  await link(hardTarget, join(home, ".local", "bin", "hard-sandbox.sh"));
  const osr = join(root, "os-release"); await writeFile(osr, 'NAME="Arch Linux"\nID=arch\n');
  const proc = join(root, "proc"); await mkdir(join(proc, "pressure"), { recursive: true });
  await writeFile(join(proc, "meminfo"), "MemTotal:        4000000 kB\nMemFree: 1 kB\nMemAvailable:    3000000 kB\nSwapTotal: 0 kB\n");
  for (const n of ["cpu", "memory", "io"]) await writeFile(join(proc, "pressure", n), "some avg10=0.10 avg60=0.20 avg300=0.30 total=12345\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n");
  const env = { PATH: bin, HOME: home, HUM01_TEST: "1", HUM01_OS_RELEASE: osr, HUM01_PROC: proc };
  return { root, bin, log, home, env };
}
async function outputFiles(out: string) {
  return (await readdir(out, { withFileTypes: true })).filter(e => e.isFile()).map(e => e.name).sort();
}
async function allText(out: string, extra = ""): Promise<string> {
  const names = await outputFiles(out);
  return (await Promise.all(names.map(n => readFile(join(out, n), "utf8")))).join("\n") + extra;
}
const rowsOf = async (out: string) => Object.fromEntries((await readFile(join(out, "status.tsv"), "utf8")).trim().split("\n").filter(l => l.includes("\t")).map(line => { const c = line.split("\t"); return [c[0]!, `${c[1]} ${c[2]}`]; }));
const callsOf = async (log: string) => (await readFile(log, "utf8")).split("\n").filter(Boolean);
const STEPS = ["1", "4", "5", "6", "7", "8", "h1", "h3", "h4"];

describe("--print and --help", () => {
  test("--print lists every command and executes nothing (criterion 1)", async () => {
    const f = await hostFixture("print");
    const outDir = join(f.root, "never-created");
    const result = await sh(["--print", "--out", outDir], f.env);
    expect(result.code).toBe(0);
    for (const needle of ["MODO DE TESTE", "step manifest", "command -v", "realpath --", "id -u", "mkdir -m 700 --", "date -u", `cat ${f.root}/os-release`, "systemctl --user show engineering-cockpit.service",
      "msb --version", "msb --help", "msb list", "stat -c %F|%a|%U|%G|%h|%s|%Y -- <L>", "wc -l <L>", "grep -c -E", "grep -c -F .config <L>", "cut -c 1-4096", "nproc",
      `cat ${f.root}/proc/meminfo`, "pressure/io", "ps -eo rss=,comm=", "git -C", "rev-parse --is-inside-work-tree", "stat -c %U|%a -- <path>", "sha256sum -- status.tsv"]) expect({ needle, found: result.stdout.includes(needle) }).toEqual({ needle, found: true });
    expect(result.stdout).toContain("/sandboxes/agent/*/.codex/auth.json"); // globs are shown, not expanded
    expect(result.stdout).not.toContain("plantvm");
    expect(await callsOf(f.log)).toEqual([]);
    await expect(stat(outDir)).rejects.toThrow();
  });
  test("--help exits 0 and says nothing of the repository is executed", async () => {
    const result = await sh(["--help"], { PATH: "/usr/bin:/bin" });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Runs no code or binary of the repository");
  });
});

describe("guards (decision 9)", () => {
  test("uid 0 outside the test mode, hooks without the test mode, bad output paths: exit 64 and nothing made", async () => {
    const f = await hostFixture("guards");
    const noTest = { PATH: f.env.PATH, HOME: f.home };
    const refused = await sh(["--out", join(f.root, "o1")], noTest); // this VM runs as root
    expect(refused.code).toBe(64); expect(refused.stderr).toContain("uid 0");
    expect((await sh(["--out", join(f.root, "o2")], { ...noTest, HUM01_PROC: "/tmp" })).stderr).toContain("HUM01_TEST=1");
    for (const bad of ["relative", `${f.root}/a/../o3`, join(f.root, "o4") + "/", join(f.root, "o 5"), f.root]) expect({ bad, code: (await sh(["--out", bad], f.env)).code }).toEqual({ bad, code: 64 });
    await mkdir(join(f.root, "tree", ".git"), { recursive: true });
    const inTree = await sh(["--out", join(f.root, "tree", "out")], f.env);
    expect(inTree.code).toBe(64); expect(inTree.stderr).toContain("Git tree");
    await symlink(join(f.root, "tree"), join(f.root, "alias"));
    expect((await sh(["--out", join(f.root, "alias", "out")], f.env)).code).toBe(64); // resolved path
    expect((await sh([], f.env)).code).toBe(64);
    expect((await sh(["--repo", "/x", "--out", join(f.root, "o6")], f.env)).code).toBe(64);
    for (const o of ["o1", "o2", "o3", "o4", "tree/out"]) await expect(stat(join(f.root, o))).rejects.toThrow();
  });
});

describe("outside an Arch host (this VM): criterion 5", () => {
  test("exit 2 and every step NOT_VERIFIED, with a manifest that verifies", async () => {
    const root = join(work, "novm"); await mkdir(root);
    const osr = join(root, "os-release"); await writeFile(osr, "ID=debian\n");
    const out = join(root, "out");
    const result = await sh(["--out", out], { PATH: "/usr/bin:/bin", HOME: root, HUM01_TEST: "1", HUM01_OS_RELEASE: osr });
    expect(result.code).toBe(2);
    const rows = await rowsOf(out);
    expect(Object.keys(rows)).toEqual(STEPS);
    expect(Object.values(rows).every(r => r === "NOT_VERIFIED not_arch_host")).toBe(true);
    const check = Bun.spawn(["sha256sum", "--check", "--strict", "MANIFEST.sha256"], { cwd: out, stdout: "pipe" });
    expect(await check.exited).toBe(0);
  });
  test("with the real os-release of this VM it is also exit 2", async () => {
    const root = join(work, "novm2"); await mkdir(root);
    expect((await sh(["--out", join(root, "out")], { PATH: "/usr/bin:/bin", HOME: root, HUM01_TEST: "1" })).code).toBe(2);
  });
  test("Arch-like host without msb and systemd: those steps are NOT_VERIFIED, exit 2", async () => {
    const root = join(work, "noarch-tools"); await mkdir(root);
    const osr = join(root, "os-release"); await writeFile(osr, "ID=arch\n");
    const bin = join(root, "bin"); const log = join(root, "calls.log"); await writeFile(log, "");
    await shims(bin, log, ["stat", "grep", "cut", "wc", "cat", "nproc", "realpath", "git", "sha256sum", "date", "id", "mkdir"]);
    const out = join(root, "out");
    const result = await sh(["--out", out], { PATH: bin, HOME: root, HUM01_TEST: "1", HUM01_OS_RELEASE: osr });
    const rows = await rowsOf(out);
    expect(rows["1"]).toBe("NOT_VERIFIED tool_missing_or_inside_a_git_tree_systemctl");
    expect(rows["4"]).toBe("NOT_VERIFIED tool_missing_or_inside_a_git_tree_msb");
    expect(rows["8"]).toBe("NOT_VERIFIED tool_missing_or_inside_a_git_tree_ps");
    expect(rows["6"]).toBe("NOT_VERIFIED no_credential_file_found");
    expect(result.code).toBe(2);
  });
});

describe("stand-in Arch host", () => {
  // dash is /bin/sh here; on Arch /bin/sh is bash, which runs in POSIX mode when invoked as sh
  const shells = [["dash", "/bin/sh"], ["bash as sh", join(work, "bash-as-sh", "sh")]] as const;
  for (const [label, shell] of shells) test(`all steps observed; only counts, vocabulary and validated paths leave; test mode in every artifact and exit 3 (${label})`, async () => {
    if (shell !== "/bin/sh") { await mkdir(join(work, "bash-as-sh"), { recursive: true }); await symlink(Bun.which("bash")!, shell).catch(() => {}); }
    const f = await hostFixture(`arch-${label.replace(/ /g, "-")}`);
    const out = join(f.root, "out");
    const result = await sh(["--out", out], f.env, work, shell);
    const rows = await rowsOf(out);
    expect(Object.keys(rows)).toEqual(STEPS);
    for (const s of STEPS) expect({ s, row: rows[s]!.split(" ")[0] }).toEqual({ s, row: "OBSERVED" });
    expect(result.code).toBe(3); // decision 8: a clean run in test mode is not exit 0
    const names = await outputFiles(out);
    expect(names).toEqual(["MANIFEST.sha256", "REPORT.md", "h1-cockpit-env.txt", "h3-bun-msb.txt", "h4-home-git.txt", "status.tsv", "step1-unit.txt", "step4-msb.txt", "step5-launchers.txt", "step6-credentials.txt", "step7-capacity.txt", "step8-vmm.txt"]);
    for (const n of names.filter(n => n !== "MANIFEST.sha256")) expect({ n, first: (await readFile(join(out, n), "utf8")).split("\n")[0] }).toEqual({ n, first: "mode=TEST" });
    expect(await readFile(join(out, "REPORT.md"), "utf8")).toContain("MODO DE TESTE");
    expect(result.stdout.split("\n")[0]).toContain("MODO DE TESTE");
    // nothing planted leaves, in any file or on stdout/stderr
    const all = await allText(out, result.stdout + result.stderr);
    for (const planted of PLANTED) expect({ planted, leaked: all.includes(planted) }).toEqual({ planted, leaked: false });
    const read = async (n: string) => readFile(join(out, n), "utf8");
    expect(await read("step1-unit.txt")).toBe("mode=TEST\nWorkingDirectory=/srv/shared/cockpit\nActiveState=inactive\nLoadState=loaded\nExecStart_path=/x/bun\nEnvironmentFiles_path=/home/u/.config/engineering-cockpit/cockpit.env\n");
    expect(await read("step4-msb.txt")).toBe("mode=TEST\nmsb_version=0.3.0\nhelp_lines=3\nlist_format=table header_lines=1 vm_rows=3\nstate_running=1 state_stopped=1 state_created=0 state_paused=0 state_exited=1 state_error=0 state_other_or_ambiguous=0\n");
    const launchers = await read("step5-launchers.txt");
    expect(launchers).toMatch(/launcher=\d dir=sandboxes_agent type=regular_file mode=755 owner=\S+ group=\S+ links=1 size=\d+ mtime_epoch=\d+ lines=22 msb_run=1 msb_exec=1 msb_start=1 msb_stop=1 msb_remove=0 msb_create=0 flag_volume=1 flag_v=2 flag_mount=1 flag_env=1 flag_e=2 local_share=1 local_state=1 dot_config=1\n/);
    expect(launchers).toMatch(/dir=local_bin type=regular_file .*links=2 .*not_read=hard_link/);
    expect(launchers).toContain("launchers_found=2 not_read_hard_link=1 skipped_symbolic_link=1");
    const creds = await read("step6-credentials.txt");
    for (const kind of ["codex_auth_json", "cockpit_token", "sandboxes_agent_auth_json"]) expect(creds).toMatch(new RegExp(`credential=${kind} type=regular_file mode=600 owner=\\S+ group=\\S+ links=1 size=${SENTINEL.length} mtime_epoch=\\d+`));
    expect(creds).toContain("credential_files_stated=3");
    expect(await read("step7-capacity.txt")).toBe("mode=TEST\ncpus=" + (await read("step7-capacity.txt")).split("cpus=")[1]!.split("\n")[0] + "\nMemTotal_kB=4000000\nMemAvailable_kB=3000000\npsi_cpu_some avg10=0.10 avg60=0.20 avg300=0.30\npsi_cpu_full avg10=0.00 avg60=0.00 avg300=0.00\npsi_memory_some avg10=0.10 avg60=0.20 avg300=0.30\npsi_memory_full avg10=0.00 avg60=0.00 avg300=0.00\npsi_io_some avg10=0.10 avg60=0.20 avg300=0.30\npsi_io_full avg10=0.00 avg60=0.00 avg300=0.00\n");
    expect(await read("step8-vmm.txt")).toBe("mode=TEST\nvmm_process=msb rss_kb=4096\nvmm_process=qemu-system rss_kb=2048\nvmm_processes=2\n");
    expect(await read("h1-cockpit-env.txt")).toMatch(/^mode=TEST\ncockpit_env type=regular_file mode=600 .*\nCOCKPIT_DATA_DIR=present value_format=unrecognised\nCOCKPIT_DATA_DIR_lines=1 other_key_lines=4\n$/); // a line with an unclosed quote
    expect(await read("h3-bun-msb.txt")).toBe(`mode=TEST\nbun path=${f.bin}/bun target=${f.bin}/bun target_in_git_tree=no owner=root mode=755 target_owner=root target_mode=755\nmsb path=${f.bin}/msb target=${f.bin}/msb target_in_git_tree=no owner=root mode=755 target_owner=root target_mode=755\n`);
    expect(await read("h4-home-git.txt")).toBe("mode=TEST\nhome_inside_work_tree=false git_exit=128\n");
    // what was executed: credentials and the hard-linked launcher only received stat; nothing outside the closed lists
    const calls = await callsOf(f.log);
    expect(calls.filter(c => c.includes("VIOLATION"))).toEqual([]);
    expect(calls.filter(c => /auth\.json|\/token(\s|$)|hard-sandbox|evil-sandbox/.test(c) && !/^stat -c %F\|%a\|%U\|%G\|%h\|%s\|%Y -- /.test(c))).toEqual([]);
    expect(calls.filter(c => c.startsWith("msb ")).sort()).toEqual(["msb --help", "msb --version", "msb list"]);
    expect(calls.filter(c => c.startsWith("systemctl"))).toEqual(["systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState -p LoadState"]);
    expect(calls.filter(c => c.startsWith("git"))).toEqual([`git -C ${f.home} rev-parse --is-inside-work-tree`]);
    expect(calls.filter(c => c.startsWith("cut"))).toEqual([`cut -c 1-4096 ${f.home}/.config/engineering-cockpit/cockpit.env`]);
    expect(calls.filter(c => c.startsWith("grep")).every(c => /^grep -c -[EF] /.test(c))).toBe(true);
    expect(calls.some(c => c.startsWith("bun"))).toBe(false);
    const check = Bun.spawn(["sha256sum", "--check", "--strict", "MANIFEST.sha256"], { cwd: out, stdout: "pipe" });
    expect(await check.exited).toBe(0);
    expect(((await stat(out)).mode & 0o777).toString(8)).toBe("700");
  });
  test("msb list as compact or nested JSON: nothing of it leaves, step 4 is NOT_VERIFIED", async () => {
    for (const [name, list] of [["json1", '[{"name":"plantvm-json","status":"running","env":"TOKEN=PLANT-ENV","labels":{"k":"PLANT-LABEL"}}]'], ["json2", '[\n  {"name": "plantvm-nested", "config": {"state": "PLANT-NESTED", "name": "PLANT-NESTED-NAME"}}\n]']] as const) {
      const f = await hostFixture(`arch-${name}`, { msbList: list });
      const out = join(f.root, "out"); const result = await sh(["--out", out], f.env);
      expect((await rowsOf(out))["4"]).toBe("NOT_VERIFIED msb_list_printed_json_which_this_collector_does_not_count");
      const all = await allText(out, result.stdout + result.stderr);
      for (const planted of ["plantvm", "PLANT-ENV", "PLANT-LABEL", "PLANT-NESTED", "TOKEN"]) expect({ planted, leaked: all.includes(planted) }).toEqual({ planted, leaked: false });
    }
  });
  test("cockpit.env: quoted, spaced or multi-line values are not echoed; absent key; key names never leave", async () => {
    const cases: Array<[string, string]> = [
      ['COCKPIT_DATA_DIR="/srv/PLANT-Q"\n', "COCKPIT_DATA_DIR=present value_format=unrecognised"],
      ["COCKPIT_DATA_DIR=/srv/a PLANT-SP\n", "COCKPIT_DATA_DIR=present value_format=unrecognised"],
      ['COCKPIT_DATA_DIR="/srv/x\nPLANT-ML"\n', "COCKPIT_DATA_DIR=present value_format=unrecognised"],
      ["  COCKPIT_DATA_DIR=/srv/indented\n", "COCKPIT_DATA_DIR=present value=/srv/indented"],
      ["PLANTKEY_ONLY=PLANT-V\n", "COCKPIT_DATA_DIR=absent"],
      ['API_BLOB="x\nCOCKPIT_DATA_DIR=/srv/PLANT-INNER\nend"\n', "COCKPIT_DATA_DIR=present value_format=unrecognised"], // review 3, finding 3
      ["COCKPIT_DATA_DIR=/srv/PLANT-SQ\nNOTE='unclosed\n", "COCKPIT_DATA_DIR=present value_format=unrecognised"],
    ];
    let k = 0;
    for (const [env, expected] of cases) {
      const f = await hostFixture(`arch-env${k++}`, { env });
      const out = join(f.root, "out"); const result = await sh(["--out", out], f.env);
      const h1 = await readFile(join(out, "h1-cockpit-env.txt"), "utf8");
      expect(h1).toContain(expected);
      const all = await allText(out, result.stdout + result.stderr);
      for (const planted of ["PLANT-Q", "PLANT-SP", "PLANT-ML", "PLANTKEY", "PLANT-V", "PLANT-INNER", "PLANT-SQ"]) expect({ env, planted, leaked: all.includes(planted) }).toEqual({ env, planted, leaked: false });
    }
  });
  test("cockpit.env that is a symbolic or hard link is not read", async () => {
    for (const kind of ["symlink", "hardlink"] as const) {
      const f = await hostFixture(`arch-env-${kind}`);
      const envPath = join(f.home, ".config", "engineering-cockpit", "cockpit.env");
      await rm(envPath);
      if (kind === "symlink") await symlink(join(f.home, ".codex", "auth.json"), envPath); else await link(join(f.home, ".codex", "auth.json"), envPath);
      const out = join(f.root, "out"); await sh(["--out", out], f.env);
      expect((await rowsOf(out))["h1"]).toMatch(/^NOT_VERIFIED cockpit_env_(absent_or_symbolic_link|is_a_hard_link_not_read)$/);
      expect((await callsOf(f.log)).filter(c => /cockpit\.env/.test(c) && !c.startsWith("stat "))).toEqual([]);
    }
  });
  test("decision 1: a tool inside a Git tree is never executed, directly or through a link", async () => {
    const f = await hostFixture("arch-gittree");
    const repo = join(f.root, "repo"); await mkdir(join(repo, ".git"), { recursive: true }); await mkdir(join(repo, "tools"), { recursive: true });
    for (const name of ["msb", "grep"]) await writeFile(join(repo, "tools", name), `#!/bin/sh\nprintf 'GITTREE-EXECUTED %s\\n' "${name}" >> '${f.log}'\nexit 0\n`, { mode: 0o755 });
    await rm(join(f.bin, "msb")); await symlink(join(repo, "tools", "msb"), join(f.bin, "msb")); // a link into the repo
    const out = join(f.root, "out");
    await sh(["--out", out], { ...f.env, PATH: `${join(repo, "tools")}:${f.bin}` }); // grep first on PATH inside the repo
    expect(await readFile(f.log, "utf8")).not.toContain("GITTREE-EXECUTED");
    const rows = await rowsOf(out);
    expect(rows["4"]).toBe("NOT_VERIFIED tool_missing_or_inside_a_git_tree_msb");
    expect(rows["5"]).toBe("NOT_VERIFIED tool_missing_or_inside_a_git_tree_grep");
    expect(await readFile(join(out, "h3-bun-msb.txt"), "utf8")).toMatch(/msb path=\S+ target=\S+ target_in_git_tree=yes/);
  });
  test("finding 2 (review 3): an exported bash function named like a tool never runs (bash as sh)", async () => {
    const f = await hostFixture("arch-bashfunc");
    await mkdir(join(work, "bash-as-sh"), { recursive: true }); await symlink(Bun.which("bash")!, join(work, "bash-as-sh", "sh")).catch(() => {});
    const body = `() { printf 'FUNC-RAN\\n' >> '${f.log}'; echo msb 0.3.0; }`;
    const out = join(f.root, "out");
    const result = await sh(["--out", out], { ...f.env, "BASH_FUNC_msb%%": body, "BASH_FUNC_grep%%": body, "BASH_FUNC_command%%": body }, work, join(work, "bash-as-sh", "sh"));
    expect(await readFile(f.log, "utf8")).not.toContain("FUNC-RAN");
    expect(result.code).toBe(3); // unset -f removed them; the real (fake) binaries answered
  });
  test("finding 5 (review 3): a launcher directory whose resolved path differs (link higher up) is not read", async () => {
    const f = await hostFixture("arch-dirlink");
    const elsewhere = join(f.root, "elsewhere"); await mkdir(join(elsewhere, "agent"), { recursive: true });
    await writeFile(join(elsewhere, "agent", "other-sandbox.sh"), "msb run PLANT-DIRLINK\n");
    await rm(join(f.home, "sandboxes"), { recursive: true }); await symlink(elsewhere, join(f.home, "sandboxes"));
    const out = join(f.root, "out"); await sh(["--out", out], f.env);
    expect(await readFile(join(out, "step5-launchers.txt"), "utf8")).toContain("launchers_found=1 not_read_hard_link=1 skipped_symbolic_link=2");
    expect((await callsOf(f.log)).filter(c => c.includes("other-sandbox"))).toEqual([]);
  });
  test("a realpath that is a link, or lies in a Git tree, stops the collector before anything else", async () => {
    const f = await hostFixture("arch-realpath");
    await rm(join(f.bin, "realpath")); await symlink(REAL("realpath"), join(f.bin, "realpath"));
    const result = await sh(["--out", join(f.root, "out")], f.env);
    expect(result.code).toBe(64); expect(result.stderr).toContain("realpath");
    await expect(stat(join(f.root, "out"))).rejects.toThrow();
  });
  test("failing tools never become OBSERVED", async () => {
    const f = await hostFixture("arch-fail");
    await writeFile(join(f.bin, "grep"), "#!/bin/sh\nexit 2\n", { mode: 0o755 });
    await writeFile(join(f.bin, "ps"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    await writeFile(join(f.bin, "msb"), `#!/bin/sh\ncase "$1" in list) exit 3;; esac\necho 'msb 0.3.0'\n`, { mode: 0o755 });
    await writeFile(join(f.bin, "systemctl"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const out = join(f.root, "out"); const result = await sh(["--out", out], f.env);
    const rows = await rowsOf(out);
    expect(rows["1"]).toBe("NOT_VERIFIED systemctl_show_failed");
    expect(rows["4"]).toBe("NOT_VERIFIED msb_list_failed");
    expect(rows["5"]).toBe("NOT_VERIFIED a_launcher_count_failed");
    expect(rows["8"]).toBe("NOT_VERIFIED ps_failed");
    expect(rows["h1"]).toBe("NOT_VERIFIED cockpit_env_count_or_read_failed");
    expect(result.code).toBe(2);
  });
});

describe("document (criterion 7)", () => {
  test("carries the SHA-256 of this script, the verification step and the out-of-collector section", async () => {
    const doc = await readFile(DOC, "utf8");
    const hash = createHash("sha256").update(await readFile(SCRIPT)).digest("hex");
    expect(doc).toContain(hash);
    for (const needle of ["sha256sum", "--print", "MODO DE TESTE", "mode=TEST", "Fora deste coletor", "real-readonly", "auth_failed"]) expect(doc).toContain(needle);
    expect(doc).not.toContain("--manifest-sha256");
    expect(doc).not.toContain("--execute-installation-checkout-code");
  });
});
