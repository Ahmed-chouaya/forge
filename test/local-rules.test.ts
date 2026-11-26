import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const oxlint = fileURLToPath(new URL("../node_modules/.bin/oxlint", import.meta.url));
const rules = fileURLToPath(new URL("../presets/ts-web-poteto/rules/", import.meta.url));

test("repo-local rules in .forge/rules/local.mjs run next to the pack rules", () => {
  const root = mkdtempSync(join(tmpdir(), "forge-local-"));
  mkdirSync(join(root, "src"));
  cpSync(rules, join(root, ".forge/rules"), { recursive: true });
  writeFileSync(join(root, ".forge/rules/local.mjs"), `export default { "no-foo": { meta: { messages: { m: "no foo" } }, create(context) { return { Identifier(n) { if (n.name === "foo") context.report({ node: n, messageId: "m" }); } }; } } };`);
  writeFileSync(join(root, ".oxlintrc.json"), JSON.stringify({ jsPlugins: ["./.forge/rules/index.mjs"], categories: { correctness: "off" }, rules: { "forge/no-foo": "error", "forge/no-comments": "error" } }));
  writeFileSync(join(root, "forge.json"), "{}");
  writeFileSync(join(root, "src/a.ts"), "export const foo = 1;\n// hi\n");
  const res = spawnSync(oxlint, ["--format", "json", "src"], { cwd: root, encoding: "utf8" });
  const codes = JSON.parse(res.stdout).diagnostics.map((d: { code: string }) => d.code).sort();
  assert.deepEqual(codes, ["forge(no-comments)", "forge(no-foo)"]);
});
