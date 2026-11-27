# Control and autonomy: what T3 Code, Paperclip, Grok Bot and Nod do, and what forge lacks

Author: Ahmed Chouaya (with Claude) · Status: Research, not approved · Date: 2026-11-27 · Branch: `forge-review-method`

The owner asked how forge becomes a mix of T3 Code (control), Grok Bot, Nod and Paperclip (autonomy) and its own
strict checks. This file holds the research. The design built on it is `docs/designs/forge-control.md`.

How it was done:

- **T3 Code** was reverse engineered from a copy of the installed build with REA and plain search. The running app
  was never touched. Its data folders were read for structure only (names, table schemas, JSON keys), never values.
- **Paperclip and Nod** were read from their source code. Both are open source.
- **Grok Bot** was read from public pages only. It is closed source.
- **Forge** was audited from its code, its job logs (tool names only) and GET calls to the running app.

Three fresh agents did the first pass in parallel. Their main claims were then checked by hand against the files:
the T3 build version, its tag, license and instructions file; the forge API guard, the team loop and its writes; and
the Paperclip and Nod quotes. The full working notes are in `.egm/forge-control/` (git-ignored).

---

## 1. T3 Code: how it controls agents

**Build checked:** `~/.local/share/t3code/appimage/T3-Code.AppImage`, `app.asar/package.json`: version `0.1.13`,
commit `bc0f04da94f6`, which is public tag `v0.1.13` of github.com/pingdotgg/t3code. That makes the installed build
and the public source the same code. Both expose the same 92 tool names, and the agent instructions match line by
line. Server bundles keep one comment per source module, so every claim below names a source file.
**License:** MIT (T3 Tools Inc.). It bundles the Claude Agent SDK and the Cursor SDK, which are proprietary. Forge
may take ideas and MIT code with attribution, never those SDKs.

### 1.1 One tool server for every agent

- The Node server (Effect-TS) owns everything: provider processes, git and worktrees, preview browser, devices,
  issues and PRs, schedules. The UI talks to it over a WebSocket. Agents talk to it through **one MCP server named
  `t3-code`, served over HTTP at `/mcp`** (`apps/server/src/mcp/McpHttpServer.ts`).
- **Each agent session gets its own bearer token**, minted when the session starts. Only a SHA-256 hash is kept, it
  expires after 24 hours idle, and it can be revoked per thread (`src/mcp/McpSessionRegistry.ts`, `issue()`). The
  token's scope names the thread, the provider session, its capabilities (orchestration, worktree, pull-requests,
  issues, plus preview and device when the thread allows them) and whether it is a subagent.
- **Browser requests are refused.** Any request carrying an `Origin` header gets 403 (`makeMcpAuthMiddleware`).
- **Tools are checked twice** (`src/mcp/McpToolAccess.ts`, `McpInvocationContext.ts`):
  1. *Who sees a tool.* Predicates hide tools from subagents, from outside clients, when links are off, and so on.
  2. *Who may call a tool.* Every handler must be built through one module with one of `reads`, `writes`,
     `writesThreads`, `startsThreads`, `writesEnvironment`… A private symbol makes it impossible to build a handler
     anywhere else. The key rule is the **mode ceiling**: an agent can never start or steer a thread with a broader
     permission mode than its own (`runtime_mode_escalation_denied`). Agents can answer questions but can never
     grant a permission (`t3_pending_request`).
- **Each harness gets the server its own way** (one adapter per provider):

  | Harness | How it gets the server |
  |---|---|
  | Claude Code | Agent SDK `mcpServers` |
  | Codex | `codex app-server` config, plus a second server for the two blocking tools |
  | OpenCode | `serve` config |
  | ACP agents (Grok, Kiro, registry agents) | T3's own binary relaunched as a stdio bridge |
  | Cursor, Pi, Muse | Their own config paths |
