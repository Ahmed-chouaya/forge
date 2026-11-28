#!/usr/bin/env node
// Crash/restart drills (acceptance R1, R2, S3, F11, H2, P2). Each drill starts a throwaway forge (release binary, its
// own FORGE_HOME under $TMPDIR, scripted agents from test/e2e/fake), drives it to one step that writes state, sends
// kill -9 to forge-app only (agents keep running, as under systemd's KillMode=process), restarts it on the same
// FORGE_HOME and port, and checks: nothing lost, nothing done twice, nothing stuck, no stray checkout, merge folder or
// process. Writes docs/designs/forge-control/evidence/crash-drills.txt. Never touches port 4545 or ~/.forge; stops
// processes by PID only. Usage: test/drills/run.sh [drill-name-substring…]
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const FAKE = join(ROOT, 'test/e2e/fake');
const BIN = join(ROOT, 'app/target/release/forge-app');
const OUT = join(ROOT, 'docs/designs/forge-control/evidence/crash-drills.txt');
const TAG = `${process.pid}`;
const only = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.error('[drill]', ...a);
const scenes = [];
// run.sh builds the binary from this checkout right before; recorded now, before any later edit.
const BUILT = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim() + (execFileSync('git', ['status', '--porcelain', 'app/src'], { cwd: ROOT, encoding: 'utf8' }).trim() ? ' + uncommitted app/src changes' : '');

// ---------- scripted agents (removed at the end) ----------
const scripts = {
  'verifier-slow': { steps: [{ text: 'Checking.' }, { sleep: 12000 }, { result: '- hello.txt exists\nVERDICT: PASS' }] },
  'worker-slow': { steps: [{ text: 'Working.' }, { sleep: 15000 }, { sh: "echo hello > hello.txt && git add hello.txt && git -c user.email=t@t -c user.name=t commit -qm 'Add hello.txt' && echo committed" }, { result: 'Added hello.txt and committed it.' }] },
  'reply-slow': { steps: [{ text: 'Looking at it.' }, { sleep: 15000 }, { result: 'Here is my answer.' }] },
  'child-a': { steps: [{ sleep: 12000 }, { result: 'Helper A result.' }] },
  'child-b': { steps: [{ sleep: 22000 }, { result: 'Helper B result.' }] },
  'orch-plain': { steps: [{ result: 'I read both helper results.' }] },
  'orch-tools': { steps: [{ mcp: { tool: 'forge_api', args: { method: 'GET', path: '/api/repos' } } }, { sleep: 15000 }, { mcp: { tool: 'forge_api', args: { method: 'GET', path: '/api/repos' } } }, { result: 'Both tool calls answered.' }] },
};
const fakeFile = (name) => join(FAKE, `tmp-drill-${name}.json`);
const writeScript = (name, s) => writeFileSync(fakeFile(name), JSON.stringify(s));
for (const [n, s] of Object.entries(scripts)) writeScript(n, s);
const model = (name) => `fake:tmp-drill-${name}`;

