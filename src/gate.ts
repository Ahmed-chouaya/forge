import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, loadFeatures, readJson, writeJson } from "./config.ts";
import { check } from "./check.ts";
import { getPack } from "./packs.ts";
import { gitInfo, readRuns } from "./runs.ts";
import { changedFiles } from "./verify.ts";

const MAX_BLOCKS_PER_SESSION = 3;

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

export function gate(root: string, base: string, input: HookInput): { block: boolean; reason: string } {
  if (!existsSync(join(root, "forge.json"))) return { block: false, reason: "no forge.json" };
  const config = loadConfig(root);
  const changed = changedFiles(root, base).filter((f) => config.lint.paths.some((p) => p === "." || f.startsWith(p + "/")) && existsSync(join(root, f)));
  if (!changed.length) return { block: false, reason: "no code changes" };

  const problems: string[] = [];
  const run = check(root);
  if (!run.ok) {
    const lines = run.newViolations.slice(0, 10).map((d) => `  ${d.file}:${d.line} ${d.rule}`);
    problems.push(`forge check failed (${run.typecheck.ok ? "" : `${run.typecheck.errors} type error(s), `}${run.lint.newCount} new lint violation(s)):\n${lines.join("\n")}\nRun \`forge check\` for the messages and fix each at the root cause.`);
  }

  const pack = getPack(config.pack);
  const touched = pack.affectedFiles(root, config, changed);
  const needed = loadFeatures(root).filter((f) => !f.skip && f.path && pack.featureAffected(f, touched)).map((f) => f.id);
  if (needed.length) {
    const lastChange = Math.max(...changed.map((f) => statSync(join(root, f)).mtimeMs));
    const { branch } = gitInfo(root);
    const verified = new Set(
      readRuns(root)
        .filter((r) => r.kind === "verify" && r.branch === branch && Date.parse(r.at) > lastChange)
        .flatMap((r) => (r.results as { id: string; ok: boolean }[]).filter((x) => x.ok).map((x) => x.id)),
    );
    const missing = needed.filter((id) => !verified.has(id));
    if (missing.length) problems.push(`not verified since your last edit: ${missing.join(", ")}.\nRun \`forge verify --changed\`, look at the screenshots, and fix anything that fails.`);
  }

  if (!problems.length) return { block: false, reason: "check passed and every affected feature is verified" };
  if (blocksSoFar(root, input.session_id ?? "unknown") > MAX_BLOCKS_PER_SESSION) {
    return { block: false, reason: `still failing after ${MAX_BLOCKS_PER_SESSION} reminders; letting the session end so the owner can look:\n${problems.join("\n\n")}` };
  }
  return { block: true, reason: `Forge: this work is not done yet.\n\n${problems.join("\n\n")}` };
}
