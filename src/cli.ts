import { parseArgs } from "node:util";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { repoRoot, loadConfig } from "./config.ts";
import { check, writeBaseline, addRuleToBaseline } from "./check.ts";
import { init, discoverFeatures } from "./init.ts";
import { verify } from "./verify.ts";
import { stats } from "./stats.ts";
import { serveUi } from "./ui.ts";
import { gate, readHookInput } from "./gate.ts";

const HELP = `forge: a quality environment for AI coding agents

  forge init [--pack ts-web] [--no-install]   set up this repo (config, rules, skill, lint baseline)
  forge check [--no-typecheck] [--json]       typecheck + lint; fails only on NEW violations, lowers debt as it is fixed
  forge verify [ids...] [--changed [--base ref]] [--json]
                                             open features in a real browser: screenshots, video, errors
  forge discover [--force]                   add new pages to features.json
  forge baseline [--add-rule forge/x]        re-record all lint debt (owner only), or record one new rule's existing violations
  forge stats [--json]                       pass rates, revert rate, lint debt
  forge gate [--base ref]                     Claude Code Stop hook: blocks the agent until check passes and changed features are verified
  forge app [--port 4545] [--open]           the forge app: control every repo, run checks, agents and rules (Rust)
  forge app --install [--host 0.0.0.0]       keep the app always on as a systemd user service (--host to reach it from other devices)
  forge ui [--port 4545]                     legacy read-only dashboard
`;

function defaultBase(root: string): string {
  if (process.env.FORGE_BASE) return process.env.FORGE_BASE;
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "origin/HEAD"], { cwd: root, encoding: "utf8" }).trim();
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
      pack: { type: "string", default: "ts-web" },
      "no-install": { type: "boolean", default: false },
      "no-typecheck": { type: "boolean", default: false },
      changed: { type: "boolean", default: false },
      base: { type: "string" },
      "add-rule": { type: "string" },
      json: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      port: { type: "string", default: "4545" },
      open: { type: "boolean", default: false },
      install: { type: "boolean", default: false },
      host: { type: "string" },
    },
  });
  const print = (human: string, data: unknown) => console.log(values.json ? JSON.stringify(data, null, 2) : human);

  switch (command) {
    case "init": {
      for (const line of init(repoRoot(), { pack: values.pack!, installDeps: !values["no-install"] })) console.log(`- ${line}`);
      console.log("\nNext: commit forge.json, features.json, .oxlintrc.json, .forge/rules, .forge/baseline.json and the skill; then `forge verify`.");
      return;
    }
    case "check": {
      const run = check(repoRoot(), { skipTypecheck: values["no-typecheck"] });
      const lines = [
        `${run.ok ? "PASS" : "FAIL"} forge check (${(run.ms / 1000).toFixed(1)} s)`,
        `typecheck: ${run.typecheck.ok ? "ok" : `${run.typecheck.errors} error(s)`}`,
        `lint: ${run.lint.newCount ? `${run.lint.newCount} NEW violation(s)` : "no new violations"} · debt ${run.lint.debt} (started at ${run.lint.initialDebt})`,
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
      const run = await verify(root, { ids: positionals, changedBase });
      if (!run) {
        print(`no features are affected by the changes since ${changedBase}: nothing to verify`, { ok: true, affected: 0 });
        return;
      }
      const failed = run.results.filter((r) => !r.ok);
      print(
        [`${run.ok ? "PASS" : "FAIL"} forge verify ${run.id}: ${run.passed} passed${run.flaky ? ` (${run.flaky} flaky)` : ""}, ${run.failed} failed (${(run.ms / 1000).toFixed(0)} s)`,
          `evidence: ${run.evidence}`,
          ...failed.map((r) => `\n${r.id} (${r.viewport}): ${r.problems.join("; ")}\n  screenshot: ${run.evidence}/${r.id}--${r.viewport}/screenshot.png`),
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
    case "gate": {
      const root = repoRoot();
      const result = gate(root, values.base ?? defaultBase(root), readHookInput());
      if (result.block) {
        console.error(result.reason);
        process.exitCode = 2;
      } else if (values.json) console.log(JSON.stringify(result));
      return;
    }
    case "app": {
      const here = new URL("../", import.meta.url).pathname;
      const bin = `${here}app/target/release/forge-app`;
      if (!existsSync(bin)) {
        console.log("building the forge app (first run)…");
        const res = spawnSync("npm", ["run", "app:build"], { cwd: here, stdio: "inherit" });
        if (res.status !== 0) throw new Error("building the app failed");
      }
      if (values.install) {
        const unitDir = `${process.env.HOME}/.config/systemd/user`;
        mkdirSync(unitDir, { recursive: true });
        const path = [dirname(process.execPath), process.env.PATH ?? ""].join(":");
        writeFileSync(`${unitDir}/forge-app.service`, `[Unit]\nDescription=Forge app (http://127.0.0.1:${values.port})\n\n[Service]\nExecStart=${bin} --port ${values.port}${values.host ? ` --host ${values.host}` : ""}\nEnvironment=PATH=${path}\nRestart=on-failure\nKillMode=process\n\n[Install]\nWantedBy=default.target\n`);
        spawnSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
        const res = spawnSync("systemctl", ["--user", "enable", "--now", "forge-app.service"], { stdio: "inherit" });
        spawnSync("systemctl", ["--user", "restart", "forge-app.service"], { stdio: "inherit" });
        if (res.status !== 0) throw new Error("systemctl --user enable failed");
        console.log(`forge app runs as a user service: http://127.0.0.1:${values.port}\nstop it: systemctl --user disable --now forge-app`);
        return;
      }
      const args = ["--port", values.port!, ...(values.host ? ["--host", values.host] : [])];
      if (values.open) args.push("--open");
      spawnSync(bin, args, { stdio: "inherit" });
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
