import { fileURLToPath } from "node:url";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_METHOD, loadConfig, readJson, registerRepo, upgradeConfig, writeJson, type Check, type ForgeConfig } from "./config.ts";
import { writeBaseline } from "./check.ts";
import { discover } from "./features.ts";
import { applyPreset } from "./presets.ts";

const AGENTS_MARKER = "<!-- forge -->";
const AGENTS_SNIPPET = `
${AGENTS_MARKER}
## Forge (always on)
Every change must pass \`forge check\` and \`forge verify --changed\` before it is done. Follow \`.claude/skills/forge/SKILL.md\`: look at the evidence, report the verify run id, and never change or disable the repository's checks and rules to get past them.
`;

export const skillFile = fileURLToPath(new URL("../skill/SKILL.md", import.meta.url));

type Pkg = { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

const has = (root: string, ...names: string[]) => names.some((n) => existsSync(join(root, n)));
const anyFile = (root: string, re: RegExp) => {
  try {
    return readdirSync(root).some((f) => re.test(f));
  } catch {
    return false;
  }
};

export function detect(root: string): { config: ForgeConfig; notes: string[] } {
  const notes: string[] = [];
  const pkg: Pkg = has(root, "package.json") ? readJson<Pkg>(join(root, "package.json")) : {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const scripts = pkg.scripts ?? {};
  const checks: Check[] = [];
  const add = (c: Check, why: string) => {
    checks.push(c);
    notes.push(`check ${c.name}: ${why}`);
  };

  if (scripts.typecheck) add({ name: "types", command: "npm run typecheck", format: "exit" }, "package.json has a typecheck script");
  else if (has(root, "tsconfig.json")) add({ name: "types", command: "npx tsc --noEmit", format: "exit" }, "tsconfig.json found");
  if (deps.oxlint || has(root, ".oxlintrc.json")) add({ name: "oxlint", command: "npx oxlint --format json .", format: "oxlint" }, "oxlint is installed or configured");
  if (deps.eslint || anyFile(root, /^(eslint\.config\.[cm]?[jt]s|\.eslintrc(\..+)?)$/)) add({ name: "eslint", command: "npx eslint --format json .", format: "eslint" }, "ESLint is installed or configured");
  if (deps["@biomejs/biome"] || has(root, "biome.json", "biome.jsonc")) add({ name: "biome", command: "npx biome check .", format: "exit" }, "Biome is configured");
  if (has(root, "ruff.toml", ".ruff.toml") || (has(root, "pyproject.toml") && readFileSync(join(root, "pyproject.toml"), "utf8").includes("[tool.ruff"))) add({ name: "ruff", command: "ruff check --output-format json .", format: "ruff" }, "ruff is configured");
  if (has(root, "mypy.ini") || (has(root, "pyproject.toml") && readFileSync(join(root, "pyproject.toml"), "utf8").includes("[tool.mypy"))) add({ name: "mypy", command: "mypy .", format: "exit" }, "mypy is configured");
  if (has(root, "Cargo.toml")) add({ name: "clippy", command: "cargo clippy --quiet -- -D warnings", format: "exit" }, "Cargo.toml found");
  if (has(root, "go.mod")) add({ name: "vet", command: "go vet ./...", format: "exit" }, "go.mod found");
  if (anyFile(root, /^\.?semgrep(\.ya?ml)?$/)) {
    const cfg = readdirSync(root).find((f) => /^\.?semgrep(\.ya?ml)?$/.test(f))!;
    add({ name: "semgrep", command: `semgrep --config ${cfg} --sarif --quiet`, format: "sarif" }, "a Semgrep config found");
  }

  let dev: ForgeConfig["dev"];
  if (scripts.dev) {
    const port = scripts.dev.match(/-p\s*(\d+)|--port[= ](\d+)/)?.slice(1).find(Boolean) ?? (deps.vite ? "5173" : "3000");
    dev = { command: "npm run dev", url: `http://localhost:${port}` };
    notes.push(`dev server: npm run dev on port ${port}`);
  }
  const web = Boolean(dev) && Boolean(deps.next || deps.vite || deps.react || deps.vue || deps.svelte || deps["@sveltejs/kit"] || deps.astro || deps.nuxt);
  const features: ForgeConfig["features"] = {};
  if (deps.next && (has(root, "src/app") || has(root, "app"))) features.discover = "next-app-router";
  if (has(root, "tsconfig.json")) {
    features.trace = "ts-imports";
    const ts = readFileSync(join(root, "tsconfig.json"), "utf8");
    const alias = ts.match(/"(@[^"*]*)\/\*"\s*:\s*\[\s*"\.?\/?([^"*]*)\*"/);
    if (alias) features.aliases = { [`${alias[1]}/`]: alias[2]! };
  }
  if (!checks.length) notes.push("no checker found: add the repository's linters and checks in forge.json (or apply a preset)");
  return {
    config: {
      version: 2,
      checks,
      verifiers: web ? [{ name: "browser", kind: "browser" }] : [],
      method: { ...DEFAULT_METHOD },
      dev,
      features,
      browser: web ? { viewports: ["desktop", "phone"], ignoreConsole: [] } : undefined,
    },
    notes,
  };
}

export function discoverFeatures(root: string, force = false): string {
  const file = join(root, "features.json");
  const fresh = discover(root, loadConfig(root));
  if (existsSync(file) && !force) {
    const existing = readJson<{ features: { id: string }[] }>(file).features;
    const added = fresh.filter((f) => !existing.some((e) => e.id === f.id));
    if (added.length) writeJson(file, { features: [...existing, ...added] });
    return `features.json: ${added.length} new feature(s) added, existing ones kept`;
  }
  writeJson(file, { features: fresh });
  return fresh.length ? `features.json: ${fresh.length} features found (${fresh.filter((f) => f.skip).length} need an example path)` : "features.json: created empty; add the features agents must verify";
}

/** For a repo that already has forge.json: write only the agent files that are missing, never change existing ones. */
export function initAgents(root: string): string[] {
  // The owner forbids using forge on forge itself.
  if (existsSync(join(root, "skill", "SKILL.md")) && has(root, "package.json") && readJson<{ name?: string }>(join(root, "package.json")).name === "forge") return ["this is the forge repository: nothing written"];
  const log: string[] = [];
  const skill = join(root, ".claude", "skills", "forge", "SKILL.md");
  if (!existsSync(skill)) {
    mkdirSync(join(root, ".claude", "skills", "forge"), { recursive: true });
    writeFileSync(skill, readFileSync(skillFile, "utf8"));
    log.push(".claude/skills/forge/SKILL.md: the forge method for agents");
  }
  if (!has(root, "AGENTS.md", "CLAUDE.md")) {
    writeFileSync(join(root, "AGENTS.md"), AGENTS_SNIPPET);
    log.push("AGENTS.md: forge section added");
  }
  return log;
}

export function init(root: string, opts: { preset?: string; installDeps: boolean }) {
  const log: string[] = [];
  if (existsSync(join(root, "forge.json"))) {
    const raw = readJson<Record<string, unknown>>(join(root, "forge.json"));
    if (raw.version !== 2) {
      writeJson(join(root, "forge.json"), upgradeConfig(raw));
      log.push("forge.json: upgraded to version 2 (your checks, rules and settings kept)");
    } else log.push("forge.json: exists, kept");
  } else {
    const { config, notes } = detect(root);
    writeJson(join(root, "forge.json"), config);
    log.push(`forge.json: created from what this repository uses`, ...notes.map((n) => `  ${n}`));
  }
  if (opts.preset) log.push(...applyPreset(root, opts.preset, { install: opts.installDeps }));
  log.push(discoverFeatures(root));

  mkdirSync(join(root, ".claude", "skills", "forge"), { recursive: true });
  writeFileSync(join(root, ".claude", "skills", "forge", "SKILL.md"), readFileSync(skillFile, "utf8"));
  log.push(".claude/skills/forge/SKILL.md: the forge method for agents");

  const settingsFile = join(root, ".claude", "settings.json");
  const settings = existsSync(settingsFile) ? readJson<Record<string, any>>(settingsFile) : {};
  const stop: any[] = (settings.hooks ??= {}).Stop ??= [];
  if (!JSON.stringify(stop).includes("forge gate")) {
    stop.push({ hooks: [{ type: "command", command: "forge gate", timeout: 300 }] });
    writeJson(settingsFile, settings);
    log.push(".claude/settings.json: stop hook for interactive sessions (forge app agents get it injected)");
  }

  const agentsFile = ["AGENTS.md", "CLAUDE.md"].map((f) => join(root, f)).find(existsSync) ?? join(root, "AGENTS.md");
  if (!existsSync(agentsFile) || !readFileSync(agentsFile, "utf8").includes(AGENTS_MARKER)) {
    appendFileSync(agentsFile, AGENTS_SNIPPET);
    log.push(`${agentsFile.slice(root.length + 1)}: forge section added`);
  }

  const gitignore = join(root, ".gitignore");
  const ignored = existsSync(gitignore) ? readFileSync(gitignore, "utf8") : "";
  const missing = [".forge/runs/", ".forge/evidence/", ".forge/auth/"].filter((l) => !ignored.split("\n").includes(l));
  if (missing.length) appendFileSync(gitignore, `${ignored.endsWith("\n") || !ignored ? "" : "\n"}${missing.join("\n")}\n`);

  const config = loadConfig(root);
  if (existsSync(join(root, ".forge", "baseline.json"))) log.push(".forge/baseline.json: exists, debt kept");
  else if (config.checks.some((c) => c.format !== "exit")) log.push(`.forge/baseline.json: ${writeBaseline(root).initialTotal} existing problems recorded as debt (new ones will fail)`);
  registerRepo(root);
  log.push("registered with the forge app");
  return log;
}
