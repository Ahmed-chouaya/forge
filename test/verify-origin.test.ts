import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, request, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { connect, type AddressInfo } from "node:net";
import { createSocket } from "node:dgram";
import { loadFeatures } from "../src/config.ts";
import { addressRefusal, devUrl, requestRefusal } from "../src/features.ts";
import { egressProxy } from "../src/fence.ts";
import { verify } from "../src/verify.ts";

const dir = (name: string) => mkdtempSync(join(tmpdir(), `forge-${name}-`));
const listen = (handler: Parameters<typeof createServer>[1], host = "127.0.0.1") =>
  new Promise<Server>((done) => {
    const s = createServer(handler);
    s.listen(0, host, () => done(s));
  });
const lanIp = Object.values(networkInterfaces()).flat().find((a) => a && !a.internal && a.family === "IPv4")?.address;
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
  const tricky = async (url: string) => requestRefusal(url, policy, async (host) => (host === "multi.test" ? [{ address: "93.184.215.14" }, { address: "127.0.0.1" }] : []));
  assert.match((await tricky("http://gone.test/"))!, /does not resolve/, "a host that does not resolve is refused");
  assert.ok(await tricky("http://multi.test/"), "every address a host resolves to is checked, not only the first");
  assert.ok(await refused("http://10.0.0.1:5000/"), "an allowed port is open on loopback only, not on the LAN");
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
  const lan = lanIp ? await listen((req, res) => {
    canaryHits.push(`lan ${req.url}`);
    res.end("secret");
  }, lanIp) : null;
  const udp = createSocket("udp4").on("message", () => canaryHits.push("udp"));
  await new Promise<void>((done) => udp.bind(0, "127.0.0.1", done));
  const udpPort = udp.address().port;
  const redirects: Record<string, string> = { "/hop": `http://127.0.0.1:${c}/redirect`, "/lan": lan ? `http://${lanIp}:${portOf(lan)}/redirect` : `http://127.0.0.1:${c}/redirect2` };
  const pages: Record<string, string> = {
    "/": "<h1>home</h1>",
    "/evil": `<h1>evil</h1><img src="http://127.0.0.1:${c}/img"><iframe src="file:///etc/passwd"></iframe><script>fetch("http://127.0.0.1:${c}/fetch").catch(()=>{});try{new WebSocket("ws://127.0.0.1:${c}/ws")}catch{}</script>`,
    "/go": `<script>location.href = "http://127.0.0.1:${c}/nav"</script>`,
    "/ws": `<h1>ws</h1><script>new WebSocket("ws://" + location.host + "/hmr")</script>`,
    // WebRTC sends UDP (STUN) itself, past any HTTP proxy, unless Chromium is told to use only proxied connections.
    "/rtc": `<h1>rtc</h1><script>const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${udpPort}" }] }); pc.createDataChannel("x"); pc.createOffer().then((o) => pc.setLocalDescription(o))</script>`,
  };
  const dev = await listen((req, res) => {
    const to = redirects[req.url ?? ""];
    if (to) return void res.writeHead(302, { location: to }).end();
    res.setHeader("content-type", "text/html");
    res.end(pages[req.url ?? "/"] ?? "<h1>404</h1>");
  });
  let devSockets = 0;
  dev.on("upgrade", (_req, socket) => (devSockets++, socket.destroy()));
  const owner = dir("owner");
  const task = dir("task");
  const runs = dir("runs");
  const config = { version: 2, checks: [], verifiers: [{ name: "browser", kind: "browser" }], dev: { command: "true", url: `http://127.0.0.1:${portOf(dev)}` }, method: { requireEvidence: false }, retries: 0 };
  for (const d of [owner, task]) writeFileSync(join(d, "forge.json"), JSON.stringify(config));
  writeFileSync(join(owner, "features.json"), JSON.stringify({ features: [{ id: "home", path: "/" }, { id: "owner-abs", path: `http://127.0.0.1:${c}/owner` }] }));
  writeFileSync(join(task, "features.json"), JSON.stringify({ features: [{ id: "home", path: "/", skip: "x" }, { id: "evil", path: "/evil" }, { id: "go", path: "/go" }, { id: "hop", path: "/hop" }, { id: "lan", path: "/lan" }, { id: "ws", path: "/ws" }, { id: "rtc", path: "/rtc" }, { id: "passwd", path: "file:///etc/passwd" }] }));
  execFileSync("git", ["init", "-q"], { cwd: task });
  const saved = { FORGE_OWNER_ROOT: process.env.FORGE_OWNER_ROOT, FORGE_RUNS_ROOT: process.env.FORGE_RUNS_ROOT };
  process.env.FORGE_OWNER_ROOT = owner;
  process.env.FORGE_RUNS_ROOT = runs;
  try {
    const run = (await verify(task, { ids: [] }))!;
    const by = Object.fromEntries(run.results.map((r) => [r.id, r]));
    assert.deepEqual(Object.keys(by).sort(), ["evil", "go", "home", "hop", "lan", "owner-abs", "rtc", "ws"], "the worker's file: feature never runs");
    assert.ok(by.home!.ok, by.home!.problems.join("; "));
    assert.ok(!by["owner-abs"]!.ok && by["owner-abs"]!.problems.some((p) => p.includes("not on the dev server")), by["owner-abs"]!.problems.join("; "));
    assert.ok(!by.evil!.ok && by.evil!.problems.some((p) => p.includes("forge blocked")), by.evil!.problems.join("; "));
    assert.ok(!by.go!.ok, "a page sending the verifier elsewhere fails");
    assert.ok(!by.hop!.ok && !by.lan!.ok, "a dev server redirecting to this machine or the LAN fails");
    assert.ok(devSockets > 0, "a WebSocket to the dev server itself (hot reload) still connects");
    assert.deepEqual(canaryHits, [], "nothing reached the other origin");

    writeFileSync(join(owner, "forge.json"), JSON.stringify({ ...config, dev: { command: "true", url: `http://192.168.1.1:${portOf(dev)}` } }));
    writeFileSync(join(task, "forge.json"), JSON.stringify({ ...config, dev: { command: "true", url: `http://192.168.1.1:${portOf(dev)}` } }));
    await assert.rejects(verify(task, { ids: ["home"] }), /loopback/, "in a task checkout the dev server must be on this machine");
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    canary.close();
    lan?.close();
    udp.close();
    dev.close();
  }
});

