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

async function run(args: string[], env: Record<string, string>) {
  const out = join(base, `out-${seq++}`);
  const child = Bun.spawn(["bash", gate, ...args, "--out", out], { env: { PATH: process.env.PATH!, GATE_LOCK: join(base, "lock"), GATE_SAMPLE_SECS: "1", GATE_TEST_MEMINFO: meminfo(2000), ...env }, stdout: "pipe", stderr: "pipe" });
  const [text, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  const result = existsSync(join(out, "gate-result.json")) ? JSON.parse(readFileSync(join(out, "gate-result.json"), "utf8")) : undefined;
  return { code, text, result, out };
}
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
test("usage errors exit 2", async () => {
  expect((await run([], {})).code).toBe(2);
});
