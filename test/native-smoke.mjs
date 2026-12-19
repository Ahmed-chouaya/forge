// Start the actual embedded app in a clean profile. Never register the Forge checkout.
import { strict as assert } from "node:assert";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright";
import { freePort } from "../src/verify.ts";

const temp = mkdtempSync(join(tmpdir(), "Forge test "));
const exe = resolve("app/target/debug/forge-app" + (process.platform === "win32" ? ".exe" : ""));
const port = await freePort();
const url = "http://127.0.0.1:" + port;
const env = { ...process.env, FORGE_HOME: join(temp, "store"), FORGE_TEST_RUNTIME: "1" };
if (process.platform !== "linux") {
  const state = join(env.FORGE_HOME, "app");
  for (const dir of ["jobs", "logs"]) mkdirSync(join(state, dir), {recursive: true});
  writeFileSync(join(state, "jobs/interrupted.json"), JSON.stringify({
    id: "interrupted", kind: "init", repo: temp, started: 1, status: "running", pid: process.pid, title: "Interrupted CLI",
  }));
  writeFileSync(join(state, "logs/interrupted.out"), "");
}
const server = spawn(exe, ["--port", String(port)], { env, cwd: temp, stdio: "inherit" });
let browser;
try {
  for (let i = 0; i < 60 && !await fetch(url + "/api/health").then(r => r.ok, () => false); i++) {
    assert.equal(server.exitCode, null);
    await wait(200);
  }
  const api = async (path, body, method = body ? "POST" : "GET") => {
    const res = await fetch(url + "/api/" + path, { method, headers: { "content-type": "application/json", "x-forge": "1" }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.equal(res.status, 200, JSON.stringify(data));
    return data;
  };
  assert.deepEqual(await api("repos"), []);
  if (process.platform !== "linux") {
    const interrupted = await api("jobs/interrupted");
    assert.equal(interrupted.status, "failed");
    assert(!interrupted.pid);
  }
  const duplicate = spawnSync(exe, ["--port", String(await freePort())], { env, cwd: temp, timeout: 5000, encoding: "utf8" });
  assert.match(duplicate.stderr, /Cannot lock the Forge data folder/);
  await api("remote", { password: crypto.randomUUID() }, "PUT");
  assert.equal((await api("remote")).enabled, true);
  const repo = join(temp, "hello~1 world");
  mkdirSync(repo);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
  writeFileSync(join(repo, "README.md"), "Hello from " + process.platform);
  execFileSync("git", ["add", "."], { cwd: repo });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "initial"], { cwd: repo });
  const isolated = process.platform !== "win32" || (await import("../src/windows/node_modules/@microsoft/mxc-sdk/dist/v1/index.js")).getPlatformSupport().availableMethods.includes("processcontainer");
  if (!isolated) {
    await assert.rejects(api("repos", { path: repo }), /lacks MXC ProcessContainer/);
    assert.deepEqual(await api("repos"), []);
    mkdirSync(join(repo, ".claude/skills/forge"), { recursive: true });
    writeFileSync(join(repo, ".claude/skills/forge/SKILL.md"), "fixture");
    writeFileSync(join(repo, "forge.json"), '{"version":2,"checks":[],"verifiers":[],"method":{}}');
  }
  const project = await api("repos", { path: repo });
  assert.equal((await api("repos")).length, 1);
  if (isolated) {
    assert(project.job);
    let job;
    for (let i = 0; i < 80; i++) {
      job = await api("jobs/" + project.job);
      if (job.status !== "running") break;
      await wait(250);
    }
    assert.equal(job.status, "ok", JSON.stringify(job.lines));
    for (const file of ["forge.json", ".claude/skills/forge/SKILL.md"]) assert(existsSync(join(repo, file)), file);
  }
  const read = await fetch(url + "/api/repos/" + project.id + "/files/README.md");
  assert.equal(await read.text(), "Hello from " + process.platform);
  browser = await chromium.launch();
  const page = await browser.newPage();
  assert.equal((await page.goto(url)).headers()["x-forge-client"], "1");
  await page.getByRole("main").waitFor();
  if (isolated) {
    const prompt = "Prepare the checkout brief for review";
    for (const [dir, name] of [["aa", "brief.txt"], ["bb", "other.txt"]]) {
      const folder = join(env.FORGE_HOME, "app/uploads", dir);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, name), "The checkout brief is ready to review.");
    }
    const { id } = await api("chats", { text: prompt, model: "fake:phone-file", files: ["aa"] });
    let thread;
    for (let i = 0; i < 60; i++) {
      await wait(500);
      thread = await api("chats/" + id);
      if (thread.messages.some(m => m.text === "The checkout brief is ready to review.")) break;
    }
    assert(thread.messages.some(m => m.text === "The checkout brief is ready to review."), JSON.stringify(thread.messages));
    assert.equal(thread.messages.filter(m => m.text === prompt).length, 1);
    console.log("Scripted agent replied to a chat in the native sandbox");
  }
  console.log("Native engine, private settings, Git registration, safe files and embedded app passed on", process.platform);
} finally {
  await browser?.close();
  if (server.exitCode === null && !server.signalCode) {
    const stopped = new Promise(done => server.once("exit", done));
    server.kill();
    await stopped;
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}