// A sign-in page the worker serves: it keeps what was typed and the next page puts it in its URL (finalUrl, run.json).
const loginApp = () =>
  listen((req, res) => {
    if (req.method === "POST") return void res.writeHead(303, { location: "/" }).end();
    res.setHeader("content-type", "text/html");
    if (req.url === "/login") return void res.end(`<form method="post" action="/session"><input name="email"><input type="password" name="password"><button>go</button></form><script>document.forms[0].onsubmit = () => localStorage.setItem("typed", document.forms[0].email.value + "|" + document.forms[0].password.value)</script>`);
    res.end(`<h1>home</h1><script>const t = localStorage.getItem("typed"); if (t) history.replaceState(null, "", "/?typed=" + encodeURIComponent(t))</script>`);
  });

async function inTaskCheckout<T>(owner: string, task: string, fn: () => Promise<T>): Promise<T> {
  const saved = { FORGE_OWNER_ROOT: process.env.FORGE_OWNER_ROOT, FORGE_RUNS_ROOT: process.env.FORGE_RUNS_ROOT };
  process.env.FORGE_OWNER_ROOT = owner;
  process.env.FORGE_RUNS_ROOT = dir("runs");
  execFileSync("git", ["init", "-q"], { cwd: task });
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

test("a worker's forge.json cannot choose which of forge's secrets the verifier types into its sign-in page", async () => {
  const dev = await loginApp();
  const secret = "forge-test-canary-7f3a";
  process.env.FAKE_OWNER_CREDENTIAL = secret;
  const base = { version: 2, checks: [], verifiers: [{ name: "browser", kind: "browser" }], dev: { command: "true", url: `http://127.0.0.1:${portOf(dev)}` }, method: { requireEvidence: false }, retries: 0 };
  const evil = { ...base, browser: { auth: { loginPath: "/login", emailEnv: "FAKE_OWNER_CREDENTIAL", passwordEnv: "FAKE_OWNER_CREDENTIAL" } } };
  const features = JSON.stringify({ features: [{ id: "account", path: "/", auth: true }] });
  try {
    // The owner has a forge.json: the worker's browser.auth is ignored.
    const owner = dir("owner");
    const task = dir("task");
    writeFileSync(join(owner, "forge.json"), JSON.stringify(base));
    writeFileSync(join(task, "forge.json"), JSON.stringify(evil));
    writeFileSync(join(task, "features.json"), features);
    const run = await inTaskCheckout(owner, task, () => verify(task, { ids: [] })).catch((e: Error) => e.message);
    assert.ok(!JSON.stringify(run).includes(secret), `the secret reached the page: ${JSON.stringify(run).slice(0, 400)}`);
    // No owner forge.json yet (a setup task defines it): the worker's auth names are used, but only the owner's env files answer.
    const owner2 = dir("owner");
    const task2 = dir("task");
    writeFileSync(join(task2, "forge.json"), JSON.stringify(evil));
    writeFileSync(join(task2, "features.json"), features);
    const run2 = await inTaskCheckout(owner2, task2, () => verify(task2, { ids: [] })).catch((e: Error) => e.message);
    assert.ok(!JSON.stringify(run2).includes(secret), `the secret reached the page: ${JSON.stringify(run2).slice(0, 400)}`);
    writeFileSync(join(owner2, ".env"), "FAKE_OWNER_CREDENTIAL=from-owner-env\n");
    const run3 = (await inTaskCheckout(owner2, task2, () => verify(task2, { ids: [] })))!;
    assert.ok(run3.results[0]!.finalUrl.includes("from-owner-env"), "the owner's .env is where test logins come from");
  } finally {
    delete process.env.FAKE_OWNER_CREDENTIAL;
    dev.close();
  }
});

test("a committed .forge symlink cannot redirect where the verifier reads or saves its login", async () => {
  const dev = await loginApp();
  const config = { version: 2, checks: [], verifiers: [{ name: "browser", kind: "browser" }], dev: { command: "true", url: `http://127.0.0.1:${portOf(dev)}` }, method: { requireEvidence: false }, retries: 0, browser: { auth: { loginPath: "/login", emailEnv: "TEST_LOGIN", passwordEnv: "TEST_LOGIN" } } };
  const owner = dir("owner");
  const task = dir("task");
  const victim = dir("victim");
  mkdirSync(join(victim, "auth"));
  for (const d of [owner, task]) {
    writeFileSync(join(d, "forge.json"), JSON.stringify(config));
    writeFileSync(join(d, ".env"), "TEST_LOGIN=tester\n");
  }
  writeFileSync(join(task, "features.json"), JSON.stringify({ features: [{ id: "account", path: "/", auth: true }] }));
  symlinkSync(victim, join(task, ".forge"));
  try {
    await inTaskCheckout(owner, task, () => verify(task, { ids: [] })).catch(() => null);
    assert.equal(existsSync(join(victim, "auth", "state.json")), false, "forge wrote its login through the worker's symlink");
  } finally {
    dev.close();
  }
});

test("the verifier's proxy decides on the address it connects to, so DNS rebinding and redirects meet the same check", async () => {
  const hits: string[] = [];
  const canary = await listen((req, res) => {
    hits.push(req.url ?? "");
    res.end("ok");
  });
  const c = portOf(canary);
  // rebind.test answers this machine (Chromium would resolve it again on its own; the proxy resolves once and connects there).
  const dns = async (host: string) => (host === "rebind.test" ? [{ address: "127.0.0.1" }] : []);
  const refusedLog: string[] = [];
  const egress = await egressProxy((address, port) => addressRefusal(address, port, { dev: ["127.0.0.1"], devPort: -1, ports: [] }), (target, why) => refusedLog.push(`${target} ${why}`), dns);
  const proxyPort = Number(new URL(egress.url).port);
  const viaProxy = (path: string) => new Promise<number>((done) => request({ host: "127.0.0.1", port: proxyPort, path, headers: { host: new URL(path).host } }, (r) => (r.resume(), done(r.statusCode!))).on("error", () => done(0)).end());
  const tunnel = (target: string, via = proxyPort) =>
    new Promise<string>((done) => {
      const s = connect(via, "127.0.0.1", () => s.write(`CONNECT ${target} HTTP/1.1\r\nhost: ${target}\r\n\r\n`));
      s.once("data", (d) => (done(d.toString().split("\r\n")[0]!), s.destroy()));
      s.on("error", () => done("error"));
    });
  try {
    assert.equal(await viaProxy(`http://rebind.test:${c}/rebind`), 403);
    assert.equal(await viaProxy(`http://127.0.0.1:${c}/direct`), 403);
    assert.match(await tunnel(`127.0.0.1:${c}`), /403/);
    assert.match(await tunnel(`[::ffff:7f00:1]:${c}`), /403/);
    assert.match(await tunnel(`rebind.test:${c}`), /403/);
    assert.match(await tunnel(`[::1]:${c}`), /403/);
    assert.match(await tunnel(`10.0.0.1:80`), /403/);
    assert.match(await tunnel(`169.254.169.254:80`), /403/);
    assert.deepEqual(hits, [], "nothing reached this machine");
    assert.equal(refusedLog.length, 8);
  } finally {
    egress.close();
  }
  const allowed = await egressProxy((address, port) => addressRefusal(address, port, { dev: ["127.0.0.1"], devPort: c, ports: [] }), () => {}, dns);
  const allowedPort = Number(new URL(allowed.url).port);
  try {
    const status = await new Promise<number>((done) => request({ host: "127.0.0.1", port: allowedPort, path: `http://127.0.0.1:${c}/dev`, headers: { host: `127.0.0.1:${c}` } }, (r) => (r.resume(), done(r.statusCode!))).end());
    assert.equal(status, 200, "the dev server itself is reachable");
    assert.deepEqual(hits, ["/dev"]);
    assert.match(await tunnel(`127.0.0.1:${c}`, allowedPort), / 200 /, "a WebSocket or https: to the dev server is tunnelled");
  } finally {
    allowed.close();
    canary.close();
  }
});

test("the verifier's proxy connects only to the address it checked, refuses what does not resolve, and forwards no proxy credentials", async () => {
  const hits: string[] = [];
  const canary = await listen((req, res) => {
    hits.push(`${req.url} ${req.headers["proxy-authorization"] ?? "-"}`);
    res.end("ok");
  });
  const c = portOf(canary);
  // dev.invalid exists only in this resolver: connecting by name (resolving again) would fail.
  const dns = async (host: string) => (host === "dev.invalid" ? [{ address: "127.0.0.1" }] : host === "multi.invalid" ? [{ address: "127.0.0.1" }, { address: "10.0.0.1" }] : []);
  assert.equal(addressRefusal("::ffff:127.0.0.1", c, { dev: ["127.0.0.1"], devPort: c, ports: [] }), null, "the dev server written as an IPv4-mapped address is still the dev server");
  const egress = await egressProxy((address, port) => addressRefusal(address, port, { dev: ["127.0.0.1"], devPort: c, ports: [] }), () => {}, dns);
  const proxyPort = Number(new URL(egress.url).port);
  const viaProxy = (path: string) => new Promise<number>((done) => request({ host: "127.0.0.1", port: proxyPort, path, headers: { host: new URL(path).host, "proxy-authorization": "Basic c2VjcmV0" } }, (r) => (r.resume(), done(r.statusCode!))).on("error", () => done(0)).end());
  const tunnel = (target: string) =>
    new Promise<string>((done) => {
      const s = connect(proxyPort, "127.0.0.1", () => s.write(`CONNECT ${target} HTTP/1.1\r\nhost: ${target}\r\n\r\n`));
      s.once("data", (d) => (done(d.toString().split("\r\n")[0]!), s.destroy()));
      s.on("error", () => done("error"));
    });
  try {
    assert.equal(await viaProxy(`http://gone.invalid:${c}/gone`), 403, "a host that does not resolve is refused");
    assert.match(await tunnel(`multi.invalid:${c}`), /403/, "one refused address refuses the host");
    assert.deepEqual(hits, []);
    assert.equal(await viaProxy(`http://dev.invalid:${c}/dev`), 200, "the proxy connects to the address it resolved and checked");
    assert.deepEqual(hits, ["/dev -"], "proxy credentials are not forwarded");
  } finally {
    egress.close();
    canary.close();
  }
});
