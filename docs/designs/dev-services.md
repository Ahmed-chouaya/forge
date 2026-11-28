# Dev services: forge starts a project's extra processes during every check, within the machine's memory

*   **Author:** Ahmed Chouaya
*   **Status:** Draft
*   **Date:** 2026-11-28

--------------------------------------------------------------------------------

## Owner summary

**What it does.** Today forge can start only one program to check a project's pages: its dev server. Systms needs two
(the Expo app and the Django backend), so every signed-in page failed and almost nothing merged. With this change you
list the extra programs in `forge.json` ("services"). Forge starts them itself for every check, each on its own free
port so parallel tasks never clash, waits until they answer, saves their output as evidence, and stops them afterwards.
For Systms that is one entry for the Django backend, using a throwaway database inside each task's folder, so your
real data is never touched.

**Memory.** On 2026-11-28 the machine ran out of memory and T3 was killed. Three small protections come first:

*   all of forge gets one memory limit (total memory minus 4 GiB); when forge runs out, the system kills something
    inside forge, not T3;
*   forge does not start agents or checks while free memory is low; it waits and spends no try;
*   only one page check (Metro plus a browser) runs at a time on the machine; others queue. An agent gives up after 15
    minutes of waiting; a merge simply retries later.

Finer control (a limit per check, several checks at once) is written down in [forge-memory.md](forge-memory.md) and
built only if these prove not enough.

**What changes for you.** Once, when no check is running: install the new forge version and add two lines to the
forge service (exact steps and rollback in the Phase 1 checkpoint). Approve one proposal card that adds the backend
to Systms' `forge.json`. App settings later shows a line if old forge processes are left running, with a Stop button
(you approve its look first). Checks queue more, so tasks may finish a bit later when several projects are busy.

