#!/usr/bin/env node
// A stand-in for a host that deploys from a GitHub branch, for forge's deploy tests (company Phase C3): no network
// beyond 127.0.0.1. `node fake-host.mjs <dir> [port]` prints `port <n>` first. GET /<name> reads <dir>/<name>.json
// ({ "repo": <bare repository>, "branch": <branch>, "status": 200, "commit": true, "extra": "" }): the host "runs" the
// branch's current commit and answers `status` with {"commit": "<sha or null>"} (`extra` placed before it), or, with
// "commit": false, the `extra` text alone ({"ok": true} when empty). GET /redirect answers 302; unknown names 404.
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, port] = process.argv.slice(2);
if (!dir) {
  console.error('usage: fake-host.mjs <dir> [port]');
  process.exit(1);
}

const live = (repo, branch) => {
  try {
    return execFileSync('git', ['--git-dir', repo, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
};

const server = createServer((req, res) => {
  const name = (req.url ?? '/').split('?')[0].slice(1);
  if (name === 'redirect') {
    res.writeHead(302, { location: '/elsewhere' }).end();
    return;
  }
  const file = join(dir, `${name}.json`);
  if (!/^[\w-]+$/.test(name) || !existsSync(file)) {
    res.writeHead(404).end('not found');
    return;
  }
  const site = JSON.parse(readFileSync(file, 'utf8'));
  const extra = site.extra ?? '';
  const body = site.commit === false ? extra || '{"ok": true}' : `${extra}${JSON.stringify({ commit: live(site.repo, site.branch) })}`;
  res.writeHead(site.status ?? 200, { 'content-type': 'application/json' }).end(body);
});

server.listen(Number(port ?? 0), '127.0.0.1', () => {
  console.log(`port ${server.address().port}`);
});
