import { spawnSync } from "node:child_process";
import { fencedShell } from "./fence.ts";
import { isAbsolute, relative } from "node:path";
import type { Check } from "./config.ts";
import { CHECK_FORMATS } from "./config.ts";
import type { Diagnostic } from "./ratchet.ts";

export type CheckResult = {
  name: string;
  ok: boolean;
  diagnostics: Diagnostic[];
  output: string;
  ms: number;
  error?: string;
};

const rel = (root: string, file: string) => {
  const clean = file.replace(/^file:\/\//, "");
  return isAbsolute(clean) ? relative(root, clean) : clean.replace(/^\.\//, "");
};

const ns = (check: Check, rule: string | null | undefined) => {
  const id = rule || "error";
  return check.format === "oxlint" ? id : `${check.name}/${id}`;
};

type OxlintJson = { diagnostics: { message: string; code?: string; filename: string; labels?: { span: { line: number } }[] }[] };
type EslintJson = { filePath: string; messages: { ruleId: string | null; line?: number; message: string }[] }[];
type RuffJson = { code: string | null; message: string; filename: string; location?: { row: number } }[];
type Sarif = { runs: { results?: { ruleId?: string; message?: { text?: string }; locations?: { physicalLocation?: { artifactLocation?: { uri?: string }; region?: { startLine?: number } } }[] }[] }[] };

export function parseOutput(root: string, check: Check, stdout: string): Diagnostic[] {
  switch (check.format) {
    case "exit":
      return [];
    case "oxlint":
      return (JSON.parse(stdout) as OxlintJson).diagnostics.map((d) => ({ file: rel(root, d.filename), line: d.labels?.[0]?.span.line ?? 0, rule: ns(check, d.code), message: d.message }));
    case "eslint":
      return (JSON.parse(stdout) as EslintJson).flatMap((f) => f.messages.map((m) => ({ file: rel(root, f.filePath), line: m.line ?? 0, rule: ns(check, m.ruleId), message: m.message })));
    case "ruff":
      return (JSON.parse(stdout) as RuffJson).map((d) => ({ file: rel(root, d.filename), line: d.location?.row ?? 0, rule: ns(check, d.code), message: d.message }));
    case "sarif":
      return (JSON.parse(stdout) as Sarif).runs.flatMap((run) =>
        (run.results ?? []).map((r) => {
          const loc = r.locations?.[0]?.physicalLocation;
          return { file: rel(root, loc?.artifactLocation?.uri ?? "unknown"), line: loc?.region?.startLine ?? 0, rule: ns(check, r.ruleId), message: r.message?.text ?? "" };
        }),
      );
    case "lines": {
      if (!check.pattern) throw new Error(`check ${check.name}: format "lines" needs a "pattern" with named groups file, line, message (rule optional)`);
      const re = new RegExp(check.pattern);
      return stdout.split("\n").flatMap((line) => {
        const m = line.match(re)?.groups;
        return m?.file ? [{ file: rel(root, m.file), line: Number(m.line ?? 0), rule: ns(check, m.rule), message: m.message ?? line }] : [];
      });
    }
    default:
      // Only reachable through a hand-edited forge.json that loadConfig should have refused: fail as a check,
      // never as `undefined` diagnostics that crash the ratchet with "reading 'file'".
      throw new Error(`check ${check.name}: unknown format ${JSON.stringify((check as Check).format ?? null)} (expected one of ${CHECK_FORMATS.join(", ")})`);
  }
}

export function runCheck(root: string, check: Check): CheckResult {
  const started = Date.now();
  const [program, args] = fencedShell(check.command, { cwd: root });
  const res = spawnSync(program, args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, env: process.env });
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  const killed = res.signal ? `(killed by ${res.signal})` : "";
  if (check.format === "exit") {
    if (res.status === 0) return { name: check.name, ok: true, diagnostics: [], output: "", ms: Date.now() - started };
    const why = killed || `(exit ${res.status})`;
    return { name: check.name, ok: false, diagnostics: [], output: `${output.trim() ? output.slice(-8000).trimEnd() : "(no output)"}\n${why}`, ms: Date.now() - started };
  }
  try {
    const diagnostics = parseOutput(root, check, res.stdout ?? "");
    return { name: check.name, ok: true, diagnostics, output: "", ms: Date.now() - started };
  } catch (err) {
    const error = `check ${check.name} did not produce ${check.format} output (exit ${res.status})${killed ? ` ${killed}` : ""}: ${err instanceof Error ? err.message : String(err)}`;
    return { name: check.name, ok: false, diagnostics: [], output: output.slice(-8000), ms: Date.now() - started, error };
  }
}

export const ratchets = (check: Check) => check.format !== "exit" && check.ratchet !== false;
