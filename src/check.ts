import { spawnSync, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, relative, isAbsolute } from "node:path";
import { loadConfig, readJson, writeJson } from "./config.ts";
import { compare, countByKey, total, type Baseline, type ChangedLines, type Diagnostic } from "./ratchet.ts";
import { gitInfo, newRunId, recordRun } from "./runs.ts";

const baselineFile = (root: string) => join(root, ".forge", "baseline.json");

type OxlintJson = {
  diagnostics: { message: string; code?: string; filename: string; labels?: { span: { line: number } }[] }[];
};

export function lint(root: string): Diagnostic[] {
  const { lint } = loadConfig(root);
  const bin = join(root, "node_modules", ".bin", "oxlint");
  if (!existsSync(bin)) throw new Error("oxlint is not installed in this repo: npm i -D oxlint");
  const res = spawnSync(bin, ["--format", "json", ...lint.paths], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  let parsed: OxlintJson;
  try {
    parsed = JSON.parse(res.stdout) as OxlintJson;
  } catch {
    throw new Error(`oxlint failed (exit ${res.status}):\n${res.stderr || res.stdout}`.slice(0, 4000));
  }
  return parsed.diagnostics.map((d) => ({
    file: isAbsolute(d.filename) ? relative(root, d.filename) : d.filename,
    line: d.labels?.[0]?.span.line ?? 0,
    rule: d.code ?? "unknown",
    message: d.message,
  }));
}

export function writeBaseline(root: string): Baseline {
  const counts = countByKey(lint(root));
  const baseline: Baseline = { createdAt: new Date().toISOString(), initialTotal: total(counts), counts };
  writeJson(baselineFile(root), baseline);
  return baseline;
}

export function addedLines(diff: string): ChangedLines {
  const lines: ChangedLines = new Map();
  let file = "";
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) file = line.slice(4).replace(/^b\//, "");
    const hunk = line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
    if (hunk && file) {
      const existing = lines.get(file);
      const set = existing instanceof Set ? existing : new Set<number>();
      const start = Number(hunk[1]);
      for (let n = start; n < start + Number(hunk[2] ?? 1); n++) set.add(n);
      lines.set(file, set);
    }
  }
  return lines;
}

function changedLines(root: string): ChangedLines | null {
  try {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const lines = addedLines(git("diff", "-U0", "--no-color", "HEAD"));
    for (const file of git("ls-files", "--others", "--exclude-standard").split("\n").filter(Boolean)) {
      lines.set(file, "all");
    }
    return lines;
  } catch {
    return null;
  }
}

export function addRuleToBaseline(root: string, rule: string): number {
  const file = baselineFile(root);
  if (!existsSync(file)) return writeBaseline(root).initialTotal;
  const baseline = readJson<Baseline>(file);
  const code = rule.includes("(") ? rule : rule.replace(/^([^/]+)\/(.+)$/, "$1($2)");
  const found = countByKey(lint(root).filter((d) => d.rule === code));
  for (const [k, n] of Object.entries(found)) baseline.counts[k] = n;
  const added = total(found);
  baseline.initialTotal += added;
  writeJson(file, baseline);
  return added;
}

function typecheck(root: string, command: string | undefined) {
  if (!command) return { ok: true, errors: 0, output: "" };
  const res = spawnSync("sh", ["-c", command], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const output = `${res.stdout}${res.stderr}`;
  return { ok: res.status === 0, errors: (output.match(/error TS\d+/g) ?? []).length || (res.status === 0 ? 0 : 1), output };
}

export function check(root: string, opts: { skipTypecheck?: boolean } = {}) {
  const started = Date.now();
  const config = loadConfig(root);
  if (!existsSync(baselineFile(root))) writeBaseline(root);
  const tc = opts.skipTypecheck ? { ok: true, errors: 0, output: "" } : typecheck(root, config.typecheck);
  const result = compare(lint(root), readJson<Baseline>(baselineFile(root)), changedLines(root));
  if (result.improved) writeJson(baselineFile(root), result.baseline);
  const ok = tc.ok && result.newViolations.length === 0;
  const run = {
    id: newRunId("check"),
    kind: "check" as const,
    at: new Date().toISOString(),
    ...gitInfo(root),
    ok,
    ms: Date.now() - started,
    typecheck: { ok: tc.ok, errors: tc.errors, output: tc.ok ? "" : tc.output.slice(0, 8000) },
    lint: { ok: result.newViolations.length === 0, newCount: result.newViolations.length, debt: result.debt, initialDebt: result.baseline.initialTotal },
    newViolations: result.newViolations.slice(0, 200),
  };
  recordRun(root, run);
  return run;
}
