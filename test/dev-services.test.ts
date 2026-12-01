import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { checkServices, fillPorts } from "../src/config.ts";
import { freePort, freePortAvoiding, verify } from "../src/verify.ts";

test("fillPorts fills {port:<name>} and nothing else", () => {
  assert.equal(fillPorts("serve --port {port:dev} --api http://127.0.0.1:{port:api}/", { dev: 3000, api: 4100 }), "serve --port 3000 --api http://127.0.0.1:4100/");
  assert.throws(() => fillPorts("x {port:nope}", { dev: 1 }), /unknown \{port:nope\}/);
  assert.equal(fillPorts("echo {port} ${HOME} {x}", {}), "echo {port} ${HOME} {x}");
});

test("a re-picked port is never one already given to a service", async () => {
  const seq = [4100, 4200, 4300];
  assert.equal(await freePortAvoiding([4100, 4200, undefined], async () => seq.shift()!), 4300);
});

test("checkServices accepts a valid list and refuses names, placeholders and shapes it cannot use", () => {
  const dev = (services: unknown, command = "next dev --port {port:dev}") => ({ command, url: "http://127.0.0.1:3000", services }) as never;
  checkServices(dev([{ name: "api", command: "node api.mjs {port:api}" }, { name: "worker-2", command: "w --port {port:worker-2} --api {port:api}" }], "next dev -p {port:dev} --api {port:api}"));
  checkServices(dev(undefined));
  assert.throws(() => checkServices(dev(undefined, "next dev --api {port:api}")), /forge\.json dev\.services: \{port:api\} names no service/, "a placeholder without services is a forge.json error too");
  const refused: [unknown, RegExp, string?][] = [
    [[{ name: "API", command: "x {port:API}" }], /"API" is not a service name/],
    [[{ name: "dev", command: "x {port:dev}" }], /"dev" is not a service name/],
    [[{ name: "api", command: "x {port:api}" }, { name: "api", command: "y {port:api}" }], /"api" is listed twice/],
    [[{ name: "api", command: "x --port 8000" }], /put \{port:api\} where the command of "api" sets its port/],
    [[{ name: "api", command: "x {port:api}" }], /\{port:db\} names no service/, "next dev --db {port:db}"],
    [{ name: "api", command: "x {port:api}" }, /must be a list/],
    [[{ name: "api" }], /needs a string name and command/],
  ];
  for (const [services, why, command] of refused) assert.throws(() => checkServices(dev(services, command)), (e: Error) => why.test(e.message) && e.message.startsWith("forge.json dev.services"), String(why));
});

// front.mjs <port> <api port>: `/` fetches the API from the server side and from the browser; `/login` signs in through
// the API; `/outside?p=N` makes the browser call a loopback port that is not part of the run.
const FRONT = String.raw`
import { createServer } from "node:http";
const [port, api] = process.argv.slice(2);
const apiUrl = "http://127.0.0.1:" + api;
createServer(async (req, res) => {
  res.setHeader("content-type", "text/html");
  if (req.url.startsWith("/login")) return res.end('<form><input name="email"><input type="password" name="password"><button>go</button></form><script>document.forms[0].onsubmit = (e) => { e.preventDefault(); fetch("' + apiUrl + '/login", { method: "POST" }).then(() => location.href = "/"); }</script>');
  if (req.url.startsWith("/outside")) return res.end('<p>outside</p><script>fetch("http://127.0.0.1:" + new URLSearchParams(location.search).get("p") + "/x").catch(() => {})</script>');
  const server = await fetch(apiUrl + "/hello").then((r) => r.text()).catch((e) => "error " + e.message);
  res.end('<p>server-' + server + '</p><p id="b"></p><script>fetch("' + apiUrl + '/hello").then((r) => r.text()).then((t) => document.getElementById("b").textContent = "browser-" + t)</script>');
}).listen(Number(port), "127.0.0.1");
`;

const API = `
import { createServer } from "node:http";
import { appendFileSync, writeFileSync } from "node:fs";
const port = Number(process.argv[2]);
writeFileSync("api-port.txt", String(port));
console.log("api listening on " + port);
createServer((req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  if (req.url === "/login" && req.method === "POST") appendFileSync("logins.txt", "login\\n");
  res.end(req.url === "/hello" ? "pong" : "ok");
}).listen(port, "127.0.0.1");
`;

const answers = async (port: number) => fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);

