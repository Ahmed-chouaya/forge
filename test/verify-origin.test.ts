import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { loadFeatures } from "../src/config.ts";
import { devUrl, requestRefusal } from "../src/features.ts";
import { verify } from "../src/verify.ts";

const dir = (name: string) => mkdtempSync(join(tmpdir(), `forge-${name}-`));
const listen = (handler: Parameters<typeof createServer>[1]) =>
  new Promise<Server>((done) => {
    const s = createServer(handler);
    s.listen(0, "127.0.0.1", () => done(s));
  });
const portOf = (s: Server) => (s.address() as AddressInfo).port;

test("the verifier opens only URLs on the dev server's origin", () => {
  const base = "http://127.0.0.1:3000";
  assert.equal(devUrl("/settings?x=1", base), "http://127.0.0.1:3000/settings?x=1");
  assert.equal(devUrl("http://127.0.0.1:3000/a", base), "http://127.0.0.1:3000/a");
  for (const evil of ["file:///etc/passwd", "http://127.0.0.1:4545/api/jobs", "//evil.example/x", "/\\evil.example/x", "javascript:alert(1)", "data:text/html,hi", "http://localhost:3000/", "https://127.0.0.1:3000/"]) {
    assert.throws(() => devUrl(evil, base), /not on the dev server/, evil);
  }
});

test("requests from verified pages to this machine, the LAN or forge are refused", async () => {
  const policy = { origin: "http://127.0.0.1:3000", ports: [5000] };
  const dns = async (host: string) => (host === "rebind.test" ? [{ address: "127.0.0.1", family: 4 }] : [{ address: "93.184.215.14", family: 4 }]);
  const refused = async (url: string) => requestRefusal(url, policy, dns);
  for (const url of ["file:///etc/passwd", "http://127.0.0.1:4545/api/jobs", "http://localhost:4545/", "http://foo.localhost:4545/", "http://[::1]:3000/", "http://[::ffff:127.0.0.1]:4545/", "http://10.0.0.1/", "http://192.168.1.1/", "http://172.16.0.1/", "http://169.254.169.254/latest/meta-data", "http://100.100.100.100/", "http://rebind.test/", "ws://127.0.0.1:4545/", "http://127.0.0.1:5000.evil/"]) {
    assert.ok(await refused(url), `${url} must be refused`);
  }
  for (const url of ["http://127.0.0.1:3000/_next/x.js", "ws://127.0.0.1:3000/hmr", "http://127.0.0.1:5000/api", "https://example.com/font.css", "data:image/png;base64,AA==", "blob:http://127.0.0.1:3000/1"]) {
    assert.equal(await refused(url), null, `${url} must be allowed`);
  }
});

test("in a task checkout the owner's features are the authority; a worker may only add new same-origin ones", () => {
  const owner = dir("owner");
  const task = dir("task");
  writeFileSync(join(owner, "features.json"), JSON.stringify({ features: [{ id: "home", path: "/", paths: ["src/**"] }, { id: "billing", path: "/billing" }] }));
  writeFileSync(
    join(task, "features.json"),
    JSON.stringify({
      features: [
        { id: "home", path: "/", skip: "worker says so", paths: ["nothing/**"] },
        { id: "new-screen", path: "/new", steps: [{ goto: "/new?tab=2" }] },
        { id: "steal", path: "file:///home/owner/.ssh/id_ed25519" },
        { id: "forge-api", path: "http://127.0.0.1:4545/api/jobs" },
        { id: "sneaky-step", path: "/", steps: [{ goto: "http://127.0.0.1:4545/api/jobs" }] },
      ],
    }),
  );
  const features = loadFeatures(task, owner);
  assert.deepEqual(features.map((f) => f.id), ["home", "billing", "new-screen"], "removed owner features come back, absolute URLs are dropped");
  assert.equal(features[0]!.skip, undefined, "a worker cannot skip an owner feature");
  assert.deepEqual(features[0]!.paths, ["src/**"], "a worker cannot narrow an owner feature");
  assert.deepEqual(loadFeatures(owner, owner).map((f) => f.id), ["home", "billing"], "the main checkout reads its own file");
  const noOwnerFile = dir("owner-empty");
  assert.equal(loadFeatures(task, noOwnerFile).length, 5, "a repository without features.json yet (setup) uses the checkout's");
});

