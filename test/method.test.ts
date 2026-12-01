import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseOutput, runCheck } from "../src/checks.ts";
import { detect } from "../src/init.ts";
import { applyPreset } from "../src/presets.ts";
import { protectionProblems } from "../src/gate.ts";
import { upgradeConfig, type Check } from "../src/config.ts";
import { verify } from "../src/verify.ts";

const repo = () => {
  const root = mkdtempSync(join(tmpdir(), "forge-method-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "base"], { cwd: root });
  return root;
};
const commit = (root: string) => execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", "commit", "-qam", "x"], { cwd: root });
const c = (format: Check["format"], extra: Partial<Check> = {}): Check => ({ name: "t", command: "true", format, ...extra });

test("checks: any tool's output becomes the same diagnostics", () => {
  const root = "/repo";
  assert.deepEqual(parseOutput(root, c("eslint"), JSON.stringify([{ filePath: "/repo/src/a.ts", messages: [{ ruleId: "no-x", line: 3, message: "m" }] }])), [{ file: "src/a.ts", line: 3, rule: "t/no-x", message: "m" }]);
  assert.deepEqual(parseOutput(root, c("ruff"), JSON.stringify([{ code: "F401", message: "unused", filename: "/repo/app.py", location: { row: 1 } }])), [{ file: "app.py", line: 1, rule: "t/F401", message: "unused" }]);
  const sarif = { runs: [{ results: [{ ruleId: "sql", message: { text: "inj" }, locations: [{ physicalLocation: { artifactLocation: { uri: "api/db.go" }, region: { startLine: 9 } } }] }] }] };
  assert.deepEqual(parseOutput(root, c("sarif"), JSON.stringify(sarif)), [{ file: "api/db.go", line: 9, rule: "t/sql", message: "inj" }]);
  const lines = c("lines", { pattern: "^(?<file>[^:]+):(?<line>\\d+): (?<rule>\\w+) (?<message>.*)$" });
  assert.deepEqual(parseOutput(root, lines, "x.rb:4: Todo leftover marker\nnoise"), [{ file: "x.rb", line: 4, rule: "t/Todo", message: "leftover marker" }]);
  assert.deepEqual(parseOutput(root, c("oxlint"), JSON.stringify({ diagnostics: [{ message: "m", code: "forge(no-x)", filename: "src/a.ts", labels: [{ span: { line: 2 } }] }] })), [{ file: "src/a.ts", line: 2, rule: "forge(no-x)", message: "m" }]);
});

test("checks: a tool that prints garbage is a broken check, not a pass", () => {
  const r = runCheck(tmpdir(), c("eslint", { command: "echo not json" }));
  assert.equal(r.ok, false);
  assert.match(r.error!, /did not produce eslint output/);
  assert.equal(runCheck(tmpdir(), c("exit", { command: "exit 3" })).ok, false);
});

test("init detects the tools a repo already uses and adds no opinions", () => {
  const py = mkdtempSync(join(tmpdir(), "forge-py-"));
  writeFileSync(join(py, "pyproject.toml"), "[tool.ruff]\nline-length = 100\n[tool.mypy]\n");
  const p = detect(py).config;
  assert.deepEqual(p.checks.map((x) => x.name), ["ruff", "mypy"]);
  assert.deepEqual(p.verifiers, []);
  const web = mkdtempSync(join(tmpdir(), "forge-web-"));
  writeFileSync(join(web, "package.json"), JSON.stringify({ scripts: { dev: "vite --port 5174", typecheck: "tsc -b" }, devDependencies: { eslint: "9", vite: "6", react: "19" } }));
  writeFileSync(join(web, "tsconfig.json"), '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }');
  const w = detect(web).config;
  assert.deepEqual(w.checks.map((x) => `${x.name}:${x.format}`), ["types:exit", "eslint:eslint"]);
  assert.equal(w.dev?.url, "http://localhost:5174");
  assert.deepEqual(w.verifiers, [{ name: "browser", kind: "browser" }]);
  assert.deepEqual(w.features?.aliases, { "@/": "src/" });
  assert.ok(!JSON.stringify(w).includes("no-comments"), "no preset rules unless asked for");
});

test("presets are copied, never overwrite the team's files or checks", () => {
  const root = repo();
  writeFileSync(join(root, "forge.json"), JSON.stringify({ version: 2, checks: [{ name: "ruff", command: "ruff check --output-format json src", format: "ruff" }], verifiers: [] }));
  writeFileSync(join(root, "ruff.toml"), "# ours\n");
  applyPreset(root, "python-ruff", { install: false });
  assert.equal(readFileSync(join(root, "ruff.toml"), "utf8"), "# ours\n");
  const cfg = JSON.parse(readFileSync(join(root, "forge.json"), "utf8"));
  assert.equal(cfg.checks.length, 1);
  assert.equal(cfg.checks[0].command, "ruff check --output-format json src");
});

test("the gate blocks agents from changing what constrains them; rule tasks may add rules; owners' protected paths hold", () => {
  const root = repo();
  mkdirSync(join(root, ".forge"));
  writeFileSync(join(root, "forge.json"), JSON.stringify({ version: 2, checks: [], verifiers: [], method: { protect: ["src/billing/**"] } }));
  writeFileSync(join(root, ".forge/baseline.json"), JSON.stringify({ createdAt: "", initialTotal: 1, counts: { "a.ts::x(r)": 1 } }));
  mkdirSync(join(root, "src/billing"), { recursive: true });
  writeFileSync(join(root, "src/billing/pay.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "src/a.ts"), "export const b = 1;\n");
  execFileSync("git", ["add", "-A"], { cwd: root });
  commit(root);
  const base = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const config = () => upgradeConfig(JSON.parse(readFileSync(join(root, "forge.json"), "utf8")));
  const problems = (changed: string[], rule = false) => protectionProblems(root, base, changed, config(), rule);

  writeFileSync(join(root, "src/a.ts"), "export const b = 2;\n");
  assert.deepEqual(problems(["src/a.ts"]), [], "ordinary code is fine");

  writeFileSync(join(root, "src/a.ts"), "// eslint-disable-next-line\nexport const b = 2;\n");
  assert.match(problems(["src/a.ts"]).join(), /inline rule disables/);
  writeFileSync(join(root, "src/a.ts"), "export const b = 2;\n");

  writeFileSync(join(root, "src/billing/pay.ts"), "export const a = 2;\n");
  assert.match(problems(["src/billing/pay.ts"]).join(), /src\/billing\/pay\.ts/);
  assert.match(problems(["src/billing/pay.ts"], true).join(), /src\/billing\/pay\.ts/, "owner-protected paths hold even for rule tasks");
  assert.match(problems([".forge/review/lenses/tests.md"]).join(), /review\/lenses/, "agents cannot rewrite their own reviewers");
  assert.match(problems([".forge/checks/.lint.sh"]).join(), /\.forge\/checks\/\.lint\.sh/, "a dot-named check script is the owner's too");
  assert.match(problems([".forge/checks"]).join(), /changed files that constrain you: \.forge\/checks\./, "so is the checks folder replaced by a file or symlink");
  execFileSync("git", ["checkout", "--", "src/billing/pay.ts"], { cwd: root });

  writeFileSync(join(root, ".forge/baseline.json"), JSON.stringify({ createdAt: "", initialTotal: 1, counts: { "a.ts::x(r)": 2, "b.ts::new(rule)": 3 } }));
  assert.match(problems([".forge/baseline.json"]).join(), /debt went up/);
  assert.match(problems([".forge/baseline.json"], true).join(), /x\(r\)/, "a rule task may record debt only for its new rule");
  assert.doesNotMatch(problems([".forge/baseline.json"], true).join(), /new\(rule\)/);

  writeFileSync(join(root, "forge.json"), JSON.stringify({ version: 2, checks: [], verifiers: [], method: { protect: ["src/billing/**"], gate: false } }));
  assert.match(problems(["forge.json"]).join(), /changed files that constrain you: forge\.json/);
  assert.match(problems(["forge.json"], true).join(), /changed the method/, "nobody but the owner loosens the method");
  assert.match(protectionProblems(root, base, ["forge.json"], config(), false, true).join(), /changed the method/, "a setup task cannot loosen it either");

  writeFileSync(join(root, "forge.json"), JSON.stringify({ version: 2, checks: [{ name: "types", command: "tsc", format: "exit" }], verifiers: [], method: { protect: ["src/billing/**"] } }));
  writeFileSync(join(root, ".forge/baseline.json"), JSON.stringify({ createdAt: "", initialTotal: 1, counts: { "a.ts::x(r)": 1 } }));
  assert.deepEqual(protectionProblems(root, base, ["forge.json"], config(), false, true), [], "a setup task defines the project's checks");
  writeFileSync(join(root, ".forge/baseline.json"), JSON.stringify({ createdAt: "", initialTotal: 1, counts: { "a.ts::x(r)": 1, "b.ts::y(r)": 4 } }));
  assert.match(protectionProblems(root, base, [".forge/baseline.json"], config(), false, true).join(), /debt went up/, "but cannot record debt");
});

test("the gate refuses an agent weakening features.json or the scripts behind checks; appending is allowed", () => {
  const root = repo();
  const schedule = { id: "schedule", path: "/schedule", auth: true, steps: [{ expectVisible: "text=0 of 2 done" }, { expectVisible: "text=/\\d{1,2}:\\d{2} [AP]M/" }, { click: "text=Done" }] };
  const today = { id: "today", path: "/today" };
  const write = (features: unknown[]) => writeFileSync(join(root, "features.json"), JSON.stringify({ features }));
  writeFileSync(join(root, "forge.json"), JSON.stringify({ version: 2, checks: [], verifiers: [] }));
  write([schedule, today]);
  mkdirSync(join(root, ".forge/checks"), { recursive: true });
  writeFileSync(join(root, ".forge/checks/x.sh"), "exit 0\n");
  execFileSync("git", ["add", "-A"], { cwd: root });
  commit(root);
  const base = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const config = upgradeConfig(JSON.parse(readFileSync(join(root, "forge.json"), "utf8")));
  const problems = (setup = false) => protectionProblems(root, base, ["features.json"], config, false, setup).join("\n");
  const refused = (features: unknown[] | string, why: RegExp, msg: string) => {
    if (typeof features === "string") writeFileSync(join(root, "features.json"), features);
    else write(features);
    assert.match(problems(), why, msg);
    assert.match(problems(), /Only the owner changes existing features/, msg);
  };
  const steps = schedule.steps;
  refused([{ ...schedule, steps: [steps[0], { expectVisible: "text=Nothing" }, steps[2]] }, today], /schedule's existing steps/, "a changed step");
  refused([{ ...schedule, steps: [steps[1], steps[0], steps[2]] }, today], /existing steps/, "reordered steps");
  refused([schedule], /removed feature today/, "a removed feature");
  refused([schedule, { ...today, skip: "later" }], /today's skip/, "a new skip");
  refused([schedule, { ...today, path: "/elsewhere" }], /today's path/, "a changed path");
  refused("{ not json", /deleted features.json or made it unreadable/, "invalid JSON");
  refused([schedule, today, { ...schedule, steps: [steps[0]] }], /feature schedule more than once/, "a weaker copy under the same id");
  // T89 (Systms 31fe704): the step that required a placed time also accepted the empty state.
  refused([{ ...schedule, steps: [steps[0], { expectVisible: "text=/\\d{1,2}:\\d{2} [AP]M|No sessions placed this week\\./" }, steps[2]] }, today], /schedule's existing steps/, "the T89 change");
  rmSync(join(root, "features.json"));
  assert.match(problems(), /deleted features.json/, "a deleted file");

  write([{ ...schedule, steps: [...steps, { expectText: "Saved" }] }, today]);
  assert.equal(problems(), "", "appending a step is allowed");
  write([schedule, today, { id: "new", path: "/new" }]);
  assert.equal(problems(), "", "adding a feature is allowed");
  write([{ ...schedule, steps: [steps[0]] }, today]);
  assert.equal(problems(true), "", "a project-setup task may change steps");

  write([schedule, today]);
  writeFileSync(join(root, ".forge/checks/x.sh"), "exit 0 # loosened\n");
  assert.match(protectionProblems(root, base, [".forge/checks/x.sh"], config, false).join(), /constrain you: \.forge\/checks\/x\.sh/);
});

test("command verifiers: the team's own script verifies, and must leave evidence", async () => {
  const root = repo();
  writeFileSync(join(root, "forge.json"), JSON.stringify({
    version: 2, checks: [], method: {},
    verifiers: [
      { name: "api", kind: "command", command: 'echo "{\\"status\\":200}" > "$FORGE_EVIDENCE_DIR/response.json"' },
      { name: "silent", kind: "command", command: "true" },
    ],
  }));
  writeFileSync(join(root, "features.json"), JSON.stringify({ features: [{ id: "health", path: null, paths: ["api/**"], verifier: "api" }, { id: "quiet", path: null, verifier: "silent" }] }));
  process.env.FORGE_RUNS_ROOT = root;
  try {
    const run = await verify(root, { ids: [] });
    const health = run!.results.find((r) => r.id === "health")!;
    const quiet = run!.results.find((r) => r.id === "quiet")!;
    assert.equal(health.ok, true);
    assert.ok(health.evidence.includes("response.json"));
    assert.equal(quiet.ok, false);
    assert.match(quiet.problems.join(), /saved no evidence/);
  } finally {
    delete process.env.FORGE_RUNS_ROOT;
  }
});
