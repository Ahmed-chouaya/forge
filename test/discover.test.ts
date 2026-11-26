import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverNextPages as discover } from "../src/features.ts";

test("discovers Next app router pages with groups, auth and dynamic routes", () => {
  const root = mkdtempSync(join(tmpdir(), "forge-discover-"));
  for (const dir of ["(app)", "(app)/brands", "(app)/brands/[slug]", "(public)/pricing", "_private/x", "api/health"]) {
    mkdirSync(join(root, "src/app", dir), { recursive: true });
  }
  for (const dir of ["(app)", "(app)/brands", "(app)/brands/[slug]", "(public)/pricing", "_private/x"]) {
    writeFileSync(join(root, "src/app", dir, "page.tsx"), "export default function P() { return null }");
  }
  writeFileSync(join(root, "src/app/api/health/route.ts"), "");
  const features = discover(root, ["(app)"]);
  assert.deepEqual(
    features.map((f) => [f.id, f.path, f.auth, Boolean(f.skip)]),
    [
      ["brands", "/brands", true, false],
      ["brands-slug", null, true, true],
      ["home-app", "/", true, false],
      ["pricing", "/pricing", false, false],
    ],
  );
});
