# Forge company: a software company that builds and ships for its owner

*   **Author:** Ahmed Chouaya (with Claude)
*   **Status:** Approved by the owner on 2026-11-27: Q1 to Q7, the recommended option each. Reviewed with EGM, stages
    5 to 8 (`.egm/forge-company/`).
*   **Date:** 2026-11-27
*   **Builds on:** [forge-control.md](forge-control.md) (Phases 0 to 4, approved 2026-11-27)
*   **Research:** [forge-control-and-autonomy.md](../research/forge-control-and-autonomy.md)
*   **Vision mockups:** [forge-factory/vision.html](forge-factory/vision.html). Its screens use parts not yet approved
    for Pyre.

--------------------------------------------------------------------------------

## Overview

The owner wants forge to be a software company that builds, checks, ships and maintains their products around the
clock, with as little of their time as possible. The owner is the CEO: they read a morning briefing and make only the
calls they alone can make. Everyone else is an agent.

This document is the company-level design. It defines:
- the concepts (chief of staff, departments, routines, ship policies, devices);
- how they map onto what forge already has;
- the order to build them in;
- the decisions the owner must make.

It does not hold the line-by-line plan for each phase. Each phase gets its own design and a full five-stage review just
before it is built, the way [forge-control.md](forge-control.md) did for the foundation. File-level plans written months
ahead go stale against a moving codebase.

## Words this design uses

