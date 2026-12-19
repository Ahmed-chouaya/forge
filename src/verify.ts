import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { egressProxy, fencedShell, portOf } from "./fence.ts";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "playwright";
import { createServer, isIP, type AddressInfo } from "node:net";
import { lookup } from "node:dns/promises";
import { fillPorts, forgeHome, loadConfig, loadDotenv, loadFeatures, readJson, withPortOverride, writeJson, type Feature, type ForgeConfig, type Step, type Verifier } from "./config.ts";
import { evidenceDir, gitInfo, newRunId, recordRun } from "./runs.ts";
import { addressRefusal, affectedFiles, devUrl, featureAffected, isLoopbackHost, requestRefusal } from "./features.ts";
import { NoRoom, takeCheckLock } from "./lock.ts";

const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } } as const;
const AUTH_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** How long the dev server and each service get to answer HTTP. */
const START_MS = 180_000;
const forgePorts = () => [4545, 4547, Number(process.env.FORGE_APP_PORT)];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const OFFSCREEN = () => {
  const out: string[] = [];
  const width = document.documentElement.scrollWidth;
  if (width > window.innerWidth + 1) out.push(`page scrolls sideways (${width}px wide)`);
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    const contentRight = r.left + el.scrollWidth;
    const textSpills = getComputedStyle(el).overflowX === "visible" && el.scrollWidth > el.clientWidth + 1 && contentRight > window.innerWidth + 1 && r.right <= window.innerWidth + 1;
    if (textSpills && !el.querySelector("*:not(br):not(span):not(code):not(strong):not(em):not(a)")) {
      const cls = typeof el.className === "string" && el.className ? `.${el.className.split(" ")[0]}` : "";
      out.push(`${el.tagName.toLowerCase()}${cls} (its content spills to ${Math.round(contentRight)}px: long unbreakable text? allow wrapping with overflow-wrap: anywhere)`);
      if (out.length >= 5) break;
      continue;
    }
    if (r.width === 0 || r.height === 0 || r.right <= window.innerWidth + 1) continue;
    let inScroller = false;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const o = getComputedStyle(a).overflowX;
      if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") {
        inScroller = true;
        break;
      }
    }
    const position = getComputedStyle(el).position;
    if (position === "fixed" || (inScroller && (position !== "absolute" || width <= window.innerWidth + 1))) continue;
    const cls = typeof el.className === "string" && el.className ? `.${el.className.split(" ")[0]}` : "";
    out.push(`${el.tagName.toLowerCase()}${cls} (right edge ${Math.round(r.right)}px${inScroller ? ", absolute: escapes its scroll box; give the box position: relative" : ""})`);
    if (out.length >= 5) break;
  }
  return out;
};

async function reachable(url: string): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000), redirect: "manual" });
    return true;
  } catch {
    return false;
  }
}

/** A free port that is none of `avoid` (ports this run gave out but does not hold yet). */
export async function freePortAvoiding(avoid: (number | undefined)[], pick: () => Promise<number> = freePort): Promise<number> {
  let port = await pick();
  while (avoid.includes(port)) port = await pick();
  return port;
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as AddressInfo).port;
      srv.close(() => resolve(port));
    });
  });
}

/** The local ports the owner allowed agents and verified pages to reach (App settings). */
function allowedPorts(): number[] {
  try {
    return (readJson<{ sandboxPorts?: unknown[] }>(join(forgeHome(), "app", "settings.json")).sandboxPorts ?? []).filter((p): p is number => typeof p === "number");
  } catch {
    return [];
  }
}

/** A free port per service for this run: never an allowed port, one of forge's, the dev server's or another service's. */
async function servicePorts(config: ForgeConfig): Promise<Record<string, number>> {
  const ports: Record<string, number> = {};
  const taken = [...allowedPorts(), ...forgePorts(), portOf(config.dev?.url)];
  for (const s of config.dev?.services ?? []) ports[s.name] = await freePortAvoiding([...taken, ...Object.values(ports)]);
  return ports;
}

