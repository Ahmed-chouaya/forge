import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { parseEnv } from "node:util";
import { onDevServer } from "./features.ts";

export type Step =
  | { goto: string }
  | { click: string }
  | { fill: { selector: string; value: string } }
  | { press: { selector: string; key: string } }
  | { expectUrl: string }
  | { expectText: string }
  | { expectVisible: string }
  | { wait: number };

export type Feature = {
  id: string;
  path: string | null;
  auth?: boolean;
  source?: string;
  paths?: string[];
  verifier?: string;
  skip?: string;
  steps?: Step[];
};

export type CheckFormat = "oxlint" | "eslint" | "sarif" | "ruff" | "lines" | "exit";

export type Check = {
  name: string;
  command: string;
  format: CheckFormat;
  pattern?: string;
  ratchet?: boolean;
};

export type Verifier =
  | { name: string; kind: "browser" }
  | { name: string; kind: "command"; command: string; server?: boolean };

export type Method = {
  gate: boolean;
  ratchet: boolean;
  requireVerification: boolean;
  requireEvidence: boolean;
  protectConfig: boolean;
  sparks: boolean;
  protect?: string[];
};

/** An extra process forge starts for the page-opening part of every check (a backend), on a port forge picks. */
export type DevService = { name: string; command: string };

/** Every format `parseOutput` can turn into diagnostics; anything else cannot be counted or ratcheted. */
export const CHECK_FORMATS: CheckFormat[] = ["oxlint", "eslint", "sarif", "ruff", "lines", "exit"];

/** What `check`, `baseline` and `verify` need from every entry: a name to report, a command to run, a format to parse.
 *  A hand-edited forge.json is a boundary: a missing field is a plain message, never a crash inside the ratchet. */
export function checkChecks(config: ForgeConfig): void {
  (config.checks ?? []).forEach((c: Check, i: number) => {
    const bad = (why: string) => new Error(`forge.json checks[${i}]: ${why}`);
    if (!c || typeof c !== "object") throw bad("needs a name, a command and a format");
    if (typeof c.name !== "string" || !c.name.trim()) throw bad("needs a string name");
    if (typeof c.command !== "string" || !c.command.trim()) throw bad(`"${c.name}" needs a string command`);
    if (!CHECK_FORMATS.includes(c.format)) throw bad(`"${c.name}": format ${JSON.stringify(c.format ?? null)} is not one of ${CHECK_FORMATS.join(", ")}`);
    if (c.format === "lines" && typeof c.pattern !== "string") throw bad(`"${c.name}": format "lines" needs a pattern with named groups file, line, message (rule optional)`);
  });
}

/** The rules for `dev.services` that every check enforces (forge.json is saved through a shape check only). */
export function checkServices(dev: ForgeConfig["dev"]): void {
  if (!dev) return;
  const bad = (why: string) => new Error(`forge.json dev.services: ${why}`);
  if (dev.services !== undefined && !Array.isArray(dev.services)) throw bad("must be a list of { name, command }");
  const names = new Set<string>();
  for (const s of (dev.services ?? []) as unknown[]) {
    if (!s || typeof s !== "object" || typeof (s as DevService).name !== "string" || typeof (s as DevService).command !== "string") throw bad("every entry needs a string name and command");
    const { name, command } = s as DevService;
    if (!/^[a-z][a-z0-9-]*$/.test(name) || name === "dev") throw bad(`"${name}" is not a service name (lowercase letters, digits and -, starting with a letter, not "dev")`);
    if (names.has(name)) throw bad(`"${name}" is listed twice`);
    names.add(name);
    if (!command.includes(`{port:${name}}`)) throw bad(`forge gives every service its own free port so parallel checks never collide: put {port:${name}} where the command of "${name}" sets its port`);
  }
  for (const command of [dev.command, ...(dev.services ?? []).map((s) => s.command)]) {
    for (const [, name] of command.matchAll(/\{port:([^}]*)\}/g)) {
      if (name !== "dev" && !names.has(name!)) throw bad(`{port:${name}} names no service (known: dev${[...names].map((n) => `, ${n}`).join("")})`);
    }
  }
}

