import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { reviewTier, touchedPaths } from "./review-tier.ts";
import { installAppBin, serviceUnit } from "./app-install.ts";
import { totalmem } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { repoRoot, loadConfig } from "./config.ts";
import { check, writeBaseline, addRuleToBaseline } from "./check.ts";
import { init, initAgents, discoverFeatures } from "./init.ts";
import { verify } from "./verify.ts";
import { NoRoom } from "./lock.ts";
import { stats } from "./stats.ts";
import { serveUi } from "./ui.ts";
import { gate, readHookInput } from "./gate.ts";
import { applyPreset, listPresets } from "./presets.ts";

const HELP = `forge: a quality environment for AI coding agents

  forge init [--preset name] [--no-install]  set up this repo from the tools it already uses (no opinions); optionally copy a preset
  forge init --agents-only                   only add missing agent files (forge skill, AGENTS.md); changes nothing that exists
  forge preset list | apply <name>           optional starting points a team copies and then owns (e.g. ts-web-poteto, python-ruff)
  forge check [--only a,b] [--fast] [--json] run this repo's checks; recorded debt may only go down, anything new fails (--fast skips pass/fail checks)
  forge verify [ids...] [--changed [--base ref]] [--json]
                                             open features in a real browser: screenshots, video, errors
  forge discover [--force]                   add new pages to features.json
  forge baseline [--add-rule forge/x]        re-record all lint debt (owner only), or record one new rule's existing violations
  forge stats [--json]                       pass rates, revert rate, lint debt
  forge gate [--base ref] [--merge]          the method: blocks an agent until checks pass, touched features are verified and nothing it may not change was changed
                                             (--merge: the app's independent pre-merge check, exit 1 with the problems)
  forge app [--port 4545] [--open]           the forge app: control every repo, run checks, agents and rules (Rust)
  forge app --install                       keep the local app on as a systemd user service (App settings for Tailscale)
  forge ui [--port 4545]                     legacy read-only dashboard
`;

function defaultBase(root: string): string {
  if (process.env.FORGE_BASE) return process.env.FORGE_BASE;
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "origin/HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "main";
  }
}