async function startOn(root: string, dev: { command: string; url: string }, ports: Record<string, number>, onStart?: (child: ChildProcess) => void): Promise<ChildProcess | null> {
  const devPort = portOf(dev.url)!;
  const command = fillPorts(dev.command, { ...ports, dev: devPort });
  console.log(`starting dev server: ${command}`);
  const [program, args] = fencedShell(command, { cwd: root, inbound: devPort, toHost: Object.values(ports) });
  const child = spawn(program, args, { cwd: root, detached: true, stdio: "ignore" });
  onStart?.(child);
  const deadline = Date.now() + START_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return null;
    if (await reachable(dev.url)) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  stopServer(child);
  throw new Error(`dev server not reachable at ${dev.url} after 180s`);
}

export function processesIn(root: string): number[] {
  const pids: number[] = [];
  if (process.platform !== "linux") return [];
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
    try {
      const cwd = readlinkSync(`/proc/${entry}/cwd`);
      if (cwd === root || cwd.startsWith(root + "/")) pids.push(Number(entry));
    } catch {}
  }
  return pids;
}

function stopStaleDevServers(root: string): number {
  let stopped = 0;
  for (const pid of processesIn(root)) {
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
      if (/\bnext(-server)?\b.*\bdev\b|next-server|\bvite\b/.test(cmd)) {
        process.kill(pid, "SIGTERM");
        stopped++;
      }
    } catch {}
  }
  return stopped;
}

export async function ensureServer(root: string, config: ForgeConfig, ports: Record<string, number> = {}, onStart?: (child: ChildProcess) => void): Promise<{ server: ChildProcess | null; config: ForgeConfig }> {
  if (!config.dev) throw new Error("this repository has no dev server in forge.json (dev.command and dev.url)");
  const inAgentWorktree = Boolean(process.env.FORGE_DEV_PORT);
  // A server already answering was started without this run's service ports: with services it is never reused.
  const hasServices = Boolean(config.dev.services?.length);
  const answering = await reachable(config.dev.url);
  if (answering && !inAgentWorktree && !hasServices) return { server: null, config };
  const strangerOnTaskPort = answering && (inAgentWorktree || hasServices);
  // The service ports are given out but not bound yet: a new dev port must not be one of them.
  const newPort = async () => String(await freePortAvoiding(Object.values(ports)));
  let current = strangerOnTaskPort ? withPortOverride(config, await newPort()) : config;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const server = await startOn(root, current.dev!, ports, onStart);
    if (server) return { server, config: current };
    if (!inAgentWorktree) throw new Error("dev server exited before it answered: run its command by hand to see why");
    const stale = stopStaleDevServers(root);
    if (stale) {
      console.log(`stopped ${stale} leftover dev server process(es) in this worktree (only one may run per folder)`);
      await new Promise((r) => setTimeout(r, 1500));
    }
    console.log(`dev server exited early (port ${new URL(current.dev!.url).port} taken?), retrying on a new port`);
    current = withPortOverride(config, await newPort());
  }
  throw new Error("dev server exited early three times: run its command by hand to see why");
}

function stopServer(child: ChildProcess | null) {
  if (child?.pid) {
    try {
      if (process.platform === "win32") execFileSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(-child.pid, "SIGTERM");
    } catch {}
  }
}

type Running = { name: string; port: number; child: ChildProcess; log: string };

const exitOf = (c: ChildProcess) => (c.exitCode !== null ? c.exitCode : c.signalCode);
const tail = (file: string, n = 15) => {
  try {
    return readFileSync(file, "utf8").trimEnd().split("\n").slice(-n).join("\n");
  } catch {
    return "";
  }
};

/** Starts each service of `dev.services` in order on its port, in its own fence (forge's pre-merge check) or beside
 *  the dev server (an agent's run), output in `<dir>/services/<name>.log`, and waits until it answers HTTP. Started
 *  services go into `running` at once, so a stop at any moment reaches them. */
