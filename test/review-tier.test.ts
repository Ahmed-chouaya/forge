import assert from "node:assert/strict";
import { test } from "node:test";
import { tierOf } from "../src/review-tier.ts";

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
