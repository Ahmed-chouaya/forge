import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, type Baseline, type Diagnostic } from "../src/ratchet.ts";

const d = (file: string, rule: string, line = 1): Diagnostic => ({ file, rule, line, message: "" });
const baseline: Baseline = { createdAt: "", initialTotal: 3, counts: { "a.ts::r1": 2, "b.ts::r1": 1 } };

test("existing violations pass, new ones fail", () => {
  const res = compare([d("a.ts", "r1"), d("a.ts", "r1"), d("b.ts", "r1"), d("c.ts", "r1")], baseline);
  assert.deepEqual(res.newViolations.map((v) => v.file), ["c.ts"]);
  assert.equal(res.improved, false);
});

test("a file going over its count reports that file's violations", () => {
  const res = compare([d("b.ts", "r1", 1), d("b.ts", "r1", 9), d("a.ts", "r1"), d("a.ts", "r1")], baseline);
  assert.deepEqual(res.newViolations.map((v) => v.line), [1, 9]);
});

test("fixing violations lowers the baseline and never raises it", () => {
  const res = compare([d("a.ts", "r1")], baseline);
  assert.equal(res.improved, true);
  assert.deepEqual(res.baseline.counts, { "a.ts::r1": 1 });
  assert.equal(res.debt, 1);
  assert.equal(res.baseline.initialTotal, 3);
});

test("over-count files report only violations on changed lines when it can tell", async () => {
  const { addedLines } = await import("../src/check.ts");
  const diff = "+++ b/a.ts\n@@ -3,0 +4,2 @@\n+x\n+y\n@@ -10 +12 @@\n-z\n+z\n";
  const changed = addedLines(diff);
  assert.deepEqual([...(changed.get("a.ts") as Set<number>)], [4, 5, 12]);
  const res = compare([d("a.ts", "r1", 1), d("a.ts", "r1", 5), d("a.ts", "r1", 7)], baseline, changed);
  assert.deepEqual(res.newViolations.map((v) => v.line), [5]);
});

test("FORGE_DEV_PORT moves the dev server of a worktree to its own port", async () => {
  const { withPortOverride } = await import("../src/config.ts");
  const { upgradeConfig } = await import("../src/config.ts");
  const config = upgradeConfig({ version: 2, checks: [], verifiers: [], dev: { command: "npx next dev -p 3100", url: "http://localhost:3100" } });
  assert.deepEqual(withPortOverride(config, "3217").dev, { command: "npx next dev -p 3217", url: "http://localhost:3217" });
  assert.deepEqual(withPortOverride(config, undefined).dev, config.dev);
  const deflt = { ...config, dev: { command: "npm run dev", url: "http://localhost" } };
  assert.equal(withPortOverride(deflt, "3300").dev!.url, "http://localhost:3300");
});