async function startServices(root: string, config: ForgeConfig, ports: Record<string, number>, devPort: number, dir: string, running: Running[]) {
  for (const s of config.dev?.services ?? []) {
    mkdirSync(join(dir, "services"), { recursive: true });
    const log = join(dir, "services", `${s.name}.log`);
    const port = ports[s.name]!;
    const fd = openSync(log, "a");
    const [program, args] = fencedShell(fillPorts(s.command, { ...ports, dev: devPort }), { cwd: root, inbound: port, toHost: [devPort, ...Object.values(ports).filter((p) => p !== port)] });
    console.log(`starting service ${s.name} on port ${port}`);
    const child = spawn(program, args, { cwd: root, detached: true, stdio: ["ignore", fd, fd] });
    closeSync(fd);
    running.push({ name: s.name, port, child, log });
    const deadline = Date.now() + START_MS;
    let answered = false;
    while (!answered && exitOf(child) === null && Date.now() < deadline) {
      answered = await reachable(`http://127.0.0.1:${port}/`);
      if (!answered) await sleep(500);
    }
    if (answered) continue;
    const exit = exitOf(child);
    await stopAll(null, running);
    throw new Error(exit !== null ? `service ${s.name} exited before it answered on port ${port} (exit ${exit}):\n${tail(log)}` : `service ${s.name} did not answer on port ${port} after ${START_MS / 1000} s:\n${tail(log)}`);
  }
}

/** TERM to the dev server's and every service's process group, KILL to any still alive after 5 s. */
async function stopAll(server: ChildProcess | null, running: Running[]) {
  const groups = [server, ...running.map((r) => r.child)].map((c) => c?.pid).filter((p): p is number => Boolean(p));
  const signal = (pid: number, sig: NodeJS.Signals | 0) => {
    try {
      if (process.platform === "win32" && sig) execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(process.platform === "win32" ? pid : -pid, sig);
      return true;
    } catch {
      return false;
    }
  };
  for (const pid of groups) signal(pid, "SIGTERM");
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && groups.some((pid) => signal(pid, 0))) await sleep(100);
  for (const pid of groups) signal(pid, "SIGKILL");
}

/** A browser context for a verified page (forge's browser runs on the host, outside the fence). Every connection goes
 *  through forge's egress proxy, which checks the address it actually connects to (redirects, DNS rebinding, frames,
 *  workers, WebSockets); requestRefusal checks each URL first. What either refuses is returned so the feature fails with
 *  the reason. */
async function guardedContext(browser: Browser, dev: string, options: BrowserContextOptions, runPorts: number[]): Promise<{ context: BrowserContext; refused: string[] }> {
  // The allowed ports plus this run's own service ports; forge's own ports never.
  const policy = { origin: new URL(dev).origin, ports: [...allowedPorts(), ...runPorts].filter((p) => !forgePorts().includes(p)) };
  const refused: string[] = [];
  const note = (what: string, why: string) => void (refused.length < 10 && refused.push(`${what.slice(0, 120)} (${why})`));
  const check = async (url: string) => {
    const why = await requestRefusal(url, policy);
    if (why) note(url, why);
    return why;
  };
  const host = new URL(dev).hostname.replace(/^\[|\]$/g, "");
  const devAddresses = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  const egress = await egressProxy((address, port) => addressRefusal(address, port, { dev: devAddresses, devPort: portOf(dev)!, ports: policy.ports }), note);
  // `<-loopback>`: this machine's addresses go through the proxy too (Chromium skips the proxy for them by default).
  const context = await browser.newContext({ ...options, proxy: { server: egress.url, bypass: "<-loopback>" } }).catch((e) => (egress.close(), Promise.reject(e)));
  context.on("close", egress.close);
  await context.route(() => true, async (route) => ((await check(route.request().url())) ? route.abort("blockedbyclient") : route.continue()));
  await context.routeWebSocket(() => true, async (ws) => ((await check(ws.url())) ? ws.close() : ws.connectToServer()));
  return { context, refused };
}

