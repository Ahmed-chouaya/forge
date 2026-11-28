// Hand-planted mutants: apply one at a time to a copy of forge, run node --test test/*.test.ts, restore.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const repo = process.argv[2];
const M = [
  ["src/features.ts", "requestRefusal: file: treated like data:", `["data:", "blob:", "about:"].includes(url.protocol)`, `["data:", "blob:", "about:", "file:"].includes(url.protocol)`],
  ["src/features.ts", "requestRefusal: dev origin matched by host only (any port)", `if (http.origin === policy.origin) return null;`, `if (http.hostname === new URL(policy.origin).hostname) return null;`],
  ["src/features.ts", "requestRefusal: ws: not mapped to http: before the origin check", `new URL(url.href.replace(/^ws/, "http"))`, `new URL(url.href)`],
  ["src/features.ts", "requestRefusal: localhost names treated as public", `named(host) ? ["127.0.0.1"]`, `named(host) ? ["93.184.215.14"]`],
  ["src/features.ts", "requestRefusal: a host that does not resolve is allowed", "if (!addresses.length) return `${host} does not resolve`;", "if (!addresses.length) return null;"],
  ["src/features.ts", "requestRefusal: only the first resolved address is checked", `const why = addresses.map((a) => addressRefusal(a, port, { dev: [], devPort: -1, ports: policy.ports })).find(Boolean);`, `const why = addressRefusal(addresses[0], port, { dev: [], devPort: -1, ports: policy.ports });`],
  ["src/features.ts", "addressRefusal: dev port OR dev address (not both)", `if (port === policy.devPort && policy.dev.map(bare).includes(a)) return null;`, `if (port === policy.devPort || policy.dev.map(bare).includes(a)) return null;`],
  ["src/features.ts", "addressRefusal: an allowed port is open on any address (not just loopback)", `if (inList(a, LOOPBACK) && policy.ports.includes(port)) return null;`, `if (policy.ports.includes(port)) return null;`],
  ["src/features.ts", "addressRefusal: this machine's own (public) addresses not refused", `inList(a, PRIVATE) || own.has(a) ?`, `inList(a, PRIVATE) ?`],
  ["src/features.ts", "bare: IPv4-mapped IPv6 prefix not stripped", `.replace(/^::ffff:(?=\\d+\\.)/i, "")`, ``],
  ["src/features.ts", "PRIVATE: carrier-grade NAT 100.64/10 dropped", `["100.64.0.0", 10], `, ``],
  ["src/features.ts", "PRIVATE: link-local 169.254/16 dropped", `["169.254.0.0", 16], `, ``],
  ["src/features.ts", "named: *.localhost not treated as loopback", `host === "localhost" || host.endsWith(".localhost")`, `host === "localhost"`],
  ["src/fence.ts", "egressProxy: a host that does not resolve passes the check", "const why = addresses.length ? addresses.map((a) => refusal(a, port)).find(Boolean) : `${host} does not resolve`;", "const why = addresses.length ? addresses.map((a) => refusal(a, port)).find(Boolean) : null;"],
  ["src/fence.ts", "egressProxy: only the first resolved address is checked", "addresses.map((a) => refusal(a, port)).find(Boolean)", "refusal(addresses[0]!, port)"],
  ["src/fence.ts", "egressProxy: connects by name (resolved again) instead of the checked address", "return addresses[0]!;", "return h;"],
  ["src/fence.ts", "egressProxy: proxy-authorization and hop headers forwarded upstream", "const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !HOP.includes(k)));", "const headers = req.headers;"],
  ["src/config.ts", "withOwnerSettings: a setup task keeps its own settings even when the owner has checks", `if (taskKind === "setup" && !owner.checks.length) return config;`, `if (taskKind === "setup") return config;`],
  ["src/config.ts", "withOwnerSettings: the worker's browser sign-in config kept", `browser: owner.browser, `, ``],
  ["src/config.ts", "withOwnerSettings: the worker's method kept", `method: owner.method, `, ``],
];
const only = process.argv[3] ? process.argv[3].split(",").map(Number) : null;
const out = [];
for (const [i, [file, what, from, to]] of M.entries()) {
  if (only && !only.includes(i + 1)) continue;
  const path = `${repo}/${file}`;
  const orig = readFileSync(path, "utf8");
  if (orig.split(from).length !== 2) throw new Error(`mutant ${i + 1}: search text not found exactly once`);
  writeFileSync(path, orig.replace(from, () => to));
  const r = spawnSync("node", ["--test", "test/*.test.ts"], { cwd: repo, encoding: "utf8", shell: false, timeout: 120000, env: { ...process.env } , argv0: "node"});
  writeFileSync(path, orig);
  const fails = (r.stdout.match(/^✖ .*/gm) ?? []).filter((l) => !l.startsWith("✖ failing tests")).slice(0, 3);
  const line = `${String(i + 1).padStart(2)} ${r.status === 0 ? "SURVIVED" : "caught  "} ${file}: ${what}${fails.length ? `\n     by: ${fails.join(" | ")}` : ""}`;
  console.log(line);
  out.push(line);
}
