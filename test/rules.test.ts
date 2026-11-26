import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const fixture = fileURLToPath(new URL("./fixtures/rules/", import.meta.url));
const oxlint = fileURLToPath(new URL("../node_modules/.bin/oxlint", import.meta.url));

test("ts-web rules flag exactly the bad patterns", () => {
  const res = spawnSync(oxlint, ["--format", "json", "src"], { cwd: fixture, encoding: "utf8" });
  const found = JSON.parse(res.stdout).diagnostics
    .map((d: { filename: string; code: string; labels: { span: { line: number } }[] }) => `${d.filename}:${d.labels[0].span.line} ${d.code}`)
    .sort();
  assert.deepEqual(found, [
    "src/components/Bad.tsx:10 forge(no-comments)",
    "src/components/Bad.tsx:3 forge(client-server-boundary)",
    "src/components/Bad.tsx:5 forge(no-comments)",
    "src/components/Bad.tsx:7 forge(no-use-effect)",
    "src/components/Bad.tsx:8 forge(no-raw-timers)",
  ]);
});
