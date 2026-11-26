# Forge plan

Goal: the best environment for building software at scale and speed while keeping quality. After setup, the owner monitors; forge works like a company of engineers, 24/7: building, improving, researching, suggesting ideas, fixing what it can through PRs, and asking only for architectural decisions.

## The principle

Forge enforces a **method**, strictly, for agents. Each repository defines its own **content**.

| Method (fixed, strict for agents, owners may loosen per repo) | Content (free, per team or repo) |
|---|---|
| The codebase is the agents' future input: it must only get cleaner | Which tools check code (ESLint, oxlint, ruff, clippy, Semgrep, scripts…) |
| Every correction becomes a deterministic check, not prose | Which rules, conventions and allowances |
| Ratchet: recorded debt may only go down, nothing new gets in | How the app is verified (browser, API, CLI, simulator, own e2e) |
| Agents prove their work: checks pass, verification runs, evidence is reviewed, before they may finish | What a feature is and which files belong to it |
| Evidence a human can review, of a type that fits the change (video whenever there is a screen) | Typecheck, test and build commands |
| Small, isolated, budgeted work; agents never push; only real decisions reach a human | Risky areas, presets they copy, golden paths |

Agents can never change the method or the content that constrains them (forge.json, rule allowlists, the rules themselves outside a rule task); the gate blocks it. Owners loosen the method in the app, per repository.

## Phases

### Phase 1: method in core, content per repo (done: see commit "method in core")
1. `forge.json` v2: `checks` (any tool; output parsed from oxlint/ESLint JSON, SARIF, ruff JSON, a line pattern, or exit code), `verifiers` (built-in browser, or the team's command that writes evidence), `method` (gate, ratchet, verification, evidence, each loosenable by the owner). v1 files migrate automatically.
2. The ratchet runs over every check, whatever the tool.
3. Features name their own files (`paths`); import-graph tracing is an optional helper, not a requirement.
4. Agents cannot edit forge.json, `.forge/` rules config or the method; the gate blocks it with a clear message.
5. Presets are optional templates a team copies and edits (the current React rules become `ts-web-poteto`). `forge init` starts from what the repo already uses, with no opinions.
6. The rule forge writes rules in the repo's own tools (a plugin for its linter, a Semgrep rule, or a script check).
7. The skill describes the method only and points at the repo's checks and verifiers.
8. App: edit checks, verifiers and method per repo; owner-only.

### Phase 2: a sandbox per agent task
Local containers first (code, database, dev server, browser, screen recording), remote sandboxes later. Removes shared ports, databases and machine load; evidence recorded inside. Computer use only for native apps without an automation interface.

### Phase 3: the quality loop at scale
- Metrics: escaped bugs (reverts and later fixes traced to their PR), first-try gate pass rate, human minutes and cost per merged PR, time from task to merge.
- Every escaped bug becomes a proposed rule or test automatically.
- Merge queue: one at a time, re-verified on the latest code.
- Risk-based auto-merge: the team's risky areas always need a human; the rest merges itself when the gate passes.
- Independent verifier agent (fresh context, different model) that tries to break each change.
- PR size limits; golden paths (generators for common work).

### Team mode (first version done)
New project from a brief; lead / workers / independent verifier / gate-merge loop; Claude Code and OpenCode runtimes with a model per role; decisions and stuck tasks in the inbox. Next: coordinators per area, merge queue re-verifying on the latest main, smarter re-planning of stuck tasks.

### Desktop app (later, owner's decision)
Wrap the app in Tauri: a native window with the same Rust engine and Pyre screens, tray icon, notifications, installer. The web version stays for phone access.

### Phase 4: the company
- Coordinators per area fed by the outer loop (issues, errors, analytics, schedules), batching related work.
- Researcher and ideas agents that propose features and improvements to the inbox.
- Auto-fix what can be fixed, as PRs; ask only for architectural decisions.
- GitHub PRs and CI as the record; CI re-runs the checks independently.
- Post-merge safety net: flags, error watch, automatic revert.

### Phase 5: protected areas (to discuss with the owner)
Features or parts the owner marks as finished: agents may not touch them at all.
