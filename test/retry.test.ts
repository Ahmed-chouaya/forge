import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { freePort, verify } from "../src/verify.ts";

test("a page that fails once and then passes is marked flaky, not failed; a page that always fails still fails", async () => {
  const root = mkdtempSync(join(tmpdir(), "forge-retry-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const port = await freePort();
  const server = `let n=0;require('http').createServer((q,s)=>{s.setHeader('content-type','text/html');if(q.url==='/once'){n++;s.end(n===1?'<script>console.error(\\"first load breaks\\")</script>ok':'ok')}else if(q.url==='/always'){s.end('<script>console.error(\\"always\\")</script>bad')}else s.end('ok')}).listen(${port})`;
  writeFileSync(join(root, "server.js"), server);
  writeFileSync(join(root, "forge.json"), JSON.stringify({ pack: "ts-web", dev: { command: `node server.js`, url: `http://localhost:${port}` }, lint: { paths: ["."] }, rules: {}, viewports: ["desktop"], concurrency: 1 }));
  writeFileSync(join(root, "features.json"), JSON.stringify({ features: [{ id: "once", path: "/once" }, { id: "always", path: "/always" }] }));
  process.env.FORGE_RUNS_ROOT = root;
  try {
    const run = await verify(root, { ids: [] });
    assert.ok(run);
    const once = run.results.find((r) => r.id === "once")!;
    const always = run.results.find((r) => r.id === "always")!;
    assert.equal(once.ok, true);
    assert.equal(once.flaky, true);
    assert.match(once.warnings[0]!, /flaky: failed once/);
    assert.equal(always.ok, false);
    assert.equal(run.ok, false);
    assert.equal(run.flaky, 1);
  } finally {
    delete process.env.FORGE_RUNS_ROOT;
  }
});
