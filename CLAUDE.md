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

## Current experiment (2026-11-26)

The owner's project **Systms** (`~/Projects/Systms`, Expo + Django, team on `claude-haiku-5-5` as a weaker model to
surface mistakes fast). Plan docs are merged in `docs/plan/`; no feature code before the owner approves the plan.
OpenCode's free tier on this account is used up: OpenCode models need a provider (`opencode auth login`) or a
subscription. Lessons so far, all fixed: provider failures pause the team with the real reason; sessions never resume
across runtimes or from runs that did no work; answers are batched into one re-plan; decisions are threads; stuck
tasks go to the lead first; replaced and duplicate tasks close with a reason. Watch next for: duplicate tasks, weak
verifiers defined by the setup task (Systms' `docs` verifier only greps the README), and verifier strictness.