- **95 tools** in these groups:
  - *Threads:* launch, list, read, search, send (auto, queue, steer or restart), wait (at most 45 s), interrupt,
    configure (model and options mid-thread), organize, transfer, queue, pending request, submit output, send to
    user.
  - *Delegation:* `orchestrator_capabilities`, `delegate_task`, `task_status`, `task_cancel`, `t3_background_wait`.
  - *Projects and worktrees:* create, clone, read, update, delete; worktree status, list, handoff.
  - *Schedules:* interval, fixed time, once, or webhook; list, delete, run now.
  - *Preview browser and devices:* open, navigate, snapshot (aria refs), act, evaluate, record, HTML render;
    simulators and emulators through a returned CLI.
  - *Issues and PRs:* list, read, create, comment, link, watch. Watching wakes the thread on failed checks, reviews
    and merges.
  - *Secrets:* `request_secret`, a private card. It returns a one-use reference or a file the agent reads only in
    its command, so the value never enters the transcript.
  - *Linked machines, attachments, theme.*
- **Instructions for every agent** are generated in one file, `packages/provider-core/src/server/orchestrationInstructions.ts`,
  and delivered per harness: a system prompt append (Claude), `additionalContext` (Codex), or text added to the
  first prompt and re-sent after compaction (ACP). They tell the agent: "Ordinary coding tasks need no T3 tools";
  use the native subagent for the same provider and `delegate_task` for another provider or a worktree; never poll a
  delegate, follow its `next`; never switch provider unasked; credentials only through `request_secret`.

### 1.2 Providers

- **Eleven built-in drivers** (`src/provider/builtInDrivers.ts`): Codex, Claude, Cursor, Grok, Fx, OpenCode,
  Antigravity, Kiro, Pi, Muse, and the ACP registry (Copilot, Devin, Droid, Kimi and more).
  - Claude runs through the bundled Agent SDK.
  - Codex runs through `codex app-server` (JSON-RPC).
  - OpenCode runs through `opencode serve` plus its HTTP client.
  - ACP agents run over stdio.
- **One event stream.** Each adapter declares a capability matrix, and the orchestrator branches on these flags,
  never on the provider name. Examples: `supportsModelSwitchInSession`, `supportsNativeResume`,
  `supportsActiveSteering`, `emitsSubagentLifecycle`. Provider events are mapped into about 110 stored domain event
  types and a fixed list of timeline items: user and assistant messages, reasoning, commands, file changes,
  approvals, subagents, handoffs, errors (`src/orchestration-v2/ProviderEventIngestor.ts`).
- **Switching models.** Within the same provider, the model is switched live. Across providers, T3 does a **context
  handoff**: the new provider gets a transcript capped at 16k tokens. T3 refuses rather than truncates, and refuses
  while background work runs (`handoffBudget.ts`).
- **Permission modes:** Supervised, Auto-accept edits, Auto, Full access, plus a plan mode. Each maps onto the
  provider's own modes. A read-only sandbox for Claude uses `dontAsk` with an explicit read-only tool list. Claude's
  approvals are live callbacks and do not survive a restart.
- **Failures** are classed as usage limit, provider error, transport error, permission error and so on.
  - *Usage limit:* the thread resumes by itself when the limit resets (`UsageLimitRecoveryWorker`).
  - *Cut-short turn after a crash or restart:* continued at most 3 times in 5 minutes (`RestartContinuation.ts`).
  - *No silent fallback to another provider.* The code and the instructions both forbid it.

### 1.3 Subagents

