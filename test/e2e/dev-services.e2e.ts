import { existsSync, readdirSync, readlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo } from './repo.ts';

type Task = { status: string; verdicts: { by: string; pass: boolean; notes: string }[] };
const headers = { 'x-forge': '1' };
const method = { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: false };
const forgeHome = new URL('../../.e2e/forge-home', import.meta.url).pathname;

// front.mjs <port> <api port>: the page shows the API's answer fetched by the server and by the browser.
const FRONT = String.raw`import { createServer } from 'node:http';
const [port, api] = process.argv.slice(2);
const apiUrl = 'http://127.0.0.1:' + api;
createServer(async (req, res) => {
  const server = await fetch(apiUrl + '/hello').then((r) => r.text()).catch((e) => 'error ' + e.message);
  res.setHeader('content-type', 'text/html');
  res.end('<p>server-' + server + '</p><p id="b"></p><script>fetch("' + apiUrl + '/hello").then((r) => r.text()).then((t) => document.getElementById("b").textContent = "browser-" + t)</script>');
}).listen(Number(port), '127.0.0.1');
`;
const API = String.raw`import { createServer } from 'node:http';
const port = Number(process.argv[2]);
console.log('api listening on ' + port);
createServer((req, res) => { res.setHeader('access-control-allow-origin', '*'); res.end(req.url === '/hello' ? 'pong' : 'ok'); }).listen(port, '127.0.0.1');
`;

function servicesRepo(name: string, service: string) {
  const forge = { version: 2, checks: [], verifiers: [{ name: 'browser', kind: 'browser' }], retries: 0, method, dev: { command: 'node front.mjs 3999 {port:api}', url: 'http://127.0.0.1:3999', services: [{ name: 'api', command: service }] } };
  const features = { features: [{ id: 'home', path: '/', paths: ['**'], steps: [{ expectText: 'browser-pong' }, { expectText: 'server-pong' }] }] };
  return makeRepo(`${name}-${Date.now()}`, { 'front.mjs': FRONT, 'api.mjs': API, 'forge.json': JSON.stringify(forge), 'features.json': JSON.stringify(features) });
}

async function team(app: { baseUrl: string }, request: any, repo: string) {
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };
  const models = { lead: 'fake:lead-one-task', worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: '' };
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();
  return id;
}

const inMerge = () => readdirSync('/proc').filter((p) => /^\d+$/.test(p)).filter((p) => {
  try {
    return readlinkSync(`/proc/${p}/cwd`).startsWith(join(forgeHome, 'merge'));
  } catch {
    return false;
  }
});

test("forge's own check starts the project's services and merges", async ({ app, request }) => {
  const repo = servicesRepo('forge-e2e-services', 'node api.mjs {port:api}');
  const id = await team(app, request, repo);
  let task: Task | undefined;
  for (let i = 0; i < 120 && !['done', 'blocked'].includes(task?.status ?? ''); i++) {
    await new Promise((r) => setTimeout(r, 2000));
    task = ((await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as { team?: { tasks: Task[] } }).team?.tasks[0];
  }
  await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
  expect(task?.status, JSON.stringify(task?.verdicts)).toBe('done');
  expect(existsSync(join(repo, 'hello.txt'))).toBe(true);
  const evidence = join(repo, '.forge', 'evidence');
  const logs = readdirSync(evidence).filter((run) => run.endsWith('-verify') && existsSync(join(evidence, run, 'services', 'api.log')));
  expect(logs.length).toBeGreaterThan(0);
  expect(inMerge()).toEqual([]);
  rmSync(repo, { recursive: true, force: true });
});

// Main has the same broken service, so the task is held (no try) and forge's setup-fix task carries the reason.
test('a service that cannot start holds the merge and names its reason', { timeout: 600_000 }, async ({ app, request }) => {
  const repo = servicesRepo('forge-e2e-services-broken', 'echo broken-migration; exit 3 # {port:api}');
  const id = await team(app, request, repo);
  type Held = Task & { kind: string; held?: string[]; attempts: number; description: string };
  let tasks: Held[] = [];
  const done = () => tasks.some((t) => t.kind === 'agent' && t.held?.length) && tasks.some((t) => t.kind === 'plumbing' && t.description.includes('broken-migration'));
  for (let i = 0; i < 150 && !done(); i++) {
    await new Promise((r) => setTimeout(r, 2000));
    tasks = ((await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as { team?: { tasks: Held[] } }).team?.tasks ?? [];
  }
  await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
  const held = tasks.find((t) => t.kind === 'agent' && t.held?.length);
  expect(held?.attempts, JSON.stringify(tasks)).toBe(0);
  const fix = tasks.find((t) => t.kind === 'plumbing' && t.description.includes('broken-migration'));
  expect(fix?.description).toContain('service api exited before it answered');
  expect(existsSync(join(repo, 'hello.txt'))).toBe(false);
  expect(inMerge()).toEqual([]);
  rmSync(repo, { recursive: true, force: true });
});

test('editing the dev server in Settings keeps the services', async ({ app, screen, request }) => {
  const repo = servicesRepo('forge-e2e-services-settings', 'node api.mjs {port:api}');
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  const { id } = (await added.json()) as { id: number };
  await app.open(`/#/r/${id}/settings`);
  const command = screen.getByRole('textbox', { name: 'Dev server command' });
  await command.fill('node front.mjs 4001 {port:api}');
  await command.blur();
  let config: { dev?: { command: string; services?: unknown[] } } = {};
  for (let i = 0; i < 20 && config.dev?.command !== 'node front.mjs 4001 {port:api}'; i++) {
    await new Promise((r) => setTimeout(r, 500));
    config = (await (await request.get(`${app.baseUrl}/api/repos/${id}/config`)).json()) as typeof config;
  }
  expect(config.dev?.command).toBe('node front.mjs 4001 {port:api}');
  expect(config.dev?.services).toEqual([{ name: 'api', command: 'node api.mjs {port:api}' }]);
  rmSync(repo, { recursive: true, force: true });
});
