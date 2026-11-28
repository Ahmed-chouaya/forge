import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob, relative } from "node:path";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";
import type { Feature, ForgeConfig } from "./config.ts";

/** A feature path or `goto` resolved on the dev server; anything that leaves its origin (file:, another port or host) throws. */
export function devUrl(path: string, base: string): string {
  const url = new URL(path, base);
  if (url.origin !== new URL(base).origin) throw new Error(`refused ${path}: not on the dev server (${new URL(base).origin})`);
  return url.href;
}

export function onDevServer(path: string): boolean {
  try {
    devUrl(path, "http://dev.invalid");
    return true;
  } catch {
    return false;
  }
}

// This machine, the private ranges and link-local: what the fence keeps agents from, kept from forge's own browser too.
const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) PRIVATE.addSubnet(net, bits, "ipv6");
const LOOPBACK = new BlockList();
LOOPBACK.addSubnet("127.0.0.0", 8, "ipv4");
LOOPBACK.addAddress("::1", "ipv6");

const bare = (host: string) => host.replace(/^\[|\]$/g, "").replace(/^::ffff:(?=\d+\.)/i, "");
const inList = (ip: string, list: BlockList) => (isIP(bare(ip)) === 4 ? list.check(bare(ip), "ipv4") : list.check(bare(ip), "ipv6"));
const named = (host: string) => (host === "localhost" || host.endsWith(".localhost") ? "127.0.0.1" : null);

/** `hostname` of a URL is this machine's loopback (localhost, 127.x, [::1]). */
export const isLoopbackHost = (host: string) => Boolean(named(host)) || (isIP(bare(host)) > 0 && inList(host, LOOPBACK));

type Lookup = (host: string) => Promise<{ address: string }[]>;

/** Why forge's verifier browser must not make this request, or null. Allowed: the dev server's origin, loopback ports the
 *  owner allowed (App settings, as for the fence), the public internet, and data:, blob:, about:. */
export async function requestRefusal(raw: string, policy: { origin: string; ports: number[] }, resolve: Lookup = (h) => lookup(h, { all: true })): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return `unreadable URL ${raw.slice(0, 100)}`;
  }
  if (["data:", "blob:", "about:"].includes(url.protocol)) return null;
  if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return `${url.protocol} is not the dev server`;
  const http = new URL(url.href.replace(/^ws/, "http"));
  if (http.origin === policy.origin) return null;
  const host = bare(url.hostname);
  const port = Number(http.port || (http.protocol === "https:" ? 443 : 80));
  const addresses = named(host) ? ["127.0.0.1"] : isIP(host) ? [host] : await resolve(host).then((a) => a.map((x) => x.address), () => []);
  if (!addresses.length) return `${host} does not resolve`;
  const why = addresses.map((a) => addressRefusal(a, port, { dev: [], devPort: -1, ports: policy.ports })).find(Boolean);
  return why ? `${url.host} is ${why}` : null;
}

/** Why forge's verifier browser must not connect to this address and port, or null: the dev server's own addresses on its
 *  port, loopback ports the owner allowed, and the public internet are fine; this machine and private networks are not. */
export function addressRefusal(address: string, port: number, policy: { dev: string[]; devPort: number; ports: number[] }): string | null {
  const a = bare(address);
  if (port === policy.devPort && policy.dev.map(bare).includes(a)) return null;
  if (inList(a, LOOPBACK) && policy.ports.includes(port)) return null;
  const own = new Set(Object.values(networkInterfaces()).flatMap((n) => (n ?? []).map((x) => x.address)));
  return inList(a, PRIVATE) || own.has(a) ? `this machine or a private network (${a})` : null;
}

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