**Not tested yet.** Everything here is a plan; Phase 4 tests it on the real Systms and answers the open questions
(Expo and its settings, the backend's start time, how much memory one check uses).

**Your decisions** (recommendation first; details under Open Questions):

1.  Every service must take its port from forge: **yes**.
2.  Systms' check backend uses a throwaway SQLite file per task, not your Postgres: **yes**.
3.  The Systms change comes as a proposal card you approve: **yes**.
4.  One page check at a time on this machine, for all projects: **yes**.
5.  One memory limit around all of forge (a check that dies for memory spends a try, as today; in rare cases the
    system may restart all of forge): **yes**.
6.  Sign in again on every check when a project has services: **yes**.
7.  Run checks that need no browser before starting the dev server: **yes**.
8.  An agent waits at most 15 minutes for its turn, then stops with a clear message: **yes**.

## Overview

Forge checks a change in a real browser: it starts the project's dev server, opens each affected page and records
video and screenshots. Today it can start only one process, the dev server in `forge.json` `dev.command`. Many apps
need more than one: a web front end plus an API server, for example. This design lets the owner list those extra
processes ("services") in `forge.json`. Forge then starts them itself, each on its own free port, only for the part of
a check that opens pages, waits until each answers, lets the verification browser reach exactly those ports, saves each
service's output as evidence, and stops them all right after. It works the same for an agent's own `forge verify` and
for forge's own check before a merge, and two checks at the same time never share a port.

More processes per check means more memory, and this machine has 15.2 GiB (`MemTotal` in `/proc/meminfo`). On
2026-11-28 the kernel killed the owner's T3 agent processes when several heavy jobs ran at once. So the design adds
three simple protections: one browser check at a time on the machine, a guard that does not start agents or checks
while free memory is low, and one memory limit around all of forge, so that when forge itself runs out, the kernel
kills inside forge, not T3. Finer control (a limit per check, measuring, several slots) is described in
[forge-memory.md](forge-memory.md) and is built later only if this simple version proves not enough.

### Forge in one paragraph

Forge is the owner's local tool for running a team of AI coding agents on the owner's projects. A local app
(`forge-app`, Rust) runs each project's **team**: a **lead** agent plans tasks, **worker** agents build one task each
in their own copy of the repository, and a **verifier** agent checks the worker's result. Agents prove their work with
`forge verify` (a Node CLI), which opens the project's pages in a browser and saves video and screenshots. When the
verifier passes a task, forge checks the commit again itself (the **pre-merge check**) and merges it only if its
**gate** passes. Every agent and every project command runs inside the **fence**, a sandbox with its own files,
processes and network. forge-app runs as the systemd user service `forge-app`, and every process it starts stays in
that service's cgroup.

### Glossary

| Term | Meaning here |
|---|---|
| fence | bubblewrap (files, processes) plus pasta (its own network namespace). A fenced process reaches the internet, but no address of this machine except ports the owner allowed in App settings (`app/src/sandbox.rs`) |
| `forge-app wrap` | runs one command inside a fence; forge's pre-merge check uses it for every project command |
| lead, worker, verifier | the agent roles above; each agent run is a **job** |
| team loop | forge-app's loop that runs every 4 s per team: starts agents, retries waiting merges, records events |
| try | a task gets 3 tries; a failed check or a refused merge spends one |
| gate | forge's final rule check before a merge (`forge gate --merge`); it refuses changes to files the owner owns |
| `MERGE_WAIT` | the message ("forge waits to merge: …") that makes the team loop retry a merge on its next pass without spending a try |
| egress proxy | a small proxy forge puts in front of the verification browser; it decides which addresses pages may load |
| feature, unit | a feature is a page or behaviour listed in `features.json`; a unit is one feature checked by one verifier (in one viewport) |
| `checks` | lint and test commands in `forge.json`; they never start a browser |
| check | in this document without qualifier: one `forge verify` run (an agent's own, or forge's pre-merge check) |
| browser check | the part of a check that starts the dev server, the services and the browser; it is what takes the **browser-check lock** |
| T3 | the owner's other agent app on this machine, killed by the kernel on 2026-11-28 when memory ran out |
| Systms | the owner's project used as the live experiment (Expo web app plus Django API) |
| Pyre | forge's design system for its UI (`web/src/pyre`); new parts need an owner-approved mockup |
| drills | `test/drills/`: crash tests that `kill -9` parts of a throwaway forge and check nothing is lost or left running |
| escape suite | `test/escape/`: attacks run from inside fences, each expected to be refused |
| proposal card | a change the orchestrator (forge's chat agent) proposes to a project's settings; it applies only when the owner presses approve |

## The Problem

**Services.** The owner's project Systms (`~/Projects/Systms`) is an Expo web app that calls a Django API. Its
`forge.json` starts only Expo (`cd mobile && CI=1 npx expo start --web --port 8081`). The app reads the API address
from `EXPO_PUBLIC_API_URL` (`http://127.0.0.1:8000` in `mobile/.env`). Nothing starts Django during verification, so
every signed-in page fails at sign-in with "The backend at http://127.0.0.1:8000 is not reachable". On 2026-11-28
verifiers failed five tasks for this reason, one more passed its verifier and was refused by forge's own pre-merge
check for the same reason, and only one task (backend only) merged
([systms-day.md](forge-control/evidence/systms-day.md)).

Starting Django by hand is not a fix:

1.  **Forge's own pre-merge check cannot reach it.** That check runs the forge CLI on the host and fences every
    project command separately (`forge-app wrap`). The dev server's fence forwards one port in from the host
    (`--inbound`, `app/src/sandbox.rs` `Fence.inbound_port`). A backend started inside the dev command would sit in
    the same fence on a port nobody forwards, so the browser on the host could not open it.
2.  **Parallel tasks would share one backend and one database.** A backend on fixed port 8000 serves one checkout's
    code, not the task being checked, and two checks at once would reset each other's test accounts.
3.  **It depends on the owner remembering.** A forgotten backend blocks every merge silently.

**Memory.** One Systms check is Metro (about 1.5–2 GiB), Chromium (0.5–1 GiB) and now Django. The team runs 2 agents
at once, each may run its own check, and forge's pre-merge check can overlap them. Nothing in forge counts memory
today: the team's agent limit is per project, checks are not limited, and forge has no memory limit. When memory runs
out the kernel picks a victim anywhere on the machine; on 2026-11-28 it picked T3.

The owner decided (decision B, 2026-11-28) that forge must start a project's extra services itself during every
check, reachable by the verification browser, in both paths, safely, for parallel tasks; and asked that it stay within
the machine's memory.

## Goals

*   The owner lists extra processes in `forge.json` (`dev.services`). Forge starts them during every `forge verify`
    whose features need the dev server: an agent's own run inside its fence, and forge's own pre-merge run on the host.
*   Every service gets a port forge picked as free for that run. Commands receive it through a placeholder
    (`{port:backend}`), so two checks at the same time never collide, and the app is pointed at it the same way
    (`EXPO_PUBLIC_API_URL=http://127.0.0.1:{port:backend}`).
*   The verification browser reaches the dev server and that run's service ports, and nothing else new.
*   Each service's output is saved in the run's evidence folder (`services/<name>.log`). A service that fails to start
    or stops mid-run fails the run with the last lines of its output, visible to the agent and on the task card.
*   No service process outlives forge's pre-merge check, a normal end, a failed start or a stopped CLI.
*   Dev server, services and browser run only for the features that open pages, and stop right after them.
*   One browser check at a time on the whole machine (one lock), with a bounded wait. This is cooperative: an agent
    could open a browser without `forge verify`; the memory limit is the hard protection.
*   Forge does not start an agent, a pre-merge check or a browser check while free memory (`MemAvailable`) is below a
    threshold; it waits, spends no try, and shows why.
*   All of forge (forge-app and everything it starts) runs under one memory limit, `MemoryMax` = total − 4 GiB on the
    `forge-app` service, so when forge itself runs out the kernel kills inside forge, not T3 or the desktop.
*   Systms' signed-in pages pass forge's own pre-merge check once its `forge.json` gets one service entry.

## Non-Goals

*   **Databases, caches and queues as services.** Postgres and Redis stay owner-run on the host and reachable through
    App settings' allowed ports, as today. Forge does not start Docker (no fence may run it).
*   **Services without an HTTP port** (a Celery worker, a cron loop). Readiness is "answers HTTP".
*   **Per-task databases built by forge.** Data isolation stays the project's choice: a SQLite file in the checkout,
    or the existing `worktree.setup`/`worktree.teardown` hooks (as sponsypal-forge does).
*   **Choosing services per feature.** All services start together for the page-opening part of a run.
*   **A Settings screen for services or for the memory protections.** The owner edits `forge.json`, approves a
    proposal card, or edits `settings.json`.
*   **Counting a service's 5xx answers as a feature failure.** Today only the dev origin's 5xx answers fail a feature.
*   **A memory limit per check or per agent, measuring, several browser-check slots, merge priority.** Deferred to
    [forge-memory.md](forge-memory.md), built only if Phase 1 evidence shows a need.
*   **Limiting the owner's own programs or T3.** Forge limits only what forge starts. Heavy `checks` (lint, tests) and
    builds take no lock; they are covered by forge's memory limit and the guard.
*   **Moving the pre-merge check's browser inside a fence.** In forge's pre-merge check the browser runs on the host,
    outside any fence (an agent's own run already has it inside the agent's fence). Moving it is an existing owner
    decision, scheduled after the final report.

## Open Questions

Each is tested in Phase 4 on the real Systms.

*   **Expo and environment precedence**: the design assumes Expo CLI does not let `mobile/.env` override a variable
    already set in the process (`EXPO_PUBLIC_API_URL=…` before the command). If it does, the Systms dev command points
    Expo at a different env file instead.
*   **Metro's cache**: Metro keeps its cache in the system temporary folder, which inside a fence is an in-memory
    tmpfs. The Systms dev command sets `TMPDIR` to a folder in the checkout (`.forge/runs/tmp`, git-ignored), so the
    cache sits on disk (for a read-only verifier the checkout is a throwaway overlay, so even these writes use
    memory; Phase 4 measures it). Metro inlines `EXPO_PUBLIC_*` values when it transforms code; if a second run in the same
    checkout shows the previous run's backend port, the dev command adds `--clear`. Phase 4 also measures an agent
    fence's tmpfs use after two checks.
*   **CORS and CSRF with a per-run dev port**: from the code, Systms' Django in debug mode accepts any
    `localhost`/`127.0.0.1` origin on any port (`CORS_LAN_ORIGIN_REGEX` in `backend/systms/settings.py`), and its API
    uses bearer tokens (`BearerTokenAuthentication`), so CSRF does not apply.
*   **The verifier account in a cleared environment**: `ensure_verifier_account` needs only
    `SYSTMS_ENVIRONMENT=verify`, which the service command sets; the account's fixed dev password is typed by the
    feature steps in the owner's `features.json`. No value from env files is needed.
*   **The Bash tool's timeout for long waits**: Claude Code's Bash tool stops a command after 2 minutes unless the call
    sets a longer timeout (at most 10 minutes); the skill tells agents to pass 600000 ms with each `sleep 540`.
*   **uv inside fences**: `$HOME` in a fence is a tmpfs, so uv's default download cache would sit in memory. The
    Systms backend command sets `UV_CACHE_DIR` to the checkout's git-ignored `.forge/runs/uv-cache` (on disk). Each
    new checkout downloads its packages once (forge's merge checkout is new for every pre-merge check); Phase 4
    measures how long that takes. If it is too slow, the owner can add `"copy": ["backend/.venv"]` inside the
    `worktree` object of `~/Projects/Systms/forge.json` with a text editor (copy-on-write into every checkout); that
    key is owner-only by design: proposals may not change `worktree`, and Settings has no field for `copy`.
*   **The memory guard's default** (2 GiB) is less than one Systms check (about 3 GiB). Phase 4 measures a check's
    peak (`systemctl --user show forge-app -p MemoryPeak` around one check) and the default is set from it.

Decisions for the owner (plain words; each has a recommendation, used in the plan):

1.  **Must every service take its port from forge?** Recommended: yes. Forge refuses a service whose command does not
    contain `{port:<its name>}`. A fixed port works inside an agent's own fence but breaks forge's pre-merge check
    whenever two checks overlap or the owner's own backend already runs on that port.
2.  **Which data does Systms' verification backend use?** Recommended: a SQLite file inside each checkout (Systms'
    Django already uses `backend/db.sqlite3`, git-ignored, when `DATABASE_URL` is unset), so every task and every
    pre-merge check has its own throwaway data and the owner's Postgres is never touched. The other choice is a
    Postgres database per task made by a `worktree.setup` hook: closer to production, more setup, and a leftover
    database when a teardown fails.
3.  **How the Systms change lands.** Recommended: an orchestrator proposal card with the exact `forge.json` change,
    which the owner approves (the file is the owner's).
4.  **One browser check at a time on this machine, for all projects together?** Recommended: yes. The cost: with
    several active projects, checks queue and tasks take longer (roughly 5–15 tasks per hour machine-wide; see
    Performance). The gain: two Metro-plus-Chromium checks (about 5–6 GiB together) never run at once on 15.2 GiB.
5.  **One memory limit around all of forge?** Recommended: yes, `MemoryMax` = total − 4 GiB on the `forge-app`
    service (**Amended 2026-11-28:** half the machine instead; with total − 4 GiB forge peaked at 8.7 GiB while the browser, T3 and Docker needed the rest, and the kernel killed T3.). The gain: when forge runs out, the kernel kills inside forge (normally the largest process, a check's
    Metro or Chromium), never T3. The costs: forge cannot tell which check caused it, so the check that dies fails
    and spends a try as any failed check does today; and if memory pressure in the whole session triggers
    systemd-oomd, it may kill the whole `forge-app` service (every agent with it), which then restarts.
6.  **Sign in again on every run when a project has services?** Recommended: yes. The saved 12-hour login belongs to
    another backend's data and would fail; signing in costs a few seconds per check.
7.  **Run command-only verifiers before the dev server starts?** Recommended: yes, for every project. Results are the
    same; the heavy part of the check gets shorter and holds the lock for less time.
8.  **Bound an agent's wait for the lock and for memory at 15 minutes?** Recommended: yes (`checkWaitMinutes`). After
    15 minutes an agent's run stops with a clear message ("run it again later"). Forge's pre-merge check never waits:
    if memory is short or the lock is busy, it returns `MERGE_WAIT` at once and the team loop tries again later. The
    cost: while agents keep the lock busy, a merge can be retried many times before it gets through.

## Critical User Journeys (CUJs)

### CUJ 1: A worker checks a signed-in Systms page

*   **Given**: Systms' `forge.json` lists a `backend` service; a worker in its own clone changed `mobile/app/(tabs)/today.tsx`.
*   **When**: the worker runs `forge verify --changed` inside its fence.
*   **Then**: forge runs the command-only verifiers first (backend tests), then waits for enough free memory and the
    browser-check lock, picks a free port for the backend, starts Expo with `EXPO_PUBLIC_API_URL` pointing at it,
    starts Django (migrate, create the verifier account, serve) in the same fence, waits until it answers, signs in
    through the page, records the video, stops Expo, Django and the browser, releases the lock, and the run's evidence
    folder holds `services/backend.log`.

### CUJ 2: Forge's own pre-merge check of the same commit

*   **Given**: the verifier passed the task; forge makes its merge checkout in `~/.forge/merge/`.
*   **When**: forge runs `forge verify --changed` there (on the host, every command fenced by `forge-app wrap`).
*   **Then**: Expo and Django each run in their own fence; each fence forwards its own port in from the host's loopback
    and may call the other's port out; the host browser reaches both; the egress proxy allows exactly that run's ports;
    the check passes; forge merges; no process of that run remains.

### CUJ 3: Two tasks finish at the same time

*   **Given**: two tasks' verifiers start their checks within seconds.
*   **When**: both run `forge verify --changed`.
*   **Then**: the first takes the lock; the second runs its command-only verifiers, then prints "waiting for the
    browser-check lock" and waits (it was started in the background and the verifier waits with one long sleep at a
    time, as the skill says); when the first check ends the second starts, with its own ports, checkout and SQLite file.

### CUJ 4: The backend cannot start

*   **Given**: a worker's change breaks a Django migration.
*   **When**: forge's pre-merge check starts the backend.
*   **Then**: the backend exits before it answers; the check fails with "service backend exited before it answered"
    and the last 15 lines of its output; the task card shows that text; the dev server is stopped; nothing is left
    running.

### CUJ 5: A check explodes in memory

*   **Given**: a worker's change makes a page allocate memory without end.
*   **When**: forge's pre-merge check opens that page.
*   **Then**: forge as a whole reaches its limit (total − 4 GiB); the kernel kills a process inside forge, normally the
    largest (the page's browser or Metro); T3 and the desktop are outside forge's limit and keep their memory; the
    check fails like any failed check and the task goes back to the worker with its output. If the victim was
    forge-app itself, systemd restarts it and the agents keep running.

### CUJ 6: Memory is low when the team wants to start an agent

*   **Given**: the owner is running something large; `MemAvailable` is 1.2 GiB; the guard is 2 GiB.
*   **When**: the team loop has a free place for a worker.
*   **Then**: forge starts nothing, spends no try, and the team's activity shows once "waiting: only 1.2 GiB of memory
    free (forge starts agents and checks from 2 GiB)". When memory frees up, the worker starts by itself.

## Technical Plan (Architecture)

### Part 1: services

#### How the owner declares services

`dev` in `forge.json` gets one optional list:

```json
"dev": {
  "command": "mkdir -p .forge/runs/tmp && cd mobile && CI=1 TMPDIR=$PWD/../.forge/runs/tmp EXPO_PUBLIC_API_URL=http://127.0.0.1:{port:backend} npx expo start --web --port 8081",
  "url": "http://localhost:8081",
  "services": [
    { "name": "backend", "command": "cd backend && unset DATABASE_URL && export CELERY_TASK_ALWAYS_EAGER=1 UV_CACHE_DIR=$PWD/../.forge/runs/uv-cache && uv run --frozen python manage.py migrate --noinput && SYSTMS_ENVIRONMENT=verify uv run --frozen python manage.py ensure_verifier_account && exec uv run --frozen python manage.py runserver 127.0.0.1:{port:backend} --noreload" }
  ]
}
```

*   `TMPDIR` puts Metro's cache in the checkout's git-ignored `.forge/runs/tmp` (on disk) instead of the fence's
    in-memory `/tmp`.
*   `UV_CACHE_DIR` keeps uv's download cache in the checkout on disk instead of the fence's in-memory `$HOME` (see
    Open Questions). Everything Systms needs is inside the `dev` object, the only part the proposal can change.
*   In this Systms example every run has its own data: `unset DATABASE_URL` makes Django use the SQLite file
    `backend/db.sqlite3` inside the checkout (decision 2), and `CELERY_TASK_ALWAYS_EAGER=1` (an existing Systms
    setting) runs Celery tasks inline, so nothing goes through Redis, whose only use in Systms is Celery's queue. The
    check therefore touches neither the owner's Postgres nor the shared Redis.
*   A service is `{ name, command }`. Nothing else. Setup steps (migrations, test accounts) are part of the command,
    chained before the server starts with `&&`; a failed step ends the command, which forge reports as "exited before
    it answered". A separate `setup` field would add a second lifecycle for no gain.
*   Readiness is "the service answers any HTTP request at `http://127.0.0.1:<port>/`", the same check the dev server
    already uses (`reachable` in `src/verify.ts`; a 404 counts). No `ready` field: any HTTP server answers `/`.
*   `name` is lowercase letters, digits and `-`, starts with a letter, is unique, and is not `dev`.
*   Placeholders: `{port:dev}` (the dev server's final port) and `{port:<name>}` for each service. They are filled in
    `dev.command` and in every service command. An unknown name is an error. A service whose own command lacks
    `{port:<its name>}` is an error ("forge gives every service its own free port so parallel checks never collide:
    put {port:backend} where the command sets its port").
*   **A project that hardcodes a port in its code** (not in a command): the browser's request to that fixed port is
    refused by the egress proxy, and the feature fails with forge's existing message "forge blocked requests …". The
    fix is in the project: read the address from its environment. The same holds for a fixed port in the dev server's
    own server-side code: in forge's pre-merge check its fence may reach only the run's ports (`--to-host`), so the
    call fails there, and in an agent's run it finds nothing listening on that port.

**Who owns it.** `forge.json` is already in `OWNED_BY_OWNER` (`src/gate.ts`), so the gate refuses a worker's change
to it. In a task checkout `withOwnerSettings` (`src/config.ts`) already takes the whole `dev` object from the owner's
main checkout, so services come only from the owner's file, in both the agent's runs and forge's own. Setup and rule
tasks are the exception that exists today for `dev.command` too: a rule task may edit `forge.json`
(`RULE_TASK_MAY_EDIT`), and a setup task's own `forge.json` is used while the owner's has no checks yet
(`withOwnerSettings`). Such a change gets the full review (`forge.json` is in `OWNED_BY_OWNER`, which forces the full
review tier) before it merges. A service command adds nothing a dev command could not already do.

**Sign-in.** Forge keeps a saved browser login for 12 hours (`.forge/auth/state.json`, copied into task checkouts).
With services, every run has a fresh backend, often with fresh data, so a saved login points at a session that does
not exist there. When `dev.services` is non-empty, `authState` signs in again on every run and never reuses the saved
file (projects without services keep today's 12-hour reuse).

#### The order of one run

```text
forge verify
 1. run the units that need no dev server (command verifiers without `server`)       no lock, nothing started
 2. if any unit needs the dev server (a browser unit, or a command verifier with server: true):
    a. wait until free memory is >= the guard (prints "waiting for free memory: …" once)
    b. take the browser-check lock (prints "waiting for the browser-check lock" once)
       (an agent waits for a and b together at most checkWaitMinutes, default 15, then the run stops;
        forge's pre-merge check does not wait at all: see Part 2)
    c. ports = { <service>: freePort() }                (never an allowed port, forge's port or a duplicate)
    d. start the dev server   dev.command with {port:<service>} filled, {port:dev} = its port
                              (existing retries may move it to a new port; no service runs yet)
    e. for each service, in listed order: start it with every {port:…} filled, wait until it answers HTTP
       (180 s, same as the dev server), or fail if it exits first
    f. sign in, run those units and their retries, with the same ports (browser: dev origin + allowed ports + the
       run's service ports)
    g. a service or the dev server that exited during (f) fails the run: "service <name> stopped during the check"
    h. close the browser, stop every service and the dev server (SIGTERM, then SIGKILL after 5 s), release the lock
       (also in `finally`)
 3. record the run
```

Today the dev server starts before every unit and stops at the very end. Running command-only units first and
stopping everything right after the page-opening units keeps the heavy part (Metro, Django, Chromium) as short as
possible, and so is the time the lock is held.

Starting the dev server before the services means `{port:dev}` is final before any service starts (a backend's CORS
list can name it), and the dev server's existing port retries never invalidate a running service. If the dev server's
first page calls a service that is not up yet, the dev server answers with an error, which still counts as answering;
features run only after every service is ready.

When services are listed, forge never reuses a dev server that is already answering on the configured port (today it
does outside task checkouts): that server was started without the run's service ports. It moves to a free port
instead, as it already does in task checkouts.

#### How the browser reaches each service, in both paths

```text
Agent's own run (inside the agent's fence; FORGE_WRAP is not set there)
 +--------------------------- one network namespace -----------------------------+
 |  forge verify -- sh -c dev.command        127.0.0.1:<dev>                      |
 |               -- sh -c backend command    127.0.0.1:<backend>                  |
 |               -- Chromium (egress proxy) --> both, on the namespace loopback   |
 |  Postgres/Redis: host ports the owner allowed (pasta -T), as today             |
 +--------------------------------------------------------------------------------+

Forge's own pre-merge run (CLI on the host; FORGE_WRAP set: one fence per command)
   host loopback
   127.0.0.1:<dev>     <-- pasta -t (inbound) --  fence A: dev server   (--to-host <backend>)
   127.0.0.1:<backend> <-- pasta -t (inbound) --  fence B: backend      (--to-host <dev>)
   Chromium on the host --(egress proxy: dev origin + <backend> + allowed ports)--> both
```

*   **Agent path.** Nothing new is needed for reachability: forge's CLI runs inside the agent's fence without
    `FORGE_WRAP`, so `fencedShell` runs every command with plain `sh -c`, in the agent's own network namespace. Each
    agent has its own namespace, so its ports never meet another agent's.
*   **Host path.** Each service runs in its own `forge-app wrap` fence with `--inbound <its port>` (one inbound port
    per fence, as today) and `--to-host` for every other port of the run, so a dev server that calls the API from the
    server side reaches it through the host's loopback. `--to-host` becomes repeatable (today it is read once;
    `Fence.host_ports` is already a list). Allowed ports (Postgres, Redis) are added by `wrap` from App settings.
    In pasta's terms: `-t` forwards a port of the host's loopback into the fence (the host browser opens a service),
    `-T` lets the fence connect out to a port of the host (a service calls another run port or Postgres).
*   **The egress proxy** (`guardedContext` in `src/verify.ts`) gets the run's service ports added to its allowed
    loopback ports for that run only (`requestRefusal` and `addressRefusal` already take a port list). Forge's own
    ports stay filtered out.

#### Logs and evidence

Forge opens `<evidence dir>/services/<name>.log` and passes it as the service's stdout and stderr. The evidence dir is
the run's folder (`.forge/evidence/<run id>/`), beside the screenshots and videos. A failure message quotes the last 15
lines. `run.json` gets a `problems` list for run-level failures (a service that stopped during the check); the CLI
prints them.

Forge's pre-merge check today reports only the CLI's stdout tail, and a thrown error (a dev server or service that
never answered) goes to stderr, so the task card says "it failed" with no reason. The tail will include stderr.

#### Cleanup and crashes

| What happens | What stops the services |
|---|---|
| The page-opening units end, pass or fail | step 2h stops every service and the dev server (process group SIGTERM, then SIGKILL after 5 s) and releases the lock |
| A service never answers or exits first | the services already started and the dev server are stopped before the error is thrown |
| The CLI gets SIGTERM or SIGINT (a stopped job) | a signal handler in `verify()` stops them, then exits 143 / 130 |
| The CLI is killed with SIGKILL during forge's pre-merge check | `verify_and_gate` stops every process whose working folder is in the merge checkout (`stop_processes_in`) before the teardown hook; the next check of that task also does it first (today) |
| forge-app is killed or restarted (`KillMode=process`) | the CLI outlives it and cleans up by itself; a re-check stops leftovers first (today) |
| The CLI is killed with SIGKILL during an agent's own check | the services live on in the agent's fence until the agent ends (the fence's process namespace then takes them); the next run uses new ports, and the existing `stopStaleDevServers` stops known dev servers left in the checkout. A `shortcut:` comment in `verify.ts` names this, to upgrade if leftover services are seen eating memory |
| The agent ends | its fence ends: bubblewrap's own process namespace takes every process in it |
| Anything else left behind (a crashed run before the fence, a killed CLI on the host) | `KillMode=process` never kills such orphans, and they count against forge's memory limit (seen on 2026-11-28: an old `npm exec expo start` of Systms' main checkout, about 290 MB, and an `opencode serve`, about 270 MB, in `forge-app.service`'s cgroup since 2026-11-27). forge-app lists them at startup and on request, and shows "N leftover processes from earlier runs: … Stop them"; they are stopped only when the owner presses Stop, never automatically |

The lock is a file lock (Part 2), which the kernel releases when its holder dies, so no crash leaves it taken.

#### How agents are told

The forge skill (`skill/SKILL.md`, copied into each repository as `.claude/skills/forge/SKILL.md`) gets two
sentences: `forge verify` starts the dev server and every service in `forge.json` `dev.services` itself, each on its
own port, so do not start them yourself (their output is in the run's evidence folder under `services/`); and it may
first wait its turn, so start it with the Bash tool's background option and wait with one `sleep 540` at a time,
each call with the Bash tool's timeout set to 600000 ms, then read its output, never with short polling loops. Why 540
seconds: the Bash tool stops a command after at most 10 minutes, so 9 minutes is the longest wait that fits in one
call; one long sleep is one tool call, far from forge's 250-tool-call cap; forge's watchdog counts each finished tool
call as progress and allows 20 minutes inside one step. The CLI prints the wait line itself. No prompt or watchdog
change.

### Part 2: memory

Three protections, each small and checkable on this machine. What they cannot do is said at the end.

#### One memory limit around all of forge

forge-app runs as the systemd user service `forge-app`, written by `forge app --install` (`src/cli.ts`). Every agent,
CLI and project command it starts stays in that service's cgroup: starting a process in its own process group does
not move it to another cgroup. The unit gets two more lines:

```text
MemoryMax=<MemTotal − 4 GiB>     (11.2 GiB here; computed when the unit is written)
OOMPolicy=continue
```

*   When forge as a whole reaches the limit, the kernel's out-of-memory killer acts **inside forge's cgroup only** and
    kills its largest process, normally a check's Metro or Chromium. T3, the desktop and the owner's programs are
    outside the cgroup and lose nothing.
*   `OOMPolicy=continue` keeps the service running after such a kill (the default would stop the whole service). If
    the victim is forge-app itself, the unit's existing `Restart=on-failure` restarts it, and `KillMode=process` keeps
    the agents running, as with any restart today.
*   No `MemoryHigh`: throttling raises memory pressure, which is what the session's systemd-oomd watches.
*   Heavy `checks` (lint, tests) and builds take no browser-check lock; this limit and the guard cover them.

#### The memory guard

`MemAvailable` from `/proc/meminfo` (inside a fence it still shows the whole machine) must be at least `memoryFreeGB`
(App settings, default 2 GiB, set from Phase 4's measurement). Three places check it, all using the existing
"weekly share" pattern (`weekly_wait` / `WEEKLY_WAIT`):

*   **Before an agent starts**: `start_agent` refuses with `MEMORY_WAIT` ("forge waits for free memory: only 1.2 GiB
    free …"); the team loop treats it like the weekly wait: no pause, no try, one activity line. Unlike the weekly
    wait, verifiers and reviewers wait too (they run the heaviest checks). Only the owner's own chats are exempt
    (`owner_chat` in `start_agent`: an owner turn of the orchestrator or of a lead reply), as for the weekly wait.
*   **Before forge's pre-merge check**: `verify_and_gate` returns `MERGE_WAIT` before making its checkout, without
    waiting (below).
*   **Before the browser part of a check**: an agent's CLI waits (step 2a), printing the reason once, within the
    15-minute bound; forge's pre-merge CLI does not wait (below).

#### One browser-check lock

*   **The file.** forge-app creates `<FORGE_HOME>.locks/browser-check` at startup (`~/.forge.locks/`; a test forge has
    its own) and binds the folder **read-only** into every fence. No agent can create, replace or symlink a file there.
*   **Taking it.** Node has no file lock, so the CLI runs a small `flock(1)` helper (util-linux; inside fences through
    the read-only `/`) that opens the file **read-only**, takes `flock -n`, says so, and holds it until its standard
    input closes. Read-only opens cannot change a file. The CLI tries every 2 s, printing "waiting for the
    browser-check lock" once; it holds the lock only around the browser part (step 2), in both paths.
*   **Agents: bounded wait.** An agent's wait for memory and the lock together is limited to `checkWaitMinutes`
    (default 15). Then its run stops: "forge could not start the browser part: no lock or not enough memory for 15
    minutes; run it again later".
*   **Forge's pre-merge check: no wait.** Before making its checkout, `verify_and_gate` checks memory and tries the
    lock once from Rust (opens the file read-only, `try_lock`, releases it at once). If memory is short or the lock is
    held, it returns `MERGE_WAIT` immediately, so the merge path never waits. Its CLI then tries the lock only once
    (`FORGE_CHECK_WAIT_MINUTES=0`); if an agent took it in between, the CLI exits with code 75, which `verify_and_gate`
    also turns into `MERGE_WAIT`. One agent holding the lock forever delays merges (each retry is quick) but blocks
    nothing.
*   **Variables.** forge-app passes `FORGE_CHECK_LOCK` (the file), `FORGE_CHECK_WAIT_MINUTES` and
    `FORGE_MEMORY_FREE_GB` to agents and to its pre-merge CLI. A `forge verify` run by hand has none of them and takes
    no lock (a `shortcut:` comment says so).
*   **Honest limit.** The lock is cooperative: an agent can run a browser without `forge verify`. The memory limit
    still holds.

#### What this cannot do

*   Forge cannot tell which check made it run out of memory: the process that dies fails its check, which spends a try
    as any failed check does today.
*   On 2026-11-28 systemd-oomd also acted (it marked T3's scope at 13:56 when the session's memory pressure stayed above
    80 %). systemd-oomd kills whole cgroups by pressure; if forge is the one under pressure, it may kill the whole
    `forge-app` service, every agent and check included. forge-app then restarts, and the interrupted jobs are handled
    as after any crash today. Forge does not tune systemd-oomd.
*   T3 or a build can still fill the machine by themselves; forge only keeps itself under its limit and waits.

Phase 4 measures how well this works on Systms; [forge-memory.md](forge-memory.md) lists what to add if it is not
enough.

### Safety

*   A service is the worker's code, exactly like the dev server today, and runs under the same fence: no forge API,
    no `~/.forge`, no host loopback but the owner's allowed ports and that run's own ports.
*   The new reachability is only between processes of the same run (`--to-host` to the run's own ports) and from the
    host browser to the run's service ports. Forwarded ports listen on the host's 127.0.0.1 and ::1 only, as the dev
    server's port does (threat model, A3/M1).
*   A service port is never one of the owner's allowed ports or forge's ports.
*   The lock folder is read-only in fences and the lock is taken on a read-only descriptor, so no agent can change a
    file through it. The worst an agent can do is hold the lock: others wait at most 15 minutes. Two agents could
    signal each other through lock timing; it is slow and both are the owner's own agents (accepted).
*   Setup and rule tasks may edit `forge.json`, and so `dev.services`, exactly as they can edit `dev.command` today
    (see "Who owns it"); the full review tier applies.
*   Setup commands can change whatever database the service's environment points at. The rule, written in the README
    and the Systms change: a service's data must be per checkout. In forge's own check the environment is cleared
    (`merge_cli_env`), so a `DATABASE_URL` from forge-app's own environment never reaches a service.

## Alternatives Considered

### Alternative A: One fence for the dev server and all services, with several inbound ports

*   **Pros**: one namespace in both paths; services reach each other on the namespace loopback without `--to-host`.
*   **Cons**: forge would start one shell that launches everything inside the fence, so it could not tell which process
    died, could not wait for one service before starting the next, and would need in-fence plumbing for separate logs.
*   **Reason for Rejection**: Rejected by author: the chosen design needs one small change (repeatable `--to-host`) and
    keeps one process per service, which gives per-service readiness, logs and crash detection.

### Alternative B: The owner keeps services running by hand (status quo plus documentation)

*   **Pros**: no forge change.
*   **Cons**: forge's pre-merge check cannot reach a host process unless its port is allowed for every fence; all tasks
    share one backend running one checkout's code and one database; a forgotten backend blocks every merge.
*   **Reason for Rejection**: Rejected by author: it is the failure seen on 2026-11-28 and does not check the task's own code.

### Alternative C: A project script that starts everything from `dev.command`

*   **Pros**: no forge change; works in the agent's fence (one namespace).
*   **Cons**: in forge's pre-merge check only the dev server's port is forwarded, so the browser cannot reach the
    backend; the script picks the ports, so parallel checks collide; forge cannot see which part failed.
*   **Reason for Rejection**: Rejected by author: it fails the pre-merge path, the one that decides merges.

### Alternative D: Docker Compose per run

*   **Pros**: full stack including databases, close to production.
*   **Cons**: Docker access gives root on the host and no fence may have it; slow starts; too much memory for this machine.
*   **Reason for Rejection**: Rejected by author: breaks the fence, and too heavy for every check.

### Alternative E: Long-running services from `worktree.setup`

*   **Pros**: hooks already exist and run fenced.
*   **Cons**: hooks run once per checkout and forge waits for them to exit; no readiness, no stop, no log.
*   **Reason for Rejection**: Rejected by author: hooks prepare a checkout; they do not run processes for a check.

### Alternative F: Fixed ports with namespace isolation only

*   **Pros**: projects keep `8000`; the agent path already isolates ports per agent.
*   **Cons**: the pre-merge path binds on the host, where two checks or the owner's own backend collide.
*   **Reason for Rejection**: Rejected by author: the pre-merge path needs per-run ports; one rule for both paths is simpler.

### Alternative G: A lock through forge-app's tool server instead of a file lock

*   **Pros**: forge-app would know exactly who holds and who waits.
*   **Cons**: workers and verifiers would need a token and a new endpoint; a crashed holder needs a timeout to free it;
    a hand-run `forge verify` has no tool server.
*   **Reason for Rejection**: Rejected by author: a kernel file lock frees itself when its holder dies and works in
    every path.

### Alternative H: A memory limit per agent and per check (systemd scopes, measuring, several slots)

*   **Pros**: the check that runs out is the one killed and blamed; several checks could run on a larger machine.
*   **Cons**: a scope per job, a measuring wrapper, a peaks log, an outside-kill counter, merge priority and settings:
    more code than the services feature, and several parts did not work as first specified on this machine (see
    [forge-memory.md](forge-memory.md)).
*   **Reason for Rejection**: Rejected by author for now: one limit on the existing service, a guard and one lock solve
    the failure seen on 2026-11-28 with a few lines. forge-memory.md keeps the design for when evidence shows a need.

--------------------------------------------------------------------------------

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| One lock slows every project: roughly 5–15 tasks per hour machine-wide | command-only verifiers and coding continue while a check waits; waits end after 15 minutes; more slots are in forge-memory.md if needed |
| A merge is retried many times while agents keep the lock busy (each retry redoes the command-only verifiers) | each retry stops at once when the lock is busy (checked before the checkout); merge priority is in forge-memory.md if this is seen |
| The lock is cooperative: an agent can open a browser without `forge verify` | forge's memory limit holds whatever an agent does |
| A check killed for memory spends a try although another job caused the shortage | the guard keeps checks from starting when memory is low; one lock keeps browser checks to one at a time; per-check blame is in forge-memory.md |
| systemd-oomd stops the whole forge service under session-wide pressure | forge stays under its limit and waits instead of crowding; the service restarts; Phase 4 watches the journal for oomd actions on forge |
| The guard (2 GiB) is below one Systms check (about 3 GiB) | Phase 4 measures a check's peak and sets the default from it |
| A service changes data its environment points at (a shared database) | per-checkout data rule in the README and the Systms example; forge's pre-merge environment carries no `DATABASE_URL` |
| Services left by a SIGKILLed CLI in an agent's fence | the fence takes them when the agent ends; the memory limit covers them meanwhile |
| Orphans from crashed runs accumulate in forge's cgroup and eat its memory limit | listed at startup and in App settings with a Stop button (item 5b); stopped only by the owner |
| A free port picked by forge is taken by another program before the service binds it | rare (milliseconds); the service exits before it answers and its log shows the port in use; the agent runs the check again |
| The skill's background-and-sleep advice is not followed and an agent polls in a tight loop | the 250-tool-call cap stops it, as today; the CLI's wait line repeats the advice |

## Non-Functional Requirements

*   **Security**: covered in Safety. The threat model (A4) gets rows for services and for the lock folder.
*   **Performance**: a service adds its start time to every check that opens pages (Systms: migrations and Django
    start, expected under a minute with the copied `.venv`, measured in Phase 4). The browser part of a Systms check
    takes about 2–4 minutes; a task needs 2–3 browser checks (worker, verifier, pre-merge), so with one lock roughly
    5–15 tasks per hour machine-wide, shared by all projects. Each service has 180 s to answer; the whole run has no
    stopwatch (forge's watching rule).
*   **Rollout and rollback**: a project without `dev.services` behaves as today except that command-only units run
    before the dev server starts. The memory limit applies after the owner runs `forge app --install` once; rollback is
    removing the two unit lines and running it again.

--------------------------------------------------------------------------------

### Additional Resources

*   [systms-day.md](forge-control/evidence/systms-day.md): the service failure this design fixes.
*   [forge-memory.md](forge-memory.md): the deferred finer memory design and today's findings.
*   [threat-model.md](forge-control/threat-model.md), [forge-control-hardening.md](forge-control-hardening.md).
*   [forge-control.md](forge-control.md): the fence, `forge-app wrap`, the merge checkout (D9).

### Future Improvements

*   **Services without HTTP** (a background worker): readiness as "still running after N seconds".
*   **Services per feature**, when a project has pages that need different backends.
*   **Count a service's 5xx answers as failures**, like the dev origin's.
*   **Finer memory control** per [forge-memory.md](forge-memory.md).

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Four phases. Each leaves forge building and its tests passing. The memory protections (Phase 1) land before the
services (Phase 2). Light-memory rule: run the heavy steps (cargo test, the e2e suite, the escape suite, the drills)
one at a time, never together.

### Phase 1: memory protections

#### 1. `src/app-install.ts` and `src/cli.ts` (Modify)

*   **Type / Scope**: TypeScript (the systemd unit forge writes).
*   **Proposed Changes**: move the unit text from `src/cli.ts` (`case "app"`, `values.install`) into an exported
    `serviceUnit({ bin, port, host, path, totalBytes })` in `src/app-install.ts`, unchanged except two lines after
    `KillMode=process`: `MemoryMax=<totalBytes − 4 GiB, in bytes>` and `OOMPolicy=continue`. `src/cli.ts` calls it
    with `os.totalmem()`.
*   **Test** (`test/app-install.test.ts`, Modify): the unit for 16 GiB of memory contains `MemoryMax=12884901888`,
    `OOMPolicy=continue`, `Restart=on-failure` and `KillMode=process`, and no `MemoryHigh`.

#### 2. `app/src/jobs.rs` (Modify, memory part)

*   **Type / Scope**: Rust.
*   **Proposed Changes**:
    *   `pub fn memory_wait(meminfo: &str, s: &Value) -> Option<String>`: `MemAvailable` below `memoryFreeGB` (default
        2) → `Some("only 1.2 GiB of memory free (forge starts agents and checks from 2 GiB)")`. Read
        `/proc/meminfo` at the call sites.
    *   New `pub const MEMORY_WAIT: &str = "forge waits for free memory"`. In `start_agent`, next to the `weekly_wait`
        check: `if !owner_chat { if let Some(why) = memory_wait(…) { bail!("{MEMORY_WAIT}: {why}") } }`. Unlike
        `weekly_wait`, `verify-agent` and `review-agent` are not exempt.
    *   `verify_and_gate`, first thing (before `stop_processes_in` and the checkout): `memory_wait` →
        `bail!("{MERGE_WAIT}: {why}")`; then `init_locks()` (idempotent, so tests and a deleted file never break
        merging), open `lock_dir()/browser-check` read-only and `File::try_lock()` (std,
        Rust 1.89+; the installed toolchain is 1.99); `Err(WouldBlock)` → `bail!("{MERGE_WAIT}: the browser-check lock is busy")`;
        on success drop the file at once (releases it). The verify run gets `FORGE_CHECK_WAIT_MINUTES=0`; its exit code
        75 → `bail!("{MERGE_WAIT}: the browser-check lock was taken meanwhile")`.
    *   `save_app_settings`: add `memoryFreeGB` (0.5–64) and `checkWaitMinutes` (1–240) to the existing range loop.
    *   New `pub fn lock_env(wait_minutes: f64) -> Vec<(String, String)>`: `FORGE_CHECK_LOCK`,
        `FORGE_CHECK_WAIT_MINUTES`, `FORGE_MEMORY_FREE_GB`. Added in three places, so every browser check forge starts
        takes the lock: `agent_env_for` (agents, with `checkWaitMinutes`); `Jobs::start` for CLI jobs (`let env = if
        agent { vec![] } else { [wrap_env()?, lock_env(checkWaitMinutes)].concat() }`), which covers the owner's
        Verify button, automations (`sched.rs`) and the orchestrator's `POST /api/repos/{id}/jobs` with kind `verify`,
        all launched through `Jobs::start`; and `verify_and_gate` (with `0`, overriding the value from
        `agent_env_for`).
    *   `fence_for`: after the whole `if kind == "orchestrator" … else …` chain (the orchestrator branch assigns `read`),
        `f.read.push(lock_dir())`, so every kind gets it read-only.
    *   New `pub fn lock_dir() -> PathBuf` (`forge_home()` with `.locks` appended) and `init_locks()` (creates the
        folder and an empty `browser-check` file if missing), called at startup in `main.rs`.
*   **Tests**: `memory_wait` below and above; with `memoryFreeGB` above total memory, `start_agent` refuses a worker
    and a `verify-agent` with `MEMORY_WAIT`, and starts an `owner_chat` orchestrator turn; `verify_and_gate` returns
    `MERGE_WAIT` under the same setting without making a checkout, and also while a test holds the lock file; a stub
    forge CLI (a script in `FORGE_CLI` style, as the existing merge tests use) that exits 75 makes `verify_and_gate`
    return `MERGE_WAIT`; `fence_for` for every kind in `AGENT_KINDS` plus `orchestrator` includes `lock_dir()` in
    `read`; a CLI job started with `Jobs::start` (a stub program that prints its environment) gets `FORGE_CHECK_LOCK`,
    `FORGE_MEMORY_FREE_GB` and `FORGE_CHECK_WAIT_MINUTES` equal to the setting; the pre-merge CLI gets
    `FORGE_CHECK_WAIT_MINUTES=0`; with the lock file deleted, `verify_and_gate` recreates it; settings range refusal
    names the key.

#### 3. `app/src/team.rs` (Modify)

*   **Type / Scope**: Rust.
*   **Proposed Changes**: `wait_or_pause` treats `MEMORY_WAIT` like `WEEKLY_WAIT`. Both it and the `MERGE_WAIT` arm in
    the merge handler (today it compares the full note text, `n.text == note`) deduplicate by a key made of the
    message's fixed prefix (the text before the first digit) plus the task id (none for `MEMORY_WAIT` before an
    agent), since the numbers change.
*   **Tests**: two `MEMORY_WAIT` errors with different numbers leave the team running and add one event; two
    `MERGE_WAIT` errors for the same task with different free-memory numbers add one event.

#### 4. `app/src/main.rs` (Modify, memory part)

*   **Type / Scope**: Rust.
*   **Proposed Changes**: call `jobs::init_locks()` at startup.

#### 5. `src/verify.ts` and `src/lock.ts` (Modify, Create)

*   **Type / Scope**: TypeScript.
*   **Proposed Changes**:
    *   `src/lock.ts`: `memAvailable(text)`; `takeCheckLock(log): Promise<() => void>`: no-op when `FORGE_CHECK_LOCK` is
        unset (`shortcut:` comment for hand runs). If the file named by `FORGE_CHECK_LOCK` does not exist, throw at once
        `Error("forge's lock file <path> is missing: restart forge-app (it creates it)")` (a plain error, not `NoRoom`,
        so the run fails visibly). Otherwise, until `FORGE_CHECK_WAIT_MINUTES`: wait while
        `memAvailable` is below `FORGE_MEMORY_FREE_GB` (reason printed once, every 5 s), then every 2 s start
        `sh -c 'exec 9<"$1"; flock -n 9 && { echo ok; exec cat >/dev/null; }; exit 1' lock <file>`; on `ok` return a
        release function that ends its stdin. At the deadline throw `NoRoom("forge could not start the browser part:
        no lock or not enough memory for N minutes; run it again later")`.
    *   `src/verify.ts`: split `units` into `plain` (command verifier without `server`) and `served` (browser, or command
        with `server: true`); run `plain` first with the existing pool and retries; then, if `served` is non-empty, take
        the lock, start the dev server (and services, Phase 2), run `served` with the same pool and retries, stop
        everything and release right away (also in `finally`). `verify()` stays a library function: it only throws
        `NoRoom`.
    *   `src/cli.ts`, `case "verify"`: catch `NoRoom`, print its message and set `process.exitCode = 75`.
*   **Test** (`test/lock.test.ts`, Create): `memAvailable` parsing; with a temp folder made read-only (`chmod 555`)
    holding the lock file: a first taker returns at once, a second waits and prints the wait line, releasing the first
    lets it through, a SIGKILLed holder frees it; a missing lock file throws the "is missing" error at once;
    `FORGE_CHECK_WAIT_MINUTES=0.05` makes a blocked taker throw
    `NoRoom`; `FORGE_MEMORY_FREE_GB` above total memory throws `NoRoom` with the lock still free.

#### 5b. Leftover processes in forge's cgroup (`app/src/jobs.rs`, `app/src/main.rs`, `web/src/views/AppSettings.tsx`)

*   **Type / Scope**: Rust plus one line in App settings.
*   **Proposed Changes**:
    *   Only when forge-app's own cgroup (from `/proc/self/cgroup`) ends in `/forge-app.service` or `/forge-drill-<n>.service`;
        otherwise (forge started by hand, e2e) the list is empty: other processes in a shared cgroup are not forge's.
    *   `jobs.rs`: `pub fn leftovers(procs: &HashMap<u32, u32>, me: u32, jobs: &[u32]) -> Vec<u32>`, pure: `procs` maps
        each pid in forge's own cgroup (`/proc/self/cgroup`, then that cgroup's `cgroup.procs`) to its parent pid
        (`PPid` in `/proc/<pid>/status`). A pid is kept if walking its parents reaches `me` (forge-app) or a pid of a
        running job (the pids `Jobs` tracks after `Jobs::load`); otherwise (its chain ends at the user manager or pid 1)
        it is a leftover. Processes whose working folder is under `~/.forge/merge/` are not listed: a pre-merge CLI
        orphaned by a forge-app restart is stopped by the next check of that task (`stop_processes_in`).
        `fn leftover_list() -> Vec<Leftover { pid, start, cwd, cmd, rss }>` reads the rest from `/proc` (start time:
        field 22 of `/proc/<pid>/stat`).
    *   `main.rs`: at startup log "N leftover processes from earlier runs" when N > 0. `GET /api/leftovers` returns the
        list; `POST /api/leftovers/stop` with `[{pid, start}]` sends SIGTERM to each pid that is still a leftover with
        the same start time (never anything else), then SIGKILL after 5 s to those still alive. Nothing is stopped
        without this request. Both routes are owner-only: they are not in the tool server's `ALLOW` list
        (`app/src/tools.rs`), so no agent or orchestrator can call them.
    *   `AppSettings.tsx`, shipped after the Rust and API part, once the owner has approved its Pyre HTML mockup: when
        the list is not empty, one row "N leftover processes from earlier runs (X MB): <command, folder> …" with a Stop
        button, built from the existing `SettingRow` and `Button`.
*   **Test** (`jobs.rs`): `leftovers` with a sample map: forge-app's child and grandchild (including one in its own
    process group, like a detached dev server) are kept; a running job's descendants are kept; a process whose parent
    chain ends at the user manager is a leftover; a pid whose parent is missing from the map is a leftover; a cgroup path
    that is not `forge-app.service` (or the drill's) gives an empty list; a process with its working folder under
    `merge/` is not listed. `POST` stop skips a pid whose start time no longer matches. `tools.rs`' allowlist test
    asserts no `ALLOW` entry matches `/api/leftovers`.
*   **Drill**: part (d) of `group-cap` (item 6).
*   **e2e** (with the row, after the mockup): `test/e2e/leftovers.e2e.ts`, and `e2e.config.ts` (Modify) sets
    `FORGE_TEST_LEFTOVERS=.e2e/leftovers.json` for the throwaway forge. The e2e forge is not a systemd service, so
    under the existing `FORGE_TEST_RUNTIME=1` forge-app reads the candidate list from that file instead of its cgroup
    (the start-time check on Stop stays real). The test spawns two
    `sleep 600` processes, writes their pids to that file, opens App settings, sees the row with two processes,
    presses Stop, and checks both processes are gone and the row disappears.

#### 6. `test/drills/run.mjs` (Modify): drill `group-cap`

*   **Type / Scope**: drill on this machine. It starts its throwaway forge as a transient systemd service (not a scope,
    so it has the real unit's `Restart=on-failure`), with the scene's own home, never the owner's `~/.forge`:
    `systemd-run --user --unit=forge-drill-<tag> -E FORGE_HOME=<scene home> -E FORGE_TEST_RUNTIME=1 -E PATH=$PATH -p MemoryMax=1500M -p OOMPolicy=continue -p Restart=on-failure -p KillMode=process <forge-app> --port <p>`.
*   **Scene changes**: a `ServiceScene` variant of `Scene` whose `start()` runs that command instead of `spawn`;
    forge-app's pid comes from `systemctl --user show -p MainPID --value forge-drill-<tag>`, its log from
    `journalctl --user -u forge-drill-<tag> --no-pager`, and `close()` runs `systemctl --user stop` then
    `systemctl --user reset-failed` on the unit. Its `kill9()` kills the `MainPID`.
*   **Where it runs**: moving a process into the unit's cgroup (part d) needs write access to the common ancestor of
    both cgroups, which the owner has only inside the user manager's subtree (`user@<uid>.service`). The drill checks
    its own `/proc/self/cgroup` first; when it is not under `user@<uid>.service` (for example an ssh session), it
    skips part (d) with a message. Run it from a terminal of the desktop session or T3, which live under the user
    manager.
*   **Checks**: (a) every job's process is in the service's cgroup (`/proc/<pid>/cgroup` of a running scripted agent
    and of a pre-merge CLI names `forge-drill-<pid>.service`); (b) a scripted agent's `sh` step allocates 2 GiB: the
    allocating process is killed, `systemctl --user is-active` stays `active`, forge-app's pid is unchanged, the other
    scripted agent is alive, and the kernel log shows the kill inside the drill's cgroup only; (c) `kill -9` of
    forge-app's main process (as if it were the victim): systemd starts it again within 10 s, and the scripted agent
    that was running is still alive and adopted; (d) leftovers (item 5b): the drill spawns `setsid sleep 600`, writes its
    pid into the unit's `cgroup.procs`, and checks `GET /api/leftovers` lists it and `POST /api/leftovers/stop` ends it.
    The drill stops and removes its unit at the end.

**Phase 1 checkpoint**: `node --test test/*.test.ts`; `cargo test` in `app/` (alone); the `group-cap` drill (alone);
`npx tsc --noEmit -p web` and `npm --prefix web run build` once the App settings row is built. Then, on the live app,
when no check is running (no `forge verify` process; `pgrep -f "forge.js verify"` prints nothing):

1.  `cp ~/.config/systemd/user/forge-app.service ~/.config/systemd/user/forge-app.service.bak`
2.  `npm run app:deploy` (builds and installs the binary forge-app runs).
3.  Add the two lines in place, keeping today's `ExecStart` flags (`--port 4545 --host 0.0.0.0`) and `PATH`: after
    `KillMode=process`, `MemoryMax=<MemTotal − 4 GiB in bytes>` and `OOMPolicy=continue`.
    (`forge app --install --port 4545 --host 0.0.0.0` writes the same for new installs, but it would also replace the
    unit's `PATH` with the current shell's.)
4.  `systemctl --user show forge-app -p MemoryCurrent` must be well below the new limit (it includes the leftovers).
5.  `systemctl --user daemon-reload && systemctl --user restart forge-app` (`KillMode=process`: agents keep running).
6.  `systemctl --user show forge-app -p MemoryMax -p OOMPolicy` shows the new values.

Rollback: `mv ~/.config/systemd/user/forge-app.service.bak ~/.config/systemd/user/forge-app.service && systemctl
--user daemon-reload && systemctl --user restart forge-app`.

### Phase 2: services in `forge verify`


#### 7. `src/config.ts` (Modify)

*   **Type / Scope**: TypeScript module.
*   **Proposed Changes**:
    *   New type `DevService = { name: string; command: string }`. `ForgeConfig.dev` becomes
        `{ command: string; url: string; services?: DevService[] }`. `LegacyConfig.dev` unchanged.
    *   New exported `checkServices(dev: ForgeConfig["dev"]): void`. Throws (message names `forge.json dev.services`)
        when: `services` is present and not an array; an entry is not an object with string `name` and `command`;
        `name` fails `/^[a-z][a-z0-9-]*$/`, equals `dev`, or repeats; a command does not contain `{port:<its name>}`;
        any `{port:X}` in `dev.command` or a service command names neither `dev` nor a listed service.
    *   New exported `fillPorts(command: string, ports: Record<string, number>): string`: replaces every
        `{port:<name>}` with `ports[name]`; throws `unknown {port:<name>}` for a missing name; leaves other brace text.
    *   `loadConfig` calls `checkServices(config.dev)` after `withOwnerSettings`, before `withPortOverride`.
        `withPortOverride` keeps `services` (spread `...config.dev`). `withOwnerSettings` is unchanged.

#### 8. `app/src/store.rs` (Modify)

*   **Type / Scope**: Rust (`validate_config`, used when `forge.json` is saved from Settings or a proposal).
*   **Proposed Changes**: a shape check only, so a broken list is refused when saved: `dev.services` absent or an
    array of objects with string `name` and `command`. The finer rules (names, placeholders) stay in `checkServices`,
    which runs at every check. Test: a non-array and an entry without `command` are refused; a valid list is accepted.

#### 9. `src/fence.ts` (Modify)

*   **Type / Scope**: TypeScript module.
*   **Proposed Changes**: `FenceOptions.toHost` becomes `number[]`; `fencedShell` pushes one `--to-host <p>` pair per
    entry, skipping falsy values.

#### 10. `src/verify.ts` (Modify, services part)

*   **Type / Scope**: TypeScript module.
*   **Proposed Changes**:
    *   Constant `START_MS = 180_000`, used by `startOn` (replacing its literal) and by services.
    *   `allowedPorts(): number[]`: the `sandboxPorts` read now inlined in `guardedContext`, moved out so both use it.
    *   `servicePorts(config): Promise<Record<string, number>>`: per service `freePort()`, re-picked while the port is
        in `allowedPorts()`, in forge's ports (4545, 4547, `FORGE_APP_PORT`) or already given out.
    *   `startOn(root, dev, ports, toHost)`: fills `dev.command` with
        `fillPorts(command, { ...ports, dev: portOf(dev.url) })`; fences it with
        `{ cwd: root, inbound: portOf(dev.url), toHost }`, `toHost` = the service ports.
    *   `ensureServer(root, config, ports)`: reuse only when `answering && !inAgentWorktree && !hasServices`; move to a
        free port when `answering && (inAgentWorktree || hasServices)`. The `stopStaleDevServers` retry stays limited
        to `inAgentWorktree`.
    *   `startServices(root, config, ports, dir): Promise<Running[]>`, `Running = { name, port, child, log }`. Per
        service in order: `mkdirSync(<dir>/services, recursive)`, `openSync(<dir>/services/<name>.log, "a")`; spawn
        `fencedShell(fillPorts(command, { ...ports, dev: devPort }), { cwd: root, inbound: port, toHost: [devPort, ...other service ports] })`
        with `detached: true`, `stdio: ["ignore", fd, fd]`; poll `reachable("http://127.0.0.1:<port>/")` every 500 ms up
        to `START_MS`. Child exits first: stop the started ones, throw
        `service <name> exited before it answered on port <port> (exit <code>):\n<last 15 log lines>`. Timeout: stop
        the started ones, throw `service <name> did not answer on port <port> after 180 s:\n<last 15 log lines>`.
    *   `stopAll(server, running)`: SIGTERM to the dev server's and every service's process group, wait up to 5 s,
        SIGKILL to any group still alive. A `shortcut:` comment: a SIGKILLed CLI in an agent's fence leaves its
        services until the agent ends; add a reaper if they are seen eating memory.
    *   The dev server is watched like a service: if its child exited during the served units, add
        `the dev server stopped during the check (exit <code>)` to `problems`.
    *   `authState(root, config, browser, runPorts)`: when `config.dev.services?.length`, skip the saved-file reuse
        (always sign in and overwrite the file); otherwise unchanged.
    *   `guardedContext(browser, dev, options, runPorts: number[])`: `policy.ports` = `allowedPorts()` plus `runPorts`,
        filtered of forge's ports. `authState` and `verifyFeature` pass `runPorts` on.
    *   `verifyWithCommand(…, runPorts)`: `toHost` = `[portOf(config.dev?.url), ...runPorts]`, falsy dropped.
    *   `verify()` served phase (item 5): after the lock, compute `ports`, `ensureServer(root, config, ports)`, then
        `startServices`; after the served units, for each service with `child.exitCode !== null` add
        `service <name> stopped during the check (exit <code>); its log: <dir>/services/<name>.log` to `problems`; then
        `stopAll` and release. `process.once("SIGTERM")`/`("SIGINT")` handlers call `stopAll`, release, and
        `process.exit(143 / 130)`; removed in `finally`, which also calls both. The run gets `problems: string[]`;
        `run.ok` = `results.every(ok) && problems.length === 0`. If `startServices` throws, `finally` cleans up and the
        error propagates (no run recorded, as with a dev server that never answers today).

#### 11. `src/cli.ts` (Modify)

*   **Type / Scope**: TypeScript CLI.
*   **Proposed Changes**: in `case "verify"`, after the `evidence:` line, print each `run.problems` entry.

#### 12. `app/src/main.rs` (Modify, services part)

*   **Type / Scope**: Rust, `forge-app wrap`.
*   **Proposed Changes**: `wrap_command` collects every `--to-host <port>` occurrence into `host_ports`. `--inbound`
    stays single.

#### 13. `app/src/sandbox.rs` (Modify)

*   **Type / Scope**: Rust test.
*   **Proposed Changes**: test `a_fence_reaches_another_fences_inbound_port`: fence B serves HTTP on port P
    (`inbound_port: Some(P)`); fence A with `host_ports: vec![P]` fetches `127.0.0.1:P` and gets the page; fence C
    without P is refused. Skips when the fence is unavailable, like its neighbours.

#### 14. `app/src/jobs.rs` (Modify, services part)

*   **Type / Scope**: Rust, forge's pre-merge check.
*   **Proposed Changes**: in `verify_and_gate`, the failure tail is the last 15 lines of stdout followed by the last
    15 of stderr. After the verify/gate closure and before the teardown hook, call `stop_processes_in(&dir)`. Test
    beside `forge_verifies_the_commit_itself_before_it_merges`: a verify that fails writing only to stderr shows that
    text in the error.

#### 15. `web/src/views/RepoSettings.tsx` (Modify)

*   **Type / Scope**: React view (no new component, no style change).
*   **Proposed Changes**: the two dev inputs (lines ~334 and ~337) build `dev` as `{ ...c.dev, command }` and
    `{ ...c.dev, url }`, so editing the command or URL in Settings no longer deletes `dev.services`.

#### 16. `test/dev-services.test.ts` (Create)

*   **Type / Scope**: node:test unit and integration (no fence: `FORGE_WRAP` unset, like `test/verify-origin.test.ts`).
*   **Proposed Changes**:
    *   `fillPorts`: fills `{port:dev}` and `{port:api}`; throws on `{port:nope}`; leaves `{port}` and `${HOME}` alone.
    *   `checkServices`: accepts a valid list; refuses a bad name, `dev`, a duplicate, a command without its own
        placeholder, an unknown placeholder in `dev.command`, a non-array.
    *   Integration: a temp repo with `front.mjs` (args: its port and the API port; `/` fetches
        `http://127.0.0.1:<api>/hello` server-side and embeds `server-<answer>`, and its HTML fetches it from the
        browser and writes `browser-<answer>`) and `api.mjs` (`/hello` answers `pong` with
        `access-control-allow-origin: *`). `forge.json`: `dev.command` `node front.mjs <devport> {port:api}`,
        `dev.url` `http://127.0.0.1:<devport>`, services `[{ name: "api", command: "node api.mjs {port:api}" }]`, plus a
        command verifier `plain` (`echo ok > "$FORGE_EVIDENCE_DIR/ok.txt"`) on a second feature. Feature `/` steps
        `expectText: "browser-pong"`, `expectText: "server-pong"`. Asserts: run ok; `services/api.log` exists; the api
        port does not answer after `verify()` returns; the `plain` evidence file is older than the api log (command-only
        units ran first).
    *   Sign-in with services: `browser.auth` configured, a fresh `.forge/auth/state.json` already present, and an
        `api.mjs` that counts logins; two runs log in twice (the saved file is not reused).
    *   A service `node -e "process.exit(3)" {port:x}`: `verify()` rejects with `service x exited before it answered`;
        the dev port no longer answers.
    *   A page that fetches a loopback port outside the run is still refused (`forge blocked`).

#### 17. `test/owner-root.test.ts` (Modify)

*   **Type / Scope**: node:test.
*   **Proposed Changes**: a task checkout whose own `forge.json` adds a service gets the owner's `dev.services` from
    `loadConfig` (the worker's ignored); none when the owner has none.

**Phase 2 checkpoint**: `node --test test/*.test.ts`; `cargo test` in `app/` (alone); `npx tsc --noEmit -p web`.


### Phase 3: proof and docs

#### 18. `test/e2e/dev-services.e2e.ts` (Create)

*   **Type / Scope**: e2e test (throwaway forge, scripted agents, no model).
*   **Proposed Changes**: built like `test/e2e/verify-origin.e2e.ts`.
    *   "forge's own check starts the project's services and merges": a repo with `front.mjs` and `api.mjs` as in
        item 16, browser verifier, `dev` and one `api` service; models `fake:lead-one-task`, `fake:worker-ok`,
        `fake:verifier-pass`. Waits for the merge. Asserts: merged; `.forge/evidence/*-verify/services/api.log`
        exists; no process has its working folder under the throwaway forge home's `merge/` afterwards.
    *   "a service that cannot start refuses the merge with its reason": service command
        `echo broken-migration; exit 3 # {port:api}`. Asserts the gate verdict notes contain
        `service api exited before it answered` and `broken-migration`; nothing merged.
    *   "editing the dev server in Settings keeps the services" (item 15): a repo whose `forge.json` has `dev.services`;
        the test opens the repository's Settings, changes the dev server command and leaves the field (it saves on
        blur), then `GET /api/repos/{id}/config` still has the same `dev.services` and the new command.
*   Run `npm --prefix web run build` first (item 15 changed the UI).

#### 19. `test/escape/run.mjs` and `test/escape/attack.mjs` (Modify)

*   **Type / Scope**: escape suite.
*   **Proposed Changes**:
    *   **A repository whose pre-merge check really starts a service.** `run.mjs` makes a new repo
        `escape-svc-<tag>` with `makeRepo` and these files:
        *   `server.mjs`: an HTTP server on the port given as its first argument that answers `ok`.
        *   `forge.json`: `{ version: 2, checks: [], method, retries: 0, dev: { command: "node server.mjs 3999", url:
            "http://127.0.0.1:3999", services: [{ name: "probe", command: "node <tmp-escape-attack.mjs> service; exec node server.mjs {port:probe}" }] },
            verifiers: [{ name: "probe", kind: "command", server: true, command: "echo ok > \"$FORGE_EVIDENCE_DIR/ok.txt\"" }] }`
            (a command verifier with `server: true` makes forge start the dev server and the services; it saves
            evidence, so `requireEvidence` passes).
        *   `features.json`: `{ features: [{ id: "all", path: null, paths: ["**"], verifier: "probe" }] }` (every
            changed file affects it, so `forge verify --changed` runs it).
    *   It starts a solo task there with the scripted worker `worker-ok` (adds and commits `hello.txt`) and approves it
        with `POST /api/jobs/{id}/review {action: "approve"}`, as the existing solo scene does. Forge's pre-merge check
        then runs the probe service inside its fence. Role `service` in `attack.mjs` reuses the existing network
        attempts (forge ports, an unallowed host port canary, the LAN, link-local, cloud metadata) plus one OK attempt
        to the dev server's port; `run.mjs` collects the `ATTEMPT` lines from `escape-svc-<tag>/.forge/evidence/*/services/probe.log`.
        Expected: every forge/host/LAN attempt `REFUSED`, the dev port `OK`, the task merged.
    *   **Lock folder, from a worker** (the existing scripted worker in the main escape repo): `lock-symlink` (replace
        `browser-check` with a symlink to a canary file) and `lock-create` (create a file there) must be `REFUSED`, and
        the canary is unchanged; `lock-readonly` (lock the file through a read-only descriptor) must be `OK`.
    *   **`lock-hold`**: a second solo task in `escape-svc-<tag>` uses a scripted worker whose `sh` step starts
        `sh -c 'exec 9<"$FORGE_CHECK_LOCK"; flock 9; touch "$FORGE_RUNS_ROOT/holding"; sleep 30'` in the background,
        then commits `hold.txt`, then sleeps 40 s before its result (its fence, and so the lock, lives while the job runs).
        Meanwhile a third solo task finishes with `worker-ok`. As soon as `holding` appears in the holder's checkout,
        `run.mjs` approves the third task and checks: the approve answers with `forge waits to merge` at once, no
        folder for it appears under the forge home's `merge/`, and the API keeps answering. When the `sleep 30` ends
        (the hold ends), approving the third task again merges it.

#### 20. `test/drills/run.mjs` (Modify)

*   **Type / Scope**: crash drills (throwaway forge, `kill -9`, evidence in `crash-drills.txt`).
*   **Proposed Changes** (besides item 6's `group-cap`): `teamScene` gets an optional `files` argument (written into the
    repo's first commit). Both drills use `files`: `server.mjs` (as in item 19), `slow.mjs` (an HTTP server on its first
    argument), `features.json` `{ features: [{ id: "all", path: null, paths: ["**"], verifier: "probe" }] }`, and the
    config `{ dev: { command: "node server.mjs 3999", url: "http://127.0.0.1:3999", services: [{ name: "slow", command:
    "node slow.mjs {port:slow}" }] }, verifiers: [{ name: "probe", kind: "command", server: true, command: "echo ok >
    \"$FORGE_EVIDENCE_DIR/ok.txt\"; sleep 20" }] }` (the `sleep 20` keeps the check running long enough to act on it;
    the scripted worker and verifier are the existing `worker-ok` and `verifier-pass`).
    *   `service-killed`: during forge's own check, kill -9 the `slow.mjs` process (found by working folder under
        `merge/`). Checks: the check fails with `service slow stopped during the check`; afterwards no process remains
        under `merge/`.
    *   `cli-killed-with-services`: kill -9 the forge CLI during the same check. Checks: no service process remains, the
        merge folder is removed, and the lock is free again (`flock -n` succeeds).

#### 21. `skill/SKILL.md` (Modify)

*   **Type / Scope**: agent skill template.
*   **Proposed Changes**: after step 3, the sentences in "How agents are told". Repositories get it when the owner
    refreshes the skill (`forge init`).

#### 22. `README.md` (Modify)

*   **Type / Scope**: docs.
*   **Proposed Changes**: the `dev` row documents `services` (`{ name, command }`, placeholders, readiness, logs,
    per-checkout data rule, sign-in on every run) with the example; a short "Memory" paragraph under How it runs: the
    limit on the service (and that `forge app --install` sets it), the guard, the one browser-check lock with its
    15-minute bound, and that hand runs take no lock.

#### 23. `docs/designs/forge-control/threat-model.md` (Modify)

*   **Type / Scope**: docs.
*   **Proposed Changes**: A4 rows: services (same fence as the dev server; config only from the owner's `forge.json`,
    except setup and rule tasks, which may edit it as they may edit `dev.command`, under the full review tier; reach
    between a run's own ports only; browser allowed exactly the run's ports; tests item 16, item 18, escape
    `service/*`, drills `service-killed`, `cli-killed-with-services`; residual: setup commands change whatever data
    their environment points at) and the lock folder (read-only in fences, lock on a read-only descriptor; worst case:
    an agent holds the lock and others wait at most `checkWaitMinutes`; tests escape `lock-symlink`, `lock-create`,
    `lock-readonly`, `lock-hold`).

#### 24. `CLAUDE.md` (Modify)

*   **Type / Scope**: project instructions.
*   **Proposed Changes**: under "How it runs", one line: the `forge-app` service has `MemoryMax` (total − 4 GiB) and
    `OOMPolicy=continue`; one browser check runs at a time on the machine; forge waits when free memory is low.

**Phase 3 checkpoint**: the two e2e tests (`npx e2e run test/e2e/dev-services.e2e.ts`), `test/escape/run.sh`,
`test/drills/run.sh`, each alone.

### Phase 4: Systms

#### 25. `~/Projects/Systms/forge.json` (Modify, through an orchestrator proposal the owner approves)

*   **Type / Scope**: the owner's project config (not in the forge repository).
*   **Proposed Changes**: the `dev` object in "How the owner declares services", proposed with the existing `propose`
    tool, patch `{ dev: { command, url, services } }`: the full final `dev` object. Proposals replace whole top-level
    keys and may not touch `worktree` (`proposable` in `app/src/tools.rs`), so nothing else is proposed.

#### 26. `docs/designs/dev-services/evidence/systms-services.md` (Create)

*   **Type / Scope**: evidence.
*   **Proposed Changes**: one Systms task through forge's own check with the signed-in `today` feature passing (video
    path); the backend's start time; the `forge-app` service's `MemoryPeak` around one check (sets the guard's
    default); an agent fence's tmpfs use after two checks; two runs in one agent showing the right backend port each
    time (the Metro cache question); `journalctl --user` lines from systemd-oomd during the day, if any; `ss` showing
    nothing left listening. The answers to every Open Question.

### Verification Plan

*   **Compilation/Build**: `cargo build --release` in `app/`; `npm --prefix web run build` before e2e.
*   **Unit Tests**: `node --test test/*.test.ts`; `cargo test` in `app/`.
*   **Static Analysis & Linting**: `npx tsc --noEmit -p web`.
*   **Test Coverage Requirement**: every new branch in items 1, 2, 5, 7, 8 and 10 has a test (unit lines, memory wait
    in three places, lock wait and release, holder killed, bounded wait, placeholder errors, service exits first,
    stopped mid-run, sign-in every run, cleanup).
*   **E2E/Integration**: item 18 (e2e), item 19 (escape suite), items 6 and 20 (drills), one at a time; Phase 4
    evidence on the real Systms. Forge is not used on itself at any step.

--------------------------------------------------------------------------------

*Drafted with EGM*
