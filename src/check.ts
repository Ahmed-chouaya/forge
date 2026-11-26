import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, relative, isAbsolute } from "node:path";
import { loadConfig, readJson, writeJson } from "./config.ts";
import { compare, countByKey, total, type Baseline, type Diagnostic } from "./ratchet.ts";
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
  const result = compare(lint(root), readJson<Baseline>(baselineFile(root)));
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
