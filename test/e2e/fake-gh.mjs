#!/usr/bin/env node
// A stand-in for GitHub's `gh` in forge's tests: no network. "GitHub" is the folder $FORGE_TEST_GITHUB, where
// `<owner>/<name>.git` are bare repositories (forge maps https://github.com/ onto that folder for git). PRs live in
// <root>/prs.json; every call is appended to <root>/calls.log as `<owner/name or -> <args…>`.
// Only the calls forge's release code makes (app/src/release.rs), plus `pr merge`, `pr close` and `reset` for tests,
// and (C2b) test-only commands that script CI, logs and protection: `checks set|list`, `statuses set`, `log set`
// (repository as the third word), `protect`, `fail-protection`, `no-auto-merge` (repository as the second word);
// (C3) GitHub deployments: `api repos/<o/r>/deployments?environment=…` and `…/deployments/<id>/statuses`, scripted with
// `deployments add <o/r> <environment> <sha> <state>`.
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const root = process.env.FORGE_TEST_GITHUB;
if (!root) {
  console.error('fake gh: FORGE_TEST_GITHUB is not set');
  process.exit(1);
}
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [cmd, sub] = args;
const apiPath = cmd === 'api' && sub?.startsWith('repos/') ? sub.split('?')[0].split('/') : null;
const slug = flag('--repo')
  ?? (apiPath ? `${apiPath[1]}/${apiPath[2]}`
  : cmd === 'repo' && sub === 'view' ? args[2]
  : cmd === 'repo' && sub === 'create' ? `forge-e2e/${args[2]}`
  : ['reset', 'protect', 'fail-protection', 'no-auto-merge'].includes(cmd) ? args[1]
  : cmd === 'deployments' ? args[2]
  : ['checks', 'statuses', 'log'].includes(cmd) ? args[2]
  : '-');
appendFileSync(join(root, 'calls.log'), `${slug} ${args.join(' ')}\n`);

const stateFile = join(root, 'prs.json');
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { repos: {} };
const repo = (s) => (state.repos[s] ??= { next: 1, prs: [] });
const save = () => writeFileSync(stateFile, JSON.stringify(state, null, 2));
const bare = (s) => join(root, `${s}.git`);
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.email=gh@fake', '-c', 'user.name=fake gh', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const head = (s, branch) => {
  try {
    return git(bare(s), 'rev-parse', '--verify', '-q', `refs/heads/${branch}`);
  } catch {
    return null;
  }
};
const fail = (text) => {
  console.error(text);
  process.exit(1);
};
const url = (s, n) => `https://github.com/${s}/pull/${n}`;
const pr = (s) => repo(s).prs.find((p) => p.number === Number(args[2])) ?? fail(`fake gh: no pull request ${args[2]} in ${s}`);

const ci = (s) => {
  const r = repo(s);
  r.checks ??= {};
  r.statuses ??= {};
  r.protected ??= {};
  r.logs ??= {};
  r.nextCheck ??= 1;
  return r;
};
// The newest check run per name, as GitHub's check-runs API returns them (filter=latest).
const latest = (runs) => Object.values(runs.reduce((by, c) => ((by[c.name] = !by[c.name] || by[c.name].id < c.id ? c : by[c.name]), by), {}));
const isAncestor = (s, a, b) => {
  try {
    git(bare(s), 'merge-base', '--is-ancestor', a, b);
    return true;
  } catch {
    return false;
  }
};
const FAILED = ['failure', 'timed_out', 'cancelled', 'startup_failure', 'action_required'];

