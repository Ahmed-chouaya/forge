# Working on forge

Forge is the owner's product: the best environment for building software at scale and speed while keeping quality
(target: poteto's 11,000 PRs a month at a 0.5% revert rate). Long term it works like a company of engineers, 24/7:
building, improving, researching, suggesting ideas, auto-fixing through PRs, and asking the owner only architectural
decisions. The owner acts as CEO: reads reports and decides, does not manage details.

Read `README.md` (what exists) and `docs/PLAN.md` (phases) first.

## The owner's principles (do not drift from these)

- **Method is strict, content is free.** Forge enforces poteto's method for agents (corrections become deterministic
  checks, ratchet: debt only goes down, agents prove their work with checks, verification and evidence, agents cannot
  change what constrains them). Agents can never break it; the owner can loosen it per repository. Tools and rules are
  per team or repo. Never hard-code a stack or poteto's own rules; presets are optional copies only.
- **Verification goes through the app and saves evidence** (video whenever there is a screen). A separate machine or
  sandbox per agent is wanted later (Phase 2).
- **All UI uses the Pyre design system** (`web/src/pyre`, read its `DESIGN.md`): black, square, mono, fire only on
  actions and progress, one lit primary button per screen, Silkscreen only for headings and buttons. New components
  are built in the same style and added to `web/src/pyre/components`, and only after the owner approved an HTML
  mockup of them: Pyre grows only with the owner's approval, so it stays clean.
- **Models and providers can be switched any time** (like T3) and the work keeps going: Claude Code and OpenCode,
  `runtime:model` refs, a model per team role.
- Explain things to the owner in plain words, honestly, including what was not tested.

## Plan and review with EGM (Elephant-Goldfish Model)

