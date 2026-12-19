import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../src/check.ts";
import { loadConfig } from "../src/config.ts";
import { applyPreset } from "../src/presets.ts";

// A hand-edited forge.json is the boundary where forge meets a person, so every way it can be wrong has to
// read as a sentence naming the file and the field. A stack trace about `undefined.file` is not that.

const repo = (config?: unknown) => {
  const root = mkdtempSync(join(tmpdir(), "forge-config-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  if (config !== undefined) writeFileSync(join(root, "forge.json"), typeof config === "string" ? config : JSON.stringify(config));
  return root;
};

test("a check without a name is a validation message, not a crash in the ratchet", () => {
  const root = repo({ version: 2, checks: [{}] });
  assert.throws(() => loadConfig(root), /forge\.json checks\[0\]: needs a string name/);
  // The reported bug was `forge check` on this file dying with "Cannot read properties of undefined (reading 'file')".
  assert.throws(() => check(root, {}), /forge\.json checks\[0\]: needs a string name/);
  assert.throws(() => check(root, {}), (e: Error) => !/undefined/.test(e.message) && !(e instanceof TypeError), "never a TypeError");
});

test("a check with an unusable format or command is refused by name", () => {
  const two = (first: object) => repo({ version: 2, checks: [first, { name: "types", command: "tsc --noEmit", format: "exit" }] });
  assert.throws(() => loadConfig(two({ name: "lint", command: "oxlint" })), /forge\.json checks\[0\]: "lint": format null is not one of oxlint, eslint, sarif, ruff, lines, exit/);
  assert.throws(() => loadConfig(two({ name: "lint", format: "oxlint" })), /forge\.json checks\[0\]: "lint" needs a string command/);
  assert.throws(() => loadConfig(two({ name: "", command: "oxlint", format: "oxlint" })), /forge\.json checks\[0\]: needs a string name/);
  assert.equal(loadConfig(repo({ version: 2, checks: null })).checks.length, 0, "null checks are read as an empty list, not a crash");
});

test("bad JSON names the file it came from", () => {
  assert.throws(() => loadConfig(repo('{"version":2,"checks":[')), /forge\.json is not valid JSON .*forge\.json/);
});

test("preset apply in a repo with no forge.json says to run forge init first", () => {
  const root = repo();
  // The reported bug was ENOENT on <root>/forge.json instead of the one sentence that fixes it.
  assert.throws(() => applyPreset(root, "ts-web-poteto", { install: false }), /no forge\.json in .*: run `forge init` first/);
  assert.throws(() => applyPreset(root, "ts-web-poteto", { install: false }), (e: Error) => !/ENOENT/.test(e.message), "no ENOENT");
});

test("preset apply adds its checks to an existing config and keeps the repo's own", () => {
  const root = repo({ version: 2, checks: [{ name: "types", command: "tsc --noEmit", format: "exit" }], verifiers: [], method: {} });
  const log = applyPreset(root, "ts-web-poteto", { install: false });
  const after = loadConfig(root);
  assert.equal(after.checks[0].name, "types");
  assert.ok(after.checks.length > 1, `the preset's checks were merged: ${JSON.stringify(after.checks.map((c) => c.name))}`);
  assert.ok(log.some((l) => l.startsWith("forge.json:")), log.join("\n"));
});
