#!/usr/bin/env node
// A stand-in for GitHub's `gh` in forge's tests: no network. "GitHub" is the folder $FORGE_TEST_GITHUB, where
// `<owner>/<name>.git` are bare repositories (forge maps https://github.com/ onto that folder for git). PRs live in
// <root>/prs.json; every call is appended to <root>/calls.log as `<owner/name or -> <args…>`.
// Only the calls forge's release code makes (app/src/release.rs), plus `pr merge`, `pr close` and `reset` for tests.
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
const slug = flag('--repo') ?? (cmd === 'repo' && sub === 'view' ? args[2] : cmd === 'repo' && sub === 'create' ? `forge-e2e/${args[2]}` : cmd === 'reset' ? args[1] : '-');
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

const key = `${cmd} ${sub}`;
if (key === 'auth status') {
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
