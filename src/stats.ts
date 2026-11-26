import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readJson } from "./config.ts";
import type { Baseline } from "./ratchet.ts";
import { total } from "./ratchet.ts";
import { readRuns, type Run } from "./runs.ts";

const DAY = 24 * 60 * 60 * 1000;

export function revertRate(subjects: string[]) {
  const reverts = subjects.filter((s) => /^Revert "/.test(s)).length;
  return { commits: subjects.length, reverts, rate: subjects.length ? reverts / subjects.length : 0 };
}

export function passRate(runs: Run[], kind: Run["kind"], now = Date.now()) {
  const recent = runs.filter((r) => r.kind === kind && now - Date.parse(r.at) < 7 * DAY);
  return { runs: recent.length, passed: recent.filter((r) => r.ok).length, rate: recent.length ? recent.filter((r) => r.ok).length / recent.length : null };
}

export function stats(root: string) {
  const runs = readRuns(root);
  let subjects: string[] = [];
  try {
    subjects = execFileSync("git", ["log", "--no-merges", "--since=30.days", "--format=%s"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  } catch {}
  const baselineFile = join(root, ".forge", "baseline.json");
  const baseline = existsSync(baselineFile) ? readJson<Baseline>(baselineFile) : null;
  return {
    check: passRate(runs, "check"),
    verify: passRate(runs, "verify"),
    reverts30d: revertRate(subjects),
    debt: baseline ? { now: total(baseline.counts), initial: baseline.initialTotal, since: baseline.createdAt } : null,
    lastRun: runs.at(-1) ?? null,
  };
}
