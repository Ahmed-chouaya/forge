import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const temp = mkdtempSync(join(tmpdir(), "forge-test-"));
try {
  const cwd = join(temp, "repo");
  mkdirSync(cwd);
  const file = join(temp, "request");
  const fence = { overlay: [], read: [], write: [cwd], mask: [], lock: [], unlock: [], host_ports: [], inbound_port: null, agent: true, opencode: null };
  const args = ["-e", "require('fs').writeFileSync('example.txt','test');console.log('native agent process started')"];
  writeFileSync(file, JSON.stringify({ program: process.execPath, args, cwd, fence, vars: [], engine: process.execPath, forge: join(temp,"data") }));
  execFileSync(process.execPath, [resolve("src/native-fence.ts"), file], { cwd, stdio: "inherit", timeout: 30000 });
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 4 });
}
