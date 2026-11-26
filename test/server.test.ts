import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureServer, freePort } from "../src/verify.ts";
import type { ForgeConfig } from "../src/config.ts";

const serve = (port: number) => `node -e "require('http').createServer((q,s)=>s.end('ours')).listen(${port})"`;

test("in a worktree, a server already on the task's port is never reused: forge moves to a free port", async () => {
  const taken = await freePort();
  const squatter = createServer((_, res) => res.end("someone else")).listen(taken);
  process.env.FORGE_DEV_PORT = String(taken);
  const config: ForgeConfig = { pack: "ts-web", dev: { command: serve(taken), url: `http://localhost:${taken}` }, lint: { paths: ["src"] }, rules: {} };
  const { server, config: used } = await ensureServer(mkdtempSync(join(tmpdir(), "forge-srv-")), config);
  try {
    const port = new URL(used.dev.url).port;
    assert.notEqual(port, String(taken));
    assert.equal(await (await fetch(used.dev.url)).text(), "ours");
    assert.ok(used.dev.command.includes(port));
  } finally {
    if (server?.pid) process.kill(-server.pid, "SIGTERM");
    squatter.close();
    delete process.env.FORGE_DEV_PORT;
  }
});

test("outside a worktree, a running server at the configured URL is reused as before", async () => {
  const port = await freePort();
  const running = createServer((_, res) => res.end("dev")).listen(port);
  const config: ForgeConfig = { pack: "ts-web", dev: { command: "false", url: `http://localhost:${port}` }, lint: { paths: ["src"] }, rules: {} };
  try {
    const { server, config: used } = await ensureServer(".", config);
    assert.equal(server, null);
    assert.equal(used.dev.url, config.dev.url);
  } finally {
    running.close();
  }
});
