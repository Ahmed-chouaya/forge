import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { affectedFiles, featureAffected } from "../src/features.ts";
import { upgradeConfig, type Feature } from "../src/config.ts";

test("a change reaches only the pages that import it, through any depth", () => {
  const root = mkdtempSync(join(tmpdir(), "forge-graph-"));
  const files: Record<string, string> = {
    "src/lib/format.ts": "export const f = 1;",
    "src/components/Price.tsx": 'import { f } from "@/lib/format";\nexport const P = f;',
    "src/components/Other.tsx": "export const O = 1;",
    "src/app/(public)/pricing/page.tsx": 'import { P } from "../../../components/Price";',
    "src/app/(app)/brands/page.tsx": 'import { O } from "@/components/Other";',
    "src/app/(app)/brands/[slug]/page.tsx": 'export { O } from "@/components/Other";',
    "src/app/(app)/layout.tsx": 'import type { X } from "@/lib/types";',
  };
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(join(root, dirname(file)), { recursive: true });
    writeFileSync(join(root, file), body);
  }
  const config = upgradeConfig({ version: 2, checks: [], verifiers: [], features: { discover: "next-app-router", trace: "ts-imports", aliases: { "@/": "src/" } } });
  const features: Feature[] = [
    { id: "pricing", path: "/pricing", source: "src/app/(public)/pricing" },
    { id: "brands", path: "/brands", source: "src/app/(app)/brands" },
    { id: "brand", path: "/brands/x", source: "src/app/(app)/brands/[slug]" },
  ];
  const hit = (changed: string[]) => features.filter((f) => featureAffected(f, affectedFiles(root, config, changed), config)).map((f) => f.id);
  assert.deepEqual(hit(["src/lib/format.ts"]), ["pricing"]);
  assert.deepEqual(hit(["src/components/Other.tsx"]), ["brands", "brand"]);
  assert.deepEqual(hit(["src/app/(app)/layout.tsx"]), ["brands", "brand"]);
  assert.deepEqual(hit(["README.md"]), []);
});
