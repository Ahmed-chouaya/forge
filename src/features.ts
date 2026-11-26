import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob, relative } from "node:path";
import type { Feature, ForgeConfig } from "./config.ts";

export function nextAppDir(root: string): string | null {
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

export function discoverNextPages(root: string, authGroups: string[]): Feature[] {
  const app = nextAppDir(root);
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
        id: groups.length && !routeSegments.length ? `${id}-${groups[0]!.slice(1, -1)}` : id,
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

export function discover(root: string, config: ForgeConfig): Feature[] {
  if (config.features?.discover === "next-app-router") return discoverNextPages(root, config.features.authGroups ?? ["(app)", "(dashboard)", "(protected)"]);
  return [];
}

const CODE = /\.(tsx?|jsx?|mjs|cjs|css|scss)$/;
const SPECIFIER = /(?:^|[;\s])(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\sfrom\s*)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;
const RESOLVE_SUFFIXES = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
const NEXT_WRAPPERS = /^(layout|template|loading|error|not-found)\.(tsx?|jsx?)$/;

function walk(root: string, dir: string, out: string[]) {
  if (!existsSync(join(root, dir))) return;
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = dir === "." ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith(".")) walk(root, rel, out);
    else if (entry.isFile() && CODE.test(entry.name)) out.push(rel);
  }
}

export function importGraph(root: string, config: ForgeConfig): Map<string, Set<string>> {
  const files: string[] = [];
  walk(root, ".", files);
  const known = new Set(files);
  const aliases = Object.entries(config.features?.aliases ?? {});
  const importers = new Map<string, Set<string>>();
  for (const file of files) {
    if (/\.s?css$/.test(file)) continue;
    for (const m of readFileSync(join(root, file), "utf8").matchAll(SPECIFIER)) {
      const spec = m[1] ?? m[2] ?? m[3]!;
      const alias = aliases.find(([a]) => spec.startsWith(a));
      const base = alias ? alias[1] + spec.slice(alias[0].length) : spec.startsWith(".") ? join(file, "..", spec) : null;
      if (!base) continue;
      const target = RESOLVE_SUFFIXES.map((s) => join(base + s)).find((c) => known.has(c));
      if (target) importers.set(target, (importers.get(target) ?? new Set()).add(file));
    }
  }
  return importers;
}

export function affectedFiles(root: string, config: ForgeConfig, changed: string[]): Set<string> {
  if (config.features?.trace !== "ts-imports") return new Set(changed);
  const importers = importGraph(root, config);
  const seen = new Set(changed);
  const queue = [...changed];
  while (queue.length) {
    for (const importer of importers.get(queue.pop()!) ?? []) {
      if (!seen.has(importer)) {
        seen.add(importer);
        queue.push(importer);
      }
    }
  }
  return seen;
}

export function featureAffected(feature: Feature, files: Set<string>, config?: ForgeConfig): boolean {
  if (feature.paths?.length) return [...files].some((f) => feature.paths!.some((g) => matchesGlob(f, g)));
  if (!feature.source) return false;
  const nextRules = config?.features?.discover === "next-app-router";
  for (const file of files) {
    const dir = file.slice(0, file.lastIndexOf("/"));
    const name = file.slice(file.lastIndexOf("/") + 1);
    if (dir === feature.source) return true;
    if (!nextRules && file.startsWith(feature.source + "/")) return true;
    if (nextRules && NEXT_WRAPPERS.test(name) && feature.source.startsWith(dir + "/")) return true;
  }
  return false;
}
