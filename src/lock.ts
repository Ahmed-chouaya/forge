import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

/** The browser part could not start in time (no lock or not enough memory): `forge verify` exits 75, "run it again later". */
export class NoRoom extends Error {}

/** `MemAvailable` from /proc/meminfo in GiB, or null when it cannot be read (then nothing waits). */
export function memAvailable(text: string): number | null {
  const m = /^MemAvailable:\s+(\d+)\s+kB/m.exec(text);
  return m ? Number(m[1]) / 1024 / 1024 : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/** flock(1) on a read-only descriptor, held until the helper's stdin closes (also when this process dies). */
function tryFlock(file: string, helper?: string): Promise<(() => void) | null> {
  return new Promise((resolve) => {
    const child = helper ? spawn(helper, ["hold-lock", file], { stdio: ["pipe", "pipe", "ignore"] }) : spawn("sh", ["-c", 'exec 9<"$1"; flock -n 9 && { echo ok; exec cat >/dev/null; }; exit 1', "lock", file], { stdio: ["pipe", "pipe", "ignore"] });
    child.on("error", () => resolve(null));
    child.stdout.once("data", () => resolve(() => child.stdin.end()));
    child.on("exit", () => resolve(null));
  });
}

/** Waits until free memory is at least FORGE_MEMORY_FREE_GB and the machine-wide browser-check lock (FORGE_CHECK_LOCK) is
 *  free, at most FORGE_CHECK_WAIT_MINUTES (0: one try), and returns the lock's release. */
export async function takeCheckLock(log: (line: string) => void = console.log, env: NodeJS.ProcessEnv = process.env): Promise<() => void> {
  const file = env.FORGE_CHECK_LOCK;
  // shortcut: a `forge verify` run by hand (no forge-app around it) takes no lock and waits for no memory; every run
  // forge starts (agents, CLI jobs, its pre-merge check) gets FORGE_CHECK_LOCK.
  if (!file) return () => {};
  if (!existsSync(file)) throw new Error(`forge's lock file ${file} is missing: restart forge-app (it creates it)`);
  const number = (v: string | undefined, fallback: number) => (v !== undefined && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);
  const minutes = number(env.FORGE_CHECK_WAIT_MINUTES, 15);
  const needGb = number(env.FORGE_MEMORY_FREE_GB, 2);
  let reason = "the browser-check lock is busy";
  const deadline = Date.now() + minutes * 60_000;
  let toldMemory = false;
  let toldLock = false;
  for (;;) {
    let free: number | null = null;
    try {
      free = memAvailable(readFileSync("/proc/meminfo", "utf8"));
    } catch {}
    if (free !== null && free < needGb) {
      reason = `only ${free.toFixed(1)} GiB of memory free (forge opens pages from ${needGb} GiB)`;
      if (!toldMemory) log(`waiting for free memory: only ${free.toFixed(1)} GiB free (forge opens pages from ${needGb} GiB)`);
      toldMemory = true;
      if (Date.now() >= deadline) break;
      await sleep(Math.min(5000, deadline - Date.now()));
      continue;
    }
    const release = await tryFlock(file, process.platform === "linux" ? undefined : env.FORGE_LOCK_HELPER ?? env.FORGE_WRAP);
    if (release) return release;
    reason = "the browser-check lock is busy";
    if (!toldLock) log("waiting for the browser-check lock: another check is opening pages on this machine (one at a time)");
    toldLock = true;
    if (Date.now() >= deadline) break;
    await sleep(Math.min(2000, deadline - Date.now()));
  }
  throw new NoRoom(`forge could not start the browser part within ${minutes} minutes: ${reason}; run it again later`);
}
