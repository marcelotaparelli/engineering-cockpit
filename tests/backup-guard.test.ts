import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dropRoot, makeRoot, REPO } from "./backup-support.ts";

/** R3-2: the guard of the tests' paths acts BEFORE anything is created, and cannot be bypassed by a link or by a fake checkout. */
let root: string;
beforeEach(() => { root = makeRoot(); });
afterEach(() => dropRoot(root));

/** Every entry below `dir`, with type, size and content hash (links by target): equal before and after iff nothing was created, changed or removed. */
function treeState(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string, prefix: string) => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) out.push(`${prefix}${name} -> ${readlinkSync(path)}`);
      else if (info.isDirectory()) { out.push(`${prefix}${name}/`); walk(path, `${prefix}${name}/`); }
      else out.push(`${prefix}${name} ${info.size} ${createHash("sha256").update(readFileSync(path)).digest("hex")}`);
    }
  };
  walk(dir, "");
  return out;
}

describe("test path guard (R3-2)", () => {
  test("a test file run with TMPDIR at a fake Git tree, at the data/ of a fake checkout, or at a link to it fails BEFORE creating anything; the fake tree stays byte for byte equal", async () => {
    const fakeGit = join(root, "fake-git");
    mkdirSync(join(fakeGit, ".git"), { recursive: true });
    writeFileSync(join(fakeGit, "README"), "a repository");
    const checkout = join(root, "fake-checkout");
    mkdirSync(join(checkout, ".git"), { recursive: true });
    mkdirSync(join(checkout, "scripts"), { recursive: true });
    writeFileSync(join(checkout, "scripts", "cockpit"), "#!/bin/sh\n");
    mkdirSync(join(checkout, "data"), { recursive: true });
    writeFileSync(join(checkout, "data", "operator.sqlite"), "pretend this is a real database");
    const link = join(root, "link-to-data");
    symlinkSync(join(checkout, "data"), link);

    const cases: [string, string, RegExp][] = [
      ["a fake Git tree", fakeGit, /Git tree/],
      ["the data/ of a fake checkout", join(checkout, "data"), /Git tree|data directory of a checkout/],
      ["a symbolic link to that data/", link, /symlink_path_denied/],
    ];
    for (const [label, tmp, expected] of cases) {
      const before = { git: treeState(fakeGit), checkout: treeState(checkout) };
      const proc = Bun.spawn([process.execPath, "--no-env-file", "test", "tests/backup-verify.test.ts"], {
        cwd: REPO, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, TMPDIR: tmp },
      });
      const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
      const code = await proc.exited; // reaped
      const text = `${out}\n${err}`;
      expect([label, code === 0]).toEqual([label, false]);
      expect([label, expected.test(text)]).toEqual([label, true]);
      expect([label, text.includes("8 pass")]).toEqual([label, false]); // no test ran to completion
      expect([label, treeState(fakeGit), treeState(checkout)]).toEqual([label, before.git, before.checkout]);
      expect([label, readdirSync(tmp).filter(name => name.startsWith("ck-backup-"))]).toEqual([label, []]);
    }
  });
});
