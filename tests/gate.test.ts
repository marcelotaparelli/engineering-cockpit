import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const gate = join(import.meta.dir, "..", "scripts", "gate.sh");
const base = mkdtempSync(join(tmpdir(), "gate-test-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let seq = 0;

/** report.json in the exact shape scripts/f1-acceptance.ts writes (JSON.stringify(..., null, 2)). */
const reportJson = (steps: Record<string, string>) => JSON.stringify({ overall: "x", steps: Object.entries(steps).map(([id, status]) => ({ id, title: id, status, seconds: 1, detail: "d", log: "" })) }, null, 2);
function meminfo(mb: number): string { const path = join(base, `meminfo-${seq++}`); writeFileSync(path, `MemTotal: 4000000 kB\nMemAvailable: ${mb * 1024} kB\n`); return path; }

function start(args: string[], env: Record<string, string>, outDir?: string) {
  const out = outDir ?? join(base, `out-${seq++}`);
  const integ = args.includes("--integration") ? { GATE_TEST_ALLOW_INTEGRATION: "1" } : {};
  const tail = args.includes("--out") ? [] : ["--out", out];
  const child = Bun.spawn(["bash", gate, ...args, ...tail], { env: { PATH: process.env.PATH!, GATE_LOCK: join(base, "lock"), GATE_SAMPLE_SECS: "1", GATE_TEST_MEMINFO: meminfo(2000), ...integ, ...env }, stdout: "pipe", stderr: "pipe" });
  const done = (async () => {
    const [text, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    const file = join(out, "gate-result.json");
    const result = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
    return { code, text: text + err, result, out };
  })();
  return { child, out, done };
}
const run = (args: string[], env: Record<string, string>, outDir?: string) => start(args, env, outDir).done;
async function until(cond: () => boolean, ms = 10000) { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error("timeout"); await Bun.sleep(50); } }
const gateProcs = async (out: string) => (await new Response(Bun.spawn(["ps", "-eo", "args="], { stdout: "pipe" }).stdout).text()).split("\n").filter(line => line.includes("gate.sh") && line.includes(out));
/** A fake acceptance: writes report.json into $1 and exits with the given code. */
function fakeAccept(steps: Record<string, string>, code: number, sleep = 0): string {
  const file = join(base, `report-${seq++}.json`); writeFileSync(file, reportJson(steps));
  return `${sleep ? `sleep ${sleep}; ` : ""}cp ${file} "$1/report.json"; exit ${code}`;
}
const green = { typecheck: "PASS", suite: "PASS", artifact: "PASS" };

test("exit 0 PASS when every step passes", async () => {
  const r = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0) });
  expect(r.code).toBe(0); expect(r.result.result).toBe("PASS"); expect(r.text).toContain("PASS");
  expect(r.result.mem_available_mb.min).toBe(2000); expect(r.result.commit).toBeTruthy();
});
test("exit 1 FAIL when a step fails", async () => {
  const r = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept({ ...green, suite: "FAIL" }, 1) });
  expect(r.code).toBe(1); expect(r.result.result).toBe("FAIL");
});
test("exit 2 NOT_VERIFIED when a step is not verified, never PASS", async () => {
  const r = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept({ ...green, "visual-check": "NOT_VERIFIED" }, 2) });
  expect(r.code).toBe(2); expect(r.result.result).toBe("NOT_VERIFIED");
});
test("red gate with MemAvailable under 400 MB is NOT_VERIFIED; green stays PASS; 400 exactly stays FAIL", async () => {
  const low = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept({ ...green, suite: "FAIL" }, 1), GATE_TEST_MEMINFO: meminfo(399) });
  expect(low.code).toBe(2); expect(low.result.mem_available_mb.min).toBe(399);
  const edge = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept({ ...green, suite: "FAIL" }, 1), GATE_TEST_MEMINFO: meminfo(400) });
  expect(edge.code).toBe(1);
  const ok = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0), GATE_TEST_MEMINFO: meminfo(100) });
  expect(ok.code).toBe(0);
});
test("task mode ignores only the artifact step; integration mode does not", async () => {
  const red = { ...green, artifact: "FAIL" };
  const task = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(red, 1) });
  expect(task.code).toBe(0); expect(task.text).toContain("IGNORED(FAIL)");
  const integ = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept(red, 1) });
  expect(integ.code).toBe(1);
  const other = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept({ ...red, suite: "FAIL" }, 1) });
  expect(other.code).toBe(1);
});
test("no report and a non-zero acceptance exit is FAIL; exit 0 without a report is not PASS", async () => {
  expect((await run(["--task"], { GATE_TEST_ACCEPT_CMD: "exit 1" })).code).toBe(1);
  expect((await run(["--task"], { GATE_TEST_ACCEPT_CMD: "exit 0" })).code).toBe(2);
});
test("counts Chromium zombies from the process table", async () => {
  const procs = join(base, "procs"); writeFileSync(procs, "Ss bash\nZ chrome\nZ+ chromium\nS bun\nZ sh\n");
  const r = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0), GATE_TEST_PROCS: procs });
  expect(r.result.chromium_zombies_end).toBe(2);
});
test("reports total zombies and pid_max; warns above 60% without changing the exit code", async () => {
  const procs = join(base, "procs2"); writeFileSync(procs, "Z a\nZ b\nZ c\nZ d\nZ e\nZ f\nS bun\n");
  const pm = (n: number) => { const f = join(base, `pm-${seq++}`); writeFileSync(f, `${n}\n`); return f; };
  const warn = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0), GATE_TEST_PROCS: procs, GATE_TEST_PIDMAX: pm(10) });
  expect(warn.code).toBe(0); expect(warn.result.zombies_total_end).toBe(6); expect(warn.result.pid_max).toBe(10);
  expect(warn.result.zombie_pid_ratio).toBe(0.6 /* 6/10 is exactly 60%: not over */ + 0);
  expect(warn.text).not.toContain("WARNING");
  const over = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0), GATE_TEST_PROCS: procs, GATE_TEST_PIDMAX: pm(9) });
  expect(over.code).toBe(0); expect(over.text).toContain("WARNING: zombies are over 60%");
  const bad = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept({ ...green, suite: "FAIL" }, 1), GATE_TEST_PROCS: procs, GATE_TEST_PIDMAX: pm(9) });
  expect(bad.code).toBe(1);
});
test("two gates launched together: the second waits for the lock and both finish", async () => {
  const env = { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0, 2) };
  const first = run(["--task"], env);
  await Bun.sleep(400);
  const second = run(["--task"], env);
  const [a, b] = await Promise.all([first, second]);
  expect(a.code).toBe(0); expect(b.code).toBe(0);
  expect(a.result.lock_wait_s).toBe(0);
  expect(b.text).toContain("waiting for the gate lock");
  expect(b.result.lock_wait_s).toBeGreaterThanOrEqual(1);
}, 30000);