async function authState(root: string, config: ForgeConfig, browser: Browser, runPorts: number[]): Promise<string> {
  const file = join(root, ".forge", "auth", "state.json");
  const ownerRoot = process.env.FORGE_OWNER_ROOT;
  const taskCheckout = Boolean(ownerRoot) && resolve(ownerRoot!) !== resolve(root);
  // A worker's commit must not point the saved login somewhere else (read another login, overwrite a file).
  if (taskCheckout && [".forge", ".forge/auth", ".forge/auth/state.json"].some((p) => lstatSync(join(root, p), { throwIfNoEntry: false })?.isSymbolicLink())) throw new Error("refused: .forge/auth in this checkout is a symlink");
  // With services every run has a fresh backend: a saved login belongs to another one's data, so sign in again.
  if (!config.dev?.services?.length && existsSync(file) && Date.now() - statSync(file).mtimeMs < AUTH_MAX_AGE_MS) return file;
  const auth = config.browser?.auth;
  if (!auth || !config.dev) throw new Error("a feature needs sign-in but forge.json has no browser.auth section or dev server");
  // In a task checkout test logins come only from the owner's env files: never from forge's own environment.
  const env = taskCheckout ? loadDotenv(ownerRoot!) : { ...loadDotenv(root), ...process.env };
  const email = env[auth.emailEnv];
  const password = env[auth.passwordEnv];
  if (!email || !password) throw new Error(`set ${auth.emailEnv} and ${auth.passwordEnv} (env or .env.local) for signed-in features`);
  const { context } = await guardedContext(browser, config.dev.url, { serviceWorkers: "block" }, runPorts);
  const page = await context.newPage();
  await page.goto(devUrl(auth.loginPath, config.dev.url), { timeout: 120_000 });
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('input[type="password"]').first().press("Enter");
  await page.waitForURL((url) => !url.pathname.startsWith(auth.loginPath), { timeout: 60_000 });
  mkdirSync(join(root, ".forge", "auth"), { recursive: true });
  await context.storageState({ path: file });
  await context.close();
  return file;
}

async function runStep(page: Page, step: Step, base: string) {
  if ("goto" in step) await page.goto(devUrl(step.goto, base));
  else if ("click" in step) await page.locator(step.click).first().click();
  else if ("fill" in step) await page.locator(step.fill.selector).first().fill(step.fill.value);
  else if ("expectText" in step) await page.getByText(step.expectText).first().waitFor({ timeout: 10_000 });
  else if ("expectVisible" in step) await page.locator(step.expectVisible).first().waitFor({ state: "visible", timeout: 10_000 });
  else if ("press" in step) await page.locator(step.press.selector).first().press(step.press.key);
  else if ("expectUrl" in step) await page.waitForURL(new RegExp(step.expectUrl), { timeout: 30_000 });
  else if ("wait" in step) await page.waitForTimeout(step.wait);
}

export type FeatureResult = {
  id: string;
  viewport: string;
  ok: boolean;
  status: number | null;
  finalUrl: string;
  ms: number;
  problems: string[];
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  warnings: string[];
  flaky?: boolean;
  verifier: string;
  evidence: string[];
  screenshot: string | null;
  video: string | null;
};

async function verifyFeature(browser: Browser, feature: Feature, viewport: keyof typeof VIEWPORTS, config: ForgeConfig, dir: string, storageState: string | undefined, runPorts: number[]): Promise<FeatureResult> {
  const started = Date.now();
  const outDir = join(dir, `${feature.id}--${viewport}`);
  mkdirSync(outDir, { recursive: true });
  if (!config.dev) throw new Error("the browser verifier needs a dev server in forge.json");
  const dev = config.dev;
  const { context, refused } = await guardedContext(browser, dev.url, { viewport: VIEWPORTS[viewport], storageState, recordVideo: { dir: outDir, size: VIEWPORTS[viewport] }, serviceWorkers: "block" }, runPorts);
  const page = await context.newPage();
  const loginPath = config.browser?.auth?.loginPath;
  const ignore = (config.browser?.ignoreConsole ?? []).map((p) => new RegExp(p));
  const origin = new URL(dev.url).origin;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  const warnings: string[] = [];
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const where = msg.location().url;
    const resource = msg.text().startsWith("Failed to load resource");
    const text = (resource && where ? `${msg.text()} ${where}` : msg.text()).slice(0, 500);
    if (ignore.some((re) => re.test(text))) return;
    if (resource && where && !where.startsWith(origin)) warnings.push(`third-party: ${text}`);
    else consoleErrors.push(text);
  });
  page.on("pageerror", (err) => pageErrors.push(String(err.stack ?? err).slice(0, 1000)));
  page.on("response", (res) => {
    if (res.status() >= 500 && res.url().startsWith(origin)) failedRequests.push(`${res.status()} ${res.url()}`);
  });
  let status: number | null = null;
  try {
    const res = await page.goto(devUrl(feature.path!, dev.url), { timeout: 120_000, waitUntil: "load" });
    status = res?.status() ?? null;
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    if (status !== null && status >= 400) problems.push(`HTTP ${status}`);
    if (feature.auth && loginPath && new URL(page.url()).pathname.startsWith(loginPath)) problems.push("redirected to login: the signed-in session did not work");
    for (const step of feature.steps ?? []) {
      try {
        await runStep(page, step, dev.url);
      } catch (err) {
        problems.push(`step ${JSON.stringify(step)} failed: ${String(err).split("\n")[0]}`);
        break;
      }
    }
  } catch (err) {
    problems.push(`navigation failed: ${String(err).split("\n")[0]}`);
  }
  if (viewport === "phone") {
    const offscreen = await page.evaluate(OFFSCREEN).catch(() => [] as string[]);
    if (offscreen.length) problems.push(`phone layout overflows: ${offscreen.join(", ")}`);
  }
  const screenshot = join(outDir, "screenshot.png");
  await page.screenshot({ path: screenshot, fullPage: true }).catch(() => problems.push("screenshot failed"));
  const finalUrl = page.url();
  const videoPath = await page.video()?.path();
  await context.close();
  let video: string | null = null;
  if (videoPath && existsSync(videoPath)) {
    video = join(outDir, "video.webm");
    renameSync(videoPath, video);
  }
  if (refused.length) problems.push(`forge blocked requests that leave the dev server for this machine or a private network: ${refused.join(", ")}. Allow a local port in App settings if the app needs it.`);
  if (pageErrors.length) problems.push(`${pageErrors.length} uncaught error(s)`);
  if (consoleErrors.length) problems.push(`${consoleErrors.length} console error(s)`);
  if (failedRequests.length) problems.push(`${failedRequests.length} server error response(s)`);
  const evidence = ["screenshot.png", ...(video ? ["video.webm"] : [])].filter((f) => existsSync(join(outDir, f)));
  return { id: feature.id, viewport, verifier: "browser", ok: problems.length === 0, status, finalUrl, ms: Date.now() - started, problems, warnings, consoleErrors, pageErrors, failedRequests, evidence, screenshot: evidence.includes("screenshot.png") ? "screenshot.png" : null, video: video ? "video.webm" : null };
}

