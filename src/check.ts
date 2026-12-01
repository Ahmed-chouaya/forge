import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, readJson, writeJson, type ForgeConfig } from "./config.ts";
import { compare, countByKey, total, type Baseline, type ChangedLines, type Diagnostic } from "./ratchet.ts";
import { gitInfo, newRunId, recordRun } from "./runs.ts";
import { ratchets, runCheck, type CheckResult } from "./checks.ts";

const baselineFile = (root: string) => join(root, ".forge", "baseline.json");

function ratchetDiagnostics(root: string, config: ForgeConfig): { diagnostics: Diagnostic[]; results: CheckResult[] } {
  const results = config.checks.filter(ratchets).map((c) => runCheck(root, c));
  const broken = results.find((r) => r.error);
  if (broken) throw new Error(`${broken.error}\n${broken.output}`.slice(0, 4000));
  return { diagnostics: results.flatMap((r) => r.diagnostics), results };
}

export function lint(root: string): Diagnostic[] {
  return ratchetDiagnostics(root, loadConfig(root)).diagnostics;
}

export function writeBaseline(root: string): Baseline {
  const counts = countByKey(ratchetDiagnostics(root, loadConfig(root)).diagnostics);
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
  const oxlintStyle = rule.replace(/^([^/(]+)\/(.+)$/, "$1($2)");
  const found = countByKey(lint(root).filter((d) => d.rule === rule || d.rule === oxlintStyle));
  for (const [k, n] of Object.entries(found)) baseline.counts[k] = n;
  const added = total(found);
  baseline.initialTotal += added;
  writeJson(file, baseline);
  return added;
}

export function check(root: string, opts: { skipExit?: boolean; only?: string[] } = {}) {
  const started = Date.now();
  const config = loadConfig(root);
  const selected = config.checks.filter((c) => !opts.only?.length || opts.only.includes(c.name));
  if (!existsSync(baselineFile(root))) writeBaseline(root);
  const results = selected.filter((c) => !(opts.skipExit && c.format === "exit")).map((c) => ({ check: c, result: runCheck(root, c) }));
  const ratcheted = results.filter(({ check: c }) => ratchets(c));
  const strict = results.filter(({ check: c }) => c.format !== "exit" && !ratchets(c));
  const exits = results.filter(({ check: c }) => c.format === "exit");
  const compared = compare(ratcheted.flatMap(({ result }) => result.diagnostics), readJson<Baseline>(baselineFile(root)), changedLines(root));
  if (compared.improved) writeJson(baselineFile(root), compared.baseline);
  const newViolations = [...(config.method.ratchet ? compared.newViolations : []), ...strict.flatMap(({ result }) => result.diagnostics)];
  const failedExits = exits.filter(({ result }) => !result.ok);
  const broken = results.filter(({ result }) => result.error);
  const ok = failedExits.length === 0 && broken.length === 0 && newViolations.length === 0;
  const run = {
    id: newRunId("check"),
    kind: "check" as const,
    at: new Date().toISOString(),
    ...gitInfo(root),
    ok,
    ms: Date.now() - started,
    checks: results.map(({ check: c, result }) => ({ name: c.name, format: c.format, ok: result.ok && !(c.format !== "exit" && !ratchets(c) && result.diagnostics.length), problems: result.diagnostics.length, ms: result.ms, error: result.error, output: result.output.slice(-4000) })),
    typecheck: {
      ok: failedExits.length === 0 && broken.length === 0,
      errors: failedExits.length + broken.length,
      output: [...failedExits, ...broken].map(({ check: c, result }) => `── ${c.name} (${c.command})\n${result.error ? result.error + "\n" : ""}${result.output}`).join("\n\n").slice(0, 8000),
    },
    lint: { ok: newViolations.length === 0, newCount: newViolations.length, debt: compared.debt, initialDebt: compared.baseline.initialTotal },
    newViolations: newViolations.slice(0, 200),
  };
  recordRun(root, run);
  return run;
}
