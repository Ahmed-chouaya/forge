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
