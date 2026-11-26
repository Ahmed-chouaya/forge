import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { readJson, registerRepo, writeJson, type ForgeConfig } from "./config.ts";
import { writeBaseline } from "./check.ts";
import * as tsWeb from "../packs/ts-web/pack.ts";

const packs = { "ts-web": tsWeb };
const AGENTS_MARKER = "<!-- forge -->";
const AGENTS_SNIPPET = `
${AGENTS_MARKER}
## Forge (always on)
Every change must pass \`forge check\` and \`forge verify --changed\` before it is done. Follow \`.claude/skills/forge/SKILL.md\`: look at the screenshots, report the verify run id, and never disable a forge lint rule to get past it.
`;

export function discoverFeatures(root: string, force = false): string {
  const file = join(root, "features.json");
  const config = readJson<ForgeConfig>(join(root, "forge.json"));
  const pack = packs[config.pack as keyof typeof packs];
  const fresh = pack.discover(root, ["(app)", "(dashboard)", "(protected)"]);
  if (existsSync(file) && !force) {
    const existing = readJson<{ features: { id: string }[] }>(file).features;
    const added = fresh.filter((f) => !existing.some((e) => e.id === f.id));
    writeJson(file, { features: [...existing, ...added] });
    return `features.json: ${added.length} new feature(s) added, existing ones kept`;
  }
  writeJson(file, { features: fresh });
  return `features.json: ${fresh.length} features (${fresh.filter((f) => f.skip).length} dynamic routes need an example path)`;
}

export function init(root: string, opts: { pack: string; installDeps: boolean }) {
  const pack = packs[opts.pack as keyof typeof packs];
  if (!pack) throw new Error(`unknown pack ${opts.pack} (available: ${Object.keys(packs).join(", ")})`);
  const log: string[] = [];
  const write = (rel: string, content: string) => {
    if (existsSync(join(root, rel))) return log.push(`${rel}: exists, left as is`);
    mkdirSync(join(root, rel, ".."), { recursive: true });
    writeFileSync(join(root, rel), content);
    log.push(`${rel}: created`);
  };

  write("forge.json", JSON.stringify(pack.defaultConfig(root), null, 2) + "\n");
  log.push(discoverFeatures(root));

  mkdirSync(join(root, ".forge", "rules"), { recursive: true });
  for (const file of readdirSync(pack.rulesDir)) copyFileSync(join(pack.rulesDir, file), join(root, ".forge", "rules", file));
  log.push(".forge/rules: updated from the pack");
  write(".oxlintrc.json", JSON.stringify(pack.oxlintConfig(), null, 2) + "\n");
  write(".claude/skills/forge/SKILL.md", readFileSync(pack.skillFile, "utf8"));

  const agentsFile = ["AGENTS.md", "CLAUDE.md"].map((f) => join(root, f)).find(existsSync) ?? join(root, "AGENTS.md");
  if (!existsSync(agentsFile) || !readFileSync(agentsFile, "utf8").includes(AGENTS_MARKER)) {
    appendFileSync(agentsFile, AGENTS_SNIPPET);
    log.push(`${agentsFile.slice(root.length + 1)}: forge section added`);
  }

  const gitignore = join(root, ".gitignore");
  const ignored = existsSync(gitignore) ? readFileSync(gitignore, "utf8") : "";
  const missing = [".forge/runs/", ".forge/evidence/", ".forge/auth/"].filter((l) => !ignored.split("\n").includes(l));
  if (missing.length) appendFileSync(gitignore, `${ignored.endsWith("\n") || !ignored ? "" : "\n"}${missing.join("\n")}\n`);

  if (!existsSync(join(root, "node_modules", ".bin", "oxlint"))) {
    if (!opts.installDeps) throw new Error("oxlint is not installed: rerun without --no-install, or npm i -D oxlint");
    const res = spawnSync("npm", ["i", "-D", "--no-audit", "--no-fund", "oxlint@^1.95.0"], { cwd: root, stdio: "inherit" });
    if (res.status !== 0) throw new Error("npm i -D oxlint failed");
    log.push("oxlint: installed as a dev dependency");
  }

  if (existsSync(join(root, ".forge", "baseline.json"))) log.push(".forge/baseline.json: exists, debt kept");
  else log.push(`.forge/baseline.json: ${writeBaseline(root).initialTotal} existing violations recorded as debt (new ones will fail)`);
  registerRepo(root);
  log.push("registered with forge ui");
  return log;
}