**Core terms**
- **Owner**: the person who owns the forge install, also called the CEO.
- **Chief of staff**: today's orchestrator, renamed for what it does. It is the one agent the owner talks to.
- **Routine**: something that wakes work. It is either a schedule (today's automations, `app/src/sched.rs`) or an event
  trigger (Phase C4).
- **Department**: a named group of routines with a purpose, a model and one permission level. It is a configuration
  record over routines, delegates and teams that forge already has. The departments that run on routines are Product
  and research, Maintenance, Support and intake, and custom ones; these are "the departments the chief can manage".
- **Project**: a registered repository with its team.
- **Ship policy**: the owner's per-repository rule for how far a verified change goes: stay local, open a pull request,
  land on GitHub's base branch, or be deployed.
- **Briefing**: the chief of staff's daily report to the owner.
- **Device**: a phone, computer or browser the owner has signed in from.

**Terms from [forge-control.md](forge-control.md)**
- Its "Forge in one page" section defines the method, the gate, the team (lead, workers, verifier, Sparks, Judge),
  jobs, budgets and the weekly Claude share.
- **The fence** (forge-control §1): the sandbox around every agent (bubblewrap for files, pasta for the network).
  - It hides the owner's credential folders, including `~/.config/gh` and `~/.ssh`.
  - Its **`command` profile** fences commands a repository defines.
- **The tool server and roles** (forge-control §2): the server agents call forge through. Each role, such as the
  orchestrator, has an allowlist of API routes.
  - **Proposals** are changes only the owner may make. An agent prepares them; the owner applies them with one click.
- **Owner turn** (forge-control §2): a chat turn started by an owner message. Only such turns may make changes.
- **Delegates** (forge-control §4): read-only subagents the orchestrator or a lead can start.
- **Decisions D8 and D9:**
  - D8: the gate reads the owner's live settings from the main checkout;
  - D9: forge verifies and gates each task itself, in a checkout it makes from its own repository.
- **Phase 1b:** each worker builds in its own clone of the repository.

**UI words**
- **Needs you** is today's Inbox.
- An **action card** is the chat's record of one thing an agent did.
- **Headquarters** is the company's home screen (Phase C1).
- The **Keys panel** is the form for secrets.
- **Remove** is the owner's unregister-repository action.

**Process words**
- **EGM** is the plan-and-review method this project uses. A design is reviewed in five stages by fresh agents with no
  conversation history ("Goldfish"), and a built change gets a Goldfish diff review.
- The **fake runtime** is forge-control Phase 0's scripted test agent, used so e2e tests need no model and no paid
  service.

## The Problem

1. **Forge stops at a local merge.** Pushing, pull requests, CI, releases and deploys are done by hand.
   - `CLAUDE.md` says "Forge never writes to GitHub".
   - The only GitHub code is a read-only issue import (`app/src/sched.rs` `run_github`, which runs `gh issue list` with
     the owner's `gh` login).
2. **Recurring work is not grouped by purpose, and none of it reaches a team.**
   - Automation actions are only `verify`, `check`, `discover`, `agent` and `github` (`sched.rs` `validate`).
   - `agent` and `github` start solo agent jobs that wait for the owner's review. No routine can ask a lead for tasks.
   - Nothing writes the owner one daily summary.
3. **The orchestrator cannot create projects, teams or routines**, even after forge-control Phase 2.
4. **The owner must sit at this machine.**
   - The app listens on `127.0.0.1`.
   - Remote use means exposing the port (`forge app --install --host 0.0.0.0`), protected only by a password.
   - There is no installable phone app and there are no notifications.
5. **No desktop app.** `CLAUDE.md` says "Desktop app: Tauri, later".

## Goals

*   **Shipping by policy.** A verified change travels as far as its repository's ship policy allows (PR, GitHub base
    branch, deploy), without the owner, and no further.
*   **When forge itself lands a change on GitHub's base branch, the base becomes exactly the commit forge verified**
    (a fast-forward). If the base moved, the task is verified again first.
    - At level `pr`, people or CI merge, and that guarantee is theirs.
    - Forge cannot stop someone with GitHub rights from pushing directly.
*   **Agents still never push.** Only forge's own release code, outside every fence, talks to GitHub.
*   **No new secrets for deploys.** By default, deploys happen where the code is hosted, triggered by forge's push, and
    forge holds no deploy secret (Q7).
*   **The chief of staff creates projects, teams and department routines**, within the owner's budgets and daily count
    limits.
    - Loosening the method or a ship policy, raising a budget and creating a department are proposals.
    - Only the owner answers decisions.
*   **Six built-in departments**: Product and research, Engineering, Quality, Release and operations, Maintenance,
    Support and intake. The owner can approve custom departments the chief proposes.
*   **The owner hears from forge away from home**, through the private network (Q1): one briefing a day and a
    notification for each decision.
*   **The same screens on the web, an installable phone app (a PWA) and a Tauri desktop app.** Each screen is built
    once, for desktop and phone widths.
*   **Each phase ships on its own.** It is reviewed with EGM before it is built, and checked by forge's checks and e2e
    tests, with screenshots, videos or logs as evidence.

## Non-Goals

*   No agent pushes, merges on GitHub, deploys, or holds a GitHub or deploy credential.
*   No permission beyond `research` and `plan` for any department the chief can manage.
*   Quality cannot be disabled, bypassed or replaced by any agent or department.
*   No new budget kind in this plan. Per-department dollar budgets wait until spending outside the weekly Claude share
    becomes a real problem (forge-control Roadmap R4 lists money ideas for later).
*   No native phone app. The PWA comes first (Q5).
*   No public exposure of the engine.
*   This plan changes nothing in forge-control's Phases 0 to 4 before they ship. Phase C2a later changes the merge step,
    and only for repositories above `local`.
*   No themes. The look stays Pyre (owner, 2026-11-27).
*   Not designed here, kept as research for later (notes in `.egm/forge-control/`):
    - an event-log database;
    - linked machines;
    - a computer and screen per agent;
    - a shared live browser with Take control;
    - shipping batches of verified tasks together (merge trains).

## Open Questions

**Decided by the owner, 2026-11-27:**
- Q1 (a): Tailscale.
- Q2 (a): the owner's `gh` login.
- Q3 (a): the ship policy lives in forge's own state.
- Q4 (a): the chief creates projects, teams and routines within limits.
- Q5 (a): a PWA first.
- Q6 (a): shipping first.
- Q7 (a): hosts deploy from git.

The options are kept below for the record.

These are the owner's decisions, numbered Q1 to Q7 so they do not mix with the phases (C0 to C6) or forge-control's
decisions (D1 to D9). The recommended option is listed first.

*   **Q1. How the owner reaches forge away from home.**
    - (a) **Tailscale.** The owner's devices join a private network, and `tailscale serve` gives forge an HTTPS address
      only those devices can reach. It is free for personal use (as of 2026-11). Fails if the owner wants to open forge
      on a device that cannot run Tailscale. Tailscale must also be on in the phone to open a notification.
    - (b) **Cloudflare Tunnel with Cloudflare Access.** A public HTTPS address behind Cloudflare's login. Fails "no
      public exposure", and puts a third party in front of every request.
    - (c) **Forge's own relay server, as T3 Code has.** Fails on effort: a server to run, patch and secure, for one
      owner.
*   **Q2. GitHub identity for the release code.**
    - (a) **The owner's existing `gh` login**, which `run_github` already uses. On this machine it has the `repo` and
      `workflow` scopes, and fences already hide `~/.config/gh` from agents. Fails if the owner wants limits per
      repository; that needs (b).
    - (b) **A fine-grained token** limited to chosen repositories, kept in forge's secret file. Fails on setup effort
      compared with (a).
    - (c) **A GitHub App** with a bot identity. Fails on setup effort for one owner.
*   **Q3. Where a repository's ship policy lives.**
    - (a) **In forge's own state** (`~/.forge/app/ship/<repo>.json`), which only the owner's screens change. Nobody
      with GitHub access can change it, and agents cannot reach it. Fails if the owner wants it to travel with the
      repository's files; it must be set again if the repository moves.
    - (b) **In `forge.json`, protected like `method`.** Fails because anyone who can merge on GitHub could change it,
      and forge's main checkout follows GitHub.
*   **Q4. May the chief of staff create projects, teams and routines without asking?**
    - (a) **Yes,** within budgets and daily count limits (default: 2 new projects and 4 new teams a day). Each creation
      is an action card and appears in the briefing, and the card links to the owner's Remove. Fails if the owner wants
      to approve every new team.
    - (b) **Every creation is a proposal.** Fails the goal of taking as little of the owner's time as possible.
*   **Q5. Phone.**
    - (a) **A PWA first**: the web app installed on the phone, with Web Push. T3 Code ships both a native Expo app and a
      PWA. Fails if notifications arrive late or not at all on the owner's phone. On iPhone, Web Push needs the PWA
      installed (iOS 16.4 or newer) and shows no answer buttons.
    - (b) **A native app (Expo).** Fails on effort: a second UI codebase, plus app-store work.
*   **Q6. Build order.**
    - (a) As listed in the plan: the company and chief, then GitHub shipping, deploys, triggers, the phone, and the
      desktop app.
    - (b) Phone access (Phase C5) right after Phase C1, if the phone matters more to the owner than shipping.
*   **Q7. How deploys run.**
    - (a) **Where the code is hosted.** The hosting platform (Vercel, Netlify, Fly, Render, a server with a git hook)
      deploys when forge lands code on a branch it watches. Forge holds no deploy secret, and checks health by
      fetching the app's URL. Fails if a project's host cannot deploy from git.
    - (b) **GitHub Actions environments.** Forge triggers and watches a workflow, and the secrets live in GitHub.
      Workflow files are owner-ask paths, because agents can edit them. Fails on per-repository CI setup.
    - (c) **A deploy command run by forge**, with secrets from forge's secret file. Fails on safety: a deploy command
      runs the repository's code (build scripts, configs), which agents can edit, with those secrets and internet
      access. Use it only with short-lived, narrowly scoped tokens, and with the owner's eyes on deploy files.

## Critical User Journeys (CUJs)

### CUJ 1: A new project from one message

*   **Given**: The company runs, and the budgets and daily count limits have room.
*   **When**: The owner writes to the chief of staff: "Start a web dashboard for Systms, Next.js, same login, staging
    when it works."
*   **Then**:
    - The chief creates the repository in the owner's projects folder, registers it and creates its team. Each step is
      an action card.
    - It proposes a ship policy: "land on main after CI, staging deploys from main, production asks you". The owner
      approves with one tap. Approving a policy for a repository with no GitHub remote also creates the private GitHub
      repository (`gh repo create`, with the owner's login).
    - In the same owner turn, the chief starts a research delegate on the stack and sends the brief to the new team's
      lead. Both are direct actions, not routines.
    - The lead plans; Engineering builds; Quality verifies; Release ships by the policy.
    - The next briefing lists what shipped, with links to the evidence.

### CUJ 2: Shipping by policy

*   **Given**: Systms' policy is `level: main`, CI required. Staging deploys from `main` on its host (Q7 a). Production
    deploys from branch `production`, which waits for the owner. `auth/**` asks the owner.
*   **When**: Forge verifies and gates task T21 in its own checkout. The verified commit `abc123` is built on top of
    GitHub's current `main`.
*   **Then**:
    - Release pushes `abc123` to branch `forge/systms-t21` and opens a PR with the task, the checks, the verifier's
      verdict and an evidence link.
    - The repository's CI runs on `abc123`. When it is green, and GitHub's `main` is still the commit `abc123` was built
      on, Release lands it: a fast-forward push, never a force push. `main` is now exactly `abc123`, and forge's local
      main fast-forwards to match.
    - The host deploys staging from `main`. Release checks the staging URL and writes each step to the release log.
    - If GitHub's `main` moved meanwhile, the task goes back to be brought up to date and verified again, then ships.
    - If CI fails, the task goes back to its worker with the CI output, like a verifier FAIL.
    - If T21 had touched `auth/**`, it would wait for the owner's "Ship T21?" before anything is pushed. Only tasks
      that depend on T21 wait; the others keep landing, because T21 is not in `main`.

### CUJ 3: Production breaks at night

*   **Given**:
    - Support and intake polls the error tracker every 5 minutes (a routine);
    - a slice of the weekly Claude share is reserved for fixes;
    - production deploys from branch `production`, and its health URL reports the live commit.
*   **When**: New errors appear at 03:00, 10 minutes after T21 reached production.
*   **Then**:
    - The alert came within T21's watch window. T21 touched no "ask" path, so Release lands on `production` a commit
      with the last good commit's tree. That rollback is pre-authorized: that tree was verified and already ran in
      production.
    - The routine asks the project's lead for a fix task, with "this error no longer happens" as an acceptance criterion.
    - The fix goes through the team, Quality and Release. Because it started from outside text, it ships at most to the
      PR stage, unless the owner raised that limit.
    - The 07:00 briefing reports all of it.

### CUJ 4: A decision from the phone

*   **Given**: The owner's phone has forge installed as a PWA, with Tailscale on (Q1 a).
*   **When**: A decision is needed ("Which payments provider?").
*   **Then**: The phone shows a notification. Tapping it opens Needs you with the options and the recommendation. One tap
    answers, and the team continues.

### CUJ 5: A custom department

*   **Given**: The owner tells the chief: "I want someone to keep every project's docs current."
*   **When**: The chief drafts a "Docs" department.
*   **Then**:
    - The proposal card shows its purpose, a weekly `lead` routine on each repository, its model and the permission
      `plan`.
    - The owner applies it.
    - Each week, the routine asks each lead to add doc tasks. Those tasks go through the team, Quality and Release.

## Technical Plan (Architecture)

```text
 Devices: browser | phone (PWA) | desktop (Tauri)
     │  HTTPS through the private network (Q1) ──► 127.0.0.1:4547 (remote listener: always sign-in)
     ▼
 Forge engine (Rust, systemd user service)   127.0.0.1:4545 local only | :4547 remote only | tool port
     ├─ Chief of staff ─ tool server role "chief"
     ├─ Departments ─ ~/.forge/app/company.json + routines (sched.rs)
     ├─ Teams per project ........................................ Engineering
     ├─ Verify + gate in forge's own checkout ...................... Quality (forge-control D9)
     ├─ Release (release.rs) ─ push verified commit, PR, CI, land by fast-forward, follow GitHub, deploy, rollback
     │      ship policy in ~/.forge/app/ship/<repo>.json (owner-only); GitHub through the owner's gh login
     ├─ Briefing + notifications (Web Push; native for Tauri)
     └─ Agents in fences ─ no GitHub login, no deploy secret, no route to 4545 or 4547
```

### 1. The chief of staff

This is the orchestrator from forge-control, with a role `Chief` that extends its allowlist (forge-control §2):

| Added route (all exist today) | Rule |
|---|---|
| `POST /api/projects` (new repository and team from a name and a brief) | `parent` must be the owner's projects folder (a new App setting); daily count limit |
| `POST /api/repos` (register an existing repository) | path under the projects folder; never a repository on the never-ship list |
| `POST /api/repos/{id}/team` (create a team) | models from App settings' defaults per role, or any model the machine offers; daily count limit |
| `PUT /api/repos/{id}/team` | may also set `brief` and models per role, besides forge-control's pause, start and lower agent count |
| `POST /api/repos/{id}/schedules`, `PUT/DELETE /api/schedules/{sid}` | only routines whose action its department's permission allows (§2 of this document); it may change or delete only routines it created |

**Still owner-only** (proposals, or the owner's own screens):
- the method, the ship policy, and the team's auto-merge switch;
- app settings, budgets, keys and secrets, and the never-ship list;
- creating departments;
- answering decisions;
- removing a repository;
- force-merge.

**When writes are allowed.** Writes still need an owner turn (forge-control §2). The exception is a routine run: it
runs with its own department's permission, never the chief's.

**The never-ship list** (App settings, enforced in code) holds the owner's real sponsypal repository, by path and by
GitHub remote URL. URLs are compared after normalizing them: ssh or https, `.git` suffix and letter case. If the test copy
`sponsypal-forge` still has the real repository as its `origin`, it is blocked too. That is intended. `CLAUDE.md`'s hard rule is: never merge or push to it; agents use the test copy `sponsypal-forge`. A
repository on the list cannot be registered by the chief, and cannot get any ship level above `local`.

**The daily briefing** is the one routine of an internal record, "Office of the chief", with permission `research`. At
the owner's chosen time it takes one turn in a thread titled "Briefing": it reads state through tools, writes a short
report and sends it as a notification. It changes nothing else.

### 2. Departments and routines

**Built-in departments are names for existing code.** Engineering is the teams; Quality is the verifier, Sparks, Judge
and gate; Release is `release.rs`. They cannot be deleted, and Quality cannot be disabled.

**The other departments are records** in `~/.forge/app/company.json`. That covers Product and research, Maintenance,
Support and intake, custom ones, and "Office of the chief":

```text
Department { id, name, purpose, enabled, repos: "all" | [repo], model, permission: "research" | "plan" }
```

**Each routine carries a department id** and runs with that department's permission, from a fixed set in code:

| Permission | Routine actions it allows | A run may |
|---|---|---|
| `research` | `research` (new) | start read-only research and review delegates; add backlog ideas; write a report |
| `plan` | `research`, `lead` (new) | as `research`, plus message a project's lead, who plans tasks for the team |

- **`lead`** posts the routine's text to the project's lead chat, the same thing `POST /api/repos/{id}/team/chat` does.
  The existing `github` issue import feeds `lead` instead of starting a solo agent job.
- **Outside text is capped.** Outside text means GitHub issues, error alert text, and research findings that came from
  web pages, including backlog ideas made from them.
  - It never enters the lead's chat history. A `lead` routine that carries outside text runs as a one-shot lead job
    (an intake run). Its text is not stored in `team.chat` or in reports that feed later prompts, and every task it
    plans is marked as coming from outside text.
  - Those tasks ship at most to level `pr` by default, whatever the repository's level. The owner can raise this per
    repository.
  - The lead's prompt already treats such text as data. The cap is what keeps an injected issue from reaching `main`
    unseen.
  - Accepted gap: content fetched while code builds or runs (a dependency's package files, for example) is not tracked.
- **Owner-only actions.** `agent` routines (a solo writer) and `verify`, `check` and `discover` routines stay owner-only,
  as today. The chief cannot create `agent` routines.

| Built-in department | Mechanism |
|---|---|
| Product and research | `research` routines, delegates (forge-control §4), backlog, daily review (Phase C4) |
| Maintenance | `lead` routines: lint debt (an `agent` routine today, moved to `lead`), dependency upgrades, flaky tests |
| Support and intake | `lead` routines: GitHub issue import (exists); error tracker polling (Phase C4) |

### 3. Release and operations

`app/src/release.rs` is forge's own Rust code. It holds no secret: it runs `gh` and `git` with the owner's login.

**The ship policy** is owner-only state (Q3 a), stored in `~/.forge/app/ship/<repo>.json`:

```text
Ship {
  level: "local" | "pr" | "main",   // default "local" = today's behaviour
  base: "main",                      // GitHub branch it lands on
  ci: { required: [check names] | "all", timeout_minutes: 60 } | "none",
  ask: [".github/**", "auth/**", "migrations/**"],   // a task touching these waits for the owner before any push
  outside_text_level: "pr",          // highest level for tasks planned from outside text
  deploys: [ { name, from: "branch:<name>", health_url?, alert_threshold?, watch_minutes: 30, auto: true|false } ]
}
```

| Level | After forge's own verify and gate pass (forge-control D9) |
|---|---|
| `local` | today: merge into the local checkout (`--no-ff`); nothing leaves the machine |
| `pr` | push the verified commit to `forge/<key>` and open a PR; people or CI merge it; forge's local main follows GitHub |
| `main` | `pr`, then wait for CI on that exact commit; when green, land it on GitHub's base by fast-forward |

**The verified commit and the merge point** (levels above `local`):
- **GitHub's base branch is the source of truth.** Forge's local main only follows it by fast-forward. Forge never
  merges a task into local main before it lands on GitHub, and it never resets or rewrites local main.
- **Raising a repository above `local`** requires local main to equal GitHub's base or be its ancestor. If local main
  holds commits GitHub lacks (earlier local merges, or the owner's own commits), Release shows them. The owner pushes
  them by hand after looking, or keeps the repository at `local`. Forge never pushes commits it did not verify.
- **Above `local`, every way into main goes through Release.**
  - Solo `agent` jobs: the owner's Approve sends them through the same landing.
  - Force-merge and `isolation: inplace` are refused above `local`. The owner can still push by hand.
- **The owner's working tree.** Release moves local main only when it is safe:
  - when main is not checked out, it updates only the branch reference;
  - when main is checked out and clean, it fast-forwards it;
  - when main is checked out with uncommitted changes, it waits and tells the owner.
- **Before verification**, the worker's clone is brought up to date with GitHub's base: forge fetches GitHub into the
  main checkout by fast-forward, then into the clone. So the verified commit sits on top of the base it will land on.
- **Landing** is `git push origin <sha>:<base>`: a normal push, never a force, and only a fast-forward. Afterwards the
  base is exactly the verified commit, and Release fast-forwards forge's local main.
- **When a task lands.** Once CI is green on its commit, the push happens in forge's existing merge step, which already
  runs one task at a time (`team.rs` `spawn_loop`). The step checks that the base has not moved, then pushes.
- **If the base moved**, the task is brought up to date and verified again. That is usually because another forge task
  landed first:
  - after a clean update, "verified again" means forge's own trusted verify and gate, plus CI on the new commit. The
    verifier agent's and Sparks' judgement of the task's own diff still stands;
  - after an update with conflicts, the worker resolves them and the task gets a full review;
  - only base movement from outside forge counts toward a limit of 3 rounds, after which the owner gets a decision;
  - throughput is roughly one CI run per landing when many tasks finish together. For example, with 10-minute CI that
    is about 6 landings an hour per repository. Merge trains are listed for later.
- **Dependent tasks** wait until the task they depend on has landed. The lead's planning counts landed tasks.
- **Protected base branches.** Before each landing, Release reads the base branch's protection and rulesets (one `gh
  api` call). If any rule applies, the repository cannot use level `main` and its tasks stop at `pr`. Forge never
  bypasses protection, though the owner's login is an admin and could, and it never approves its own PR. The owner's
  repositories start unprotected; special handling for protected branches can come later if one needs `main`.
- **CI.** "CI green" means every required check (or every check, for `"all"`) reports success for the exact commit on
  its `forge/*` branch.
  - Zero checks with CI required never counts as green. Skipped and neutral checks do not count as success for a
    required check. A list of required check names is recommended over `"all"`, because checks that register late can
    be missed.
  - A failed check is rerun once (to rule out a flaky check), then the task goes back to its worker with the output.
  - A timeout becomes an owner decision.
  - `ci: "none"` skips the wait, for repositories without CI.
- **Following GitHub.** After any change on GitHub that forge did not land (a person merged at level `pr`, or someone
  pushed), Release updates local main in this order:
  1. fetch;
  2. compare the trees of local main and GitHub's base for owner-owned paths (`forge.json`, `.forge/**`, the method's
     protected paths). If they differ, the change was not landed by forge, and it was not part of a task the owner
     already approved, pause the repository and ask the owner before forge uses those settings;
  3. move local main by fast-forward, following the working-tree rule above.

  If GitHub's history is not a fast-forward of local main (a squash merge or a force push), Release never resets local
  main. It saves a backup reference, stops the repository and asks the owner.
- **Asking the owner.** A task that touches a `ship.ask` path or an owner-owned file waits for the owner's "Ship it?"
  before anything is pushed. Waiting before the push is the safe point, because GitHub runs workflow files from a
  pushed commit with the repository's secrets.
  - The matcher is forge's existing risk classifier: `forge review-tier` with the owner-owned list and
    `method.protect`, which `app/src/temper.rs` already calls, with `ship.ask` added. Its full-review list already
    covers `.github/**`, `*auth*` and migrations.
  - A waiting task is not in `main`, so only the tasks that depend on it wait. The owner judges it from forge's
    evidence; CI runs after the approval.
- **Task states at level `pr`.**
  - The task is "in review" while its PR is open. Release asks GitHub for the PR's state (`gh pr view`): "landed" when
    GitHub reports it merged (any merge method), "closed" when it was closed without merging. Then its lead is told.
  - Forge does not rebase its open PRs on its own. A conflicting PR is marked on the Release screen, where the owner can
    send it back to its team.
  - Dependent tasks wait for "landed".
- **Team auto-merge.** The team's auto-merge switch, when off, still holds every task for the owner before it lands,
  at every level.
- **The method must be on.** A level above `local` requires the method's gate, verification and config protection.
  Loosening any of them drops the repository to `local`, with a notice.
- **Git and gh hygiene.**
  - Release's git commands run with `-c core.hooksPath=/dev/null`, so a committed pre-push hook never runs.
  - Pushes go over HTTPS through `gh`'s credential helper, even when the remote is SSH.
  - The PR body holds the task, its acceptance criteria, the check results, the verifier's verdict and a link to the
    evidence in forge. Evidence files stay in forge.
- **A repository with no GitHub remote.** When the owner approves a level above `local`, Release runs
  `gh repo create --private`, adds the remote and pushes the base.

**Deploys (Q7 a).** A deploy entry names the branch its host deploys from: `main` for staging, or a production branch
such as `production`.
- **Moving the branch.** An `auto: true` entry on `main` follows landing. Any other branch moves by fast-forward push.
  An `auto: false` entry waits for the owner's "Ship to production" before Release fast-forwards it to the verified
  commit. Branches are used rather than tags because common hosts (Vercel, Netlify, Render) deploy from branches, and
  moving a tag is a force update.
- **Knowing what runs.** A deploy is judged only when forge can read the commit that is live. Either `health_url`
  returns the commit hash, or the host posts a GitHub deployment status naming it, which Vercel, Netlify and Render do
  and which forge reads with the same `gh` login. No host token is needed. If forge cannot read it, health is
  "unknown": no rollback runs automatically, and the last good commit does not advance.
- **The watch window.** Once the live commit is the new one, Release watches health and the error tracker for
  `watch_minutes` (the error tracker from Phase C4 on). An alert counts when the error rate passes `alert_threshold`,
  so a single error does not trigger it.
  The alert is blamed on the commit that is live when it arrives.
- **The last good commit** is the most recent live commit that stayed through its full watch window healthy. For
  `auto: false` entries, the owner must also have approved it.
- **Rollback** lands, on the deploy branch, a commit whose tree equals the last good commit's tree (checked before the
  push). It is pre-authorized only when the commits being rolled back touch no "ask" path, in particular no
  `migrations/**`. Otherwise it becomes an urgent owner decision, because old code on a new schema can break things. In
  both cases forge tells the owner.

**Run once.** Each release step is written to the release log as `started` before it runs, and as `done` or `failed`
after. At start-up, a `started` step is reconciled:
- a push is checked against the remote ref (done, or retried once);
- a PR is found by its branch;
- a deploy branch move is checked against the branch;
- a step whose outcome forge cannot know becomes an owner decision, never a blind retry.

The log is shown on the Release screen and in the briefing.

### 4. Away from home, and devices

**Two listeners, each with one meaning.**
- Port 4545 becomes local-only. It refuses any request whose `Host` is not local, and any request carrying Tailscale's
  identity headers (`Tailscale-User-Login`). Both are new: today a non-local `Host` on 4545 is let in after sign-in.
- Port 4547 is a new listener on `127.0.0.1`, remote-only. Every request takes the sign-in path without consulting the
  locality check, and none can change the password or the remote settings.
  - It also accepts only the tailnet name as `Host`, which blunts DNS rebinding against the sign-in page.
  - The Tailscale identity header there only names devices. Any local process could fake it, so it grants nothing.
  - The setup guide warns that `tailscale funnel` on the same port would make forge public.
- The old `--host 0.0.0.0` mode is retired in Phase C5, with a notice.

**Setup.** Forge's setup button runs `tailscale serve` itself, pointed at 4547, so the port is always right. Phase C5's
design first confirms, by a test, what `Host` and identity headers `tailscale serve` sends.

**Sign-in.**
- The password hash moves from one salted SHA-256 to a slow hash (scrypt or argon2) once it guards remote access.
- Logins are rate-limited (forge-control Phase 1a).
- Today's sessions become a device list with Remove. Each device is named from the Tailscale identity header and shows
  when it was last seen.

**PWA.**
- A manifest, icons, and a service worker that caches the app shell.
- Web Push: the engine keeps a VAPID key pair in its secret file, plus each device's subscription.
- Payloads are end-to-end encrypted to the device. By default they hold only a title and a link, so only those show on
  a locked screen.
- The HTTPS certificate Tailscale issues puts the machine's tailnet name in public certificate logs.

**Phone screens** (Briefing, Needs you, Chat, Company) are the same screens as the desktop, at 390 px.

### 5. Desktop app (Tauri)

- **It is a client, not the engine.** A Tauri window loads the same web UI, and closing it never stops the company. It
  connects to 4545 locally, or to a remote engine address.
- **What it adds over an installed PWA:** a tray icon with the Needs you count, start at login, native notifications,
  and an installer.
- **Notifications.** WebKitGTK, Tauri's webview on Linux, has no Web Push. So notifications come from a new server-sent
  events route on the engine, which the Tauri shell listens to.
- **The UI stays webview-compatible**, as `CLAUDE.md` already requires.

## Alternatives Considered

The rejected options inside each decision (Q1 to Q7) are in Open Questions. These are the larger alternatives.

### Alternative A: Agents push and open PRs themselves (Paperclip, T3 Code; research §2.1 and §1.1)

*   **Pros**: No release code to write.
*   **Cons**: Every agent would need a GitHub credential, and the pushed commit could differ from the verified one.
*   **Reason for Rejection**: It breaks "agents never push" and forge-control D9.

### Alternative B: Merge locally first, then push (the first draft of this design)

*   **Pros**: Keeps today's local merge.
*   **Cons**: Once a task is in local main, a CI failure or a moved GitHub base cannot send it back cleanly. Later tasks
    build on it, and an "ask" task blocks every task after it.
*   **Reason for Rejection**: GitHub's base is the source of truth, and a task lands there before local main follows.

### Alternative C: GitHub's merge button, merge queue or rulesets as the merge point

*   **Pros**: The usual GitHub flow, with queueing built in.
*   **Cons**: The merge button builds a commit forge never saw. A merge queue rewrites commits, and it is not available
    on every plan for private personal repositories.
*   **Reason for Rejection**: Forge lands by fast-forward, so the base becomes exactly the verified commit. A protected
    base keeps the repository at level `pr`, where people merge.

### Alternative D: Departments as separate long-running agents with their own memory

*   **Pros**: Matches the company picture literally.
*   **Cons**: Always-on agents spend while idle, and their work is unchecked unless it goes through a team anyway.
*   **Reason for Rejection**: A department is a record over routines, delegates and teams, so all work still meets
    Quality.

### Alternative E: Notifications through ntfy or Telegram instead of Web Push

*   **Pros**: Works without Tailscale on the phone; reliable delivery.
*   **Cons**: An outside service sees every notification's content and metadata.
*   **Reason for Rejection**: Web Push payloads are end-to-end encrypted. ntfy stays possible later as an owner option.

### Alternative F: A native phone app first (T3 Code's Expo app)

*   **Pros**: Native push, which does not depend on the browser's Web Push support.
*   **Cons**: A second UI codebase and app-store work.
*   **Reason for Rejection**: The PWA reuses every screen at a fraction of the effort (Q5).

### Alternative G: Expose the engine to the internet with the password

*   **Pros**: No extra software.
*   **Cons**: A single password would guard a machine that runs agents and holds the owner's GitHub login.
*   **Reason for Rejection**: The private network keeps the engine unreachable from the internet.

### Alternative H: Write every phase's detailed plan now

*   **Pros**: One review for everything.
*   **Cons**: Later phases depend on code that earlier phases change.
*   **Reason for Rejection**: File-level plans would be wrong by the time they are built. Each phase is designed just
    before it is built.

--------------------------------------------------------------------------------

## Risks and Mitigations

The likelihood and impact ratings are the author's estimates.

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| A bad change reaches production | Low / high | Quality's gate; CI on the exact commit; production `auto: false` by default; "ask" paths; health check; pre-authorized rollback to the last good commit |
| An injected GitHub issue or alert text leads to harmful code | Medium / high | Outside text is data in prompts; tasks born from it ship at most to `pr` by default; Quality reviews every task |
| The owner's GitHub login leaks to an agent | Low / high | `~/.config/gh` and `~/.ssh` are never bound into a fence; only forge's own processes use the login |
| Deploy credentials reach agent-written code | Low with Q7 a / high | Q7 (a) keeps deploy secrets on the host, never in forge; (b) and (c) carry the warnings in Q7 |
| Someone changes the ship policy through GitHub | Low / high | The policy lives in forge's owner-only state (Q3 a); incoming changes to owner-owned files pause the repository |
| The chief creates too many projects or teams | Medium / medium | Daily count limits; budgets; cards with Remove; the briefing; Q4 (b) if the owner prefers |
| Remote access lets someone else in | Low / high | Private network; a remote-only listener; a slow password hash; rate limits; a device list |
| The weekly Claude share runs out before a night fix | Medium / medium | A reserved slice of the share for trigger-born fix tasks (Phase C4) |
| A busy repository's base moves often | Medium on shared repos / medium | One task lands at a time; a cheap re-verify after a clean update; the owner hears after 3 rounds |
| A rollback fails, or would cross a migration | Low / high | Rollbacks crossing "ask" paths are owner decisions; a failed rollback sends an urgent notification; the release log shows the last good commit |
| Local commits that exist only on this machine are lost | Low / high | Release never resets or rewrites local main; raising a level needs local main on GitHub first; divergence stops the repository with a backup reference |
| Agent-edited workflows run with GitHub's secrets | Medium / high | Workflow and action files ask before any push |
| The release log is half-written after a crash | Low / medium | Each step is written as `started` before it runs; start-up reconciles it or asks the owner |
| Throughput: one landing at a time per repository, one machine | Certain / medium at scale | Accepted for now; merge trains and linked machines are listed for later |

## Non-Functional Requirements

*   **Security:** credentials only in forge's own processes; remote access only through the private network and the
    remote-only listener; a slow password hash; notifications free of task content by default.
*   **Reliability:** every release step is logged before it runs and reconciled at start-up; landings are serialized per
    repository.
*   **Scalability:** one landing at a time per repository, and all agents on one machine. Both are accepted limits for
    this plan.
*   **Cost:** routines run only on their schedules or triggers, inside the existing budgets.

## Additional Resources

*   [forge-control.md](forge-control.md): the foundation (fence, tool server, subagents, Stop everything).
*   [forge-control-and-autonomy.md](../research/forge-control-and-autonomy.md): T3 Code, Paperclip, Grok Bot, Nod.
*   [forge-factory/vision.html](forge-factory/vision.html): the owner-facing vision mockups.
*   [CLAUDE.md](../../CLAUDE.md): the owner's principles, including "make the smallest complete change".

--------------------------------------------------------------------------------

## Detailed Implementation Plan

This is the roadmap. Each phase lists its scope, the parts of forge it touches, what proves it, and what it depends on.
- **Before a phase is built**, it gets its own design document (`docs/designs/forge-company-<phase>.md`), written the
  way `skills/egm-draft` describes and reviewed with all five EGM stages.
- **New screens** get Pyre mockups the owner approves first. Each screen is built once, at 1440, 1024 and 390 px.
- **Sizes** are rough agent-days: S up to 1, M 2 to 4, L about a week.

### Foundation: forge-control Phases 0 to 4 (approved)

Bug fixes, the fence, the orchestrator on tools, subagents, and Stop everything.
- Nothing below starts before forge-control Phase 3 ships.
- Release (Phase C2a) also needs forge-control Phase 1b.

### Phase C0: Update the rules (size S)

*   `CLAUDE.md` and `AGENTS.md`:
    - "Forge never writes to GitHub" becomes "Agents never push. Only forge's release code pushes, after the gate, as far
      as the repository's ship policy allows."
    - "Desktop app: Tauri, later" points to this plan.
    - The sponsypal rule points to the never-ship list.
*   `README.md`: the company concepts in plain words.
*   Proof: the owner reads the diff and approves it. No code.

### Phase C1: The company and the chief of staff (size M)

*   **Scope:**
    - `company.json` and the permission sets;
    - the `lead` and `research` routine actions, and routines that carry a department;
    - intake runs for outside text, with tasks marked as coming from outside text. The `github` import moves onto
      `lead` here; the cap on how far marked tasks ship applies once Phase C2a adds levels;
    - the `Chief` role and its routes, with the projects-folder setting, the never-ship list and the daily count limits;
    - custom departments as proposals;
    - the daily briefing;
    - the rename to "Chief of staff";
    - the Company screen, which also starts Headquarters;
    - the sidebar regrouped into Headquarters, Chief of staff, Needs you, Departments and Projects.
*   **Touches:** `app/src/tools.rs`, new `app/src/company.rs`, `app/src/sched.rs`, `app/src/orchestrator.rs`,
    `app/src/main.rs`, `app/src/jobs.rs` (App settings fields), `web/src/App.tsx`, `web/src/views/Chat.tsx`, and a new
    Company view.
*   **Proof:**
    - unit tests for each route rule, the count limits, the never-ship list, and the refusals: raising a budget,
      changing a ship policy, creating a department, an `agent` routine;
    - unit tests for the `lead` action;
    - e2e on the fake runtime: CUJ 1 up to the plan, and CUJ 5;
    - a video.
*   **Depends on:** forge-control Phases 2 and 3.
*   **Mockups:** the Company screen, the sidebar, department cards.

### Phase C2a: Release I, pull requests (size M)

*   **Scope:**
    - the ship policy state and its owner screen;
    - `release.rs` for level `pr`: push the verified commit and open the PR;
    - the change of merge point for repositories above `local` (GitHub first, then local main follows);
    - updating clones from GitHub's base;
    - following GitHub, with the pause on incoming owner-owned changes and the stop on divergence;
    - never resetting local main, the working-tree rule, the raise-level check;
    - task states at `pr`, read from GitHub;
    - asking the owner before push, through the review-tier classifier;
    - the outside-text cap;
    - `gh repo create`;
    - the run-once release log;
    - the Release screen.
*   **Touches:** new `app/src/release.rs`, `app/src/jobs.rs` (`merge` and `merge_checkout` hand off to Release),
    `app/src/team.rs` (update from GitHub), `app/src/temper.rs` and `src/review-tier.ts` (`ship.ask`),
    `app/src/main.rs` (ship routes), and the Release view.
*   **Proof:**
    - unit tests against a local bare repository standing in for GitHub: pushing and the PR, following after a squash
      merge, the owner-owned pause, the divergence stop with a backup reference, and the run-once reconcile after a
      simulated crash;
    - e2e with `gh` replaced by a fake;
    - a manual run against a throwaway GitHub repository the owner creates, recorded as evidence;
    - a video.
*   **Depends on:** forge-control Phase 1b, C0 and C1.
*   **Mockup:** the Release screen and the ship policy form.

### Phase C2b: Release II, landing on GitHub's base (size M)

*   **Scope:**
    - level `main`;
    - the CI rules;
    - landing by fast-forward in the existing merge step;
    - re-verify after the base moved (cheap after a clean update);
    - the 3-round limit for movement from outside forge;
    - the protection check (protected means level `pr`).
*   **Touches:** `app/src/release.rs`, `app/src/team.rs` (the re-verify path, CI failure as a reject), the Release view.
*   **Proof:**
    - unit tests against a bare repository: landing, the fast-forward refusal and re-verify, CI rules (zero checks,
      a rerun, a timeout), and a protected branch staying at `pr`;
    - e2e with a fake `gh`;
    - a manual run against the throwaway repository;
    - a video of CUJ 2 up to the landing.
*   **Depends on:** C2a.

### Phase C3: Release II, deploys, health and rollback (size M)

*   **Scope:**
    - deploy entries (a branch per environment) per Q7;
    - the owner's "Ship to production";
    - health checks and the watch window;
    - reading the live commit, the watch window with an alert threshold, the last good commit, and rollback by a
      commit with the same tree (pre-authorized only when no "ask" path is crossed);
    - Q7 (b) or (c), only if the owner picks them.
*   **Touches:** `app/src/release.rs`, the Release view, Needs you.
*   **Proof:**
    - unit tests with a fake host (health pass; health fail, then rollback) and for the tree-equality check;
    - e2e of a staging deploy with a fake host;
    - a video.
*   **Depends on:** C2b. Watching the error tracker during the watch window starts with C4; until then the window
    watches health only.

### Phase C4: Departments at work (size M)

This phase replaces forge-control Roadmap R2.

*   **Scope:**
    - routine triggers, each mapped in code to one fixed kind of work and rate-limited: main check failed, verify failed
      on main, task stuck, GitHub issue labelled, and error tracker polling (with the owner's tracker token in the
      secret file);
    - the reserved slice of the weekly share;
    - Maintenance routines (dependency upgrades, flaky tests) on `lead`;
    - Product and research's daily review.
*   **Touches:** `app/src/sched.rs`, `app/src/company.rs`, `app/src/jobs.rs` (the reserve in `weekly_wait`), and
    department routines on the Company screen.
*   **Proof:**
    - unit tests per trigger and its rate limit, and for the reserve;
    - e2e: a failing check on main wakes the lead once;
    - a fake tracker alert creates one fix task, capped at `pr`.
*   **Depends on:** C1. C2a is needed for fixes to ship. CUJ 3 as a whole needs C3 and C4.

### Phase C5: Away from home and the phone (size M–L)

*   **Scope:**
    - the remote-only listener and the local-only 4545;
    - Tailscale setup from App settings, after a test of its headers;
    - the slow password hash;
    - the device list;
    - the PWA, the service worker and Web Push;
    - notifications for decisions, failures and the briefing;
    - phone layouts for Briefing, Needs you, Chat and Company;
    - retiring `--host 0.0.0.0`.
*   **Touches:** `app/src/main.rs`, `app/src/auth.rs`, new `app/src/push.rs`, `src/cli.ts` (the `--host` notice), and
    `web/` (manifest, service worker, layouts).
*   **Proof:**
    - unit tests: 4547 always requires sign-in and refuses password changes, whatever its headers; 4545 refuses a
      non-local `Host` and Tailscale headers;
    - e2e at 390 px;
    - a manual run on the owner's phone (install, notification, one-tap answer), recorded as evidence.
*   **Depends on:** C1.
*   **Mockups:** the phone screens and the notification text.

### Phase C6: Desktop app (size M)

*   **Scope:**
    - a Tauri shell;
    - a local or remote engine address;
    - a tray with the Needs you count;
    - native notifications from the engine's event stream;
    - start at login;
    - a Linux installer first.
*   **Touches:** new `desktop/` (the Tauri project), `app/src/main.rs` (the event stream route), build scripts,
    `README.md`.
*   **Proof:** the app builds, the web UI's e2e tests are unchanged, and a manual run is recorded as evidence.
*   **Depends on:** C5.

### Later (research kept, not designed)

An event-log database, linked machines, a computer and screen per agent, a shared live browser with Take control, merge
trains, a native phone app, and per-department budgets.

### Verification Plan

*   **Every phase:** `npm test`, `npx tsc --noEmit -p web`, `forge check`, its e2e tests on the fake runtime, and
    evidence (a video for screens).
*   **Review:** each phase's design passes the five EGM stages before any code, and the Goldfish diff review after.
*   **Real accounts:** checks that need GitHub or a phone run by hand with the owner and are recorded as evidence.

--------------------------------------------------------------------------------

*Drafted with EGM*