Every new feature or change to forge is planned and reviewed with EGM (https://github.com/google/elephant-goldfish-model):
you (the Elephant) hold the context and write the plan; fresh subagents with no conversation history (Goldfish) review
it. A review done in your own context is not a Goldfish review: if you cannot spawn fresh subagents, say so.

EGM artifact directory: .egm

- **Where EGM lives.** Plugin root: `~/.claude/plugins/cache/egm/egm/<version>/` (use the newest version folder; never
  guess). Skills are in `skills/<name>/SKILL.md`, reviewer personas in `agents/`, standards in
  `resources/document_standards/`. EGM skills cannot be started with the Skill tool: read the `SKILL.md` and follow it
  in this thread, passing reviewers absolute paths to their persona and standard. Claude Code: spawn the registered
  reviewer types (`egm:egm-zoom-out`, `egm:egm-implementation-readiness`, …) with the Agent tool, one fresh agent per
  review, never a fork. Codex and others: spawn a fresh subagent and tell it to read its persona file first.
- **Pick the size.**
  - New feature, new screen, or a change across several components (most of `app/src/team.rs`, the orchestrator,
    a new Pyre component family): write `docs/designs/<feature>.md` the way `skills/egm-draft` describes (feature spec
    first, then `## Detailed Implementation Plan` with exact files, decisions and tests), then run `skills/egm-review` on
    it in `uninterrupted` mode (all five stages, `consolidated_review_report.md`).
  - Small change, refactor or bug fix: `skills/egm-lite` (checklist, Goldfish spec review when its gating criteria
    are met, build, then the Goldfish diff review of section 4).
  - Trivial edits (typo, copy, one obvious line): no EGM.
- **Resolve findings yourself** the way `skills/egm-resolve` describes (fix, or contest with evidence). The owner is the
  CEO: bring them only architectural decisions, in plain words, never the review's details. Stop at EGM's caps (one
  re-review per stage) and list what stayed open.
- **Then build**, and still pass the repository's own tests and evidence (see "Forge is not used on itself"). EGM reviews
  the plan and the diff; it does not replace tests, e2e or the evidence.
- Reports and drafts go in `.egm/` (git-ignored); an approved design stays in `docs/designs/`.

## Ponytail (lazy senior dev, always on)

Write code the ponytail way (https://github.com/DietrichGebert/ponytail): the smallest complete change, reuse what the
codebase already has, nothing nobody asked for, a small test for non-trivial logic, and end replies with what was
skipped or not checked. Claude Code loads it every session from the `ponytail@ponytail` plugin (`/ponytail` shows the
level; it is `full` by default). If it did not load, follow the Ponytail section of `AGENTS.md`, which holds the full
ruleset. Use `/ponytail-review` on a change and `/ponytail-audit` for the whole repo.
- **With EGM:** EGM decides what gets planned and reviewed; ponytail decides how small the code is. Plans the Goldfish
  review should flag as too big are ponytail violations too (zoom-out reviewers check YAGNI and reuse). The Goldfish
  diff review of a code change also applies `/ponytail-review`'s checks (`skills/ponytail-review/SKILL.md` in the
  ponytail plugin: correct, safe, holds under load, tested, fast, lean, and code outside the diff the change breaks).
- Ponytail never overrides the repository's rules: the Pyre design system, tests, e2e and evidence,
  and "never cut validation, security, data-loss handling or accessibility".

## e2e (end-to-end tests and live app checks)

UI and user-flow work is proven with e2e (https://github.com/e2e-inc/e2e). Read `.claude/skills/e2e/SKILL.md` before writing or running a
test.

- `e2e.config.ts` starts a throwaway forge (`cargo run --release`, its own empty `FORGE_HOME` in `.e2e/forge-home`) on
  a free port, so tests never touch the real `~/.forge` or the running app. It embeds `web/dist`: run
  `npm --prefix web run build` first when the UI changed.
- Tests live in `test/e2e/*.e2e.ts`; run them with `npm run test:e2e` (one test: `npx e2e run test/e2e/<file>:<line>`).
  A new screen or user flow gets a test there; a bug in a flow gets a test that fails before the fix.
- To look at a change live, use the e2e MCP server (`.mcp.json`, `.codex/config.toml`): open a session, act, take
  screenshots, and keep the lines it gives back as the test.
- No model is configured on purpose: tests use exact locators (`screen`, `expect`), run the same every time and call no
  paid service. Do not add `agent.*` steps or a model provider unless the owner asks. Telemetry is off on this machine.
- With EGM, the plan's test plan names the e2e tests to add. e2e adds proof; it does not replace the unit tests or the
  evidence.

## Hard rules

- **Forge is not used on itself** while it is being built (owner, 2026-11-28): no forge gate or stop hook, no
  `forge check` / `forge verify`, no forge skill, not registered in the live app. It is proven on other projects first.
  Prove changes with `cargo test` (in `app/`), `node --test test/*.test.ts`, `npx tsc --noEmit -p web`, the e2e suite
  (a throwaway forge on throwaway repositories) and evidence.

- **Never merge or push to the real sponsypal repository** (`~/Projects/sponsypal`, branches `staging`/`master`). It
  goes on the never-ship list of the company plan (`docs/designs/forge-company.md`). The
  test copy is `~/Projects/sponsypal-forge` (local branch `forge-dogfood`, its own databases `sponsrs_forge` and one
  per task). Agents never push anywhere.
- Agents must not call paid outside services unless the task asks. Agents never push. Only forge's release code
  pushes, after the gate, as far as the repository's ship policy allows (company Phase C2a, built: level Pull
  request pushes only the verified commit to forge's own branch and opens a PR; every project starts at Local).
  Level Land on main (C2b, built) moves GitHub's base only by a fast-forward to a commit forge checked itself, after
  green CI on that exact commit (or CI off, or the owner's Ship it on a CI hand-off), never on a protected base.
  Deploys (C3, built) push to a configured deploy branch only a landed commit's files (or the last good commit's for
  a rollback), never to the base, a `forge/` or a protected branch; a line that moves on the owner's press moves only
  on that press or a pre-authorized rollback; forge never replaces someone else's push without the owner's press.
- Secrets only through the secret request tool, never in chat or logs.
- Commit only when asked or as part of finished, tested work on forge's own `main` (local, not pushed).

## Company phases

- **The company plan** (`docs/designs/forge-company.md`, approved): chief of staff, departments, projects within
  limits, shipping by a per-repository policy, phone (PWA over Tailscale) and the Tauri desktop app (Phase C6). Each
  phase gets its own EGM design and owner-approved mockups before it is built. Keep UI changes webview-compatible.
  Phase C1 (chief of staff, departments, routines, intake, briefing) is built (`docs/designs/forge-company-c1.md`);
  C2a (Release I, pull requests) is built (`docs/designs/forge-company-c2a.md`; the manual run on the owner's
  sandbox repository waits for the owner's token); C2b (Release II, landing on main after CI) is built
  (`docs/designs/forge-company-c2b.md`; its manual run waits for the owner's token too); C3 (Release III, deploys,
  health and rollback) is built (`docs/designs/forge-company-c3.md`; its manual run with GitHub Pages waits for the
  owner's token); C4 (department triggers and Sentry intake) is built (docs/designs/forge-company-c4.md).
  C5 (phone, Tailscale and device sessions) and C6 (Linux desktop) share docs/designs/forge-company-c5-c6.md.
  Run node test/phone-smoke.mjs after building the release engine for the isolated HTTPS and subscription test.
  Run cargo test --release --locked in desktop/ for the Tauri client. Live Tailscale, provider delivery and phone
  installation require a separate owner run. Never point browser fixtures at the owner's engine.

## Decided, not built yet

- **Protected / approved features (Phase 5): discuss with the owner before building.** The problem: a vague prompt
  ("fix the search bar UX") makes an agent remove filters the owner already approved and loves. Proposed design:
  "Approved feature" contracts with levels Open / Approved / Frozen; a contract holds a structure (aria) snapshot,
  screenshots, the user steps and an owner note; look changes are routed to the owner; e2e tests (e2e-inc/e2e style)
  become protected contracts; backend contracts via OpenAPI diff, recorded responses, characterization and invariant
  tests, a destructive-migration rule, performance budgets. Open questions: the threshold for a "look change", and
  who approves.

## How it runs

- C4 checks local triggers every scheduler pass and GitHub issues and Sentry every five minutes. Keep tracker
  credentials in ~/.forge/app/secrets.json (0600). Send them to curl on stdin only. A trigger fix can use the
  final fixReserve points of weeklyShare. An owner pause always wins over a trigger.

- CLI: Node 24 TypeScript run directly (`bin/forge.js`, `src/`), `npm link`ed as `forge`.
- App: Rust axum (`app/`) serving the embedded React UI (`web/`) at http://127.0.0.1:4545, as the systemd user
  service `forge-app` (`KillMode=process`, so restarts never kill running agents).
  Deploy: `npm run app:deploy && systemctl --user restart forge-app` (the service runs its own copy, `~/.local/share/forge/bin/forge-app`).
- Tests: `npm test` (node:test + cargo test). Typecheck the UI: `npx tsc --noEmit -p web`.
- Release (`app/src/release.rs`): ship policy, state and log in `~/.forge/app/ship/<repo>.json`; forge looks at GitHub
  once a minute per project at Pull request or Land on main or with open PRs (5 s with `FORGE_TEST_RUNTIME=1`), from
  the team loop; at Land on main it reads CI and hands one landing or update per look to a release worker that holds
  the merge lock (the team's merge queue yields to it). Tests use the fake `gh` (`test/e2e/fake-gh.mjs`, which also
  scripts CI checks, logs and protection) and bare repositories (`FORGE_TEST_GH`, `FORGE_TEST_GITHUB`), never real GitHub.
- Teams (`app/src/team.rs`): lead plans read-only from the brief, workers in worktrees (`~/.forge/worktrees`),
  read-only verifier ends with `VERDICT: PASS|FAIL`, forge's gate merges. State in `~/.forge/app/teams/`, jobs in
  `~/.forge/app/jobs/`, logs in `~/.forge/app/logs/`, settings in `~/.forge/app/settings.json`.
- Agents are watched like Hermes watches subagents: no stopwatch by default; stopped after no progress (7.5 min, 20
  inside a step) or 250 tool calls.
- Memory (`docs/designs/dev-services.md`): the `forge-app` service has `MemoryMax` (half the machine; total − 4 GiB starved T3 on 2026-11-28) and
  `MemorySwapMax=0` and `OOMPolicy=continue`; one browser check (dev server, `dev.services`, browser) runs at a time on the machine
  (`~/.forge.locks/browser-check`); forge starts no agent or pre-merge check while free memory is below `memoryFreeGB`.

## Forge control (built 2026-11-28, `docs/designs/forge-control.md`)

- The fence (`app/src/sandbox.rs`): bubblewrap + pasta for every agent and repository command; `forge-app wrap` for
  CLI commands, `forge-app relay` for output. Owner settings: allowed local ports, extra folders, allow unfenced.
- Workers work in their own `git clone --shared`; git in an agent's checkout runs fenced (`jobs::git_task`). Forge
  merges only the commit the verifier checked, after verifying it itself in `~/.forge/merge/` (D9).
- The tool server (`app/src/tools.rs`): MCP over HTTP on a random local port; the orchestrator's allowlist, proposals,
  helpers (`delegate`), a lead's own-project reads. Writes need a turn the owner started.
- Stop everything: `~/.forge/app/stopped.json`.
- e2e uses scripted agents (`fake:<script>`, `test/e2e/fake/`, `FORGE_TEST_RUNTIME=1`).

## The chief of staff (the orchestrator, built 2026-11-27; company C1 built 2026-12-01)

- The chief of staff is the CEO's single agent over every repository (code name `orchestrator`: `app/src/orchestrator.rs`, UI `web/src/views/Chat.tsx`; only the words people read changed). Team leads stay on each team. Headquarters (`#/`, `web/src/views/Headquarters.tsx`) is the home page; a new chat is `#/chat`.
- It answers, adds ideas to a per-repo backlog, starts read-only helpers (capped at $2, results come back to the chat), hands ideas to a team lead to plan, messages leads, and starts or pauses teams, through forge's tool server. Card buttons (Plan it, Research first, Drop it) act without waiting for it.
- In owner turns it may also `POST /api/projects`, `POST /api/repos`, `POST /api/repos/{id}/team` and create, change or delete its own routines (`by: "chief"`, actions research, lead, github only). The handlers enforce the projects folder, the never-ship list (`neverShip`: paths by whole components and `origin` URLs) and the 24-hour limits (`chiefProjectsPerDay`, `chiefTeamsPerDay`, App settings), recorded in `~/.forge/app/company.json` (`app/src/company.rs`). Departments change only through the owner (`PUT /api/company`) or a proposal on `/api/company`.
- Departments (`company.json`): built-in product (research), maintenance, support (plan), office (the briefing's model); a routine with a department runs only while it is on, covers the project and its permission allows the action. GitHub routines queue an **intake**: a one-off, read-only lead run without tools (`lead-intake`, in the lead-reply slot) whose text never enters the lead chat; its tasks carry `outside`.
- The daily briefing: the seeded `briefing` routine (07:00; seeded off in test forges) wakes the thread `briefing`; no turn in that thread is ever an owner turn.
- Model: App settings default, changeable per chat from the composer. State in `~/.forge/app/orchestrator/` (threads, backlog, a `work` folder it runs in).

## How the team works now (built 2026-11-26)

- Lead (read-only, in the main checkout) plans from the brief and writes reports; workers build one task each in a
  worktree; a read-only verifier ends with `VERDICT: PASS|FAIL`; forge brings the branch up to date with main, then its
  gate merges. 3 tries per task; a stuck task goes to the lead first (replace / cancel / leave for the owner).
- Owner channels on the Team tab: decisions (threads, Answer / Ask the lead / Change answer, attachments), **Talk to the
  lead** (chat: questions, new work, changes; the lead edits the board through a `forge-plan` block), **Keys** (the lead
  requests env keys; the owner enters them; forge writes git-ignored env files in the repo and all worktrees, values
  never in prompts or the board), Ask for a report (starts at once).
- Bar and plumbing (`docs/designs/bar-and-plumbing.md`, `app/src/plumbing.rs`): a failure main shares (forge's pre-merge
  check, or a verifier's `VERDICT: SETUP`) holds the task without a try; it waits for a `plumbing` task ("Fix forge's setup").
- That task's agent changes only `dev` in its clone; the verifier reviews it; forge proves it on main (unchanged bar) and
  commits it as `forge`. Forge commits its own writes to the owner's checkout (`store::forge_write`).
- Health check (`doctor` in `app/src/team.rs`) repairs safe board problems and escalates stuck boards to the lead.
- The lead's plan block: tasks (with `replaces`, deps, kind `setup` for the first task), cancel (with why), update
  (rewire deps), questions, replies (with `reopen`), keys, brief_append. Small-model JSON slips are repaired; an
  unreadable plan is retried once with the error.
- Paths in agent text link to committed files (`/api/repos/{id}/files/...`, tracked files only, sandboxed).
- Agents are watched like Hermes: no stopwatch; stopped after no progress or 250 tool calls.

## Current experiment

The owner's project **Systms** (`~/Projects/Systms`, Expo + Django, team on `claude-haiku-5-5`). Phase 1 is being
built (about 50 of 60 tasks done at the end of 2026-11-26; main passes all checks). The owner's Google OAuth client IDs
are in `.env` and `mobile/.env`; the web client secret, `CALENDAR_TOKEN_KEY` and `CALENDAR_PROVIDER` wait in the Keys
panel. The team runs 2 agents at once (owner's setting). OpenCode's anonymous free catalog is separate
from connected providers. Use only anonymous models on throwaway projects for live runtime tests. See
`docs/designs/forge-opencode.md` for provider key handling and handoffs.

Bugs found by the experiment and fixed (do not reintroduce): provider failures must pause with the real reason;
never resume a session across runtimes or from a run that did no work; job ids must be unique (two tasks once shared
a job); verifiers never verify another worktree; dependencies follow replaced tasks; answers are batched, questions
answered at once; a conditional owner answer stays open; replaced/cancelled work closes with a reason and its worktree
is removed. Watch next: duplicate tasks, weak verifiers defined by setup tasks (Systms' `docs` verifier only greps the
README), merge conflicts between parallel tasks.

## Offered, not built

- Keys card accepting a dropped credentials JSON (secret extracted in the browser, file never uploaded).
- Research report on the original AI-factory idea: `docs/research/ai-factory-build-vs-plugin.md`.
