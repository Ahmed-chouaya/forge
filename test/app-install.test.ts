import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { installAppBin, installedAppBin, serviceUnit } from "../src/app-install.ts";

test("app install: copies the built binary outside the build folder, executable, replacing the old copy", () => {
  const home = mkdtempSync(join(tmpdir(), "forge-install-"));
  assert.equal(installedAppBin(home), join(home, ".local/share/forge/bin/forge-app"));
  const src = join(home, "built");
  writeFileSync(src, "v1", { mode: 0o755 });
  const dest = installAppBin(src, installedAppBin(home));
  writeFileSync(src, "v2");
  installAppBin(src, dest);
  assert.equal(readFileSync(dest, "utf8"), "v2");
  assert.ok(statSync(dest).mode & 0o100, "still executable");
  assert.deepEqual(readdirSync(join(home, ".local/share/forge/bin")), ["forge-app"], "no temp file left");
});

test("app install: the unit puts one memory limit (half the machine) around forge and keeps running after an OOM kill", () => {
  const unit = serviceUnit({ bin: "/b/forge-app", port: "4545", path: "/usr/bin", totalBytes: 16 * 1024 ** 3 });
  for (const line of ["MemoryMax=8589934592", "MemorySwapMax=0", "OOMPolicy=continue", "Restart=on-failure", "KillMode=process", "ExecStart=/b/forge-app --port 4545"]) assert.ok(unit.includes(line), line);
  assert.ok(!unit.includes("--host"));
  assert.ok(!unit.includes("MemoryHigh"));
  assert.ok(serviceUnit({ bin: "b", port: "1", path: "p", totalBytes: 3 * 1024 ** 3 }).includes(`MemoryMax=${1.5 * 1024 ** 3}\n`), "a small machine gets half of it too");
});

test("installer checks the engine platform before installation and warns about missing isolation", (t) => {
  const home = mkdtempSync(join(tmpdir(), "forge-platform-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const script = readFileSync(new URL("../install.sh", import.meta.url), "utf8");
  const run = (os: string, version: string) => spawnSync("bash", ["-c", `
    uname() { echo "$PLATFORM"; }
    node() { return 0; }
    cargo() { return 0; }
    sandbox-exec() { return 0; }
    npm() { exit 77; }
    bwrap() { echo "bubblewrap $VERSION"; }
    pasta() { return 0; }
    ip() { return 0; }
    ${script}
  `], { cwd: home, env: { HOME: home, PATH: process.env.PATH, PLATFORM: os, VERSION: version }, encoding: "utf8" });
  assert.equal(run("Darwin", "").status, 77);
  {
    const result = run("MINGW64_NT", "0.11.0");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /install.ps1/);
    assert.deepEqual(readdirSync(home), []);
  }
  for (const version of ["0.10.0", "0.11.0", "1.0.0"]) {
    const result = run("Linux", version);
    assert.equal(result.status, 77);
    assert.equal(result.stderr.includes("bubblewrap"), version === "0.10.0");
  }
});
