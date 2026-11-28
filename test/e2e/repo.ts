import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A fresh git repository with a fixed folder name, so scripted agents can name it in their tool calls. `files` adds
// or replaces files in its first commit.
export function makeRepo(name: string, files: Record<string, string> = {}): string {
  const dir = join(tmpdir(), name);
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
