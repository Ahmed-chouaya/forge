import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { egressProxy } from "./fence.ts";
import { addressRefusal } from "./features.ts";

type Fence = {
  overlay: string[]; read: string[]; write: string[]; mask: string[]; lock: string[]; unlock: string[];
  agent: boolean; opencode: string | null; host_ports: number[]; inbound_port: number | null;
};
type Request = { program: string; args: string[]; vars: [string, string][]; cwd: string; fence: Fence; engine: string; forge: string; test: boolean };
const root = fileURLToPath(new URL("../", import.meta.url));
const windows = process.platform === "win32";
const windowsBackend = "./windows/process.ts";
const canonical = (p: string) => realpathSync.native(p);
const inside = (dir: string, path: string) => {
  const part = relative(dir, path);
  return !isAbsolute(part) && part !== ".." && !part.startsWith(".." + sep);
};
const services = [4545, 4547, Number(process.env.FORGE_APP_PORT)];
function port(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 65535 || services.includes(n)) throw new Error("invalid local port");
  return n;
}

export function seatbelt(f: Fence, proxy: number) {
  const paths = (list: string[]) => list.map(p => {
    if (!isAbsolute(p) || /[\x00-\x1f]/.test(p)) throw new Error("invalid sandbox path");
    return "(subpath " + JSON.stringify(p) + ")";
  }).join(" ");
  const rule = (op: string, list: string[]) => list.length ? "(" + op + " " + paths(list) + ")" : "";
  return [
    "(version 1)", "(deny default)", "(import \"system.sb\")",
    "(allow process-exec process-fork sysctl-read file-read-metadata)",
    "(allow signal (target self))",
    "(allow file-read* (subpath \"/System\") (subpath \"/usr\") (subpath \"/bin\") (subpath \"/sbin\") (subpath \"/Library/Apple\") (subpath \"/private/etc\") (subpath \"/opt/homebrew\") (literal \"/dev/random\") (literal \"/dev/urandom\"))",
    "(allow file-read* file-write* (literal \"/dev/null\") (literal \"/dev/zero\"))",
    rule("allow file-read*", f.read), rule("allow file-read* file-write*", f.write),
    rule("deny file-write*", f.lock), rule("allow file-write*", f.unlock),
    rule("deny file-read* file-write*", f.mask),
    "(deny network*)",
    ...[proxy, ...f.host_ports].map(p => '(allow network-outbound (remote tcp "localhost:' + port(p) + '"))'),
    ...(f.inbound_port ? ['(allow network-bind network-inbound (local tcp "localhost:' + port(f.inbound_port) + '"))'] : []),
  ].join("\n");
}

function tool(name: string) {
  if (isAbsolute(name)) return canonical(name);
  if (windows && name === "sh") return canonical(join(process.env.SystemRoot!, "System32/cmd.exe"));
  if (!/^[\w.-]+$/.test(name)) throw new Error("invalid tool name");
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter(p => isAbsolute(p))) {
    const exe = join(dir, windows ? name + ".exe" : name);
    if (existsSync(exe)) return canonical(exe);
  }
  throw new Error("Missing native tool " + name);
}