- **Native subagents** (Claude's Agent tool, Codex child threads) are only observed and shown. **Delegated tasks**
  are real child threads with their own provider session and their own token marked `subagent`.
- **`delegate_task`** (`src/mcp/OrchestratorMcpService.ts`) takes: the task, a target provider and model, a role,
  `isolation: shared | worktree`, `mode: async | wait`, and a request id that makes retries safe.
  - With `worktree`, the child starts from the parent's commit; uncommitted parent edits stay out.
  - The child's modes can never exceed the parent's.
- **The result returns by waking the parent.** While the child runs, the parent is told: "Completion wakes this
  thread. Do not wait on it or poll it." When the child finishes, a message enters the parent thread and starts a
  new parent turn. Results up to 16 KB come inline; larger ones are read with `task_status`. Completions are
  batched, and reading a result marks it delivered.
- **Limits:** no hard depth, concurrency or cost cap on delegation was found in a static search. The only brake is
  the instruction "As a subagent or child, do the work yourself." Forge should do better here (section 4).
- **UI:** a child thread shows a read-only bar ("Runs on its own", model, status, "Open parent"). Approvals raised by
  children surface in the parent.

### 1.4 State and recovery

- **Main store:** `~/.t3/userdata/statev2.sqlite`, event-sourced. Its parts:
  - an append-only event log (`orchestration_v2_events`);
  - command receipts, which make repeated commands safe;
  - an effect outbox with leases for side effects;
  - about 20 projection tables (threads, runs, messages, subagents, provider sessions…);
  - full-text search;
  - a saga table for launching worktree threads;
  - `provider_session_runtime` with a resume cursor per thread;
  - `scheduled_tasks` and the workflow engine tables.
- **Other files:** `~/.t3/worktrees/` holds managed worktrees. `~/.t3/userdata/provider-processes/` is a ledger of
  spawned processes for orphan cleanup. `~/.config/t3code-v2` holds only Chromium profile data.
- **After a restart:** the log is the truth and projections are maintained from it. The outbox re-leases unfinished
  effects, and a run only counts as started once the provider accepted its turn.

### 1.5 UI patterns worth taking

- **Pending decisions replace the composer.** Approvals become Approve / Always allow this session / Decline /
  Cancel. Questions become a stepper. Secrets become a private card.
- **Model picker:** providers down the side plus favourites. A provider that cannot run says why ("Not ready",
  "Limited"). Effort sits next to the model.
- **Composer:** messages queued while the agent works stay visible and editable, and can be promoted to "steer";
  drafts can be stashed; a usage-limit banner offers auto-resume.
- **Thread list:** grouped by project, with a "working" shelf; pin, snooze and settle.
- **Timeline:** grouped tool rows, dividers for model switches and handoffs, a row for each delegated completion,
  and a plan card.

---

## 2. The autonomy products

The owner's descriptions came from news pages. Two of them were off:

- **Grok Bot's bots do not each have their own computer.** The official docs say "All of your Bots share one cloud
  computer assigned to your user account" and "Do not use separate Bots as a security boundary"
  (docs.x.ai/grok-bot/approvals-security-and-privacy, read 2026-11-27). The launch post says both things.
- **Nod is open source (Apache 2.0)**, so its code was checked too.

### 2.1 Paperclip (MIT, github.com/paperclipai/paperclip, commit `f78a6f5`)

**What it is.** A "control plane for autonomous AI companies": a company with a goal, a CEO agent, an org chart
(`agents.reportsTo`), goals as a tree, issues as tasks, and approvals. It runs on Postgres with 203 tables.

**Heartbeat.** An agent wakes from a queued wake request, which comes from an assignment, a comment, a dependency,
an approval, a manual start or a timer.
- The timer is **off by default** (`server/src/services/heartbeat/timer-policy.ts`, `enabled: false`). It has daily
  run and cost caps, and it skips beats when there is no work.
- Per beat, the agent follows a skill (`skills/paperclip/SKILL.md`): identity, inbox, pick work, atomic checkout
  ("never retry a 409"), do the work, set a status, exit.
- The wake reason comes in env vars (`PAPERCLIP_WAKE_REASON`, `PAPERCLIP_TASK_ID`…), and the Claude session is
  resumed per agent and task.

**Budgets.**
- Scopes are company, agent and project, each with a warning percentage and a hard stop. Usage that cannot be
  priced is blocked (`server/src/services/budgets.ts`).
- At the limit, Paperclip pauses and cancels running work.
- Its own docs say the checks are "best effort. Concurrent operations can start from the same observed balance".

**Governance.**
- Approvals for hiring, strategy, budget overrides and board requests. Company, project and agent can each be
  paused.
- After 3 review rounds, a review escalates to a human.
- One good rule: "Agents may add a requirement, but only an authenticated human may change/remove an accepted one"
  (`server/src/services/required-quality-review.ts:22`).

**Checks: none deterministic.** No required tests, lint or build. Agents push and open PRs, and the Claude adapter
skips permissions by default (`packages/adapters/claude-local/src/server/execute.ts:449`). Agents can also change
parts of their own config, create skills and create agents.

### 2.2 Grok Bot (SpaceXAI; launch page footer "SpaceX Super Intelligence LLC"; closed source)

**What the pages say:**
- Always-on agents that "only come back when something needs your approval" (x.ai/news/introducing-grok-bot,
  2026-08-11).
- Routines run on schedules or events (Slack, GitHub, Sentry, webhook…), with rate limits per routine.
- After a long owner absence, routines pause unless the owner confirms.
- Approval cards; "Auto Review" is on by default.
- **No separate spend cap** (docs.x.ai/grok-bot/teams-and-enterprises). The audit log exists only on Enterprise.
- Several bots with roles, and a "chief of staff" bot over them.
- Price: from $120 per seat per month (VentureBeat, 2026-08-11).

**Not known:** how a routine carries state, which models it uses, how it touches code repositories, whether it has
any test or review gate, and how rollback works. The docs pages carry no dates.

### 2.3 Nod (n8n Labs, research preview, Apache 2.0, github.com/n8n-io/nod, commit `2531941`)

**What it is.** A personal agent with its own computer and browser. It is local-first and stops when the laptop
sleeps.

**Isolation.** Docker containers. The workspace container has no keys and no sign-ins; secrets are typed into pages
by the server.

**Trust check.** Before any action that sends or changes something, the server asks a checker whether the owner
asked for it.
- The checker sees only the owner's own words and the exact action, never page or tool text.
- It must cite the owner message that allows the action, and the server checks that the citation is real.
- A yes runs that exact action once.
- The checker itself is a model, which forge would not copy (docs `trust/approvals.mdx`, `src/server/approvals.ts`).

**Money.**
- A monthly limit stops work before the model call.
- A task check-in pauses a task when its spend since the owner's last message passes $5.
- Background work "reserves an estimated maximum before each model request. … A request that cannot fit does not
  start" (docs `use/spending.md:105`).
- An unknown price blocks background work.

**Run once.** An interrupted risky step becomes "uncertain" and is never retried blindly (docs `trust/outcomes.md`).

**Learned skills** written by the agent reach the model as untrusted data. "Guides grant nothing."

**Not known:** independent reliability numbers. The 98% figure is n8n's own benchmark.

### 2.4 What fits forge and what does not

| Idea | From | Fits forge? | Why |
|---|---|---|---|
| Reserve the spend before an agent starts | Nod | Yes | Parallel agents cannot overshoot a cap together (Paperclip admits this hole) |
| Only the owner may remove an accepted requirement | Paperclip | Yes | It is the ratchet, applied per task |
| A change that loosens or cancels must cite the owner's message, checked by forge | Nod | Yes | "Agents cannot change what constrains them", with a paper trail; forge checks the citation with code, not a model |
| Wake reason handed to each run; atomic task checkout | Paperclip | Yes | Cheaper wakes; guards against duplicate tasks |
| Pause scheduled work after a long owner absence | Grok Bot | Yes | If nobody reads the reports, stop spending |
| Event triggers with rate limits (a check broke on main, verify failed) | Grok Bot | Yes | Turns auto-fixing into a reaction, not a timer |
| Spend check-in since the owner's last message | Nod | Yes | Cheaper than a hard stop, keeps the owner in charge |
| Run-once claims and an "uncertain" state for merges | Nod | Yes | A restart never repeats or half-finishes a merge |
| Agent-written notes load as data, never as rules | Nod | Yes | Rules come from the owner or from checks |
| Agents push and open PRs; "merged on GitHub" counts as done | Paperclip | **No** | Forge's gate merges locally; agents never push |
| No deterministic checks; review by a model or person only | Paperclip, Nod | **No** | Forge's method needs checks, verification and evidence |
| Agents edit their own config, create skills, hire agents | Paperclip | **No** | Breaks "agents cannot change what constrains them" |
| A model as the permission checker | Nod | **No** | Forge's constraints are fixed rules |
| Shared computer across agents | Grok Bot | **No** | A builder could affect its own verifier |
| No spend cap; bots that "learn when to interrupt" | Grok Bot | **No** | The owner sets thresholds; agents never loosen them |
| A deep org chart with an agent CEO | Paperclip | **No** | The owner is the CEO; more managers means more spend and drift, with no added check |

---

## 3. Forge as it is

### 3.1 What the orchestrator can do today

The app has **60 API routes**. The orchestrator:

- **can do 3**, through its `forge-actions` block: message a lead, start or pause a team, and Plan it / Research
  first. It can also add backlog ideas, which have no route;
- **can only read 24**: 5 through the summary in its prompt, and 19 only by reading files it is never told about;
- **cannot do the other 33.**

Of about 75 controls in the UI, it can do 3 and part of 1 more. It cannot:

- merge or send work back;
- answer or relay a decision;
- retry or cancel a task;
- start an agent task, a check or a verify;
- see the Inbox, spend, jobs or evidence;
- edit features or automations;
- drop an idea (there is a button for it, but no action).

### 3.2 The owner's three suspected mistakes: all confirmed

1. **No subagents.** Every agent is a separate process started by forge's own loops (`app/src/jobs.rs`
   `start_agent`). An agent causes work only through a block forge parses *after* it exits (`forge-actions`,
   `forge-plan`). Research reports come back as a new chat message on a later turn
   (`app/src/orchestrator.rs` `collect_research`).
   - Temper's Sparks and Judge are the nearest thing, but forge's loop runs them, not an agent.
   - Claude Code's own Task tool is not denied, yet it was used 0 times in 422 job records.
