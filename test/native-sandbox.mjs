import { strict as assert } from "node:assert";
import { spawnSync, execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { freePort } from "../src/verify.ts";

const base = mkdtempSync(join(tmpdir(), "Forge isolation "));
const repo = join(base, "project");
const allowed = join(base, "output");
const priv = join(base, "private");
const exe = resolve("app/target/debug/forge-app" + (process.platform === "win32" ? ".exe" : ""));
const env = { ...process.env, FORGE_HOME: join(base, "data"), EXAMPLE_SECRET: "hidden" };
const connections = [0, 0];
const servers = connections.map((_, index) => createServer((req, res) => {
  connections[index]++;
  res.end("connected");
}));
try {
  mkdirSync(repo);
  mkdirSync(allowed);
  writeFileSync(priv, "hidden");
  for (const s of servers) await new Promise(resolve => s.listen(0, "127.0.0.1", resolve));
  const [ok, blocked] = servers.map(s => s.address().port);
  const script = [
    'const fs = require("fs"), net = require("net");',
    'if (process.env.EXAMPLE_SECRET) throw Error("environment leak");',
    'if (fs.existsSync(process.argv[1]) && (() => {try { fs.readFileSync(process.argv[1]); return true } catch { return false }})()) throw Error("private data");',
    'if (process.platform === "darwin") require("child_process").spawn(process.execPath, ["-e", "setTimeout(()=>require(\\"fs\\").writeFileSync(process.argv[1],\\"leftover\\"),1500)",process.argv[2]+".late"], {stdio:"ignore"}).unref();',
    'fs.writeFileSync("discard", "temporary"); fs.writeFileSync(process.argv[2], "ok");',
    'fetch("http://127.0.0.1:" + process.argv[3]).then(r => r.text()).then(text => console.log("allowed", text));',
    'if (process.platform === "win32") {',
    '  const client = net.connect(+new URL(process.env.HTTP_PROXY).port, "127.0.0.1");',
    '  client.write("CONNECT 127.0.0.1:" + process.argv[4] + " HTTP/1.1\\r\\nHost: localhost\\r\\n\\r\\n");',
    '  client.once("data", data => { console.log("proxy", data.toString().split(" ")[1]); client.destroy() });',
    '}',
    'net.connect(+process.argv[4], "127.0.0.1").on("connect", () => process.exit(2)).on("error", err => console.log("blocked", err.code)).setTimeout(5000, function() { this.destroy(); console.log("blocked timeout") });',
  ].join("\n");
  const args = ["wrap", "--cwd", repo, "--evidence", allowed, "--to-host", String(ok), "--", process.execPath, "-e", script, priv, join(allowed,"result"), String(ok), String(blocked)];
  if (process.platform === "win32" && !(await import("../src/windows/node_modules/@microsoft/mxc-sdk/dist/v1/index.js")).getPlatformSupport().availableMethods.includes("processcontainer")) {
    const result = spawnSync(exe, args, { env, cwd: base, encoding: "utf8", timeout: 20000 });
    assert.match(result.stderr, /lacks MXC ProcessContainer/);
    assert(!existsSync(join(allowed, "result")));
    console.log("::warning::Runner lacks MXC ProcessContainer. Verified refusal only. Successful Windows agent execution still requires a capable Windows machine.");
  } else {
    const result = await promisify(execFile)(exe, args, { env, cwd: base, timeout: 30000 });
    assert.deepEqual(connections, [1, 0]);
    assert.match(result.stdout, /allowed connected/);
    assert.match(result.stdout, /blocked/);
    if (process.platform === "win32") assert.match(result.stdout, /proxy 403/);
    const unsafe = spawnSync(exe, args, { env: { ...env, FORGE_HOME: join(repo, "private") }, cwd: base, encoding: "utf8", timeout: 20000 });
    assert.match(unsafe.stderr, /sandbox grant would expose private data/);
    assert.equal(readFileSync(join(allowed, "result"), "utf8"), "ok");
    assert(!existsSync(join(repo, "discard")));
    if (process.platform === "darwin") {
      await new Promise(resolve => setTimeout(resolve, 2000));
      assert(!existsSync(join(allowed, "result.late")));
    }
    console.log("Native isolation enforced on", process.platform);
    const config = join(base, "policy.json");
    writeFileSync(config, JSON.stringify({ tools: { allowed: true } }));
    const file = join(base, "launch.json");
    writeFileSync(file, JSON.stringify({
      program: "/tmp/forge-opencode", args: ["-e", 'if (!require(process.env.OPENCODE_CONFIG).tools.allowed || process.env.ANTHROPIC_API_KEY) process.exit(3)'],
      vars: [["OPENCODE_CONFIG", config], ["ANTHROPIC_API_KEY", "test"]], engine: exe, forge: env.FORGE_HOME, cwd: repo,
      fence: { agent: true, opencode: process.execPath, overlay: [], write: [repo], read: [config], lock: [], unlock: [], mask: [], host_ports: [], inbound_port: null },
    }));
    await promisify(execFile)(process.execPath, [resolve("src/native-fence.ts"), file], { env, cwd: base, timeout: 20000 });
    console.log("Isolated runtime read the supplied tool policy");
    const port = await freePort();
    let contacted = false;
    servers[1].on("connection", () => { contacted = true; });
    writeFileSync(join(repo, "server.cjs"), [
      'const socket = require("net").connect(' + blocked + ', "127.0.0.1").on("connect", () => process.exit(5)).on("error", () => {}).setTimeout(1200, () => socket.destroy());',
      'fetch("http://127.0.0.1:' + ok + '").then(r => r.text()).then(body => { if (body !== "connected") process.exit(6) });',
      'const server = require("http").createServer((req, res) => { res.end("ready"); server.close() });',
      'server.listen(Number(process.argv[2]), "127.0.0.1");',
      'setTimeout(() => process.exit(4), 12000).unref();'
    ].join("\n"));
    const dev = ["wrap", "--cwd", repo, "--inbound", String(port), "--to-host", String(ok), "--", "sh", "-c", "git --version && node server.cjs " + port];
    let finished = false;
    const run = promisify(execFile)(exe, dev, { env, cwd: base, timeout: 25000 }).then(r => r, err => err).finally(() => { finished = true; });
    let body;
    for (let n = 0; !finished && n < 100; n++) {
      await wait(150);
      body = await fetch("http://127.0.0.1:" + port, { signal: AbortSignal.timeout(1000) }).then(r => r.text(), () => null);
      if (body) break;
    }
    const outcome = await run;
    if (outcome instanceof Error) throw outcome;
    assert.match(outcome.stdout + outcome.stderr, /git version/);
    assert.equal(body, "ready");
    assert.equal(contacted, false);
    assert.deepEqual(connections, [2, 0]);
    console.log("Reached a sandboxed development server and only the authorized host service");
  }
} finally {
  for (const s of servers) s.close();
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
}
