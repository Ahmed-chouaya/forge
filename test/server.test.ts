import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureServer, freePort } from "../src/verify.ts";
import { upgradeConfig } from "../src/config.ts";

const serve = (port: number) => `node -e "require('http').createServer((q,s)=>s.end('ours')).listen(${port})"`;

test("in a worktree, a server already on the task's port is never reused: forge moves to a free port", async () => {
  const taken = await freePort();
  const squatter = createServer((_, res) => res.end("someone else")).listen(taken);
  process.env.FORGE_DEV_PORT = String(taken);
  const config = upgradeConfig({ version: 2, checks: [], verifiers: [], dev: { command: serve(taken), url: `http://localhost:${taken}` } });
  let started: number | undefined;
  const { server, config: used } = await ensureServer(mkdtempSync(join(tmpdir(), "forge-srv-")), config, {}, child => { started = child.pid });
  assert.ok(started);
  assert.equal(started, server?.pid);
  try {
    const port = new URL(used.dev!.url).port;
    assert.notEqual(port, String(taken));
    assert.equal(await (await fetch(used.dev!.url)).text(), "ours");
    assert.ok(used.dev!.command.includes(port));
  } finally {
    if (server?.pid) process.kill(-server.pid, "SIGTERM");
    squatter.close();
    delete process.env.FORGE_DEV_PORT;
  }
});

test("outside a worktree, a running server at the configured URL is reused as before", async () => {
  const port = await freePort();
  const running = createServer((_, res) => res.end("dev")).listen(port);
  const config = upgradeConfig({ version: 2, checks: [], verifiers: [], dev: { command: "false", url: `http://localhost:${port}` } });
  try {
    const { server, config: used } = await ensureServer(".", config);
    assert.equal(server, null);
    assert.equal(used.dev!.url, config.dev!.url);
  } finally {
    running.close();
  }
});

test("processesIn finds processes running inside a folder and nothing else", async () => {
  const { processesIn } = await import("../src/verify.ts");
  const { spawn } = await import("node:child_process");
  const inside = mkdtempSync(join(tmpdir(), "forge-procs-"));
  const child = spawn("sleep", ["30"], { cwd: inside });
  try {
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(processesIn(inside), [child.pid]);
    assert.deepEqual(processesIn(mkdtempSync(join(tmpdir(), "forge-empty-"))), []);
  } finally {
    child.kill();
  }
});
