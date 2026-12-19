import { fileURLToPath } from "node:url";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { readJson, upgradeConfig, writeJson, configFile, readForgeJson, checkChecks, type Check, type ForgeConfig } from "./config.ts";

export type Preset = {
  name: string;
  description: string;
  files?: Record<string, string>;
  install?: string;
  config?: Partial<Pick<ForgeConfig, "checks" | "features" | "rules" | "browser" | "verifiers">>;
};

const presetsDir = () => fileURLToPath(new URL("../presets/", import.meta.url));

export function listPresets(): Preset[] {
  if (!existsSync(presetsDir())) return [];
  return readdirSync(presetsDir())
    .filter((d) => existsSync(join(presetsDir(), d, "preset.json")))
    .map((d) => readJson<Preset>(join(presetsDir(), d, "preset.json")));
}

export function mergeChecks(existing: Check[], added: Check[]): Check[] {
  const names = new Set(existing.map((c) => c.name));
  return [...existing, ...added.filter((c) => !names.has(c.name))];
}

export function applyPreset(root: string, name: string, opts: { install: boolean }): string[] {
  const preset = listPresets().find((p) => p.name === name);
  if (!preset) throw new Error(`unknown preset ${name} (available: ${listPresets().map((p) => p.name).join(", ") || "none"})`);
  const log: string[] = [];
  const dir = join(presetsDir(), name);
  for (const [dest, src] of Object.entries(preset.files ?? {})) {
    const target = join(root, dest);
    if (existsSync(target)) {
      log.push(`${dest}: exists, kept yours`);
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(dir, src), target);
    log.push(`${dest}: copied from the preset (yours to edit)`);
  }
  const file = configFile(root);
  const config = upgradeConfig(readForgeJson(file));
  const c = preset.config ?? {};
  const next: ForgeConfig = {
    ...config,
    preset: config.preset ?? name,
    checks: mergeChecks(config.checks, c.checks ?? []),
    verifiers: config.verifiers.length ? config.verifiers : (c.verifiers ?? []),
    features: { ...c.features, ...config.features },
    rules: { ...c.rules, ...config.rules },
    browser: { ...c.browser, ...config.browser },
  };
  checkChecks(next);
  writeJson(file, next);
  log.push(`forge.json: ${(c.checks ?? []).length} check(s) added from ${name}`);
  if (preset.install && opts.install) {
    const res = spawnSync("sh", ["-c", preset.install], { cwd: root, stdio: "inherit" });
    log.push(res.status === 0 ? `installed: ${preset.install}` : `install failed (run it yourself): ${preset.install}`);
  } else if (preset.install) {
    log.push(`to install its tools: ${preset.install}`);
  }
  return log;
}

export const presetFile = (name: string, file: string) => join(presetsDir(), name, file);
export const readPresetFile = (name: string, file: string) => readFileSync(presetFile(name, file), "utf8");
