import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { loadConfig, loadFeatures, readJson, upgradeConfig, writeJson, type ForgeConfig } from "./config.ts";
import { check } from "./check.ts";
import { affectedFiles, featureAffected } from "./features.ts";
import { gitInfo, readRuns } from "./runs.ts";
import { changedFiles } from "./verify.ts";
import type { Baseline } from "./ratchet.ts";

const MAX_BLOCKS_PER_SESSION = 3;

export const OWNED_BY_OWNER = ["forge.json", ".forge/rules/**", ".forge/review/**", ".forge/baseline.json", ".forge/worktree-*", ".oxlintrc.json", ".claude/settings.json", ".claude/skills/forge/**", "eslint.config.*", ".eslintrc*", "biome.json", "biome.jsonc", "ruff.toml", ".ruff.toml", ".semgrep*", "semgrep.yml", "semgrep.yaml", "mypy.ini", "clippy.toml", ".golangci*"];
const RULE_TASK_MAY_EDIT = [".forge/rules/**", ".forge/baseline.json", ".oxlintrc.json", "eslint.config.*", ".eslintrc*", "biome.json", "biome.jsonc", "ruff.toml", ".ruff.toml", ".semgrep*", "semgrep.yml", "semgrep.yaml", "forge.json", ".forge/checks/**"];
const INLINE_DISABLE = /(eslint-disable|oxlint-disable|biome-ignore|@ts-ignore|@ts-nocheck|#\s*noqa|#\s*type:\s*ignore|#\[allow\(|\/\/\s*nolint|nosemgrep|NOLINT)/;

type HookInput = { session_id?: string; stop_hook_active?: boolean };

export function readHookInput(): HookInput {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}") as HookInput;
  } catch {
    return {};
  }
}

function blocksSoFar(root: string, session: string): number {
  const file = join(root, ".forge", "runs", "gate.json");
  const counts = existsSync(file) ? readJson<Record<string, number>>(file) : {};
  counts[session] = (counts[session] ?? 0) + 1;
  writeJson(file, counts);
  return counts[session];
}

