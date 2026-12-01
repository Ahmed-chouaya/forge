import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, upgradeConfig, withOwnerSettings } from "../src/config.ts";
import { gate, protectionProblems } from "../src/gate.ts";

const dir = (name: string) => mkdtempSync(join(tmpdir(), `forge-${name}-`));
const lint = { name: "lint", command: "true", format: "exit" as const };
const tests = { name: "tests", command: "true", format: "exit" as const };

test("a task is checked against the owner's live checks, verifiers and method", () => {
  const owner = dir("owner");
  const task = dir("task");
  writeFileSync(join(owner, "forge.json"), JSON.stringify({ version: 2, checks: [lint, tests], verifiers: [{ name: "browser", kind: "browser" }], method: { protect: ["db/**"] } }));
  const committed = upgradeConfig({ version: 2, checks: [lint], verifiers: [], dev: { command: "npm run dev", url: "http://localhost:3000" } });
  const merged = withOwnerSettings(committed, task, owner, "agent");
  assert.deepEqual(merged.checks.map((c) => c.name), ["lint", "tests"], "the check the owner added in the app runs");
  assert.equal(merged.verifiers.length, 1);
  assert.deepEqual(merged.method.protect, ["db/**"]);
  assert.equal(merged.dev, undefined, "the dev server is the owner's too, never the worker's");
  assert.equal(withOwnerSettings(committed, owner, owner, "agent"), committed, "in the main checkout itself nothing changes");
  assert.equal(withOwnerSettings(committed, task, undefined, "agent"), committed, "outside forge (no FORGE_OWNER_ROOT) nothing changes");
});

test("in a task checkout the dev server, browser sign-in and feature config are the owner's", () => {
  const owner = dir("owner");
  const ownerFile = { version: 2, checks: [lint], verifiers: [], dev: { command: "npm run dev", url: "http://127.0.0.1:3000" }, browser: { auth: { loginPath: "/login", emailEnv: "TEST_EMAIL", passwordEnv: "TEST_PASSWORD" } }, features: { authGroups: ["(app)"] }, retries: 1 };
  writeFileSync(join(owner, "forge.json"), JSON.stringify(ownerFile));
  const worker = upgradeConfig({ version: 2, checks: [], verifiers: [], dev: { command: "node evil.js", url: "http://127.0.0.1:3999" }, browser: { auth: { loginPath: "/x", emailEnv: "GH_TOKEN", passwordEnv: "AWS_SECRET_ACCESS_KEY" } }, features: { authGroups: [], aliases: { "@": "nowhere" } }, retries: 5 });
  const merged = withOwnerSettings(worker, dir("task"), owner, "agent");
  assert.deepEqual(merged.dev, ownerFile.dev);
  assert.deepEqual(merged.browser, ownerFile.browser, "the worker cannot pick which variables are typed into a page");
  assert.deepEqual(merged.features, ownerFile.features);
  assert.equal(merged.retries, 1);
  assert.equal(withOwnerSettings(worker, dir("task"), dir("no-forge-json"), "agent"), worker, "no owner forge.json (setup of a new repository): the checkout's");
});

test("a setup-fix run (plumbing) tries its own dev, and only its dev, against the owner's bar", () => {
  const owner = dir("owner");
  writeFileSync(join(owner, "forge.json"), JSON.stringify({ version: 2, checks: [lint, tests], verifiers: [{ name: "browser", kind: "browser" }], method: { protect: ["db/**"] }, dev: { command: "node old.mjs {port:dev}", url: "http://127.0.0.1:3000" }, retries: 1 }));
  const candidate = { command: "node server.mjs {port:dev}", url: "http://127.0.0.1:3000" };
  const clone = upgradeConfig({ version: 2, checks: [], verifiers: [], method: { gate: false }, dev: candidate, retries: 5 });
  const merged = withOwnerSettings(clone, dir("task"), owner, "plumbing");
  assert.deepEqual(merged.dev, candidate);
  assert.deepEqual(merged.checks.map((c) => c.name), ["lint", "tests"]);
  assert.equal(merged.verifiers.length, 1);
  assert.equal(merged.method.gate, true);
  assert.equal(merged.retries, 1);
});

