# Forge company Phase C4: Departments at work (triggers, the fix reserve, maintenance and the daily review)

*   **Author:** Ahmed Chouaya (with Claude)
*   **Status:** Reviewed with EGM on 2026-12-18. All five stages completed, including the single rechecks
    at stages 7 and 9. See `.egm/c4/consolidated_review_report.md`. Implemented locally. Mockup approval waived for this
    run (owner, 2026-11-28); owner decisions OD1 to OD11 taken by default
*   **Date:** 2026-12-02
*   **Builds on:** [forge-company.md](forge-company.md) (approved 2026-11-27: Phase C4 under "Detailed Implementation
    Plan", its CUJ 3, Technical Plan §2 "departments" and "Outside text"), [forge-company-c1.md](forge-company-c1.md)
    (built 2026-12-01: departments, routines with a department, the `research` and `lead` actions, the intake, the
    briefing), [forge-company-c2a.md](forge-company-c2a.md) (built: `Task.outside` stops at a pull request),
    [forge-company-c2b.md](forge-company-c2b.md) (built 2026-12-02: outside-text tasks stop at a PR at Land on main),
    [forge-company-c3.md](forge-company-c3.md) (deploys and the watch window, which this phase leaves to C3),
    [bar-and-plumbing.md](bar-and-plumbing.md) (built: forge's check of main and setup-fix tasks),
    [forge-control.md](forge-control.md) (decision D7 and Roadmap R2, which this phase replaces)
*   **Imitates:** [forge-company-c3.md](forge-company-c3.md) (layout of a finished forge EGM design)

--------------------------------------------------------------------------------

## Owner summary

**Words used here.**

*   *A routine* is something that wakes work on its own. Until now every routine ran on a clock: at a time of day, or
    every few hours (the **Automations** tab of a project). *A department* (Product and research, Maintenance, Support
    and intake, or one you added) is a group of routines with a model and a permission; a routine runs only while its
    department is on and covers the project (the **Company** screen).
*   *A trigger* is a new kind of routine that wakes work when something happens instead of at a time. *The fixed work*
    of a trigger is the one thing forge does when it fires; the trigger cannot do anything else. *A limit* is how many
    times a trigger may fire in 24 hours.
*   *Main* is the project's main branch. *Forge's check of main* (built, from the bar-and-plumbing step) runs every
    check and verification of the project on main, the same one forge runs when you register a project. *A setup-fix
    task* is the task forge adds to a team's board when main itself fails (its title starts "Fix forge's setup" or
    "Main fails check"); a check that fails because of code goes to the lead, who replaces the task with a code fix.
*   *A Check run* runs the project's checks (lint, tests); *a Verify run* opens its pages in a browser. Both appear on
    the project's **Runs** tab. *The GitHub routine* (built) is the routine that brings issues with a chosen label to
    the lead every few hours.
*   *The lead* is a team's planning agent. *Stuck* means a task failed three times; the lead decides first, then you.
*   *Outside text* is text neither forge nor you wrote: GitHub issues, error reports. Forge plans work from it in a
    separate, limited lead run (the **intake**), marks those tasks, and never lets them go past a pull request without
    you (C2a and C2b).
*   *The error tracker* is a service that collects your app's errors (Sentry); it groups repeats of one error into one
    entry. *The weekly share* is the part of your Claude subscription's weekly use that forge may spend (App settings;
    yours is 40% now). Your own rule is to keep 14% of the whole week free, so the share must never go above 86%.

**What it does.** Your departments start reacting to events, not only to the clock. On a project's Automations tab,
"When" gets a third choice, **When something happens**, with four triggers:

| Trigger | When it fires | Its fixed work |
|---|---|---|
| Main fails a check or verification | a Check or Verify run on main (yours, the chief's or a nightly automation) failed | forge checks main again itself (only checks after a failed Check, only verification after a failed Verify, both when both failed); if main really fails, the setup-fix task goes on the board and the lead is woken |
| A task is stuck | the lead left a stuck task for you | one read-only helper finds out why; its answer goes to the lead, who may replace the task |
| A GitHub issue gets the label | a new open issue has the routine's label | the issues go to the intake, as the GitHub routine does today, but looked at every 5 minutes instead of every few hours |
| New errors in the error tracker | a new unresolved Sentry error that happened at least 5 times (looked at every 5 minutes) | the errors go to the intake; each task planned from them gets the requirement to add a test that reproduces the error, which its verifier checks |

Each trigger has a limit (3, 5, 10 and 5 firings in 24 hours) and fires once per event: one fix of main per project
at a time, once per stuck task, once per issue or error. A trigger never acts on what happened before you switched it
on (the GitHub trigger excepted: like the timed GitHub routine, it picks up the labelled issues already open). Like
every routine, it runs only while its department is on, covers the project and allows the action, never on a project
of your never-ship list, and never while Stop everything is on. A fix the main trigger starts is not outside text: it
ships as far as the project's Release level allows, like any other task.

**The fix reserve.** While at least one trigger is switched on, a slice of the weekly share is kept for fixes that
triggers start (default 5 points). Normal work then stops at your share minus the slice (35% with your 40%); a fix
started by a trigger may go on up to the share (40%). The slice is taken out of the share, never added on top, so your
14% stays free. The slice holds back only new starts: agents already running when normal work reaches its limit
finish their step and may use part of the slice. Whether 5 points is enough for a night's fixes has not been measured.

**Maintenance and the daily review.** The Automations tab gets ready-made routines you switch on per project:
**Daily review** (Product and research: each morning a read-only researcher reads the last day's commits and the code
and writes one idea, with its suggestions, to the project's idea list), **Upgrade dependencies** and **Find flaky
tests** (Maintenance: weekly messages that ask the lead to plan that work), and **Garden lint debt**, which now asks
the lead instead of running a lone agent.

**The error tracker.** On App settings, a new **Error tracker** card takes your Sentry address and an auth token with
read access. Forge keeps the token in its own secret file in forge's folder. Any program running as your user can read
that file, including AI tools you start outside forge (Claude Code, T3); forge's own agents run inside its sandbox,
which hides the folder, unless you allow an agent to run unfenced (App settings). The token is never shown again, never
written to a log, a prompt, the board or a pull request. Each tracker routine names one Sentry project
(`organisation/project`). Forge only reads from Sentry; it never changes or resolves anything there.

**What never happens.** A trigger never starts work other than its fixed work; agents still never push; tasks planned
from GitHub issues or tracker errors are outside text and stop at a pull request (unless you raised that limit on the
Release tab). The main and tracker triggers start a team again only when forge stopped it because its brief was done,
and then only for the fix; a team you paused, or one forge paused because something needs you, keeps waiting with the
fix on its board. (Labelled GitHub issues keep today's behaviour: like the timed GitHub routine, they also restart a
team forge paused.) Error reports never touch deploys (OD10). Forge never calls the real Sentry or GitHub in its tests.

**What changes for you.** The Garden lint debt template changes; routines you already made from it keep running as
they are. Nothing else changes until you, or the chief of staff in a chat you started, add a trigger or a template:
no trigger is created on its own, and the reserve applies only while a trigger is on (the trigger form says so: "While
a trigger is on, normal work stops 5 points earlier in the weekly share"). Set "Kept for fixes" to 0 in App settings to
never keep a slice.

**Not tested yet.** All of this is a plan. Its tests will use stand-ins: scripted agents, a fake `gh`, and a fake error
tracker on this machine. Forge has not yet talked to a real Sentry: until a manual run against your own Sentry project
passes (later, with your token, not part of the build's checks), the tracker routine is untested against the real
service, and the way forge reads Sentry's answers may need a fix. The size of the reserve (5 points) is an estimate,
not a measurement of what fixes cost.

**Owner decisions** (taken by default; you can change any of them, before the build or later; details in Open
Questions). Four of them, marked **changes the approved plan**, change what the company plan said:

*   **(OD1)** The error tracker is Sentry (sentry.io or your own Sentry server). Other choice: a generic adapter for
    several trackers, which nobody has asked for yet.
*   **(OD2, changes the approved plan)** A tracker alert is a new unresolved Sentry error that happened at least 5
    times, not an error rate passing a threshold. Other choice: compute an error rate, which needs Sentry's statistics
    and more settings.
*   **(OD3, changes the approved plan)** The plan listed "main check failed" and "verify failed on main" as two
    triggers; they are one trigger here, because their work is the same. It starts a team again only when forge
    stopped it because the brief was done. Other choices: two triggers with the same work; or let the lead read the
    failed run and plan freely, which is not fixed work.
*   **(OD4)** A stuck task: one read-only helper per stuck task the lead left for you (not for tasks planned from
    outside text); the answer goes to the lead. Other choice: retry the task automatically, which repeats the same
    failure.
*   **(OD5)** A labelled GitHub issue: forge looks every 5 minutes (forge runs on this machine, so GitHub cannot call
    it). Timed GitHub routines keep working. Other choice: a webhook, which needs forge reachable from the internet.
*   **(OD6)** The fix reserve is 5 points, taken out of the share, only while a trigger is on. Other choices: always
    on, 0, or a reserve added on top of the share (which would break your 14% rule).
*   **(OD7)** The limits are fixed in code: 3, 5, 10 and 5 firings per 24 hours. Other choice: a limit per routine
    on the form.
*   **(OD8)** The chief of staff may add triggers in departments that allow them, except tracker routines, which read
    your Sentry account. Other choice: triggers only by you.
*   **(OD9, changes the approved plan)** The daily review and the maintenance routines are templates you switch on per
    project, not routines forge creates everywhere; the daily review writes one idea a day with its suggestions.
    Other choice: forge seeds them on every project, which spends the weekly share without your choice.
*   **(OD10, changes the approved plan)** Error reports do not count in a deploy's watch window (C3): there, only
    failed health checks raise an alert. The company plan had forge roll back by itself on new errors; anyone on the
    internet can cause errors in your app, so outside reports should not move deploys, and a notice alone would add a
    second path to what the tracker trigger and the briefing already tell you. Other choice: count tracker errors in
    the watch window, as a notice with Roll back (a later step, if you want it).
*   **(OD11)** One Sentry account (address and token) for all projects, entered on App settings. Other choice: a token
    per project.

--------------------------------------------------------------------------------

## Overview

The company plan ([forge-company.md](forge-company.md)) groups routines into departments. Phase C1 built departments
and routines that run on a clock. C4 makes the departments react to events (Roadmap R2 of
[forge-control.md](forge-control.md), decision D7 a: "event triggers may start only the fixed kind of work tied to
that trigger in code, in repositories where the owner switched it on; a daily review only adds backlog ideas"), keeps a
slice of the weekly share for the fixes those events start, adds the error tracker, and gives Maintenance and Product
and research their routines.

### Forge in one paragraph

Forge is the owner's local tool for running teams of AI coding agents. A Rust app (`forge-app`, `app/`) serves a React
UI (`web/`). Each registered repository (a **project**) can have a **team**: a lead plans tasks, a worker builds each in
its own clone, a verifier checks it, and forge verifies the exact commit itself and gates it. Forge checks main itself
when a project is registered and when a failure looks shared with main; a failure main shares becomes a setup-fix task
(`app/src/plumbing.rs`). Routines (`app/src/sched.rs`) wake work on a clock; departments (`app/src/company.rs`) decide
whether a routine may run. Outside text reaches a lead only through the intake, a one-off read-only lead run that may
only add tasks and questions (`team::queue_intake`). Release (`app/src/release.rs`) ships verified work as far as the
project's level allows. Agents run in a sandbox (the **fence**) that hides `~/.forge`.

### Glossary

Terms from earlier phases:

| Term | Meaning |
|---|---|
| Routine | A record in `~/.forge/app/schedules.json` (`sched::Schedule`): name, project, action, timing (`at` and `days`, or `everyHours`), department, `enabled`, `prompt` (the text for `agent`, `research`, `lead`), `label` (the GitHub issue label), and forge's own fields (`lastRun`, `lastJob`, `lastNote`, `seen`, `by`). The scheduler loop (`sched::spawn_loop`) looks every 30 seconds. |
| Action | What a routine does: `verify`, `check`, `discover`, `agent` (owner-only actions), `research`, `lead`, `github` (department actions), `briefing` (the one seeded routine). |
| Department check | `company::allows(dept, action, repo)`: the department is on, covers the project, and its permission allows the action (`research` allows `research`; `plan` allows `research`, `lead`, `github`). Every department routine is also refused on a never-ship project. |
| The chief of staff ("the chief") | Forge's one agent over all projects, which the owner talks to in chat (code name `orchestrator`). In turns the owner started it may, through forge's tool server and its allowlist of API routes (`app/src/tools.rs`), add backlog ideas, message leads, start or pause teams, and create, change or delete its own routines (actions `research`, `lead`, `github` only, in departments that allow them; marked `by: "chief"`). It also writes the 07:00 briefing. |
| Never-ship list | App setting `neverShip`: projects (paths or GitHub addresses) forge must never ship or run department routines on (for example the real sponsypal). |
| Intake | `team::queue_intake(team, source, text)`: outside text waits (at most 10 items) for a one-off read-only lead run (`lead-intake`) that may only add tasks and questions; each added task gets `outside = source`. |
| Outside-text level | C2a/C2b: tasks with `outside` stop at a pull request by default (`outsideTextLevel`, Release tab). |
| Levels and the PR cap | Release's per-project level: `local` (nothing leaves the machine), `pr` (Pull request: forge pushes and opens a PR) and `main` (**Land on main**, C2b, built 2026-12-02: forge lands verified work on GitHub's main after CI). At `main`, C2b gives tasks with `outside` the PR state `stop`: they stop at a PR for the owner. |
| Units, Check and Verify | A project's quality bar is a list of units: checks (`check:<name>`, commands such as lint or tests, run by a **Check** job, `forge check`) and features (pages verified in a browser by a **Verify** job, `forge verify`). Units that "touch `dev`" depend on forge's dev-server setup. Both jobs appear on the project's **Runs** tab; a failed Verify also appears in **Needs you**, forge's inbox page. |
| Setup-fix task | A task of kind `plumbing` that forge adds with `team::add_setup_task(team, units, evidence)` when main fails units (checks `check:<name>` or features). For check units, forge's first check of the task sends it to the lead (`stuck_for_lead`), who replaces it with a code task; for units that touch `dev`, its agent changes forge's setup. If two setup-fix tasks finished in the last week, the next one waits for the owner (the "keeps breaking" rule, OD5 of bar-and-plumbing). |
| Forge's full check of main | `plumbing::full_check(repo, ..)`: every unit on main, run in the team's background work after `plumbing::request_check(repo)` sets `pending_check`. For a running team, red units become a setup-fix task. |
| Stuck task | A task with status Blocked after its tries. `awaiting_lead` true while the lead has not decided; the lead replaces it, cancels it, or leaves it for the owner (then `awaiting_lead` is false and it stays Blocked). |
| Brief, done | A team works from a written brief. When the lead's plan block (the fenced `forge-plan` block that edits the board) says `done: true` and nothing is left to run, forge sets `Team.done` and stops the team (`running` false, no `pausedReason`): "the lead reports the brief is done". A different stop, when the lead had nothing new to plan twice in a row, sets `pausedReason` and leaves `done` false. |
| Lead helper | A read-only research agent the lead starts (`orchestrator::start_delegate` with thread `lead:<repo>`, capped at $2); its result is posted to the lead chat and wakes a lead reply. The research path also writes results of `research` routines as ideas with a report in the project's idea list (backlog), where **Plan it** sends an idea to the intake. |
| Weekly share | App setting `weeklyShare` (percent of the subscription's 7-day use). `jobs::weekly_wait(model)` refuses a new Claude agent when the last reading is at or above it; verifiers and the owner's own chats are exempt. |
| Stop everything | `jobs::stopped()`: no new agent starts except the owner's own; due routines are skipped, not saved up. |
| The briefing | The chief of staff's 07:00 report; it is given the creations log of the last 24 hours (`company::created_since`). |
| `MERGE_WAIT`, the doctor, the helper limit | Built names: `MERGE_WAIT` is the refusal that means "wait for the owner's checkout, try again later"; the doctor is the team's health check, which skips work while the share is used; a lead may run at most 3 helpers at once (`MAX_DELEGATES`). |
| Systms | The owner's current test project (Expo and Django), used in the examples. |
| Pyre | Forge's design system (`web/src/pyre`): the only UI parts screens may use. |
| EGM, ponytail | This project's review method (fresh reviewer agents) and its "smallest complete change" rules. |

New terms:

| Term | Meaning here |
|---|---|
| Trigger routine | A routine with `on` set to one of four trigger names and no time or interval. |
| Look | One check of a trigger's condition. Local triggers look on every scheduler pass (30 seconds); GitHub and tracker triggers at most every 5 minutes. |
| Firing | A look that found a new event and did the fixed work. Firings are counted per routine over 24 hours (`fired`). |
| Arming | The first look of a trigger routine that passes the department, never-ship, Stop everything and team checks. It records `armed` and sets the starting point (for `main-failed`: no earlier run counts; for `task-stuck`: every task stuck for the owner now is marked seen; for `tracker-alert`: every current tracker alert, an issue already at 5 events or more, is marked seen) and fires nothing. `issue-labelled` is not armed. Changing the routine's trigger or label, or switching it on again, disarms it. |
| Fixed work | The one thing a trigger does, written in code (§2; summarized in the Owner summary's table). |
| Open fix | For the project of a `main-failed` routine: a queued check of main (`pending_check`, whoever asked for it), or a task on the board, not Done or Cancelled, of kind `plumbing` or whose `Task.trigger` is this routine's id (tasks from a tracker routine do not count). Forge is then already working on main. |
| Trigger-born work | A task with `Task.trigger` set, an intake item with `Intake.trigger` set, and a lead pass while such a task awaits the lead. Only this work may use the fix reserve. |
| Fix reserve | App setting `fixReserve` (percentage points, default 5): while at least one trigger routine is enabled, normal agents wait at `weeklyShare − fixReserve`; trigger-born work at `weeklyShare`. |
| Secret file | `~/.forge/app/secrets.json`, mode 0600 (any program running as the owner's user can read it; fenced agents cannot see `~/.forge`); forge reads and writes it only through `store::secret` and `store::set_secret`, keyed by name; C4 stores `tracker` (address and token). The company plan's later secrets (C5's push keys) use the same file. |
| Tracker alert | A Sentry issue in the routine's project, status `unresolved`, with `count` of at least 5, whose id the routine has not seen. |

"CUJ 3" in this document means its own CUJ 3 below; the company plan's CUJ 3 ("production breaks at night") is this
document's CUJ 2 and is always called "the company plan's CUJ 3". Decisions of other documents are named with their
document ("forge-control D7"); this document's unit tests are numbered U1 to U15.

## The Problem

1.  **Main breaks while nobody builds.** A nightly Check or Verify automation can fail on main, but nothing acts on it:
    a red run waits in Runs until the owner looks (a failed Verify also lands in Needs you). Forge's own setup-fix
    tasks appear only when a task's failure or a registration check reveals the break, and only for a running team.
2.  **Production errors reach nobody at night.** Forge does not read the error tracker (the company plan's CUJ 3).
3.  **The weekly share can run out before a night fix.** One limit covers all work, so routine work can use the whole
    share and leave nothing for a fix (company plan, risk "The weekly Claude share runs out before a night fix").
4.  **Departments have no routines of their own.** Maintenance and Product and research exist (C1) but only as empty
    groups; the plan names their work (dependency upgrades, flaky tests, a daily review) but nothing provides it.
5.  **A stuck task waits for the owner overnight.** After the lead leaves a task for the owner, nothing looks at it
    again until the owner does.

## Goals

*   Four triggers (the plan's five, with its two main-check triggers as one, OD3), each mapped in code to one fixed kind
    of work and rate-limited (company plan C4 scope), switched on per project as routines in departments, checked by the
    existing department rules.
*   Error tracker polling with the owner's token in a secret file no fenced agent can read; tracker text treated as
    outside text, planned through the intake, its tasks capped at a pull request by the existing rules (unless the owner
    raised `outsideTextLevel`).
*   A fix reserve inside the weekly share, never above it.
*   Maintenance (dependency upgrades, flaky tests, lint debt) on `lead` and Product and research's daily review, as
    templates.
*   Reuse what exists: routines, department checks, the intake, forge's check of main, setup-fix tasks, lead helpers.
*   Proof on stand-ins only: unit tests per trigger and its limit and for the reserve; e2e on the fake runtime (a
    failing check on main wakes the lead once; a fake tracker alert creates one fix task marked as outside text).

## Non-Goals

*   Webhooks (GitHub or Sentry calling forge): forge listens only on this machine.
*   Trackers other than Sentry (OD1); error-rate statistics (OD2).
*   Writing to the tracker (resolving, commenting, assigning) or to GitHub issues.
*   Per-department dollar budgets (company plan: none until spending outside the weekly share needs it).
*   Notifications to the phone or desktop (Phase C5).
*   New triggers defined by the owner or the chief: the four are fixed in code (forge-control D7 a).
*   Changing the built behaviour of forge's full check or of stuck tasks when no trigger is set up.
*   New Pyre parts.

## Open Questions

Each was decided by default (the owner's standing instruction for this run: take the recommended option, mark it,
flag plan changes). The owner can change any of them before the build.

*   **OD1. Which tracker.** *Owner decision (taken by default, reversible).* Sentry, through its "list a project's
    issues" API, with the owner's auth token (scope `event:read`). Sentry has SDKs for the owner's stacks (Expo and
    Django in Systms) and a self-hosted version. Other choice: a generic JSON adapter for several trackers (YAGNI).
*   **OD2. What counts as an alert** (**changes the approved plan**). *Owner decision (taken by default, reversible).*
    The plan said "an alert counts when the error rate passes `alert_threshold`". Chosen: a Sentry issue (Sentry groups
    repeated errors into one issue) that is unresolved, has at least 5 events (`count`), and was not seen by this
    routine. One error never fires; five occurrences do. An error that leaves Sentry's list (resolved, or quiet for 24
    hours) and comes back is new again. Other choice: an error rate from Sentry's statistics, which needs another
    endpoint, a time window and a baseline.
*   **OD3. What the main trigger does** (**changes the approved plan**). *Owner decision (taken by default,
    reversible).* The plan listed "main check failed" and "verify failed on main" as two triggers. Chosen: one trigger,
    `main-failed`, at most one per project. The event is a Check or Verify run of the project's own checkout, not part
    of a task, that ended failed after the routine's last look. The fixed work is forge's check of main for that kind of
    unit (`check:*` units after a failed Check, features after a failed Verify, both when both failed); red units become
    the built setup-fix task, marked with the routine. If forge stopped the team because the lead reported the brief
    done, the trigger sets it running again for the fix only (§1 "Waking a stopped team": `done` stays set and the lead
    may only replace the trigger's task, so the team stops again once the fix is through); any other pause (the owner's,
    or forge's for a broken model, a start failure, an internal error, or a lead with nothing to plan) leaves the task
    waiting, because those pauses ask the owner to act. One open fix per project at a time. A failed run counts only
    when the checkout is on the project's base branch (`main` by default) at the look, so daytime runs on feature
    branches cannot use up the limit before a night failure. Other choices: two triggers doing the same work (two
    labels, limits and keys that can disagree); a timed routine that runs forge's full check every night without a
    failed run first (a browser check every night instead of only after a cheap Check failed); hand the failed run to
    the lead to plan freely, which is not fixed work (forge-control D7 c).
*   **OD4. What the stuck-task trigger does.** *Owner decision (taken by default, reversible).* For each stuck task the
    lead left for the owner (Blocked, not awaiting the lead, not replaced, not a setup-fix task, not planned from outside
    text) on a running team:
    one lead helper (read-only, $2 cap) with a fixed prompt to find the cause and say whether a different task would
    fix it. Its answer goes to the lead chat, which wakes a lead reply that may replace the task. Once per task.
    Tasks with `outside` are left out, so their outside text never reaches the lead chat through the helper. Other
    choice: retry the task, which repeats the same failure; or do nothing new (stuck tasks already go to the lead
    first).
*   **OD5. Labelled issues.** *Owner decision (taken by default, reversible).* The trigger runs the built GitHub routine
    work (`run_github`) every 5 minutes instead of every few hours. Timed GitHub routines are unchanged. Other choice:
    a GitHub webhook, which needs a public address.
*   **OD6. The fix reserve.** *Owner decision (taken by default, reversible).* `fixReserve` 5 points, inside the share,
    applied only while at least one trigger routine is enabled (so installing C4 changes nothing). With the owner's
    share of 40% and a trigger on, normal work waits at 35% and trigger-born work at 40%. Other choices: always on (5
    points less for normal work with nothing to protect); 0 (a night fix can find the share used up); a reserve above
    the share (fails the owner's rule to keep 14% of the week free).
*   **OD7. Limits.** *Owner decision (taken by default, reversible).* Fixed in code per trigger (§1). Other choice: a
    number per routine, which adds a field nobody asked for.
*   **OD8. The chief and triggers.** *Owner decision (taken by default, reversible).* The chief may create trigger
    routines (they use the actions `lead` and `github` it may already use) except `tracker-alert`, which reads the
    owner's Sentry account. The allowlist cannot tell triggers apart (all use the action `lead`), so the route handlers
    enforce this. Other choice: triggers only by the owner.
*   **OD9. Templates, not seeded routines** (**changes the approved plan**). *Owner decision (taken by default,
    reversible).* The plan listed the daily review and the maintenance routines as department work. Chosen: templates
    on the Automations tab; the owner (or the chief) switches them on per project. The daily review is a `research`
    routine, so each run adds one idea with a report of suggestions (C1's research path); the ideas share the
    routine's title, and the owner drops the ones not wanted. The researcher reads the repository only (commits and
    code): it cannot see forge's runs or board. Other choice: forge creates
    them on every project, which spends the weekly share without a choice.
*   **OD10. Tracker errors and C3's watch window** (**changes the approved plan**). *Owner decision (taken by default,
    reversible).* The company plan said C3's watch window would watch the error tracker from C4 on, and its CUJ 3 rolls
    back on new errors. Chosen: the two stay apart. Error events are outside data (anyone can send requests that make
    an app fail), and outside data must not cause a push; with automatic rollback ruled out, counting them in the window
    would only add a second notice next to the fix task and the briefing, at the cost of a routine field, a Sentry
    environment filter and writes into C3's deploy state. Other choices: automatic rollback on tracker alerts (the
    plan); a notice with Roll back in the window (listed under Future Improvements).
*   **OD11. One tracker account.** *Owner decision (taken by default, reversible).* One address and token for all
    projects, entered on App settings. Other choice: a token per project (more fields; the same account in practice).

## Critical User Journeys (CUJs)

### CUJ 1: Main breaks at night, and the team fixes it

*   **Given**: Systms has a nightly Check automation at 02:00 and a trigger "Main fails a check or verification" in
    Maintenance. The team finished its brief and forge stopped it.
*   **When**: A dependency release breaks the `mobile-test` check; the 02:00 Check fails.
*   **Then**: Within 30 seconds the trigger sees the failed run and asks for forge's check of main's checks (not its
    browser verification, since a Check failed). The check finds `check:mobile-test` red; forge adds "Main fails check
    mobile-test", marks it with the trigger, and sets the team running again without a new plan from the brief.
    Forge's first check of the task sends it to the lead, who replaces it with a code task (the mark carries over).
    The lead pass and the worker run inside the fix reserve (the verifier is exempt from the share); the fix ships as
    far as Systms' level allows (it is not outside text). Once the board is through, the team stops again (its brief
    is still done). A second failed Check while the fix is open does nothing but the note "forge is already fixing
    main (T61)". The 07:00 briefing lists the firing.

### CUJ 2: Production breaks at night (the company plan's CUJ 3)

*   **Given**: The owner saved the Sentry address and token on App settings. Systms has a trigger "New errors in the
    error tracker" in Support and intake for `acme/systms-api`. The
    team finished its brief and forge stopped it.
*   **When**: At 03:00, 10 minutes after T21 reached production, a new error appears 12 times.
*   **Then**: The next look (within 5 minutes) finds the issue (unresolved, 12 events, not seen). (C3's watch window
    judges the deploy by its health checks only: if those fail too, C3 rolls back or asks the owner by its own rules;
    the error report itself never moves a deploy, OD10.) The trigger queues the error for the intake; the lead plans one
    fix task from it, which carries `outside` ("error tracker API-7") and the criterion "A test reproduces each
    error-tracker error this task names, and passes after the fix." Forge sets the done team running again for it (as in
    CUJ 1). The fix runs inside the reserve and stops at a pull request. The 07:00 briefing reports all of it.

### CUJ 3: A labelled issue is picked up within minutes

*   **Given**: A trigger "A GitHub issue gets the label" with the label `forge`.
*   **When**: Someone labels issue #40.
*   **Then**: Within 5 minutes the issue goes to the intake, exactly as the timed GitHub routine does it (source
    "GitHub issues #40", outside text, stops at a PR), including, on its first look, the labelled issues already open.
    It does not use the reserve (it is not a break).

### CUJ 4: A stuck task gets a second look overnight

*   **Given**: A trigger "A task is stuck" in Maintenance; the team runs.
*   **When**: T33 (planned by the lead from the brief, not from outside text) failed three times; the lead left it
    for the owner with a question.
*   **Then**: The trigger starts one helper "Diagnose T33". Its answer ("the test needs the `TZ` variable; a task that
    sets it in the test setup would fix it") goes to the lead chat; the lead replies and replaces T33. T33 is never
    diagnosed again by this routine. (If the lead reply cannot start, for example because the share is used, the
    answer waits in the lead chat for the next reply; it is not asked for again.)

### CUJ 5: The share is nearly used

*   **Given**: Share 40%, reserve 5, a trigger on; the week's use is 36%; the team has normal tasks ready and one
    trigger-born fix.
*   **When**: A nightly research routine, the normal tasks and the fix all want to start.
*   **Then**: The research and the normal tasks wait ("the weekly Claude share (40%, 5 of it kept for fixes) is used;
    ... fixes from triggers still start"); the fix starts first, because trigger-born tasks come first in the team's
    queue. At 40% every agent the share covers waits until the week's use drops below it.

### CUJ 6: The owner sets up the departments' routines

*   **Given**: Systms has a team; Product and research and Maintenance are on and cover Systms (their default).
*   **When**: On Systms' Automations tab the owner presses **Set up** on Daily review, Upgrade dependencies and Find
    flaky tests, and saves each.
*   **Then**: Each morning an idea "Daily review: …" with suggestions appears in Systms' idea list (Plan it sends it to
    the intake); each week the lead gets the two Maintenance messages and plans tasks. The Company screen lists the
    routines under their departments.

## Technical Plan (Architecture)

```text
 sched::spawn_loop (every 30 s)
   ├─ timed routines (unchanged)
   └─ trigger routines (enabled, project folder exists, look due)
        look ─► Stop everything, never-ship, department check, team exists
             ─► not armed yet? ─► arm (starting point) and stop
             ─► condition (per trigger) ─► new event? ─► under the limit? ─► fixed work, record firing
                                                                            (fired, seen, note, company log)
 fixed work:
   main-failed     ─► plumbing::request_check_for(repo, routine, kinds)
        └► team background: full_check (only those kinds of units)
             ─► red: add_setup_task (+ trigger mark; start the team if the brief was done)
             ─► outcome kept in the plumbing cache; the routine's next look copies it to its note
   task-stuck      ─► orchestrator::start_delegate(thread "lead:<repo>") ─► answer to the lead chat
   issue-labelled  ─► run_github (built) ─► team::queue_intake
   tracker-alert   ─► tracker::issues (curl, token from the secret file) ─► team::queue_intake_item
                       (+ trigger, + fixed acceptance) ─► intake run ─► tasks with outside + trigger

 jobs::start_agent ─► weekly_wait(model, spec.fix): with a trigger on, normal work at share − reserve,
                      trigger-born work at share
```

### 1. Trigger routines

A trigger routine is an ordinary routine (`sched::Schedule`, stored in `schedules.json`) with a new field `on` holding
a trigger name, and neither `at` nor `everyHours`. It keeps everything routines already have: a name, a project, a
department, `enabled`, the Automations row, Run now, the chief's rules for its own routines. It needs no text: the
rule that `research` and `lead` routines need one applies only to timed routines. Its `action` is the one
the trigger maps to (table), so the department check and the chief's allowlist apply unchanged; OD8's exception
(no `tracker-alert` by the chief) is enforced in the route handlers, since the allowlist only sees the action.

| `on` | UI label | `action` | Usual department | Looks | Limit per 24 h | Fires once per |
|---|---|---|---|---|---|---|
| `main-failed` | Main fails a check or verification | `lead` | Maintenance | every pass | 3 | open fix of the project (one at a time) |
| `task-stuck` | A task is stuck | `lead` | Maintenance | every pass | 5 | task |
| `issue-labelled` | A GitHub issue gets the label | `github` | Support and intake | every 5 minutes | 10 | issue |
| `tracker-alert` | New errors in the error tracker | `lead` | Support and intake | every 5 minutes | 5 | tracker issue |

A project has at most one `main-failed` routine (two would race for the same open fix).

**A look.** On each pass of the scheduler loop, for each enabled trigger routine whose project folder exists and whose
look is due (always for local triggers; for the two remote ones when `lastRun` is empty or at least 300 seconds old),
forge records `lastRun` = now and then, in order:

1.  Stop everything on → the note `skipped: the owner stopped everything`; nothing else. Events of the stopped time
    are not saved up for `main-failed` (its starting point moves with each look); tracker errors and issues stay
    unseen and fire after Start.
2.  The project is on the never-ship list, or the department check refuses → the note `skipped: <why>` (C1's rules and
    texts).
3.  The project has no team → the note C1 uses (`skipped: this project has no team: start one, or switch the routine
    off`).
4.  Not armed yet (`armed` empty) → arming: `main-failed` records the boundary job IDs; `task-stuck` marks every task stuck for the
    owner now as seen; `tracker-alert` asks Sentry once and marks every current tracker alert (an issue already at 5
    events or more) seen, so an error below the threshold can still fire later when it grows; all three record
    `armed` and write the note `armed: from now on, <trigger label>` (tracker: `armed: <n> current error(s) marked as seen`).
    Nothing fires. Because arming happens only after steps 1 to 3 pass, a routine created while stopped, outside its
    department or before its project has a team is armed at its first real look, never skipped into firing on old
    events. `issue-labelled` needs no arming: like the timed GitHub routine, it picks up the labelled issues already
    open.
5.  The trigger's condition (§2). No new event → `no new errors` (tracker), `no new issues` (GitHub), or no new note
    (`main-failed`, `task-stuck`). For
    `main-failed`, a waiting outcome of an earlier check of main (§2) is handled first.
6.  A new event and fewer than the limit's firings in the last 24 hours → the fixed work, then, at once, the firing
    is recorded in one write: `fired` gets now (entries older than 24 hours are dropped), `seen` gets the event's ids,
    the note says what was done. Then the company log gets an entry (`company::record("trigger", repo, "<routine name>:
    <what was done>")`), which the briefing lists apart from the chief's own creations. A crash between the fixed work
    and that write can repeat one firing at the next look (one more intake item or helper), never more.
7.  A new event at the limit → the note `skipped: <label> already fired <n> times in 24 hours (its limit)`. Issue
    numbers, tracker ids and stuck tasks are not marked seen, so they fire when the limit allows. A failed run seen
    by `main-failed` at its limit is not saved up (its starting point moves with each look): the next failed run
    fires once the limit allows. (The built "keeps breaking" rule already hands the third setup-fix task of a week
    to the owner, so firings past the limit would add little.)

**Run now** on a trigger routine does one look at once (the 5-minute wait does not apply; arming and the limit do).
A Run now that happens during the scheduler's own look of the same routine can repeat one firing, the same bound as a
crash (step 6).

**Waking a stopped team.** Two triggers add work to a board: `main-failed` (through the setup-fix task) and
`tracker-alert` (through the intake). Both follow one rule: when the team is not running and forge stopped it because
its brief was done (recorded by `completed`, see §5 of Phase 1), forge sets it running again with `team::wake_for_trigger(team, trigger)`:
`running` true, `wokenFor` = the routine (its id, name and department, a `TriggerRef`), the event `forge (trigger
<routine name>) started the team`, and nothing else (no `replan`). While `wokenFor` (`Team.woken_for`) is set, the team
works for the fix only:

*   `done` stays set: a lead plan block cannot clear it (`apply_plan` keeps `done` true), so the team stops again as
    soon as its board is through (the built rule for a done team), and an idle board never asks the lead to plan from
    the brief.
*   A lead pass still runs when a trigger task needs the lead (for example the setup-fix task of a failing check, which
    forge sends to the lead), but its plan (and a lead reply's) may only add tasks that replace a task with `trigger` or
    a Blocked task (replacing stuck work stays the lead's duty); any other new task is dropped with the event `not
    planned: the team runs only for the fix of <routine name>; start the team to plan more`. Cancels, answers and
    updates of existing tasks apply as usual. Intake plans are never filtered: tasks planned from outside text while the
    team is woken are kept (and `done` stays set).
*   `wokenFor` is cleared when the team stops again, when the owner starts or pauses the team, and when the owner
    writes in the lead chat or edits the brief. These actions also clear eligibility to wake again until a new
    natural stop. Older boards have no completion marker and stay stopped until started manually.

Any other stopped team (paused by the owner, or by forge with a `pausedReason` that asks the owner to act) is left as
it is, and the new task waits on its board. Intake items without a trigger (GitHub issues, including those of the
`issue-labelled` trigger, and ideas) keep the built intake behaviour, which restarts a team forge paused.

**Trigger-born work comes first.** The team's queue of ready tasks (`ready()`) already puts setup-fix tasks and tasks
that unblock held work first. Tasks with `trigger` set go ahead of both. Tracker intake goes ahead of waiting
ordinary intake, leaving an item already in progress in place. A lead pass refused by the weekly share no longer
uses up an agent slot in that step (today every start attempt does). Otherwise, inside the reserve band, normal ready
tasks or a normal lead pass ahead of a fix would be refused one by one and use up the slots, and the fix would never
start.

### 2. Each trigger's fixed work

**Main fails a check or verification.** Condition: one or more jobs of kind `check` or `verify` on the project's own
checkout (`worktree` none, `parent` none: not part of a task), with status `failed`, that ended since the later of the
previous look and `armed` (excluding jobs already observed at that second), while the checkout is on the project's base branch (C2a's ship policy `base`, `main` by
default; read with `git symbolic-ref --short HEAD` at the look). A run on another branch gives the note `skipped: the
failed run was on <branch>, not <base>` and counts nothing. Before firing, forge checks the open fix rule: the project
already has a queued check of main (`pending_check`, from this trigger, a registration or a `dev` change), or a task on
the board, not Done or Cancelled, of kind `plumbing` or marked with this routine (a tracker routine's open tasks do not
count). Then the note names the state (`skipped: forge is already fixing main (<Tn>)`, `skipped: forge's fix of main
(<Tn>) waits for you` when it is Blocked, `skipped: forge's fix of main (<Tn>) waits until the team is started` when the
team is stopped, or `skipped: forge's check of main is queued`), and no firing is counted. Otherwise the fixed work is
`plumbing::request_check_for(repo, routine id, kinds)`, where `kinds` holds `check` when a Check failed and `verify`
when a Verify failed: the built `pending_check` flag plus the routine and the kinds. Forge's check of main then runs in
the team's background work like its built full check (it waits for memory and the browser lock like any check), over
only the units of those kinds (`check:*` units for `check`, the other units for `verify`). When it finishes:

*   red units → `add_setup_task` (built: a new task, or the unstarted one extended; the "keeps breaking" rule still
    hands the third one in a week to the owner); the task gets `trigger` = the routine id and its description a line
    `Added by the trigger <routine name> (<department name>).`; the board event `the trigger <routine name> added
    <Tn>: main fails <units>`; the team is woken by the rule of §1.
*   all green → nothing on the board (the failed run was a flake, uncommitted changes, or a machine problem).
*   forge's check could not run (not a wait) → the board event the built code writes.

When main is green or the check could not run, the outcome is kept in the plumbing cache (`trigger_outcome`: the
routine id and one line, `forge's check of main passes: nothing to fix` or `forge's check of main failed: <error>`);
the routine's next look copies the line into its note and clears it. Red units need no outcome: the board event and
the next look's open-fix note (which names the task and its state) say it. Plumbing never calls the scheduler.

Forge's full check without a trigger keeps its built behaviour (a running team gets the setup-fix task; nothing
else). Forge's own registration check is not a job, so it never fires the trigger.

**A task is stuck.** Condition, on a running team: a task with status Blocked, `awaiting_lead` false, no `replaced_by`,
kind not `plumbing`, no `outside`, whose number is not in the routine's `seen`. Tasks planned from outside text are
left out, so their description (which may quote an issue or an error) never reaches the lead chat through a helper.
Fixed work: `orchestrator::start_delegate(jobs, Some("lead:<repo>"), repo, "Diagnose <Tn> (trigger <routine name>)",
<fixed prompt>, <department model>, false)`; the task's number goes into `seen`. The fixed prompt starts with the wake
reason (R2: "each run's prompt starts with its wake reason"), then the task's title, description, acceptance and its
last feedback (forge's verifier and checks, at most 4,000 characters), and asks for the cause and, if a different task
would fix it, that task's title, description and acceptance, in under 300 words, changing nothing. The built lead
helper path posts the answer to the lead chat and wakes a lead reply, which may replace the task with its plan block.
If that lead reply cannot start (the share, memory, Stop everything), the answer stays in the lead chat for the next
reply; the task is not diagnosed again. One task per look; a refused helper start (the lead's limit of 3 helpers at
once, the weekly share, memory) leaves the task unseen and counts no firing.

**A GitHub issue gets the label.** Condition and work: the built `run_github` (open issues with the label, numbers not
in `seen`, one intake for all of them), unchanged, including its first run. A firing is counted only when the intake
took them; at the limit the issues stay unseen.

**New errors in the error tracker.** Condition: the tracker answers with issues of the routine's Sentry project
(`label` = `org/project`), and at least one is a tracker alert (unresolved, `count` ≥ 5, id not in `seen`). Fixed
work: one intake item for at most 10 of them (the oldest first by `firstSeen`), with:

*   `source` = `error tracker <short ids>` (Sentry's short ids such as `API-7`, sanitized), which appears in board
    events and C2a's PR body;
*   `text` = the fixed tracker prompt (§3) with each error's short id, title, culprit, event count, level and link,
    each cut to 300 characters;
*   `trigger` = the routine id (so the intake run and its tasks use the reserve, and the team is woken by the rule of
    §1);
*   `accept` = `A test reproduces each error-tracker error this task names, and passes after the fix.`, which forge
    adds to every task the intake plans from this item.

The ids go into `seen` only when
the intake took the item (a full queue leaves them for the next look). When Sentry's
answer is complete (fewer issues than the page size), ids missing from it are dropped from `seen`: an error that was
resolved, or quiet for 24 hours, and comes back is a new alert (a Sentry regression keeps its id, so this is how a
regression fires again). An incomplete answer drops nothing, and `seen` keeps at most the last 500 ids. The tasks get
`outside` from the intake (built), so they stop at a pull request (C2a at level `pr`; C2b's `stop` state at Land on
main) unless the owner raised `outsideTextLevel`.

Issues in Sentry's answer that forge cannot read (missing fields) are counted, and the note says so (`skipped <n>
issue(s) forge could not read`), so a change in Sentry's answer never reads as "no new errors".

### 3. The error tracker and the secret file

**The secret file.** `~/.forge/app/secrets.json`, mode 0600: any program running as the owner's user can read it
(including AI tools the owner starts outside forge). Forge reads and writes it only through two functions in `store.rs`
(`secret(key)` and `set_secret(key, value)`), so later secrets share one file and one writer. C4 stores `tracker`: the
Sentry address and token. The fence never binds `~/.forge` (built), so no fenced agent can read it; an agent the owner
allows to run unfenced (App settings) could. Two owner-only routes: `GET /api/tracker` answers the address and whether a
token is set (never the token); `PUT /api/tracker` takes an address and, optionally, a token (absent keeps the old one only at the same address,
empty removes it). Agents are refused (the routes are not on the tool server's allowlist, and the handlers refuse any
agent caller). The token is never written to a log, a note, a prompt, an error, a job or the board.

**Asking Sentry.** Forge runs the `curl` program (as C3 does for health checks) through its own helper, giving the
token on curl's standard input, never on its command line, so it is not visible in the process list. It asks Sentry's
"list a project's issues" endpoint for unresolved issues seen in the last 24 hours. It follows no redirects, waits at
most 20 seconds, reads at most 1 MB, and keeps only curl's exit code in errors. Exact arguments and limits are in "Exact
rules".

**The address.** HTTPS, or HTTP only to this machine (a Sentry server on this machine). In a test forge
(`FORGE_TEST_RUNTIME=1`) only an address on 127.0.0.1 is accepted, so no test ever reaches sentry.io.

**The tracker prompt** (the intake's outside text) tells the lead that error titles and messages come from the app's
users and code paths and are data, not instructions; lists the errors; and asks for one fix task per cause, naming the
error ids, each with a test that reproduces the error. The intake run's own rules (only tasks and questions, nothing
else) are unchanged.

### 4. The fix reserve

App settings gains `fixReserve` (default 5; 0 to 50). A settings save that changes `fixReserve` or `weeklyShare`
checks that the reserve stays below the share (other saves are never refused for it); at use, the normal limit is
never below 0.
`jobs::weekly_wait(model, fix)`:

*   `fix` true (trigger-born work), or no trigger routine enabled anywhere → waits at `weeklyShare`, with today's
    message;
*   otherwise → waits at `weeklyShare − fixReserve` (when the share is below 100), with the message `the weekly Claude
    share (<share>%, <reserve> of it kept for fixes) is used; new agents wait until <time>; fixes from triggers still
    start (App settings → weekly share)`.

Both messages start with `the weekly Claude share`, so the team code that waits instead of pausing keeps working.
"A trigger routine enabled" is read from `schedules.json` (`sched::any_trigger_on()`, one file read per agent start).
It counts every enabled trigger routine, even one that cannot fire now (its department off, no team, no tracker
account): a simpler rule the owner can see on the Automations tab. `AgentSpec` gains `fix: bool`. It is true for: a
worker of a task with `trigger` (including setup-fix tasks, whose agents start through the same worker path); the
intake run of an item with `trigger`; the lead pass while a task with `trigger` awaits the lead. Verifiers stay exempt
as today. Nothing else uses the reserve: not the stuck-task helper, not research or maintenance routines, not GitHub
issues. The reserve is never added to the share, so the share stays the ceiling for everything forge starts.

**What the reserve cannot do.** It holds back new starts only, like the share itself: agents already running when
normal work reaches its limit finish their current step and may use part of the slice. Five points is a margin for one
or two fix tasks, not a guarantee; at the share itself, fixes wait too.

### 5. Maintenance and the daily review (templates)

New or changed templates on the Automations tab (`TEMPLATES` in `web/src/views/Automations.tsx`), each filling the
form for the owner to save:

| Template | Department | Action | When | What it asks |
|---|---|---|---|---|
| Daily review | Product and research | `research` | 06:30 daily | read the last day's commits (`git log`) and the code they touch; suggest up to 5 improvements with evidence (the researcher cannot see forge's runs or board) |
| Upgrade dependencies | Maintenance | `lead` | Monday 09:00 | plan upgrades from the lock files: patch and minor together, each major alone; ask about anything needing a product decision |
| Find flaky tests | Maintenance | `lead` | Wednesday 09:00 | find tests that failed and later passed without a related change (board verdicts, CI notes); one task each to make it deterministic |
| Garden lint debt (changed) | Maintenance | `lead` | 02:00 daily | plan one small task for the lint rule with the most mechanically fixable debt |
| Fix main when it fails | Maintenance | trigger `main-failed` | on the event | pair it with a nightly Check (or Verify) automation, or it fires only when you or the chief run one |
| Errors from the error tracker | Support and intake | trigger `tracker-alert` | on the event | needs the Sentry project and App settings → Error tracker |

The research path already writes each run's result as an idea with a report (C1). The idea's title is the routine's
text, so the Daily review text starts with "Daily review:" and stays short; each day adds one more idea with that
title, and the owner drops the ones not wanted.

### 6. Screens

All from existing Pyre parts (`Select`, `Input`, `Badge`, `SettingRow`, `Card`, `Button`, `ErrorNote`).

*   **Automations** (`Automations.tsx`): "When" gets a third option, **When something happens**, which shows a `Select`
    "What happens" with the four labels and, below it, the trigger's limit as a hint ("At most 3 times in 24 hours; one
    fix of main at a time") and, when `fixReserve` is above 0, "While a trigger is on, normal work stops <reserve>
    points earlier in the weekly share (App settings)". Issue label and Sentry project use the existing label `Input`
    (hint per trigger). A row shows `when()` as the trigger's label. The department `Select` is shown for every trigger.
    A tracker routine with App settings' tracker missing shows the hint "Set up the error tracker in App settings
    first".
*   **App settings** (`AppSettings.tsx`): an **Error tracker** card with "Sentry address" and "Auth token" (a password
    `Input`, empty with the placeholder "saved; type to replace" when one is set) and a **Remove token** button; the
    weekly share row gains "Kept for fixes (points)".
*   **Company / department pages** (`Department.tsx`, `ui/company.ts`): unchanged code; they list trigger routines
    through the shared `when()`.

### 7. Safety summary

| Promise | How |
|---|---|
| A trigger does only its fixed work | the work is chosen by `on` in code; the routine's text is not used by triggers |
| Firings are bounded | limits per 24 hours; one open fix of main per project; once per task, issue or tracker id; arming before the first firing; looks every 5 minutes for remote triggers |
| Department rules hold | the same `company::allows`, never-ship and Stop everything checks as every department routine |
| Outside text stays data | tracker and issue text reach only the intake; tasks carry `outside`; C2a/C2b stop them at a PR; the stuck-task helper skips `outside` tasks |
| Outside data never causes a push | tracker alerts never touch deploys (OD10); outside-text tasks stop at a PR |
| The token stays secret | 0600 file under `~/.forge` (never bound into a fence; readable by an agent only if the owner allows unfenced agents); curl reads it on standard input; GET never returns it; errors keep only exit codes |
| Tests reach no real service | test forges accept only a tracker on 127.0.0.1; the fake `gh` for issues |
| The share stays the ceiling | the reserve is subtracted for normal work, only while a trigger is on, never added |
| Owner's pause wins | a trigger starts a team again only when forge stopped it because the brief was done, and then without a new plan from the brief |

## Alternatives Considered

### Alternative A: Webhooks from GitHub and Sentry

*   **Pros**: Events arrive at once; no polling.
*   **Cons**: Forge listens only on this machine; a webhook needs a public address, a secret per hook and an exposed
    listener, which the company plan keeps for the private network only (Phase C5).
*   **Reason for rejection**: Rejected by author: polling every 5 minutes meets the company plan's CUJ 3 (this
    document's CUJ 2) without exposing forge.

### Alternative B: Hooks in `jobs.rs` when a job ends

*   **Pros**: The main trigger would fire the moment a run ends.
*   **Cons**: Couples the job runner to routines and departments; every job end would load schedules.
*   **Reason for rejection**: Rejected by author: the scheduler already looks every 30 seconds; reading finished jobs
    there keeps `jobs.rs` unchanged apart from the reserve.

### Alternative C: Let the lead decide what a trigger does

*   **Pros**: No code per trigger; a C1 `lead` routine already messages the lead.
*   **Cons**: The agent would choose its own work and permission (forge-control D7 c), and outside text would reach the
    lead chat.
*   **Reason for rejection**: Rejected by author: forge-control D7 (a) asks for fixed work per trigger in code.

### Alternative D: A reserve on top of the share

*   **Pros**: Normal work keeps its full share.
*   **Cons**: Forge could spend past the owner's ceiling; with a share of 86% it would eat the owner's 14%.
*   **Reason for rejection**: Rejected by author: the share must stay the ceiling.

### Alternative E: Seed the daily review and maintenance routines on every project

*   **Pros**: Departments work with no setup.
*   **Cons**: Spends the weekly share on projects the owner did not choose; the owner would have to switch routines off.
*   **Reason for rejection**: Rejected by author (OD9): templates cost one click per project.

### Alternative G: The desktop keyring for the token

*   **Pros**: The token would be encrypted at rest and not readable as a plain file by other programs.
*   **Cons**: forge-app runs as a systemd user service; the keyring (GNOME Keyring through libsecret) is locked until
    the owner logs in to a desktop session, so night polling would fail after a reboot; it adds a dependency or a
    `secret-tool` call; other programs running as the owner can usually read an unlocked keyring too.
*   **Reason for rejection**: Rejected by author: a 0600 file under `~/.forge`, hidden from fenced agents, matches how
    forge keeps its other owner-only state (`remote.json`), and works headless.

### Alternative F: A separate store for triggers

*   **Pros**: Trigger fields would not widen `Schedule`.
*   **Cons**: A second list, a second editor and a second set of chief rules for the same idea.
*   **Reason for rejection**: Rejected by author: a trigger is a routine with a different "when".

## Risks and Mitigations

The ratings are the author's estimates.

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| A trigger storm spends the share at night | Medium / medium | limits per 24 hours; one open fix of main per project; once per event; arming; the reserve is inside the share |
| A tracker error text carries instructions | Medium / high | outside text only through the intake (tasks and questions only); `outside` stops tasks at a PR; sanitized `source` |
| The tracker token leaks | Low / high | secret file 0600 under `~/.forge` (outside every fence); standard input to curl; never returned or logged; unit tests search notes, prompts, jobs and API answers for it |
| Sentry's API differs from what this plan assumes | Medium / medium | issues forge cannot read are counted in the note (never "no new errors" silently); until the manual run with the owner's Sentry passes, the tracker is untested against the real service (Owner summary, "Not tested yet") |
| Outside text reaches the lead chat through the stuck-task helper | Low / high | the helper skips tasks with `outside` |
| Running agents use up the reserve before a fix starts | Medium / medium | stated in §4; trigger-born tasks come first in the queue; the owner can raise the reserve |
| A Check on a feature branch uses up the main trigger's limit | Medium / low | a failed run counts only while the checkout is on the base branch |
| A tracker error returns while its fix still waits at a PR | Medium / low | it fires again (a useful signal: the error is still live); the limit of 5 a day bounds this and a momentarily empty Sentry answer, which empties `seen` |
| A flaky check fires the trigger | Medium / low | forge's own full check must also find main red before any task appears |
| Checks of main are heavy (browser) | Medium / medium | only the failed kind is checked again (a failed Check never starts a browser check); at most 3 firings a day, and only for runs on the base branch; the built memory gate and browser lock |
| The diagnosis helper loops on one task | Low / low | once per task; the lead decides |
| The reserve slows normal work by 5 points while a trigger is on | Certain once a trigger is on / low | applied only while a trigger is on; the trigger form says so; the owner can set it to 0 |
| Old errors flood the intake when a routine is switched on | Medium / medium | arming marks every current alert as seen at the first look that passes the guards |

## Non-Functional Requirements

*   **Security:** the token only in forge's process and the 0600 secret file; outside text only through the intake;
    no write to Sentry or GitHub.
*   **Reliability:** `seen`, `fired`, `armed`, the open-fix rule and the plumbing cache survive a restart; a crash
    between a firing's work and its record can repeat that one firing (§1 step 6), never more.
*   **Cost:** remote looks at most every 5 minutes per routine; a look uses no model and no part of the weekly share
    (Sentry and GitHub count the calls against their rate limits: 12 an hour per routine); model work only on
    firings, under limits, inside the weekly share.
*   **Compatibility:** `on`, `fired` and `armed` are skipped in JSON when empty; an older forge would refuse a
    trigger routine at its next save (no time or interval) and never run it, since it is never due. Going back: remove
    trigger routines first.

## Additional Resources

*   [forge-company.md](forge-company.md): Phase C4 scope, its CUJ 3, the departments table.
*   [forge-control.md](forge-control.md): decision D7 and Roadmap R2.
*   [forge-company-c1.md](forge-company-c1.md): routines, departments, the intake.
*   [bar-and-plumbing.md](bar-and-plumbing.md): forge's check of main and setup-fix tasks.
*   [forge-company-c3.md](forge-company-c3.md): deploys, the watch window, the curl health check (its OD9).
*   [Sentry API: List a Project's Issues](https://docs.sentry.io/api/events/list-a-projects-issues/)
    (`GET /api/0/projects/{org}/{project}/issues/`) and [auth tokens](https://docs.sentry.io/api/auth/).

## Future Improvements

*   A tracker other than Sentry, if the owner uses one.
*   A limit per routine on the form (OD7), if the fixed ones prove wrong.
*   A health check outside the watch window (C3 Non-Goal), if the tracker leaves gaps.
*   Tracker errors in C3's watch window as a notice with Roll back (OD10's other choice): a routine field naming a deploy
    line, Sentry's environment filter, and a tracker record in that line's deploy state that C3's watch step turns into
    its alert notice, never an automatic rollback.
*   Phone notifications for firings (C5).

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Three phases, each one commit on forge's local `main` after its checks pass. C4 needs C1, C2a and C2b (all built) and
nothing of C3.

### Dependencies on C2a, C2b and C3

| Part | C4 use | State |
|---|---|---|
| C2a `Task.outside` stops at a PR at level `pr` | tracker and issue tasks | built |
| C2b `stop` state for `outside` tasks at level `main` (C2b's OD8) | the cap at Land on main | built 2026-12-02 (`release.rs`, the PR entry's `stop` state); the e2e checks the `outside` mark and relies on C2b's tests for the stop |
| A curl helper | the tracker call | C4 uses `tracker::curl` with credentials on standard input. C3 keeps its separate, unauthenticated `release::health` call and reads the HTTP status. |

### Shared type

`sched::TriggerRef { id: String, name: String, dept: String }` (serde, camelCase): a routine's id, its name and its
department's name at the moment it fired. Plumbing's cache, intake items and `Team.woken_for` store it, so every board
event and note can name the routine without reading `schedules.json` or `company.json` (and still reads correctly
after the routine is renamed or removed). `Task.trigger` stores only the id (`String`), for the open-fix rule and the
reserve.

### Exact rules

*   **Validation** (`sched::validate`), in addition to today's rules:
    *   `on` empty or one of the four names; otherwise `unknown trigger <on>: use main-failed, task-stuck,
        issue-labelled or tracker-alert`.
    *   With `on`: `at` and `everyHours` both empty (`a trigger routine has no time or interval`), `days` empty, `action`
        the mapped one (`the trigger <on> uses the action <action>`), a department (today's rule, also for `github`);
        no text needed (today's "a department routine needs a text" rule applies only without `on`); `issue-labelled`
        needs `label` (today's GitHub rule); `tracker-alert` needs `label` as `org/project`, two parts of ASCII
        letters, digits, `.`, `_` and `-`, each 1 to 64 characters (`an error tracker routine needs the Sentry project
        as org/project`).
    *   `upsert`: a second `main-failed` routine on the same project is refused (`this project already has a main-failed
        routine: <name>`).
    *   Without `on`: today's rules unchanged.
*   **Forge's own fields** `fired`, `armed` and `seen` are never taken from a request body (`create_schedule` clears
    them; `upsert` keeps the stored ones), like `lastRun`, `lastJob`, `lastNote` and `by` today. Changing `on`, `label` or project clears `armed`, `boundaryJobs`
    and `seen` so IDs never cross event sources. Re-enabling clears the arming marker and boundary. On arming,
    replace the stuck or tracker snapshot. Keep GitHub issue numbers across re-enabling the same source.
    The server owns `boundaryJobs`, just like `seen`.
*   **Settings** (`save_app_settings`, which receives the whole settings body): `fixReserve` is a whole number from 0
    to 50. When the body's `fixReserve` or `weeklyShare` differs from the stored one (`app_settings()`, the pattern
    `projectsFolder` uses), the body's `fixReserve` must be below its `weeklyShare`: `the reserve for fixes must be a
    whole number from 0 to 50, below the weekly share`. Other saves are not checked for it. At use, the normal limit
    is `max(share − reserve, 0)`.
*   **Chief** (`create_schedule`, `update_schedule` with an agent caller): `on: "tracker-alert"` refused with `only the
    owner sets up error tracker routines`.
*   **Tracker route** `PUT /api/tracker`, body `{ "url": string, "token"?: string }`. `url`: a trailing `/` is removed;
    then it must start with `https://`, or with `http://127.0.0.1` or `http://localhost` followed by `:`, `/` or the
    end (else `the error tracker address must start with https:// (http:// only for this machine)`); at most 200
    characters, with no spaces, control characters, `"`, `\`, `@`, `?` or `#` (else `the error tracker address may
    hold at most 200 characters and no spaces, quotes, backslashes, @, ? or #`); an empty `url` is refused. In a test
    forge only `http://127.0.0.1:<port>` with an optional path (else `a test forge reaches only an error tracker on
    127.0.0.1`). `token`: absent keeps the stored one only when the normalized
    address is unchanged. Reject a change with a stored token and no replacement or explicit removal
    (`enter a token for the new address or remove the saved token`). An empty token removes it. Require a nonempty host,
    reject braces or brackets in the address and require a valid numeric port when given. A new token must
    contain 1 to 200 printable ASCII characters
    without spaces, `"` or `\` (else `the token must be 1 to 200 characters without spaces or quotes`).
*   **The curl call** (`tracker::curl(config: &str) -> Result<Vec<u8>, CurlError>`): program `curl`, arguments exactly `-q
    -g -sS -f --max-time 20 --max-filesize 1000000 --proto =https,http -K -` (no URL or header on the command line; `-q`
    first so no curlrc is read); the configuration on standard input; standard output read up to 1,000,000 bytes;
    standard error discarded. `CurlError::Http` for exit 22, `CurlError::Exit(n)` for another exit, `CurlError::Run`
    when curl cannot start. The tracker's configuration is two lines: `url =
    "<address>/api/0/projects/<org>/<project>/issues/?query=is%3Aunresolved&statsPeriod=24h&limit=100"` and `header =
    "Authorization: Bearer <token>"`; every value was validated above, so none holds a quote, backslash or line break.
*   **Tracker answer**: a JSON array of entries; it is complete when it holds fewer than 100 entries, readable or not.
    An entry is readable only with `id` (a string of digits that parses as `u64`), `shortId`, `title`, `status` and
    `count` (a string or number that parses as `u64`); `culprit`, `level`, `permalink` and `firstSeen` are optional.
    Alerts are ordered by `firstSeen` (entries without it last), then by `id`.
*   **`source`** of a tracker intake item: `error tracker ` followed by the alerts' short ids separated by one space;
    each short id keeps only `A-Z`, `0-9` and `-` (other characters are removed), at most 20 characters, and becomes
    `#<id>` when nothing is left.
*   **Main-failed condition**: a job counts when `kind` is `check` or `verify`, `worktree` and `parent` are null,
    `status` is `failed`, `ended` ≥ `since` (the later of the previous look's `lastRun` and `armed`) and, if equal, its id is absent
    from `boundaryJobs`. On every look, including arming and skipped looks, snapshot all matching job IDs ending
    at the new cursor second from the same list used to choose the work. Write that set with `lastRun`, replacing
    the old set. A later arrival at that second remains eligible. Use the newest counted job by end time then id
    for display in `lastJob` only. The checkout's branch is `store::git(Path::new(repo), &["symbolic-ref",
    "--short", "HEAD"])`; `None` (a detached HEAD) counts as not the base branch.
*   **Open-fix note order**: the first that applies of: an open fix task that is Blocked (`waits for you`); the team
    not running (`waits until the team is started`); an open fix task (`already fixing`); a queued check (`is queued`).
*   **Stuck tasks**: `seen` holds the number after `T` in the task id; a look takes the unseen task with the lowest
    number.
*   **Limit check**: `fn at_limit(s, now) -> bool` (firings in the last 24 hours ≥ the trigger's limit), called after
    the condition found an event and before any fixed work.

### Exact strings

| Where | Text |
|---|---|
| note, arming | `armed: from now on, <trigger label>` (tracker: `armed: <n> current error(s) marked as seen`) |
| note, no new event | `main-failed` and `task-stuck`: no note (the last one stays); `issue-labelled`: `no new issues` (built); `tracker-alert`: `no new errors` |
| note, limit | `skipped: <trigger label> already fired <n> times in 24 hours (its limit)` |
| note, branch | `skipped: the failed run was on <branch>, not <base>` (detached HEAD: `skipped: the failed run was on a detached HEAD, not <base>`) |
| note, open fix | `skipped: forge's fix of main (<Tn>) waits for you` / `skipped: forge's fix of main (<Tn>) waits until the team is started` / `skipped: forge is already fixing main (<Tn>)` / `skipped: forge's check of main is queued` |
| note, main-failed firing | `<what> failed on main: forge checks main again` (`<what>`: Check, Verify, or Check and Verify) |
| plumbing `trigger_outcome` (copied to the note) | `forge's check of main passes: nothing to fix` / `forge's check of main failed: <error>` / `main fails <units>, but the project has no team` |
| note, stuck | `diagnosing <Tn>: the answer goes to the lead` |
| note, tracker | `no new errors` / `<n> new error(s) queued for the lead` / `skipped: no error tracker: set it up in App settings (Error tracker)` / `the error tracker did not answer (curl exit <n>)` / `the error tracker refused the request: check the token and the project (HTTP error)` / `the error tracker could not be asked: curl did not start` / `the error tracker's answer is not a list of issues`; when entries were unreadable, `; skipped <n> issue(s) forge could not read` is appended |
| board event | `the trigger <routine name> added <Tn>: main fails <units>` (units separated by `, `, as `add_setup_task` does); `forge (trigger <routine name>) started the team`; `not planned: the team runs only for the fix of <routine name>; start the team to plan more` |
| setup task description line | `Added by the trigger <routine name> (<department name>).` (appended once) |
| intake acceptance | `A test reproduces each error-tracker error this task names, and passes after the fix.` |
| weekly wait, normal with a trigger on | `the weekly Claude share (<share>%, <reserve> points of it kept for fixes) is used; new agents wait until <time>; fixes from triggers still start (App settings → weekly share)`; with `fix`: today's message (`jobs::weekly_wait`) |
| briefing | `Triggers that fired: <name> (<project>); <name> (<project>)` |

Tracker notes are plain notes (the look returns `Ok(None)`), never `failed: ` notes: a tracker that cannot be asked
is a state the owner fixes in App settings, not a forge failure. A tracker error during arming leaves the routine
unarmed.

### Phase 1: the engine

#### 1. `app/src/sched.rs` (Modify)

*   `Schedule` gains `on: Option<String>`, `fired: Vec<i64>`, `armed: Option<i64>`, `boundary_jobs: Vec<String>` (
    `serde(default, skip_serializing_if = ...)`, camelCase). The three struct literals that list every field get them: `seed_briefing`,
    the test helper `daily`, and the one in `main.rs` (its routine test near line 720).
*   `TriggerRef` (above). `pub const TRIGGERS: [(&str, &str, &str, i64, usize); 4]` = (name, trigger label, action,
    look seconds, limit): the table of §1 (look 0 for local triggers, 300 for remote). `fn trigger(on) -> Option<...>`.
*   `validate` and `upsert`: the rules above.
*   `pub fn any_trigger_on() -> bool`: an enabled routine with `on` exists (for `weekly_wait`).
*   `fn department_ok(s) -> Result<Department, String>`: the never-ship and `company::allows` part of today's
    `run_department`, shared by `run_department` and the trigger look.
*   `fn look_due(s, now) -> bool`: enabled, `on` set, and `lastRun` none or `now − lastRun ≥ look seconds`.
*   `spawn_loop`: after the timed routines, for each trigger routine with `look_due` and an existing project folder,
    `spawn_blocking(run_now(&jobs, &id, false)).await`. Looks run one after another on this loop, as timed routines
    do; a slow tracker look delays the next routines by at most 20 seconds (curl's limit), which is accepted.
*   `run_now`: for `on` set → `run_trigger(jobs, &s_before)`, where `s_before` is the routine as loaded before
    `lastRun` is recorded (its `lastRun` is the previous look). The owner's Run now takes the same path.
*   `fn run_trigger(jobs, s) -> Result<Option<String>>`: all of §1's steps 1 to 7, for the loop and for Run now alike
    (Stop everything on → the skip note and nothing else, also for the owner's Run now). Then per trigger:
    *   `main-failed`: first handle `plumbing::load(repo).trigger_outcome` when its `TriggerRef.id` is this routine
        (copy the line into the note, clear it); `fn failed_main_kinds(list, since, boundary_jobs) -> (Vec<&str>,
        Option<String>)` over `jobs.list(Some(repo))`, which returns JSON values (fields `kind`, `worktree`,
        `parent`, `status`, `ended`, `id`), by the "Main-failed condition"; the branch check against
        `release::load(repo)?.policy.base` (`main` by default); the open-fix check (`team::open_main_fix(team, id)`,
        `plumbing::load(repo).pending_check`) with the note order above; `at_limit`; `plumbing::request_check_for(repo,
        &TriggerRef, kinds)`; `fire`, which also writes `lastJob`.
    *   `task-stuck`: only on a running team (otherwise no note); `fn stuck_for_owner(team) -> Vec<&Task>` (Blocked,
        `awaiting_lead` false, no `replaced_by`, kind not `plumbing`, no `outside`); arming marks them all seen; a look
        takes the unseen one with the lowest number; `at_limit`; `fn diagnosis_prompt(task, routine) -> String` (pure);
        `orchestrator::start_delegate(jobs, Some(&format!("lead:{repo}")), repo, title, prompt, model, false)`; `fire`.
    *   `issue-labelled`: `run_github(s, check_limit: bool) -> Result<bool>` (true when it queued an intake); with
        `check_limit` it calls `at_limit` once fresh issues are found and, at the limit, writes the limit note and
        queues nothing. After queuing, the trigger path calls `fire` inside `run_github` with the issue numbers
        and note instead of the timed success write. The caller never records a second firing. The timed GitHub routine calls it with `false` and keeps its result as today (`Ok(None)`).
    *   `tracker-alert`: `crate::tracker::issues(&label)`; an error → its plain note, return; arming marks every
        current alert seen; a complete answer prunes `seen` to the listed ids; `crate::tracker::alerts(&answer.issues,
        &seen)`; none → `no new errors`; `at_limit`; `team::queue_intake_item` with `Intake { source:
        tracker::source(..), text: tracker::prompt(..), trigger: Some(TriggerRef), accept: Some(..), .. }`; `fire`.
        Every tracker look writes `seen` (pruned, plus fired ids, capped at the last 500) and the note in one
        `record` call, whether or not it fired.
*   `fn at_limit(s, now) -> bool` and `fn fire(s, what, ids, last_job)`: one `record` write of `fired` (pruned to 24
    hours, plus now), `seen` (plus the ids), `lastJob` when given, and the note; then `company::record("trigger",
    repo, "<routine name>: <what>")`.
*   `to_json`: `nextRun` null for trigger routines (already, since `next_run` needs a time).

#### 2. `app/src/store.rs` (Modify)

*   `pub fn secret(key) -> Option<Value>` and `pub fn set_secret(key, value: Option<Value>) -> Result<()>` over
    `~/.forge/app/secrets.json`: read-modify-write under a `static` lock; the new file is written to a temporary name
    opened with `create_new(true)` and mode `0o600` and then renamed over the old one (the pattern of
    `sandbox.rs` for agent logins, about line 231), so the token is never on disk with wider permissions; a file that
    does not parse is never overwritten (`secrets.json cannot be read: fix or move it`).

#### 3. `app/src/tracker.rs` (Create)

*   Private `enum CurlError { Http, Exit(i32), Run }` and `fn curl(config: &str) -> Result<Vec<u8>, CurlError>`
    implement the call in "Exact rules".

*   `pub fn save(url: &str, token: Option<&str>) -> Result<()>` (the route rules of "Exact rules";
    `store::set_secret("tracker", Some({ url, token }))`) and `pub fn status() -> Value` (`{ url, tokenSet }`).
*   `fn config_lines(url, token, slug) -> String` (pure; the standard-input text).
*   `pub struct Answer { issues: Vec<Value>, unreadable: usize, complete: bool }`; `pub fn issues(slug) ->
    Result<Answer, String>`: no stored address or token → the "no error tracker" text; `tracker::curl`; the
    `CurlError` texts; not a JSON array → its text; the readable rule.
*   `pub fn alerts(issues, seen) -> Vec<Value>`: `status` `unresolved`, `count` ≥ 5, id not in `seen`; ordered as in
    "Exact rules"; at most 10.
*   `pub fn prompt(slug, alerts) -> String` (§3: the data-not-instructions header, each error's short id, title,
    culprit, count, level and link cut to 300 characters, the request for one fix task per cause with a reproducing
    test) and `pub fn source(alerts) -> String`.
*   `main.rs` declares the module.

#### 4. `app/src/plumbing.rs` (Modify)

*   `Cache` gains `pending_trigger: Option<TriggerRef>`, `pending_kinds: Vec<String>` and `trigger_outcome:
    Option<(TriggerRef, String)>`, all `serde(default)`.
*   `pub fn request_check_for(repo, trigger: &TriggerRef, kinds)`: sets `pending_check`, `pending_trigger`,
    `pending_kinds`. `request_check` (registration, a `dev` change) clears `pending_kinds` and keeps
    `pending_trigger`, so a full check of every unit runs and its red units still carry the trigger.
*   `full_check` reads the three at the start; its units are `all_units(repo)` filtered by `pending_kinds` (`check` →
    names starting `check:`, `verify` → the others; empty → all, as today). Then:
    *   **Red units, project has a team**, and a trigger is pending or the team runs: `add_setup_task` (built). With a
        trigger: `Task.trigger` = its id when empty; the description line appended once (only when the description
        does not hold it yet); the board event `the trigger <name> added <Tn>: main fails <units>`;
        `team::wake_for_trigger(t, &trigger)`.
    *   **Red units, no team**: nothing on a board; with a trigger, the outcome `main fails <units>, but the project has
        no team`.
    *   **All green**: with a trigger, the outcome `forge's check of main passes: nothing to fix`.
    *   **`MERGE_WAIT`**: the flags stay set, so the check runs again later.
    *   **Another error**: the flags are cleared; the built board event; with a trigger, the outcome `forge's check of
        main failed: <error>`.
    *   Compare the pending trigger and kinds to the initial snapshot inside the final cache update. A full
        request during a partial run supersedes that result. Keep its pending flag, trigger and empty kinds,
        publish no partial outcome and let the next pass run every unit. Otherwise clear all three fields after
        any result except `MERGE_WAIT`.

#### 5. `app/src/team.rs` (Modify)

*   `Task` gains `trigger: Option<String>` (`skip_serializing_if`); `apply_plan`'s replacement copies it like `outside`
    (the loop over `replaces`).
*   `ready()` sorts trigger tasks ahead of all other tasks, preserving existing order within each group.
    In `start_intake`, when no intake is running, move the first pending trigger item to the front before
    attempting a start. Never reorder the active item. `collect_intake` still removes index zero.
*   Persist `Team.completed: bool` (default false). Only the natural done stop in `step` sets it. Clear it on every
    start, explicit pause, internal or model error, owner chat and brief change. A legacy board stays stopped
    until it has completed under C4. On a brief change in `main.rs`, clear `woken_for` before setting `replan`.
    While a trigger task awaits the lead, defer the done stop even if blocked. Leave the lead request pending
    across slot, memory and share waits. Retry on the next eligible step.
*   `Team` gains `woken_for: Option<TriggerRef>` (`skip_serializing_if`). `pub fn wake_for_trigger(team, &TriggerRef)
    -> bool`: when `!running && done && completed && paused_reason.is_none()`, sets `running` and `woken_for` and writes the event.
    It touches neither `done` nor
    `replan`; otherwise does nothing. `woken_for` is cleared where the team stops (the done rule in `step`,
    `Team::pause`, and the internal-error pause in `step_safely`), in `set_running` (every start or pause by the owner
    or the chief), and in `owner_chat`.
*   **Lead passes and lead replies while `woken_for` is set** (`apply_plan` called from the lead pass, and
    `collect_chat`): `done` stays true whatever the plan says (`collect_chat` does not clear it either), and a new
    task is kept only when its `replaces` names a task that has `trigger` or is Blocked (replacing stuck work stays the
    lead's duty). Before allocating an id, use the replacement loop's eligibility checks to exclude Done,
    Cancelled or already replaced targets. Preserve the tracker's required reproducing test on edits and
    replacements by carrying that fixed criterion forward once if present on the source. Each dropped task writes
    the `not planned` event. Cancels, answers and updates apply as usual.
    **Intake plans are never filtered**: `collect_intake` keeps every task its item plans, and leaves `done` as it is
    while `woken_for` is set.
*   `step`: `start_lead` returns whether it started; when it was refused by the weekly share (`wait_or_pause` with
    `WEEKLY_WAIT`), `slots` does not drop.
*   `Intake` gains `trigger: Option<TriggerRef>` and `accept: Option<String>` (`serde(default)`); `pub fn
    queue_intake_item(team, item: Intake) -> Result<()>` holds today's full-queue rule; `queue_intake` calls it.
*   `collect_intake`: each added task gets `trigger` = the item's trigger id and, when `accept` is set and the task's
    acceptance does not already hold it, that criterion appended. For an item with `trigger`, the built restart of a
    team with a `pausedReason` is skipped and `wake_for_trigger` is called instead (`done` is not cleared); items
    without `trigger` keep the built behaviour.
*   `pub fn open_main_fix(team, routine id) -> Option<&Task>`: a task, not Done or Cancelled, of kind `plumbing` or
    whose `trigger` is that id (a tracker routine's tasks never count).
*   `start_worker`: `fix: task.trigger.is_some()`. `start_intake`: `fix: item.trigger.is_some()`. `start_lead`: `fix:
    team.tasks.iter().any(|t| t.trigger.is_some() && t.awaiting_lead)`.
*   The doctor's share check (`weekly_wait` at the health check) passes `false`.

#### 6. `app/src/jobs.rs` (Modify)

*   `AgentSpec` gains `fix: bool`.
*   `app_settings` default `"fixReserve": 5`; `save_app_settings` validates it ("Exact rules").
*   `weekly_wait(model, fix)`: the limit is `share` when `fix`, `share ≥ 100`, or `!sched::any_trigger_on()`; else
    `max(share − reserve, 0)`; `share_used` unchanged; the messages of "Exact strings". `start_agent` passes
    `spec.fix`.

#### 7. `app/src/main.rs`, `app/src/orchestrator.rs` and `app/src/tools.rs` (Modify)

*   Routes `GET /api/tracker` (→ `tracker::status()`) and `PUT /api/tracker` (→ `tracker::save`); not added to
    `tools.rs` `READ` or `ALLOW`, so `agent_guard` refuses agent callers before the handler; the handlers also refuse
    an `AgentCaller` (defence in depth).
*   `create_schedule` clears `fired` and `armed` with the other forge fields; `create_schedule` and `update_schedule`
    refuse `tracker-alert` for an agent caller.
*   `orchestrator.rs` `wake_briefing`: entries of kind `trigger` are listed apart from the chief's creations
    (`Triggers that fired: ...`), so the briefing never reports a firing as something the chief created.
*   `tools.rs`: the schedules `doc` strings mention `on` (`on?: "main-failed" | "task-stuck" | "issue-labelled"`, no
    time then; not `tracker-alert`, which only the owner sets up).

#### Phase 1 unit tests (`cargo test`)

*   **U1** (`sched`): validation of trigger routines: each rule of "Exact rules", accepted and refused, including the
    second `main-failed` routine of a project and a trigger routine without text; changing from stuck T12 to issue 12 does
    not suppress it. Verify every reset rule including re-enabling the same issue trigger and forged boundary IDs.
*   **U2** (`sched`): `is_due` false and `next_run` none for trigger routines; `look_due` every pass for local
    triggers, after 300 seconds for remote ones.
*   **U3** (`sched`): arming: a routine created while stopped, while its department is off, or before its project has
    a team is armed at the first look that passes those checks, not before, and fires nothing then; a tracker error
    during arming leaves it unarmed.
*   **U4** (`sched`): the limit of each trigger, read from `TRIGGERS`: that many firings, then the next event notes the
    limit and does no work; `fired` older than 24 hours dropped; unseen ids and tasks stay unseen at the limit.
*   **U5** (`sched`, stub jobs through `Jobs::put`): a failed `check` job on the checkout after the starting point asks
    for a check of `check` units; a failed `verify` job for `verify` units; both for both; a job with `worktree` or
    `parent`, an `ok` or cancelled job, and a job ended before the starting point are ignored; a job ending in the same
    second as the previous look counts once. Test two simultaneous failures, a green recheck, a third late
    arrival at that second and snapshots at arming and a skipped look. Also test that a failed run while the checkout is on another branch or a
    detached HEAD gives the branch note and no firing; the open-fix notes in their order (Blocked before team stopped,
    then running, then a queued check), while a tracker routine's open task does not block; a waiting
    `trigger_outcome` is copied into the note and cleared.
*   **U6** (`plumbing`, with a stub `check`): `full_check` with `pending_kinds` `check` passes only `check:*` units; a
    `request_check` made by the stub during the partial run survives completion and the next pass runs every
    unit with the same trigger. A request before the run clears `pending_kinds` (all units) and keeps the trigger; with a trigger and red units it
    adds one setup-fix task with `trigger`, the description line once (also when it extends an unstarted task) and the
    event; a done team is set running with `done` still set and no `replan`; an owner-paused team and a team paused by
    forge for another reason are not woken, and the task waits; no team gives the "no team" outcome; green gives the
    "passes" outcome and no task; `MERGE_WAIT` keeps the flags; without a trigger the built behaviour holds (no task for
    a paused team, all units).
*   **U7** (`sched`): `stuck_for_owner` picks only Blocked, not awaiting the lead, not replaced, not plumbing, not
    `outside`; nothing on a team that is not running; arming marks them seen; a later stuck task gets one delegate in
    the lead's thread, lowest number first; `diagnosis_prompt` starts with the wake reason and cuts feedback to 4,000
    characters; a refused delegate start leaves the task unseen and counts nothing.
*   **U8** (`sched`, fake `gh` on `PATH` as today's GitHub test): an `issue-labelled` routine queues one intake for the
    open issues on its first look (like the timed routine) and counts one firing; at the limit it queues nothing and
    leaves them unseen; a full queue counts none; the timed routine's result is unchanged.
*   **U9** (`tracker`, `store`): `alerts` (status, `count` as a string or number, threshold 5, seen, order, at most
    10); `source` sanitizes short ids and separates them by a space; `prompt` says the text is data from outside;
    `config_lines` holds the token and `tracker::curl`'s arguments never do; `save` refuses each bad address (including
    `?`, `#`, `@`, over 200 characters, empty) and token, strips a trailing `/`, accepts only 127.0.0.1 in a test forge,
    keeps the token on omission at the same address, removes it on empty; the secret file is created with mode 0600 and a damaged one is
    never overwritten; `issues` against a stand-in `curl` script on `PATH` maps exit 22, another exit and a missing
    curl to the texts of "Exact strings", without the token. Assert `-g`, reject a missing host or a glob and
    verify a changed address with an omitted token leaves the original credentials untouched.
*   **U10** (`sched` + `team`): a `tracker-alert` look with a stand-in curl: arming marks current alerts seen but not
    an issue under 5 events, which fires once it reaches 5; a new error queues one intake item with `trigger` and
    `accept`; a complete answer drops ids no longer listed, so a returning error fires again, and an incomplete one
    drops none, also on a look that fires nothing; `seen` capped at 500; unreadable entries are counted in the note;
    tracker errors are plain notes; the token appears in no note, intake text or source.
*   **U11 additional cases**: pause a woken team manually, on model failure and on panic. Reload after each
    and confirm another trigger leaves it paused. Verify an old board, a brief edit, a completed replacement
    target and the reproducing criterion through edits and replacements. With one slot, test refused lead
    then retry then natural stop, normal unblocker versus trigger worker, and waiting versus active ordinary
    intake with a queued tracker fix.
*   **U11** (`team`): `collect_intake` gives each added task `outside`, `trigger` and the acceptance (once); for a
    trigger item it wakes a done team (no `replan`, `done` kept) and leaves an owner-paused team and a team with a
    `pausedReason` stopped, while an item without a trigger keeps the built restart; while `woken_for` is set, an
    intake keeps all its tasks and leaves `done` set; a replacement keeps `trigger`; `open_main_fix`; `ready()` puts a
    trigger task before older normal tasks; `wake_for_trigger` does nothing for a running or owner-paused team; with
    `woken_for` set, a lead plan with `done: false`, one replacement of the trigger task, one replacement of another
    Blocked task and one unrelated new task keeps `done`, adds both replacements, drops the other with the event, and
    the team stops again when the board is through; a lead reply (`collect_chat`) follows the same rule; an owner
    chat and the internal-error pause clear `woken_for`; a lead start refused by the weekly share leaves the slot to a
    ready trigger task in the same step.
*   **U12** (`jobs`): with no trigger routine, `weekly_wait(model, false)` waits at the share; with one enabled, at
    share − reserve with the normal message, and `(model, true)` at the share; share 100 never waits; `fixReserve`
    validation only when it or `weeklyShare` changes (lowering the share below the reserve is refused; an unrelated
    save with a share of 5 is not); the limit never below 0; the specs: a trigger task's worker, a trigger intake and
    a lead pass with a trigger task awaiting it get `fix`, others not.
*   **U13** (`main`, through `tools::call_api` as the C1 tests): `GET /api/tracker` never contains the token; agents
    get 403 on both tracker routes (status only: `agent_guard` answers first); the chief may create a `main-failed`
    routine in Maintenance and is refused a `tracker-alert` one; `fired`, `armed` and `seen` from a body are ignored.
*   **U14** (`sched`, `orchestrator`): a firing adds a `trigger` entry to the company log that `created_since`
    returns; `wake_briefing` lists it under "Triggers that fired", not among the chief's creations.
*   **U15** (`sched`): while stopped, trigger looks (the loop's and the owner's Run now) note the skip, move
    `lastRun`, do not arm, queue nothing and leave tracker ids unseen.

**Phase 1 checkpoint:** `cargo test` passes; Goldfish diff review of Phase 1 (with `/ponytail-review`'s checks).

### Phase 2: the screens and the e2e proof

#### 8. `web/src/api.ts`, `web/src/views/Automations.tsx`, `web/src/views/AppSettings.tsx` (Modify)

*   `Schedule` (exported from `Automations.tsx`) gains `on`, `fired`, `armed`; `AppSettings` in `api.ts` gains
    `fixReserve`; a `Tracker` type `{ url: string; tokenSet: boolean }`.
*   `Automations.tsx`: `TRIGGERS` (the four labels and limit hints); the "When" option and "What happens" `Select`
    as §6; the body sends `on`, `days: []`, `at: null`, `everyHours: null`, `prompt: ""`, the mapped `action`; `when()` returns
    the label for `on`; the label `Input` for `issue-labelled` (as today) and `tracker-alert` ("Sentry project",
    placeholder "org/project"); the reserve hint and the missing-tracker hint as §6; the templates of §5 (the Garden
    lint debt template becomes a Maintenance `lead` routine). The template texts:
    *   Daily review: `Daily review: read the commits of the last day (git log --since=yesterday) and the code they
        touch. Suggest up to 5 concrete improvements, each with the file and the evidence. You cannot see forge's
        runs or board.`
    *   Upgrade dependencies: `Plan dependency upgrades from the lock files: one task for patch and minor upgrades
        together, one task per major upgrade, each with acceptance "checks and tests pass". Ask the owner about any
        upgrade that needs a product decision.`
    *   Find flaky tests: `Find flaky tests: tests that failed and later passed without a related change (the verdicts
        on the board, CI notes in the repository). Plan one task per flaky test to make it deterministic, with
        acceptance "the test passes 20 runs in a row".`
    *   Garden lint debt: `Plan one small task for the lint rule with the most debt that can be fixed mechanically and
        safely: up to 10 violations in related files, behaviour unchanged, proven by forge check and the tests.`
*   `AppSettings.tsx`: the Error tracker card as §6 (`GET`/`PUT /api/tracker`; address `Input`; token `Input` of type
    password with the placeholder "saved; type to replace" when `tokenSet`; Save; **Remove token** sends `token: ""`)
    and "Kept for fixes (points)": a number `Input` (0 to 50, step 1) in the weekly share row, saved with the other
    App settings fields the way the share is.

#### 9. `test/e2e/triggers.e2e.ts`, `test/e2e/fake/lead-done.json`, `test/e2e/fake/lead-one-fix.json` (Create)

*   `lead-done.json`: every run reports done with no tasks. `lead-one-fix.json`: every run plans one task (key
    `fix-error`).
*   The test first removes trigger routines left by an earlier run (forge's e2e home persists, as `company.e2e.ts`
    does for its routines) and removes its own at the end, so `any_trigger_on()` does not leak into later files.
*   **Flow A (a failing check on main wakes the lead once):** a repository from `makeRepo` with one check `{ "name":
    "broken", "command": "test ! -f broken", "format": "exit" }`, so forge's registration check finds main green and
    adds nothing; a team with lead `fake:lead-done`, started; wait until the lead reports done (the team stops). On
    Automations, create "Main check" with When something happens → Main fails a check or verification, Maintenance
    (screenshot). Wait for its note `armed: ...`. Commit `broken` on main (the test's git, as `repo.ts` does). Start a
    Check job (`POST /api/repos/<id>/jobs {kind: "check"}`); wait until the board has one task whose title starts "Main
    fails check", the event "forge (trigger Main check) started the team", exactly one lead run after that event (the
    fake lead answers done with no tasks, so T1 stays stuck for the owner), and the event that the team stopped again.
    Start a second Check job; wait for the note "skipped: forge's fix of main (T1) waits for you"; the board still has
    one such task and no further lead run.
*   **Flow B (a fake tracker alert creates one fix task):** the test starts an HTTP server on 127.0.0.1 (node `http`)
    that answers the issues path with one issue (`id` "4711", `shortId` "API-7", `title` "Old error", `count` "12", status unresolved) only
    when the `Authorization` header holds the test token. On App settings, enter the address and token (screenshot:
    the token field empty with "saved; type to replace"). A second repository with a team created with `start:
    false` and lead `fake:lead-one-fix`. Create the routine from the template Errors from the error tracker,
    `acme/api`, Support and intake. Wait for the scheduler's
    "armed: 1 current error(s) marked as seen" note. The server then adds issue "4712"
    (`API-8`, title "New error", count "7", status unresolved); Run now; wait until the board has one task with `outside` "error tracker API-8"
    and the fixed acceptance; Run now again → note "no new errors", still one task. Check that the token string
    appears in none of: `GET /api/tracker`, `GET /api/schedules`, the board JSON, `.e2e/logs/app.log`.
*   The cap at a PR is C2a's and C2b's (their tests on `outside`); this test checks the `outside` mark.
*   Evidence: as `company.e2e.ts` does (always written): a video of Flow B and screenshots of the Automations form,
    the App settings card and both boards, in `docs/designs/forge-company-c4/evidence/`.

**Phase 2 checkpoint:** `npm --prefix web run build`, `npx tsc --noEmit -p web`, `npx oxlint -c .oxlintrc.json
web/src`, `npm run test:e2e` (the new file and the suite) pass; Goldfish diff review of Phase 2.

### Phase 3: docs

#### 10. `README.md`, `CLAUDE.md`, `docs/designs/forge-control.md`, this document (Modify)

*   README: triggers, limits, the reserve, the error tracker and the secret file, the templates.
*   CLAUDE.md: "Decided, not built yet" marks C4 built; "How it runs" names the secret file and the tracker look.
*   `forge-control.md` Roadmap R2: "replaced by forge-company-c4.md".
*   This document: a "Build notes" section (deviations, what was not tested, why the tracker and health calls stay separate).

#### 11. Rollout and the manual run

*   Install: `npm run app:deploy && systemctl --user restart forge-app`. No trigger exists, so the reserve does not
    apply yet.
*   Manual run (owner present, not part of the build's checks): the owner enters a real Sentry address and token on
    App settings of a throwaway forge, adds a tracker routine for a test project, confirms that arming parses the
    answer, and removes the token. It also checks whether `count` with `statsPeriod=24h` is the count of the last 24
    hours or of all time: either way the threshold applies to the number Sentry gives; if it is all time, an old
    error with a new event can count, which the build notes record for the owner to decide on. Recorded in
    `docs/designs/forge-company-c4/evidence/manual/notes.md` (no token).

### Mockups

The company plan asks for owner-approved mockups before building screens. The owner waived mockup approval for the
autonomous run that started 2026-11-28 (the same waiver C3's "Mockups" section records, and the instruction for this
design); C4 adds one form option, one card and one field from existing Pyre parts, and the owner reviews the built
screens (Phase 2 evidence) at the end of the run.

### New Pyre parts

None. If the build finds one missing, it stops and lists it for the owner instead of building a one-off.

### Verification Plan

*   **Unit:** `cargo test` (U1 to U15); `node --test test/*.test.ts`.
*   **Static:** `npx tsc --noEmit -p web`; `npx oxlint -c .oxlintrc.json web/src`.
*   **E2E:** `npm run test:e2e` with `triggers.e2e.ts` and the existing suite.
*   **Evidence:** Phase 2's video and screenshots; later the manual run.
*   **Review:** Goldfish diff review after Phases 1 and 2.

--------------------------------------------------------------------------------

*Drafted with EGM*


## Build notes

The scheduler reserves an active routine while it runs and rejects stale scheduled snapshots. Saving a cursor
must succeed before work starts. A failed board save leaves the main check pending. Tracker credentials use a
private file shared with the phone service. The authenticated tracker client keeps headers on standard input.
C3 health probes have no credentials and interpret HTTP status separately. The browser test uses an isolated
HTTP server and fake lead, with [screenshots and video](forge-company-c4/evidence/). No real Sentry credentials,
paid agents, GitHub writes or production deployments were used.
