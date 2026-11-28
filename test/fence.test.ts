import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fencedShell, portOf } from "../src/fence.ts";

test("without FORGE_WRAP a repository command runs as before", () => {
  assert.deepEqual(fencedShell("npm test", { cwd: "/r" }, undefined), ["sh", ["-c", "npm test"]]);
});

test("with FORGE_WRAP it goes through forge-app wrap with its evidence folder and ports", () => {
  const [prog, args] = fencedShell("npm test", { cwd: "/r", evidence: "/e", inbound: 3000, toHost: [3000, undefined, 4100] }, "/bin/forge-app");
  assert.equal(prog, "/bin/forge-app");
  assert.deepEqual(args, ["wrap", "--cwd", "/r", "--evidence", "/e", "--inbound", "3000", "--to-host", "3000", "--to-host", "4100", "--", "sh", "-c", "npm test"]);
  assert.equal(portOf("http://localhost:5173/x"), 5173);
  assert.equal(portOf("https://example.com"), 443);
});

const app = join(import.meta.dirname, "..", "app", "target", "debug", "forge-app");
const fenceTools = spawnSync("sh", ["-c", "command -v bwrap && command -v pasta"]).status === 0 && existsSync(app);

test("a fenced repository command cannot see the CLI, reach forge, or keep writes", { skip: !fenceTools && "no bwrap, pasta or debug forge-app build" }, () => {
  const repo = mkdtempSync(join(tmpdir(), "forge-fence-"));
  writeFileSync(join(repo, "file.txt"), "original");
  const [prog, args] = fencedShell(`echo changed > file.txt; ls /proc | grep -c '^[0-9]'; curl -s -m 3 http://127.0.0.1:4545/api/health && echo REACHED; env | grep -c GH_TOKEN; true`, { cwd: repo }, app);
  const res = spawnSync(prog, args, { cwd: repo, encoding: "utf8", env: { ...process.env, GH_TOKEN: "secret" } });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(readFileSync(join(repo, "file.txt"), "utf8"), "original", "writes vanish");
  assert.ok(!res.stdout.includes("REACHED"), res.stdout);
  const [pids, tokens] = res.stdout.trim().split("\n").map(Number);
  assert.ok(pids < 10, `own processes only (${pids})`);
  assert.equal(tokens, 0, "credentials are not passed in");
});