/** Fills every `{port:<name>}` in a command; other brace text (`${HOME}`, `{port}`) stays. */
export function fillPorts(command: string, ports: Record<string, number>): string {
  return command.replace(/\{port:([^}]*)\}/g, (_, name: string) => {
    if (ports[name] === undefined) throw new Error(`unknown {port:${name}}`);
    return String(ports[name]);
  });
}

export const DEFAULT_METHOD: Method = { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: true };

export type ForgeConfig = {
  version: 2;
  checks: Check[];
  verifiers: Verifier[];
  method: Method;
  dev?: { command: string; url: string; services?: DevService[] };
  features?: { discover?: "next-app-router" | null; trace?: "ts-imports" | null; aliases?: Record<string, string>; authGroups?: string[] };
  browser?: {
    auth?: { loginPath: string; emailEnv: string; passwordEnv: string };
    viewports?: ("desktop" | "phone")[];
    ignoreConsole?: string[];
  };
  concurrency?: number;
  retries?: number;
  rules?: Record<string, unknown>;
  preset?: string;
  agent?: { instructions?: string };
  worktree?: { setup?: string; teardown?: string; env?: Record<string, string>; copy?: string[]; fence?: boolean };
};

type LegacyConfig = {
  pack?: string;
  dev?: { command: string; url: string };
  typecheck?: string;
  lint?: { paths: string[] };
  rules?: Record<string, unknown> & { aliases?: Record<string, string> };
  auth?: { loginPath: string; emailEnv: string; passwordEnv: string };
  viewports?: ("desktop" | "phone")[];
  ignoreConsole?: string[];
  concurrency?: number;
  retries?: number;
  agent?: { instructions?: string };
  worktree?: ForgeConfig["worktree"];
};

export function upgradeConfig(raw: Record<string, unknown>): ForgeConfig {
  if (raw.version === 2) {
    const c = raw as unknown as ForgeConfig;
    return { ...c, checks: c.checks ?? [], verifiers: c.verifiers ?? [], method: { ...DEFAULT_METHOD, ...c.method } };
  }
  const v1 = raw as LegacyConfig;
  const checks: Check[] = [];
  if (v1.typecheck) checks.push({ name: "types", command: v1.typecheck, format: "exit" });
  if (v1.lint?.paths?.length) checks.push({ name: "lint", command: `npx oxlint --format json ${v1.lint.paths.join(" ")}`, format: "oxlint" });
  const { aliases, ...ruleOptions } = v1.rules ?? {};
  return {
    version: 2,
    checks,
    verifiers: v1.dev ? [{ name: "browser", kind: "browser" }] : [],
    method: { ...DEFAULT_METHOD },
    dev: v1.dev,
    features: v1.pack === "ts-web" ? { discover: "next-app-router", trace: "ts-imports", aliases } : { aliases },
    browser: { auth: v1.auth, viewports: v1.viewports, ignoreConsole: v1.ignoreConsole },
    concurrency: v1.concurrency,
    retries: v1.retries,
    rules: { ...ruleOptions, aliases },
    preset: v1.pack === "ts-web" ? "ts-web-poteto" : undefined,
    agent: v1.agent,
    worktree: v1.worktree,
  };
}

export function repoRoot(cwd = process.cwd()): string {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" }).trim();
  } catch {
    throw new Error(`not inside a git repository: ${cwd}`);
  }
}

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  renameSync(tmp, file);
}

export function loadConfig(root: string): ForgeConfig {
  const file = configFile(root);
  const config = withOwnerSettings(upgradeConfig(readForgeJson(file)), root, process.env.FORGE_OWNER_ROOT, process.env.FORGE_TASK_KIND);
  checkServices(config.dev);
  checkChecks(config);
  return withPortOverride(config, process.env.FORGE_DEV_PORT);
}

