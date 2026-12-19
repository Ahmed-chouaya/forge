import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { memAvailable, NoRoom, takeCheckLock } from "../src/lock.ts";

/** A lock file in a folder made read-only, as forge-app binds it into fences. */
function lockFile() {
  const dir = mkdtempSync(join(tmpdir(), "forge-lock-"));
  const file = join(dir, "browser-check");
  writeFileSync(file, "");
  chmodSync(dir, 0o555);
  return file;
}
const env = (file: string, extra: Record<string, string> = {}) => ({ FORGE_CHECK_LOCK: file, FORGE_CHECK_WAIT_MINUTES: "1", FORGE_MEMORY_FREE_GB: "0", ...extra });

test("MemAvailable is read in GiB", () => {
  assert.equal(memAvailable("MemTotal: 16000000 kB\nMemAvailable:    2097152 kB\n"), 2);
  assert.equal(memAvailable("nothing here"), null);
});

test("one browser check at a time: a second taker waits, says so once, and gets the lock when the first releases it", async () => {
  const file = lockFile();
  const release = await takeCheckLock(() => {}, env(file));
  const lines: string[] = [];
  let second: (() => void) | null = null;
  const waiting = takeCheckLock((l) => lines.push(l), env(file)).then((r) => (second = r));
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(second, null, "the second taker waits");
  assert.deepEqual(lines, ["waiting for the browser-check lock: another check is opening pages on this machine (one at a time)"]);
  release();
  await waiting;
  assert.ok(second, "it gets the lock after the release");
  (second as () => void)();
});

test("a holder killed with SIGKILL frees the lock", async () => {
  const file = lockFile();
  // `exec sleep` so the killed process is the one holding the descriptor. Without it the lock outlives the kill:
  // the child inherits fd 9 and keeps it (dash does, bash does not), so the lock stays busy for the full 60 s.
  const holder = spawn("sh", ["-c", 'exec 9<"$1"; flock 9; echo held; exec sleep 60', "x", file], { stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((r) => holder.stdout.once("data", r));
  const taking = takeCheckLock(() => {}, env(file));
  await new Promise((r) => setTimeout(r, 500));
  holder.kill("SIGKILL");
  const release = await taking;
  release();
});

test("a missing lock file fails at once; a blocked taker and low memory end with NoRoom at the deadline", async () => {
  await assert.rejects(takeCheckLock(() => {}, env("/nonexistent/browser-check")), (e: Error) => !(e instanceof NoRoom) && /lock file \/nonexistent\/browser-check is missing: restart forge-app/.test(e.message));
  const file = lockFile();
  const release = await takeCheckLock(() => {}, env(file));
  const t = Date.now();
  await assert.rejects(takeCheckLock(() => {}, env(file, { FORGE_CHECK_WAIT_MINUTES: "0.05" })), (e: Error) => e instanceof NoRoom && e.message === "forge could not start the browser part within 0.05 minutes: the browser-check lock is busy; run it again later");
  assert.ok(Date.now() - t >= 2500, "it waited until the deadline");
  await assert.rejects(takeCheckLock(() => {}, env(file, { FORGE_CHECK_WAIT_MINUTES: "0" })), NoRoom, "0 minutes: one try, no wait (forge's pre-merge check)");
  release();
  const lines: string[] = [];
  const tooMuch = String(Math.ceil(totalmem() / 1024 ** 3) + 1);
  await assert.rejects(takeCheckLock((l) => lines.push(l), env(file, { FORGE_MEMORY_FREE_GB: tooMuch, FORGE_CHECK_WAIT_MINUTES: "0.02" })), (e: Error) => e instanceof NoRoom && /within 0.02 minutes: only [\d.]+ GiB of memory free/.test(e.message), "the real reason, not the lock");
  assert.match(lines.join("\n"), /^waiting for free memory: only [\d.]+ GiB free/, "it said why, with the lock still free");
  (await takeCheckLock(() => {}, env(file)))();
});

test("a broken FORGE_CHECK_WAIT_MINUTES falls back to the default instead of never waiting", async () => {
  const file = lockFile();
  const release = await takeCheckLock(() => {}, env(file));
  let settled = false;
  const waiting = takeCheckLock(() => {}, env(file, { FORGE_CHECK_WAIT_MINUTES: "soon" })).then((r) => ((settled = true), r));
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(settled, false, "it waits (15 minutes), it does not give up at once");
  release();
  (await waiting)();
});

test("a hand-run forge verify (no FORGE_CHECK_LOCK) takes no lock", async () => {
  (await takeCheckLock(() => assert.fail("no wait line"), {}))();
});
