import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

export type Run = {
  id: string;
  kind: "check" | "verify";
  at: string;
  branch: string;
  sha: string;
  ok: boolean;
  ms: number;
  [key: string]: unknown;
};

const stateRoot = (root: string) => process.env.FORGE_RUNS_ROOT || root;
export const runsFile = (root: string) => join(stateRoot(root), ".forge", "runs", "runs.jsonl");
export const evidenceDir = (root: string) => join(stateRoot(root), ".forge", "evidence");

export function newRunId(kind: string): string {
  return `${new Date().toISOString().replace(/[:.]/g, "-")}-${kind}`;
}

export function gitInfo(root: string): { branch: string; sha: string } {
  const git = (...args: string[]) => {
    try {
      return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    } catch {
      return "";
    }
  };
  return { branch: git("rev-parse", "--abbrev-ref", "HEAD"), sha: git("rev-parse", "--short", "HEAD") };
}

export function recordRun(root: string, run: Run): void {
  mkdirSync(join(stateRoot(root), ".forge", "runs"), { recursive: true });
  appendFileSync(runsFile(root), JSON.stringify(run) + "\n");
}

export function readRuns(root: string): Run[] {
  const file = runsFile(root);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as Run];
      } catch {
        return [];
      }
    });
}
