import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tierOf, touches } from "../src/review-tier.ts";

const rows = (...r: [number | "-", number | "-", string][]) => r.map(([a, d, p]) => `${a}\t${d}\t${p}`).join("\n");

test("review tier: fixed rules decide how much review a change gets", () => {
  assert.equal(tierOf(rows([10, 2, "docs/guide.md"], [3, 0, "README.md"]), [], true), "skip", "docs only");
  assert.equal(tierOf(rows([1, 0, "CLAUDE.md"]), [], true), "full", "agent instructions are risky even though they are Markdown");
  assert.equal(tierOf(rows([1, 0, ".forge/review/lenses/tests.md"]), [], true), "full", "lens files are risky");
  assert.equal(tierOf(rows([1, 0, "src/billing/pay.ts"]), ["src/billing/**"], true), "full", "the owner's protected paths");
  assert.equal(tierOf(rows([1, 0, "auth.ts"]), [], true), "full", "a risk glob matches at the repository root");
  assert.equal(tierOf(rows([60, 20, "src/a.ts"], [10, 0, "src/b.ts"]), [], true), "lite", "a small source change");
  assert.equal(tierOf(rows([300, 101, "src/a.ts"]), [], true), "full", "more than 400 changed lines");
  assert.equal(tierOf(rows([2000, 1500, "package-lock.json"], [10, 0, "src/a.ts"]), [], true), "lite", "lockfile lines do not count");
  assert.equal(tierOf(rows(["-", "-", "web/logo.png"]), [], true), "lite", "a binary file is a path with 0 lines");
  assert.equal(tierOf(rows(...Array.from({ length: 16 }, (_, i): [number, number, string] => [1, 0, `src/f${i}.ts`])), [], true), "full", "more than 15 files");
  assert.equal(tierOf(rows([5, 5, ".forge/baseline.json"]), [], true), "skip", "the ratchet's own baseline says nothing about risk");
  assert.equal(tierOf(rows([60, 20, "src/a.ts"]), [], false), "skip", "the owner switched Sparks off");
  assert.equal(tierOf("", [], true), "skip", "no change");
});

test("touches: what waits for the owner before forge pushes", () => {
  const ask = [".github/**", "**/auth/**", "**/migrations/**"];
  assert.deepEqual(touches([".github/workflows/ci.yml", "src/a.ts"], [], ask, false), [".github/workflows/ci.yml"], "the default ask list");
  assert.deepEqual(touches(["forge.json"], [], [], false), ["forge.json"], "owner-owned files always ask");
  assert.deepEqual(touches(["src/billing/pay.ts"], ["src/billing/**"], [], false), ["src/billing/pay.ts"], "a protected path");
  assert.deepEqual(touches(["src/a.ts"], [], ask, false), [], "a plain file");
  assert.deepEqual(touches([".github/workflows/ci.yml"], [], ask, true), [], "ownedOnly ignores the ask list");
  assert.deepEqual(touches([".forge/runs/x"], [], ["**"], false), [], "forge's run records never count");
  assert.deepEqual(touches([".forge/baseline.json"], [], [], true), [".forge/baseline.json"], "recorded debt is the owner's");
  // Dot names and a folder replaced by a file or symlink are matched too.
  assert.deepEqual(touches([".github/workflows/.ci.yml"], [], ask, false), [".github/workflows/.ci.yml"]);
  assert.deepEqual(touches(["src/auth/.env"], [], ask, false), ["src/auth/.env"]);
  assert.deepEqual(touches([".forge/checks/.lint.sh", ".forge/checks"], [], [], true), [".forge/checks/.lint.sh", ".forge/checks"]);
  assert.deepEqual(touches([".forge/runs/.x"], [], ["**"], false), []);
  assert.deepEqual(touches(["src/pay/x.ts", "src/bill/y.ts", "src/z.ts"], ["src/{pay,bill}/**"], [], true), ["src/pay/x.ts", "src/bill/y.ts"]);
});

test("touches: the CLI form prints JSON for a commit range", () => {
  const dir = mkdtempSync(join(tmpdir(), "forge-touches-"));
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd: dir });
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "forge.json"), JSON.stringify({ version: 2, checks: [], verifiers: [] }));
  git("add", "-A");
  git("commit", "-qm", "init");
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  writeFileSync(join(dir, ".github/workflows/ci.yml"), "on: push\n");
  writeFileSync(join(dir, "forge.json"), JSON.stringify({ version: 2, checks: [], verifiers: [], x: 1 }));
  git("add", "-A");
  git("commit", "-qm", "ci");
  const run = (...a: string[]) => JSON.parse(execFileSync("node", [join(import.meta.dirname, "../bin/forge.js"), "review-tier", "--touches", ...a], { cwd: dir, encoding: "utf8" }));
  assert.deepEqual(run("--owned-only", "HEAD~1", "HEAD", "--", ".github/**"), ["forge.json"]);
  assert.deepEqual(run("HEAD~1", "HEAD", "--", ".github/**").sort(), [".github/workflows/ci.yml", "forge.json"]);
  // A name git would quote (non-ASCII, a quote) is still matched.
  writeFileSync(join(dir, ".github/workflows/é\".yml"), "on: push\n");
  git("add", "-A");
  git("commit", "-qm", "odd name");
  assert.deepEqual(run("HEAD~1", "HEAD", "--", ".github/**"), [".github/workflows/é\".yml"]);
});