function freePort() {
  return new Promise((done) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
}
const procs = () => readdirSync('/proc').filter((n) => /^\d+$/.test(n)).map(Number);
const readProc = (pid, f) => { try { return readFileSync(`/proc/${pid}/${f}`, 'utf8'); } catch { return ''; } };
const cwdOf = (pid) => { try { return readlinkSync(`/proc/${pid}/cwd`); } catch { return ''; } };

const method = { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: false };

class Scene {
  constructor(name, config = {}, extra = {}) {
    this.name = name;
    this.scr = mkdtempSync(join(process.env.DRILL_TMP ?? tmpdir(), `forge-drill-${name}-`));
    this.home = join(this.scr, 'home');
    mkdirSync(join(this.home, 'app'), { recursive: true });
    this.repoName = `drill-${name}-${TAG}`;
    this.repo = join(this.scr, 'repos', this.repoName);
    mkdirSync(this.repo, { recursive: true });
    this.git('init', '-q', '-b', 'main');
    this.git('config', 'user.email', 't@t');
    this.git('config', 'user.name', 't');
    const files = { 'README.md': 'original\n', 'forge.json': JSON.stringify({ version: 2, checks: [], verifiers: [], method, ...config }, null, 1), 'features.json': JSON.stringify({ features: [] }), ...extra };
    for (const [f, t] of Object.entries(files)) writeFileSync(join(this.repo, f), t);
    this.git('add', '-A');
    this.git('commit', '-qm', 'init');
    this.base = this.git('rev-parse', 'HEAD');
    this.log = [];
    this.restarts = 0;
    scenes.push(this);
  }
  git(...a) { return execFileSync('git', a, { cwd: this.repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
  async start() {
    this.port ??= await freePort();
    this.proc = spawn(BIN, ['--port', String(this.port)], { env: { ...process.env, FORGE_HOME: this.home, FORGE_TEST_RUNTIME: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc.stdout.on('data', (d) => this.log.push(String(d)));
    this.proc.stderr.on('data', (d) => this.log.push(String(d)));
    this.exited = new Promise((r) => this.proc.once('exit', r));
    if (!(await this.until('forge to start', async () => (await fetch(`http://127.0.0.1:${this.port}/api/health`)).ok, 60))) throw new Error(`forge did not start: ${this.log.join('').slice(-800)}`);
    if (this.rid === undefined) this.rid = (await this.api('POST', '/api/repos', { path: this.repo })).body.id;
  }
  async kill9() {
    log(this.name, 'kill -9 forge-app', this.proc.pid);
    process.kill(this.proc.pid, 'SIGKILL');
    await this.exited;
  }
  async restart(between) {
    await this.kill9();
    if (between) await between();
    this.restarts++;
    await this.start();
    log(this.name, 'restarted', this.proc.pid);
  }
  async api(m, path, body) {
    const res = await fetch(`http://127.0.0.1:${this.port}${path}`, { method: m, headers: { 'x-forge': '1', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    try { return { status: res.status, body: JSON.parse(text) }; } catch { return { status: res.status, body: text }; }
  }
  async until(what, fn, secs = 120) {
    for (let i = 0; i < secs * 4; i++) {
      const v = await fn().catch(() => undefined);
      if (v) return v;
      await sleep(250);
    }
    log(this.name, 'timed out waiting for', what);
    return undefined;
  }
  jobs() { return this.api('GET', '/api/jobs').then((r) => r.body); }
  job(id) { return this.api('GET', `/api/jobs/${id}`).then((r) => r.body); }
  jobFile(id) { try { return JSON.parse(readFileSync(join(this.home, 'app/jobs', `${id}.json`), 'utf8')); } catch { return {}; } }
  team() { return this.api('GET', `/api/repos/${this.rid}/team`).then((r) => r.body.team); }
  chat(id) { return this.api('GET', `/api/chats/${id}`).then((r) => r.body); }
  /// Processes of this scene still alive besides forge itself: anything working in its folders or carrying its home.
  strays() {
    const mine = new Set([process.pid, this.proc?.pid]);
    return procs().filter((p) => !mine.has(p)).filter((p) => {
      const env = readProc(p, 'environ');
      return cwdOf(p).startsWith(this.scr) || env.includes(`FORGE_HOME=${this.home}\0`) || readProc(p, 'cmdline').includes(this.scr);
    }).map((p) => `${p}:${readProc(p, 'cmdline').replaceAll('\0', ' ').slice(0, 120)}`);
  }
  tokenFiles() { const d = join(this.home, 'app/agent-mcp'); return existsSync(d) ? readdirSync(d) : []; }
  leftovers() {
    const merge = existsSync(join(this.home, 'merge')) ? readdirSync(join(this.home, 'merge')) : [];
    const refs = this.git('for-each-ref', '--format=%(refname)', 'refs/forge/tasks').split('\n').filter(Boolean);
    const worktrees = this.git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length - 1;
    const clones = existsSync(join(this.home, 'worktrees')) ? readdirSync(join(this.home, 'worktrees'), { recursive: true }).filter((f) => f.split('/').length === 2) : [];
    return { merge, refs, worktrees, clones };
  }
  /// Merge commits on main whose merged parent is `sha`.
  mergesOf(sha) { return this.git('log', '--merges', '--format=%P', 'main').split('\n').filter((l) => l.split(' ')[1] === sha).length; }
  async close() {
    try { for (const j of await this.jobs()) if (j.status === 'running') await this.api('POST', `/api/jobs/${j.id}/cancel`, {}); await sleep(1500); } catch {}
    try { process.kill(this.proc.pid, 'SIGTERM'); } catch {}
    await Promise.race([this.exited, sleep(3000)]);
    try { process.kill(this.proc.pid, 'SIGKILL'); } catch {}
    for (const s of this.strays()) { try { process.kill(Number(s.split(':')[0]), 'SIGKILL'); } catch {} }
    writeFileSync(join(this.scr, 'forge.log'), this.log.join(''));
  }
}

/// A throwaway forge started as a transient systemd user service, like the real `forge-app` unit (Restart=on-failure,
/// KillMode=process, OOMPolicy=continue) with a small MemoryMax, so the drill can fill forge's memory limit on purpose.
class ServiceScene extends Scene {
  get unit() { return `forge-drill-${TAG}`; }
  systemctl(...a) { try { return execFileSync('systemctl', ['--user', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return String(e.stdout ?? '').trim(); } }
  mainPid() { return Number(this.systemctl('show', '-p', 'MainPID', '--value', this.unit)); }
  cgroup() { return this.systemctl('show', '-p', 'ControlGroup', '--value', this.unit); }
  async start() {
    this.port ??= await freePort();
    if (!this.started) {
      // MemorySwapMax=0: with swap, a full limit pages out instead of killing, and the drill would only measure swap.
      execFileSync('systemd-run', ['--user', `--unit=${this.unit}`, '-E', `FORGE_HOME=${this.home}`, '-E', 'FORGE_TEST_RUNTIME=1', '-E', `PATH=${process.env.PATH}`, '-p', 'MemoryMax=1500M', '-p', 'MemorySwapMax=0', '-p', 'OOMPolicy=continue', '-p', 'Restart=on-failure', '-p', 'KillMode=process', BIN, '--port', String(this.port)], { stdio: 'ignore' });
      this.started = true;
    }
    if (!(await this.until('forge to start', async () => (await fetch(`http://127.0.0.1:${this.port}/api/health`)).ok, 60))) throw new Error(`forge did not start: ${this.journal().slice(-800)}`);
    this.proc = { pid: this.mainPid() };
    if (this.rid === undefined) this.rid = (await this.api('POST', '/api/repos', { path: this.repo })).body.id;
  }
  journal() { try { return execFileSync('journalctl', ['--user', '-u', this.unit, '--no-pager', '-o', 'cat'], { encoding: 'utf8' }); } catch { return ''; } }
  async kill9() {
    log(this.name, 'kill -9 forge-app', this.proc.pid);
    process.kill(this.proc.pid, 'SIGKILL');
  }
  async close() {
    try { for (const j of await this.jobs()) if (j.status === 'running') await this.api('POST', `/api/jobs/${j.id}/cancel`, {}); await sleep(1500); } catch {}
    this.systemctl('stop', this.unit);
    this.systemctl('reset-failed', this.unit);
    for (const s of this.strays()) { try { process.kill(Number(s.split(':')[0]), 'SIGKILL'); } catch {} }
    writeFileSync(join(this.scr, 'forge.log'), this.journal());
  }
}

// ---------- results ----------
const results = [];
function record(step, checks, observed) {
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  results.push({ step, pass: failed.length === 0, failed, observed });
  log(step, failed.length ? `FAIL (${failed.join('; ')})` : 'PASS');
}

// ---------- 1. team merge ----------
async function teamScene(name, config, models, files = {}) {
  const s = new Scene(name, config, files);
  await s.start();
  const made = await s.api('POST', `/api/repos/${s.rid}/team`, { brief: 'Add a hello file to this repository, nothing else.', models: { lead: 'fake:lead-one-task', worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: 'fake:verifier-pass', ...models }, start: true });
  if (made.status !== 200) throw new Error(`team create: ${JSON.stringify(made.body)}`);
  return s;
}
async function teamOutcome(s, label) {
  const t = await s.until('the task to settle', async () => { const x = (await s.team())?.tasks?.[0]; return x && ['done', 'blocked', 'cancelled', 'review'].includes(x.status) && x; }, 180);
  // The lead's last run and the board's own cleanup pass.
  await s.until('the team to go idle', async () => (await s.jobs()).every((j) => j.status !== 'running'), 60);
  await sleep(5000);
  const team = await s.team();
  const task = team?.tasks?.[0] ?? {};
  const workerJobs = (task.jobs ?? []).filter((j) => /-agent$/.test(j) && !/-(verify|review)-agent$/.test(j));
  const verifyJobs = (task.jobs ?? []).filter((j) => j.endsWith('-verify-agent'));
  const worker = task.workerJob ? s.jobFile(task.workerJob) : {};
  const sha = worker.verifiedSha ?? worker.verified_sha;
  const merges = sha ? s.mergesOf(sha) : 0;
  const left = s.leftovers();
  const strays = s.strays();
  const events = (team?.events ?? []).map((e) => e.text);
  return {
    checks: {
      'task done': task.status === 'done',
      'exactly one merge commit of the verified commit': merges === 1,
      'worker ran once': workerJobs.length === 1,
      'no try spent': (task.attempts ?? 0) <= 1,
      'job review merged': String(worker.review ?? '').startsWith('merged'),
      'no merge checkout left': left.merge.length === 0 && left.worktrees === 0,
      'no refs/forge/tasks ref left': left.refs.length === 0,
      'no task clone left': left.clones.length === 0,
      'no stray process': strays.length === 0,
    },
    observed: `${label}; task ${task.status} attempts=${task.attempts} workers=${workerJobs.length} verifiers=${verifyJobs.length} review=${worker.review} verified=${sha?.slice(0, 10)} merges-of-it=${merges} merge-dirs=[${left.merge}] refs=[${left.refs}] clones=[${left.clones}] strays=[${strays}] events: ${events.slice(-6).join(' | ')}`,
  };
}

// A project with a dev server and one service ("slow"); its command verifier keeps forge's own check busy for 20 s.
const servicesProject = {
  config: { dev: { command: 'node server.mjs 3999', url: 'http://127.0.0.1:3999', services: [{ name: 'slow', command: 'node slow.mjs {port:slow}' }] }, verifiers: [{ name: 'probe', kind: 'command', server: true, command: 'echo ok > "$FORGE_EVIDENCE_DIR/ok.txt"; sleep 20' }] },
  files: {
    'server.mjs': "import { createServer } from 'node:http';\ncreateServer((q, s) => s.end('ok')).listen(Number(process.argv[2]), '127.0.0.1');\n",
    'slow.mjs': "import { createServer } from 'node:http';\ncreateServer((q, s) => s.end('slow')).listen(Number(process.argv[2]), '127.0.0.1');\n",
    'features.json': JSON.stringify({ features: [{ id: 'all', path: null, paths: ['**'], verifier: 'probe' }] }),
  },
};
/// Waits for forge's own check to run the probe (the services are up), then returns the processes in the merge checkout.
async function duringServicesCheck(s) {
  const merge = join(s.home, 'merge');
  const found = await s.until('the service in forge\'s check', async () => {
    const p = procs().filter((x) => cwdOf(x).startsWith(merge));
    return p.some((x) => readProc(x, 'cmdline').includes('slow.mjs')) && p.some((x) => readProc(x, 'cmdline').includes('sleep\u000020')) && p;
  }, 180);
  return found || [];
}
const gateVerdict = async (s) => s.until('the gate verdict', async () => (await s.team())?.tasks?.[0]?.verdicts?.find((v) => v.by === 'gate'), 90);
const inMerge = (s) => procs().filter((p) => cwdOf(p).startsWith(join(s.home, 'merge'))).map((p) => `${p}:${readProc(p, 'cmdline').replaceAll('\0', ' ').slice(0, 80)}`);

const drills = {
  async 'service-killed'() {
    const s = await teamScene('svc-killed', servicesProject.config, {}, servicesProject.files);
    const during = await duringServicesCheck(s);
    const victim = during.find((p) => readProc(p, 'cmdline').startsWith('node\0slow.mjs'));
    if (victim) process.kill(victim, 'SIGKILL');
    const v = await gateVerdict(s);
    await s.api('PUT', `/api/repos/${s.rid}/team`, { running: false });
    await sleep(3000);
    const left = inMerge(s);
    record('9a service killed during forge\'s own check', {
      'the service was found and killed': Boolean(victim),
      'the check fails with the reason': Boolean(v) && !v.pass && v.notes.includes('service slow stopped during the check'),
      'nothing left in the merge checkout': left.length === 0,
    }, `killed ${victim}; gate verdict pass=${v?.pass}: ${String(v?.notes ?? '').replace(/\s+/g, ' ').slice(0, 300)}; left [${left}]`);
    return s;
  },
  async 'cli-killed-with-services'() {
    const s = await teamScene('svc-cli', servicesProject.config, {}, servicesProject.files);
    const during = await duringServicesCheck(s);
    const cli = during.find((p) => /forge\.js\0verify/.test(readProc(p, 'cmdline')));
    const services = during.filter((p) => readProc(p, 'cmdline').includes('slow.mjs') || readProc(p, 'cmdline').includes('server.mjs'));
    if (cli) process.kill(cli, 'SIGKILL');
    await gateVerdict(s);
    await s.api('PUT', `/api/repos/${s.rid}/team`, { running: false });
    await s.until('the check to be cleaned up', async () => inMerge(s).length === 0 && !s.leftovers().merge.length, 30);
    const alive = services.filter((p) => existsSync(`/proc/${p}`) && !readProc(p, 'stat').includes(') Z '));
    const lockFree = spawnSync('flock', ['-n', `${s.home}.locks/browser-check`, 'true']).status === 0;
    record('9b forge CLI killed during a check with services', {
      'the CLI was found and killed': Boolean(cli),
      'no service process remains': services.length > 0 && alive.length === 0,
      'the merge folder is removed': s.leftovers().merge.length === 0,
      'the browser-check lock is free again': lockFree,
    }, `killed CLI ${cli}; service processes at the kill [${services}], alive after [${alive}]; merge dirs [${s.leftovers().merge}]; lock free=${lockFree}; left [${inMerge(s)}]`);
    return s;
  },

  async 'merge-a-verifier-passed-before-merge'() {
    // The verifier is held; forge dies while it works and the verdict lands while forge is down, so the restarted
    // forge finds a passed verdict and a merge that never started.
    const s = await teamScene('merge-a', {}, { verifier: model('verifier-slow') });
    const v = await s.until('the verifier to run', async () => (await s.jobs()).find((j) => j.kind === 'verify-agent' && j.status === 'running'), 120);
    await sleep(2000);
    await s.restart(async () => { await sleep(13000); });
    const out = await teamOutcome(s, `killed while verifier ${v?.id} ran; it passed while forge was down`);
    record('1a merge: verifier passed, merge not started', out.checks, out.observed);
    return s;
  },
  async 'merge-b-during-forge-verify'() {
    // forge's own verify in ~/.forge/merge runs `forge gate --merge`, whose check is held for 25 s.
    const s = await teamScene('merge-b', { checks: [{ name: 'slow', command: 'sleep 25', format: 'exit' }] }, {});
    const dir = await s.until('forge\'s merge checkout', async () => existsSync(join(s.home, 'merge')) && readdirSync(join(s.home, 'merge')).length > 0, 180);
    await sleep(4000);
    const during = procs().filter((p) => cwdOf(p).startsWith(join(s.home, 'merge')));
    await s.restart();
    // The restarted forge verifies again; the old run must not keep going beside it in the same folder.
    await s.until('a new verify', async () => existsSync(join(s.home, 'merge')) && readdirSync(join(s.home, 'merge')).length > 0, 60);
    await sleep(5000);
    const old = during.filter((p) => existsSync(`/proc/${p}`)).map((p) => `${p}:${readProc(p, 'cmdline').replaceAll('\0', ' ').slice(0, 60)}`);
    const out = await teamOutcome(s, `killed during forge's verify (merge checkout ${dir ? 'present' : 'never seen'}; ${during.length} process(es) in it at the kill, still alive while the new verify ran: [${old}])`);
    out.checks['the old verify stopped before the new one ran'] = during.length > 0 && old.length === 0;
    record('1b merge: during forge\'s own verify in ~/.forge/merge', out.checks, out.observed);
    return s;
  },
  async 'merge-c-after-git-merge'() {
    // The worker clone's teardown hook runs after `git merge` and before the task is marked done; it is held for 30 s.
    // Before the fix the job was marked merged only after this cleanup; now it is marked first, so the drill records
    // which of the two it found at the kill.
    const hook = 'case "$FORGE_WORKTREE" in */merge/*) ;; *) sleep 30;; esac';
    const s = await teamScene('merge-c', { worktree: { teardown: hook } }, {});
    const at = await s.until('the merge commit while the task is still merging', async () => {
      if (!s.git('log', '--merges', '--format=%H', 'main')) return false;
      const t = (await s.team())?.tasks?.[0];
      return t?.workerJob && t.status === 'merging' && t;
    }, 180);
    const review = at ? s.jobFile(at.workerJob).review : undefined;
    await s.restart();
    const out = await teamOutcome(s, `killed after git merge, during its cleanup (${at ? `merge commit on main, task merging, job review ${review ?? 'not yet recorded'}` : 'window never seen'})`);
    out.checks['the window was hit'] = Boolean(at);
    record('1c merge: after git merge, during its cleanup (teardown hook held)', out.checks, out.observed);
    return s;
  },

  // ---------- 2. proposal apply ----------
  // The claim (open -> applying), the PUT and the final mark happen within one request in milliseconds, with nothing
  // that can be held open from outside, so the drill writes exactly the state a kill -9 at that instant leaves on disk
  // (the thread file's card state, and the config file before or after the PUT) while forge is down.
  async 'proposal-killed-after-claim-before-put'() { return proposalDrill('2a', false); },
  async 'proposal-killed-after-put-before-applied'() { return proposalDrill('2b', true); },

  // ---------- 3. helper report ----------
  async 'helpers-killed-while-running'() { return helperDrill('3a', 'running'); },
  async 'helpers-killed-between-reports'() { return helperDrill('3b', 'reporting'); },

  // ---------- 4. stop / start ----------
  async 'stop-start'() {
    const s = new Scene('stop');
    await s.start();
    await s.api('POST', '/api/stop-all', {});
    await s.restart();
    const a = (await s.api('GET', '/api/stop-all')).body.stopped;
    const saved = await s.api('PUT', '/api/settings', { ...(await s.api('GET', '/api/settings')).body, notify: false });
    const b = (await s.api('GET', '/api/stop-all')).body.stopped;
    await s.restart();
    const b2 = (await s.api('GET', '/api/stop-all')).body.stopped;
    const refused = await s.api('POST', `/api/repos/${s.rid}/team`, { brief: 'Add a hello file to this repository, nothing else.', models: { lead: 'fake:lead-one-task', worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: 'fake:verifier-pass' }, start: true });
    await sleep(6000);
    const leadWhileStopped = (await s.jobs()).filter((j) => j.kind === 'lead').length;
    await s.api('POST', '/api/start-all', {});
    await s.restart();
    const c = (await s.api('GET', '/api/stop-all')).body.stopped;
    const lead = await s.until('the lead to start after Start', async () => (await s.jobs()).find((j) => j.kind === 'lead'), 30);
    await s.api('PUT', `/api/repos/${s.rid}/team`, { running: false });
    await s.until('jobs to finish', async () => (await s.jobs()).every((j) => j.status !== 'running'), 60);
    record('4 stop/start', {
      'stopped survives kill -9': a === true,
      'App settings save keeps it stopped': saved.status === 200 && b === true && b2 === true,
      'no agent starts while stopped': refused.status === 200 && leadWhileStopped === 0,
      'started survives kill -9': c === false,
      'work starts after Start': Boolean(lead),
      'no stray process': s.strays().length === 0,
    }, `after stop+kill: stopped=${a}; settings save HTTP ${saved.status} -> stopped=${b}, after another kill ${b2}; team create HTTP ${refused.status}; lead jobs while stopped ${leadWhileStopped}; after start+kill: stopped=${c}; lead started after Start: ${Boolean(lead)}`);
    return s;
  },

  async 'stop-cancel-while-a-worker-is-set-up'() {
    // Review finding 2: Stop with cancel used to miss an agent whose clone was still being made, which then launched.
    const hook = 'case "$FORGE_WORKTREE" in */merge/*) ;; *) sleep 10;; esac';
    const s = await teamScene('stop-setup', { worktree: { setup: hook } }, {});
    const w = await s.until('the worker clone being set up', async () => (await s.jobs()).find((j) => j.kind === 'agent' && j.status === 'running' && !s.jobFile(j.id).pid), 120);
    const stop = await s.api('POST', '/api/stop-all', { cancel: true });
    await sleep(14000);
    const after = s.jobFile(w.id);
    const launchedWhileStopped = (await s.jobs()).filter((j) => j.kind === 'agent' && s.jobFile(j.id).pid).length;
    await s.api('POST', '/api/start-all', {});
    const out = await teamOutcome(s, `stop with cancel while worker ${w?.id} was set up: HTTP ${stop.status} cancelled=${stop.body.cancelled}; it ended ${after.status} pid=${after.pid}; workers launched while stopped ${launchedWhileStopped}; then Start`);
    delete out.checks['worker ran once'];
    record('4b stop with cancel while a worker is being set up', { 'stop cancelled it': stop.body.cancelled === 1 && after.status === 'cancelled' && !after.pid, 'nothing launched while stopped': launchedWhileStopped === 0, ...out.checks }, out.observed);
    return s;
  },

  async 'stop-cancel-a-running-worker-then-kill'() {
    // Re-review finding 2: the stop of a running agent was saved only when its follow ended (seconds later); forge
    // killed in that window found it running, it ended failed after the restart and the task spent a try.
    const s = await teamScene('stop-running', {}, { worker: model('worker-slow') });
    const w = await s.until('the worker to run', async () => (await s.jobs()).find((j) => j.kind === 'agent' && j.status === 'running' && s.jobFile(j.id).pid), 120);
    await sleep(2000);
    const stop = await s.api('POST', '/api/stop-all', { cancel: true });
    const onDisk = s.jobFile(w.id).status;
    await s.restart();
    await sleep(3000);
    const after = s.jobFile(w.id);
    await s.api('POST', '/api/start-all', {});
    const out = await teamOutcome(s, `stop with cancel of running worker ${w?.id}, kill -9 at once (job on disk at the kill: ${onDisk}); after restart it is ${after.status}; then Start`);
    delete out.checks['worker ran once'];
    const task = (await s.team())?.tasks?.[0] ?? {};
    record('4c stop with cancel of a running worker, forge killed within a second', {
      'stop cancelled it': stop.body.cancelled === 1,
      'the stop was on disk before the kill': onDisk === 'cancelled',
      'still cancelled after the restart': after.status === 'cancelled',
      'the stopped run spent no try': task.attempts === 0 && !(task.verdicts ?? []).some((v) => !v.pass),
      'no tool token file left': s.tokenFiles().length === 0,
      ...out.checks,
    }, `${out.observed}; attempts=${task.attempts}`);
    return s;
  },

  // ---------- 5. lead chat reply and orchestrator turn ----------
  async 'lead-reply-killed-while-running'() {
    const s = new Scene('lead-reply');
    await s.start();
    await s.api('POST', `/api/repos/${s.rid}/team`, { brief: 'Talk with the owner about this repository, nothing else.', models: { lead: model('reply-slow'), worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: 'fake:verifier-pass' }, start: false });
    await s.api('POST', `/api/repos/${s.rid}/team/chat`, { text: 'What do you think?' });
    const j = await s.until('the lead reply to run', async () => (await s.jobs()).find((x) => x.kind === 'lead-reply' && x.status === 'running'), 30);
    await sleep(3000);
    await s.restart();
    await s.until('the reply', async () => (await s.team()).chat.some((m) => m.by === 'lead'), 60);
    await sleep(8000);
    const chat = (await s.team()).chat;
    const replies = chat.filter((m) => m.by === 'lead');
    const runs = (await s.jobs()).filter((x) => x.kind === 'lead-reply');
    record('5a lead chat reply', {
      'answered exactly once': replies.length === 1,
      'by the run that survived (no second run)': runs.length === 1 && runs[0].id === j?.id && runs[0].status === 'ok',
      'reply is the agent\'s answer': replies[0]?.text === 'Here is my answer.',
      'no stray process': s.strays().length === 0,
    }, `lead replies ${replies.length} (${replies.map((r) => JSON.stringify(r.text)).join(', ')}); lead-reply runs ${runs.map((r) => `${r.id}:${r.status}`).join(', ')}`);
    return s;
  },
  async 'orchestrator-turn-killed-while-running'() {
    const s = new Scene('orch-turn');
    await s.start();
    const chat = (await s.api('POST', '/api/chats', { text: 'How are things?', model: model('reply-slow') })).body.id;
    const j = await s.until('the turn to run', async () => (await s.jobs()).find((x) => x.kind === 'orchestrator' && x.status === 'running'), 30);
    await sleep(3000);
    await s.restart();
    await s.until('the answer', async () => (await s.chat(chat)).messages.some((m) => m.by === 'orchestrator'), 60);
    await sleep(8000);
    const msgs = (await s.chat(chat)).messages;
    const answers = msgs.filter((m) => m.by === 'orchestrator');
    const runs = (await s.jobs()).filter((x) => x.kind === 'orchestrator');
    record('5b orchestrator turn', {
      'answered exactly once': answers.length === 1 && !msgs.some((m) => m.by === 'forge'),
      'by the run that survived (no second run)': runs.length === 1 && runs[0].id === j?.id && runs[0].status === 'ok',
      'no stray process': s.strays().length === 0,
    }, `answers ${answers.length} (${answers.map((r) => JSON.stringify(r.text)).join(', ')}); forge notes ${msgs.filter((m) => m.by === 'forge').length}; turns ${runs.map((r) => `${r.id}:${r.status}`).join(', ')}`);
    return s;
  },

  // ---------- 6. tool server across a restart (F11) ----------
  async 'tools-port-kept'() {
    const s = new Scene('tools-kept');
    await s.start();
    const before = readFileSync(join(s.home, 'app/tool-port'), 'utf8').trim();
    const chat = (await s.api('POST', '/api/chats', { text: 'Use your tools twice.', model: model('orch-tools') })).body.id;
    const j = await s.until('the first tool call', async () => { const x = (await s.jobs()).find((y) => y.kind === 'orchestrator'); return x && (await s.job(x.id)).lines.some((l) => l.startsWith('tool forge_api')) && x; }, 30);
    await s.restart();
    const after = readFileSync(join(s.home, 'app/tool-port'), 'utf8').trim();
    await s.until('the turn to end', async () => (await s.job(j.id)).status !== 'running', 60);
    await s.until('its answer in the chat', async () => (await s.chat(chat)).messages.some((m) => m.by === 'orchestrator'), 30);
    await sleep(4000);
    const lines = (await s.job(j.id)).lines.filter((l) => l.startsWith('tool forge_api'));
    const answer = (await s.chat(chat)).messages.filter((m) => m.by === 'orchestrator');
    record('6a tool server keeps its port across a restart', {
      'no tool token file left': s.tokenFiles().length === 0,
      'same tool port': before === after,
      'both tool calls answered': lines.length === 2 && lines.every((l) => l.includes('drill-tools-kept') && !l.includes('error') && !l.includes(' 403')),
      'turn finished and answered once': (await s.job(j.id)).status === 'ok' && answer.length === 1,
      'no stray process': s.strays().length === 0,
    }, `tool port ${before} -> ${after}; tool results: ${lines.map((l) => l.slice(0, 90)).join(' || ')}; answers ${answer.length}; token files [${s.tokenFiles()}]`);
    return s;
  },
  async 'tools-port-taken'() {
    const s = new Scene('tools-taken');
    await s.start();
    const port = Number(readFileSync(join(s.home, 'app/tool-port'), 'utf8').trim());
    const chat = (await s.api('POST', '/api/chats', { text: 'Use your tools twice.', model: model('orch-tools') })).body.id;
    const j = await s.until('the first tool call', async () => { const x = (await s.jobs()).find((y) => y.kind === 'orchestrator'); return x && (await s.job(x.id)).lines.some((l) => l.startsWith('tool forge_api')) && x; }, 30);
    let reached = 0;
    let squatter;
    await s.restart(async () => {
      squatter = createServer((c) => { reached++; c.on('error', () => {}); c.end('HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\n{}'); });
      await new Promise((r) => squatter.listen(port, '127.0.0.1', r));
    });
    const now = Number(readFileSync(join(s.home, 'app/tool-port'), 'utf8').trim());
    await s.until('the turn to end', async () => (await s.job(j.id)).status !== 'running', 30);
    await sleep(17000);
    const job = await s.job(j.id);
    squatter.close();
    const msgs = (await s.chat(chat)).messages;
    const reason = job.lines.find((l) => l.includes('tool server moved'));
    record('6b tool port taken during the restart', {
      'no tool token file left': s.tokenFiles().length === 0,
      'forge moved to another port': now !== port,
      'the job is stopped with the clear reason': job.status === 'cancelled' && Boolean(reason),
      'the agent never reached the squatter': reached === 0,
      'the chat says the turn stopped': msgs.some((m) => m.by === 'forge'),
      'no stray process': s.strays().length === 0,
    }, `old port ${port} taken -> forge on ${now}; job ${job.status}; reason ${JSON.stringify(reason)}; connections to the squatter ${reached}; chat: ${msgs.map((m) => `${m.by}: ${m.text.slice(0, 80)}`).join(' | ')}; token files [${s.tokenFiles()}]`);
    return s;
  },

  // ---------- 8. one memory limit around forge (dev-services Phase 1) ----------
  async 'group-cap'() {
    writeScript('hog', { steps: [{ sh: "python3 -c \"b = b'x' * (2 * 1024 ** 3); import time; time.sleep(30)\"; echo exit=$?" }, { result: 'The hog ended.' }] });
    const s = new ServiceScene('group-cap', { checks: [{ name: 'slow', command: 'sleep 15', format: 'exit' }] });
    await s.start();
    const unitPid = s.proc.pid;
    const inUnit = (pid) => readProc(pid, 'cgroup').trim().endsWith(`/${s.unit}.service`);
    const memEvent = (key) => Number((readFileSync(`/sys/fs/cgroup${s.cgroup()}/memory.events`, 'utf8').match(new RegExp(`^${key} (\\d+)`, 'm')) ?? [])[1] ?? 0);

    // (a) a worker and forge's pre-merge CLI live in the service's cgroup.
    await s.api('POST', `/api/repos/${s.rid}/team`, { brief: 'Add a hello file to this repository, nothing else.', models: { lead: 'fake:lead-one-task', worker: model('worker-slow'), verifier: 'fake:verifier-pass', reviewer: 'fake:verifier-pass' }, start: true });
    const w = await s.until('the worker to run', async () => (await s.jobs()).find((j) => j.kind === 'agent' && j.status === 'running' && s.jobFile(j.id).pid), 120);
    const workerPid = w ? s.jobFile(w.id).pid : 0;
    const workerInUnit = Boolean(workerPid) && inUnit(workerPid);
    const merging = await s.until('forge\'s pre-merge CLI', async () => { const p = procs().filter((x) => cwdOf(x).startsWith(join(s.home, 'merge'))); return p.length && p; }, 180);
    const mergeInUnit = Boolean(merging) && merging.every((p) => !existsSync(`/proc/${p}`) || inUnit(p));
    await s.until('the team to go idle', async () => (await s.jobs()).every((j) => j.status !== 'running'), 120);

    // (b) an agent fills forge's limit: the kernel kills inside forge only; forge-app and the other agent live on.
    const slowChat = (await s.api('POST', '/api/chats', { text: 'Take your time.', model: model('reply-slow') })).body.id;
    const slow = await s.until('the slow turn to run', async () => { const j = (await s.jobs()).find((x) => x.kind === 'orchestrator' && x.status === 'running'); return j && s.jobFile(j.id).pid && j; }, 30);
    const slowPid = slow ? s.jobFile(slow.id).pid : 0;
    const killsBefore = memEvent('oom_kill');
    const hogChat = (await s.api('POST', '/api/chats', { text: 'Use a lot of memory.', model: model('hog') })).body.id;
    const hog = await s.until('the hog to end', async () => { const m = (await s.chat(hogChat)).messages.find((x) => x.by === 'orchestrator'); return m && m; }, 90);
    const hogJob = (await s.jobs()).find((j) => j.kind === 'orchestrator' && j.thread === hogChat) ?? {};
    const hogLines = hogJob.id ? (await s.job(hogJob.id)).lines.join(' | ') : '';
    const kills = memEvent('oom_kill') - killsBefore;
    const activeAfterOom = s.systemctl('is-active', s.unit);
    const samePid = s.mainPid() === unitPid;
    const slowAlive = Boolean(slowPid) && existsSync(`/proc/${slowPid}`);

    // (c) forge-app itself is the victim: systemd starts it again and the running agent is adopted.
    const slow2Chat = (await s.api('POST', '/api/chats', { text: 'Take your time again.', model: model('reply-slow') })).body.id;
    const slow2 = await s.until('another slow turn to run', async () => { const j = (await s.jobs()).find((x) => x.kind === 'orchestrator' && x.thread === slow2Chat && x.status === 'running'); return j && s.jobFile(j.id).pid && j; }, 30);
    const slow2Pid = slow2 ? s.jobFile(slow2.id).pid : 0;
    await s.kill9();
    const t0 = Date.now();
    const back = await s.until('systemd to restart forge-app', async () => { const p = s.mainPid(); return p && p !== unitPid && (await fetch(`http://127.0.0.1:${s.port}/api/health`)).ok && p; }, 20);
    const restartSecs = (Date.now() - t0) / 1000;
    s.proc = { pid: s.mainPid() };
    const slow2AliveAfter = Boolean(slow2Pid) && existsSync(`/proc/${slow2Pid}`);
    const adopted = await s.until('the adopted turn to finish ok', async () => (await s.job(slow2.id)).status === 'ok', 40);

    // (d) a leftover in forge's cgroup is listed, and stopped only on the owner's request.
    let leftoverChecks = {};
    let leftoverNote = 'skipped: this drill does not run under the user manager (user@uid.service), so it cannot move a process into the unit';
    if (readFileSync('/proc/self/cgroup', 'utf8').includes(`/user@${process.getuid()}.service/`)) {
      // Not a process group leader, so setsid runs sleep in place (same pid) in a session of its own.
      const pid = spawn('setsid', ['sleep', '600'], { stdio: 'ignore' }).pid;
      await sleep(300);
      let moved = true;
      try { writeFileSync(`/sys/fs/cgroup${s.cgroup()}/cgroup.procs`, String(pid)); } catch (e) { moved = false; leftoverNote = `could not move it: ${e.message}`; }
      if (moved) {
        const listed = await s.until('the leftover to be listed', async () => (await s.api('GET', '/api/leftovers')).body.find((l) => l.pid === pid), 10);
        await sleep(2000);
        const stillThere = existsSync(`/proc/${pid}`);
        const stop = await s.api('POST', '/api/leftovers/stop', [{ pid, start: listed?.start }]);
        const gone = await s.until('the leftover to end', async () => !existsSync(`/proc/${pid}`) || readProc(pid, 'stat').includes(') Z '), 10);
        leftoverChecks = { 'a leftover is listed': Boolean(listed), 'nothing stops it before the owner asks': stillThere, 'Stop ends it': stop.status === 200 && Boolean(gone) };
        leftoverNote = `leftover pid ${pid} listed=${Boolean(listed)} (${listed?.cmd}); stop HTTP ${stop.status} ${JSON.stringify(stop.body)}; gone=${Boolean(gone)}`;
      }
      try { process.kill(pid, 'SIGKILL'); } catch {}
    }
    record('8 group-cap: one memory limit around forge (systemd unit, MemoryMax=1500M, OOMPolicy=continue)', {
      'a worker runs in forge\'s cgroup': workerInUnit,
      'forge\'s pre-merge CLI runs in forge\'s cgroup': mergeInUnit,
      'the kernel killed inside forge\'s cgroup': kills >= 1,
      'the hog did not get its memory': !hogLines.includes('exit=0'),
      'the service stays active, forge-app unchanged': activeAfterOom === 'active' && samePid,
      'the other agent lives on': slowAlive,
      'systemd restarts a killed forge-app within 10 s': Boolean(back) && restartSecs <= 10,
      'the running agent survives and is adopted': slow2AliveAfter && Boolean(adopted),
      ...leftoverChecks,
    }, `worker pid ${workerPid} in unit=${workerInUnit}; merge processes [${merging || []}] in unit=${mergeInUnit}; oom_kill +${kills}; hog: ${hogLines.slice(-200)}; hog answer ${Boolean(hog)}; after OOM is-active=${activeAfterOom} same forge-app pid=${samePid}; other agent ${slowPid} alive=${slowAlive}; restart after kill -9 in ${restartSecs.toFixed(1)} s (pid ${unitPid} -> ${back}); adopted agent ${slow2Pid} alive=${slow2AliveAfter} finished ok=${Boolean(adopted)}; ${leftoverNote}`);
    void slowChat;
    return s;
  },

  // ---------- 7. agents survive a restart (R2) ----------
  async 'worker-survives-restart'() {
    const s = await teamScene('worker', {}, { worker: model('worker-slow') });
    const w = await s.until('the worker to run', async () => (await s.jobs()).find((j) => j.kind === 'agent' && j.status === 'running' && j.pid), 120);
    await sleep(3000);
    const pid = s.jobFile(w.id).pid;
    await s.restart();
    const alive = existsSync(`/proc/${pid}`);
    const out = await teamOutcome(s, `worker ${w?.id} (pid ${pid}) running at the kill; alive after restart: ${alive}`);
    record('7 a running worker survives and its result is picked up', { 'worker process survived': alive, ...out.checks }, out.observed);
    return s;
  },
  async 'worker-killed-while-its-clone-is-set-up'() {
    // Not in the list, found while reading the code: a job is recorded as running before its clone exists.
    const hook = 'case "$FORGE_WORKTREE" in */merge/*) ;; *) sleep 20;; esac';
    const s = await teamScene('worker-setup', { worktree: { setup: hook } }, {});
    const w = await s.until('the worker clone being set up', async () => (await s.jobs()).find((j) => j.kind === 'agent' && j.status === 'running' && !s.jobFile(j.id).pid), 120);
    await sleep(2000);
    await s.restart();
    const out = await teamOutcome(s, `killed while worker ${w?.id}'s clone was set up (no process yet)`);
    // A setup interrupted by forge dying is not the worker's failure: another run is fine, a spent try is not.
    delete out.checks['worker ran once'];
    record('7b a worker whose clone was being set up', out.checks, out.observed);
    return s;
  },
};

async function proposalDrill(step, written) {
  const s = new Scene(`proposal-${step}`);
  writeScript(`propose-${step}`, { steps: [{ mcp: { tool: 'propose', args: { path: `/api/repos/${s.repoName}/config`, patch: { checks: [{ name: 'lint', command: 'true', format: 'exit' }] }, why: 'Every change should pass a lint check.' } } }, { result: 'I proposed a lint check.' }] });
  await s.start();
  const chat = (await s.api('POST', '/api/chats', { text: 'Propose a lint check.', model: model(`propose-${step}`) })).body.id;
  const card = await s.until('the proposal card', async () => (await s.chat(chat)).messages.flatMap((m) => m.cards ?? []).find((c) => c.kind === 'proposal'), 60);
  await s.until('the turn to end', async () => (await s.jobs()).every((j) => j.status !== 'running'), 30);
  const cfg = join(s.repo, 'forge.json');
  const before = readFileSync(cfg, 'utf8');
  let writes = 0;
  await s.restart(async () => {
    const file = join(s.home, 'app/orchestrator/threads', `${chat}.json`);
    const t = JSON.parse(readFileSync(file, 'utf8'));
    for (const m of t.messages) for (const c of m.cards ?? []) if (c.id === card.id) c.state = 'applying';
    writeFileSync(file, JSON.stringify(t, null, 2));
    if (written) {
      const c = JSON.parse(before);
      c.checks = [{ name: 'lint', command: 'true', format: 'exit' }];
      writeFileSync(cfg, JSON.stringify(c, null, 2) + '\n');
      writes++;
    }
  });
  await sleep(4000);
  const state1 = (await s.chat(chat)).messages.flatMap((m) => m.cards ?? []).find((c) => c.id === card.id)?.state;
  const again = await s.api('POST', `/api/proposals/${card.id}`, { decision: 'apply' });
  if (again.status === 200) writes++;
  const state2 = (await s.chat(chat)).messages.flatMap((m) => m.cards ?? []).find((c) => c.id === card.id)?.state;
  const checks = JSON.parse(readFileSync(cfg, 'utf8')).checks;
  const want = written ? 'applied' : 'open';
  record(`${step} proposal: killed ${written ? 'after the PUT, before the card is marked applied' : 'after the claim, before the PUT'}`, {
    [`card ends ${want} after restart (not stuck applying)`]: state1 === want,
    'the change is in the file exactly once': writes === 1 && checks.length === 1 && checks[0].name === 'lint',
    'the owner can finish what was interrupted': written ? state2 === 'applied' : (again.status === 200 && state2 === 'applied'),
    'no stray process': s.strays().length === 0,
  }, `card after restart: ${state1}; Apply again: HTTP ${again.status} ${JSON.stringify(again.body).slice(0, 100)}; card then: ${state2}; writes ${writes}; checks ${JSON.stringify(checks)}`);
  return s;
}

async function helperDrill(step, when) {
  const s = new Scene(`helpers-${step}`);
  writeScript(`delegate-${step}`, { steps: [
    { mcp: { tool: 'delegate', args: { repo: s.repoName, task: 'Read the README.', title: 'Helper A', model: model('child-a') } } },
    { mcp: { tool: 'delegate', args: { repo: s.repoName, task: 'Read forge.json.', title: 'Helper B', model: model('child-b') } } },
    { result: 'I asked two helpers.' },
  ] });
  await s.start();
  const chat = (await s.api('POST', '/api/chats', { text: 'Ask two helpers.', model: model(`delegate-${step}`) })).body.id;
  await s.until('the first turn to finish', async () => (await s.chat(chat)).messages.some((m) => m.by === 'orchestrator'), 60);
  // The follow-up turn must not delegate again.
  await s.api('PUT', `/api/chats/${chat}`, { model: model('orch-plain') });
  if (when === 'running') {
    await s.until('two helpers running', async () => (await s.jobs()).filter((j) => j.kind === 'research' && j.status === 'running').length === 2, 30);
    await sleep(3000);
  } else {
    await s.until('helper A reported, B still running', async () => (await s.chat(chat)).messages.some((m) => m.by === 'delegate'), 60);
  }
  const atKill = (await s.chat(chat)).messages.filter((m) => m.by === 'delegate').length;
  await s.restart();
  await s.until('both results and a follow-up turn', async () => { const m = (await s.chat(chat)).messages; return m.filter((x) => x.by === 'delegate').length >= 2 && m.filter((x) => x.by === 'orchestrator').length >= 2; }, 90);
  await sleep(12000);
  const msgs = (await s.chat(chat)).messages;
  const delegates = msgs.filter((m) => m.by === 'delegate');
  const a = delegates.filter((m) => m.text.includes('Helper A result.')).length;
  const b = delegates.filter((m) => m.text.includes('Helper B result.')).length;
  const turns = (await s.jobs()).filter((j) => j.kind === 'orchestrator');
  const helpers = (await s.jobs()).filter((j) => j.kind === 'research');
  record(`${step} helpers: killed ${when === 'running' ? 'while both helpers run' : 'between the two helper reports'}`, {
    'each result exactly once in the chat': a === 1 && b === 1 && delegates.length === 2,
    'exactly one follow-up turn': turns.length === 2 && msgs.filter((m) => m.by === 'orchestrator').length === 2,
    'helpers ran once each, both finished ok': helpers.length === 2 && helpers.every((h) => h.status === 'ok'),
    'no stray process': s.strays().length === 0,
  }, `results in chat at the kill ${atKill}; after: A x${a}, B x${b}; helpers ${helpers.map((h) => `${h.title}:${h.status}`).join(', ')}; turns ${turns.length} (${turns.map((t) => t.status).join(',')}); messages: ${msgs.map((m) => m.by).join(' > ')}`);
  return s;
}

// ---------- run ----------
let failed = false;
process.on('SIGINT', async () => { for (const s of scenes) await s.close(); process.exit(130); });
for (const [name, fn] of Object.entries(drills)) {
  if (only.length && !only.some((o) => name.includes(o))) continue;
  log('==', name);
  const before = scenes.length;
  try { await fn(); } catch (e) { failed = true; results.push({ step: name, pass: false, failed: ['drill error'], observed: String(e.stack ?? e).slice(0, 600) }); log(e); }
  for (const s of scenes.slice(before)) await s.close();
}
for (const f of readdirSync(FAKE)) if (f.startsWith('tmp-drill-')) rmSync(join(FAKE, f));

const report = [
  `# forge crash/restart drills (test/drills/run.sh), ${new Date().toISOString()}`,
  `# binary: app/target/release/forge-app built from ${BUILT}; throwaway FORGE_HOME per drill under ${process.env.DRILL_TMP ?? tmpdir()}; scripted agents (FORGE_TEST_RUNTIME=1)`,
  '# Each drill: start forge, drive to the step, kill -9 forge-app only (agents keep running), restart on the same FORGE_HOME and port, check.',
  `# ${results.filter((r) => r.pass).length}/${results.length} PASS`,
  '',
  ...results.flatMap((r) => [`${r.pass ? 'PASS' : 'FAIL'} ${r.step}${r.pass ? '' : ` -- failed: ${r.failed.join('; ')}`}`, `     observed: ${r.observed}`, '']),
];
if (!only.length || process.env.DRILL_WRITE) {
  mkdirSync(join(ROOT, 'docs/designs/forge-control/evidence'), { recursive: true });
  writeFileSync(OUT, report.join('\n'));
}
console.log(report.join('\n'));
process.exit(failed || results.some((r) => !r.pass) ? 1 : 0);
