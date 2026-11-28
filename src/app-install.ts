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

if (import.meta.main) console.log(`installed ${installAppBin(new URL("../app/target/release/forge-app", import.meta.url).pathname)}`);
