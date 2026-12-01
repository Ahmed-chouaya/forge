import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, verify } from "../src/verify.ts";

const cli = join(import.meta.dirname, "..", "bin", "forge.js");

async function repoWithDeadDevServer() {
  const root = mkdtempSync(join(tmpdir(), "forge-start-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const port = await freePort();
  writeFileSync(join(root, "forge.json"), JSON.stringify({
    version: 2, checks: [], method: {},
    dev: { command: "node -e 'process.exit(3)'", url: `http://127.0.0.1:${port}` },
    verifiers: [{ name: "page", kind: "command", command: 'curl -fsS "$FORGE_DEV_URL" > "$FORGE_EVIDENCE_DIR/page.txt"', server: true }, { name: "plain", kind: "command", command: 'echo ok > "$FORGE_EVIDENCE_DIR/ok.txt"' }],
  }));
  writeFileSync(join(root, "features.json"), JSON.stringify({ features: [{ id: "home", path: null, verifier: "page" }, { id: "api", path: null, verifier: "plain" }] }));
  return root;
}

test("a dev server that never starts fails every page-opening unit in a recorded run instead of throwing", async () => {
  const root = await repoWithDeadDevServer();
  process.env.FORGE_RUNS_ROOT = root;
  try {
    const run = await verify(root, { ids: [] });
    assert.ok(run);
    const home = run.results.find((r) => r.id === "home")!;
    assert.equal(home.ok, false);
    assert.match(home.problems.join(), /the dev server, a service or the browser did not start: dev server exited/);
    assert.equal(run.results.find((r) => r.id === "api")!.ok, true, "a unit that needs no dev server still runs");
    assert.equal(run.ok, false);
  } finally {
    delete process.env.FORGE_RUNS_ROOT;
  }
});

test("forge verify --json: stdout holds only the JSON, exit 1 on a start failure", async () => {
  const root = await repoWithDeadDevServer();
  const res = spawnSync(process.execPath, [cli, "verify", "--json"], { cwd: root, encoding: "utf8", env: { ...process.env, FORGE_RUNS_ROOT: root } });
  assert.equal(res.status, 1, res.stderr);
  const run = JSON.parse(res.stdout) as { results: { id: string; ok: boolean }[] };
  assert.equal(run.results.find((r) => r.id === "home")!.ok, false);
  assert.match(res.stderr, /starting dev server/, "progress lines go to stderr");
});
