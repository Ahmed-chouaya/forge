import { fileURLToPath } from "node:url";
import { copyFileSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";

/** Where the always-on service runs forge-app from, outside app/target so test builds never replace it mid-run. */
export const installedAppBin = (home = process.env.HOME ?? "") => join(home, ".local/share/forge/bin/forge-app");

/** Copies the built app into place atomically: a running service keeps its old file until it restarts. */
export function installAppBin(src: string, dest = installedAppBin()) {
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.tmp`;
  copyFileSync(src, tmp);
  renameSync(tmp, dest);
  return dest;
}

/** The systemd user unit: one memory limit around forge and everything it starts (half the machine), so the kernel kills
 *  inside forge, never T3. No swap for forge: swapped memory is not counted in MemoryMax, and a runaway check would
 *  swap (starving the machine) instead of being killed. */
export function serviceUnit({ bin, port, path, totalBytes }: { bin: string; port: string; path: string; totalBytes: number }) {
  // Half, not total - 4 GiB: on 2026-11-28 forge peaked at 8.7 GiB under a 11.2 GiB cap while the owner's browser, T3 and
  // Docker needed the rest, and the kernel killed T3. Half leaves room for the owner's own work.
  const max = Math.floor(totalBytes / 2);
  return `[Unit]\nDescription=Forge app (http://127.0.0.1:${port})\n\n[Service]\nExecStart=${bin} --port ${port}\nEnvironment=PATH=${path}\nRestart=on-failure\nKillMode=process\nMemoryMax=${max}\nMemorySwapMax=0\nOOMPolicy=continue\n\n[Install]\nWantedBy=default.target\n`;
}

if (import.meta.main) console.log(`installed ${installAppBin(fileURLToPath(new URL("../app/target/release/forge-app", import.meta.url)) + (process.platform === "win32" ? ".exe" : ""))}`);
