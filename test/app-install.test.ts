import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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

test("app install: the unit puts one memory limit (total - 4 GiB) around forge and keeps running after an OOM kill", () => {
  const unit = serviceUnit({ bin: "/b/forge-app", port: "4545", host: "0.0.0.0", path: "/usr/bin", totalBytes: 16 * 1024 ** 3 });
  for (const line of ["MemoryMax=12884901888", "MemorySwapMax=0", "OOMPolicy=continue", "Restart=on-failure", "KillMode=process", "ExecStart=/b/forge-app --port 4545 --host 0.0.0.0"]) assert.ok(unit.includes(line), line);
  assert.ok(!unit.includes("MemoryHigh"));
  assert.ok(serviceUnit({ bin: "b", port: "1", path: "p", totalBytes: 3 * 1024 ** 3 }).includes(`MemoryMax=${1.5 * 1024 ** 3}\n`), "a machine under 4 GiB gets half of it, never a negative limit");
});