const key = `${cmd} ${sub}`;
if (apiPath && apiPath[3] === 'commits' && apiPath[5] === 'check-runs') {
  const runs = latest(ci(slug).checks[apiPath[4]] ?? []);
  const perPage = Number(new URLSearchParams(sub.split('?')[1] ?? '').get('per_page') ?? 30);
  console.log(JSON.stringify({ total_count: runs.length, check_runs: runs.slice(0, perPage) }));
} else if (apiPath && apiPath[3] === 'commits' && apiPath[5] === 'status') {
  const statuses = Object.entries(ci(slug).statuses[apiPath[4]] ?? {}).map(([context, state]) => ({ context, state, description: '' }));
  const st = statuses.map((x) => x.state);
  const state = st.some((x) => x === 'failure' || x === 'error') ? 'failure' : st.length === 0 || st.includes('pending') ? 'pending' : 'success';
  console.log(JSON.stringify({ state, statuses }));
} else if (apiPath && apiPath[3] === 'branches' && flag('--jq') === '.protected') {
  if (ci(slug).failProtection) fail('HTTP 403: Resource not accessible by integration');
  if (!head(slug, decodeURIComponent(apiPath.slice(4).join('/')))) fail('gh: Branch not found (HTTP 404)');
  console.log(ci(slug).protected[apiPath.slice(4).join('/')] === 'classic' ? 'true' : 'false');
} else if (apiPath && apiPath[3] === 'rules' && apiPath[4] === 'branches') {
  if (ci(slug).failProtection) fail('HTTP 403: Resource not accessible by integration');
  console.log(JSON.stringify(ci(slug).protected[apiPath.slice(5).join('/')] === 'ruleset' ? [{ type: 'pull_request' }] : []));
} else if (apiPath && apiPath[3] === 'deployments' && apiPath.length === 4) {
  const env = decodeURIComponent(new URLSearchParams(sub.split('?')[1] ?? '').get('environment') ?? '');
  const list = (repo(slug).deployments ?? []).filter((d) => d.environment === env).reverse();
  console.log(JSON.stringify(list.slice(0, 1).map((d) => ({ id: d.id, sha: d.sha }))));
} else if (apiPath && apiPath[3] === 'deployments' && apiPath[5] === 'statuses') {
  const d = (repo(slug).deployments ?? []).find((x) => x.id === Number(apiPath[4]));
  console.log(JSON.stringify(d ? [{ state: d.state }] : []));
} else if (cmd === 'deployments' && sub === 'add') {
  const [, , , environment, sha, st] = args;
  const r = repo(slug);
  r.nextDeployment ??= 1;
  (r.deployments ??= []).push({ id: r.nextDeployment++, environment, sha, state: st });
  save();
} else if (key === 'run rerun' && args.includes('--failed')) {
  const r = ci(slug);
  const run = Number(args[2]);
  let n = 0;
  for (const runs of Object.values(r.checks)) {
    for (const c of latest(runs).filter((c) => c.run === run && c.status === 'completed' && FAILED.includes(c.conclusion))) {
      const id = r.nextCheck++;
      runs.push({ ...c, id, status: 'queued', conclusion: null, details_url: `https://github.com/${slug}/actions/runs/${run}/job/${id}` });
      n++;
    }
  }
  if (n === 0) fail(`run ${run} cannot be rerun: no failed jobs`);
  save();
} else if (key === 'run view' && args.includes('--log-failed')) {
  console.log(ci(slug).logs[args[2]] ?? '');
} else if (key === 'checks set') {
  const [, , , sha, name, status, conclusion, run] = args;
  const r = ci(slug);
  const id = r.nextCheck++;
  const details = run ? `https://github.com/${slug}/actions/runs/${run}/job/${id}` : `https://ci.example.com/${id}`;
  (r.checks[sha] ??= []).push({ id, name, status, conclusion: status === 'completed' ? conclusion : null, run: run ? Number(run) : null, details_url: details, output: { title: `${name} ${conclusion ?? status}`, summary: '' } });
  save();
} else if (key === 'checks list') {
  console.log(JSON.stringify(latest(ci(slug).checks[args[3]] ?? [])));
} else if (key === 'statuses set') {
  const [, , , sha, context, st] = args;
  (ci(slug).statuses[sha] ??= {})[context] = st;
  save();
} else if (key === 'log set') {
  ci(slug).logs[args[3]] = args.slice(4).join(' ');
  save();
} else if (cmd === 'protect') {
  ci(slug).protected[args[2]] = args[3] === 'off' ? undefined : args[3];
  save();
} else if (cmd === 'fail-protection') {
  ci(slug).failProtection = args[2] === 'on';
  save();
} else if (cmd === 'no-auto-merge') {
  ci(slug).noAutoMerge = args[2] === 'on';
  save();
} else if (key === 'auth status') {
  console.error('github.com\n  ✓ Logged in to github.com account forge-e2e (fake)');
} else if (key === 'auth git-credential') {
  // Nothing: forge's tests reach "GitHub" through file paths, which need no credential.
} else if (key === 'api user' && flag('--jq') === '.login') {
  console.log('forge-e2e');
} else if (key === 'repo create' && args.includes('--private')) {
  if (existsSync(bare(slug))) fail(`fake gh: ${slug} already exists`);
  execFileSync('git', ['init', '--bare', '-q', '-b', 'main', bare(slug)]);
  console.log(`https://github.com/${slug}`);
} else if (key === 'repo view' && flag('--json') === 'isPrivate,isEmpty') {
  if (!existsSync(bare(slug))) fail(`GraphQL: Could not resolve to a Repository with the name '${slug}'.`);
  const empty = git(bare(slug), 'for-each-ref', '--count=1') === '';
  console.log(JSON.stringify({ isPrivate: !repo(slug).public, isEmpty: empty }));
} else if (key === 'pr create' && flag('--body-file') === '-') {
  const [branch, base, title] = [flag('--head'), flag('--base'), flag('--title')];
  const sha = head(slug, branch);
  if (!sha) fail(`pull request create failed: GraphQL: Head sha can't be blank, No commits between ${base} and ${branch}`);
  if (repo(slug).prs.some((p) => p.head === branch && p.state === 'OPEN')) fail(`a pull request for branch "${branch}" into branch "${base}" already exists`);
  const number = repo(slug).next++;
  repo(slug).prs.push({ number, head: branch, base, title, body: readFileSync(0, 'utf8'), state: 'OPEN', headRefOid: sha, mergeCommit: null });
  save();
  console.log(url(slug, number));
} else if (key === 'pr list' && flag('--state') === 'open' && flag('--json') === 'number,url,headRefOid,isCrossRepository') {
  console.log(JSON.stringify(repo(slug).prs.filter((p) => p.state === 'OPEN' && p.head === flag('--head')).map((p) => ({ number: p.number, url: url(slug, p.number), headRefOid: head(slug, p.head), isCrossRepository: false }))));
} else if (key === 'pr view' && flag('--json') === 'state,headRefOid,mergeCommit,url') {
  const p = pr(slug);
  const sha = p.state === 'OPEN' ? head(slug, p.head) ?? p.headRefOid : p.headRefOid;
  // GitHub marks a PR merged once its base contains its head (a fast-forward of the base).
  const base = head(slug, p.base);
  if (p.state === 'OPEN' && sha && base && !ci(slug).noAutoMerge && isAncestor(slug, sha, base)) {
    Object.assign(p, { state: 'MERGED', headRefOid: sha, mergeCommit: sha });
    save();
  }
  console.log(JSON.stringify({ state: p.state, headRefOid: sha, mergeCommit: p.mergeCommit ? { oid: p.mergeCommit } : null, url: url(slug, p.number) }));
} else if (key === 'pr merge' && (args.includes('--squash') || args.includes('--merge'))) {
  const p = pr(slug);
  if (p.state !== 'OPEN') fail(`fake gh: pull request ${p.number} is ${p.state}`);
  const dir = mkdtempSync(join(tmpdir(), 'fake-gh-'));
  try {
    git(dir, 'clone', '-q', '-b', p.base, bare(slug), '.');
    git(dir, 'fetch', '-q', 'origin', p.head);
    p.headRefOid = git(dir, 'rev-parse', 'FETCH_HEAD');
    if (args.includes('--squash')) {
      git(dir, 'merge', '--squash', 'FETCH_HEAD');
      git(dir, 'commit', '-qm', `${p.title} (#${p.number})`);
    } else {
      git(dir, 'merge', '--no-ff', '-m', `Merge pull request #${p.number} from ${p.head}`, 'FETCH_HEAD');
    }
    git(dir, 'push', '-q', 'origin', `HEAD:refs/heads/${p.base}`);
    p.mergeCommit = git(dir, 'rev-parse', 'HEAD');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  p.state = 'MERGED';
  save();
} else if (key === 'pr close') {
  pr(slug).state = 'CLOSED';
  save();
} else if (cmd === 'reset' && args[1]) {
  delete state.repos[slug];
  save();
  const log = join(root, 'calls.log');
  writeFileSync(log, readFileSync(log, 'utf8').split('\n').filter((l) => l && !l.startsWith(`${slug} `)).map((l) => `${l}\n`).join(''));
} else {
  fail(`fake gh: unsupported: ${args.join(' ')}`);
}