/** The repo's forge.json, or the one sentence a person can act on. */
export function configFile(root: string): string {
  const file = join(root, "forge.json");
  if (!existsSync(file)) throw new Error(`no forge.json in ${root}: run \`forge init\` first`);
  return file;
}

/** forge.json is hand-edited, so bad JSON is a normal mistake: name the file instead of a stack trace. */
export function readForgeJson(file: string): Record<string, unknown> {
  try {
    return readJson<Record<string, unknown>>(file);
  } catch (err) {
    throw new Error(`forge.json is not valid JSON (${file}): ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function withOwnerSettings(config: ForgeConfig, root: string, ownerRoot: string | undefined, taskKind: string | undefined): ForgeConfig {
  if (!ownerRoot || resolve(ownerRoot) === resolve(root)) return config;
  const file = join(ownerRoot, "forge.json");
  if (!existsSync(file)) return config;
  const owner = upgradeConfig(readJson<Record<string, unknown>>(file));
  if (taskKind === "setup" && !owner.checks.length) return config;
  // What forge's own verification runs and types (dev server, sign-in variables, feature tracing) is the owner's too.
  // A setup-fix run (plumbing) is the one that tries its own dev, against the owner's bar.
  return { ...config, checks: owner.checks, verifiers: owner.verifiers, method: owner.method, dev: taskKind === "plumbing" ? config.dev : owner.dev, browser: owner.browser, features: owner.features, retries: owner.retries };
}

export function withPortOverride(config: ForgeConfig, port: string | undefined): ForgeConfig {
  if (!port || !/^\d+$/.test(port) || !config.dev) return config;
  const url = new URL(config.dev.url);
  const old = url.port || (url.protocol === "https:" ? "443" : "80");
  url.port = port;
  return { ...config, dev: { ...config.dev, url: url.href.replace(/\/$/, ""), command: config.dev.command.replace(new RegExp(`\\b${old}\\b`, "g"), port) } };
}

/** In a task checkout the owner's features.json (main checkout) is the authority: a worker cannot skip, narrow or remove
 *  an owner feature; it may add new ones whose path and gotos stay on the dev server. */
export function loadFeatures(root: string, ownerRoot = process.env.FORGE_OWNER_ROOT): Feature[] {
  const read = (dir: string) => (existsSync(join(dir, "features.json")) ? readJson<{ features: Feature[] }>(join(dir, "features.json")).features : null);
  const own = read(root);
  const owner = ownerRoot && resolve(ownerRoot) !== resolve(root) ? read(ownerRoot) : null;
  if (!owner) {
    if (!own) throw new Error(`no features.json in ${root}: run \`forge discover\``);
    return own;
  }
  const ids = new Set(owner.map((f) => f.id));
  const added = (own ?? []).filter((f) => !ids.has(f.id) && (f.path == null || onDevServer(f.path)) && (f.steps ?? []).every((s) => !("goto" in s) || onDevServer(s.goto)));
  return [...owner, ...added];
}

export function loadDotenv(root: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of [".env", ".env.local"]) {
    const file = join(root, name);
    if (existsSync(file)) Object.assign(env, parseEnv(readFileSync(file, "utf8")));
  }
  return env;
}

export const forgeHome = () => process.env.FORGE_HOME ?? join(homedir(), ".forge");
const registryFile = () => join(forgeHome(), "repos.json");

export function listRepos(): string[] {
  return existsSync(registryFile()) ? readJson<{ repos: string[] }>(registryFile()).repos : [];
}

export function registerRepo(root: string): void {
  if (process.env.FORGE_RUNS_ROOT || root.includes("/.forge/worktrees/")) return;
  const repos = listRepos();
  if (!repos.includes(root)) writeJson(registryFile(), { repos: [...repos, root] });
}