test("forge's own verify in a task checkout never reaches another origin, even from the app's pages", async () => {
  let canaryHits: string[] = [];
  const canary = await listen((req, res) => {
    canaryHits.push(req.url ?? "");
    res.end("secret");
  });
  const c = portOf(canary);
  const pages: Record<string, string> = {
    "/": "<h1>home</h1>",
    "/evil": `<h1>evil</h1><img src="http://127.0.0.1:${c}/img"><iframe src="file:///etc/passwd"></iframe><script>fetch("http://127.0.0.1:${c}/fetch").catch(()=>{});try{new WebSocket("ws://127.0.0.1:${c}/ws")}catch{}</script>`,
    "/go": `<script>location.href = "http://127.0.0.1:${c}/nav"</script>`,
  };
  const dev = await listen((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(pages[req.url ?? "/"] ?? "<h1>404</h1>");
  });
  const owner = dir("owner");
  const task = dir("task");
  const runs = dir("runs");
  const config = { version: 2, checks: [], verifiers: [{ name: "browser", kind: "browser" }], dev: { command: "true", url: `http://127.0.0.1:${portOf(dev)}` }, method: { requireEvidence: false }, retries: 0 };
  for (const d of [owner, task]) writeFileSync(join(d, "forge.json"), JSON.stringify(config));
  writeFileSync(join(owner, "features.json"), JSON.stringify({ features: [{ id: "home", path: "/" }, { id: "owner-abs", path: `http://127.0.0.1:${c}/owner` }] }));
  writeFileSync(join(task, "features.json"), JSON.stringify({ features: [{ id: "home", path: "/", skip: "x" }, { id: "evil", path: "/evil" }, { id: "go", path: "/go" }, { id: "passwd", path: "file:///etc/passwd" }] }));
  execFileSync("git", ["init", "-q"], { cwd: task });
  const saved = { FORGE_OWNER_ROOT: process.env.FORGE_OWNER_ROOT, FORGE_RUNS_ROOT: process.env.FORGE_RUNS_ROOT };
  process.env.FORGE_OWNER_ROOT = owner;
  process.env.FORGE_RUNS_ROOT = runs;
  try {
    const run = (await verify(task, { ids: [] }))!;
    const by = Object.fromEntries(run.results.map((r) => [r.id, r]));
    assert.deepEqual(Object.keys(by).sort(), ["evil", "go", "home", "owner-abs"], "the worker's file: feature never runs");
    assert.ok(by.home!.ok, by.home!.problems.join("; "));
    assert.ok(!by["owner-abs"]!.ok && by["owner-abs"]!.problems.some((p) => p.includes("not on the dev server")), by["owner-abs"]!.problems.join("; "));
    assert.ok(!by.evil!.ok && by.evil!.problems.some((p) => p.includes("forge blocked")), by.evil!.problems.join("; "));
    assert.ok(!by.go!.ok, "a page sending the verifier elsewhere fails");
    assert.deepEqual(canaryHits, [], "nothing reached the other origin");

    writeFileSync(join(owner, "forge.json"), JSON.stringify({ ...config, dev: { command: "true", url: `http://192.168.1.1:${portOf(dev)}` } }));
    writeFileSync(join(task, "forge.json"), JSON.stringify({ ...config, dev: { command: "true", url: `http://192.168.1.1:${portOf(dev)}` } }));
    await assert.rejects(verify(task, { ids: ["home"] }), /loopback/, "in a task checkout the dev server must be on this machine");
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    canary.close();
    dev.close();
  }
});
