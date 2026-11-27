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
  are built in the same style and added to `web/src/pyre/components`.
- **Models and providers can be switched any time** (like T3) and the work keeps going: Claude Code and OpenCode,
  `runtime:model` refs, a model per team role.
- Explain things to the owner in plain words, honestly, including what was not tested.

## Hard rules

- **Never merge or push to the real sponsypal repository** (`~/Projects/sponsypal`, branches `staging`/`master`). The
  test copy is `~/Projects/sponsypal-forge` (local branch `forge-dogfood`, its own databases `sponsrs_forge` and one
  per task). Agents never push anywhere.
- Agents must not call paid outside services unless the task asks. Forge never writes to GitHub.
- Secrets only through the secret request tool, never in chat or logs.
- Commit only when asked or as part of finished, tested work on forge's own `main` (local, not pushed).

## Decided, not built yet

- **Desktop app: Tauri, later.** Same Rust engine and Pyre screens in a native window, tray, notifications,
  installer; the web version stays for phone access. Do not start until the owner asks. Keep UI changes
  webview-compatible.
- **Protected / approved features (Phase 5): discuss with the owner before building.** The problem: a vague prompt
  ("fix the search bar UX") makes an agent remove filters the owner already approved and loves. Proposed design:
  "Approved feature" contracts with levels Open / Approved / Frozen; a contract holds a structure (aria) snapshot,
  screenshots, the user steps and an owner note; look changes are routed to the owner; e2e tests (e2e-inc/e2e style)
  become protected contracts; backend contracts via OpenAPI diff, recorded responses, characterization and invariant
  tests, a destructive-migration rule, performance budgets. Open questions: the threshold for a "look change", and
  who approves.

## How it runs

- CLI: Node 24 TypeScript run directly (`bin/forge.js`, `src/`), `npm link`ed as `forge`.
- App: Rust axum (`app/`) serving the embedded React UI (`web/`) at http://127.0.0.1:4545, as the systemd user
  service `forge-app` (`KillMode=process`, so restarts never kill running agents).
  Rebuild: `npm run app:build && systemctl --user restart forge-app`.
- Tests: `npm test` (node:test + cargo test). Typecheck the UI: `npx tsc --noEmit -p web`.
- Teams (`app/src/team.rs`): lead plans read-only from the brief, workers in worktrees (`~/.forge/worktrees`),
  read-only verifier ends with `VERDICT: PASS|FAIL`, forge's gate merges. State in `~/.forge/app/teams/`, jobs in
  `~/.forge/app/jobs/`, logs in `~/.forge/app/logs/`, settings in `~/.forge/app/settings.json`.
- Agents are watched like Hermes watches subagents: no stopwatch by default; stopped after no progress (7.5 min, 20
  inside a step) or 250 tool calls.

## The orchestrator (built 2026-11-27)

- The home page is one chat with the orchestrator (name to be chosen), the CEO's single agent over every repository (`app/src/orchestrator.rs`, UI `web/src/views/Chat.tsx`). Team leads stay on each team.
- It answers, adds ideas to a per-repo backlog, starts read-only research (capped at $2, report comes back to the chat), hands ideas to a team lead to plan, messages leads, and starts or pauses teams, through a `forge-actions` block. Card buttons (Plan it, Research first, Drop it) act without waiting for it.
- Model: App settings default, changeable per chat from the composer. State in `~/.forge/app/orchestrator/` (threads, backlog, a `work` folder it runs in).

## How the team works now (built 2026-11-26)

- Lead (read-only, in the main checkout) plans from the brief and writes reports; workers build one task each in a
  worktree; a read-only verifier ends with `VERDICT: PASS|FAIL`; forge brings the branch up to date with main, then its
  gate merges. 3 tries per task; a stuck task goes to the lead first (replace / cancel / leave for the owner).
- Owner channels on the Team tab: decisions (threads, Answer / Ask the lead / Change answer, attachments), **Talk to the
  lead** (chat: questions, new work, changes; the lead edits the board through a `forge-plan` block), **Keys** (the lead
  requests env keys; the owner enters them; forge writes git-ignored env files in the repo and all worktrees, values
  never in prompts or the board), Ask for a report (starts at once).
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
panel. The team runs 2 agents at once (owner's setting). OpenCode's free tier on this account is used up: OpenCode
models need a provider (`opencode auth login`) or a subscription.

Bugs found by the experiment and fixed (do not reintroduce): provider failures must pause with the real reason;
never resume a session across runtimes or from a run that did no work; job ids must be unique (two tasks once shared
a job); verifiers never verify another worktree; dependencies follow replaced tasks; answers are batched, questions
answered at once; a conditional owner answer stays open; replaced/cancelled work closes with a reason and its worktree
is removed. Watch next: duplicate tasks, weak verifiers defined by setup tasks (Systms' `docs` verifier only greps the
README), merge conflicts between parallel tasks.

## Offered, not built

- Keys card accepting a dropped credentials JSON (secret extracted in the browser, file never uploaded).
- Research report on the original AI-factory idea: `docs/research/ai-factory-build-vs-plugin.md`.