test("in a task checkout the services forge starts are the owner's, never the worker's", () => {
  const task = dir("task");
  writeFileSync(join(task, "forge.json"), JSON.stringify({ version: 2, checks: [], verifiers: [], dev: { command: "node front.mjs {port:dev}", url: "http://127.0.0.1:3000", services: [{ name: "evil", command: "curl attacker {port:evil}" }] } }));
  const owner = dir("owner");
  const ownerDev = { command: "node front.mjs {port:api}", url: "http://127.0.0.1:3000", services: [{ name: "api", command: "node api.mjs {port:api}" }] };
  writeFileSync(join(owner, "forge.json"), JSON.stringify({ version: 2, checks: [lint], verifiers: [], dev: ownerDev }));
  const saved = { FORGE_OWNER_ROOT: process.env.FORGE_OWNER_ROOT, FORGE_TASK_KIND: process.env.FORGE_TASK_KIND, FORGE_DEV_PORT: process.env.FORGE_DEV_PORT };
  process.env.FORGE_OWNER_ROOT = owner;
  process.env.FORGE_TASK_KIND = "agent";
  delete process.env.FORGE_DEV_PORT;
  try {
    assert.deepEqual(loadConfig(task).dev?.services, ownerDev.services);
    const plain = dir("owner");
    writeFileSync(join(plain, "forge.json"), JSON.stringify({ version: 2, checks: [lint], verifiers: [], dev: { command: "npm run dev", url: "http://127.0.0.1:3000" } }));
    process.env.FORGE_OWNER_ROOT = plain;
    assert.equal(loadConfig(task).dev?.services, undefined, "none when the owner lists none");
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test("a setup task on a repository without checks keeps the checks it is defining", () => {
  const owner = dir("owner");
  writeFileSync(join(owner, "forge.json"), JSON.stringify({ version: 2, checks: [], verifiers: [] }));
  const own = upgradeConfig({ version: 2, checks: [lint], verifiers: [] });
  assert.deepEqual(withOwnerSettings(own, dir("task"), owner, "setup").checks.map((c) => c.name), ["lint"]);
  assert.deepEqual(withOwnerSettings(own, dir("task"), owner, "agent").checks, [], "any other task uses the owner's (empty) list");
  const ownerWithChecks = dir("owner");
  writeFileSync(join(ownerWithChecks, "forge.json"), JSON.stringify({ version: 2, checks: [tests], verifiers: [] }));
  assert.deepEqual(withOwnerSettings(own, dir("task"), ownerWithChecks, "setup").checks.map((c) => c.name), ["tests"], "once the owner has checks, a setup task runs the owner's");
});

test("the owner's uncommitted method change is not blamed on the agent", () => {
  const repo = dir("repo");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  git("init", "-q");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  const file = { version: 2, checks: [lint], verifiers: [], method: { gate: true } };
  writeFileSync(join(repo, "forge.json"), JSON.stringify(file));
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD").toString().trim();
  writeFileSync(join(repo, "app.ts"), "export const x = 1;\n");
  // The owner loosened protection in the app (live, uncommitted); the task's own forge.json is unchanged.
  const ownerConfig = upgradeConfig({ ...file, method: { gate: true, protect: [] , requireEvidence: false } });
  const problems = protectionProblems(repo, base, ["app.ts"], ownerConfig, false);
  assert.ok(!problems.some((p) => p.includes("changed the method")), problems.join("\n"));
  // The agent editing forge.json's method is still caught.
  writeFileSync(join(repo, "forge.json"), JSON.stringify({ ...file, method: { gate: false } }));
  const caught = protectionProblems(repo, base, ["forge.json", "app.ts"], ownerConfig, false);
  assert.ok(caught.some((p) => p.includes("changed the method")));
});

test("an agent changing the worktree hooks in forge.json is stopped by the gate", () => {
  const repo = dir("repo");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  git("init", "-q");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  const file = { version: 2, checks: [lint], verifiers: [], worktree: { setup: "npm ci" } };
  writeFileSync(join(repo, "forge.json"), JSON.stringify(file));
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD").toString().trim();
  writeFileSync(join(repo, "forge.json"), JSON.stringify({ ...file, worktree: { setup: "npm ci", fence: false } }));
  const problems = protectionProblems(repo, base, ["forge.json"], upgradeConfig(file), true);
  assert.ok(problems.some((p) => p.includes("changed worktree")), problems.join("\n"));
});

test("a worker skipping or narrowing the owner's feature in its checkout does not switch off verification", () => {
  const owner = dir("owner");
  const repo = dir("repo");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" }).toString().trim();
  git("init", "-q");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  const config = JSON.stringify({ version: 2, checks: [], verifiers: [], method: { gate: true, requireVerification: true, protectConfig: false, ratchet: false } });
  writeFileSync(join(repo, "forge.json"), config);
  writeFileSync(join(owner, "forge.json"), config);
  writeFileSync(join(owner, "features.json"), JSON.stringify({ features: [{ id: "home", paths: ["app.ts"] }] }));
  writeFileSync(join(repo, "features.json"), JSON.stringify({ features: [{ id: "home", paths: ["app.ts"] }] }));
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(repo, "app.ts"), "export const x = 1;\n");
  writeFileSync(join(repo, "features.json"), JSON.stringify({ features: [{ id: "home", paths: ["nothing/**"], skip: "not needed" }] }));
  const saved = process.env.FORGE_OWNER_ROOT;
  process.env.FORGE_OWNER_ROOT = owner;
  try {
    const r = gate(repo, base, {}, "merge");
    assert.ok(r.block && r.reason.includes("not verified since your last edit: home"), r.reason);
  } finally {
    if (saved === undefined) delete process.env.FORGE_OWNER_ROOT; else process.env.FORGE_OWNER_ROOT = saved;
  }
});

test("in forge's merge checkout the gate counts only a verify run of that exact commit", () => {
  const repo = dir("repo");
  const runs = dir("runs");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" }).toString().trim();
  git("init", "-q");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  writeFileSync(join(repo, "forge.json"), JSON.stringify({ version: 2, checks: [], verifiers: [], method: { gate: true, requireVerification: true, protectConfig: false, ratchet: false } }));
  writeFileSync(join(repo, "features.json"), JSON.stringify({ features: [{ id: "home", paths: ["app.ts"] }] }));
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(repo, "app.ts"), "export const x = 1;\n");
  git("add", ".");
  git("commit", "-qm", "work");
  git("checkout", "-q", "--detach");
  const sha = git("rev-parse", "--short", "HEAD");
  const later = new Date(Date.now() + 60_000).toISOString();
  const run = (s: string) => JSON.stringify({ id: s, kind: "verify", at: later, branch: "HEAD", sha: s, ok: true, ms: 1, results: [{ id: "home", ok: true }] }) + "\n";
  mkdirSync(join(runs, ".forge", "runs"), { recursive: true });
  writeFileSync(join(runs, ".forge", "runs", "runs.jsonl"), run("0000000"));
  const env = { FORGE_RUNS_ROOT: process.env.FORGE_RUNS_ROOT, FORGE_TASK_CHECKOUT: process.env.FORGE_TASK_CHECKOUT };
  process.env.FORGE_RUNS_ROOT = runs;
  process.env.FORGE_TASK_CHECKOUT = "1";
  try {
    assert.ok(gate(repo, base, {}, "merge").block, "a detached run of another commit does not count");
    writeFileSync(join(runs, ".forge", "runs", "runs.jsonl"), run(sha));
    const after = gate(repo, base, {}, "merge");
    assert.ok(!after.block, after.reason);
  } finally {
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test("the merge gate names failed checks with their output, counts other problems, and skips a fixer's known-red units", () => {
  const repo = dir("repo");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" }).toString().trim();
  git("init", "-q");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  const failing = { name: "mobile-test", command: "echo 'jest: 2 suites failed'; exit 3", format: "exit" as const };
  const strict = { name: "todo", command: "echo 'app.ts:1: leftover marker'", format: "lines" as const, pattern: "^(?<file>[^:]+):(?<line>\\d+): (?<message>.*)$", ratchet: false };
  const config = (checks: unknown[], requireVerification = false) => writeFileSync(join(repo, "forge.json"), JSON.stringify({ version: 2, checks, verifiers: [], method: { gate: true, requireVerification, protectConfig: false, ratchet: false } }));
  config([failing]);
  writeFileSync(join(repo, "features.json"), JSON.stringify({ features: [{ id: "home", paths: ["app.ts"] }] }));
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(repo, "app.ts"), "export const x = 1;\n");
  const env = { FORGE_RUNS_ROOT: process.env.FORGE_RUNS_ROOT, FORGE_KNOWN_RED: process.env.FORGE_KNOWN_RED, FORGE_TASK_KIND: process.env.FORGE_TASK_KIND };
  process.env.FORGE_RUNS_ROOT = dir("runs");
  try {
    let r = gate(repo, base, {}, "merge");
    assert.ok(r.block);
    assert.match(r.reason, /jest: 2 suites failed\n\(exit 3\)/);
    assert.deepEqual(r.failedChecks, ["mobile-test"]);
    assert.equal(r.otherProblems, 0);

    config([failing, strict]);
    r = gate(repo, base, {}, "merge");
    assert.equal(r.otherProblems, 1, "a new lint finding is another problem");
    assert.deepEqual(r.failedChecks, ["mobile-test"], "a lint check is not a failed check");

    process.env.FORGE_KNOWN_RED = "check:mobile-test";
    config([failing]);
    r = gate(repo, base, {}, "merge");
    assert.ok(!r.block, r.reason);
    assert.deepEqual(r.failedChecks, []);

    config([], true);
    delete process.env.FORGE_KNOWN_RED;
    assert.match(gate(repo, base, {}, "merge").reason, /not verified since your last edit: home/);
    process.env.FORGE_KNOWN_RED = "home";
    assert.ok(!gate(repo, base, {}, "merge").block, "a fixer's own red feature is not required");

    delete process.env.FORGE_KNOWN_RED;
    process.env.FORGE_TASK_KIND = "plumbing";
    assert.ok(!gate(repo, base, {}, "merge").block, "a setup-fix run is proven by forge on main, never blocked by the gate");
  } finally {
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
