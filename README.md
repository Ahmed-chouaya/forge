<p align="center">
  <img src="assets/lockup.png" alt="forge" width="300">
</p>

The quality gate for coding agents. A Rust runtime, a Node CLI, and a local app for every repository it watches. It turns a correction into a check, and makes that check impossible for an agent to get around.

[![CI](https://github.com/Ahmed-chouaya/forge/actions/workflows/ci.yml/badge.svg)](https://github.com/Ahmed-chouaya/forge/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/Ahmed-chouaya/forge?label=release)](https://github.com/Ahmed-chouaya/forge/releases)
[![license](https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue)](LICENSE)
![tests](https://img.shields.io/badge/tests-231%20passing-brightgreen)

<p align="center">
  <img src="assets/demo.gif" alt="forge check: a recorded TODO passes, one new TODO fails the build with its file, line and rule" width="880">
</p>

<p align="center"><i><code>forge check</code> on a small repo: the debt that already exists is tolerated, one new violation fails the build with the exact file, line and rule.</i></p>

**In three lines:**

- **Existing problems are recorded, not ignored.** The first run records the debt; after that the count may only go down.
- **One new violation fails the run**, by file, line and rule, before an agent can call the work finished.
- **Agents cannot loosen what constrains them.** Rules, checks, linter config, recorded debt and protected paths are outside their reach.

[60-second demo](#try-it-in-60-seconds) · [how it works](#how-it-works) · [the forge app](#the-forge-app) · [what broke](#what-broke) · [known limits](#known-limits)

## Install

```sh
git clone https://github.com/Ahmed-chouaya/forge.git && cd forge && ./install.sh
```

It checks Node 24+, git, Rust and Claude Code, installs dependencies and the headless browser, links `forge`, builds the app and starts it as a user service. Manual steps, if you prefer them:

```sh
npm install && npm link   # puts `forge` on your PATH
forge app --open          # the local app, http://127.0.0.1:4545
```

## Try it in 60 seconds

Needs Node 24 and git. Nothing else, no browser, no account.

```sh
git clone https://github.com/Ahmed-chouaya/forge.git && cd forge
npm install && npm link          # puts `forge` on your PATH

mkdir -p /tmp/forge-demo/src && cd /tmp/forge-demo && git init -q
cat > src/cart.ts <<'JS'
export const total = (n: number[]) => n.reduce((a, b) => a + b, 0); // TODO: discounts
JS
cat > forge.json <<'JSON'
{ "version": 2,
  "checks": [{ "name": "no-todo", "command": "grep -nH 'TODO' src/*.ts || true", "format": "lines",
               "pattern": "^(?<file>[^:]+):(?<line>\\d+):\\s*(?<message>.*)$" }],
  "verifiers": [], "method": {} }
JSON
git add -A && git commit -qm "one TODO"

forge check                       # the existing TODO becomes recorded debt
echo 'export const label = (n: number[]) => `${n.length} items`; // TODO: pluralise' >> src/cart.ts
forge check                       # the new one fails the build, by file and by rule
```

The real output of those last two commands, pasted:

```
$ forge check
PASS forge check (0.0 s)
ok   no-todo · 1 finding(s)
new problems: 0 · recorded debt 1 (started at 1)

$ forge check
FAIL forge check (0.0 s)
ok   no-todo · 2 finding(s)
new problems: 1 · recorded debt 1 (started at 1)

src/cart.ts:2 no-todo/error
  export const label = (n: number[]) => `${n.length} items`; // TODO: pluralise
```

That is the whole idea: the debt that already exists is recorded and tolerated, and one new violation stops the run with the exact line. `forge baseline` re-records debt after you pay some of it down.

## How it works

The environment for building software at scale and speed without losing quality. Agents ship fast; forge makes sure the codebase, which is the input for every future agent, only gets cleaner.

Forge enforces a **method**, strictly, for agents. Each repository brings its own **content**: its tools, its rules, its way of verifying. Two teams on the same stack can have completely different rules; the method is the same for both.

**The method** (agents can never change it; the owner can loosen it per repository):
- Every correction becomes a deterministic check, not prose.
- Ratchet: existing problems are recorded debt; nothing new gets in; debt only goes down.
- Agents prove their work: the repository's checks pass, every touched feature passes its verifier, and there is evidence a human can review (video whenever there is a screen) before they may finish.
- Agents may not change what constrains them: rules, checks, linter configuration, the method, recorded debt, owner-protected paths, or inline disables.
- Small, isolated, budgeted work; agents never push; only real decisions reach a human.

**The content** (yours): which tools check code (ESLint, oxlint, Biome, ruff, mypy, clippy, go vet, Semgrep, any script), which rules, how the app is verified (the built-in browser verifier, or your own command for APIs, CLIs, jobs, simulators), what a feature is, and how a task gets its own database or services.

The pieces:
- **`forge check`** runs the repository's checks, whatever the tools, and applies the ratchet across all of them.
- **`forge verify`** runs the repository's verifiers on its features and saves evidence.
- **`forge gate`**, the stop hook: agents cannot finish until the method is satisfied. The forge app injects it into every agent it starts, and checks again independently before it merges anything.
- **The forge app** to set up, run and watch all of it (below).
- **Presets**: optional starting points a team copies and then owns (`ts-web-poteto`: poteto's React rules; `python-ruff`).

## Use in a repo

```sh
cd your-repo
forge init                       # forge.json from the tools this repo already uses; no opinions
forge preset list                # optional starting points
forge preset apply ts-web-poteto # copy one; you own the copy
forge check
forge verify                     # all features; or: forge verify pricing dashboard; or: forge verify --changed
```

Commit `forge.json`, `features.json`, `.forge/` (rules, baseline, scripts) and `.claude/skills/forge/`. Runs, evidence and the saved login stay local (`.gitignore`d).

### forge.json (version 2)

| Key | What |
|---|---|
| `checks` | The repository's checks: `{ name, command, format, pattern?, ratchet? }`. `format` is `eslint`, `oxlint`, `ruff` or `sarif` (JSON findings), `lines` (one finding per line, read with a regular expression with named groups `file`, `line`, `message`, optionally `rule`), or `exit` (pass/fail). Findings are ratcheted unless `ratchet: false` (then every finding fails). A tool that prints something it should not counts as a broken check, never as a pass. |
| `verifiers` | `{ name, kind: "browser" }` opens each feature's page on the dev server, follows its steps, records video and screenshots, flags console errors, 5xx responses and phone overflow. `{ name, kind: "command", command, server? }` runs your command per feature with `FORGE_FEATURE_ID`, `FORGE_FEATURE`, `FORGE_EVIDENCE_DIR`, `FORGE_DEV_URL`; exit 0 passes; it must save evidence (video, screenshots, terminal recordings, request/response logs). |
| `method` | `gate`, `ratchet`, `requireVerification`, `requireEvidence`, `protectConfig` (all on by default) and `protect` (paths agents may not touch at all). Only the owner changes it, in the app. |
| `dev` | `command` and `url` of the dev server, if the app has one. `services` (optional): extra processes the pages need, such as an API, as `[{ "name": "backend", "command": "…" }]`. Forge starts them itself for the page-opening part of every `forge verify` (an agent's and its own pre-merge check), after the dev server, each on a free port it picks for that run: `{port:<name>}` in `dev.command` and in every service command is filled with that port, `{port:dev}` with the dev server's (a service whose command lacks its own `{port:<name>}` is refused, so parallel checks never collide). A service is ready when it answers any HTTP request on `/` (180 s); its output is saved as `services/<name>.log` in the run's evidence; one that exits first, never answers or stops during the check fails the run with its last lines. Everything is stopped right after. A service's data must be per checkout (a SQLite file in the checkout, or a `worktree.setup` database), never a shared one. With services, every run signs in again (the saved 12-hour login belongs to another run's backend). Example: `"dev": { "command": "EXPO_PUBLIC_API_URL=http://127.0.0.1:{port:backend} npx expo start --web --port 8081", "url": "http://localhost:8081", "services": [{ "name": "backend", "command": "cd backend && python manage.py migrate && exec python manage.py runserver 127.0.0.1:{port:backend} --noreload" }] }`. |
| `features` | `discover: "next-app-router"` to find pages automatically, `trace: "ts-imports"` to follow imports from changed files, `aliases`. |
| `browser` | `auth` (login path and the env var names of the test user), `viewports` (`desktop`, `phone`), `ignoreConsole`. |
| `rules` | Options read by the repository's own rule files (for example the `ts-web-poteto` rules' allowed folders). |
| `agent.instructions` | Added to every agent task in this repository. |
| `worktree` | `setup`, `teardown`, `env`, `copy` for each agent task's worktree. |

Version 1 files are upgraded automatically (`forge init` writes the upgrade); checks, rules and recorded debt are kept.

### features.json

The product from the user's side. Each feature has an `id` and either a `path` (a screen) or `paths` (globs of the files it owns), an optional `verifier`, and optional `steps` for screens: `goto`, `click`, `fill {selector, value}`, `press {selector, key}`, `expectUrl` (regex), `expectText`, `expectVisible`, `wait`. `forge verify --changed` runs the features a change touches.

### Making rules

Corrections become rules in the repository's own tools: a rule for its linter (for oxlint or ESLint, a JavaScript plugin in `.forge/rules/local.mjs`), a Semgrep rule, or a small script check under `.forge/checks/` registered as a `lines` check. The app's rule forge and rule ideas do this for you; `forge baseline --add-rule <rule>` records a new rule's existing cases as debt.

## Walk through the app in 10 minutes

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

<p align="center">
  <img src="assets/mark.gif" alt="the forge mark: a six by six pixel fire, still burning" width="48">
</p>

<p align="center"><i>The mark is a live canvas, not a drawing: <code>FireMark</code>, six cells wide, the same flame mode the composer burns with.</i></p>

```sh
forge app --open        # builds on first run, then serves http://127.0.0.1:4545
```

From it you control every registered repository:

- **Overview**: pass rates, revert rate, lint debt and how much of it is paid down; run Verify (changed pages or everything), Check and Find new pages with live output; every run with its screenshots, video, console errors and new lint violations.
- **Agents**: start a Claude Code task (headless, with the forge stop hook), watch it live, read its summary, then **Merge**, **Send back** (continues the same session, in the same worktree, with your note), **Make a rule** from your note, or **Discard**. By default every task gets its own git worktree under `~/.forge/worktrees/<repo>/<task>` on a `forge/<id>-<slug>` branch from the checked-out branch, with the repo's ignored `.env*` files and the saved test login copied, `node_modules` copied copy-on-write (instant and independent on btrfs/XFS; hard links on other disks), any extra folders listed in `forge.json` `worktree.copy`, the repo's `worktree.setup` command (run in the new worktree with `FORGE_TASK`, `FORGE_WORKTREE`, `FORGE_DEV_PORT`; e.g. create a database copy for the task and point `.env` at it; `worktree.teardown` runs on merge or discard), `worktree.env` (extra variables for the agent, with `{port}` and `{task}` filled in, e.g. `{"E2E_PORT": "{port}"}` so each agent's e2e suite gets its own port; it cannot override forge or git settings), and its own dev server port (`FORGE_DEV_PORT`; `forge verify` never reuses a stranger's server on that port and moves to a free one, retrying if the port is taken), so several agents work on one repo at once. Build caches such as `.next` are not copied: they are tied to the original folder and made the first verify slower in measurements. Their runs land in the repo's history (`FORGE_RUNS_ROOT`), `--changed` and the stop hook compare against the task's starting commit (`FORGE_BASE`), and the stop hook only accepts verify runs from the task's own branch. Merge refuses uncommitted work and aborts cleanly on conflicts; after a merge or discard the worktree and branch are removed. Agent output is written to log files the app tails, so restarting the app (or the service) never loses a running agent.
- **New project** (sidebar): name, folder, a brief, and a model per role. Forge creates the git repository, sets it up, and starts a **team** on it.
- **Team** (per repository): a lead plans from your brief and writes you a report each round; workers build one task each in their own worktree (3 at once by default); an independent, read-only verifier checks each task against its acceptance criteria and ends with `VERDICT: PASS` or `FAIL`; on a pass, forge runs its own gate and merges (auto-merge can be turned off). A rejected task goes back to the same worker session with the problems; after 3 attempts it is stuck and reaches your inbox. The first task of an empty project is a `setup` task: the only kind allowed to define the project's own checks and verifiers in forge.json (never the method, never recorded debt). The lead asks you only decisions that are expensive to reverse; answer them on the board. When a model or its provider fails (quota, sign-in), forge pauses the team and says why instead of spending the task's tries.
- **Models**: every agent runs on Claude Code or OpenCode, with any model this machine offers. Pick the default in App settings, per task in Agents, and per role (lead, workers, verifier) on the team. Claude Code runs get a dollar cap and the stop hook; every run is watched the way Hermes watches its subagents: no stopwatch by default, but an agent with no progress for 7.5 minutes (20 while a command or model call is in flight) or past 250 tool calls is stopped, and a team sends it back to the same session to commit what works. Forge's gate checks every runtime's work before merging.
- **Talk to the lead** (Team tab): ask the lead anything, or tell it what to add, change or drop, any time, even while every agent is busy. It answers from the code and the plan in seconds and changes the board itself (adds or cancels tasks, records lasting requirements in the brief); it never edits code. Attach screenshots and files with the paperclip.
- **Health check**: on every pass of the team loop forge looks for a board that is stuck and acts on its own: it repairs what is safe (dependencies on tasks that do not exist, tasks pointing at vanished agents) and sends everything else to the lead with a precise description (nothing can start, a task waits for stuck work, a task never started in hours). The lead fixes it with its plan (rewiring dependencies, replacing or cancelling work). Each problem is raised at most once an hour and shows in the activity log as "Forge noticed…".
- **Keys**: when work needs a key or setting only you have (API keys, OAuth client IDs and secrets), the lead requests it with the variable name, the env file and where to find it. You enter it in the Team tab (hidden for secrets); forge writes it into that git-ignored env file in the repository and in every worktree, and refuses files git would commit. Values never go into agent instructions, the board or git; agents see only which keys are set. New worktrees copy `.env*` files from the top of the repository and one folder down (for example `mobile/.env`).
- **Attachments**: paste, drop or attach screenshots, PDFs and text files in a decision's conversation; the lead opens them before it answers (it reads images) and passes their paths to workers who need them. Files are kept in `~/.forge/app/uploads`.
- **Files to review**: any repository path an agent mentions (a mockup, a plan, an image) is a link that opens the committed file in the app, sandboxed with no scripts. Only files git tracks are shown; never ignored files such as `.env`, never dotfiles.
- **Features**: the app's map. Edit paths, sign-in, steps (one JSON step per line) and skip reasons; verify one or a selection.
- **Rules & debt**: switch rules and the stop hook on or off, see debt by rule and by file with its trend, and turn a correction into a lint rule (the rule forge: an agent writes it to `.forge/rules/local.mjs`, records existing cases as debt, proves it fires and commits).
- **Settings**: the method (owner switches and protected paths), the repository's checks and verifiers, dev server and feature options, the browser verifier, agent instructions and worktree hooks, presets to copy; update the setup or unregister the repo.
- **Automations**: things that run on their own, from templates or blank: verify every page each morning, garden lint debt nightly (an agent fixes a batch with proof), pick up GitHub issues with a label every few hours (one agent triages them together; issue text is treated as data; forge never writes to GitHub), a weekly review of repeated mistakes that proposes rules, find new pages. Daily at a time (this machine's clock, chosen weekdays) or every N hours; Run now, pause, edit.
- **Rule ideas**: reads the messages you wrote to Claude Code in this repository's checkouts, finds corrections a lint rule could enforce, and lists them with your own words as evidence; Make rule hands one to the rule forge.
- **Inbox**: only what needs you: finished agent work to review, failed agents, failing verification.
- **The fence**: every agent forge starts, and every command a repository defines (checks, verifier commands, dev servers, worktree hooks), runs inside bubblewrap in its own network namespace: no route to forge's own API or any other address of this machine (only the local ports you allow in App settings → Agent fence, such as a database), no `~/.forge`, `~/.ssh`, `gh` login or keyrings, its own processes only. Read-only agents work through a throwaway overlay. Workers get their own clone of the repository and cannot touch its config, hooks or main branch. A missing fence refuses work unless you allow unfenced agents.
- **Forge verifies merges itself**: before a team task merges, forge fetches the exact commit the verifier checked, verifies it in its own checkout made from your repository (dependencies from your checkout, never the agent's), runs the gate there, and merges that commit. A commit made after the verdict never merges; an agent's own verify runs never count.
- **The orchestrator acts**: it calls forge's own API through a tool server, the same routes your buttons use, inside an allowlist (message a lead, start or pause a team, retry a stuck task once, run checks, act on backlog ideas, read boards and runs). Each action shows as a card in its reply. Changes that are yours (a project's config, method, features, a team's brief or models) come as proposal cards with the before and after: Apply or Decline. It starts read-only helpers for research and reviews (3 at once, $2 each) and reads their results; a team lead can do the same in its own project.
- **Stop everything** (sidebar): no new agent, automation or merge starts until you press Start again; your own chats and buttons still work. Optionally stops the running agents too; their teams continue that work later without counting a failed try.
- **App settings**: where agents work (own clone per task, or in place one at a time), agent permission mode (edit files and run forge/npm/npx/node/git, or anything), model, whether in-place agents commit, desktop notifications.

**Memory.** `forge app --install` writes the service with `MemoryMax` = half the machine's memory (total − 4 GiB was tried and starved the owner's other programs), `MemorySwapMax=0` (swap is not counted in the limit; a runaway check would swap instead of being killed) and `OOMPolicy=continue`: forge and everything it starts share one limit, so when forge runs out the kernel kills inside forge (normally a check's browser or dev server, which then fails like any failed check), never your other programs. Forge starts no agent and no pre-merge check while free memory is below `memoryFreeGB` in `~/.forge/app/settings.json` (default 2 GiB, no screen for it yet; the team waits without spending a try). Only one browser check (dev server, services, browser) runs at a time on the machine (a lock in `~/.forge.locks/`): an agent's `forge verify` waits for it and for free memory at most `checkWaitMinutes` (default 15), then stops ("run it again later"); forge's pre-merge check never waits and retries on the next pass. A `forge verify` you run by hand takes no lock. Processes left in forge's limit by crashed runs show in App settings with a Stop button.

It listens on 127.0.0.1 by default. Writes need an `x-forge` header, so other websites cannot drive it. A request counts as local only when it comes from this machine with a local Host, so DNS rebinding gets nothing. To use it from your phone: set a password in App settings → Remote access (salted hash; sessions are HttpOnly cookies stored hashed), then `forge app --install --host 0.0.0.0`. Remote devices must sign in; only this machine can change the password.

Agents have a budget: a cap per task (Claude Code's `--max-budget-usd`) and a daily cap per repository; spend shows on Overview and Agents. Agents can never push: their git has every push URL rewritten to an invalid one, and `git push`, `git remote` and `git config` are disallowed tools. Per-repository agent instructions (Settings → Agents) are added to every task and override AGENTS.md/CLAUDE.md, e.g. "skip the workflow that waits for a human".

### The company plan

Forge is growing into a software company that builds and ships for you (`docs/designs/forge-company.md`): a chief of staff you talk to, departments (engineering, QA, security, operations, product research, and custom ones you approve), projects it can create within limits you set, and a ship policy per repository that says how far a verified change travels (a pull request, landing on GitHub's main after CI, staging, production with your approval). Agents never push; only forge's release code will, after the gate, as far as the policy allows. Until that phase ships, nothing pushes. Then the phone (an installable web app over Tailscale) and a desktop app.

## What broke

Both of these were found by an outside audit that ran the CLI on a deliberately broken repo, not by this suite. Both are fixed, and each one now has a test.

| What a person did | What forge said before | What it says now |
|---|---|---|
| hand-edited `forge.json` with a check missing its `name` | `forge: Cannot read properties of undefined (reading 'file')` | `forge.json checks[0]: needs a string name` |
| `forge preset apply ts-web-poteto` in a repo with no `forge.json` | `forge: ENOENT: no such file or directory, open '…/forge.json'` | `no forge.json in …: run forge init first` |

The first one was two faults stacked: `parseOutput` returned `undefined` for an unknown format, and the ratchet then counted findings that were not there. A hand-edited file is a boundary, so `loadConfig` now validates every check (name, command, format) and names the entry that is wrong, and `parseOutput` refuses an unknown format instead of passing silently. The second was `applyPreset` reading `forge.json` directly instead of going through the same guard every other command uses.

Both live in `test/config-errors.test.ts`: five tests, including the exact files above, so the messages cannot drift back into stack traces.

## Known limits

- **The fence suite needs a real Linux fence.** Forge runs agents and repository commands inside bubblewrap + pasta. On GitHub's hosted runner pasta cannot create its namespace (`RTNETLINK answers: File exists`), so `available()` fails there and every test that needs a live fence returns early with a `skipped: ...` line in the log. On a machine with `bubblewrap` and `passt` installed (this one), all 151 run and pass.
- **One test is excluded in CI**, by name and in the open: `jobs::tests::a_restart_decides_each_job_from_its_pid_and_log` spawns a process and expects forge to see it alive after a reload. On the runner that process reads as gone every time while the rest of the suite passes. The workflow step says so in its name; locally it runs and passes.
- **The app's UI is not covered by CI.** `forge app` builds a release binary and a browser bundle; the suite covers the CLI and the app's server routes, not the React screens.
- **`forge check` on this repository is not green today**: `types` fails and the ratchet reports new problems from work in progress. CI runs the test suites, not `forge check` on forge itself.

## Develop

```sh
npm test         # node:test (checks and formats, ratchet, gate protections, verifiers, presets, detection) + cargo test (app)
npm run app:deploy && systemctl --user restart forge-app   # build, copy to the service's own ~/.local/share/forge/bin/forge-app, restart
npm run typecheck
```

## License

MIT or Apache-2.0, at your choice. See `LICENSE-MIT` and `LICENSE-APACHE`.
