import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Feature, ForgeConfig } from "../../src/config.ts";

export const name = "ts-web";
export const rulesDir = new URL("./rules/", import.meta.url).pathname;
export const skillFile = new URL("./skill/SKILL.md", import.meta.url).pathname;

export function appDir(root: string): string | null {
  for (const dir of ["src/app", "app"]) if (existsSync(join(root, dir))) return dir;
  return null;
}

function pageDirs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^page\.(tsx|ts|jsx|js|mdx)$/.test(entry.name)) out.push(dir);
    if (entry.isDirectory() && !entry.name.startsWith("_") && !entry.name.startsWith("@")) out.push(...pageDirs(join(dir, entry.name)));
  }
  return out;
}

export function discover(root: string, authGroups: string[]): Feature[] {
  const app = appDir(root);
  if (!app) return [];
  return pageDirs(join(root, app))
    .map((dir) => {
      const segments = relative(join(root, app), dir).split("/").filter(Boolean);
      const groups = segments.filter((s) => /^\(.*\)$/.test(s));
      const routeSegments = segments.filter((s) => !/^\(.*\)$/.test(s));
      const path = "/" + routeSegments.join("/");
      const dynamic = routeSegments.some((s) => s.startsWith("["));
      const id = routeSegments.length ? routeSegments.join("-").replace(/[[\].]/g, "") : "home";
      const feature: Feature = {
        id: groups.length && !routeSegments.length ? `${id}-${groups[0].slice(1, -1)}` : id,
        path: dynamic ? null : path,
        auth: groups.some((g) => authGroups.includes(g)),
        source: relative(root, dir),
        steps: [],
      };
      if (dynamic) feature.skip = `dynamic route ${path}: set "path" to a real example`;
      return feature;
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function defaultConfig(root: string): ForgeConfig {
  const pkg = existsSync(join(root, "package.json")) ? JSON.parse(readFileSync(join(root, "package.json"), "utf8")) : {};
  const devScript: string = pkg.scripts?.dev ?? "";
  const port = devScript.match(/-p\s*(\d+)|--port[= ](\d+)/)?.slice(1).find(Boolean) ?? "3000";
  const src = existsSync(join(root, "src")) ? "src" : ".";
  const serverOnly = ["db", "lib/server", "server"].map((d) => `${src}/${d}`).filter((d) => existsSync(join(root, d))).map((d) => `${d}/**`);
  return {
    pack: name,
    dev: { command: "npm run dev", url: `http://localhost:${port}` },
    typecheck: pkg.scripts?.typecheck ? "npm run typecheck" : "npx tsc --noEmit",
    lint: { paths: [src] },
    rules: { aliases: { "@/": `${src}/` }, serverOnly, effectsAllowed: [], timersAllowed: [], commentsAllowed: [] },
    auth: { loginPath: "/login", emailEnv: "TEST_USER_EMAIL", passwordEnv: "TEST_USER_PASSWORD" },
    viewports: ["desktop"],
    ignoreConsole: [],
  };
}

export function oxlintConfig() {
  return {
    $schema: "./node_modules/oxlint/configuration_schema.json",
    jsPlugins: ["./.forge/rules/index.mjs"],
    rules: {
      "forge/no-comments": "error",
      "forge/no-use-effect": "error",
      "forge/no-raw-timers": "error",
      "forge/client-server-boundary": "error",
    },
    ignorePatterns: [".next/**", "node_modules/**", ".forge/**"],
  };
}
