import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initAgents, skillFile } from "../src/init.ts";

const dir = () => mkdtempSync(join(tmpdir(), "forge-agents-"));

test("registering a repo that has forge.json adds only the missing agent files", () => {
  const root = dir();
  const config = '{ "version": 2, "checks": [], "mine": true }\n';
  writeFileSync(join(root, "forge.json"), config);
  writeFileSync(join(root, "CLAUDE.md"), "# owner notes\n");
  writeFileSync(join(root, ".gitignore"), "node_modules\n");
  const log = initAgents(root);
  assert.equal(readFileSync(join(root, ".claude/skills/forge/SKILL.md"), "utf8"), readFileSync(skillFile, "utf8"));
  assert.equal(readFileSync(join(root, "forge.json"), "utf8"), config, "forge.json untouched");
  assert.equal(readFileSync(join(root, "CLAUDE.md"), "utf8"), "# owner notes\n", "existing instructions untouched");
  assert.equal(readFileSync(join(root, ".gitignore"), "utf8"), "node_modules\n");
  assert.ok(!existsSync(join(root, "AGENTS.md")) && !existsSync(join(root, ".claude/settings.json")) && !existsSync(join(root, "features.json")));
  assert.equal(log.length, 1);
});

test("an existing skill file is kept, and a repo with no instructions gets AGENTS.md", () => {
  const root = dir();
  writeFileSync(join(root, "forge.json"), "{}");
  mkdirSync(join(root, ".claude/skills/forge"), { recursive: true });
  writeFileSync(join(root, ".claude/skills/forge/SKILL.md"), "owner's own skill");
  initAgents(root);
  assert.equal(readFileSync(join(root, ".claude/skills/forge/SKILL.md"), "utf8"), "owner's own skill");
  assert.match(readFileSync(join(root, "AGENTS.md"), "utf8"), /\.claude\/skills\/forge\/SKILL\.md/);
});

test("never applies to the forge repository itself", () => {
  const root = dir();
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "forge" }));
  mkdirSync(join(root, "skill"));
  writeFileSync(join(root, "skill/SKILL.md"), "x");
  assert.deepEqual(initAgents(root), ["this is the forge repository: nothing written"]);
  assert.ok(!existsSync(join(root, ".claude")) && !existsSync(join(root, "AGENTS.md")));
});
