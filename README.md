<p align="center">
  <img src="assets/lockup.png" alt="forge" width="300">
</p>

The quality gate for coding agents. A Rust runtime, a Node CLI, and a local app for every repository it watches. It turns a correction into a check, and makes that check impossible for an agent to get around.

[![CI](https://github.com/Ahmed-chouaya/forge/actions/workflows/ci.yml/badge.svg)](https://github.com/Ahmed-chouaya/forge/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/Ahmed-chouaya/forge?label=release)](https://github.com/Ahmed-chouaya/forge/releases)
[![license](https://img.shields.io/badge/license-MIT%20or%20Apache--2.0-blue)](LICENSE)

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

Run the engine on a trusted Linux, macOS or Windows computer. Work locally in a browser or the [desktop client](#desktop-client). The [Android and iOS apps](#phone-access) control that same engine remotely. Keep the computer awake and connected.

### Choose an engine host

Every local process can reach the owner interface without signing in. Use a dedicated account on a computer where you trust all local users. Keep the checkout in place after installing. All hosts need Git, Node 24 or newer, npm, stable Rust and a native C toolchain.

| Host | Agent requirements |
|---|---|
| Linux | bubblewrap 0.11+, pasta from passt, iproute2, working user and network namespaces and overlays |
| macOS | Xcode command line tools and the system `sandbox-exec` utility |
| Windows | Git for Windows, Visual Studio C++ build tools and a Windows build with Microsoft MXC ProcessContainer support |

Check **App settings → Agent fence** before starting work. The Mac and Windows ports are experimental. They refuse agent work if the native sandbox is unavailable. Windows Server can run the interface without supporting isolated jobs. No Linux guest is required.

Use a native agent executable on PATH. Windows commands use `cmd.exe` semantics. A development server must accept the configured port in its command or via `PORT`. The Windows sandbox routes HTTP clients through a checked proxy. Tools that ignore proxy settings or require raw connections to local databases may fail. A missing capability stops the job. Interrupted jobs on macOS and Windows are marked failed on engine restart so that you can check the checkout before retrying.

### Install on Windows

In PowerShell, run the installer from the checkout. It installs the Windows sandbox SDK under `src/windows` and probes the OS capability.

```powershell
git clone https://github.com/Ahmed-chouaya/forge.git
Set-Location forge
.\install.ps1
forge.cmd app --open
```

### Install on Linux or macOS

```sh
git clone https://github.com/Ahmed-chouaya/forge.git && cd forge && ./install.sh
```

The installer checks prerequisites, installs dependencies and the headless browser, links `forge` and builds the app. With a systemd user session it starts a user service. Otherwise run `forge app` and leave it running. Install Claude Code or OpenCode on this host for agent work. For manual installation, run the following on Linux.

```sh
npm install && npm link   # puts `forge` on your PATH
npx playwright install --only-shell chromium
forge app --open          # the local app, http://127.0.0.1:4545
```

Browser verification also needs Chromium's system libraries. On a fresh Linux VM where Playwright supports installing them, run `npx playwright install-deps chromium` with permission to install system packages.

### Connect from a computer

On a trusted single-user computer with OpenSSH, replace `user@linux-host` with the SSH login for your VM or Linux host. Run this in PowerShell or a terminal and leave it open.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:4545:127.0.0.1:4545 user@linux-host
```

Open `http://127.0.0.1:4545` in the browser on that computer. Add repositories by their paths **on the engine host**. The tunnel grants local owner access to processes on your computer. Close it when finished. Keep port 4545 private. On shared devices use [remote sign-in](#phone-access).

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
| `dev` | Agents may change this section without approval only through a setup-fix task. Forge tests the proposed setup on main with your existing checks and features unchanged. At least one targeted failure must pass and nothing that passed may fail. Only then does Forge commit the fix as `forge`. The other rules and checks stay under your control. `command` and `url` of the dev server, if the app has one. `services` (optional): extra processes the pages need, such as an API, as `[{ "name": "backend", "command": "…" }]`. Forge starts them itself for the page-opening part of every `forge verify` (an agent's and its own pre-merge check), after the dev server, each on a free port it picks for that run: `{port:<name>}` in `dev.command` and in every service command is filled with that port, `{port:dev}` with the dev server's (a service whose command lacks its own `{port:<name>}` is refused, so parallel checks never collide). A service is ready when it answers any HTTP request on `/` (180 s); its output is saved as `services/<name>.log` in the run's evidence; one that exits first, never answers or stops during the check fails the run with its last lines. Everything is stopped right after. A service's data must be per checkout (a SQLite file in the checkout, or a `worktree.setup` database), never a shared one. With services, every run signs in again (the saved 12-hour login belongs to another run's backend). Example: `"dev": { "command": "EXPO_PUBLIC_API_URL=http://127.0.0.1:{port:backend} npx expo start --web --port 8081", "url": "http://localhost:8081", "services": [{ "name": "backend", "command": "cd backend && python manage.py migrate && exec python manage.py runserver 127.0.0.1:{port:backend} --noreload" }] }`. |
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
- **A broken setup costs no tries** (docs/designs/bar-and-plumbing.md): before forge counts a failed pre-merge check, or a verifier's `VERDICT: SETUP <features and checks>` ("the code is right; how forge starts the app is not"), it checks whether main fails the same features or checks (results cached per main commit, bar and `dev`). If it does, the task is **held**: no try spent, it waits for a **"Fix forge's setup"** task forge adds and runs first. That task's agent may change only `dev`, in its own clone; the team's verifier reviews the change with a fixed checklist; forge proves it on main and commits it as `forge` (one line in the activity log: "Forge fixed its setup …"). Held tasks are then verified again without being rebuilt. A failure only a code change can fix (a check, a command verifier without a dev server) goes to the lead to replace with a code task. A task is held at most twice; a third setup fix within 7 days waits for you. Forge also checks every feature and check on main when you register a repository and after you change `dev`.
- **The bar is stricter**: agents may add features and append steps, but never change, reorder, remove or skip an existing feature's steps, delete features.json, or edit `.forge/checks/**`. Forge commits its own writes to your checkout (settings saves, "Update forge setup") as `forge`, locally, so they never block merges; files you had already changed are left alone. A failed check always says why (its last lines, exit code or signal, or that the memory limit killed it).
- **Choosing a model.** Set the default in App settings or choose a model for one chat, task or team role. Forge stops a run after 250 tool calls or 7.5 minutes without progress by default. Claude Code has its own stop hook, spending and session controls. Every runtime's work must pass Forge's checks before merging.
- **OpenCode 2.5.** Install the CLI on PATH or in `~/.opencode/bin`. Choose an OpenCode entry tagged **free** for an anonymous run. The provider receives task content. Capacity can change, and an unavailable model fails without a paid fallback. For built-in providers such as OpenCode Go, use `opencode auth login` with an API key. Allow up to ten minutes for the catalog to refresh. OAuth, environment-only keys and custom provider plugins or endpoints are unsupported. Connected runs can cost money. Forge stops at the first reported step reaching the budget, so a run can exceed it.
- **OpenCode privacy.** Each run requires the host sandbox and starts with a temporary home. Only the chosen connected provider's active key enters it. Its commands can read that key, so use trusted projects. Project OpenCode settings and custom worktree environment variables are excluded. A follow-up uses Forge's recent chat or task handoff and available checkout. Native OpenCode history disappears after the job.
- **Talk to the lead** (Team tab): ask the lead anything, or tell it what to add, change or drop, any time, even while every agent is busy. It answers from the code and the plan in seconds and changes the board itself (adds or cancels tasks, records lasting requirements in the brief); it never edits code. Attach screenshots and files with the paperclip.
- **Health check**: on every pass of the team loop forge looks for a board that is stuck and acts on its own: it repairs what is safe (dependencies on tasks that do not exist, tasks pointing at vanished agents) and sends everything else to the lead with a precise description (nothing can start, a task waits for stuck work, a task never started in hours). The lead fixes it with its plan (rewiring dependencies, replacing or cancelling work). Each problem is raised at most once an hour and shows in the activity log as "Forge noticed…".
- **Keys**: when work needs a key or setting only you have (API keys, OAuth client IDs and secrets), the lead requests it with the variable name, the env file and where to find it. You enter it in the Team tab (hidden for secrets); forge writes it into that git-ignored env file in the repository and in every worktree, and refuses files git would commit. Values never go into agent instructions, the board or git; agents see only which keys are set. New worktrees copy `.env*` files from the top of the repository and one folder down (for example `mobile/.env`).
- **Attachments**: paste, drop or attach screenshots, PDFs and text files in a decision's conversation; the lead opens them before it answers (it reads images) and passes their paths to workers who need them. Files are kept in `~/.forge/app/uploads`.
- **Files to review**: any repository path an agent mentions (a mockup, a plan, an image) is a link that opens the committed file in the app, sandboxed with no scripts. Only files git tracks are shown; never ignored files such as `.env`, never dotfiles.
- **Features**: the app's map. Edit paths, sign-in, steps (one JSON step per line) and skip reasons; verify one or a selection.
- **Rules & debt**: switch rules and the stop hook on or off, see debt by rule and by file with its trend, and turn a correction into a lint rule (the rule forge: an agent writes it to `.forge/rules/local.mjs`, records existing cases as debt, proves it fires and commits).
- **Settings**: the method (owner switches and protected paths), the repository's checks and verifiers, dev server and feature options, the browser verifier, agent instructions and worktree hooks, presets to copy; update the setup or unregister the repo.
- **Automations**: things that run on their own, from templates or blank: verify every page each morning, garden lint debt nightly (an agent fixes a batch with proof), pick up GitHub issues with a label every few hours, a weekly review of repeated mistakes that proposes rules, find new pages. Daily at a time (this machine's clock, chosen weekdays) or every N hours; Run now, pause, edit. **Routines** belong to a department: "Start a department researcher" (a read-only researcher; the result lands in the idea list, marked as outside text), "Message the lead" (the lead plans tasks from it, as from any message that is not yours), and GitHub issues. A routine runs only while its department is on, covers the project and its permission allows the action; otherwise it is skipped and says why.
- **GitHub issues become planned tasks**: new issues with the label are queued for the project's lead, who plans from them in a separate one-time, read-only run with no forge tools. The issue text never enters the lead's chat, reports or brief; each task planned from it shows "Planned from outside text: GitHub issues #12 #13". A failed run is tried once more; a project without a team skips with a note. Forge never writes to GitHub.
- **Headquarters** (the home page): the latest daily briefing, an "Open Needs you" button when something waits, and the departments. **Departments**: Product and research (`research`), Maintenance and Support and intake (`plan`: may also message leads and plan GitHub issues), Office of the chief (the briefing), plus Engineering, Quality and Release (what forge already does, always on). Each department page has its switch, model, projects and routines with Run now; custom departments come from the chief as proposals you apply (`~/.forge/app/company.json`).
- **The daily briefing**: at 07:00 the chief writes a short briefing in the chat "Briefing" (what merged, what is in progress, what waits for you, what it created), on Office of the chief's model, in a fresh turn that can only read. Every turn in that chat only reads; to act, start a new chat. Switch it off or change the time on Office of the chief.
- **Rule ideas**: reads the messages you wrote to Claude Code in this repository's checkouts, finds corrections a lint rule could enforce, and lists them with your own words as evidence; Make rule hands one to the rule forge.
- **Inbox**: only what needs you: finished agent work to review, failed agents, failing verification.
- **The Linux fence**. Every agent forge starts, and every command a repository defines (checks, verifier commands, dev servers, worktree hooks), runs inside bubblewrap in its own network namespace: no route to forge's own API or any other address of this machine (only the local ports you allow in App settings → Agent fence, such as a database), no `~/.forge`, `~/.ssh`, `gh` login or keyrings, its own processes only. Read-only agents work through a throwaway overlay. Workers get their own clone of the repository and cannot touch its config, hooks or main branch. A missing fence refuses work unless you allow unfenced agents.
- **Forge verifies merges itself**: before a team task merges, forge fetches the exact commit the verifier checked, verifies it in its own checkout made from your repository (dependencies from your checkout, never the agent's), runs the gate there, and merges that commit. A commit made after the verdict never merges; an agent's own verify runs never count.
- **The chief of staff acts** (the home chat, formerly the orchestrator): it calls forge's own API through a tool server, the same routes your buttons use, inside an allowlist (message a lead, start or pause a team, retry a stuck task once, run checks, act on backlog ideas, read boards and runs). In a turn your message started it also creates projects, registers repositories and starts teams, only inside your projects folder, never a repository on your never-ship list (by path, a folder inside it, or its `origin` URL), and within its limits per rolling 24 hours (2 new projects, 4 new teams by default; App settings → Chief of staff). It adds, changes and removes only its own routines, in departments that allow them. Each action shows as a card in its reply, with a link to the new project's settings. Changes that are yours (a project's config, method, features, an existing team's brief or models, new or changed departments) come as proposal cards with the before and after: Apply or Decline. It starts read-only helpers for research and reviews (3 at once, $2 each) and reads their results; a team lead can do the same in its own project.
- **Release: shipping by pull request** (the Release tab, `docs/designs/forge-company-c2a.md`). Every project starts at **Local**: forge merges on this machine and nothing leaves it. Set **Level** to **Pull request** and forge first checks: your never-ship list is not empty and does not name the project, the method's gate, verification and config protection are on, `origin` is on GitHub, `gh` is signed in, and GitHub has the base branch. It lists the commits your main has that GitHub lacks (they stay here; forge never builds on them) and warns that GitHub's checks on forge's branches must not get secret values. A project with no GitHub repository is offered a new private one under your `gh` login, with all of main uploaded once. From then on, for that project:
  - each task that passes its checks is pushed as exactly the commit forge verified to the task's own `forge/…` branch, and a pull request is opened with the task, its acceptance criteria and the checks (never the agents' free text). The task shows "Pull request #N open"; dependent tasks wait until someone merges it on GitHub, in any way; within a minute forge sees it, the task is done and this machine's main moves forward to GitHub's, only when that loses nothing (fast-forward, clean checkout, no clash with an ignored file);
  - forge works from the last GitHub version it accepted (`refs/forge/github/<base>`), never from your main;
  - a task touching `.github/**`, `**/auth/**`, `**/migrations/**` (the list is yours), forge's settings files or your protected paths waits for your **Ship it** (on its run page) before anything is pushed; so can tasks planned from GitHub issues or research;
  - a change carrying commits from your local branches goes back to the lead; a change containing a value from the Keys panel goes back to the worker; GitHub refusing a push (the branch holds other commits) goes to the lead: forge never force-pushes and, at Pull request, never pushes to main;
  - if someone changes forge's settings files on GitHub, forge keeps working from the version before until you press **Accept GitHub's version** (merged tasks after it wait); if GitHub's history is rewritten or the method is loosened, shipping stops until you press **Resume shipping**;
  - only forge's own process talks to GitHub, with your `gh` login; agents never hold it. Every push and PR is in the release log, and each step asks GitHub first, so a crash never repeats one. State: `~/.forge/app/ship/<repo>.json`.
- **Release: landing on main** (Level **Land on main**, `docs/designs/forge-company-c2b.md`). The same check as for Pull request runs, plus one: if GitHub protects the base branch (branch protection or a ruleset), forge refuses and the project stays at Pull request. Forge still opens the PR, then waits for CI on that exact commit and moves GitHub's base forward to exactly it (a fast-forward, never an overwrite, never on a protected branch); the task is done, its dependents start and this machine's main follows. Nobody presses anything.
  - **CI rules**: **Required checks** (one name per line) must each succeed; empty means every check that runs must succeed, skipped ones ignored, at least one success, and green must hold for two looks a minute apart (naming checks is safer). **CI before landing: No CI** lands right after forge's own checks. A failed GitHub Actions check is rerun once; if it fails again the task goes back to its worker with CI's last log lines (lines holding a Keys or env-file value, or its base64, are removed), one try spent. Checks of other services are not rerun.
  - **GitHub's main moved** (usually another task landed first): forge combines the task with the new main itself, in its own checkout with no agent configuration, writes the merge commit as `forge`, checks it itself and waits for CI again; no agent runs. A conflict sends the task back to its worker (no try spent). A task that touches the ask list asks for your Ship it again, because its commit is new.
  - **Handed to you**: CI silent for 60 minutes, a required check skipped, or main moved 3 times from outside forge while the task waited. The PR stays open and the task waits in Needs you: press **Ship it** on its run page (after a CI reason forge lands the checked commit without CI; after the moves it starts counting again), or merge or close the PR on GitHub. A PR whose branch someone changed on GitHub, or a base that became protected, stops at the pull request for people to merge. Agent jobs you start by hand and tasks planned from outside text stop at a pull request too (outside text can be set to land).
  - One landing per project per minute, one release action at a time under the merge lock; the team's merge queue pauses between items to let it through. To go back to the C2a binary, set every Land on main project to Pull request first.
- **Release: deploys, health and rollback** (card **Deploys** on the Release tab, `docs/designs/forge-company-c3.md`). One line per environment (at most 5): a name, the GitHub branch the host deploys from, a health URL (required; forge judges a deploy only by it), optionally the environment name the host reports to GitHub, a watch window (30 minutes by default) and the failed checks before an alert (3). Forge holds no host password: the host deploys the branch, forge pushes it with your `gh` login.
  - **After each landing** (staging): forge moves the branch to the newest landed commit once the previous watch ends and any notice is cleared. **When you press** (choose this for production) requires **Ship to <name>** for forward deploys and offers the newest landed commit. Automatic rollback still applies. A line on the base branch is only watched: every landing goes live there and forge never rolls main back. Branches move forward only at Land on main and only to commits forge landed; a branch forge cannot fast-forward (after a rollback) gets a new commit on top with exactly the landed commit's files.
  - **Watching**: forge waits until it sees the new commit live (from the host's GitHub deployments when the environment is named, else from a commit in the health answer), then checks the health URL once a minute for the window, with curl (no redirects, 10 seconds, 1 MB, no credential, the answer never stored). A window that passes with the last check healthy makes the commit the line's **last good commit**. If forge stops or the machine sleeps over 15 minutes, the window starts again. The watch only starts once forge identifies the live commit. Failed health checks during that watch count even if the host stops reporting a commit. A different live commit ends the watch.
  - **Rollback**: on an alert forge puts the last good commit's files back with a new commit on top (checked before the push, never a force push), but on its own only at Land on main, not held, Stop everything off, when no ask-list path would be undone (list your migrations folder), there is a last good commit, the failing deploy is not itself a rollback and nobody else pushed to the branch. Otherwise a notice waits on the Release tab and in Needs you, with **Roll back to <commit>** when there is a commit to go back to, and **Dismiss**; the 07:00 briefing is told to mention it. Forge never moves a line by itself to the commit that just failed there, and an automatic line does not move while a notice waits.
  - Forge asks before automatically moving a deploy branch someone else changed. A manual move that would replace divergent work requires a second press. Protected branches are never pushed. Going back to the C2b binary: remove every deploy line first.
- **Stop everything** (sidebar): no new agent, automation or merge starts until you press Start again; your own chats and buttons still work. Optionally stops the running agents too; their teams continue that work later without counting a failed try.
- **App settings**: where agents work (own clone per task, or in place one at a time), agent permission mode (edit files and run forge/npm/npx/node/git, or anything), model, whether in-place agents commit, desktop notifications, and the chief of staff's projects folder, never-ship list and limits.

**Memory.** `forge app --install` writes the service with `MemoryMax` = half the machine's memory (total − 4 GiB was tried and starved the owner's other programs), `MemorySwapMax=0` (swap is not counted in the limit; a runaway check would swap instead of being killed) and `OOMPolicy=continue`: forge and everything it starts share one limit, so when forge runs out the kernel kills inside forge (normally a check's browser or dev server, which then fails like any failed check), never your other programs. Forge starts no agent and no pre-merge check while free memory is below `memoryFreeGB` in `~/.forge/app/settings.json` (default 2 GiB, no screen for it yet; the team waits without spending a try). Only one browser check (dev server, services, browser) runs at a time on the machine (a lock in `~/.forge.locks/`): an agent's `forge verify` waits for it and for free memory at most `checkWaitMinutes` (default 15), then stops ("run it again later"); forge's pre-merge check never waits and retries on the next pass. A check of main or a setup-fix proof that opens more than 3 features (a full Systms check peaked at 5.1 GB) starts only with `memoryFreeGB` plus 5 GiB free and 5 GiB of room inside forge's own limit; one killed by the memory limit never counts as a result and pauses that repository's main checks for 15 minutes. A `forge verify` you run by hand takes no lock. Processes left in forge's limit by crashed runs show in App settings with a Stop button.

The app listens on `127.0.0.1:4545`. It requires a loopback connection, a local Host and an `x-forge` header on writes. Each engine needs its own `FORGE_HOME`. The old `--host` option now warns and stays local. Reinstall any old service unit to remove the flag. To use another device, see [phone access](#phone-access).

Agents have a budget: a cap per task (Claude Code's `--max-budget-usd`) and a daily cap per repository; spend shows on Overview and Agents. Agents can never push: their git has every push URL rewritten to an invalid one, and `git push`, `git remote` and `git config` are disallowed tools. Per-repository agent instructions (Settings → Agents) are added to every task and override AGENTS.md/CLAUDE.md, e.g. "skip the workflow that waits for a human".

### Phone access

1. Start the engine on its standard port. Install Tailscale on both devices and sign in to the same private network. The network needs MagicDNS and HTTPS. The certificate puts the machine’s DNS name in public certificate logs. **Never enable Funnel for Forge.** Anyone with access to the network can reach the sign-in page unless your network policy restricts it.
2. On the engine, open **App settings → Remote access**. Set a new password of at least 12 characters. Old network passwords and sessions expire on upgrade. Select **Set up Tailscale**. Forge checks for conflicts and asks [Tailscale Serve](https://tailscale.com/kb/1312/serve) to map HTTPS port 8443 to `http://127.0.0.1:4547`. Other ports stay untouched. Use **Verify Tailscale** to check the mapping again and see the link.
3. Select **Pair device**. Scan with **Scan QR code** in the native Forge app or use your phone’s camera to sign in to a browser. The code works once for two minutes. Keep it private and check the device that appears on the computer. If you don’t recognize it, remove it immediately. For manual sign-in use the verified link and password. In the browser you can choose Add to Home Screen. The installed app may need its own sign-in. **Needs you** accepts the first final answer to each decision. The team page lets you reopen it. In App settings, **Enable alerts** requests notification permission. On iPhone open the installed app first. Alerts use generic titles. Missing permission or a missed alert does not hide work from the inbox.
4. A signed-in device can control projects, jobs and releases. On the engine, **Refresh devices** lists sign-ins by an unverified Tailscale label, short ID and last use. Paired devices expire after 30 days of inactivity. Password sign-ins expire after 30 days. **Remove device** revokes one. Changing the password revokes all. Already dispatched messages may arrive.

**Turn off remote access** denies new remote calls. The Serve mapping persists when Forge stops. Before retiring the engine, inspect `tailscale serve status`. Only if 8443 still serves this Forge instance, remove that mapping with `tailscale serve --https=8443 off`. If setup fails after creating a mapping, use the same check. Another local program could otherwise use the port while Forge is down. Do not reset other services.

If the Tailscale service denies setup, have the host administrator inspect `tailscale serve status`. When 8443 is free, they can run `tailscale serve --bg --https=8443 http://127.0.0.1:4547` with administrator privileges. Then select **Verify Tailscale**. Keep the owner port 4545 private.

### Android and iOS apps

Build the bundled connection screen once with `npm --prefix web ci` and `npm --prefix web run build`. Both apps use the system web view to display Forge from the selected private host.

- **Android 9+** with JDK 17, SDK 36 and Gradle 9.4.1. Run `gradle -p mobile/android assembleDebug`. Install the debug APK from `mobile/android/build/outputs/apk/debug/` on your test device.
- **iOS 16+** with Xcode and XcodeGen on macOS. Run `mobile/ios/build.sh` to build for Simulator. For an iPhone, open `mobile/ios/Forge.xcodeproj`, choose your development team and device, and sign and run from Xcode.

Follow steps 1 and 2 under [phone access](#phone-access). On the computer choose **Pair device**, then tap **Scan QR code** in the app. Allow camera access and point it at the code. Forge remembers this computer. To switch, use **App settings → Connected computer → Change computer**. If you can’t use the camera, paste the verified link into **Private link**, tap **Connect**, then sign in. Open Chat to send a prompt. After a disconnect, reconnect and check the conversation before sending again. For background Web Push alerts use the installed browser app. The native builds do not register for APNs or FCM. Update the engine before connecting. Both apps check the Forge response header before displaying the login page. Always check the machine name yourself.

### Desktop client

On Windows or macOS run `cargo build --release --locked --manifest-path desktop/Cargo.toml` and start `desktop/target/release/forge-desktop` (with `.exe` on Windows). Keep the engine running separately.

#### Linux desktop

Run `./desktop/install.sh` from this checkout. It needs Rust, a C toolchain, pkg-config, GTK 3 and WebKitGTK 4.1 development files. The client uses `notify-send` for native alerts and a running notification service. A tray also needs an AppIndicator library, `gdbus` and a panel with a StatusNotifier host. Without a tray the menu stays in the window and closing it quits the client.

Start the Forge engine first. Open **Forge** from the application menu, or run `~/.local/bin/forge-desktop`. It connects to `http://127.0.0.1:4545`. To use another local port or your verified HTTPS Tailscale link, pass that address as its only argument. Trust the destination before signing in. Select **Reload** after restarting the engine. **Start at login** remembers this address and starts the client only. With a tray, close hides the window and **Needs you** shows the inbox count. **Quit Forge desktop** leaves the engine running.

To remove the client, turn off Start at login and quit it. Remove `~/.local/bin/forge-desktop`, `applications/forge-desktop.desktop` and `icons/hicolor/64x64/apps/forge-desktop.png` under the user data folder (normally `~/.local/share` for the latter two). Remove `autostart/forge-desktop.desktop` under the user config folder if present. Revoke any remote sign-in on the engine.

### Department triggers

Open a project’s Automations tab and choose **When something happens**. Each trigger acts only while the department is enabled and allowed to work on the project.

| Event | What Forge does | Limit per 24 hours |
|---|---|---|
| Main fails Check or Verify | Recheck the affected units and queue one repair if still failing | 3 |
| A task is stuck | Ask a read-only helper to report to the lead once per eligible task | 5 |
| A GitHub issue gets the label | Send matching open issues to the lead, including existing issues on the first look | 10 batches |
| New errors in Sentry | Send new unresolved errors with at least five events to the lead | 5 batches |

Forge checks local events every 30 seconds and remote sources every five minutes. The first look records existing failures, stuck tasks and qualifying errors without acting on them. Only a team that finished its brief can wake for repairs. A team you pause stays paused. Daily review, dependency upgrades, flaky tests and lint cleanup are opt-in templates.

Set the Sentry address and read-only token under App settings → Error tracker, then use the project slug `org/project`. Forge stores the token in `~/.forge/app/secrets.json` with owner-only permissions. Tracker reports use the outside-text shipping limit and require a reproducing test. They cannot roll back a deployment. The tracker reads up to 100 issues per look and remembers up to 500 error IDs.

While a trigger is enabled, ordinary Claude starts stop five percentage points below the weekly share by default. Fixes can use those five points up to the same ceiling. Change **Kept for fixes (points)** to adjust this. Usage comes from the latest Claude report. Running agents can finish and consume more, so this limit on starts cannot guarantee an exact remaining balance.

### The company plan

Forge is growing into a software company that builds and ships for you (`docs/designs/forge-company.md`): a chief of staff you talk to, departments (engineering, QA, security, operations, product research, and custom ones you approve), projects it can create within limits you set, and a ship policy per repository that says how far a verified change travels (a pull request, landing on GitHub's main after CI, staging, production with your approval). Agents never push; only forge's release code does, after the gate, as far as the policy allows. Levels Pull request and Land on main, and deploys with health checks and rollback, are built (Release tab, above); department triggers and Sentry intake are available in Automations. The phone and desktop clients share the same inbox and engine.

## What broke

Both of these were found by an outside audit that ran the CLI on a deliberately broken repo, not by this suite. Both are fixed, and each one now has a test.

| What a person did | What forge said before | What it says now |
|---|---|---|
| hand-edited `forge.json` with a check missing its `name` | `forge: Cannot read properties of undefined (reading 'file')` | `forge.json checks[0]: needs a string name` |
| `forge preset apply ts-web-poteto` in a repo with no `forge.json` | `forge: ENOENT: no such file or directory, open '…/forge.json'` | `no forge.json in …: run forge init first` |

The first one was two faults stacked: `parseOutput` returned `undefined` for an unknown format, and the ratchet then counted findings that were not there. A hand-edited file is a boundary, so `loadConfig` now validates every check (name, command, format) and names the entry that is wrong, and `parseOutput` refuses an unknown format instead of passing silently. The second was `applyPreset` reading `forge.json` directly instead of going through the same guard every other command uses.

Both live in `test/config-errors.test.ts`: five tests, including the exact files above, so the messages cannot drift back into stack traces.

## Known limits

- **Linux** runs the full Node and Rust suites. Live isolation checks require working kernel support.
- **macOS and Windows** run native smoke tests on disposable data. CI checks the embedded engine, a private setting, Git, file reads and browser startup. On capable hosts it also tests isolated commands, access to local ports and a scripted chat. The sandbox uses disposable project copies for read-only jobs. Large repositories require additional disk space. Windows network rules restrict outbound connections. MXC grants private-network inbound capability for host loopback access, so use a trusted network and host firewall.
- **Mobile** CI builds a debug APK and launches the iOS simulator. Signing for distribution, external providers, notifications and testing on physical devices require separate verification.

## Develop

```sh
npm test         # node:test (checks and formats, ratchet, gate protections, verifiers, presets, detection) + cargo test (app)
npm run app:deploy && systemctl --user restart forge-app   # build, copy to the service's own ~/.local/share/forge/bin/forge-app, restart
npm run typecheck
```

For a checkout with dependencies installed, run the client and integration checks from the root.

```sh
npm --prefix web run build
cargo build --locked --manifest-path app/Cargo.toml
cargo test --locked --manifest-path app/Cargo.toml
node --test test/*.test.ts
npx tsc --noEmit
npx tsc --noEmit -p web
cargo build --release --locked --manifest-path app/Cargo.toml
npx playwright install chromium
node test/phone-smoke.mjs
npm run test:e2e
cargo test --release --locked --manifest-path desktop/Cargo.toml
```

The phone check uses full Chromium, OpenSSL, a temporary local HTTPS proxy and an isolated engine. A simulated push subscription and a synthetic browser event keep notification testing local. The original Linux checks and owner-device limits are recorded in [the client design](docs/designs/forge-company-c5-c6.md).

## License

MIT or Apache-2.0, at your choice. See `LICENSE-MIT` and `LICENSE-APACHE`.