2. **The orchestrator has no tools.** It ends its reply with one JSON block that forge reads after the process ends
   (`orchestrator.rs:345-358`, `388-401`).
   - A **new process starts for every message**, and the session is never resumed (`start_reply`, no `resume`).
   - It sees the last 30 messages as text, without the cards that recorded what its actions did
     (`orchestrator.rs:331-335`).
   - The loop rereads every thread and backlog file every 3 seconds.
3. **Only two runtimes, hard-coded in about 20 places.** Examples:
   - `split` and `valid` accept only `claude` and `opencode` (`app/src/runtime.rs:21-40`).
   - `command` has one OpenCode branch; everything else is Claude.
   - The four Claude model names are a fixed list.
   - The Claude parser lives in `jobs.rs`.
   - The resume-runtime match is repeated four times (`main.rs`, `team.rs`).
   - The mining job calls `claude` directly.
   - The Pyre model menu type is `"claude" | "opencode"` (`web/src/pyre/components/model-menu.tsx`). That folder is
     protected, so changing it needs the owner's approval.

### 3.3 Mistakes the owner had not noticed (checked by hand where marked)

1. **"Read-only" agents are not read-only (checked).** Lead, lead chat, verifier, Sparks and Judge, research and the
   orchestrator all run with `read_only: true, full: true`.
   - `full` means `--permission-mode bypassPermissions`, which also skips the allowed-tools list. Read-only only
     denies `Edit Write NotebookEdit`, so **Bash can write, commit and delete** (`runtime.rs:59-67`).
   - OpenCode's read-only is `--agent plan` plus `--auto`, which auto-approves the shell.
   - Job logs show verifiers running `pkill -f` on servers (61 times), starting servers, and POSTing sign-ups.
   - The lead and research run in the main checkout, so a `git commit` there would land on main with no gate.