function atBase(root: string, base: string, file: string): string | null {
  try {
    return execFileSync("git", ["show", `${base}:${file}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return null;
  }
}

function addedDiffLines(root: string, base: string): { file: string; text: string }[] {
  let diff = "";
  try {
    diff = execFileSync("git", ["diff", "-U0", "--no-color", base], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return [];
  }
  const out: { file: string; text: string }[] = [];
  let file = "";
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) file = line.slice(4).replace(/^b\//, "");
    else if (line.startsWith("+") && file) out.push({ file, text: line.slice(1) });
  }
  return out;
}
const SETUP_TASK_MAY_EDIT = [...RULE_TASK_MAY_EDIT.filter((g) => g !== ".forge/baseline.json"), ".forge/worktree-*"];

export function protectionProblems(root: string, base: string, changed: string[], config: ForgeConfig, ruleTask: boolean, setupTask = false): string[] {
  const problems: string[] = [];
  const protectedGlobs = [...OWNED_BY_OWNER, ...(config.method.protect ?? [])];
  const mayEdit = ruleTask ? RULE_TASK_MAY_EDIT : setupTask ? SETUP_TASK_MAY_EDIT : [];
  const allowed = (f: string) => mayEdit.some((g) => matchesGlob(f, g)) && !(config.method.protect ?? []).some((g) => matchesGlob(f, g));
  const touched = changed.filter((f) => protectedGlobs.some((g) => matchesGlob(f, g)) && !allowed(f) && f !== ".forge/baseline.json");
  if (touched.length) problems.push(`you changed files that constrain you: ${touched.join(", ")}. The rules, checks and method belong to the owner. Restore them (git checkout ${base} -- <file>) and fix the code instead; if a rule is wrong, say so in your summary.`);

  const baseConfig = atBase(root, base, "forge.json");
  if (baseConfig && existsSync(join(root, "forge.json"))) {
    const before = upgradeConfig(JSON.parse(baseConfig));
    const checkoutOwn = upgradeConfig(readJson<Record<string, unknown>>(join(root, "forge.json")));
    if (JSON.stringify(before.method) !== JSON.stringify(checkoutOwn.method)) problems.push("you changed the method in forge.json. Only the owner can loosen it, in the forge app.");
    if (JSON.stringify(before.worktree ?? null) !== JSON.stringify(checkoutOwn.worktree ?? null)) problems.push("you changed worktree in forge.json (the hooks forge runs and whether they are fenced). Only the owner changes it, in the forge app.");
  }

  const baseBaseline = atBase(root, base, ".forge/baseline.json");
  if (baseBaseline && existsSync(join(root, ".forge/baseline.json"))) {
    const before = (JSON.parse(baseBaseline) as Baseline).counts;
    const now = readJson<Baseline>(join(root, ".forge/baseline.json")).counts;
    const knownRules = new Set(Object.keys(before).map((k) => k.split("::")[1]));
    const raised = Object.entries(now).filter(([k, n]) => n > (before[k] ?? 0) && !(ruleTask && !knownRules.has(k.split("::")[1])));
    if (raised.length) problems.push(`recorded debt went up (${raised.slice(0, 5).map(([k]) => k).join(", ")}${raised.length > 5 ? "…" : ""}). Debt may only go down: fix the new problems instead of recording them.`);
  }

  if (!ruleTask) {
    const disables = addedDiffLines(root, base).filter((l) => INLINE_DISABLE.test(l.text));
    if (disables.length) problems.push(`you added inline rule disables: ${disables.slice(0, 5).map((l) => `${l.file}: ${l.text.trim().slice(0, 80)}`).join("; ")}. Fix the cause instead of silencing the check.`);
  }
  return problems;
}

export function gate(root: string, base: string, input: HookInput, mode: "hook" | "merge" = "hook"): { block: boolean; reason: string; problems: string[] } {
  if (!existsSync(join(root, "forge.json"))) return { block: false, reason: "no forge.json", problems: [] };
  const config = loadConfig(root);
  if (!config.method.gate) return { block: false, reason: "the owner turned the gate off for this repository", problems: [] };
  const changed = changedFiles(root, base).filter((f) => !f.startsWith(".forge/runs/") && !f.startsWith(".forge/evidence/") && !f.startsWith(".forge/auth/"));
  if (!changed.length) return { block: false, reason: "no changes", problems: [] };
  const ruleTask = process.env.FORGE_TASK_KIND === "rule";
  const setupTask = process.env.FORGE_TASK_KIND === "setup";

  const problems: string[] = [];
  if (config.method.protectConfig) problems.push(...protectionProblems(root, base, changed, config, ruleTask, setupTask));

  const run = check(root);
  if (!run.ok) {
    const failing = run.checks.filter((c) => !c.ok).map((c) => c.name);
    const lines = run.newViolations.slice(0, 10).map((d) => `  ${d.file}:${d.line} ${d.rule}`);
    problems.push(`forge check failed${failing.length ? ` (${failing.join(", ")})` : ""}${run.lint.newCount ? `, ${run.lint.newCount} new problem(s)` : ""}:\n${lines.join("\n")}\nRun \`forge check\` for the messages and fix each at the root cause.`);
  }

  if (config.method.requireVerification) {
    const existing = changed.filter((f) => existsSync(join(root, f)));
    const touched = affectedFiles(root, config, changed);
    const needed = loadFeatures(root).filter((f) => !f.skip && featureAffected(f, touched, config)).map((f) => f.id);
    if (needed.length) {
      const lastChange = existing.length ? Math.max(...existing.map((f) => statSync(join(root, f)).mtimeMs)) : 0;
      const { branch, sha } = gitInfo(root);
      const sameWork = (r: { branch: string; sha: string }) => (process.env.FORGE_TASK_CHECKOUT ? r.sha === sha : r.branch === branch);
      const verified = new Set(
        readRuns(root)
          .filter((r) => r.kind === "verify" && sameWork(r) && Date.parse(r.at) > lastChange)
          .flatMap((r) => (r.results as { id: string; ok: boolean }[]).filter((x) => x.ok).map((x) => x.id)),
      );
      const missing = needed.filter((id) => !verified.has(id));
      if (missing.length) problems.push(`not verified since your last edit: ${missing.join(", ")}.\nRun \`forge verify --changed\`, look at the evidence, and fix anything that fails.`);
    }
  }

  if (!problems.length) return { block: false, reason: "checks pass, nothing protected changed, and every affected feature is verified", problems };
  if (mode === "merge") return { block: true, reason: problems.join("\n\n"), problems };
  if (blocksSoFar(root, input.session_id ?? "unknown") > MAX_BLOCKS_PER_SESSION) {
    return { block: false, reason: `still failing after ${MAX_BLOCKS_PER_SESSION} reminders; letting the session end so the owner can look:\n${problems.join("\n\n")}`, problems };
  }
  return { block: true, reason: `Forge: this work is not done yet.\n\n${problems.join("\n\n")}`, problems };
}
