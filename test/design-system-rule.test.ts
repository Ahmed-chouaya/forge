import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const oxlint = fileURLToPath(new URL("../node_modules/.bin/oxlint", import.meta.url));
const rules = fileURLToPath(new URL("../presets/ts-web-poteto/rules/", import.meta.url));
const local = fileURLToPath(new URL("../.forge/rules/local.mjs", import.meta.url));

function lint(files: Record<string, string>, designSystem: unknown = { parts: "ds/**", rawElements: ["button", "table"], bannedImports: ["ui/bits"] }) {
  const root = mkdtempSync(join(tmpdir(), "forge-ds-"));
  cpSync(rules, join(root, ".forge/rules"), { recursive: true });
  cpSync(local, join(root, ".forge/rules/local.mjs"));
  writeFileSync(join(root, ".oxlintrc.json"), JSON.stringify({ jsPlugins: ["./.forge/rules/index.mjs"], categories: { correctness: "off" }, rules: { "forge/design-system": "error" } }));
  writeFileSync(join(root, "forge.json"), JSON.stringify({ rules: { designSystem } }));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(root, f, ".."), { recursive: true });
    writeFileSync(join(root, f), text);
  }
  const res = spawnSync(oxlint, ["--format", "json", "."], { cwd: root, encoding: "utf8" });
  return (JSON.parse(res.stdout).diagnostics as { filename: string; message: string }[]).map((d) => `${d.filename}: ${d.message.match(/\): (.*) found/)?.[1]}`).sort();
}

test("the design-system rule fails screens that bypass the design system and spares the design system itself", () => {
  const found = lint({
    "views/a.tsx": `import { x } from "../ui/bits"\nexport const A = () => <div className="text-[11px]"><button>x</button><span className={"text-label"} /></div>\n`,
    "views/b.tsx": `export const B = () => <div className={cn("p-2", "bg-[#fff]")}><table /></div>\nconst cn = (...a: string[]) => a.join(" ")\n`,
    "views/c.tsx": `export const C = () => <a href="#/r/0" className="text-label">ok</a>\n`,
    "ds/button.tsx": `export const Button = () => <button className="text-[13px]" />\n`,
  });
  assert.deepEqual(found, [
    "views/a.tsx: a hand-set text size",
    "views/a.tsx: a raw <button>",
    "views/a.tsx: an import of ui/bits",
    "views/b.tsx: a hand-picked colour",
    "views/b.tsx: a raw <table>",
  ]);
});

test("without a designSystem setting the rule does nothing", () => {
  assert.deepEqual(lint({ "views/a.tsx": `export const A = () => <button className="text-[11px]" />\n` }, null), []);
});
