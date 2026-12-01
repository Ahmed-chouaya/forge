import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A fresh git repository with a fixed folder name, so scripted agents can name it in their tool calls. `files` adds
// or replaces files in its first commit; `parent` is the folder it is made in.
export function makeRepo(name: string, files: Record<string, string> = {}, parent = tmpdir()): string {
  const dir = join(parent, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  writeFileSync(join(dir, 'README.md'), 'original\n');
  writeFileSync(join(dir, 'forge.json'), JSON.stringify({ version: 2, checks: [], verifiers: [], method: { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: false } }));
  writeFileSync(join(dir, 'features.json'), JSON.stringify({ features: [] }));
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
  git('add', '-A');
  git('commit', '-qm', 'init');
  return dir;
}

// The e2e forge's stand-in for GitHub (e2e.config.ts): bare repositories under .e2e/github, the fake gh.
export const githubRoot = new URL('../../.e2e/github', import.meta.url).pathname;

/** Runs the fake gh against the e2e GitHub folder. */
export function fakeGh(...args: string[]): string {
  mkdirSync(githubRoot, { recursive: true });
  return execFileSync(new URL('fake-gh.mjs', import.meta.url).pathname, args, { env: { ...process.env, FORGE_TEST_GITHUB: githubRoot }, encoding: 'utf8' });
}

/** `forge-e2e/<name>` on the fake GitHub: a bare copy of `repo`, which gets it as origin. */
export function githubRepo(name: string, repo: string): string {
  fakeGh('reset', `forge-e2e/${name}`);
  const bare = join(githubRoot, 'forge-e2e', `${name}.git`);
  rmSync(bare, { recursive: true, force: true });
  mkdirSync(join(githubRoot, 'forge-e2e'), { recursive: true });
  execFileSync('git', ['clone', '-q', '--bare', repo, bare]);
  execFileSync('git', ['remote', 'add', 'origin', `https://github.com/forge-e2e/${name}.git`], { cwd: repo });
  return bare;
}

/** Commits everything in `repo` when anything changed. */
export function commitAll(repo: string) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  git('add', '-A');
  if (git('status', '--porcelain')) git('commit', '-qm', 'forge agent files');
}

export type SetupTask = { id: string; status: string; attempts: number; held?: string[]; kind: string; verdicts: { by: string; pass: boolean; notes: string }[] };

// server.mjs <port>: the app forge should start for its checks.
const SERVER = String.raw`import { createServer } from 'node:http';
createServer((req, res) => res.end('<p>hello</p>')).listen(Number(process.argv[2]), '127.0.0.1');
`;

/** A repository whose plumbing is broken (its dev command runs a file that does not exist) and whose bar is fine. */
export function brokenSetupRepo(name: string): string {
  const method = { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: false };
  const forge = {
    version: 2, checks: [], retries: 0, method,
    dev: { command: 'node missing.mjs {port:dev}', url: 'http://127.0.0.1:3999' },
    verifiers: [{ name: 'page', kind: 'command', command: 'curl -fsS "$FORGE_DEV_URL" > "$FORGE_EVIDENCE_DIR/page.txt"', server: true }],
  };
  const features = { features: [{ id: 'home', path: null, paths: ['**'], verifier: 'page' }] };
  return makeRepo(`${name}-${Date.now()}`, { 'server.mjs': SERVER, 'forge.json': JSON.stringify(forge), 'features.json': JSON.stringify(features) });
}

export const fixedDev = { command: 'node server.mjs {port:dev}', url: 'http://127.0.0.1:3999' };

/** `get` every 2 s until `done` (at most `tries` times). */
export async function poll<T>(get: () => Promise<T>, done: (v: T) => boolean, tries = 150): Promise<T> {
  let v = await get();
  for (let i = 0; i < tries && !done(v); i++) {
    await new Promise((r) => setTimeout(r, 2000));
    v = await get();
  }
  return v;
}