const EVIDENCE = /\.(png|jpe?g|gif|webp|webm|mp4|txt|log|json|cast|md|csv)$/i;

async function verifyWithCommand(root: string, feature: Feature, verifier: Extract<Verifier, { kind: "command" }>, config: ForgeConfig, dir: string, runPorts: number[] = []): Promise<FeatureResult> {
  const started = Date.now();
  const outDir = join(dir, `${feature.id}--${verifier.name}`);
  mkdirSync(outDir, { recursive: true });
  const env = { ...process.env, FORGE_FEATURE_ID: feature.id, FORGE_FEATURE: JSON.stringify(feature), FORGE_EVIDENCE_DIR: outDir, FORGE_DEV_URL: config.dev?.url ?? "" };
  const res = await new Promise<{ code: number | null; output: string }>((resolve) => {
    const [program, args] = fencedShell(verifier.command, { cwd: root, evidence: outDir, toHost: [portOf(config.dev?.url), ...runPorts] });
    const child = spawn(program, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("close", (code) => resolve({ code, output }));
  });
  writeFileSync(join(outDir, "output.log"), res.output);
  const evidence = readdirSync(outDir).filter((f) => EVIDENCE.test(f) && f !== "output.log");
  const problems: string[] = [];
  if (res.code !== 0) problems.push(`${verifier.name} exited with ${res.code}: ${res.output.trim().split("\n").slice(-3).join(" | ").slice(0, 400)}`);
  if (config.method.requireEvidence && evidence.length === 0) problems.push(`${verifier.name} saved no evidence to $FORGE_EVIDENCE_DIR (video, screenshots, recordings, request/response logs)`);
  return { id: feature.id, viewport: verifier.name, verifier: verifier.name, ok: problems.length === 0, status: res.code, finalUrl: "", ms: Date.now() - started, problems, warnings: [], consoleErrors: [], pageErrors: [], failedRequests: [], evidence: [...evidence, "output.log"], screenshot: evidence.find((f) => /\.(png|jpe?g|webp|gif)$/i.test(f)) ?? null, video: evidence.find((f) => /\.(webm|mp4)$/i.test(f)) ?? null };
}

export function verifierFor(feature: Feature, config: ForgeConfig): Verifier | null {
  if (feature.verifier) return config.verifiers.find((v) => v.name === feature.verifier) ?? null;
  return config.verifiers[0] ?? null;
}

export function changedFiles(root: string, base: string): string[] {
  const out = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { cwd: root, encoding: "utf8" });
  const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).split("\n").map((l) => l.slice(3).trim());
  return [...new Set([...out.split("\n"), ...dirty].filter(Boolean))];
}