async function project(extra: Record<string, unknown> = {}, features: unknown[] = [{ id: "home", path: "/", steps: [{ expectText: "browser-pong" }, { expectText: "server-pong" }] }]) {
  const root = mkdtempSync(join(tmpdir(), "forge-services-"));
  const devPort = await freePort();
  writeFileSync(join(root, "front.mjs"), FRONT);
  writeFileSync(join(root, "api.mjs"), API);
  const config = {
    version: 2,
    checks: [],
    verifiers: [{ name: "browser", kind: "browser" }, { name: "plain", kind: "command", command: 'echo ok > "$FORGE_EVIDENCE_DIR/ok.txt"' }],
    dev: { command: `node front.mjs ${devPort} {port:api}`, url: `http://127.0.0.1:${devPort}`, services: [{ name: "api", command: "node api.mjs {port:api}" }] },
    method: { requireEvidence: false },
    retries: 0,
    ...extra,
  };
  writeFileSync(join(root, "forge.json"), JSON.stringify(config));
  writeFileSync(join(root, "features.json"), JSON.stringify({ features }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  return { root, devPort };
}

test("forge verify starts the services on their own ports, the page reaches them from server and browser, and stops them", async () => {
  const { root, devPort } = await project({}, [{ id: "home", path: "/", steps: [{ expectText: "browser-pong" }, { expectText: "server-pong" }] }, { id: "plain", path: null, verifier: "plain" }]);
  const run = (await verify(root, { ids: [] }))!;
  assert.ok(run.ok, JSON.stringify(run.results.map((r) => [r.id, r.problems]).concat([["run", run.problems]])));
  const log = join(run.evidence, "services", "api.log");
  assert.ok(existsSync(log) && readFileSync(log, "utf8").includes("api listening on"), "the service's output is evidence");
  const apiPort = Number(readFileSync(join(root, "api-port.txt"), "utf8"));
  assert.notEqual(apiPort, devPort);
  assert.equal(await answers(apiPort), false, "the service is stopped when verify returns");
  assert.equal(await answers(devPort), false, "the dev server too");
  const born = (f: string) => statSync(f).birthtimeMs || statSync(f).mtimeMs;
  assert.ok(born(join(run.evidence, "plain--plain", "ok.txt")) < born(log), "command-only units ran before anything started");
});

test("with services, every run signs in again instead of reusing the saved login", async () => {
  const { root } = await project({ browser: { auth: { loginPath: "/login", emailEnv: "TEST_LOGIN", passwordEnv: "TEST_LOGIN" } } }, [{ id: "account", path: "/", auth: true, steps: [{ expectText: "browser-pong" }] }]);
  writeFileSync(join(root, ".env"), "TEST_LOGIN=tester\n");
  mkdirSync(join(root, ".forge", "auth"), { recursive: true });
  writeFileSync(join(root, ".forge", "auth", "state.json"), JSON.stringify({ cookies: [], origins: [] }));
  for (let i = 0; i < 2; i++) {
    const run = (await verify(root, { ids: [] }))!;
    assert.ok(run.ok, JSON.stringify(run.results.map((r) => r.problems)));
  }
  assert.equal(readFileSync(join(root, "logins.txt"), "utf8"), "login\nlogin\n", "two runs, two sign-ins: a fresh saved login was not reused");
});

test("a service that exits before it answers fails the run with its output and leaves nothing running", async () => {
  const { root, devPort } = await project();
  const config = JSON.parse(readFileSync(join(root, "forge.json"), "utf8"));
  config.dev.services.push({ name: "x", command: 'echo broken-migration; node -e "process.exit(3)" {port:x}' });
  writeFileSync(join(root, "forge.json"), JSON.stringify(config));
  // A start failure is every page-opening unit failing with the reason, in a recorded run (bar-and-plumbing.md).
  const run = (await verify(root, { ids: [] }))!;
  assert.ok(!run.ok && run.results.length > 0);
  for (const r of run.results) assert.match(r.problems.join(), /did not start: service x exited before it answered on port \d+ \(exit 3\):\nbroken-migration/);
  assert.equal(await answers(devPort), false, "the dev server is stopped");
  assert.equal(await answers(Number(readFileSync(join(root, "api-port.txt"), "utf8"))), false, "the service started before it is stopped");
});

test("a page that calls a loopback port outside the run is still refused", async () => {
  const canary: Server = createServer((_req, res) => res.end("reached"));
  await new Promise<void>((done) => canary.listen(0, "127.0.0.1", done));
  const p = (canary.address() as AddressInfo).port;
  let hits = 0;
  canary.on("request", () => hits++);
  try {
    const { root } = await project({}, [{ id: "outside", path: `/outside?p=${p}`, steps: [{ expectText: "outside" }] }]);
    const run = (await verify(root, { ids: [] }))!;
    assert.ok(!run.ok && run.results[0]!.problems.some((x) => x.includes("forge blocked")), JSON.stringify(run.results[0]!.problems));
    assert.equal(hits, 0);
  } finally {
    canary.close();
  }
});