async function execute(req: Request, home: string, proxy: string) {
  const f = req.fence;
  const cwd = canonical(req.cwd);
  const privateRoots = [homedir(), req.forge].map(canonical);
  function checkGrant(p: string) {
    if (privateRoots.some(root => inside(p, root))) throw new Error("sandbox grant would expose private data");
  }
  checkGrant(cwd);
  const vars = Object.fromEntries(req.vars);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(vars)) {
    if (/^(?:FORGE_(?!HOME$|WRAP$)|GIT_|CLAUDE_CONFIG_DIR$|CLAUDE_SECURESTORAGE_CONFIG_DIR$|PORT$|NODE_ENV$|CI$)/.test(key) ||
        (f.agent && !f.opencode && /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|CLAUDE_CODE_OAUTH_TOKEN|OPENAI_API_KEY|OPENAI_BASE_URL)$/.test(key))) env[key] = value;
  }
  let work = cwd;
  const masks = f.mask.filter(existsSync).map(canonical);
  if (f.overlay.length) {
    if (f.overlay.length !== 1 || canonical(f.overlay[0]) !== cwd || inside(cwd, home)) throw new Error("unsafe overlay root");
    work = join(home, "project");
    cpSync(cwd, work, { recursive: true, verbatimSymlinks: true, filter: p => !masks.includes(p) });
    for (const key of ["FORGE_RUNS_ROOT", "FORGE_WORKTREE"]) if (env[key] === req.cwd) env[key] = work;
  }
  const resolveTool = (v: string) => f.opencode && v === "/tmp/forge-opencode" ? canonical(f.opencode) : v;
  let program = tool(resolveTool(req.program === "/bin/sh" && windows ? "sh" : req.program));
  let args = req.args.map(resolveTool);
  if (windows && req.program === "/bin/sh" && f.opencode) {
    // The Unix login script uses exec. Keep the key path and prompt out of the Windows shell.
    if (args[0] !== "-ec" || args[2] !== canonical(f.opencode)) throw new Error("unknown OpenCode login command");
    program = process.execPath;
    const script = [
      "const run = require('node:child_process').spawnSync;",
      "const [bin, ...args] = process.argv.slice(1);",
      "if (run(bin, ['auth','import','--standalone',process.env.FORGE_OC_KEY], {stdio:'ignore'}).status !== 0) process.exit(1);",
      "process.exit(run(bin, args, {stdio:'inherit'}).status ?? 1);"
    ].join("");
    args = ["-e", script, ...args.slice(2)];
  }
  const paths = [dirname(process.execPath), dirname(program), dirname(tool("git")), dirname(tool("sh"))];
  const reads = [...f.read, req.engine, process.execPath, program, ...["bin", "src", "node_modules", "package.json"].map(p => join(root, p))];
  if (req.test) reads.push(join(root, "test/e2e"));
  if (f.opencode) reads.push(f.opencode);
  if (windows) {
    reads.push(resolve(dirname(tool("git")), ".."), dirname(process.execPath));
    Object.assign(env, { SYSTEMROOT: process.env.SystemRoot, USERPROFILE: home, LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: home,
      SystemDrive: process.env.SystemDrive, WINDIR: process.env.WINDIR,
      PATHEXT: process.env.PATHEXT, COMSPEC: tool("sh") });
  } else paths.push("/usr/bin", "/bin", "/usr/sbin", "/sbin", "/opt/homebrew/bin", "/usr/local/bin");
  if (f.agent) {
    env.FORGE_LOCK_HELPER = req.engine;
    if (f.opencode) {
      if (!vars.OPENCODE_CONFIG || !f.read.includes(vars.OPENCODE_CONFIG)) throw new Error("missing OpenCode policy");
      Object.assign(env, { OPENCODE_CONFIG: vars.OPENCODE_CONFIG, OPENCODE_DISABLE_PROJECT_CONFIG: "1", OPENCODE_DISABLE_AUTOUPDATE: "1" });
    }
  }
  Object.assign(env, { PATH: [...new Set(paths)].join(delimiter), HOME: home, TMPDIR: home, TEMP: home, TMP: home,
    LANG: "en_US.UTF-8", TERM: "dumb", HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy,
    NO_PROXY: windows ? "" : "localhost,127.0.0.1,::1", NODE_USE_ENV_PROXY: "1" });
  f.read = [...new Set(reads.filter(existsSync).map(canonical))];
  f.write = [...new Set([home, ...f.write.map(canonical)])];
  f.lock = f.lock.filter(existsSync).map(canonical);
  f.unlock = f.unlock.filter(existsSync).map(canonical);
  f.mask = masks;
  for (const p of [...f.read, ...f.write]) {
    checkGrant(p);
  }
  const proxyPort = port(Number(new URL(proxy).port));
  if (f.inbound_port !== null) port(f.inbound_port);
  if (windows) {
    const { run } = await import(windowsBackend);
    return run(program, args, work, env, f);
  }
  const profile = seatbelt(f, proxyPort);
  return new Promise<number>((done, fail) => {
    const child = spawn("/usr/bin/sandbox-exec", ["-p", profile, program, ...args], { env, cwd: work, detached: true, stdio: ["ignore", "inherit", "inherit"] });
    const stop = () => {
      if (!child.pid) return;
      try { process.kill(-child.pid, "SIGKILL"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") fail(error); }
    };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
    if (process.env.FORGE_PARENT_PIPE) process.stdin.once("end", stop).resume();
    child.on("error", fail);
    child.on("exit", code => { stop(); done(code ?? 1); });
  });
}

async function main(input: string) {
  if (input === "--probe") {
    if (windows) return (await import(windowsBackend)).probe();
    if (process.platform !== "darwin" || !existsSync("/usr/bin/sandbox-exec")) throw new Error("Seatbelt is unavailable");
    return 0;
  }
  let request: Request;
  try { request = JSON.parse(readFileSync(input, "utf8")); } finally { unlinkSync(input); }
  const home = canonical(mkdtempSync(join(tmpdir(), "forge-native-")));
  const ports = request.fence.host_ports.map(port);
  const proxy = await egressProxy((ip, n) => {
    if (windows && ip === "127.0.0.1" && ports.includes(n)) return null;
    return addressRefusal(ip, n, { dev: [], devPort: -1, ports: [] });
  }, () => {});
  try { return await execute(request, home, proxy.url); }
  finally { proxy.close(); rmSync(home, { recursive: true, force: true, maxRetries: 3 }); }
}

if (import.meta.main) main(process.argv[2]).then(code => process.exit(code), err => {
  console.error("Forge native sandbox:", err.message);
  process.exit(97);
});