const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      preset: { type: "string" },
      "no-install": { type: "boolean", default: false },
      "agents-only": { type: "boolean", default: false },
      fast: { type: "boolean", default: false },
      "no-typecheck": { type: "boolean", default: false },
      only: { type: "string" },
      merge: { type: "boolean", default: false },
      injected: { type: "boolean", default: false },
      changed: { type: "boolean", default: false },
      base: { type: "string" },
      "add-rule": { type: "string" },
      json: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      port: { type: "string", default: "4545" },
      open: { type: "boolean", default: false },
      install: { type: "boolean", default: false },
      host: { type: "string" },
      touches: { type: "boolean", default: false },
      "owned-only": { type: "boolean", default: false },
    },
  });
  const print = (human: string, data: unknown) => console.log(values.json ? JSON.stringify(data, null, 2) : human);

  switch (command) {
    case "init": {
      for (const line of values["agents-only"] ? initAgents(repoRoot()) : init(repoRoot(), { preset: values.preset, installDeps: !values["no-install"] })) console.log(`- ${line}`);
      console.log("\nNext: review forge.json (your checks, verifiers and method), commit it with features.json, .forge/ and the skill, then `forge check` and `forge verify`.");
      return;
    }
    case "preset": {
      const [sub, name] = positionals;
      if (sub === "apply" && name) {
        for (const line of applyPreset(repoRoot(), name, { install: !values["no-install"] })) console.log(`- ${line}`);
        return;
      }
      if (values.json) {
        console.log(JSON.stringify(listPresets().map((p) => ({ name: p.name, description: p.description, checks: p.config?.checks ?? [], files: Object.keys(p.files ?? {}), install: p.install ?? null }))));
        return;
      }
      for (const p of listPresets()) console.log(`${p.name}\n  ${p.description}\n`);
      return;
    }
    case "check": {
      const run = check(repoRoot(), { skipExit: values.fast || values["no-typecheck"], only: values.only?.split(",").map((x) => x.trim()).filter(Boolean) });
      const lines = [
        `${run.ok ? "PASS" : "FAIL"} forge check (${(run.ms / 1000).toFixed(1)} s)`,
        ...run.checks.map((c) => `${c.ok ? "ok  " : "FAIL"} ${c.name}${c.format === "exit" ? "" : ` · ${c.problems} finding(s)`}${c.error ? ` · ${c.error}` : ""}`),
        `new problems: ${run.lint.newCount} · recorded debt ${run.lint.debt} (started at ${run.lint.initialDebt})`,
        ...(run.typecheck.ok ? [] : ["", run.typecheck.output.slice(0, 4000)]),
        ...run.newViolations.slice(0, 50).map((d) => `\n${d.file}:${d.line} ${d.rule}\n  ${d.message}`),
      ];
      print(lines.join("\n"), run);
      process.exitCode = run.ok ? 0 : 1;
      return;
    }
    case "verify": {
      const root = repoRoot();
      const changedBase = values.changed ? (values.base ?? defaultBase(root)) : undefined;
      // With --json, stdout holds only the JSON: verify's progress lines go to stderr.
      const stdout = console.log;
      if (values.json) console.log = console.error;
      const run = await verify(root, { ids: positionals, changedBase }).catch((e) => {
        if (!(e instanceof NoRoom)) throw e;
        console.log(e.message);
        process.exitCode = 75;
        return "no-room" as const;
      }).finally(() => (console.log = stdout));
      if (run === "no-room") return;
      if (!run) {
        print(`no features are affected by the changes since ${changedBase}: nothing to verify`, { ok: true, affected: 0 });
        return;
      }
      const failed = run.results.filter((r) => !r.ok);
      print(
        [`${run.ok ? "PASS" : "FAIL"} forge verify ${run.id}: ${run.passed} passed${run.flaky ? ` (${run.flaky} flaky)` : ""}, ${run.failed} failed (${(run.ms / 1000).toFixed(0)} s)`,
          `evidence: ${run.evidence}`,
          ...run.problems,
          ...failed.map((r) => `\n${r.id} (${r.viewport}): ${r.problems.join("; ")}\n  evidence: ${r.evidence.map((f) => `${run.evidence}/${r.id}--${r.viewport}/${f}`).join(", ")}`),
        ].join("\n"),
        run,
      );
      process.exitCode = run.ok ? 0 : 1;
      return;
    }
    case "discover": {
      const root = repoRoot();
      loadConfig(root);
      console.log(discoverFeatures(root, values.force));
      return;
    }
    case "baseline": {
      if (values["add-rule"]) {
        const added = addRuleToBaseline(repoRoot(), values["add-rule"]);
        console.log(`${added} existing ${values["add-rule"]} violation(s) recorded as debt`);
        return;
      }
      const b = writeBaseline(repoRoot());
      console.log(`baseline re-recorded: ${b.initialTotal} violations`);
      return;
    }
    case "stats": {
      const s = stats(repoRoot());
      print(
        [`checks passing (7 d): ${pct(s.check.rate)} of ${s.check.runs}`,
          `verification passing (7 d): ${pct(s.verify.rate)} of ${s.verify.runs}`,
          `revert rate (30 d): ${pct(s.reverts30d.rate)} (${s.reverts30d.reverts}/${s.reverts30d.commits})`,
          `lint debt: ${s.debt ? `${s.debt.now} (started at ${s.debt.initial})` : "no baseline"}`].join("\n"),
        s,
      );
      return;
    }
    case "review-tier": {
      const [base, head, ...globs] = positionals;
      if (!base || !head) throw new Error("usage: forge review-tier [--touches [--owned-only]] <base> <head> [glob…]");
      console.log(values.touches ? JSON.stringify(touchedPaths(repoRoot(), base, head, globs, values["owned-only"])) : reviewTier(repoRoot(), base, head));
      return;
    }
    case "gate": {
      if (process.env.FORGE_GATE_INJECTED && !values.injected && !values.merge) return;
      const root = repoRoot();
      const result = gate(root, values.base ?? defaultBase(root), values.merge ? {} : readHookInput(), values.merge ? "merge" : "hook");
      if (values.merge) {
        console.log(JSON.stringify(result));
        process.exitCode = result.block ? 1 : 0;
        return;
      }
      if (result.block) {
        console.error(result.reason);
        process.exitCode = 2;
      } else if (values.json) console.log(JSON.stringify(result));
      return;
    }
    case "app": {
      if (values.host) console.warn("--host has retired. Use App settings → Remote access to set up Tailscale.");
      if (!/^[0-9]+$/.test(values.port!) || Number(values.port) < 1 || Number(values.port) > 65535 || Number(values.port) === 4547) throw new Error("Choose a local port from 1 to 65535. Port 4547 is reserved for remote access.");
      const here = fileURLToPath(new URL("../", import.meta.url));
      const bin = `${here}app/target/release/forge-app` + (process.platform === "win32" ? ".exe" : "");
      if (!existsSync(bin)) {
        console.log("building the forge app (first run)…");
        const res = spawnSync("npm", ["run", "app:build"], { cwd: here, stdio: "inherit", shell: process.platform === "win32" });
        if (res.status !== 0) throw new Error("building the app failed");
      }
      if (values.install && process.platform !== "linux") throw new Error("Use forge app --open on this system. --install requires systemd.");
      if (values.install) {
        const unitDir = `${process.env.HOME}/.config/systemd/user`;
        mkdirSync(unitDir, { recursive: true });
        const path = [dirname(process.execPath), process.env.PATH ?? ""].join(":");
        writeFileSync(`${unitDir}/forge-app.service`, serviceUnit({ bin: installAppBin(bin), port: values.port!, path, totalBytes: totalmem() }));
        spawnSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
        const res = spawnSync("systemctl", ["--user", "enable", "--now", "forge-app.service"], { stdio: "inherit" });
        spawnSync("systemctl", ["--user", "restart", "forge-app.service"], { stdio: "inherit" });
        if (res.status !== 0) throw new Error("systemctl --user enable failed");
        console.log(`forge app runs as a user service: http://127.0.0.1:${values.port}\nstop it: systemctl --user disable --now forge-app`);
        return;
      }
      const args = ["--port", values.port!];
      if (values.open) args.push("--open");
      const launched = spawnSync(bin, args, { stdio: "inherit" });
      if (launched.error) throw launched.error;
      process.exitCode = launched.status ?? 1;
      return;
    }
    case "ui":
      serveUi(Number(values.port));
      return;
    default:
      console.log(HELP);
      process.exitCode = command && command !== "help" ? 1 : 0;
  }
}

main().catch((err) => {
  console.error(`forge: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
