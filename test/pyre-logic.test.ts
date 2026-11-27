import { test } from "node:test";
import assert from "node:assert/strict";
import { nextStep, stepIndex } from "../web/src/pyre/steps.ts";
import { createSaveQueue } from "../web/src/pyre/save-queue.ts";
import { checkFile } from "../web/src/attach-check.ts";
import { missing } from "../web/src/config-check.ts";

test("nextStep leaves a value between steps to the next step in that direction", () => {
  assert.equal(nextStep(2.4, 6, 1), 3);
  assert.equal(nextStep(2.4, 6, -1), 2);
  assert.equal(nextStep(2, 6, 1), 3);
  assert.equal(nextStep(5, 6, 1), 5);
  assert.equal(nextStep(0, 6, -1), 0);
});

test("stepIndex places stored amounts on the steps", () => {
  const stall = [2, 5, 7.5, 10, 20, 30];
  const budget = [2, 5, 10, 20, 30, 40];
  assert.equal(stepIndex(7.5, stall), 2);
  assert.equal(stepIndex(12, budget), 2.2);
  assert.equal(stepIndex(500, budget), 5);
  assert.equal(stepIndex(1, budget), 0);
  assert.equal(stepIndex(Number.NaN, budget), 0);
});

test("the save queue runs saves one at a time, in order, and a failure does not stop the next", async () => {
  const order: string[] = [];
  const results: [string, string | null][] = [];
  const run = createSaveQueue((f, e) => results.push([f, e]));
  const failed: string[] = [];
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  void run("a", async () => { await wait(20); order.push("a"); });
  void run("b", async () => { order.push("b"); throw new Error("refused"); }, () => failed.push("b"));
  await run("c", async () => { order.push("c"); });
  assert.deepEqual(order, ["a", "b", "c"]);
  assert.deepEqual(results, [["a", null], ["b", "refused"], ["c", null]]);
  assert.deepEqual(failed, ["b"]);
});

test("checkFile matches the server's attachment rules", () => {
  for (const name of ["a.png", "a.JPG", "a.jpeg", "a.gif", "a.webp", "a.pdf", "a.txt", "a.md", "a.csv", "a.json", "a.log", ""]) assert.equal(checkFile({ name, size: 10 }), null, name);
  assert.match(checkFile({ name: "a.exe", size: 10 })!, /images, PDF or text/);
  assert.match(checkFile({ name: "a.png", size: 0 })!, /empty/);
  assert.equal(checkFile({ name: "a.png", size: 15 * 1024 * 1024 }), null);
  assert.match(checkFile({ name: "a.png", size: 15 * 1024 * 1024 + 1 })!, /15 MB/);
});

test("missing says what validate_config would refuse in a draft", () => {
  const out = missing({
    checks: [{ name: "", command: "x", format: "exit" }, { name: "lint", command: "x", format: "oxlint" }, { name: "lint", command: "y", format: "exit" }, { name: "grep", command: "x", format: "lines", pattern: "(.*)" }],
    verifiers: [{ name: "browser", kind: "browser" }, { name: "cmd", kind: "command", command: "" }],
    dev: { command: "npm run dev", url: "localhost" },
  });
  assert.deepEqual(Object.keys(out).sort(), ["check:0", "check:2", "check:3", "verifier:0", "verifier:1"]);
  assert.deepEqual(missing({ checks: [{ name: "t", command: "x", format: "exit" }], verifiers: [{ name: "b", kind: "browser" }], dev: { command: "x", url: "http://l" } }), {});
});
