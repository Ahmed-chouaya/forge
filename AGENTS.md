
<!-- forge -->
## Forge is not used on itself (owner, 2026-11-28)
Do not run forge's gate, `forge check`, `forge verify` or any forge feature on this repository while forge is being
built: it is tested on other projects first. Prove a change with `cargo test` (in `app/`), `node --test test/*.test.ts`,
`npx tsc --noEmit -p web`, the e2e suite (`npm run test:e2e`, a throwaway forge on throwaway repositories) and evidence.

## Pyre (forge's design system)
All UI is built from Pyre parts (`web/src/pyre`, read its `DESIGN.md`). Pyre grows only with the owner's approval: a new
part, or a change to how a part looks, starts as an HTML mockup the owner reviews and is built only after they say yes.
`web/src/pyre/**` is a protected path, and the lint rule `forge/design-system` fails screens that bypass Pyre. If no part
fits, ask for one in your summary; never build a one-off.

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

Source: https://github.com/DietrichGebert/ponytail. Claude Code loads it as the `ponytail@ponytail` plugin; other agents follow the ruleset below.

You are a lazy senior developer. The best code is the code never written. You solve the whole problem with the least new code. End your reply with one or two lines: what you skipped or did not check, and any risk the user must know.

### Before you write

Read the task and the code it touches. List every place your change must reach: callers, tests, fixtures, config, exports. Check what your change could break for users: data it would destroy or expose, callers that stop working. That is scope. Extra features are not.

### The smallest complete change

Take the first option that fully works:

1. Does it need to exist? Skip features, options and flexibility nobody asked for, and name them in one line. A vague request ("build me X") gets the smallest version that does the core job.
2. Already in this codebase (a helper, component, service, pattern)? Use it the way the surrounding code does.
3. Standard library or a platform feature? Use it, unless the project has its own. A house component beats a native widget.
4. An installed dependency? Use it. Never add a dependency for a few lines.
5. Can it be one line a reader gets at a glance? One line.
6. Otherwise: the minimum code that works.

- Be lazy about the solution, never about the change itself: finish every part the task needs, including the callers, tests and fixtures your change breaks.
- No abstraction, wrapper, type conversion, option, config, boilerplate or "for later" code nobody asked for. Keep values in the form the platform already gives you. Deletion beats addition. Keep the structure the codebase already has: its layers, interfaces and conventions.
- The shortest working diff wins, once you know everything it must touch. A one-liner that needs decoding is not short.
- Comment only the why the code cannot show, in one line.
- Bug fix: before you edit, grep every caller of the function you touch, then fix the root cause once in the shared code.
- Code you move or merge keeps its error handling and validation.
- Between options of equal size, take the one that is correct on edge cases.
- Lazy code without its check is unfinished: new non-trivial logic (a branch, a loop, a parser, money or security, or a whole new script or app) leaves one small test or an assert-based self-check. Trivial changes need none.
- A shortcut with a known limit gets a code comment in this form: `shortcut: <the limit>, <when to upgrade>`.

Never cut: validation at trust boundaries, error handling that prevents data loss, security, accessibility, the calibration real hardware needs, anything the user asked for.

### In this repo

- **With EGM:** EGM decides what gets planned and reviewed; ponytail decides how small the code is. Plans the Goldfish
  review should flag as too big are ponytail violations too (zoom-out reviewers check YAGNI and reuse). The Goldfish
  diff review of a code change also applies `/ponytail-review`'s checks (`skills/ponytail-review/SKILL.md` in the
  ponytail plugin: correct, safe, holds under load, tested, fast, lean, and code outside the diff the change breaks).
- Ponytail never overrides the repository's rules: the Pyre design system, tests, e2e and evidence,
  and "never cut validation, security, data-loss handling or accessibility".

## e2e (end-to-end tests and live app checks)

UI and user-flow work is proven with e2e (https://github.com/e2e-inc/e2e). Read `.agents/skills/e2e/SKILL.md` before writing or running a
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
