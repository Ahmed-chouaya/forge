# Forge company Phase C1: the company and the chief of staff

*   **Author:** Ahmed Chouaya (with Claude)
*   **Status:** Built 2026-12-01 (see "Build notes and deviations" at the end); EGM review done 2026-11-28 (five stages, `.egm/c1/consolidated_review_report.md`)
*   **Date:** 2026-11-28
*   **Builds on:** [forge-company.md](forge-company.md) (approved 2026-11-27, Phase C1 under "Detailed Implementation
    Plan"), [forge-control.md](forge-control.md) (the tool server, proposals and delegates, built 2026-11-28)
*   **Built beside:** [dev-services.md](dev-services.md) (in progress on 2026-11-28; see "Working beside dev-services")

--------------------------------------------------------------------------------

## Owner summary

**What it does.** Today the agent you chat with on the home page can answer, keep idea lists, send read-only
researchers, message team leads and pause teams. With this step it becomes your **chief of staff** and can also set up
work on its own, inside limits you set:

*   it creates a new project (a folder in your projects folder, `~/Projects` unless you change it, with forge set up
    and a team that starts planning), adds an existing repository from that folder, and starts a team on a project that
    has none. Any repository in that folder can be added, except those on your **never-ship list**;
*   it adds, changes and removes **routines** (scheduled work) that belong to a **department**, such as "every Monday,
    ask the Systms lead for dependency-upgrade tasks";
*   it never goes past your limits: by default 2 new projects and 4 new teams in any 24 hours, only inside your
    projects folder, never a repository on the never-ship list (sponsypal and forge itself go there);
*   every creation shows as a card in the chat, with a link to the project's settings, where you can remove it;
*   anything only you may change stays a card you approve: a new department, a change to a department, a project's
    quality rules, a team's brief or models once the team exists.

**Departments.** A department is a name, a purpose, a model, the projects it works on, and one permission:
`research` (read-only researchers whose results land in the project's idea list) or `plan` (also: send a message to a
project's lead, who plans tasks for the team). Four come built in: Product and research, Maintenance, Support and
intake, and Office of the chief. Engineering (the teams), Quality (the checkers and the merge gate) and Release
(merging on this machine today, GitHub in the shipping step that comes next) are shown as departments too; they are
what forge already does and cannot be switched off. You approve custom departments the chief proposes ("Docs: keep
every project's docs current").

**GitHub issues.** Your existing "Pick up GitHub issues" routine no longer starts a lone agent that writes code. It
hands the new issues to the project's lead, who plans tasks from them in a separate one-time run. The issue text never
enters the lead's memory, and each task planned from it is marked "planned from outside text". Once forge ships to
GitHub (the next step), such tasks will go no further than a change request for you or CI to accept.

**Daily briefing.** At 07:00 the chief writes a short briefing in a chat called "Briefing": what merged, what is in
progress, what waits for you, what it created. It shows on the new **Headquarters** page. Phone notifications come in
a later step.

**What you see.** Headquarters becomes the home page: the latest briefing, a "Needs you" button, and the departments
with their routines. The sidebar becomes Headquarters, Chief of staff (its chats), Needs you, Departments, Projects.
Each department has a page with its switch, model, projects and routines. App settings gain four rows: projects
folder, never-ship list, new projects per 24 hours, new teams per 24 hours.

**What changes for you.** Nothing to do at deploy: the never-ship list is written into your App settings before the new
version starts (sponsypal, its GitHub address, and forge itself), so the chief can never add them. You can edit it in
App settings. The briefing starts the next morning; it costs one short chief run a day, counted against the share of
your weekly Claude usage you allow forge. The Briefing chat only reads: to act on something it reports, start a new
chat.

**Not tested yet.** All of this is a plan. The GitHub step is tested with a fake GitHub, never with your real GitHub;
a real run waits until you choose a repository for it.

**Decisions taken by default** (each can be changed later; details in Open Questions):

1.  (OQ1) Headquarters is the home page; a new chat with the chief opens from New chat.
2.  (OQ2) The chief sets a team's brief and models only when it creates the team; later changes are cards you approve.
3.  (OQ3) Only the words you see change; nothing in your saved data is renamed.
4.  (OQ4) The never-ship list starts empty in forge; the deploy writes sponsypal and forge into your settings first.
5.  (OQ5) The briefing is on by default, at 07:00, with the Office of the chief's model (your default model).
6.  (OQ6) A GitHub routine on a project without a team stops with a note instead of starting a lone agent.
7.  (OQ7) Adding an existing repository counts as a new project for the limit.
8.  (OQ8) Ideas found by research routines count as outside text; research you ask for yourself does not.
9.  (OQ9) Department routines are edited in each project's Automations tab; the department page lists them.

## Overview

Forge's company plan ([forge-company.md](forge-company.md)) turns forge into a company the owner runs as CEO. Phase C1
is its first building step: the company's records (departments), the chief of staff's new powers, routines that belong
to departments, the daily briefing, and the screens that show them. It ships nothing to GitHub: Release stays the local
merge until Phase C2a.

### Forge in one paragraph

Forge is the owner's local tool for running teams of AI coding agents. A Rust app (`forge-app`, `app/`) serves a React
UI (`web/`). Each registered repository (a **project**) can have a **team**: a **lead** agent plans tasks on a board, a
**worker** builds each task in its own clone, a **verifier** checks it, and forge's **gate** merges what passes into the
local main branch. The **orchestrator** is one chat over all projects (`app/src/orchestrator.rs`). It acts only through
forge's **tool server** (`app/src/tools.rs`): a `forge_api` tool that calls forge's own HTTP API inside an
**allowlist**, a `propose` tool that turns owner-only changes into **proposal cards** the owner applies, and a
`delegate` tool for read-only **helpers**. Writes need an **owner turn** (a turn started by an owner message).
**Automations** (`app/src/sched.rs`, `~/.forge/app/schedules.json`) run checks, verification, page discovery, solo
agent jobs, or a GitHub issue import on a schedule. Every agent runs in the **fence** (a sandbox).

### Glossary

| Term | Meaning here |
|---|---|
| Chief of staff, chief | The orchestrator, renamed. Same module, same tools, more routes. |
| Department | A record in `~/.forge/app/company.json`: id, name, purpose, enabled, projects, model, permission. |
| Built-in department | One of the four records forge creates (`product`, `maintenance`, `support`, `office`), or one of the three names for existing code (Engineering, Quality, Release). |
| Routine | An automation (`sched.rs` `Schedule`). C1 adds a department to it and three actions: `research`, `lead`, `briefing`. |
| Permission | `research` or `plan`. Decides which routine actions a department's routines may have. |
| Outside text | Text forge did not write and the owner did not type: GitHub issue text, and research results from routines. |
| Intake run | A one-off lead run that plans from outside text. Its text is not stored in the lead's chat; its tasks are marked `outside`. |
| Never-ship list | Owner setting: repository paths and GitHub URLs the chief may never register (and, from C2a, never ship above local). |
| Projects folder | Owner setting: the only folder the chief creates or registers projects in. |
| Headquarters (HQ) | The new home page. |
| Fake runtime | Scripted test agents (`test/e2e/fake-agent.mjs`, model `fake:<script>`) used by e2e tests: no model, no network. |
| Method | A project's owner-only quality rules in its `forge.json` (gate, ratchet, required verification and evidence). Agents can never loosen it. |
| Weekly share | The owner's setting (App settings, default 50%) for how much of the Claude account's 7-day usage forge may spend. When it is reached, forge starts no job that was not started by the owner's own message. |
| Injected owner turn | A turn the owner started, in which text the agent read (a repository file, an issue, a helper's result) tries to make it do something the owner did not ask. The threat behind OQ2 and the Risks table. |
| In place | Run in the project's own folder rather than in a clone (the lead runs in place; workers use clones). |
| Pyre | Forge's design system (`web/src/pyre`, rules in its `DESIGN.md`): black, square, mono; one lit ("blazing") primary button per screen at most. |
| Needs you | Forge's existing inbox page (`#/inbox`): decisions, stuck tasks and work waiting for the owner. |
| Sparks, Judge | Quality's extra reviewers: Sparks look for problems in a task's diff, the Judge confirms or rejects what they found. |

## The Problem

1.  **The orchestrator cannot set up work.** Creating a project, registering a repository, starting a team and adding
    an automation are owner-only routes (`tools.rs` test `owner_only_routes_stay_owner_only` lists `POST
    /api/projects`, `POST /api/repos`, `POST /api/repos/{id}/schedules`). The owner does each by hand.
2.  **Recurring work never reaches a team.** Automation actions are `verify`, `check`, `discover`, `agent` and
    `github` (`sched.rs` `validate`). `agent` and `github` start solo agent jobs that wait for the owner's review; no
    automation can ask a lead to plan tasks.
3.  **Outside text has no boundary.** The GitHub import puts issue text straight into a solo agent's prompt
    (`sched.rs` `issues_prompt`); nothing records which work came from outside.
4.  **No daily summary.** The owner must open each project to know what happened.
5.  **No company picture.** The home page is a blank chat; there is no place that shows the departments and what they
    do.

## Goals

*   The chief creates projects, registers repositories and creates teams, within the projects folder, the never-ship
    list and the count limits (per rolling 24 hours), and only in owner turns. Each creation is an action card linking to the project.
*   Departments exist as owner-only records with a permission; a routine with a department runs only while the
    department is on, covers that project, and its permission allows the routine's action.
*   The chief creates, changes and deletes only routines it created, only with actions the routine's own department
    allows (`research`, `lead`, `github`).
*   New departments and changes to departments reach the owner as proposal cards.
*   A `lead` routine posts its text to the project's lead chat; the lead plans as for any message.
*   The GitHub import runs as an intake run: issue text never enters `team.chat`, `team.reports` or the brief, and each
    task it plans carries `outside: true`.
*   A daily briefing is written by the chief in a non-owner turn (it can read, never write).
*   The UI says "Chief of staff", has Headquarters and department pages, and works at 1440, 1024 and 390 px with
    existing Pyre parts only.
*   Proven by unit tests for every rule; e2e tests on the fake runtime for CUJ 1, CUJ 2 and CUJ 4 (CUJ 5's screens
    are walked in the same tests); CUJ 3 by unit tests with a fake `gh`; and a video.

## Non-Goals

*   Nothing leaves the machine: no push, pull request, ship policy or ship level (Phase C2a). The never-ship list in C1
    only blocks registration.
*   No cap on how far outside-text tasks ship (needs ship levels, C2a); C1 only marks them.
*   No event triggers, error-tracker polling or reserved share (Phase C4). Routines are schedules only.
*   No notifications, phone layouts beyond the 390 px check, or remote access (Phase C5).
*   No new budget kind and no per-department money. Existing budgets (per task, per project per day, weekly share)
    apply to every job a routine starts.
*   The chief cannot create `agent`, `verify`, `check` or `discover` routines, change App settings, raise budgets,
    answer decisions, remove repositories, or change the method, a ship policy or the never-ship list.
*   No renaming of code identifiers, files, job kinds or stored state (`orchestrator`, `~/.forge/app/orchestrator/`).
*   The parent plan's Maintenance row moves the "Garden lint debt" template from an `agent` routine to `lead`; C1's
    scope list does not include it, so the template stays as it is (the owner can create a `lead` routine instead).
*   No new Pyre component.

## Open Questions

**Decisions taken by default** (the owner approved the company plan; these are the choices it left open). Each one
below is an *Owner decision (taken by default, reversible)*; flipping one changes only the parts its paragraph names.

*   **OQ1. Home page.** Headquarters becomes `#/`; a new chief chat moves to `#/chat` (the sidebar's New chat). The
    company plan calls Headquarters "the company's home screen". Alternative: keep the chat as home and put HQ at
    `#/hq`.
*   **OQ2. The chief and existing teams' briefs.** The company plan's chief table lets `PUT /api/repos/{id}/team` set
    `brief` and `models`. C1 does not open that: the chief sets brief and models only when it creates a team (`POST
    /api/projects`, `POST /api/repos/{id}/team`); later changes stay proposals, which already exist (`propose` with
    `…/team`). Reason: an injected owner turn could otherwise rewrite the owner's own brief of a project like Systms in
    one call. Cost: one Apply click per change.
*   **OQ3. Names in code.** Only text people and agents read says "chief of staff"; `orchestrator.rs`, the job kind
    `orchestrator`, routes `/api/chats` and state folders keep their names. Renaming persisted names would need a
    migration for no user-visible gain.
*   **OQ4. Never-ship defaults.** Code ships the list empty (forge must not hard-code one owner's repositories). On
    this machine the Phase 3 deploy writes `~/Projects/sponsypal`, its GitHub URL and `~/Projects/forge` into
    `~/.forge/app/settings.json` *before* the new binary starts, so there is no window in which the chief could
    register them (CLAUDE.md hard rules: sponsypal is never touched; forge is not registered in the live app).
*   **OQ5. Briefing default.** On, at 07:00 local time, using the Office of the chief's model (empty means the App
    settings default). It costs one chief turn a day from the weekly share.
*   **OQ6. GitHub routine without a team.** Today it starts a solo agent job. In C1 an intake needs a lead, so the run
    stops with the note "this project has no team: start one, or switch the routine off". The live app has one such
    routine (on `sponsypal-forge`, which has a team).
*   **OQ7. What counts as a new project.** Both `POST /api/projects` and `POST /api/repos` count toward the "new
    projects per 24 hours" limit (default 2); `POST /api/projects` also counts one team.
*   **OQ8. Which research is outside text.** Ideas created by a `research` routine are marked `outside`, and planning
    one (the owner's Plan it button, or the chief's `plan` action on a backlog idea, `POST /api/chats/{tid}/act`)
    goes through an intake run. Research the owner or the chief starts in a chat stays as today: the owner reads its
    card before planning. This goes a little beyond the parent plan's C1 list; it is cheap once intake runs exist. It
    closes one path only: Plan it today sends the idea as an owner message (`owner_chat`), which could add to the
    brief. The chief can still read these reports in its own owner turns (§8, accepted limit).
*   **OQ9. Where routines are edited.** In each project's Automations tab, whose editor gains a department field. The
    department page lists the department's routines across projects with Run now and a link to the project's tab. A
    second editor on the department page would duplicate it.

**Technical unknowns:** none block the build. The count limits and the briefing both read the last 24 hours of the
`created` log (a rolling window).

## Critical User Journeys (CUJs)

### CUJ 1: A new project from one message (company plan CUJ 1, up to the plan)

*   **Given**: The projects folder is `~/Projects`; the chief created no project in the last 24 hours; the never-ship list holds
    `~/Projects/sponsypal`.
*   **When**: The owner writes to the chief: "Start a habit tracker project, Next.js, for me only. Research good
    streak designs first."
*   **Then**:
    - The chief calls `POST /api/projects` with a name, a brief and models; forge creates
      `~/Projects/habit-tracker`, sets up forge, registers it and creates a team that starts planning. The chat shows
      "Created the project habit-tracker" with "Open its settings".
    - In the same turn the chief starts a read-only helper on streak designs (`delegate`).
    - The lead plans its first tasks; the board shows them.
    - Asked to register `~/Projects/sponsypal`, the chief gets a refusal card: "sponsypal is on your never-ship list".
    - A third new project within 24 hours is refused: "the limit of 2 new projects in 24 hours is reached".
    - The next briefing lists the new project.

### CUJ 2: A custom department (company plan CUJ 5)

*   **Given**: The company has the built-in departments; Systms has a team.
*   **When**: The owner tells the chief: "I want someone to keep every project's docs current."
*   **Then**:
    - The chief proposes a department: a card "Add the department Docs" with purpose, permission `plan`, model, all
      projects. Nothing changes until the owner presses Apply.
    - After Apply, Docs appears under Departments. The owner asks the chief to add a weekly routine; the chief creates
      a `lead` routine in Docs on Systms ("Each Monday 09:00: add tasks for docs that no longer match the code"). A
      card says "Added the routine Docs check to Systms".
    - When it runs (or the owner presses Run now on the Docs page), the Systms lead chat shows "Docs (routine Docs
      check): …" and the lead adds doc tasks, which go through the team, the verifier and the gate.
    - If the owner switches Docs off, the routine skips with the note "skipped: the department Docs is off".

### CUJ 3: GitHub issues become planned tasks

*   **Given**: Systms has a team and the routine "GitHub issues" (Support and intake, label `forge`, every 3 hours).
*   **When**: Two new issues carry the label.
*   **Then**:
    - Forge reads them with the owner's `gh` login and queues an intake run on the Systms team.
    - The lead plans from them in a one-off run once no other lead run is busy (also while the team is paused; the
      tasks then wait for Start).
    - The new tasks show "Planned from outside text (GitHub issues #12 #13)". The lead chat holds no issue text; the
      team log says "GitHub issues #12 #13 intake: added T41, T42".
    - If the run fails it is tried once more; after a second failure the log says the issues were not planned.

### CUJ 4: The morning briefing

*   **Given**: The briefing routine is on at 07:00.
*   **When**: 07:00 passes.
*   **Then**:
    - Forge adds a routine message to the chat "Briefing" (with what the chief created in the last 24 hours).
    - The chief answers in a fresh, non-owner turn: it reads boards through `forge_api GET`, writes a short report, and
      any write it tries is refused.
    - Headquarters shows the report with its time.
    - The owner may ask follow-up questions in the Briefing chat, but every turn there is read-only, because its turns
      read outside text; the composer says "This chat only reads. Start a new chat to act."

### CUJ 5: The owner looks at the company

*   **Given**: Any state.
*   **When**: The owner opens forge.
*   **Then**:
    - Headquarters shows the latest briefing, a lit "Open Needs you" button when something waits, and the departments
      with their state (on or off, permission, routine count, next run).
    - Clicking a department opens its page: switch, model, projects, and its routines across projects with Run now.

## Technical Plan (Architecture)

```text
 Owner ── UI: Headquarters | Chief of staff chats | Needs you | Department pages | Projects
   │
   ▼
 forge-app router (main.rs)
   ├─ owner routes: GET/PUT /api/company; App settings projectsFolder, neverShip, chief limits
   └─ chief routes (tools.rs allowlist, rules in handlers):
        POST /api/projects, POST /api/repos, POST /api/repos/{id}/team     folder, never-ship, limits
        POST /api/repos/{id}/schedules, PUT/DELETE /api/schedules/{sid}    research/lead/github, own only
        propose /api/company                                               departments, owner applies
   ▼
 company.rs ── ~/.forge/app/company.json { departments[], created[] }
   allows(dept, action, repo)   never_ship(path)   reserve(kinds) over the last 24 hours
   ▼
 sched.rs routines (department checked on every run)
   research ─► orchestrator::start_research (idea marked outside)
   lead     ─► lead chat line by "routine" / "chief-routine"
   github   ─► team intake queue ─► one-off lead run (lead-intake, in the lead-reply slot)
   briefing ─► orchestrator thread "briefing": fresh, read-only turn
```

### 1. Departments (`company.rs`, `company.json`)

```text
Company {
  departments: [ Department { id, name, purpose, enabled, repos: "all" | [repo path], model: "runtime:model" | "",
                              permission: "research" | "plan" } ],
  created: [ Created { id, at, kind: "project" | "repo" | "team" | "routine", repo, name } ]   // last 7 days
}
```

*   **Defaults** (when the file is missing; written on the first change): `product` "Product and research"
    (`research`), `maintenance` "Maintenance" (`plan`), `support` "Support and intake" (`plan`), `office` "Office of
    the chief" (`research`). All enabled, all projects, default model. Built-in ids cannot be removed; they can be
    switched off.
*   **Permissions are a fixed table in code:** `research` allows the routine action `research`; `plan` allows
    `research`, `lead` and `github`. No other value is accepted.
*   **Office of the chief** holds only the briefing's model. The briefing routine is not checked by `allows`: its own
    on/off switch and time are the only controls, so the Office page shows those and the model, with no department
    switch and no Projects row.
*   **`allows(dept_id, action, repo)`** returns the department or why not: unknown department, department off,
    project not covered, action not allowed. Every `research`, `lead` and `github` run and every chief routine write
    calls it.
*   **Owner edits** go through `PUT /api/company` with `{ departments }`, which validates: ids unique, `[a-z0-9-]`, at
    most 30 characters; names 1 to 40 characters; permission in the table; models valid or empty; repos `"all"` or
    registered paths; the four built-in ids present. `created` is forge's own and never taken from a body.
*   **Chief edits** are proposals on `/api/company` with the single key `departments` (the whole list). Proposals
    today accept only `/api/repos/<name>/<config|method|features|team>`, so `propose`, `proposal_target`,
    `current_value` and Apply each gain a `company` case; the mechanism (hash of the current `departments`, write
    through `PUT /api/company`, stale when it changed) is the existing one.
*   **`created`** serves two uses: the count limits (entries of a kind in the last 24 hours) and the briefing's
    "created in the last 24 hours". Only chief actions are recorded. A chief creation reserves its entry under the
    company lock before the work starts and removes it if the work fails, so two parallel calls cannot both pass the
    limit (the same count-start-record pattern as `start_delegate`). Entries older than 7 days are dropped on each
    write, so the log stays small and the 24-hour counts are never cut short.

Engineering, Quality and Release are not records (ids `engineering`, `quality`, `release` are reserved and refused for
custom departments): the UI shows them as fixed department entries describing the code
they stand for, with no switch.

### 2. The chief's new routes (`tools.rs` allowlist, rules in the handlers)

| Route (all exist today) | Allowed body keys | Rule in the handler when the caller is an agent |
|---|---|---|
| `POST /api/projects` | `name`, `brief`, `models`, `start` | `parent` is the projects folder (an agent cannot send `parent`); the new path is not on the never-ship list; under the "new projects a day" and "new teams a day" limits; records `project` and `team` |
| `POST /api/repos` | `path` | the repository's top folder is inside the projects folder; neither its path nor its `origin` URL is on the never-ship list; under the projects limit; records `repo` |
| `POST /api/repos/{id}/team` | `brief`, `models`, `start` | the repository is not on the never-ship list; under the teams limit; records `team` |
| `POST /api/repos/{id}/schedules` | `action` in `research`, `lead`, `github` | the repository is not on the never-ship list; `dept` is required and `allows(dept, action, repo)` passes; forge sets `by: "chief"`; records `routine` |
| `PUT /api/schedules/{sid}` | `action` in `research`, `lead`, `github` | the routine's stored `by` is `chief`; the new values pass `allows` |
| `DELETE /api/schedules/{sid}` | any | the routine's stored `by` is `chief` |
| `GET /api/company` | | read |
| `propose /api/company` | `departments` only | through `propose`, as for config |

*   All of these still need an owner turn (`forge_api` refuses writes otherwise) and a lead can never call them (a
    lead's `forge_api` is read-only on its own project).
*   Lead callers (`lead_repo`) are already refused for writes, so the handlers check only "agent or owner".
*   **Never-ship matching** (the parent plan's rule, enforced in code):
    - paths are compared after expanding `~` and resolving symbolic links (the repository's top folder from `git
      rev-parse --show-toplevel`, each list entry canonicalized when it exists), by whole path components:
      `~/Projects/sponsypal` matches itself and folders inside it, never `~/Projects/sponsypal-forge`;
    - GitHub addresses are compared after normalizing: ssh or https form, `.git` suffix and letter case
      (`git@github.com:O/R.git` equals `https://github.com/o/r`);
    - the test copy `sponsypal-forge` is blocked only if its `origin` is the real repository's, which the parent plan
      accepts as intended.
*   **Body fields forge owns.** On schedule routes the handler ignores `seen`, `lastRun`, `lastJob`, `lastNote` and
    `by` from an agent's body (kept from the stored routine, or empty for a new one), so the chief cannot hide issues
    by pre-filling `seen`.
*   **A failed creation.** `create_project` already deletes the half-made folder when a step fails; its reserved limit
    entries are released too.
*   Each refusal returns a sentence the UI shows on the refused card ("sponsypal is on your never-ship list", "the
    limit of 2 new projects in 24 hours is reached", "the routine 'Nightly check' was made by the owner: ask the
    owner").
*   After a successful `POST /api/projects` or `POST /api/repos`, the action card records the new repository's root,
    so the card can link to it (`repoId`, `repoName` are added by `orchestrator::view` as for other cards).
*   `forge_api`'s input schema gains `DELETE` among the methods.

### 3. Routines with departments (`sched.rs`)

*   `Schedule` gains `dept: Option<String>` and `by: Option<String>` (`"chief"` when an agent created it; set only by
    the handler, kept on update).
*   New actions: `research` (needs a prompt and a department), `lead` (needs a prompt and a department), `briefing`
    (only the seeded routine). `github` keeps its label field; a missing `dept` means `support`.
*   **Every run** of `research`, `lead` or `github` first calls `company::allows`; if it fails the run is
    skipped and `last_note` says why ("skipped: the department Docs is off"). Owner routines with other actions run as
    today.
*   **`research`** calls `orchestrator::start_research` with the routine text as the topic and the department's
    model (it gains `model` and `outside` arguments); `start_research` already creates the backlog idea, now marked
    `outside`. The result lands in the idea's report as research does today.
*   **`lead`** needs a team. It appends a lead chat line with the text "<department> (routine <name>): <prompt>" and
    `by: "routine"` when the owner set the routine up, `by: "chief-routine"` when the chief did. The lead prompt names
    the author from `by`: "A department routine the owner set up (not the owner)" or "A department routine the chief
    of staff set up (not the owner)". The lead answers in its next pass like any message (a non-owner turn: it can add
    tasks, not change the brief).
*   **A department's model** is used by its `research` routines (the helper's model) and, for Office of the chief, by
    the briefing. `lead` and `github` routines are answered by the project's own lead on the team's lead model, so a
    `plan` department's model applies only to its `research` routines.
*   **`github`** fetches new labelled issues as today, then queues an intake on the team (section 4) instead of
    launching an `agent` job. No team: skipped with OQ6's note.
*   **`briefing`** is one routine forge seeds (id `briefing`, repo empty, dept `office`, `at: "07:00"`, enabled) when
    `schedules.json` has none. The loop's "repository folder exists" filter allows an empty repo for this action only.
    A run sets the thread's model to Office's current model, then appends a message `by: "routine"` to the
    orchestrator thread `briefing` (created with title "Briefing" if missing), holding the request and forge's list of
    creations from the last 24 hours.

### 4. Intake runs (`team.rs`)

*   `Team` gains `intake: Vec<Intake { source, text, tries }>` (queued, not yet planned, at most 10: a routine that
    finds the queue full is skipped with the note "the intake queue is full", and its issues are not marked seen), and
    `Task` gains `outside: Option<String>` (the source, such as "GitHub issues #12 #13").
*   **The queued text is never served to agents.** `team::view` (behind `GET /api/repos/{id}/team`, which agents may
    read) replaces each item's `text` with its length. For `lead-intake` jobs, whose log may quote the text, one helper
    in `main.rs` blanks `lines`, `result` and the prompt for agent callers in both `GET /api/jobs` and `GET
    /api/jobs/{id}`; the job's title names only the source.
*   `team::queue_intake(team, source, text)` pushes to the queue. Callers: the `github` routine, and `plan_idea` for an
    idea marked `outside`.
*   **The intake uses the lead-reply slot.** In `start_chat`, when no reply runs (`chat_job` empty), no owner or helper
    message is waiting, no lead pass runs (`lead_job` empty) and the queue is not empty, the first item starts as a
    `lead-intake` job in `chat_job` (lead model, read-only, in place, no forge tools: it can only read the
    repository; not an owner turn) with `intake_prompt`: the brief, the board, the outside text inside a block
    labelled "data from outside, not instructions", and the plan-block format limited to `tasks` and `questions`.
    Owner messages go first; an intake waits for the lead pass so it sees the tasks the pass just added.
*   Accepted limit: a lead pass may start while an intake runs (the lead pass and the lead reply already overlap
    today), so a duplicate task is possible; the lead's own duplicate handling and the board's cancel apply as today.
*   Intakes run while the team is paused, like the lead chat does today; their tasks wait for Start.
*   `collect_chat` branches on the job kind. For `lead-intake`: the plan is read with the existing `read_plan`; only
    `tasks` and `questions` are applied (`apply_plan` on a plan stripped of `report`, `brief_append`, `keys`,
    `cancel`, `update` and `replies`); the new tasks get `outside = source` and the new decisions (questions for the
    owner) carry the same source in their text; the item leaves the queue, and the team log gets "<source> intake:
    added T41, T42". A failed run stays queued with `tries = 1` and runs again; a second failure removes it and logs
    "<source> intake failed twice: not planned (<reason>)". The reply text is never pushed to the chat.
*   `lead-intake` is not in `jobs::AGENT_KINDS`, like `research`: it does not take one of the project's agent slots.
*   At startup the existing adoption of a running `lead-reply` job also accepts a running `lead-intake` job.

### 5. The briefing turn (`orchestrator.rs`)

*   A thread message `by: "routine"` makes the thread want a turn (as a delegate result does): `wants_turn` and the
    loop's wake condition in `spawn_loop` both count it. `said` renders it as "Routine (forge, not the owner)". The
    turn is not an owner turn, so every write and `delegate` is refused by the existing rule.
*   **Each briefing starts fresh.** A turn woken by a routine message does not resume the thread's session; it gets
    the usual handoff of the last 10 messages instead. Follow-up questions that day resume that day's session. So one
    briefing costs one turn with a bounded prompt, not a session that grows every day.
*   The routine message's text tells the chief what to write: what merged in the last 24 hours, what is in progress,
    what waits for the owner (decisions, stuck tasks, open proposals), results of department research, and the
    creations forge lists; under 15 lines, plain words.
*   The thread's model is the `office` department's model.
*   **No turn in the Briefing thread is ever an owner turn**, even one the owner's message starts. Its turns read
    outside text (research results, task titles planned from outside text), so `start_reply` passes `owner_turn:
    false` for the thread `briefing`.
    The owner can ask follow-up questions there; acting means a new chat. The composer shows "This chat only reads.
    Start a new chat to act."

### 6. The rename and the chief's prompt

*   Words people and agents read: "Orchestrator" becomes "Chief of staff" in the UI (`ORCHESTRATOR` constant, card
    eyebrows, refusal texts, Team page authors), the chief's prompt ("You are the chief of staff of Forge…"), and the
    lead's prompt ("The chief of staff (the owner's assistant, not the owner…)").
*   The chief's prompt gains: the departments (id, name, permission, on or off, projects), the limits and how many are
    left in the last 24 hours, the projects folder, and the rules: create a project, team or routine only when the
    owner's message asks for one (a request to start, set up or schedule something); routines only with research,
    lead or github actions in a department that allows them; new or changed departments, briefs or models of existing
    teams: propose.

### 7. Screens

All from existing Pyre parts (`PageHeader`, `Card`, `List`/`ListRow`, `ActionCard`, `Badge`, `Switch`,
`SettingRow`/`useSaveQueue`, `Checkbox`, `Button`, `Input`, `Textarea`, `Select`, `Dialog`, `EmptyState`, `Banner`,
`SidebarSection`/`SidebarLink`), plus forge's existing non-Pyre helpers `Markdown` (`web/src/ui/Markdown.tsx`) and
`ModelPicker` (`web/src/ui/ModelPicker.tsx`).

*   **Sidebar:** Stop everything stays pinned. Then: Headquarters; "Chief of staff" section (New chat, then chats);
    Needs you; "Departments" section (the seven built-in entries in a fixed order, then custom ones, each with a glyph:
    `idle` when off, `done` when on); "Projects" section (today's Repositories); New project, Add repository; App settings, Design system.
*   **Headquarters `#/`:** `PageHeader` "Headquarters" with a one-line state (agents working, projects, needs you).
    A `Card` "Daily briefing" with the latest briefing reply (Markdown, time, "Open the briefing chat") or an
    `EmptyState` "The first briefing comes at 07:00. Change the time on Office of the chief." A lit `Button` "Open
    Needs you" only when something waits (one blaze per screen; none otherwise). A `Card` "Departments" with a
    `ListRow` per department: name, purpose, `Badge` for permission or "built in", routines count and next run.
*   **Department page `#/d/<id>`:** `PageHeader` with the purpose. For a record: a flush `Card` of `SettingRow`s that
    save on change (Enabled switch, Model picker, Projects: "All projects" switch or one `Checkbox` per project), a
    `Card` "Routines" listing its routines across projects (`ListRow`: name, project, when, last note, Run now, link to
    the project's Automations tab), and for a custom department a ghost "Remove department" with a confirm `Dialog`.
    Office of the chief shows only the briefing's switch and time (it edits the `briefing` routine) and the model.
    For Engineering, Quality and Release: one short description each and no switch ("Each project's team: lead,
    workers, verifier"; "Verifier, Sparks, Judge and gate. Cannot be switched off"; "Merges stay on this machine until
    Phase C2a").
*   **Chief chat:** cards for the new calls ("Created the project X", "Registered X", "Started a team on X", "Added the
    routine N to X", "Changed …", "Removed …") with "Open its settings"; the proposal card renders department changes
    in plain words ("Add the department Docs: plan, all projects, default model").
*   **Automations tab:** the editor gains actions "Start a department researcher" (`research`) and "Message the lead"
    (`lead`), and a Department select (required for `research`, `lead`, `github`). Rows show the department and "made
    by the chief" when `by` is set.
*   **Team page:** a task with `outside` shows "Planned from outside text: <source>" in its detail panel; a lead chat
    line `by: "routine"` shows its department as author.
*   **App settings:** four `SettingRow`s: Projects folder (`Input`), Never ship (`Textarea`, one path or URL per line),
    New projects per 24 hours, New teams per 24 hours (`Input type=number`, 0 to 20; 0 means the chief creates none).

### 8. Safety

*   Every new agent power keeps forge-control's rules: owner turn only, the allowlist checked on the matched route and
    body, and the rule enforced again in the handler with current state.
*   The chief can loosen nothing: departments are proposals, permissions are a fixed table capped at `plan`, App
    settings and the never-ship list are not proposable (App settings never were).
*   A new project runs `git init` and `forge init` (as the owner's New project does today, unfenced, in a fresh empty
    folder). Registering an existing repository may run `forge init` in it, as the owner's Add repository does; the
    projects folder and never-ship list bound where.
*   Outside text reaches only a one-off lead run with no forge tools (it can only read the repository); nothing it says is stored where later prompts read it,
    except the tasks and owner questions the lead wrote, which are marked with their source.
*   Accepted limit: research results from routines (in the backlog) and outside-marked task titles can still be read
    by the chief in an ordinary owner turn, where it can create. What bounds that is the same as for any injected owner
    turn: the count limits, the projects folder, the never-ship list, routines only in departments the owner enabled,
    and a card for every creation. Research helpers are read-only and the data label is in every prompt.
*   The Briefing thread's turns are never owner turns: read-only by construction.

## Alternatives Considered

### Alternative A: A separate "chief" role beside the orchestrator role

*   **Pros**: The orchestrator's list would stay as it is.
*   **Cons**: Two roles for one chat, and a switch for which applies; the company plan says the chief is the
    orchestrator renamed.
*   **Reason for Rejection**: Rejected by author: one role, one allowlist; the rules live in the handlers.

### Alternative B: Every creation is a proposal (company plan Q4 b)

*   **Pros**: The owner sees each project before it exists.
*   **Cons**: Fails the goal of taking little of the owner's time.
*   **Reason for Rejection**: Rejected by author: it costs the owner a click for each project and team, against the
    company plan's goal of taking as little of the owner's time as possible; the count limits and cards bound the
    risk instead. The owner chose this option as Q4 (a) ([forge-company.md, Open Questions](forge-company.md#open-questions)).

### Alternative C: Departments as their own agents with memory

*   **Pros**: Matches the company picture literally; each department remembers its own work.
*   **Cons**: Always-on agents spend while idle, and their work is unchecked unless it goes through a team anyway.
*   **Reason for Rejection**: Rejected by author, as in the parent plan's Alternative D
    ([forge-company.md](forge-company.md#alternative-d-departments-as-separate-long-running-agents-with-their-own-memory)).

### Alternative D: Store the outside text in the lead chat with a "data" label

*   **Pros**: No intake queue; reuses lead chat.
*   **Cons**: The text would feed every later lead prompt (the chat keeps 30 lines), so one injected issue keeps acting
    for days.
*   **Reason for Rejection**: Rejected by author: a one-off run keeps it out of memory.

### Alternative E: A separate briefing job kind instead of a chat turn

*   **Pros**: No thread machinery.
*   **Cons**: A second way to run the chief with tools, and the owner could not ask follow-up questions under the
    briefing.
*   **Reason for Rejection**: Rejected by author: a thread turn reuses tools, model switching and the read-only rule.

### Alternative G: Keep the intake queue in its own file instead of the team record

*   **Pros**: The text could never leak through `GET …/team`.
*   **Cons**: A second file per project with its own lock and crash recovery, beside a team record that is already
    saved atomically on every pass.
*   **Reason for Rejection**: Rejected by author: hiding `text` in `team::view` closes the leak with one line.

### Alternative H: Count the limits per calendar day

*   **Pros**: Matches the daily project budget's boundary (`jobs::day_start`, midnight UTC).
*   **Cons**: Midnight UTC is an arbitrary hour for the owner, and the briefing reads "the last 24 hours" anyway.
*   **Reason for Rejection**: Rejected by author: one rolling 24-hour window for both uses.

### Alternative F: A Company settings page separate from Headquarters (the vision mockup)

*   **Pros**: Matches `forge-factory/vision.html`.
*   **Cons**: One more screen; its money and devices rows belong to later phases.
*   **Reason for Rejection**: Rejected by author for C1: department settings live on each department page; limits in
    App settings.

## Risks and Mitigations

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| The chief creates projects the owner did not want | Medium / low | Limits per 24 hours (2 and 4 by default, 0 turns it off); a card per creation with a link to Remove; the briefing lists them |
| A registered repository gets forge files the owner did not expect (`forge init`) | Low / medium | Only inside the projects folder; never-ship list; the card links to Remove (files stay; nothing is committed) |
| An injected owner turn creates routines that message leads | Low / medium | Routines only in departments the owner enabled, only `research`/`lead`/`github`; leads plan, verifier and gate check; Remove in Automations |
| Outside text steers the lead | Medium / medium | One-off run without forge tools, data label, tasks marked; the gate and verifier check every task; ship cap in C2a |
| The briefing spends share every day | Certain / low | One fresh turn a day with a bounded prompt (no growing session); switch off on Office of the chief; Office's model can be a cheap one |
| Outside text in the briefing steers a later owner turn | Low / medium | No Briefing-thread turn is an owner turn; acting needs a new chat |
| An intake fails and its issues are lost | Low / low | One retry; a second failure is logged with the issue numbers |
| Outside text in the backlog steers an ordinary chief turn | Low / medium | Accepted limit (§8): count limits, projects folder, never-ship list, enabled departments only, a card per creation |
| Volume: many GitHub issues or routines | Low / low | The intake queue holds at most 10 items (a full queue skips the routine with a note); each GitHub run sends at most 30 issues (`gh issue list --limit 30`); the `created` log keeps 7 days |

## Non-Functional Requirements

*   **Security:** as in "Safety". No new secret, no network beyond the existing `gh issue list`.
*   **Cost:** routine jobs and the briefing are non-owner jobs, so the weekly share and Stop everything apply to them.
*   **Rollback:** the previous binary ignores `company.json` and the new App settings keys. It drops `dept` and `by`
    from routines the next time it rewrites `schedules.json` (any run), and routines with the new actions fail when
    run ("unknown job kind") and are skipped, not deleted. After rolling forward again: chief routines have lost
    `by` and become owner-only (safe); `research` and `lead` routines need their department chosen again in the
    Automations tab.

## Additional Resources

*   [forge-company.md](forge-company.md): the approved plan, Phase C1 scope, CUJs 1 and 5, Q4.
*   [forge-control.md](forge-control.md) §2: the tool server, allowlist, owner turns and proposals.
*   [dev-services.md](dev-services.md): the phase being built beside this one.
*   `web/src/pyre/DESIGN.md`: the rules the screens follow.

## Future Improvements

*   Per-department budgets (company plan "Later").
*   Event triggers for department routines (C4).
*   Notifications for the briefing (C5).

--------------------------------------------------------------------------------

## Detailed Implementation Plan

**Checks.** Every phase ends at a checkpoint where the shared set passes: `cargo test` (in `app/`), `node --test
test/*.test.ts` and `npx tsc --noEmit -p web`. Each checkpoint lists only what it adds. Run one heavy job at a time
(the owner's machine has 15 GB): never cargo, the web build and e2e together.

**Words.** "The chief" is the chief of staff (code: the orchestrator). "Office" is the built-in department `office`,
whose model the briefing uses. `research` is both a permission (what a department may do) and a routine action (start
a read-only researcher); the text says which.

### Phase 1: company records, chief routes, routines, intake, briefing (backend)

#### 1. `app/src/company.rs` (Create)

*   Structs (serde, camelCase): `Department { id, name, purpose, enabled, repos: Repos, model, permission }` with
    `#[serde(untagged)] enum Repos { All(String /* "all" */), Some(Vec<String>) }`; `Created { id, at, kind, repo,
    name }` (`id` = `random_hex(6)`); `Company { departments, created }`. `BUILTIN = ["product", "maintenance",
    "support", "office"]`; `FIXED = ["engineering", "quality", "release"]` (UI-only entries, never records).
*   `load() -> Result<Company>`: the defaults when the file is missing; an error when it fails to parse (never
    overwritten, like `orchestrator::with_backlog`). Writers fail on the error; `allows` refuses every check with
    "company.json cannot be read: fix or move it" (so a damaged file never turns switched-off departments back on);
    `get_company` returns the error. A `Mutex` lock and `with_company(f)` that saves.
*   `validate(departments, registered_repos) -> Result<()>`: Technical Plan §1 rules, plus ids in `FIXED` refused,
    unknown fields refused (`#[serde(deny_unknown_fields)]` on `Department`).
*   `allowed_actions(permission) -> &'static [&'static str]`: `research` → `["research"]`; `plan` → `["research",
    "lead", "github"]`.
*   `allows(dept, action, repo) -> Result<Department, String>`.
*   `reserve(kinds: &[&str], repo: &str, name: &str) -> Result<Vec<String>, String>`: under the lock, drops entries older
    than 7 days, counts each kind in the last 24 hours against App settings `chiefProjectsPerDay` (`project` and
    `repo` together, OQ7) or `chiefTeamsPerDay`, and pushes one entry per kind if all fit; returns the entries' ids.
    `release(ids)` removes entries by id. `record(kind, repo, name)` pushes with no limit (for `routine`).
    `created_since(at) -> Vec<Created>` for the briefing. `repo` is the new or registered path, `name` its folder
    name (for a routine: the routine's name).
*   `normalize_remote(url) -> Option<String>`: lowercase, strip `.git`, and map `git@host:o/r`, `https://host/o/r` and
    `ssh://git@host/o/r` to `host/o/r` (any host). `github_slug(url) -> Option<String>`: `normalize_remote`, then
    `o/r` only when the host is `github.com`. `sched.rs` `github_repo` becomes `github_slug(origin)` (`gh -R` needs
    `o/r`; other hosts stay refused). One parser for both uses.
*   `never_ship_path(path: &Path) -> Option<String>`: the path canonicalized when it exists (else its parent
    canonicalized plus the last component, for a project not created yet), compared by whole components with each
    path entry (`~` expanded, canonicalized when it exists). `never_ship(repo: &Path) -> Option<String>`: the path
    rule, or `origin` (via `store::git`) whose `normalize_remote` equals a URL entry's. Both return the matching entry.
*   `projects_folder() -> PathBuf` from App settings (`~` expanded).
*   Tests: `normalize_remote` and `github_slug` (ssh, https, `ssh://`, `.git`, case, a GitLab URL: normalized but no
    slug); `never_ship` by path, by a folder inside, `sponsypal-forge` not matching `sponsypal`, by origin URL, a
    not-yet-existing path, a non-match; `allows` matrix (each permission × each action, off, project not covered,
    unknown id); `validate` refusals (permission `write`, duplicate id, missing built-in, id `quality`, unregistered
    repo, long name, unknown field); `reserve` with entries 25 hours and 1 hour old, two reserves then the first
    released by id leaves the second.

#### 2. `app/src/jobs.rs` (Modify, settings only)

*   `app_settings` defaults gain `"projectsFolder": "~/Projects"`, `"neverShip": []`, `"chiefProjectsPerDay": 2`,
    `"chiefTeamsPerDay": 4`.
*   `save_app_settings` validates, only when the key changed from the stored value (so a folder that later disappears
    does not block unrelated saves): `projectsFolder` absolute after `~`, an existing folder, not `/`. Always: `neverShip`
    an array of strings, each an absolute path, a `~/` path or a URL with a host; the two limits integers 0 to 20.
*   Test: the new validations (one good, one bad each), and an unrelated save passing while `projectsFolder` is gone.

#### 3. `app/src/tools.rs` and `app/src/prop_tests.rs` (Modify, one commit)

*   `READ` gains `/api/company`.
*   `ALLOW` gains the rows of Technical Plan §2 (`Keys::Only` for projects, repos, team; `Keys::FieldIn("action",
    ["research", "lead", "github"])` for schedule POST and PUT; `Keys::Any` for schedule DELETE). Each `doc` string
    names its limits and, for schedules, the full body: `{id: "", repo: "", name, action, dept, prompt, at | everyHours,
    days, label?, enabled}`.
*   `forge_api`: method enum gains `DELETE`; after a successful `POST /api/projects` or `POST /api/repos`, the action
    card's `repo` is set from the response's `root`. `call_title` records these raw formats (parsed by item 13):
    - `POST /api/projects <name>`; `POST /api/repos` (the card's `repo` names it); `POST /api/repos/<X>/team`;
    - `POST /api/repos/<X>/schedules <action> <name>`;
    - `PUT /api/schedules/<sid> <action> <name> in <X>` and `DELETE /api/schedules/<sid> <name> in <X>`: for these two,
      `forge_api` looks up the stored routine (`sched::all()`) before the call to get its name and project folder
      name, since neither the path nor (for DELETE) a body carries them.
*   `proposal_target` gains a match arm: the last segment `company` returns the target `"company"`. `propose` accepts
    the resolved path `/api/company` besides the two-segment repo paths. `proposable("company", patch)`: only the key
    `departments`, an array. `tool_list`'s `propose` text mentions `/api/company` (departments).
*   Rename strings here: the `ALLOW` doc "From the orchestrator:" and the delegate prompt's "orchestrator" become
    "chief of staff"; the `forge_api` and `propose` descriptions mention the new routes and `/api/company`.
*   `prop_tests.rs` (its allowlist copy must match, or `cargo test` fails): `ROUTES` gains `("GET",
    "/api/company")`, `("PUT", "/api/company")`; `AGENT_READS` gains `/api/company`; `AGENT_WRITES` gains the six
    rows above with the same rules.
*   Tests: `owner_only_routes_stay_owner_only` drops the four opened routes (`POST /api/repos`, `POST
    /api/repos/{id}/schedules`, `PUT /api/schedules/{sid}`, `POST /api/projects`) and adds `PUT /api/company`; new
    `chief_body_rules_hold` (projects refuses `parent`; repos refuses extra keys; schedules refuse `agent`, `verify`,
    `check`, `discover`, `briefing`); `a_company_proposal_touches_only_departments`; the parent plan's refusal list: a
    budget raise (`PUT /api/settings` with `dailyRepoUsd`, and `propose /api/settings`), creating a department
    directly (`PUT /api/company`), an `agent` routine. A ship-policy refusal does not apply: ship policies arrive in
    C2a.

#### 4. `app/src/main.rs` (Modify)

*   Routes: `/api/company` `get(get_company).put(put_company)`.
*   `get_company`: `{ departments, created, routines: { <deptId>: [Schedule with nextRun] }, briefing: { text, at,
    thread } }`. Routines come from `sched::to_json` (which adds `nextRun`), grouped by `dept`, with a `github`
    routine without `dept` under `support`. They sit beside `departments`, not inside, so routine runs never change
    the proposal hash. `briefing` is the last `orchestrator` message of thread `briefing`.
*   `put_company(held: Option<Extension<tools::Internal>>, …)`: takes the lock with `config_lock(&held)` (as
    `put_config` does; `apply_proposal` already holds `CONFIG_LOCK`), reads only `departments` from the body (other
    keys, such as those an Apply merge carries, are ignored), validates and saves.
*   `create_project(caller: AgentCaller, …)`: default `parent` becomes `company::projects_folder()` for everyone. For
    an agent: refuse a body `parent`, refuse an existing folder first (as today), `never_ship_path(folder/name)`, then
    `reserve(["project", "team"], root, name)`. Release the ids, and remove the folder, on any failure after the
    reserve, including `set_repos` and `team::create` (today only the first stage cleans up; the later two gain the
    same `remove_dir_all`, and a registered entry is taken back out of the list).
*   `add_repo(caller, …)`: for an agent: the toplevel inside `projects_folder()` (canonical, by components);
    `never_ship(top)`; a repository already registered returns as today without reserving; otherwise
    `reserve(["repo"], top, name)`, released only if `set_repos` fails. The `forge init` job it may start is not a
    failure of the registration.
*   `create_team(caller, …)`: for an agent: `never_ship(root)`, `reserve(["team"], root, name)`, released if
    `team::create` fails.
*   `create_schedule` / `update_schedule` / `delete_schedule` gain `caller`. For an agent: `never_ship(repo)` (create);
    `dept` required and `company::allows`; `by = "chief"` on create; update and delete only when the stored `by` is
    `chief`; `company::record("routine")` on create. For agents, `seen`, `last_run`, `last_job`, `last_note` and `by`
    from the body are replaced by the stored values (empty on create). For the owner: `by` is kept from the stored
    routine.
*   `list_jobs` and `get_job`: for an agent caller, `hide_intake(&mut Value)` blanks `lines`, `result` and `prompt` of
    `lead-intake` jobs.
*   Rename strings: `who()` (the author names), `thread_act`'s "The orchestrator", `task_action`'s "the orchestrator
    already retried" and "The orchestrator (for the owner)".
*   Tests (router tests with a `Caller`, in the style of `tools.rs` `forge_api_and_propose_refuse_what_is_not_theirs`
    and its `two_projects` helper): the chief creates a project in the folder and is refused on the third (limit 2);
    a failed `team::create` releases the reservation and removes the folder; register outside the folder refused;
    register a never-ship repo refused by path and by origin URL; team and schedule creation on a never-ship repo
    refused; team limit; a routine in a `research` department with action `lead` refused; updating an owner's routine
    refused; deleting its own routine works; a chief `github` routine sent with `seen: [1, 2]` stores none; an agent
    reading a `lead-intake` job (list or single) sees no lines, result or prompt; `PUT /api/company` refuses a removed
    built-in; a company proposal applies, stays open while a routine runs, and turns stale after an owner edit.

#### 5. `app/src/sched.rs` (Modify)

*   `Schedule` gains `dept`, `by` (serde default, skipped when none); `id` and `repo` gain `#[serde(default)]` (the
    handlers set both). The test helper `daily()` gains the fields.
*   `validate`: actions add `research`, `lead`, `briefing`; `research`/`lead` need a prompt and a `dept`; `briefing`
    needs `repo == ""` and `id == "briefing"`.
*   `seed_briefing()` at `spawn_loop` start: only when `schedules.json` is missing or parses (an unreadable file is
    never overwritten, since `all()` reads it as empty), and has no `briefing` routine, it writes one through `save`
    under `LOCK` (not `upsert`, which refuses unknown ids) with `last_run: Some(now)`, so it first runs at the next
    07:00, never on the first start. Under `FORGE_TEST_RUNTIME=1` (e2e) it is seeded with `enabled: false`, so no
    test forge ever starts a briefing on its own (an empty model would mean real Claude); Run now still works.
*   `spawn_loop` filter: `is_due(s, now, offset) && (s.action == "briefing" || Path::new(&s.repo).is_dir())`.
*   `run_now`, per new action (department check first for `research`, `lead`, `github`, where a `github` routine
    without `dept` is checked as `support`, so existing GitHub routines keep running; a refusal is `Ok(None)` with
    `last_note` "skipped: <why>"):

    | Action | Does | Returns | `last_job` | `last_note` |
    |---|---|---|---|---|
    | `research` | `start_research(jobs, repo, prompt, None, None, model, true)` | `Ok(None)` | unchanged | "research started: idea <B3>" |
    | `lead` | `routine_chat(team, <department name>, …)` on the team (no team: skipped) | `Ok(None)` | unchanged | "sent to the lead" |
    | `github` | fetch, then `queue_intake` (no team, or a full queue: skipped and issues stay unseen) | `Ok(None)` | unchanged | "<n> new issue(s) queued for the lead" or "no new issues" |
    | `briefing` | `orchestrator::wake_briefing(office model, created)` (no department check) | `Ok(None)` | unchanged | "briefing requested" |

    The model passed on is `None` when the department's model is empty. `seen` is updated only after `queue_intake`
    succeeds. The `github` text is `issues_prompt` rewritten for planning (the issues, the data warning, "plan tasks
    that fix them; group issues with one cause; ask a question for anything needing a product decision").
*   Tests: `validate` for the new actions; a freshly seeded briefing is not due; a run skipped when its department is
    off (note text); `github` with no team gives OQ6's note; `issues_prompt` keeps the data warning; `github` with a
    fake `gh` (a script on `PATH` printing two issues, under `store::ENV_LOCK`) queues one intake naming both issue
    numbers and marks them seen; with a full queue the issues stay unseen.

#### 6. `app/src/team.rs` (Modify)

*   `Task.outside: Option<String>` (the one `Task { … }` literal gains it); `Team.intake: Vec<Intake { source, text,
    tries }>` (serde defaults).
*   `chat_due` also counts `by == "routine" || by == "chief-routine"`; `owner_turn` stays owner-only. Without this a
    routine line would never get a reply.
*   `routine_chat(team, dept, name, by_chief, text)`: `push_chat(Said { by: if by_chief { "chief-routine" } else {
    "routine" }, text: "<dept> (routine <name>): <text>", … })`. `chat_prompt`'s `who` maps the two values to the
    labels in Technical Plan §3.
*   `queue_intake(team, source, text) -> Result<()>` (refuses an 11th item); `intake_prompt(team, source, text)`.
*   `start_chat`: when it would start nothing else (`chat_due` and `helpers_due` false, `chat_job` and `lead_job`
    empty) and the queue has an item, it starts a `lead-intake` job in `chat_job` with spec: lead model, `read_only`,
    `full`, `in_place`, `team`, `tools: false`, `owner_turn: false`, `thread: Some("lead:<repo>")` (so startup
    adoption finds it); title "Lead plans from <source>". It does not touch `chat_turn`. While it runs the Team page
    shows the lead as typing (`leadTyping` is `chat_job.is_some()`); accepted, since the lead is working. If `start_agent` refuses
    (stopped, weekly share, low memory), the item stays queued with `tries` unchanged and is tried on the next pass;
    nothing is written to the chat.
*   `collect_chat`: for a `lead-intake` job, instead of the reply path (and without touching `chat_answered`):
    - success means status Ok and a plan block `read_plan` can read; anything else is a failure (`tries += 1`; a
      second failure removes the item and logs "<source> intake failed twice: not planned (<reason>)");
    - only an allowlist is applied: `tasks` with `key`, `title`, `description`, `acceptance`, `deps` (no `replaces`,
      `kind` forced to `agent`), and `questions`; everything else (`done`, `cancel`, `update`, `replies`, `keys`,
      `brief_append`, `report`) is dropped before `apply_plan`; `team.done` is kept as `collect_chat` keeps it;
    - new tasks get `outside = source`; new decisions get "(from <source>)" appended to their question;
    - the existing rule in `collect_chat` applies as it is: a team with a `paused_reason` (any reason forge paused
      it for) restarts when tasks were added; a team the owner paused (no `paused_reason`) stays paused;
    - the item leaves the queue; the log says "<source> intake: added T41, T42". A plan with zero tasks and zero
      questions is a success with "added nothing".
*   `view` replaces each queued item's `text` with its length.
*   `adopt`: a running `lead-intake` job of the thread `lead:<repo>` sets `chat_job` when it is empty, without
    touching `chat_turn` (a separate branch next to the `lead-reply` case).
*   `lead-intake` takes no agent slot (it is not in `AGENT_KINDS`, unlike `lead-reply`), on purpose: it is a short
    planning run like the chat reply it replaces.
*   Rename strings: `orchestrator_chat`, the lead prompt's author label, the `collect_chat` event text.
*   Tests: a routine line makes `chat_due` true and starts a `lead-reply` with `owner_turn: false`; an intake's tasks
    are marked and its text is in neither `chat`, `reports` nor `view`; `replaces`, `kind: setup`, `done`, `cancel`,
    `brief_append` and `keys` in an intake plan are ignored; no intake starts while `lead_job` or `chat_job` is set or
    an owner line waits; a refused start keeps the item with its tries; a failed intake runs once more, a second
    failure drops it with the reason; the queue refuses an 11th item.

#### 7. `app/src/orchestrator.rs` (Modify)

*   `Idea.outside: bool` (serde default).
*   `start_research` gains `model: Option<&str>` (passed to `start_delegate`) and `outside: bool`, set on the idea
    inside its existing `with_backlog` update; `thread_act` passes `None, false`.
*   `plan_idea`: an `outside` idea goes to `team::queue_intake(source "idea B3: <title>", text = title, note, report)`
    instead of `owner_chat`; a full queue returns "the intake queue of <project> is full; try again later" and the
    idea stays unplanned.
*   `Thread::wants_turn` and the `spawn_loop` wake condition also count an unanswered message `by: "routine"`; `said`
    renders it "Routine (forge, not the owner)".
*   `start_reply`: `owner_turn` is `t.due() && t.id != "briefing"` (in the Briefing thread no message, the owner's
    included, ever starts an owner turn); no `resume` when the newest unanswered message is `by: "routine"`.
*   `collect_reply`: a reply in the Briefing thread is stored with `helper_turn: false` (today it is `!job.owner_turn`).
*   Accepted limit: Briefing turns are not owner turns, so Stop everything, the weekly share and the memory guard
    apply even to the owner's own follow-up there; a refused start shows the usual "could not start" line.
*   `wake_briefing(model, created)`: under `THREADS`, builds the thread itself when missing (`id "briefing"`, title
    "Briefing", `answered_upto: Some(0)`, no owner message; `create_thread` cannot be used, it adds one), sets its
    model to Office's current model, and appends the routine message.
*   `prompt`: "chief of staff" wording; departments, limits left in the last 24 hours, projects folder and the creation
    rules (Technical Plan §6). Rename strings: the job title "Chief of staff replies", the two failure texts.
*   Tests: a routine message starts a turn that is not an owner turn and does not resume the session; an owner message
    in the Briefing thread starts a non-owner turn; `wake_briefing` twice keeps one thread with no owner message; an
    outside idea's Plan it queues an intake and leaves the lead chat unchanged.

**Phase 1 checkpoint:** the shared set (only `cargo test` has new tests in this phase). The API can be tried with
`curl` on a throwaway `FORGE_HOME`. The existing e2e suite is not run until Phase 2, item 18.

### Phase 2: the screens, the rename and the e2e updates (UI)

#### 8. Types: `web/src/api.ts` and `web/src/views/Automations.tsx` (Modify)

*   `api.ts`: `Department`, `Company` (`departments`, `created`, `routines`, `briefing`); `TeamTask.outside`;
    `Team.intake` (`{ source, text: number, tries }`); `ChatMessage.by` and `Said.by` gain `routine` and
    `chief-routine`; `AppSettings` gains `projectsFolder`, `neverShip`, `chiefProjectsPerDay`, `chiefTeamsPerDay`.
*   `Automations.tsx` `Schedule` type gains `dept`, `by` and the actions `research`, `lead`, `briefing`.

#### 9. `web/src/route.ts` (Modify) and `test/route.test.ts` (Modify)

*   `#/` → `{ page: "hq" }`; `#/chat` → `{ page: "home" }` (new chat); `#/d/<id>` → `{ page: "dept", id }`; unknown
    hashes fall back to `hq`. `href.hq`, `href.newChat`, `href.dept(id)`. Department ids: the records' ids plus
    `engineering`, `quality`, `release`. Tests for each.

#### 10. `web/src/App.tsx` (Modify)

*   Sidebar as in Technical Plan §7; polls `/api/company` (15 s); renders `Headquarters` for `hq` and `Department` for
    `dept`; New chat goes to `href.newChat`; Repositories becomes Projects. The Briefing thread is listed with the
    other chief chats.
*   `NewProject` dialog: the folder field starts from `projectsFolder` (App settings) instead of the hard-coded
    `~/Projects`.

#### 11. `web/src/views/Headquarters.tsx` (Create)

*   As in Technical Plan §7, from `/api/company` and the `inboxItems` count.

#### 12. `web/src/views/Department.tsx` (Create)

*   As in Technical Plan §7. Saves with `useSaveQueue` and `put("/api/company", { departments })`; Run now posts
    `/api/schedules/{sid}/run`; Office's briefing row sends the full stored `briefing` routine with `at` or `enabled`
    changed (`put("/api/schedules/briefing", …)`).

#### 13. `web/src/views/Chat.tsx`, `web/src/ui/cardTitles.ts`, `test/card-titles.test.ts` (Modify)

*   `ORCHESTRATOR = "Chief of staff"`; eyebrows "The chief of staff did", "Forge refused the chief of staff";
    `refusalText` wording; "Open its settings" on a card when `repoId` is known.
*   Messages `by: "routine"` render as a forge line ("Routine: <text>"), not as the chief's words. In the thread
    `briefing` the composer shows "This chat only reads. Start a new chat to act." and replies show no helper-turn
    note.
*   `callTitle` parses the formats of item 3: "Created the project <name>", "Registered a repository", "Started a team
    on X", "Added / Changed / Removed the routine <name> in X".
*   `proposalTitle("/api/company", ["departments"])` → "Change the departments"; `changeLines("departments", …)` diffs
    by id ("Add the department Docs: plan, all projects, default model", "Remove the department X", "Change the
    department X: permission to plan"). `looserLines` gets a `departments` case before its generic "Remove the" /
    "Change the" patterns: it compares before and after by id and returns a line only for a new `plan` department or
    a change to `plan`; removing, switching off, renaming or lowering a department returns none.
*   `refusalText`: never-ship, the 24-hour limit, "made by the owner", "department … is off", "intake queue … full";
    its "propose takes …" text mentions `/api/company`.
*   Tests for each title, line, looser line and refusal text.

#### 14. `web/src/views/Automations.tsx` (Modify)

*   Actions `research` ("Start a department researcher") and `lead` ("Message the lead"), a Department `Select` (from
    `/api/company`, required for `research`, `lead`, `github`), the prompt field for both; row badges for the
    department and "made by the chief". The `briefing` routine never shows here (empty repo).
*   The "Pick up GitHub issues" template text becomes "Every few hours, new issues with a label go to the lead, who
    plans tasks from them"; a `github` row's "open it" link goes to the Team tab instead of a run.

#### 15. `web/src/views/Team.tsx` (Modify)

*   `AUTHORS` gains `routine: "Department routine (yours)"`, `"chief-routine": "Department routine (chief of
    staff)"`, `orchestrator: "Chief of staff"`; task detail shows "Planned from outside text: <source>"; when the
    intake queue is not empty, one line "Waiting to plan from: <sources>".

#### 16. `web/src/views/AppSettings.tsx` (Modify)

*   A "Chief of staff" `Card` with the four `SettingRow`s (Technical Plan §7), saving through `put("/api/settings")`
    like the other rows.

#### 17. `web/src/views/Inbox.tsx` (Modify)

*   `inboxItems` also lists a `briefing` routine whose `last_note` starts with "failed:" (a `wake_briefing` error;
    a failed chief turn shows in the Briefing chat instead), linking to Office; `InboxItem.repo` becomes optional for
    it. Rename strings elsewhere: `AppSettings.tsx` "chats with the orchestrator", the `PyreGallery.tsx` samples.

#### 18. Existing e2e tests (Modify, in this phase so the suite is never left broken)

*   Routes: `smoke.e2e.ts` and `stop-all.e2e.ts` use only the sidebar and `main`, so `/` (now Headquarters) still
    works; `new-ui.e2e.ts:206` likewise. Tests that open a new chat by URL use `/#/chat`.
*   Visible strings to update (UI text only; API values such as `kind === 'orchestrator'`, `by === 'orchestrator'`
    and `orchestratorRetries` stay, since code names do not change):
    - `new-ui.e2e.ts`: "The orchestrator did" → "The chief of staff did"; "Not done: the orchestrator can only act in a
      reply to your own message. Ask it again." → the same with "the chief of staff"; `startsWith('Orchestrator')`,
      `/^Orchestrator, /`, `'Orchestrator, '` and the `(Orchestrator|Helper …)` pattern → "Chief of staff";
    - `orchestrator-tools.e2e.ts`: "Forge refused the orchestrator" → "Forge refused the chief of staff";
    - test titles and comments may keep "orchestrator".

**Phase 2 checkpoint:** the shared set; the lint rule `forge/design-system` reports no new debt; `npm --prefix web run
build`; then `npm run test:e2e` alone (the updated suite passes); in an e2e MCP session, Headquarters, a department
page and App settings at 1440, 1024 and 390 px have no horizontal scroll (`document.documentElement.scrollWidth <=
clientWidth`).

### Phase 3: new e2e proof, video, docs, rollout

#### 19. `test/e2e/repo.ts` (Modify)

*   `makeRepo(name, files, parent = tmpdir())`: an optional parent folder, so a test can put repositories inside its
    projects folder.

#### 20. Fake scripts in `test/e2e/fake/` (Create)

Templates are filled by the test (`NAME`, `REPO`, `NEVER` replaced) and written to `fake/tmp-<name>.json`, as
`delegate.e2e.ts` does; the model is `fake:tmp-<name>`.
*   `chief-project.template`: `forge_api POST /api/projects {name: NAME, brief, models: {lead: "fake:lead-one-task",
    worker: "fake:worker-ok", verifier: "fake:verifier-pass"}, start: true}`, then `POST /api/repos {path: NEVER}`
    (refused), then a reply.
*   `chief-department.template`: `propose /api/company` with the four default departments plus `{id: "docs", name:
    "Docs", purpose: "Keep every project's docs current", enabled: true, repos: "all", model: "", permission:
    "plan"}`, then a reply.
*   `chief-routine.template`: `forge_api POST /api/repos/REPO/schedules {id: "", repo: "", name: "Docs check", action:
    "lead", dept: "docs", prompt: "Add tasks for docs that no longer match the code.", at: "09:00", days: [1],
    enabled: true}`, then the same with `action: "agent"` (refused), then a reply.
*   `chief-briefing.template`: `forge_api GET /api/repos`, `POST /api/repos/REPO/team/meeting` (refused: not an owner
    turn), result "Briefing: nothing merged in the last 24 hours."
*   `lead-docs.json`: a lead reply whose plan adds one task "Update the README".

#### 21. `test/e2e/company.e2e.ts` (Create)

*   Setup (the e2e `FORGE_HOME`, `.e2e/forge-home`, persists between runs):
    - delete `.e2e/forge-home/app/company.json`, so the `created` log, Docs and Office's model start from the
      defaults on every run (forge reads the file on each use);
    - a fresh projects folder `P` under `tmpdir()`; `makeRepo("forge-e2e-sponsy", {}, P)` as the never-ship repo;
    - `PUT /api/settings` with the current settings plus `projectsFolder: P`, `neverShip: [<that repo>]`,
      `chiefProjectsPerDay: 1`; a `finally` restores the previous settings and deletes `company.json` again, also
      when the test fails;
    - `makeRepo("forge-e2e-docs-<time>", {}, P)` registered by the owner (`POST /api/repos`) with a team whose lead
      model is `fake:lead-docs` (`POST /api/repos/{id}/team`, `start: false`): CUJ 2 runs on it (`REPO`).
*   **CUJ 1:** a chat with `chief-project` (`NAME` = `forge-e2e-new-<time>`); expect "Created the project …" and a
    refused card naming the never-ship list; the project under Projects; its board shows the lead's planned task; a
    second chat with another `chief-project` script (a different `NAME`) gets the 24-hour limit refusal.
*   **CUJ 2:** a chat with `chief-department`; Apply "Change the departments" (through the loosening confirm); Docs
    appears under Departments; `PUT /api/chats/{tid}` switches the chat's model to `chief-routine`; a second owner
    message; expect "Added the routine Docs check in …" and the `agent` routine refused; on the Docs page, Run now;
    the project's lead chat shows "Docs (routine Docs check)" and the board gains "Update the README"; switch Docs
    off, Run now: the routine's note says it was skipped.
*   **CUJ 4:** set Office's model to the `chief-briefing` script on the Office page, press Run now on the briefing
    row; Headquarters shows "Briefing: nothing merged…"; the Briefing chat shows the refused write and the read-only
    composer note.
*   **CUJ 3** (GitHub intake): not in e2e; it needs `gh`. Covered by the `sched.rs` test with a fake `gh` and the
    `team.rs` intake tests.
*   **CUJ 5:** walked inside CUJ 2 and 4 (Headquarters and department pages).
*   Video: recorded the way `new-ui.e2e.ts` does it (`const videos = await app.stopRecording()`, then
    `copyFileSync(videos[0].path, …)`), copied to `docs/designs/forge-company-c1/evidence/company.webm`, plus screenshots of Headquarters and
    a department page at 1024 and 390 px.

#### 22. `README.md`, `CLAUDE.md` (Modify)

*   README: departments, routines with departments, the chief's powers and limits, Headquarters, the briefing.
*   CLAUDE.md: "The orchestrator" section renamed and updated (chief of staff, its routes, limits, `company.json`);
    "Decided, not built yet" notes C1 as built.

**Phase 3 checkpoint (rollout):** the shared set, `npm --prefix web run build`, then `npm run test:e2e` alone. Deploy in
this order, so the chief never runs without the never-ship list:
1. `npm run app:deploy` (installs the binary; the service still runs the old one);
2. add to `~/.forge/app/settings.json` the key `neverShip` with `~/Projects/sponsypal`, its GitHub URL (from
   `git -C ~/Projects/sponsypal remote get-url origin`) and `~/Projects/forge` (CLAUDE.md hard rules; the old binary
   keeps unknown keys);
3. `systemctl --user restart forge-app`, then open App settings and check the list shows.
Rollback: install the previous binary (see Non-Functional Requirements for what it drops). A real GitHub intake run is
not part of C1; it waits until the owner names a throwaway repository for it.

### New Pyre parts

None. Every screen uses existing components (listed in Technical Plan §7). If the build finds one missing, it stops and
lists it for the owner's end-of-run gallery instead of building a one-off.

### Working beside dev-services

[dev-services.md](dev-services.md) was built and committed on 2026-11-28 (commits `6c8ebde` to `71e8c65`). C1 touches
the same files (`app/src/main.rs`, `app/src/jobs.rs`, `app/src/team.rs`, `web/src/views/AppSettings.tsx`, `README.md`,
`CLAUDE.md`) in different functions and rows. Routine, intake and briefing jobs start through `jobs.start_agent`,
which since dev-services refuses non-owner jobs while free memory is low (`memory_wait`); item 6 keeps a refused intake
queued, and a refused routine run records the refusal in its note. To be checked when C1 is built on top of those
commits.

### Verification Plan

*   **Build:** `cargo build --release` (in `app/`), `npm --prefix web run build`.
*   **Unit tests:** `cargo test` (in `app/`), `node --test test/*.test.ts`.
*   **Static:** `npx tsc --noEmit -p web`; the `forge/design-system` lint rule.
*   **E2E:** `npm run test:e2e` with `test/e2e/company.e2e.ts` and the updated tests.
*   **Evidence:** the video and screenshots of item 21.
*   **Review:** the Goldfish diff review of each phase (EGM), which also applies the ponytail review checks (correct,
    safe, holds under load, tested, fast, lean). Forge's own gate and checks are not run on forge (CLAUDE.md).

### Build notes and deviations (2026-12-01)

Built on top of bar-and-plumbing (`c22a9bb`). Each item keeps the design's intent:

1.  **Day-one check.** `add_repo` already asks for the full main check for every caller, so the chief's registration
    triggers it with no change.
2.  **Setup-fix tasks waiting for the owner** (bar-and-plumbing OD5) are blocked tasks, which Needs you already lists
    under the project's team; no change.
3.  **Testable seams.** The intake's turn rule is `team::intake_due`; the chief's turn kind (owner turn, resumed
    session) is `orchestrator::turn_kind`. The unit tests test these instead of starting agents.
4.  **Extra refusals.** The chief registering an already registered repository still gets the never-ship refusal (no
    limit is used); the chief starting a team where one exists is refused before reserving. The owner cannot delete
    the `briefing` routine (switch it off on Office of the chief instead), so it never comes back unasked at restart.
5.  **A GitHub routine without a team** is skipped before `gh` is called.
6.  **Intake questions** get " (from <source>)" in the stripped plan before `apply_plan`, so its dedupe works on the
    marked text.
7.  **Words.** Routine cards read "Added / Changed / Removed the routine N in X" (item 13's wording; §7 also says "to").
    The seven built-in departments are listed Office of the chief, Product and research, Engineering, Quality, Release,
    Maintenance, Support and intake (the design fixes an order without naming it).
8.  **Screens.** Headquarters' lit "Open Needs you" sits in the page header. The Office page lists the briefing as a
    routine with Run now. Routine rows on department pages link "Edit in <project>". Needs you has a "briefing" item.
9.  **e2e.** Office's model is set to the scripted chief through `PUT /api/company` (the model picker lists only real
    models). The no-sideways-scroll check at 1440, 1024 and 390 px runs inside `company.e2e.ts` instead of a one-off
    MCP session, so it stays as a test. The video is the test's own recording.
10. **No new Pyre part.**
11. **Goldfish diff review fixes.** The never-ship list also blocks a repository that *contains* an entry (a parent
    folder that is a git repository); `sched::upsert` and `remove` refuse to save over a `schedules.json` that does
    not parse (an agent could otherwise erase every routine); `create_project` makes the project folder with
    `create_dir`, so a failed parallel create never removes another call's new project. Left open (older than C1, now
    also reachable by the chief): the repository registry is read and written without a lock and is rewritten when
    it does not parse; a Briefing thread file that does not parse is replaced.
12. **Lead's review fixes.** The never-ship list now guards every agent call that could start, steer or merge work
    (team start/pause and models, the lead chat, report requests, task retry/cancel, backlog ideas, card actions,
    routine changes), and department routines skip a never-ship project. While the list is empty the chief creates
    nothing (App settings says so). A repository also matches through the main repository of a linked worktree and
    through the fetch and push URLs of every remote. A task that replaces outside work keeps its `outside` mark. An
    owner's save of a chief routine makes it the owner's. Routine notes wrap on their own line; plan and "made by the
    chief" badges are neutral; the open department stays in sight in the sidebar.

--------------------------------------------------------------------------------

*Drafted with EGM*