export function selectFeatures(all: Feature[], ids: string[], affected: ((f: Feature) => boolean) | null, config?: ForgeConfig): Feature[] {
  const runnable = all.filter((f) => !f.skip && (f.path || (config && verifierFor(f, config)?.kind === "command")));
  if (ids.length) {
    const unknown = ids.filter((id) => !all.some((f) => f.id === id));
    if (unknown.length) throw new Error(`unknown feature(s): ${unknown.join(", ")}`);
    return runnable.filter((f) => ids.includes(f.id));
  }
  if (affected) return runnable.filter(affected);
  return runnable;
}

export async function verify(root: string, opts: { ids: string[]; changedBase?: string }) {
  const started = Date.now();
  const configured = loadConfig(root);
  const ownerRoot = process.env.FORGE_OWNER_ROOT;
  // forge's own verification of a worker's commit runs on the host: its dev server must be this machine.
  if (configured.dev && ownerRoot && resolve(ownerRoot) !== resolve(root) && !isLoopbackHost(new URL(configured.dev.url).hostname)) throw new Error(`dev.url ${configured.dev.url} is not a loopback address: a task checkout verifies only a dev server on this machine`);
  let affected: ((f: Feature) => boolean) | null = null;
  if (opts.changedBase) {
    const files = affectedFiles(root, configured, changedFiles(root, opts.changedBase));
    affected = (f) => featureAffected(f, files, configured);
  }
  const features = selectFeatures(loadFeatures(root), opts.ids, affected, configured);
  if (!features.length && affected) return null;
  if (!features.length) throw new Error("no runnable features selected (check features.json)");
  const units = features.flatMap((feature): Unit[] => {
    const verifier = verifierFor(feature, configured);
    if (!verifier) throw new Error(`no verifier for feature ${feature.id}: add one to forge.json "verifiers"`);
    return verifier.kind === "browser" ? (configured.browser?.viewports ?? ["desktop"]).map((viewport) => ({ feature, verifier, viewport: viewport as string })) : [{ feature, verifier, viewport: verifier.name }];
  });
  const id = newRunId("verify");
  const dir = join(evidenceDir(root), id);
  const results: FeatureResult[] = [];
  const order = new Map(units.map((q, i) => [`${q.feature.id}--${q.viewport}`, i]));
  // Units that need no dev server run first, with nothing started and no lock: the heavy part stays short.
  const plain = units.filter((u) => u.verifier.kind === "command" && !u.verifier.server);
  const served = units.filter((u) => !plain.includes(u));
  await runUnits(plain, configured, (u) => verifyWithCommand(root, u.feature, u.verifier as Extract<Verifier, { kind: "command" }>, configured, dir), results);
  const problems: string[] = [];
  if (served.length) {
    const release = await takeCheckLock();
    let server: ChildProcess | null = null;
    let browser: Browser | null = null;
    const running: Running[] = [];
    let cleaned: Promise<void> | null = null;
    const cleanup = () => (cleaned ??= (async () => {
      await browser?.close().catch(() => {});
      await stopAll(server, running);
      release();
    })());
    // shortcut: a SIGKILLed CLI in an agent's fence leaves its services until the agent ends (the fence then takes
    // them); add a reaper if leftover services are seen eating memory. forge's pre-merge check stops them itself.
    const onTerm = () => void cleanup().finally(() => process.exit(143));
    const onInt = () => void cleanup().finally(() => process.exit(130));
    process.once("SIGTERM", onTerm);
    process.once("SIGINT", onInt);
    try {
      const ports = await servicePorts(configured);
      const devServer = await ensureServer(root, configured, ports, child => { server = child });
      server = devServer.server;
      const config = devServer.config;
      await startServices(root, config, ports, portOf(config.dev!.url)!, dir, running);
      const runPorts = Object.values(ports);
      browser = served.some((u) => u.verifier.kind === "browser") ? await chromium.launch({ args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] }) : null;
      const storageState = browser && served.some((u) => u.feature.auth && u.verifier.kind === "browser") ? await authState(root, config, browser, runPorts) : undefined;
      await runUnits(served, config, (u) => (u.verifier.kind === "browser" ? verifyFeature(browser!, u.feature, u.viewport as keyof typeof VIEWPORTS, config, dir, u.feature.auth ? storageState : undefined, runPorts) : verifyWithCommand(root, u.feature, u.verifier, config, dir, runPorts)), results);
      for (const r of running) if (exitOf(r.child) !== null) problems.push(`service ${r.name} stopped during the check (exit ${exitOf(r.child)}); its log: ${r.log}`);
      if (server && exitOf(server) !== null) problems.push(`the dev server stopped during the check (exit ${exitOf(server)})`);
    } catch (e) {
      if (e instanceof NoRoom) throw e;
      // A start failure is a failed result of every page-opening unit, recorded like any other (no throw, no lost run).
      const logs = (configured.dev?.services ?? []).map((s) => join(dir, "services", `${s.name}.log`)).filter((f) => existsSync(f));
      const why = `the dev server, a service or the browser did not start: ${e instanceof Error ? e.message : String(e)}${logs.length ? ` (service logs: ${logs.join(", ")})` : ""}`;
      for (const u of served) {
        if (results.some((r) => r.id === u.feature.id && r.viewport === u.viewport)) continue;
        results.push({ id: u.feature.id, viewport: u.viewport, verifier: u.verifier.name, ok: false, status: null, finalUrl: "", ms: 0, problems: [why], warnings: [], consoleErrors: [], pageErrors: [], failedRequests: [], evidence: [], screenshot: null, video: null });
      }
    } finally {
      process.off("SIGTERM", onTerm);
      process.off("SIGINT", onInt);
      await cleanup();
    }
  }
  results.sort((a, b) => (order.get(`${a.id}--${a.viewport}`) ?? 0) - (order.get(`${b.id}--${b.viewport}`) ?? 0));
  const run = {
    id,
    kind: "verify" as const,
    at: new Date().toISOString(),
    ...gitInfo(root),
    ok: results.every((r) => r.ok) && problems.length === 0,
    ms: Date.now() - started,
    passed: results.filter((r) => r.ok).length,
    flaky: results.filter((r) => r.flaky).length,
    failed: results.filter((r) => !r.ok).length,
    evidence: dir,
    problems,
    results,
  };
  writeJson(join(dir, "run.json"), run);
  recordRun(root, run);
  return run;
}

