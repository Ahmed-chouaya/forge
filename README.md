# forge

A quality environment for AI coding agents. Agents ship fast; forge makes the codebase itself keep them honest:

- **`forge check`**: typecheck plus lint with a **ratchet**. Existing violations are recorded as debt; any new one fails. Fixing old ones lowers the debt, and it can never grow back.
- **`forge verify`**: opens the app's features in a real browser (Playwright), signed in when needed, and records screenshots, video, console errors, uncaught errors and 5xx responses as evidence.
- **`forge ui`**: a read-only local dashboard of every registered repo: pass rates, revert rate, lint debt, and each run's evidence.
- **`forge gate`**: a Claude Code Stop hook (added by `forge init`). When an agent tries to finish, it runs `forge check` and checks that every feature the change touches has a passing `forge verify` since the last edit; if not, the agent is sent back with the reason (at most 3 times per session, then the owner decides). Needs `forge` on the PATH.
- A **Claude Code skill** (`.claude/skills/forge`) that makes agents run the loop and look at the screenshots before saying "done".

Stack-specific parts live in **packs**. The first pack is `ts-web` (TypeScript, React, Next.js app router).

## Try it in 10 minutes

1. Open http://127.0.0.1:4545 (the app runs as a user service; `systemctl --user status forge-app`).
2. Pick **sponsypal-forge** (the test copy of Sponsrs). **Overview** shows pass rates, lint debt, agent spend and every run; click a run for screenshots and videos.
3. **Agents**: write a task and press **Start agent**. It runs in its own worktree, branch, database copy and port. Watch it live; when it finishes, read its summary, then **Merge into forge-dogfood**, **Send back** with a note, **Make a rule** from your note, or **Discard**.
4. **Features**: open any page's steps; select a few and **Verify selected**.
5. **Rules & debt**: switch rules and the stop hook; **Read my Claude Code history** for rule ideas; **Make rule** from a correction.
6. **Automations**: Morning verify and Find new pages are on; Nightly gardening and Weekly pattern review are set up but paused (they spend money).
7. **App settings**: budgets, permissions, where agents work, notifications, remote access for your phone.

Agents can never push, and the copy uses its own databases (`sponsrs_forge`, plus one per task), so nothing reaches the real repository or your real local database.

## The forge app

A Rust app (`app/`, axum) with a React UI built on the Pyre design system (`web/`, `web/src/pyre`). One binary, the UI is embedded.

```sh
forge app --open        # builds on first run, then serves http://127.0.0.1:4545
```

From it you control every registered repository:

- **Overview**: pass rates, revert rate, lint debt and how much of it is paid down; run Verify (changed pages or everything), Check and Find new pages with live output; every run with its screenshots, video, console errors and new lint violations.
- **Agents**: start a Claude Code task (headless, with the forge stop hook), watch it live, read its summary, then **Merge**, **Send back** (continues the same session, in the same worktree, with your note), **Make a rule** from your note, or **Discard**. By default every task gets its own git worktree under `~/.forge/worktrees/<repo>/<task>` on a `forge/<id>-<slug>` branch from the checked-out branch, with the repo's ignored `.env*` files and the saved test login copied, `node_modules` copied copy-on-write (instant and independent on btrfs/XFS; hard links on other disks), any extra folders listed in `forge.json` `worktree.copy`, the repo's `worktree.setup` command (run in the new worktree with `FORGE_TASK`, `FORGE_WORKTREE`, `FORGE_DEV_PORT`; e.g. create a database copy for the task and point `.env` at it; `worktree.teardown` runs on merge or discard), `worktree.env` (extra variables for the agent, with `{port}` and `{task}` filled in, e.g. `{"E2E_PORT": "{port}"}` so each agent's e2e suite gets its own port; it cannot override forge or git settings), and its own dev server port (`FORGE_DEV_PORT`; `forge verify` never reuses a stranger's server on that port and moves to a free one, retrying if the port is taken), so several agents work on one repo at once. Build caches such as `.next` are not copied: they are tied to the original folder and made the first verify slower in measurements. Their runs land in the repo's history (`FORGE_RUNS_ROOT`), `--changed` and the stop hook compare against the task's starting commit (`FORGE_BASE`), and the stop hook only accepts verify runs from the task's own branch. Merge refuses uncommitted work and aborts cleanly on conflicts; after a merge or discard the worktree and branch are removed. Agent output is written to log files the app tails, so restarting the app (or the service) never loses a running agent.
- **Features**: the app's map. Edit paths, sign-in, steps (one JSON step per line) and skip reasons; verify one or a selection.
- **Rules & debt**: switch rules and the stop hook on or off, see debt by rule and by file with its trend, and turn a correction into a lint rule (the rule forge: an agent writes it to `.forge/rules/local.mjs`, records existing cases as debt, proves it fires and commits).
- **Settings**: everything in `forge.json` (dev server, typecheck, lint paths, desktop/phone, sign-in, rule globs, ignored console noise); update the setup or unregister the repo.
- **Automations**: things that run on their own, from templates or blank: verify every page each morning, garden lint debt nightly (an agent fixes a batch with proof), pick up GitHub issues with a label every few hours (one agent triages them together; issue text is treated as data; forge never writes to GitHub), a weekly review of repeated mistakes that proposes rules, find new pages. Daily at a time (this machine's clock, chosen weekdays) or every N hours; Run now, pause, edit.
- **Rule ideas**: reads the messages you wrote to Claude Code in this repository's checkouts, finds corrections a lint rule could enforce, and lists them with your own words as evidence; Make rule hands one to the rule forge.
- **Inbox**: only what needs you: finished agent work to review, failed agents, failing verification.
- **App settings**: where agents work (own worktree per task, or in place one at a time), agent permission mode (edit files and run forge/npm/npx/node/git, or anything), model, whether in-place agents commit, desktop notifications.

It listens on 127.0.0.1 by default. Writes need an `x-forge` header, so other websites cannot drive it. A request counts as local only when it comes from this machine with a local Host, so DNS rebinding gets nothing. To use it from your phone: set a password in App settings → Remote access (salted hash; sessions are HttpOnly cookies stored hashed), then `forge app --install --host 0.0.0.0`. Remote devices must sign in; only this machine can change the password.

Agents have a budget: a cap per task (Claude Code's `--max-budget-usd`) and a daily cap per repository; spend shows on Overview and Agents. Agents can never push: their git has every push URL rewritten to an invalid one, and `git push`, `git remote` and `git config` are disallowed tools. Per-repository agent instructions (Settings → Agents) are added to every task and override AGENTS.md/CLAUDE.md, e.g. "skip the workflow that waits for a human".

## Install

```sh
git clone <this repo> forge && cd forge && ./install.sh
```

It checks Node 24+, git, Rust and Claude Code, installs dependencies and the headless browser, links `forge`, builds the app and starts it as a user service. Manual steps:

Node 24+.

```sh
cd ~/Projects/forge && npm install && npm link   # puts `forge` on your PATH
```

## Use in a repo

```sh
cd your-repo
forge init            # forge.json, features.json, .oxlintrc.json, .forge/rules, lint baseline, skill, AGENTS.md section
forge check
forge verify          # all features; or: forge verify pricing dashboard; or: forge verify --changed
forge ui              # http://127.0.0.1:4545
```

Commit `forge.json`, `features.json`, `.oxlintrc.json`, `.forge/rules/`, `.forge/baseline.json` and `.claude/skills/forge/`. Runs, evidence and the saved login stay local (`.gitignore`d).

### forge.json

| Key | What |
|---|---|
| `dev.command`, `dev.url` | How to start the app and where it listens. `forge verify` reuses a running server at that URL, so give each checkout its own port. |
| `typecheck` | Command for the typecheck step. |
| `lint.paths` | What oxlint checks. |
| `rules.serverOnly` | Globs client components may not import (`client-server-boundary`). |
| `rules.effectsAllowed`, `rules.timersAllowed` | Globs where `useEffect` / raw timers are allowed (shared, tested hooks). |
| `rules.commentsAllowed` | Regexes for comments that are allowed. |
| `rules.aliases` | Import aliases, e.g. `{"@/": "src/"}`. |
| `auth` | Login page and the env var names holding the test user's email and password (read from the environment, `.env`, `.env.local`). |
| `viewports` | `["desktop"]`, `["desktop", "phone"]`. |
| `ignoreConsole` | Regexes for console errors that are noise (third-party). |

### features.json

The app's map from the user's point of view; `forge init` and `forge discover` fill it from the Next.js app router. Dynamic routes are skipped until you set a real example `path`. Steps: `goto`, `click`, `fill {selector, value}`, `press {selector, key}`, `expectUrl` (regex), `expectText`, `expectVisible`, `wait`. `forge verify --changed` follows the import graph from changed files to the pages that use them. Phone runs also fail on sideways overflow. Third-party resource failures are warnings.

## ts-web rules

| Rule | Why |
|---|---|
| `forge/no-comments` | Comments go stale and become justifications for workarounds; make the code, a type or a lint rule say it. |
| `forge/no-use-effect` | The most misused React API; allowed only in `rules.effectsAllowed`. |
| `forge/no-raw-timers` | `setTimeout` & co. in client components usually patch an ordering bug and cause jank. |
| `forge/client-server-boundary` | Client components must not import server-only modules. |

oxlint's default correctness rules run too. Rules are plain ESLint-style JS plugins (`packs/ts-web/rules/index.mjs`), copied into each repo's `.forge/rules/` so the repo owns them.

## Develop

```sh
npm test         # node:test (ratchet, discovery, import graph, rules through oxlint) + cargo test (app)
npm run app:build
npm run typecheck
```
