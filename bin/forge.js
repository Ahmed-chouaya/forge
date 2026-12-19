#!/usr/bin/env node
if (process.platform === "darwin" && process.env.FORGE_PARENT_PIPE) {
  delete process.env.FORGE_PARENT_PIPE;
  process.stdin.once("end", () => process.kill(-process.pid, "SIGKILL")).resume().unref();
}
await import("../src/cli.ts");