type Unit = { feature: Feature; verifier: Verifier; viewport: string };

/** Runs `units` a few at a time (never two of one feature at once), then retries each failure once. */
async function runUnits(units: Unit[], config: ForgeConfig, runUnit: (u: Unit) => Promise<FeatureResult>, results: FeatureResult[]) {
  if (!units.length) return;
  const own: FeatureResult[] = [];
  const queue = [...units];
  const busy = new Set<string>();
  const takeNext = () => {
    const i = queue.findIndex((q) => !busy.has(q.feature.id));
    return i === -1 ? undefined : queue.splice(i, 1)[0];
  };
  const worker = async () => {
    while (queue.length) {
      const next = takeNext();
      if (!next) {
        await new Promise((r) => setTimeout(r, 50));
        continue;
      }
      busy.add(next.feature.id);
      try {
        const result = await runUnit(next);
        console.log(`${result.ok ? "ok  " : "FAIL"} ${next.feature.id} (${next.viewport}) ${result.problems.join("; ")}`);
        own.push(result);
      } finally {
        busy.delete(next.feature.id);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(config.concurrency ?? 3, queue.length)) }, worker));
  for (let i = 0; i < own.length; i++) {
    const first = own[i]!;
    if (first.ok || (config.retries ?? 1) < 1) continue;
    const unit = units.find((u) => u.feature.id === first.id && u.viewport === first.viewport)!;
    const again = await runUnit(unit);
    if (again.ok) {
      again.flaky = true;
      again.warnings = [`flaky: failed once (${first.problems.join("; ")}), passed on retry`, ...again.warnings];
      console.log(`ok   ${first.id} (${first.viewport}) on retry: flaky`);
    } else {
      console.log(`FAIL ${first.id} (${first.viewport}) again on retry`);
    }
    own[i] = again;
  }
  results.push(...own);
}