// --- review findings ---
test("1: SIGKILL on the gate keeps the lock until the orphaned acceptance ends; no sampler survives", async () => {
  const a = start(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0, 5) });
  await until(() => existsSync(join(a.out, "accept.stdout.log")));
  const killedAt = Date.now(); a.child.kill("SIGKILL"); await a.done;
  const b = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0) });
  expect(b.code).toBe(0); expect(b.text).toContain("waiting for the gate lock");
  expect(Date.now() - killedAt).toBeGreaterThanOrEqual(3000);
  expect(b.result.lock_wait_s).toBeGreaterThanOrEqual(2);
  await Bun.sleep(2500);
  expect(await gateProcs(a.out)).toEqual([]);
}, 30000);
test("2: SIGTERM during the acceptance ends it fast, frees the lock and writes NOT_VERIFIED", async () => {
  const a = start(["--task"], { GATE_TEST_ACCEPT_CMD: "sleep 30" });
  await until(() => existsSync(join(a.out, "accept.stdout.log")));
  await Bun.sleep(500);
  const t = Date.now(); a.child.kill("SIGTERM");
  const r = await a.done;
  expect(Date.now() - t).toBeLessThan(8000);
  expect(r.code).toBe(2); expect(r.result.result).toBe("NOT_VERIFIED"); expect(r.result.reason).toContain("SIGTERM");
  const probe = Bun.spawn(["flock", "-n", join(base, "lock"), "true"]);
  expect(await probe.exited).toBe(0);
}, 30000);
test("3: test overrides are recorded and shown; --integration is refused with them unless explicitly allowed", async () => {
  const refused = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0), GATE_TEST_ALLOW_INTEGRATION: "" });
  expect(refused.code).toBe(2); expect(refused.result).toBeUndefined(); expect(refused.text).toContain("refused");
  const allowed = await run(["--integration"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0) });
  expect(allowed.code).toBe(0); expect(allowed.text).toContain("TEST (real outcome would be PASS");
  expect(allowed.result.test_overrides).toContain("GATE_TEST_ACCEPT_CMD");
  expect(readFileSync(join(allowed.out, "gate-result.md"), "utf8")).toContain("GATE_TEST_ACCEPT_CMD");
});
test("4: repeated, conflicting or incomplete options exit 2 with a message", async () => {
  const cases = [["--task", "--integration"], ["--task", "--task"], ["--task", "--out"], ["--task", "--out", "--integration"], ["--task", "--out", join(base, "x1"), "--out", join(base, "x2")], [], ["--bogus"]];
  for (const args of cases) { const r = await run(args, {}); expect(r.code).toBe(2); expect(r.text).toContain("uso:"); }
});
test("5: a reused --out is refused untouched; task exit 1 needs a non-passing artifact step in the report", async () => {
  const first = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0) });
  const before = readFileSync(join(first.out, "gate-result.json"), "utf8");
  const again = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0) }, first.out);
  expect(again.code).toBe(2); expect(readFileSync(join(first.out, "gate-result.json"), "utf8")).toBe(before);
  const noArtifact = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept({ typecheck: "PASS", suite: "PASS" }, 1) });
  expect(noArtifact.code).toBe(1);
  const passingArtifact = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 1) });
  expect(passingArtifact.code).toBe(1);
});
test("6: unreadable readings keep the JSON valid; unreadable memory never triggers the 400 MB rule", async () => {
  const lock = join(base, 'lo"ck\\x');
  const r = await run(["--task"], { GATE_LOCK: lock, GATE_TEST_ACCEPT_CMD: fakeAccept({ ...green, suite: "FAIL" }, 1), GATE_TEST_MEMINFO: join(base, "nope"), GATE_TEST_PIDMAX: join(base, "nope2") });
  expect(r.code).toBe(1); expect(r.result.mem_readable).toBe(false); expect(r.result.mem_available_mb.min).toBe(-1);
  expect(r.result.lock).toBe(lock); expect(r.result.pid_max).toBe(-1); expect(r.result.reason).toContain("could not be read");
  const ok = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0) });
  expect(ok.result.mem_readable).toBe(true);
});
test("7: the summary names the gate result files and the acceptance report separately", async () => {
  const r = await run(["--task"], { GATE_TEST_ACCEPT_CMD: fakeAccept(green, 0) });
  expect(r.text).toContain("gate result:"); expect(r.text).toContain("gate-result.md"); expect(r.text).toContain("acceptance report:");
});