2. **Any local agent can drive forge's own API (checked).** A write needs only an `x-forge` header with any value,
   and loopback skips sign-in (`main.rs:1029-1043`). Every agent runs on this machine as the same user. So from
   Bash, an agent could:
   - turn the gate or the method off (`PUT /api/repos/{id}/method`);
   - raise budgets (`PUT /api/settings`);
   - answer the owner's decisions;
   - force a merge without the gate (`POST /api/jobs/{id}/review` with `force-merge`).

   Agents can also simply edit `~/.forge/app/settings.json` or the main checkout's `forge.json` with Bash. *The
   hole is bigger than the API.* This was not exercised: the audit sent no POSTs.
3. **The lead can grant a worker the right to weaken checks.** Any task can be marked `kind: "setup"`
   (`team.rs:921`, no check that it is the first task), and a setup task may rewrite checks and verifiers.
4. **Settings changed in the app may not reach team tasks.** `PUT config`, `method`, `rules`, `gate` and `features`
   write the main checkout and never commit (`main.rs:218-256`). Worktrees start from `HEAD`, and the merge gate
   reads the worktree's committed `forge.json`, while the review tier reads the main checkout. That makes two
   sources of truth. Today all three repos have a clean `forge.json`, so it has not bitten yet.
5. **Messages sent while a reply runs are never answered (checked).** The loop starts a reply only when the last
   message is the owner's, and the finished reply is appended after any newer owner message
   (`orchestrator.rs:441-449`, `405`). "Talk to the lead" has the same flaw (`team.rs:1174`, `1255`), and the
   orchestrator's hand-offs go through it.
