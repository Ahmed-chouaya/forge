import { execFileSync } from "node:child_process";
import { matchesGlob } from "node:path";
import { loadConfig } from "./config.ts";
import { OWNED_BY_OWNER, protects } from "./gate.ts";

export type Tier = "skip" | "lite" | "full";

const ALWAYS_FULL_REVIEW = ["**/*auth*", "**/*secret*", "**/migrations/**", "**/*.sql", ".github/**", "Dockerfile*", "AGENTS.md", "CLAUDE.md", ".forge/review/**"];
const NEEDS_NO_REVIEW = ["**/*.md", "docs/**", "**/*.lock", "package-lock.json"];
const WRITTEN_BY_FORGE = [".forge/baseline.json", ".forge/runs/**", ".forge/evidence/**"];
const MAX_LINES = 400;
const MAX_FILES = 15;

const lineCount = (n: string) => Number(n) || 0;

export function tierOf(numstat: string, protect: string[], sparks: boolean): Tier {
  if (!sparks) return "skip";
  const rows = numstat.split("\n").filter((l) => l.trim()).map((l) => {
    const [added = "", deleted = "", ...path] = l.split("\t");
    return { path: path.join("\t"), lines: lineCount(added) + lineCount(deleted) };
  }).filter((r) => r.path && !WRITTEN_BY_FORGE.some((g) => matchesGlob(r.path, g)));
  if (!rows.length) return "skip";
  const any = (p: string, globs: string[]) => globs.some((g) => matchesGlob(p, g));
  if (rows.some((r) => any(r.path, [...OWNED_BY_OWNER, ...protect, ...ALWAYS_FULL_REVIEW]))) return "full";
  const code = rows.filter((r) => !any(r.path, NEEDS_NO_REVIEW));
  if (!code.length) return "skip";
  return code.length > MAX_FILES || code.reduce((n, r) => n + r.lines, 0) > MAX_LINES ? "full" : "lite";
}

export function reviewTier(mainCheckout: string, base: string, head: string): Tier {
  const config = loadConfig(mainCheckout);
  const numstat = execFileSync("git", ["-C", mainCheckout, "diff", "--no-ext-diff", "--no-textconv", "--numstat", "--no-renames", "--text", `${base}...${head}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return tierOf(numstat, config.method.protect ?? [], config.method.sparks !== false);
}

/** Changed paths the owner must see before forge pushes them: owner-owned files and the owner's protected paths, plus
 * `extra` globs (a ship policy's ask list) unless `ownedOnly`. Forge's own run records never count. */
export function touches(paths: string[], protect: string[], extra: string[], ownedOnly: boolean): string[] {
  const globs = [...OWNED_BY_OWNER, ...protect, ...(ownedOnly ? [] : extra)];
  return paths.filter((p) => p && !protects(p, ".forge/runs/**") && !protects(p, ".forge/evidence/**") && globs.some((g) => protects(p, g)));
}

export function touchedPaths(mainCheckout: string, base: string, head: string, extra: string[], ownedOnly: boolean): string[] {
  const config = loadConfig(mainCheckout);
  // -z: without it git quotes unusual names ("\303\251.yml"), which would slip past every glob.
  const names = execFileSync("git", ["-C", mainCheckout, "diff", "--name-only", "--no-renames", "-z", `${base}...${head}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return touches(names.split("\0"), config.method.protect ?? [], extra, ownedOnly);
}
