import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { parseEnv } from "node:util";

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
  skip?: string;
  steps?: Step[];
};

export type ForgeConfig = {
  pack: string;
  dev: { command: string; url: string };
  typecheck?: string;
  lint: { paths: string[] };
  rules: {
    aliases?: Record<string, string>;
    serverOnly?: string[];
    effectsAllowed?: string[];
    timersAllowed?: string[];
    commentsAllowed?: string[];
  };
  auth?: { loginPath: string; emailEnv: string; passwordEnv: string };
  viewports?: ("desktop" | "phone")[];
  concurrency?: number;
  retries?: number;
  ignoreConsole?: string[];
};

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
  const file = join(root, "forge.json");
  if (!existsSync(file)) throw new Error(`no forge.json in ${root}: run \`forge init\` first`);
  return withPortOverride(readJson<ForgeConfig>(file), process.env.FORGE_DEV_PORT);
}

export function withPortOverride(config: ForgeConfig, port: string | undefined): ForgeConfig {
  if (!port || !/^\d+$/.test(port)) return config;
  const url = new URL(config.dev.url);
  const old = url.port || (url.protocol === "https:" ? "443" : "80");
  url.port = port;
  return { ...config, dev: { url: url.href.replace(/\/$/, ""), command: config.dev.command.replace(new RegExp(`\\b${old}\\b`, "g"), port) } };
}

export function loadFeatures(root: string): Feature[] {
  const file = join(root, "features.json");
  if (!existsSync(file)) throw new Error(`no features.json in ${root}: run \`forge discover\``);
  return readJson<{ features: Feature[] }>(file).features;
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
  const repos = listRepos();
  if (!repos.includes(root)) writeJson(registryFile(), { repos: [...repos, root] });
}