6. **"Start the team" from the orchestrator is not the button (checked).** It does not clear `done` or
   `idle_plans` (`orchestrator.rs:251-260` vs `main.rs:762-775`). On a finished team, the next tick stops it again
   (`team.rs:1610`) while the chat says "Team started". This is the cost of duplicating handler logic.
7. **The team loop is a single point of stall (checked).**
   - One global lock for every team (`team.rs:384`), with git work inside it.
   - Merges are awaited one by one in the loop (`team.rs:1841-1854`).
   - `with_team` saves on every call (`team.rs:408`), and the loop steps every team every 4 seconds, paused ones
     too. The Systms team file is 874 KB, which is about 19 GB of rewrites a day.
   - The loops are bare `tokio::spawn` calls with no restart.
   - `/api/jobs` returns all 422 jobs (2.3 MB) every 3 seconds per open tab, and old jobs are never pruned.
8. **Pushing is blocked by convention.** An env rewrite plus a `git push` deny pattern, both of which a free shell
   can sidestep (`env -u GIT_CONFIG_COUNT git push`).
9. **Agents inherit the owner's global Claude Code plugins and MCP servers.** No `--strict-mcp-config` is passed, so
   agent behaviour depends on what the owner installed for their own use.
10. **A recycled pid could be killed after a reboot.** A job whose log survived is followed by pid alone
    (`jobs.rs:764`).

### 3.4 What works and must stay

- **The merge gate** runs `forge gate --merge` itself, in the worktree, before any merge. It refuses uncommitted or
  empty branches and aborts cleanly on conflicts.
- **Worktrees per task**: copy-on-write `node_modules`, a port per task, setup and teardown hooks, and the branch
  brought up to date before verify.
- **The job watcher**: log tailing survives restarts, with Hermes-style progress and step caps.
- **Keys**: values only in git-ignored env files, never in prompts or the API.
- **Temper review**: owner-owned lenses, a quote check, a Judge. It is the best template in the code for real
  subagents.
- **Provider failure pauses with the real reason**; sessions are never resumed across runtimes.
- **The weekly Claude share.**
- **Atomic JSON writes; the sandboxed file viewer.**
- **The health check.**

---

## 4. Gap table

| Capability | T3 Code | Paperclip | Grok Bot | Nod | Forge today |
|---|---|---|---|---|---|
| Agent drives the app through tools | 95 MCP tools, per-session token | REST API + skill | Not documented | Server tools | One JSON block after the reply; 3 of 60 routes |
| Tools checked by role, not by prompt | Yes (call-time access, mode ceiling) | Partial (permissions table) | Unknown | Yes (server policy) | No: any local process can write |
| Read-only really read-only | Yes (read-only tool list) | No (skips permissions) | n/a | Yes (container) | **No** (Bash free) |
| Subagents with result back | Yes (`delegate_task`, wake on completion) | Sub-issues, separate workspaces | Bots message each other | Background tasks | No |
| Subagent depth or cost cap | Not found | Budgets | Unknown | Spend reservation | n/a |
| Runtimes | 11 drivers + ACP registry | 12+ adapters | Own | Many providers | 2, hard-coded |
| Switch model mid-thread | Live, or a capped handoff across providers | Per agent config | Unknown | Per request | Per message in the chat; per role on teams |
| Agent session kept between turns | Yes (resume cursor) | Yes (per agent and task) | Unknown | Yes | Workers yes; **orchestrator no** |
| State and crash recovery | Event log, receipts, outbox | Postgres | Unknown | SQLite and claims | JSON files, rewritten every 4 s |
| Always-on wakes | Schedules and PR watches | Event wakes, optional timer | Routines, events | Schedules, observer | Team loop and schedules |
| Hard money stop | Not found for delegates | Yes, best effort | No | Yes, reserved before start | Per task, per day, weekly share; not reserved |
| Owner pause or override | Interrupt, settle | Pause company, project, agent | Approvals | Limits, rules | Pause a team; no global stop |
| Deterministic quality gate | No | No | Unknown | No | **Yes** (check, verify, evidence, gate) |
| Agents never push | No (pull_request_create pushes) | No | Unknown | n/a | By convention only |

The last two rows are forge's edge. No other product has a deterministic gate. The plan must keep that edge and
make it real, starting with the read-only and API holes, before adding autonomy.
