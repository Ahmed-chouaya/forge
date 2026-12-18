# Forge company Phase C3: Release III, deploys, health and rollback

*   **Author:** Ahmed Chouaya (with Claude)
*   **Status:** Built 2026-12-18. Reviewed with EGM 2026-12-02, all five stages, one re-review each of Stages 7 and 9; every finding
    resolved or recorded, one contested (`.egm/c3/consolidated_review_report.md`). Mockup approval waived for
    this run (owner, 2026-11-28); owner decisions OD1 to OD10 taken by default; OD2, OD3 and OD10 change the approved
    plan
*   **Date:** 2026-12-02
*   **Builds on:** [forge-company.md](forge-company.md) (approved 2026-11-27: Phase C3 under "Detailed Implementation
    Plan", Technical Plan §3 "Deploys (Q7 a)", Q7, CUJ 3), [forge-company-c2a.md](forge-company-c2a.md) (built
    2026-12-01: the ship file, `followed`, the look, the fake `gh`), [forge-company-c2b.md](forge-company-c2b.md)
    (built 2026-12-02, level Land on main, the `land` log step,
    `protection`)
*   **Imitates:** [forge-company-c2b.md](forge-company-c2b.md) (layout of a finished forge EGM design)

--------------------------------------------------------------------------------

## Owner summary

**Words used here.**

*   *Main* is the main branch of a project's code, on this machine and on GitHub. *A commit* is one saved change;
    every commit has an exact set of files. *To push* is to upload commits to GitHub. *To force-push* is to overwrite
    a branch's history, which forge never does.
*   *CI* is GitHub running the project's checks on each uploaded commit.
*   *The level* is how far forge may send a project's work, set on its **Release tab**: Local (nothing leaves this
    machine), Pull request, or Land on main. *Landing* (the previous step, C2b, being built now) is forge moving
    GitHub's main to a commit it checked itself, after CI passed (or after you pressed **Ship it**, the button on a
    task's page, when CI gave no result or skipped a required check).
*   *The ask list* is the files you must approve before forge uploads a change to them (workflow files, auth,
    database migrations, forge's own settings). *The never-ship list* is the projects forge must never upload
    (sponsypal, forge itself). *Held* means you or forge stopped shipping for a project until you press Resume.
    *Stop everything* is your switch that stops all agents.
*   *Needs you* is forge's inbox page. *The release log* is the list of every step forge took on GitHub, at the
    bottom of the Release tab.
*   *A host* is the service that runs your app (Vercel, Netlify, Render, a server with a git hook). *To deploy* is to
    put a commit live on a host. *An environment* is one place your app runs, such as staging (for trying) or
    production (for real users). *A deploy branch* is the GitHub branch a host watches: when the branch moves, the host
    deploys it. *A health URL* is an address of your app that answers with success when the app works (any web answer
    marked 200 to 299). *The error tracker*
    (a later step, C4) is a service that collects your app's errors.

**What it does.** C2b, being built now, will let forge land checked work on GitHub's main. This step lets forge also put
that work live and watch it. On a project's Release tab you add one line per environment: its name, the GitHub branch
its host deploys from, and its health URL. Each environment moves in one of three ways:

*   **After each landing** (staging, on its own branch): forge moves the branch to the newest landed commit
    once the previous watch finishes and no notice is waiting. Several landings can yield one deploy.
*   **When you press** (production, on its own branch): the Release tab shows **Ship to production** with the newest
    landed commit. Forge moves that branch only when you press, or for a rollback (below).
*   **With main** (a host that deploys main itself): every landing goes live there, because the host deploys whatever
    main holds; forge moves nothing and watches each landed commit.

Forge never needs a password from your host: the host deploys from the branch, and forge only pushes the branch with
your existing `gh` login.

**Watching.** After a deploy, forge waits until it can see that the new commit is live (from the health URL's answer,
or from the host's report to GitHub), then checks the health URL once a minute for the watch window (30 minutes by
default). Three failed checks in a row (the number is yours to set) are an alert. If the window passes with the last
check healthy, that commit becomes the environment's **last good commit**. Forge watches only while it runs: if forge
stops, or this machine sleeps for more than 15 minutes, during a window, the window starts again when forge is back.

**Rollback.** On an alert in the window, forge can put the last good commit's files back on the deploy branch, and
the host deploys them. It adds a new commit on top of the branch, checks that this commit holds exactly the last good
commit's files, and pushes it. It does this on its own only when all of these hold: the project is at Land on main and
not held, Stop everything is off, the change being undone touches nothing on your ask list (old code on a newer
database schema can break), there is a last good commit, the failing deploy is not itself a rollback, and nobody else
pushed to the branch meanwhile. If GitHub is briefly unreachable, forge retries the rollback at each look for about 5
minutes before asking you. Forge never rolls back main itself. Either way you get a notice: "rolled back" when forge
did it; otherwise the reason, with a **Roll back** button when there is a last good commit to go back to (there is
none when the environment never passed a watch, or when the rollback itself failed). The notice waits in Needs you and
on the Release tab with a **Dismiss** button, and the 07:00 briefing is told to mention it.

**What never happens.** Everything C2a and C2b promised still holds: no agent pushes or holds a login; forge never
force-pushes or rewrites a branch; this machine's main is never reset; projects on the never-ship list are never
deployed. New in this step: forge pushes to a deploy branch only the files of a commit it landed, never to main for a
deploy, and never to a branch GitHub protects. A branch that moves when you press moves only on your press, or by a
rollback to files that already ran there healthy. Forge never moves an environment by itself to the exact commit that
just failed there (a later commit that still contains the same bug can fail again; forge then rolls back again under
the same rules, or asks you).

**Forge asks before replacing other people's pushes to deploy branches.** Every environment on its own branch has a
**Ship to <name>** button (Ship to staging, Ship to production). If someone else pushes a commit to a deploy branch,
forge pauses its automatic move and asks you. If a manual move would replace divergent work, press again to
confirm the replacement. A branch that already has the requested files needs no push. The other commit stays in the branch's history, its files leave the live
site, and the release log names it.

**What forge cannot see.** Forge judges a deploy only when it can read which commit is live: either the health URL's
answer contains the commit, or the host reports its deploys to GitHub and you enter, in the deploy line, the
environment name the host uses there. Vercel, Netlify and Render say they report deploys this way; forge has not tried
them yet. Forge needs confirmation of the live commit to start the watch. During the watch, failed health checks count
even if the host stops reporting the commit. A different reported commit ends the watch. The C4 error tracker
is separate and cannot cause a rollback.

**What changes for you.** Nothing when this update is installed: no project has deploy lines until you add them.
Forge moves deploy branches forward to new work only at Land on main. At Pull request, or while a project is held, a
deploy already in its watch window is still watched and can raise an alert, and your Roll back button works; forge
rolls back on its own only at Land on main. At Local nothing leaves this machine, so forge also stops watching. An
environment that deploys with main is watched only at Land on main.

**What remains untested.** The automated tests use local bare repositories, a fake GitHub CLI and a local
host. The manual run on `forge-release-sandbox` with GitHub Pages still needs the owner's token.

**Owner decisions** (taken by default; you can change any of them, before the build or later; details in Open
Questions). Three of them, marked **changes the approved plan**, change what the company plan said forge would do:

*   **(OD1)** Deploy branches move forward only at Land on main, and only to commits forge landed. A deploy already
    in its watch window stays watched at Pull request and while held (not at Local, where nothing leaves the machine).
    Other choice: also move them at Pull request, to whatever people merged, which forge never
    checked.
*   **(OD2, changes the approved plan)** After a rollback the deploy branch holds a commit main does not have, so forge
    cannot just move the branch forward. Instead it adds a new commit on top with exactly the landed commit's files.
    Other choice: refuse, and have you fix the branch by hand after every rollback.
*   **(OD3, changes the approved plan)** An environment that deploys from main itself is only watched: forge never
    rolls main back; an alert goes to you. Other choice: roll main back too, which would undo finished work that open
    tasks are building on.
*   **(OD4)** An alert means the health URL failed several checks in a row (3 by default), until C4 adds the error
    tracker. Other choice: a single failure, which a passing network blip would trigger.
*   **(OD5)** When you name the host's environment, forge reads the live commit only from the host's reports to GitHub;
    otherwise from the health URL's answer. Other choice: health URL only, which needs a code change in every app.
*   **(OD6)** An environment that moves after each landing does not move while a notice waits for you, and never moves
    by itself to the commit that just failed there. Dismissing the notice lets it move on the next landing. Other
    choice: a separate stop switch and a Resume button.
*   **(OD7)** At most one automatic rollback per alert. Forge asks you instead when: the rollback would undo an
    ask-list path; there is no last good commit; the failing deploy is itself a rollback; the project is held or below
    Land on main, or Stop everything is on; or the rollback push keeps failing. Other choice: roll back further, to
    older commits.
*   **(OD8)** Ship to production offers only the newest landed commit, and says so when it is the commit that just
    failed there. Other choice: a list of commits to pick from, or requiring staging to pass first.
*   **(OD9)** Forge checks health with the `curl` program already on this machine: no redirects, a 10-second limit, and
    the answer's text is never stored. Other choice: add a web library to forge.
*   **(OD10, changes the approved plan)** Notices reach you through Needs you and the Release tab; the briefing reads
    them in the project list it already reads. The company plan promised an urgent notification when a rollback
    fails; that waits for C5's phone notifications (a desktop notification at night reaches nobody). Other choice: a
    desktop notification now.

--------------------------------------------------------------------------------

## Overview

The company plan ([forge-company.md](forge-company.md)) lets a verified change travel as far as its repository's
**ship policy** allows. C2a built level `pr` (push and open a PR); C2b (designed, being built) adds level `main` (land
on GitHub's
base by fast-forward after CI). C3 adds the last step the plan names: **deploys**, by the plan's chosen way Q7 (a),
"where the
code is hosted": a host deploys from a GitHub branch, forge moves that branch, reads which commit is live, watches
health, and rolls back to the last good commit.

### Forge in one paragraph

Forge is the owner's local tool for running teams of AI coding agents. A Rust app (`forge-app`, `app/`) serves a React
UI (`web/`). Each registered repository (a **project**) can have a **team**: a lead plans tasks, a worker builds each
in its own clone, a verifier checks it, and forge verifies the exact commit itself and gates it. Above level `local`,
Release (`app/src/release.rs`) replaces the local merge: it pushes the verified commit to a `forge/…` branch and opens
a PR (C2a), and, once C2b is built, at level `main` lands it on GitHub's base after CI passes or after the owner's Ship
it on a CI hand-off. A look at GitHub once a minute
(`release::tick`) follows GitHub's base and the PRs' states. Agents run in a sandbox (the **fence**) with no GitHub
login; only forge's own process talks to GitHub.

### Glossary

Terms from C2a and C2b, briefly (full definitions in [forge-company-c2a.md](forge-company-c2a.md) and
[forge-company-c2b.md](forge-company-c2b.md) "Glossary"):

| Term (from C2a or C2b) | Meaning |
|---|---|
| Ship file | `~/.forge/app/ship/<repo>.json`: the owner's policy, `held`, notices, PR entries and the release log (the last 300 steps). Only forge's process reads or writes it, through `with_ship` (the **ship mutex**, held for a read-modify-write only, never during network work). |
| `followed` | The ref `refs/forge/github/<base>` in the owner's checkout: the last GitHub base commit forge fetched and accepted. It exists only above level `local`. |
| Level | `local`, `pr` (Pull request) or `main` (Land on main, C2b). |
| `held` | Shipping stopped for a project with a reason (GitHub's history rewritten, the method loosened); only the owner's **Resume shipping** on the Release tab clears it. |
| Never-ship and method checks | The project is not on the owner's never-ship list, and its quality switches (`gate`, `requireVerification`, `protectConfig`) are on; C2a checks both before every push. "The method was loosened" means one of those switches is off; forge then holds the project. |
| Accept | The owner's button on the Release tab that lets forge use a GitHub change to forge's own settings files (C2a). |
| CI hand-off | C2b: when CI gives no result or a required check is skipped, the task waits for the owner, whose Ship it lands it without CI. |
| Merge lock | C2a/C2b: one merge, ship or landing per project at a time, held for minutes. C3 never takes it. |
| Ask list | Path patterns (default `.github/**`, `**/auth/**`, `**/migrations/**`; forge's settings files always). A task touching one waits for the owner's Ship it before any push. Matched by `temper::touches`. |
| Landed commit | A commit forge pushed to GitHub's base at level `main`. C2b logs it as a `land` step with status `done` and the commit in `sha` (also when `follow` finishes a landing after a crash). Every landed commit passed forge's own `verify_and_gate`, and green CI or the owner's Ship it after a CI hand-off. |
| The look | The team loop calls `release::tick` every 4 seconds (the **team step**); `tick` starts a look at a project at most once a minute (every 5 seconds with `FORGE_TEST_RUNTIME=1`), in one background task per project, never two at once (`LOOKING`): `follow`, then the PR questions (`poll_prs`). C3 adds the deploy pass after them. `look_soon(repo)` clears the project's last-look time, so the next `tick`, within 4 seconds, starts a look. |
| `protection` | C2b's check whether GitHub protects a branch (classic protection or a ruleset). |
| `g`, `slug` | C2a's `Github` value (which `gh` program and which "GitHub": the real ones, or the test stand-ins) and the project's `owner/name` on GitHub. |
| C2a's push guard | `ship` pushes only to the task's own `forge/…` branch, never the base. C2b adds the landing push to the base. C3 adds a third, separate guard for deploy branches (§2). |
| Stop everything | The owner's switch that stops all agents (`~/.forge/app/stopped.json`, `jobs::stopped()`). |
| Needs you | Forge's inbox page (`#/inbox`, `web/src/views/Inbox.tsx`): one row per thing waiting for the owner, each linking to where the owner acts. |
| The briefing | The chief of staff (forge's agent over all projects) writes the owner a daily report at 07:00 (company Phase C1); it reads forge's state through read-only API routes, among them the repository list `GET /api/repos`. |
| Pyre | Forge's design system (`web/src/pyre`): the only UI parts screens may use. |
| EGM, Goldfish diff review, ponytail checks | This project's review method: fresh reviewer agents read a design or a diff with no history; the ponytail plugin's checks ask whether code is correct, safe, holds under load, tested, fast and lean. |
| Secret request tool | The private card through which the owner gives a secret; the value goes to a file, never into chat or logs. |
| Test variables | `FORGE_TEST_RUNTIME=1`, `FORGE_TEST_GH`, `FORGE_TEST_GITHUB` (fake `gh` and bare repositories), `FORGE_REAL_GITHUB=1`, `FORGE_E2E_EVIDENCE=1`. |

New terms:

| Term | Meaning here |
|---|---|
| Deploy entry | One line of the policy's `deploys`: an environment's name, its deploy branch, its health URL, its GitHub environment name (optional), its watch window, its alert threshold, and whether it moves after each landing (`auto` true) or when the owner presses (`auto` false). |
| Deploy branch | The GitHub branch the host deploys from. Never a `forge/…` branch. When it is the base, the entry is **watch-only** (OD3): each landing is its deploy. |
| Deploy state | Forge's record per entry in the ship file: what it last deployed, the phase, failed checks in a row, the last good commit, the commit that last failed, a wanted deploy, and a deploy notice for the owner. |
| Source | The landed commit whose files a deploy carries. The pushed commit is the source itself, or a forge-written same-files commit (OD2). |
| Same-files commit | A commit forge writes with `git commit-tree` whose tree (its exact set of files) is the source's tree, with the deploy branch's current head as its only parent. Forge checks the tree before pushing. |
| Forge's own head | A deploy branch head that is the `pushed` commit forge recorded, or the `sha` of one of forge's `deploy` or `rollback` log steps (so a commit forge pushed just before a crash still counts as forge's). |
| Live commit | The commit the host runs now. With an environment named: the newest GitHub deployment for that environment, when its newest status is `success` (only this source counts). Without: from a health answer with HTTP 200 to 299, the deployed commit if the answer contains it, else the first 40-character lowercase hex string in it (OD5). |
| Phase | `""` (nothing deployed yet), `waiting` (deployed; the host does not run it yet), `watching` (live; in the watch window), `good` (passed its window), `unknown` (forge cannot judge it), `alert` (failed checks reached the threshold). |
| Last good commit | Per entry: the source of the most recent forward deploy that was live through its whole window, with the last check healthy. |
| Failed commit | Per entry: the source of the last forward deploy (not a rollback) that raised an alert there. Forge never moves the entry to it again by itself. |
| Newest landed commit | The `sha` of the most recent `land` step with status `done` that `followed` contains: what Ship to production offers and automatic entries move to. None when the project has no `followed`. |
| Wanted deploy | A deploy recorded in the entry's state (`want`: commit, kind, who, tries) for the next deploy pass to carry out. Every push happens in the look; the owner's buttons and the alert only record what they want. |
| Move gate | The rule for moving a deploy branch forward to new work: level `main`, not held, not on the never-ship list, method switches on. |
| Deploy notice | A per-entry notice that waits for the owner (Release tab and Needs you), optionally with an **offer**: the commit forge would roll back to. Stored as `notice` and `offer`. |

## The Problem

1.  **Landed work still goes live by hand.** C2b stops at GitHub's main. Putting a commit on staging or production,
    and checking it works, needs the owner.
2.  **Nobody watches a fresh deploy at night.** A deploy that breaks production at 03:00 stays broken until the owner
    wakes (company plan CUJ 3).
3.  **Rolling back needs care.** A rollback by reset rewrites the branch (a force push); a rollback past a migration
    runs old code on a newer database schema.

## Goals

*   For a project at Land on main, forge pushes to a deploy branch only the files of commits it landed: an automatic
    entry moves after each landing, a production entry only on the owner's **Ship to production**.
*   Forge reads the live commit, watches the health URL for the watch window, records the last good commit, and on an
    alert rolls back to the last good commit's files with a normal push, on its own only when no ask-list path is
    undone (company plan §3 "Deploys").
*   No new secret: forge holds no host credential; health checks send no credential.
*   C2a's and C2b's guarantees hold unchanged (credentials only in forge's process, never force, never reset local
    main, never-ship list, ask list, protected branches never pushed).
*   Every deploy push happens in one place (the look) and is safe to redo after a crash.
*   Proof without real GitHub or a real host: unit tests with bare repositories, the fake `gh` and a fake host; e2e on
    the fake runtime; a video.

## Non-Goals

*   Q7 (b) GitHub Actions environments and Q7 (c) a deploy command run by forge: the owner did not pick them.
*   The error tracker during the watch window, and fix tasks born from alerts (Phase C4).
*   Health checks outside a deploy's waiting time and watch window (C4's tracker covers live errors).
*   Moving deploy branches forward at level `pr` or `local` (OD1).
*   Rolling main back (OD3), or rolling back more than one step on its own (OD7).
*   Desktop or phone notifications (C5 brings phone notifications).
*   Pushing to protected branches, ever.
*   Picking an older commit for production (OD8).

## Open Questions

None is open: each owner-only question took the recommended option. OD2, OD3 and OD10 are marked "changes the
approved plan".

*   **OD1. When deploy branches move.** *Owner decision (taken by default, reversible).* Forward only at level `main`,
    and only to a landed commit (Glossary). At level `pr`, GitHub's base holds merge commits GitHub built, which forge
    never checked; deploying them would break "forge pushes only what it checked". A deploy already live keeps being
    watched if the owner lowers the level to `pr` or the project is held, because watching only reads; at `local` the
    deploy pass does nothing (nothing leaves the machine). Automatic rollbacks need level `main` and a project that is
    not held (OD7); the owner's Roll back works at `pr` and while held. Deploy entries can be saved at any level. Other
    choice: deploy whatever GitHub's base holds at level `pr` too.
*   **OD2. A deploy branch that is not behind the commit.** *Owner decision: changes the approved company plan (taken
    by default, reversible).* The plan says forge fast-forwards the branch to the verified commit. After any rollback
    the branch holds forge's rollback commit, which main lacks, so a fast-forward to the next landed commit is
    impossible. Chosen: when the branch's head is not contained in the source, forge writes a same-files commit (one
    parent: the branch head) and pushes it; the push is still a fast-forward, and the files deployed are exactly the
    source's. Rollbacks use the same rule. A head that is not forge's own stops an automatic move (the owner's Ship to
    replaces it). Other choice: refuse and ask the owner to repair the branch, after every rollback.
*   **OD3. Entries on the base branch.** *Owner decision: changes the approved company plan (taken by default,
    reversible).* The plan's rollback applies to "the deploy branch"; for an entry deploying from main, that would push
    to main. A rollback commit on main undoes landed tasks while their dependents build on them, and moves `followed`
    under every open PR. Chosen: such an entry is watch-only. Each newest landed commit becomes its deploy without a
    push (the landing already moved main); it is then watched like any deploy, and an alert goes to the owner. Every
    landing goes live there without a press: that is how the owner's host is set up, and the Release tab says so.
    Main moved by someone else shows as "the host runs another commit". Other choice: roll main back.
*   **OD4. What counts as an alert.** *Owner decision (taken by default, reversible).* `alertAfter` failed health
    checks in a row (default 3, one check per look), until C4's tracker gives an error rate. A check fails when the
    health URL does not answer with HTTP 200 to 299 within 10 seconds. Health is read only while a deploy waits for the
    host and during its watch window. Other choice: one failure.
*   **OD5. Reading the live commit.** *Owner decision (taken by default, reversible).* With `environment` set, only
    GitHub counts: the newest GitHub deployment for that environment, when its newest status is `success` (two `gh
    api` reads with the owner's login; no host token); a newest deployment still pending or failed leaves the live
    commit unknown for that look. Without: from a healthy answer only, the deployed commit when the answer contains it,
    else the first 40-character lowercase hex string in it (for example `{"commit": "…"}`). Neither: the live commit
    is unknown and the deploy is never judged. Other choice: health URL only.
*   **OD6. Automatic entries after a notice.** *Owner decision (taken by default, reversible).* An automatic entry does
    not move while it has a deploy notice, and never moves by itself to its failed commit. Dismissing the notice lets
    it move again, to the next landed commit that is not the failed one. Other choice: a separate `stopped` switch
    with a Resume button.
*   **OD7. How far forge rolls back on its own.** *Owner decision (taken by default, reversible).* One automatic
    rollback, to the last good commit, per alert. Forge asks the owner instead (a notice, with the Roll back offer
    where a rollback is possible) when: the rollback would undo an ask-list path (the plan's rule); the entry has no
    last good commit; the failing deploy is itself a rollback; the project is held or below `main`, or Stop everything
    is on (forge pushes nothing on its own then); the rollback push is refused for good (protection, a tree mismatch)
    or keeps failing for 5 looks (GitHub down, a race). The owner's Roll back works in all of these cases except the
    never-ship list. Other choice: walk back through older good commits.
*   **OD8. What Ship to production offers.** *Owner decision (taken by default, reversible).* The newest landed commit
    only, with its task; the dialog says `this commit failed on <name>` when it is that entry's failed commit. Other
    choice: pick any landed commit, or require staging to pass.
*   **OD9. How forge checks health.** *Owner decision (taken by default, reversible).* The `curl` program (present on
    this machine; forge does not use it yet), with no curl config file, no redirects, a 10-second limit, answers over
    1 MB counted as a failed check, `http` and `https` only, and no credential. Forge keeps only the status code (or
    curl's error) and the
    commit it found, never the answer's text. Other choice: add a web library to the Rust app (a large new
    dependency).
*   **OD10. How the owner hears.** *Owner decision: changes the approved company plan (taken by default, reversible).*
    A deploy notice shows on the Release tab and in Needs you. The repository list (`GET /api/repos`), which the
    briefing agent already reads, carries the first notice's text, and the briefing's instruction names "deploy
    notices" among what waits for the owner. The company plan's risk table promised "a failed rollback sends an urgent
    notification"; forge has no channel that reaches the owner away from this machine until C5's phone notifications,
    so that promise moves to C5. Other choice: a desktop notification now (reaches nobody at night).

## Critical User Journeys (CUJs)

### CUJ 1: The owner adds staging and production

*   **Given**: Project `shop` is at Land on main. Its host deploys branch `staging` to the staging site and branch
    `production` to the real site. Both sites answer `/health` with `{"commit": "<sha>"}`.
*   **When**: On the Release tab, under Deploys, the owner presses **Add deploy** twice: "staging", branch `staging`,
    health URL `https://staging.example.com/health`, "After each landing"; then "production", branch `production`,
    `https://example.com/health`, "When I press Ship to production".
*   **Then**: Both rows show "nothing deployed yet"; if a task already landed, staging deploys the newest landed
    commit at the next look (an automatic entry starts from the newest landing, not the next one). Had the owner left
    the health URL empty, the form would refuse: "staging: a health URL is needed: forge judges a deploy only by it".

### CUJ 2: A landed task reaches staging and production

*   **Given**: As CUJ 1. Task T21 lands as commit `abc123` (C2b).
*   **When**: The next look runs.
*   **Then**: Forge logs `deploy started` for staging with `abc123`, pushes it to `staging` (a new branch, or a
    fast-forward), logs `deploy done`; the row reads "waiting for the host to run abc123". When the staging health
    answer names `abc123`, the row reads "watching (2 of 30 minutes), healthy". After 30 minutes with the last check
    healthy: "good: abc123", and `abc123` is staging's last good commit. The owner presses **Ship to production**; the
    dialog names `abc123` and T21; the owner confirms; the row reads "deploying abc123" until the look (seconds later)
    pushes it to `production`; it is then watched the same way, and after its window `abc123` is production's last
    good commit.

### CUJ 3: Production breaks at night (the company plan's CUJ 3, without C4's tracker)

*   **Given**: Production's last good commit is `abc123`. At 02:50 the owner shipped T22 (`def456`, which touched no
    ask-list path) to production; it went live at 02:52.
*   **When**: From 03:00 production's health URL answers HTTP 500, at three looks in a row.
*   **Then**: The alert comes inside the window. Forge checks that the change from `abc123` to `def456` touches no
    ask-list path and records a wanted rollback; in the same look it writes a commit on top of `production` with exactly
    `abc123`'s files, checks its tree equals `abc123`'s, logs `rollback started`, pushes it (a normal push), logs
    `rollback done`, and watches it. Needs you shows the row "shop: a deploy needs you" with "production was rolled back
    to abc123 after 3 failed health checks of def456"; it links to the Release tab, where the same text sits in a
    banner with **Dismiss**. The 07:00 briefing is told to mention it. Had GitHub been unreachable at 03:03, forge
    would have tried again at each look for 5 looks before asking. Had T22 touched `migrations/0012.sql`, forge would
    not roll back: the notice would say "production fails its health check since def456; forge did not roll back:
    rolling back to abc123 would undo migrations/0012.sql on the ask list", and the Release tab's banner would offer
    **Roll back to abc123** and **Dismiss**.

### CUJ 4: Staging fails, and does not get the same commit again

*   **Given**: Staging's last good commit is `abc123`; T23 lands as `ccc777`; staging deploys it automatically.
*   **When**: Staging's health fails three looks in a row inside the window.
*   **Then**: Forge rolls staging back to `abc123`'s files (as CUJ 3) and leaves the notice. Staging does not move while
    the notice waits. The owner dismisses it; `ccc777` is staging's failed commit, so staging stays on `abc123`'s files
    until T24 lands; then staging deploys T24's commit. (If T24 still carries the bug, it fails and is rolled back the
    same way.)

### CUJ 5: Forge cannot tell what runs

*   **Given**: An entry whose health URL answers "OK" with no commit, and no environment named.
*   **When**: Forge pushes commit `777aaa` to its branch.
*   **Then**: The row reads "waiting for the host to run 777aaa". After the watch window's length without seeing it,
    the phase becomes `unknown`, and Needs you says "forge cannot tell whether the host runs 777aaa on staging: name
    its GitHub environment, or make the health URL answer with the commit". No rollback ever runs for it, and the last
    good commit does not move.

### CUJ 6: Forge crashes in the middle of a rollback

*   **Given**: Production's state holds a wanted rollback to `abc123` (recorded with the alert); the log's last step is
    `rollback started` with commit `r1`; forge restarted.
*   **When**: The next look runs.
*   **Then**: The deploy pass finds the wanted rollback and carries it out: it reads `production`, finds its head
    already
    has `abc123`'s exact files (the earlier push went through), records that head as the rollback without pushing,
    clears the wish, sets the "rolled back" notice and watches it. Nothing is pushed twice. (Had the push not gone
    through, it would push now.)

## Technical Plan (Architecture)

```text
 Release tab (owner)                         Release (release.rs, forge's own process)
   Deploys card: add / edit / remove ──PUT /ship──► policy.deploys (validated, owner-only)
   Ship to <name> / Roll back / Dismiss
     ──POST /ship/deploy──► deploy_action: checks, records `want` (or clears the notice), look_soon
                                                                │
 tick (team step, every 4 s; one look per project a minute):    ▼
   follow ─► poll_prs ─► deploys(repo)   (projects above local, as today; no look at local)
     for each entry:
        1 carry out `want` (the only place that pushes):
             protection ─► read the branch ─► head already has the files? record it
             ─► head contained in source? push source : write a same-files commit, check its tree, push it
             (a passing error keeps the want for up to 5 looks)
        2 watch-only entry: newest landed commit becomes its deploy (no push)
        3 waiting / watching: read live commit + health (curl; gh api deployments when an environment is named)
             waiting ─► live is the deployed commit ─► watching ─► window passed, last check healthy ─► good
                                                   └► failed checks in a row ≥ alertAfter ─► alert:
                                                        rollback allowed? ─► want = rollback, carried out now
                                                        otherwise ─► notice (+ Roll back offer)
        4 automatic entry, no notice, newest landed commit new and not the failed one ─► want = deploy, carried out now
```

### 1. The policy and the deploy state

```text
Ship { …C2a and C2b fields…,
  deploys: [ Deploy { name, branch, healthUrl, environment, watchMinutes: 30, alertAfter: 3, auto: bool } ]
}
ShipFile { …C2a and C2b fields…,
  deploys: [ DeployState {
    name, branch,            // the entry this state belongs to
    pushed: sha?,            // the branch commit deployed (for a watch-only entry: the landed commit)
    source: sha?,            // the landed commit whose files it carries
    kind: "deploy" | "rollback",
    since: time,             // when deployed (the waiting clock)
    liveAt: time?,           // when the live commit was first the deployed one (the window's clock)
    checked: time,           // the last health check
    fails: number,           // failed health checks in a row
    phase: "" | "waiting" | "watching" | "good" | "unknown" | "alert",
    health: text,            // the last check's result, for the screen
    good: { source: sha, at: time }?,
    failed: sha?,            // the source of the last forward deploy that raised an alert here
    want: { sha, kind: "deploy" | "rollback", by: "forge" | "owner", tries: number }?,
    notice: text?, offer: sha?,
    replace: sha?            // someone else's branch head the owner's next press may replace (§2 step 4)
  } ]
}
```

*   Against the company plan's sketch (`deploys: [ { name, from: "branch:<name>", health_url?, alert_threshold?,
    watch_minutes: 30, auto } ]`): `from` becomes `branch` (only branches are used, Alternative A); `health_url` is
    required (an entry forge cannot judge only makes notices); `alert_threshold` becomes `alertAfter`, a count of
    failed checks (OD4); `environment` is new (OD5). For a watch-only entry `auto` has no effect.
*   `Ship.deploys` is written only when not empty, so ship files without deploys stay readable by the C2a and C2b
    binaries (their `Ship` refuses unknown keys). `ShipFile.deploys` has no such need (an older `ShipFile` ignores the
    field and drops it on save).
*   **Validation** (the owner's PUT): at most 5 entries; names unique and short; branches unique, valid git branch
    names, never `forge` or a `forge/…` branch, and no branch (the base and `forge` included) is another's prefix
    followed by `/` (git cannot hold both refs); a health URL is required (`http` or `https`, no credentials in it);
    limits on the environment
    name, the watch window (1 to 1440 minutes) and the threshold (1 to 60). Exact rules in the Implementation Plan.
*   **Editing an entry** keeps its state when its name and branch stay the same (so its last good commit survives a
    change of watch minutes); a state whose name or branch no longer matches an entry is dropped on save. Every write
    the deploy pass makes checks, under the ship mutex, that the entry's name and branch still match.

### 2. One deploy (carrying out a wanted deploy)

`deploy(repo, g, slug, entry, want)` (the entry's wanted deploy: its commit, which becomes the `source`, its kind and
who wanted it) is called only by the deploy pass of the look (§3), so one project runs at most one deploy at a time
(the look's existing one-at-a-time rule, `LOOKING`) and no new lock is needed. It never takes the merge lock: a deploy
branch is neither the base nor a `forge/…` branch. It ends in success, a **lasting refusal** (it would fail again the
same way) or a **passing failure** (a network or `gh` error, a rejected push).

1.  **The branch now.** `ls-remote` the branch (C2a's `remote_branch`). Present: fetch that commit without writing any
    ref (it becomes the parent of a same-files commit, and its tree is compared); its sha is `head`. Absent: `head` is
    none.
2.  **Protected?** C2b's `protection(g, slug, branch)`. GitHub answers its branch call with 404 for a branch that does
    not exist yet; `protection` counts that answer as "no classic protection" (a small change to C2b's function), so
    only the ruleset call, which GitHub answers by name, decides for a new branch. Protected → lasting refusal
    (`GitHub protects <branch> (<how>): forge never pushes to a protected branch`); unreadable → passing failure
    (`forge could not read GitHub's protection of <branch>: <error>`). The owner's login could bypass some protections;
    forge never tries. Protection added in the seconds between this check and the push is not seen (accepted, as in
    C2b).
3.  **Already there?** `head`'s tree equals `source`'s tree → the deployed commit is `head`; no push; one log step
    `<kind> done` with `sha` = `head` and the note `<name>: <short source> was already on <branch>` (after a crash, the
    earlier `started` step then shows as interrupted next to it); go to step 7.
4.  **Someone else's head?** `head` exists, is not contained in `source`, is not forge's own head (Glossary), and is not
    the entry's `replace` (a head the owner already agreed to replace) → lasting refusal (`<branch> holds <short head>,
    which forge did not push: press Ship to <name> again to replace it`, or for a rollback `… press Roll back again to
    replace it`), returning `head` so the deploy pass records `replace` = `head` with the notice; a refused rollback
    keeps its offer. The owner's
    next press then goes on, and step 6's note names the replaced commit. Forge never replaces someone else's push on
    its own, not even for a rollback.
5.  **What to push.** No `head`, or `head` contained in `source` → push `source` itself (creating the branch, or a
    fast-forward). Otherwise write a same-files commit (OD2): `git commit-tree <source>^{tree} -p <head>`, author and
    committer `` `forge <forge@localhost>` ``, message `Deploy <short source> to <name> (forge)` or `Roll back <name>
    to <short source> (forge)`, with C2a's hardened git options. Then check that its tree equals `source`'s tree;
    otherwise lasting refusal (`forge's commit for <name> does not have <short source>'s files; nothing was pushed`).
6.  **Push.** The deploy guard, read from the ship file under the mutex right now: the target is the branch of a
    non-watch-only entry in the policy, not the base and not a `forge/…` branch, and the want's rule (table below)
    still allows it; anything else is a lasting refusal.
    Then, with C2a's push function (normal push, no force, no tags, no hooks, the owner's global git config ignored):
    log `<kind> started` (sha the pushed commit, note `<name>: <short source>`), push `<pushed>:refs/heads/<branch>`,
    log `done`, or `failed` with the reason (a passing failure). The note adds `replaces <short head>, which forge did
    not push` when step 4 found someone else's head, and `the owner shipped it` or `the owner rolled it back` for an
    owner's want.
7.  **Return** the result to the deploy pass, which records it (§3 step 1) in one write under the ship mutex, only if
    the entry still matches: `pushed`, `source`, `kind`, `since` = `checked` = now, `liveAt` none, `fails` 0, `phase`
    `waiting`, `health` "", `want`, `replace` and `offer` cleared, and the notice set or cleared. `deploy` itself writes
    only the log steps.

The source is always a landed commit or a last good commit (itself a landed commit), so forge pushes to deploy branches
only files it checked, and that CI passed or the owner shipped after a CI hand-off.

**Who may want a deploy:**

| Wanted by | Kind | Allowed when |
|---|---|---|
| Forge, automatic move | `deploy` | the move gate passes and Stop everything is off |
| The owner, Ship to | `deploy` | the move gate passes |
| Forge, after an alert | `rollback` | level `main`, not held, not never-ship, Stop everything off (otherwise the notice with the offer, OD7) |
| The owner, Roll back | `rollback` | level not `local`, not on the never-ship list |

When the move gate fails, the refusal is C2a's sentence for that reason (or the below-main text). The deploy pass does
not hold the project itself: C2a's `ship` already holds it on a loosened method at its next push. The deploy pass
checks the same rule again when it carries a want out (the project may have changed in between); a refusal there is a
lasting refusal.

### 3. The deploy pass in each look

The deploy pass runs inside the look `tick` already starts (a project above `local`, or with live PRs), after `follow`
and `poll_prs`: `deploys(repo, g)`, when the policy has entries, the level is not `local`, and C2a's never-ship check
passes (an empty never-ship list fails it too, as for every push). At level `local` the deploy pass does nothing, even
when a look still runs for an open PR: Local means nothing leaves this machine, so setting a project to Local also
stops its deploy watching (states are kept; pending wants are cleared by the save). The first write for an entry with
no state yet creates it (`{ name, branch }`). For each entry, in order:

1.  **Carry out a wanted deploy.** `want` set → check its rule (§2 table), then `deploy(…, want)`.
    *   Success: as §2 step 7, in that same write; for a forge rollback also set the notice `<name> was rolled back to
        <good> after <n> failed health checks of
        <short>`, with `<short>` from `failed` and `<n>` from `fails`, both read
        in that write before `fails` is reset (no offer); for an owner's want clear the notice.
    *   Lasting refusal: clear `want` and set the notice (a rollback: the alert notice with `<why>` = the reason, and
        the offer of its commit; a deploy: `forge could not deploy <short> to <name>: <reason>`).
    *   Passing failure: `tries` + 1 and keep `want`, so the next look tries again; at 5 tries, treat it as a lasting
        refusal.
    *   The want is written before the push and cleared only in the same write that records the result, so a crash
        leaves it for the next look (CUJ 6). Nothing else writes a want meanwhile: the owner's `ship` and `rollback` are
        refused while one is pending, and alerts run in this same pass.
    *   While a want is still pending after this step (a passing failure), the entry skips steps 2 to 7 this look: the
        wanted deploy replaces the current one anyway, and an alert must never overwrite a pending want.
2.  **Watch-only entry** (branch is the base; only at level `main`, since below it main moves by merges forge did not
    land, and the entry is then left alone with its state kept): when a newest landed commit exists and differs from
    `source`, record it
    as the deploy without a push (`pushed` = `source` = it, `kind` `deploy`, `since` = `checked` = now, phase
    `waiting`). `fails` is kept, not reset, so landings that come faster than `alertAfter` looks cannot hide an app
    that keeps failing.
3.  **Read** (phase `waiting` or `watching` only): first the health check, then, with `environment` set, the GitHub
    live commit (§5). While `waiting`, the health result is only shown; failures count only while `watching`.
4.  **Gap** (phase `waiting` or `watching` only): when `checked` is older than this forge process (forge was stopped) or
    more than 15 minutes ago (the
    machine slept; a slow look, with `gh`'s 2-minute limit per call, stays well below that), the phase's clock starts
    again: `since` (waiting) or `liveAt` (watching) = now, `fails` 0, `health` `forge was not watching for <n> minutes:
    the window starts again`. Then `checked` = now.
5.  **Waiting:** the live commit equals `pushed` or `source` (a same-files commit has the source's files) → `liveAt` =
    now, phase `watching`; step 6 starts at the next look, so this look's check is not counted. Otherwise, when `since`
    is more
    than `watchMinutes` ago → phase `unknown`, a `watch` log step "unknown", and a notice (the CUJ 5 text, or `the
    host has not run <short> on <name> after <n> minutes` when a live commit is known but different).
6.  **Watching:** a known live commit other than `pushed` and `source` → phase `unknown`, a `watch` step, the notice
    `<name> now
    runs <short>, not forge's <short>: forge stops judging it` (someone deployed by hand, or main moved from outside).
    Healthy → `fails` 0; failed → `fails` + 1. `fails` at or above `alertAfter` → the alert (below), which names the
    live commit. Otherwise, `liveAt`
    more than `watchMinutes` ago and `fails` 0 → phase `good`, a `watch` step "good", and, unless `kind` is `rollback`
    (its files are already the last good ones), `good` = `{ source, at: now }`. With `fails` above 0 at that point the
    watch goes on until a healthy check or the alert.
7.  **Automatic move:** an entry with `auto` true, branch not the base, no notice, no `want`, phase not `waiting` or
    `watching`, and a newest landed commit that differs from `source` and from `failed` → if its rule allows (§2),
    record `want` = that commit, kind `deploy`, by forge, and carry it out at once (step 1). (Landings only move main
    forward, so the newest landed commit always contains every earlier source.) A new automatic entry therefore
    deploys the newest landed commit at its first look.

Each change of state is written under the ship mutex by re-loading the entry inside `with_ship` and changing only the
fields that step owns; before setting a `want` (alert, automatic move) the write checks again that `want` is still
empty, and before an automatic move that the notice is still empty, so an owner's press or Dismiss during the pass's
network work is never overwritten. A notice that already waits is never replaced by the pass: a later outcome goes to
the release log only (its `watch` or `alert` step), so the first notice (for example "rolled back") stays until the
owner dismisses it or acts. When the alert's write finds a `want` already set (the owner pressed during the pass's
network work), it records phase `alert`, `failed` and the alert log step only: no want and no notice, because the
owner's deploy replaces this one.

**The alert** (phase `alert`, an `alert` log step `<n> failed health checks of <short>`; for a forward deploy `failed`
= `source`; for a rollback `failed` stays the commit that failed before, and `good` is cleared, because its files just
failed too), then the first rule that applies, all in the same write:

Every alert notice reads `<name> fails its health check since <short>; forge did not roll back: <why>`, with `<why>`
from
the table; only a done rollback has its own sentence (step 1).

| Case | `<why>`, and the offer |
|---|---|
| Watch-only entry | `forge never rolls <base> back itself` (OD3); no offer |
| The failing deploy is a rollback | `this deploy was itself a rollback`; no offer |
| No last good commit | `no earlier commit passed its watch here`; no offer |
| Held, below `main`, or Stop everything on | `forge pushes nothing on its own while the project is held` (or `… is below Land on main`, or `… Stop everything is on`); offer the last good commit |
| `temper::touches(good, source, ask list)` lists files | `rolling back to <good> would undo <files> on the ask list`; offer the last good commit |
| `temper::touches` fails | `forge could not list what rolling back to <good> would undo (<error>)`; offer the last good commit |
| Otherwise | no notice: `want` = the last good commit, kind `rollback`, by forge; carried out at once (step 1) |

Whenever forge offers a rollback, the notice also names the ask-list files it would undo (the same touches check), so
the Roll back dialog can show them.

The touches check uses the policy's ask list plus forge's settings files and protected paths, exactly as `ship`'s ask
check does (C2a §3 step 5), over `good...source`. The default ask list covers `**/migrations/**`; projects that keep
their schema elsewhere (`db/migrate`, `drizzle/`, `alembic/versions`) should add that folder to the ask list, and the
Deploys card says so.

### 4. The owner's actions

`deploy_action(repo, name, branch, action, sha)` (route `POST /api/repos/{id}/ship/deploy`, owner only) checks and writes in
one section under the ship mutex, calls `look_soon(repo)` so the next tick (within 4 seconds) carries it out, and
returns. It never pushes. While the entry has a `want`, `ship` and `rollback` are refused (`a deploy to <name> is in
progress: wait a few seconds`), and the page shows "deploying".

| Action | Allowed when | Effect |
|---|---|---|
| `ship` | the entry is not watch-only; `sha` equals the newest landed commit (the page showed it); the move gate passes | `want` = `sha`, `deploy`, by the owner; notice and offer cleared |
| `rollback` | `sha` equals the entry's `offer` (offers exist only on entries that are not watch-only); not on the never-ship list | `want` = `sha`, `rollback`, by the owner; notice cleared |
| `dismiss` | a notice is set (also on the never-ship list) | notice and `replace` cleared. The offer retains its warning and stays, so the row keeps its Roll back until a newer deploy is recorded |

At level `local`, `ship` and `rollback` are refused (`forge does nothing at Local: set the project to Pull request or
Land on main`). A deploy carried out while a watch runs replaces that watch (the old deploy never becomes good). Refusals return the
sentence as a 400, so the dialog shows it; an agent caller gets C2a's 403. On success the route returns the ship state,
like Resume and Accept.

### 5. Reading health and the live commit

*   **Health check** (OD9): `curl`, run by forge's process with its own environment (no fence, no credential), with
    no curl config file, no redirects, a 10-second limit, a 1 MB limit (a larger answer fails the check), `http` and
    `https` only. Healthy: curl
    succeeds and the code is 200 to 299. The result kept is "healthy", `HTTP <code>` or `no answer: <curl's error
    line>`. The answer's text is used only to find a commit and is then dropped. `curl` missing → "curl is not
    installed" (a failed check).
*   **Live commit, environment named** (OD5): the newest deployment for the environment and its newest status;
    `success` gives its `sha`. A failed call, or a newest status other than `success`, gives "unknown" for this look.
    The health answer's commit is not used then.
*   **Live commit, no environment:** from a healthy answer only: `pushed` when the answer contains it, else the first
    40-character lowercase hex string in it, else unknown.

### 6. Telling the owner

*   **Release tab:** one banner per deploy notice (§7).
*   **Needs you:** each repository in `GET /api/repos` gains `ship.deployText`: the first notice's text, or null.
    Needs you lists one row per repository where it is set, `<repo>: a deploy needs you`, with the text, linking to
    its Release tab.
*   **Briefing:** the briefing agent already reads `GET /api/repos`; its instruction (`orchestrator::wake_briefing`)
    adds "deploy notices" to the list of what waits for the owner. No new route or data path.

### 7. Screens

All from existing Pyre parts (`Card`, `List`/`ListRow`, `Button`, `Dialog`, `Input`, `Select`, `Banner`). Mockup
approval is waived for this run (owner, 2026-11-28; recorded under Mockups).

*   **Release tab, card "Deploys"** (below "Ship policy"): one `ListRow` per entry.
    *   Title: the name and branch ("production → production").
    *   Meta: the moving rule ("after each landing", "when you press", "deploys from main: every landing goes live"),
        then the state, by the "Row states" strings of the Implementation Plan: `want` set → `deploying <short>` (the
        wanted commit); otherwise by phase: `""` → `nothing deployed yet`, `waiting` → `waiting for the host to run
        <short>`, `watching` → `watching (<m> of <n> minutes), <health>`, `good` → `good: <short>`, `unknown` →
        `cannot judge <short>`, `alert` → `alert: <n> failed health checks`; plus `last good <short>` when `good` is
        set.
    *   Actions: `Ship to <name>` (secondary; not on watch-only entries; disabled while deploying), `Roll back to
        <short>` with the offer (ghost; only while an offer is set, also after Dismiss; disabled while deploying),
        **Edit** and **Remove** (ghost).
    *   A pending rollback reads `rolling back to <short>` instead of `deploying <short>`.
    *   Under the list: **Add deploy** (secondary), and the hint "Automatic rollbacks stop at paths on the ask list:
        make sure your database migrations folder is on it." Below `main`, a line says "Forge moves deploy branches
        forward only at Land on main; at Pull request it still watches what is live, and your Roll back works; at Local
        it does nothing".
*   **Add deploy / Edit** opens a `Dialog`: Name, Branch, Health URL, GitHub environment (optional; help "the
    environment your host reports to GitHub, for example Production"), Watch minutes, Failed checks before an alert
    (`Input`s), and Moves (`Select`: `After each landing` or `When I press Ship to <name>`; replaced by the line `Every
    landing goes live here` when the branch is the base). Primary **Save** sends the whole policy (C2a's `policyNow`,
    so every save carries all edits on screen); a refusal shows in the dialog. Edit opens the same dialog filled in;
    the name is read-only there.
*   `Ship to <name>` opens a `Dialog`: the newest landed commit (short sha and its task), and `this commit failed on
    <name>` when it is that entry's failed commit; its primary, also `Ship to <name>`, posts `{ name, branch, action: "ship",
    sha }`.
    Without a newest landed commit, or when it is already the entry's source: "Nothing new to ship" and only Close.
*   **Roll back** (from a banner or the row) opens a `Dialog`: `Roll back <name> to <short>?` and the notice's text
    (which names the ask-list files a rollback would undo); primary `Roll back to <short>` posts `{ name, branch, action:
    "rollback", sha }`.
*   **Notice banners:** one `Banner` (danger) per entry with a notice, with its text; actions `Roll back to <short>`
    (the offer) when there is an offer, and **Dismiss**.
*   **One lit button:** the first notice banner's Roll back, or else the open dialog's primary; every other button on
    the tab is secondary or ghost (C2a's rule for its banners).

### 8. Safety summary (what C3 adds to C2a §11 and C2b §8)

| Rule | Where it is enforced |
|---|---|
| Forge pushes only checked files to a deploy branch | every deploy's source is the newest landed commit or a last good commit; a same-files commit's tree is checked equal to the source's before the push |
| One place pushes | only the look's deploy pass calls `deploy`; the owner's buttons and the alert record a want |
| Never force; no rewrite | normal pushes only; a same-files commit sits on top of the branch head; argument test |
| Never the base, never `forge/…`, never a protected branch | validation refuses `forge/…` branches; the base is allowed only as a watch-only entry, which never pushes; the deploy guard before every push allows only a configured non-watch-only deploy branch; `protection` before every deploy push |
| A branch that moves on the press moves only on the press or a rollback | `auto` false entries get a `deploy` want only from `deploy_action`; forge's own rollbacks only under the alert table's rules |
| Rollback pre-authorized only when no ask-list path is undone | `temper::touches(good, source)` before an automatic rollback; otherwise an offer |
| The exact failed commit is not redeployed on its own | automatic moves skip `failed` |
| Someone else's push is never replaced unseen | every deploy, rollbacks included, stops at a head that is not forge's own and asks; only the owner's next press replaces it, and the log names it |
| No credential leaves forge | `curl` sends none; GitHub reads use the owner's `gh` login in forge's process, as C2a |
| Nothing deploys for a never-ship project; nothing moves forward for a held one | the rules of §2 before recording and before carrying out a want |
| Run once | "already has the files" skips the push; a want survives a crash, is cleared only with its result, and is carried out once |
| No host answer stored | only the status code and the commit found are kept |

## Alternatives Considered

### Alternative A: Deploy tags instead of branches

*   **Pros**: A tag names one exact commit.
*   **Cons**: Moving a tag is a forced update; common hosts deploy from branches.
*   **Reason for rejection**: Moving a tag is a forced update, which forge never does.

### Alternative B: Roll back by reverting commits (`git revert`)

*   **Pros**: A familiar history.
*   **Cons**: A revert of several commits can conflict, and its result is a set of files nobody checked.
*   **Reason for rejection**: A same-files commit puts back exactly the files that ran healthy; forge checks the tree.

### Alternative C: Roll back by resetting the deploy branch (a force push)

*   **Pros**: The branch looks as before.
*   **Cons**: A force push, which forge never does; it also hides what happened.
*   **Reason for rejection**: Breaks "never force".

### Alternative D: Trigger host deploys through their APIs (Q7 c)

*   **Pros**: Works for hosts that cannot deploy from git.
*   **Cons**: Needs a host token in forge, and a deploy command runs agent-editable code with it.
*   **Reason for rejection**: It would put a host credential in forge's process, used by code agents can edit; branch
    deploys need no new secret (Goals). The company plan's Q7 also chose (a).

### Alternative E: Keep health checking after the window

*   **Pros**: Catches late failures.
*   **Cons**: Without the error tracker, a later failure is not tied to a deploy, so it cannot drive a rollback; it
    only adds polling.
*   **Reason for rejection**: C4's tracker covers live errors; C3 follows the plan's watch window.

### Alternative F: Push from the owner's request directly

*   **Pros**: The owner sees the push's result in the dialog.
*   **Cons**: A second place that pushes, racing the look, and a new lock held during network work.
*   **Reason for rejection**: C2a's Resume and Accept already record the owner's intent and call `look_soon`; deploys do
    the same, and a refusal comes back as a notice seconds later.

### Alternative G: Pause landing while a watch-only environment is failing

*   **Pros**: For a host that deploys main itself, no new landing would go live on top of a failing one.
*   **Cons**: Changes C2b's landing rules from the deploy side; a failing health check from an unrelated outage would
    stop all work.
*   **Reason for rejection**: The notice tells the owner, who can set the project to Pull request in one step; listed
    for later if alerts on main turn out common.

## Risks and Mitigations

The ratings are the author's estimates.

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Agent-written app code fakes a healthy answer and a commit | Low / medium | Naming the environment makes forge read the live commit only from the host's GitHub deployments (OD5); a fake answer only defeats a rollback, it pushes nothing; accepted |
| Agent-written app code fakes failures | Low / low | It can only cause a rollback to files that ran healthy before; the commit is then marked failed |
| A rollback runs old code on a newer schema | Low / high | Rollback is automatic only when no ask-list path (migrations included) is undone; otherwise the owner decides; the card reminds the owner to list their schema folder |
| A later commit still carries the bug that failed | Medium / low | It fails its own window and is rolled back the same way; each time the owner gets a notice |
| The host is slow or never deploys | Medium / low | The window's length as a deadline, then `unknown` and a notice; never a rollback |
| A wrong environment name | Medium / low | A misspelled name never gets `success`, and another environment's name shows a different live commit; either way the deploy ends `unknown` with a notice |
| Someone deploys production by hand, or main moves from outside | Low / medium | A live commit other than forge's stops judging and tells the owner |
| A network blip triggers an alert | Medium / medium | `alertAfter` checks in a row (default 3, three minutes) |
| GitHub is down when a rollback is due | Low / high | The want is kept and tried again for 5 looks before the owner is asked |
| The machine sleeps or forge stops during a window | Medium / medium | A restart, or a gap of more than 15 minutes, restarts the window; nothing is marked good without watching |
| The owner's admin login bypasses branch protection | Low / medium | `protection` before every deploy push; protected branches are refused |
| A crash between a push and its record | Low / low | The want survives; the next look finds the branch already has the files and records it |
| The newest landed commit scrolls out of the 300-step log | Low / low | Only if more than 300 steps pass with no deploy pass reading it; Ship to production then shows "Nothing new to ship" until the next landing (a shortcut comment in the code) |
| A slow deploy pass delays the next look | Low / low | Normally a few seconds; with every host down, up to 5 entries × 10 s of `curl`; with GitHub slow, each `gh` call may take up to its 2-minute limit, so a look can take several minutes; the gap rule's 15 minutes stays above that, and `follow` and `poll_prs` of the next look start that much later |
| GitHub's rate limit | Low / low | Two `gh` calls per entry per look with an environment, only while waiting or watching |
| The health URL points inside the owner's network | Low / low | Only the owner sets it; no redirects; no credential; the answer is not stored |

## Non-Functional Requirements

*   **Security:** as C2a and C2b; deploy pushes go only to configured, unprotected, non-base, non-`forge/` branches,
    with checked files; no new credential.
*   **Reliability:** every push in one place, logged and safe to redo; wants survive crashes and passing failures.
*   **Performance:** a deploy pass costs one `curl` (10 s at most) and at most 2 `gh` calls per entry that waits or is
    watched, per look, in the look's background task; nothing in the 4-second team step waits for it.
*   **Compatibility:** projects without deploy entries behave as in C2b. Going back to the C2b version: remove every
    deploy entry first (its `Ship` refuses the `deploys` key, so the ship file would be unreadable and shipping would
    wait).

## Additional Resources

*   [forge-company.md](forge-company.md) §3 "Deploys (Q7 a)", CUJ 3, Phase C3.
*   [forge-company-c2a.md](forge-company-c2a.md) and [forge-company-c2b.md](forge-company-c2b.md).

## Future Improvements

*   The error tracker in the watch window, and fix tasks from alerts (C4).
*   Phone notifications for deploy notices, including the urgent one for a failed rollback (C5).
*   Q7 (b) or (c), if the owner picks them for a host that cannot deploy from git.
*   Pausing landing while a watch-only environment fails (Alternative G).

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Three phases, each ending with a checkpoint. Heavy commands (cargo, e2e) run one at a time on this machine (CLAUDE.md
"one heavy job at a time"). Forge's own gate and checks are never run on forge (CLAUDE.md "Forge is not used on
itself"). Behaviour is in the Technical Plan; this section gives files, signatures, exact rules, strings and tests.

### Dependencies on C2b (being built as of 2026-12-02)

C3's Phase 1 starts after C2b's Phase 1 is committed, and C3's Phase 2 after C2b's Phase 2 (C3 edits the same
Release.tsx and copies `landing.e2e.ts`'s setup). Before starting, the builder re-reads the C2b parts below in the
built code. If C2b's build changed one, the C3 build follows the built version and notes it in its Build notes; the
two rows marked "required" are checked first, and if the built code lacks them, C3 adds them in `release.rs` (the same
file) as part of item 1:

| C2b part | C3 use |
|---|---|
| `shipping(repo)` returns the ship file when the level is `main` | the move gate |
| **Required:** both `land` log writes (`land`'s own and `follow`'s after a crash) have `kind` "land", `status` "done", `sha` the landed commit and `task` (the task id, or none for a hand-started job) | `newest_landed` |
| `fn protection(g: &Github, slug: &str, base: &str) -> Result<Option<String>>` (C3 passes a deploy branch as `base`) | Technical Plan §2 step 2 |
| **Required:** `protection`'s branch call counting GitHub's "Branch not found" answer as "no classic protection" (C3 adds this if missing; C2b's own calls are for the base, which exists) | a first deploy to a new branch |
| `tick` running `follow` then `poll_prs(&SharedJobs, …)` in one background task per project | the deploy pass runs after them in the same task |
| `Ship.ci` written only when not default (`skip_serializing_if`) | the same pattern for `Ship.deploys` |
| C2a's argument test as C2b extends it | extended again |
| The fake `gh`'s `protect` and `fail-protection` commands (C2b) inside the per-repository state `state.repos[<o/r>]` (C2a) | D18, D24 |
| `landing.e2e.ts`'s setup: never-ship list, repository, fake GitHub, then on the Release tab Required checks and Land on main | `deploy.e2e.ts` step 1, with "No CI" instead of a required check |
| Release.tsx's level options, `policyNow` and the CI rows | the Deploys card saves through `policyNow` |
| If the C2b build extracts a helper for its forge-authored `commit-tree` (its `update`), `same_files_commit` uses it | item 1 |

### Exact rules

*   **Validation** (`set_policy`, before any other work): at most 5 entries; `name` 1 to 30 characters of ASCII
    letters, digits, space, `-`, `_`, unique; `branch` passes `git check-ref-format --branch` (C2a's existing
    `crate::store::git(.., ["check-ref-format", "--branch", b])`), is not `forge`, does not start with `-` or `forge/`,
    is unique, and among the entries' branches, the base and `forge`, no name starts with another followed by `/` (in
    either direction: base `release/v1` refuses a branch `release`); `healthUrl` required, starting with
    `http://` or `https://`, at most 500 characters, no spaces or control characters, no `@` before the first `/` after
    `://`; `environment` empty or 1 to 100 characters of ASCII letters, digits, space, `.`, `-`, `_`; `watchMinutes` 1
    to 1440; `alertAfter` 1 to 60. Every refusal reads `<name>: <rule>` with the rule texts of "Exact strings".
*   **Where the states are filtered on save:** every `set_policy` write path (C2a's raise `edit`, the plain `with_ship`
    branch, and C2b's `pr` → `main` path) keeps only the `ShipFile.deploys` states whose name and branch match an entry.
*   **curl arguments:** `curl -q -s -S --max-time 10 --max-redirs 0 --proto =http,https --max-filesize 1048576 -o -
    -w "\n%{http_code}" <url>` (`-q` must come first: it skips `~/.curlrc`). The last line of the output is the code;
    the rest is the answer. A larger answer makes curl fail (exit 63): a failed check.
*   **GitHub reads,** through C2a's `gh(g, args, None)` (its 2-minute limit applies): `gh api
    "repos/<slug>/deployments?environment=<environment, spaces as %20>&per_page=1"` → `[{ id, sha }]`; then `gh api
    "repos/<slug>/deployments/<id>/statuses?per_page=1"` → `[{ state }]`.
*   **Fetching a deploy branch's head:** `git fetch` with C2a's `FETCH` options (which include
    `--no-write-fetch-head`) and the refspec `refs/heads/<branch>` (no `+`, no destination): it writes no ref; the
    sha comes from `ls-remote`. `SAFE_GIT` has `gc.auto=0`, so the fetched objects stay until the step ends.
*   **Lasting refusals:** protected branch, the tree check, someone else's head (any want, unless the head equals the
    entry's `replace`), a rule of Technical Plan §2's table failing, the deploy guard. **Passing failures:** protection
    unreadable, `ls-remote`, fetch, `commit-tree` or push errors, a rejected push. `const DEPLOY_TRIES: u32 = 5`.
*   **Gap** (phase `waiting` or `watching` only): `checked` < `*release::STARTED` (this process's start, which C2a
    already has), or `now - checked` > 900 seconds.
*   **Log steps** use C2a's `step_started` / `step_end` / `record`. Deploy and rollback steps fill `sha` (the pushed
    commit, or `head` when it was already there), `branch` (the deploy branch) and `note` (starting `<name>: `);
    `watch` and `alert` steps have `status` "done", the outcome in `note` ("good", "unknown", or the alert note), and
    `branch`. `forges_head` matches `sha` and `branch` of `deploy`/`rollback` steps.
*   **Short shas** in every string are C2a's `short()` (10 characters). In alert strings `<short>` is the failing
    deploy's `source`; in the "now runs" string the first `<short>` is the live commit and the second the `pushed`
    commit; `<good>` is the short form of the last good commit.

### Exact strings

`<n>`, `<name>`, `<short>` and similar are filled in; "or" separates alternatives.

| Name | Text |
|---|---|
| Card title | `Deploys` |
| Card hint | `Automatic rollbacks stop at paths on the ask list: make sure your database migrations folder is on it.` |
| Below main | `Forge moves deploy branches forward only at Land on main; at Pull request it still watches what is live, and your Roll back works; at Local it does nothing` |
| Moves options | `After each landing`, or `When I press Ship to <name>`; for the base: `Every landing goes live here` |
| Row moving rule | `after each landing`, `when you press`, or `deploys from <base>: every landing goes live` |
| Row states | `nothing deployed yet`; `deploying <short>`; `rolling back to <short>`; `waiting for the host to run <short>`; `watching (<m> of <n> minutes), <health>`; `good: <short>`; `cannot judge <short>`; `alert: <n> failed health checks` |
| Row extra | `last good <short>` |
| Health results | `healthy`; `HTTP <code>`; `no answer: <curl error>`; `curl is not installed`; `forge was not watching for <n> minutes: the window starts again` |
| Buttons | `Add deploy`; `Edit`; `Remove`; `Save`; `Ship to <name>`; `Roll back to <short>`; `Dismiss`; `Close` |
| Ship dialog | `<short> · <task id> <task title>` (or `<short>` alone when the landed commit has no task); `this commit failed on <name>`; `Nothing new to ship` |
| Roll back dialog | `Roll back <name> to <short>?` (then the notice's text) |
| Validation rules (after `<name>: `) | `a health URL is needed: forge judges a deploy only by it`; `the name is used twice`; `use at most 30 letters, digits, spaces, - or _`; `<branch> is not a branch name`; `forge/ branches are forge's own`; `<branch> is used twice`; `<branch> and <other> cannot both exist in git`; `the health URL must start with http:// or https:// and hold no password`; `the environment name may hold letters, digits, spaces, . - _ (at most 100)`; `watch minutes must be 1 to 1440`; `failed checks before an alert must be 1 to 60`; and, before any entry, `at most 5 deploy lines` |
| Refusal: protected | `GitHub protects <branch> (<how>): forge never pushes to a protected branch`, where `<how>` is "branch protection" or "a ruleset" |
| Failure: protection unreadable | `forge could not read GitHub's protection of <branch>: <error>` |
| Refusal: tree check | `forge's commit for <name> does not have <short>'s files; nothing was pushed` |
| Refusal: someone else's head | `<branch> holds <short>, which forge did not push: press Ship to <name> again to replace it`; for a rollback `<branch> holds <short>, which forge did not push: press Roll back again to replace it` |
| Refusal: deploy guard | `forge pushes only to the deploy branches of your deploy lines, never <branch>` |
| Refusal: stale page | `the newest landed commit changed since this page showed it: look again` |
| Refusal: no offer | `there is no rollback to <short> on offer for <name>: look again` |
| Refusal: in progress | `a deploy to <name> is in progress: wait a few seconds` |
| Refusal: below main (ship) | `forge moves deploy branches forward only at Land on main` |
| Refusal: watch-only ship | `<name> deploys from <base>: forge does not ship to it` |
| Refusal: no notice | `there is no notice on <name>` |
| Refusal: unknown entry | `there is no deploy line named <name>` |
| Refusal: unknown action | `unknown action <action>: use ship, rollback or dismiss` |
| Refusal: at Local | `forge does nothing at Local: set the project to Pull request or Land on main` |
| Notice: host silent | `forge cannot tell whether the host runs <short> on <name>: name its GitHub environment, or make the health URL answer with the commit` |
| Notice: host runs another (waiting) | `the host has not run <short> on <name> after <n> minutes` |
| Notice: another commit live (watching) | `<name> now runs <short>, not forge's <short>: forge stops judging it` |
| Notice: alert | `<name> fails its health check since <short>; forge did not roll back: <why>` |
| Alert `<why>` | `forge never rolls <base> back itself`; `this deploy was itself a rollback`; `no earlier commit passed its watch here`; `forge pushes nothing on its own while the project is held` (or `… while the project is below Land on main`, or `… while Stop everything is on`); `rolling back to <good> would undo <files> on the ask list`; `forge could not list what rolling back to <good> would undo (<error>)`; a refusal's reason |
| Notice suffix with an offer | `(rolling back undoes <files> on the ask list)`, when the touches check lists files and the `<why>` does not already name them |
| Notice: rolled back | `<name> was rolled back to <good> after <n> failed health checks of <short>` |
| Notice: deploy refused | `forge could not deploy <short> to <name>: <reason>` |
| Needs you row | title `<repo>: a deploy needs you`; button `Open Release` |
| Log steps | `deploy started`, `deploy done`, `deploy failed`; `rollback started`, `rollback done`, `rollback failed`; `watch` (note `good` or `unknown`); `alert` |
| Log notes | `<name>: <short>`; `<name>: <short> was already on <branch>`; `replaces <short>, which forge did not push`; `the owner shipped it`; `the owner rolled it back`; alert: `<name>: <n> failed health checks of <short>` |
| Commit messages | `Deploy <short> to <name> (forge)`; `Roll back <name> to <short> (forge)` |
| Briefing instruction | `what waits for the owner (decisions, stuck tasks, open proposals, deploy notices)` |

### Phase 1: the engine

#### 1. `app/src/release.rs` (Modify)

*   **Types.** `Deploy { name: String, branch: String, health_url: String, environment: String, watch_minutes: u32,
    alert_after: u32, auto: bool }` (derives `Clone, Debug, Serialize, Deserialize, PartialEq`; `#[serde(rename_all =
    "camelCase", deny_unknown_fields, default)]` as `Ship` has, so a PUT may leave fields out; a hand-written `Default`
    with watch 30 and alert 3); `Ship.deploys: Vec<Deploy>` with
    `#[serde(default, skip_serializing_if = "Vec::is_empty")]`, and `deploys: vec![]` in `Ship`'s hand-written
    `Default`. `Good { source: String, at: i64 }`; `Want { sha: String, kind: String, by: String, tries: u32 }`;
    `DeployState { name, branch, pushed: Option<String>, source: Option<String>, kind: String, since: i64, live_at:
    Option<i64>, checked: i64, fails: u32, phase: String, health: String, good: Option<Good>, failed: Option<String>,
    want: Option<Want>, notice: Option<String>, offer: Option<String>, replace: Option<String>
    }` (camelCase, every field
    `#[serde(default)]`); `DeployState`, `Good` and `Want` derive `Clone, Debug, Default, Serialize, Deserialize`
    (`ShipFile` is cloned and defaulted); `ShipFile.deploys: Vec<DeployState>` (`#[serde(default)]`).
*   **Validation** in `set_policy` and the state filtering on its write paths ("Exact rules"); lowering to `local`
    also clears every entry's `want`.
*   **`fn move_gate(f: &ShipFile, repo) -> Result<()>`**: level `main`, not `held`, no never-ship problem, no method
    problem; the error is the bare sentence (C2a's reason without `ship`'s `MERGE_WAIT:` prefix; for `held`, the held
    reason) or the below-main refusal. It never calls `hold` (callers may hold the ship mutex). **`fn want_allowed(f,
    repo, want: &Want) -> Result<()>`**: the table of Technical Plan §2, plus the at-Local refusal for the owner's wants
    (uses `move_gate`, `never_ship_problem`, `crate::jobs::stopped()`); it reads files and runs `git config` but takes
    no lock, so it is safe inside `with_ship`.
*   **`pub fn newest_landed(f: &ShipFile, repo) -> Option<(String, Option<String>)>`** (main.rs calls it): none without
    `followed`; else the
    latest `land` step with status `done` whose `sha` `followed` contains, with its `task`.
*   **`fn forges_head(f: &ShipFile, st: &DeployState, head) -> bool`**: Glossary "Forge's own head" ("Exact rules",
    log steps). Both `newest_landed` and `forges_head` carry `// shortcut: reads the 300-step log; keep the sha in its
    own field if the log ever scrolls past it between deploy passes.`
*   **`fn health(url, pushed: Option<&str>) -> (bool, Option<String>, String)`** (healthy, commit, result text):
    "Exact rules" and Technical Plan §5 (the commit only from a healthy answer, `pushed` first); `#[cfg(test)]`
    records each argument list in a `CURL_CALLS` list for the arguments test.
*   **`fn live_commit(g, slug, entry, from_health: Option<String>) -> Option<String>`**: with an environment, the
    GitHub reads only; else `from_health`.
*   **`fn git_out_env(repo, g, args, env: &[(&str, &str)]) -> Result<String>`**: C2a's `git_out` with extra
    environment variables (`git_out` becomes `git_out_env(.., &[])`); C2b's `update` can use it for its own
    forge-authored
    `commit-tree`. **`fn same_files_commit(repo, g, source, head, message) -> Result<String>`**: `commit-tree
    <source>^{tree} -p <head> -m <message>` through `git_out_env` with `GIT_AUTHOR_NAME`/`GIT_COMMITTER_NAME` `forge`
    and `…_EMAIL` `forge@localhost`; returns the commit, or an error for a `commit-tree` failure.
    `#[cfg(test)] static WRONG_TREE: Mutex<Option<String>>`: when set, the commit is written
    from that tree instead (D6).
*   **`enum Outcome { Done { pushed: String, note: String }, Lasting { reason: String, replace: Option<String> },
    Passing(String) }`; `fn deploy(repo, g, slug, entry: &Deploy, want: &Want, st: &DeployState, f: &ShipFile) ->
    Outcome`**: Technical Plan §2 steps 1 to 6; it writes only log steps. It runs the tree check itself after
    `same_files_commit` (a mismatch is `Lasting` with the tree-check text; an error from `same_files_commit` is
    `Passing`). The deploy guard of step 6 takes `lock(repo)` and calls `load(repo)` directly (as `accept_github` does;
    `with_ship` always writes), then checks the branch and `want_allowed`.
*   **`pub fn deploys(repo, g) -> Result<()>`**: Technical Plan §3; returns at once without entries, at level `local`,
    or on a never-ship problem; `slug(repo)?`, and with no origin it returns at once after one `eprintln`. For each
    entry it reads the state once, does its network work, then writes through `with_ship`:
    re-load, check the entry still matches, change only that step's fields (the rules of Technical Plan §3, "Each
    change of state"). The result of a want (`Done`, `Lasting`, `Passing`) is recorded in one `with_ship` closure
    (Technical Plan §2 step 7 and §3 step 1). `fn alert(...)` holds the table of §3 and runs inside the closure that
    sets phase `alert`; the touches check runs before that closure (it starts a process). `#[cfg(test)] thread_local! {
    static BETWEEN_READ_AND_WRITE: RefCell<Option<Box<dyn Fn()>>> }` is called after an entry's network work (health,
    live commit, or `deploy`) and before its `with_ship` write; `Fx::between_read_and_write(f)` sets it (as C2b's
    `BETWEEN_FETCH_AND_PUSH`).
*   **`pub fn deploy_action(repo, name, branch, action, sha: Option<String>) -> Result<()>`**: Technical Plan §4; the checks
    (`want_allowed` included) and the write happen in one `with_ship` closure; then `look_soon(repo)`. Refusals use the
    "Exact strings" texts.
*   **`pub fn deploy_text(f: &ShipFile) -> Option<String>`** for the repository list.
*   **`tick`**: inside the background task, after `poll_prs`, `if let Err(e) = deploys(&repo, &g) { eprintln!(…) }`.
    Which projects are looked at does not change.
*   **`protection`** (C2b's): its branch call treats an error whose text contains "Branch not found" as "no classic
    protection" (if the built C2b does not already). A missing repository or lost access gives other errors, which stay
    "unreadable". A classic rule with a name pattern can cover a branch that does not exist yet; forge may then create
    that branch with the owner's login (accepted, like the seconds between the check and the push).
*   **Fixture** (C2a's `fixture` module): `fixture::new()` forces `let _ = *STARTED;` before writing any state.
    `Fx::landed(&self, file) -> String` reuses `Fx::github_commit` (clone, commit, push to the bare `main`), then
    `fetch_base`, `update-ref refs/forge/github/main <sha>`, and `record`s a `land` step with status `done`, that `sha`
    and a task id. Level `main`: `fx.raise()`, then `with_ship(|f| f.policy.level = "main".into())`. `Fx::host(&self)
    -> Host` starts `node <CARGO_MANIFEST_DIR>/../test/e2e/fake-host.mjs <dir>` (as `fake_gh()` finds the fake `gh`),
    reads its port and kills it on drop; `Host` keeps the bare repository path; `Host::set(name, branch, status,
    commit: bool, extra: &str)` writes `<dir>/<name>.json`; `Host::url(name)`. Time is moved by editing `since`,
    `liveAt` and `checked` in the ship file. "No push" checks look for `push` anywhere in a `GIT_CALLS` argument list
    (C2a's push starts with `-c push.gpgSign=false`).
*   **Tests** (C2a's fixture, the fake `gh` and the fake host). IDs for the checkpoint and the diff review:
    - **D1** Validation: each rule refuses with its "Exact strings" text (six entries; a duplicate name; a `forge/x`
      branch; `prod` and `prod/eu`; a branch `main/x` with base `main`; no health URL; `ftp://`; a URL with `user:pw@`;
      watch 0; alert 61); a valid entry saves; the saved `policy` object of a file with no entries has no `deploys`
      key; editing an entry's watch minutes keeps its `good`; changing its branch or removing it drops its state.
    - **D2** First deploy to a new branch: an automatic `staging` entry, one landed commit `L1`, and the fake `gh`
      answering the branch call with 404 for the missing `staging`; `deploys` pushes `L1` to a new `staging` branch on
      the bare repository; state `waiting`, `pushed` = `source` = `L1`, no `want` left; log `deploy started` and
      `deploy done` with `branch` `staging`.
    - **D3** Watch to good: the fake host reports `L1` with status 200; the next pass sets `watching`; with `liveAt`
      moved back past `watchMinutes` (and `checked` recent), the pass after sets `good`, `good.source` = `L1`, a
      `watch` step with note "good". With `fails` 1 at that moment, the phase stays `watching`.
    - **D4** Automatic move waits: a second landed commit `L2` while staging is `watching` → no push; the pass that sets
      `good` also pushes `L2` (step 7 runs after step 6; a fast-forward).
    - **D5** Same-files commit: after a rollback (the branch head is forge's rollback commit), deploying `L3` writes a
      commit whose only parent is that head and whose tree equals `L3`'s, authored `forge`; the old head is an ancestor
      of the pushed commit.
    - **D6** Tree check: with `WRONG_TREE` set, `deploy` returns `Lasting` with the tree-check text and nothing is
      pushed.
    - **D7** Already there: the branch head already has the source's tree → no argument list with `push`, state
      recorded with `pushed` = head, one `deploy adopted` step with `sha` = head and the "was already on staging" note.
    - **D8** Automatic rollback: production (`auto` false) with `good.source` = `L1`; `deploy_action(ship, L2)` then a
      pass deploys `L2`; the host reports `L2`, then status 500 for `alertAfter` passes → in the same pass a commit on
      top of `production` with `L1`'s tree and one parent is pushed; log `rollback done`; notice "production was
      rolled back to <L1 short> after 3 failed health checks of <L2 short>"; state `kind` `rollback`, `phase`
      `waiting`, `failed` = `L2`, no `want`.
    - **D9** Rollback across an ask path: `L2` adds `migrations/0001.sql` → no push; the notice has the `<why>` naming
      the file and `offer` = `L1`; `deploy_action(rollback, L1)` records the want and the next pass pushes the rollback;
      `deploy_action(rollback, other)` is refused with the no-offer text. After Dismiss the offer stays and
      `deploy_action(rollback, L1)` still works; a newer deploy clears the offer. With the fixture's failing `touches`
      (C2a's `touches-fails` file), the notice has the "could not list" `<why>` and the offer.
    - **D10** No last good: production's first deploy fails → the alert notice with `<why>` "no earlier commit passed
      its watch here", no push.
    - **D11** Failing rollback: a `rollback` deploy that fails its checks → the alert notice with `<why>` "this deploy
      was itself a rollback", no second rollback; `failed` is still the forward commit that failed first, `good` is
      cleared; after Dismiss, an automatic entry does not move back to that failed commit.
    - **D12** Watch-only: at level `pr` an entry on `main` is left alone (no reads, no notice); at level `main`, with
      `environment` "Production", `Fx::landed` → the pass records the landed commit as `waiting` with no push; a fake
      `gh` deployment with `success` for it → `watching` at that pass, counting starts at the next; failures → the
      alert notice with `<why>` "forge never rolls main back itself"; no argument list with `push` for that entry at any
      time. With `fails` 2 (of 3) a new landing keeps `fails` 2; its `success` deployment makes it live while the host
      answers 500, and the first failed check after that raises the alert (logged; the first notice stays). No offer is
      ever set for it, so `deploy_action(rollback, …)` is refused; `deploy_action(ship)` is refused
      with the watch-only text.
    - **D13** Failed commit and notices: staging rolled back after `L2` failed; no move while the notice waits;
      `deploy_action(dismiss)`; the next pass does not deploy `L2` (its failed commit); `L3` lands → deployed.
    - **D14** Live commit unknown: the host answers 200 with no commit and no environment → stays `waiting`; past the
      window → `unknown`, the "host silent" notice; no rollback after failures; `good` unchanged.
    - **D15** GitHub live commit: with `environment` "Production" and the fake `gh`'s newest deployment for `L1` with
      status `success`, the live commit is `L1` even when the host's answer names another commit; a newest status
      `in_progress` gives unknown.
    - **D16** Another commit live: while watching, the host reports a commit other than `pushed` and `source` →
      `unknown` with the "now runs" notice; no rollback. A host answering `commit: false` with `extra` set to the
      `source` of a same-files commit counts as live.
    - **D17** Rules: at level `pr` → no automatic move and `deploy_action(ship)` refused with the below-main text;
      held or `gate: false` → refused with C2a's sentence for that reason (the project is not held by the deploy
      code); an alert while held or at level `pr` gives the alert notice with the "pushes nothing on its own" `<why>`
      and the offer, and `deploy_action(rollback)` then works; never-ship → no pass at all, `ship` and `rollback`
      refused, `dismiss` still clears a notice. At level `local` with an open PR (so the look still runs), the pass
      reads
      nothing and pushes nothing; `ship` and `rollback` are refused with the at-Local text; lowering to `local` clears a
      pending want. With Stop everything on: no automatic move, an alert gives the
      Stop-everything `<why>` with the offer, and `deploy_action(ship)` still records the want and the next pass pushes
      it.
    - **D18** Protected: the fake `gh` protects `production` → the owner's want ends in the notice "forge could not
      deploy … GitHub protects production …", nothing pushed, `want` cleared at once; an automatic rollback refused by
      protection gives the alert notice with the protected text as `<why>` and the offer.
    - **D19** Stale page: `deploy_action(ship, L1)` after `L2` landed is refused with the stale-page text; unknown
      entry and unknown action are refused with their texts; `dismiss` with no notice is refused.
    - **D20** Crash (CUJ 6): a state with a rollback `want`, and the branch already holding the rollback's tree (pushed
      by hand in the test) → the next pass records the head without pushing, clears `want`, sets the "rolled back"
      notice.
    - **D21** Notice kept: a "rolled back" notice waits; the rollback deploy then ends `unknown` (host silent) → the
      notice is still "rolled back" and the outcome is in a `watch` step; `deploy_text` returns the notice; `dismiss`
      clears it.
    - **D22** Health parsing against the fake host: 200 with a commit → (true, Some); 200 with an `extra` hash before
      the `pushed` one → `pushed`; 500 with a commit → unhealthy and no commit; a closed port → "no answer: …";
      `/redirect` (302) → unhealthy, not followed.
    - **D23** Arguments: C2a's (and C2b's) argument test extended: push refspecs to a deploy branch are only
      `<sha>:refs/heads/<configured deploy branch>`; `deploy` with a `want` aimed at the base, at `forge/x` or at a
      branch no entry names returns `Lasting` with the deploy-guard text and no push; deploy fetches have no `+` and no
      destination; every `curl` call starts with `-q` and has `--max-redirs 0`, `--max-time 10` and `--proto
      =http,https`.
    - **D24** Passing failure: protection unreadable (the fake's `fail-protection on`) for a forge rollback → `want`
      kept with `tries` 1, no notice; four more passes → the alert notice with the refusal as `<why>` and the offer, and
      `want` cleared; with `fail-protection off` after two tries, the third pass pushes the rollback.
    - **D25** Pending want and stale writes: `deploy_action(ship)` while a want is pending is refused with the
      in-progress text; an entry removed from the policy while its want is carried out gets no state written back; an
      entry whose owner's want hit a passing failure while the old deploy is `watching` with `fails` at the threshold
      minus one: the next pass, failing again on the want, reads no health and raises no alert. With
      `BETWEEN_READ_AND_WRITE`: a Dismiss there is not undone by the pass; an owner's want written there is not replaced
      by the pass's automatic move; an owner's want written before an alert's write leaves phase `alert`, `failed` and
      the alert step, with no forge want and no notice.
    - **D26** Someone else's head: the bare `staging` branch gets a commit pushed by hand → the next automatic move
      ends in the someone-else's-head notice with no push and `replace` = that commit; `deploy_action(ship)` then
      pushes a same-files commit whose `deploy done` note has the "replaces" text. The same for production: the first
      `ship` ends in the notice, the second pushes. A forge rollback over someone else's head ends in the rollback
      variant of the notice with the offer kept, and the owner's Roll back then pushes. A head that is the `sha` of an
      earlier `deploy started` step on that branch counts as forge's own.
    - **D27** Gap: with `checked` moved back 20 minutes while `watching`, the pass restarts the window (`liveAt` = now,
      `fails` 0, the gap health text) and does not mark it good; with `checked` = `*STARTED - 1`, the same.

#### 2. `app/src/main.rs`, `app/src/orchestrator.rs` (Modify)

*   main.rs: `#[derive(Deserialize)] struct ShipDeploy { name: String, branch: String, action: String, #[serde(default)] sha:
    Option<String> }` and `async fn deploy_ship(caller: AgentCaller, UrlPath(id): UrlPath<usize>, Json(b):
    Json<ShipDeploy>) -> ApiResult`: `ship_owner_only(&caller)?` (agents get C2a's 403), `let r =
    root_str(&repo(id)?)`, then `blocking(move || { release::deploy_action(&r, &b.name, &b.branch, &b.action, b.sha)?;
    ship_state(&r) })`, as `resume_ship` and `accept_ship` do
    (refusals become 400 with the sentence). Route `POST /api/repos/{id}/ship/deploy`, registered beside the other ship
    routes. `ship_state` adds `"deploys": f.deploys` and `"newest": { sha, task: { id, title } | null } | null` (from
    `release::newest_landed`, the title from `team::load`). `list_repos_api`'s `ship` object gains `deployText`
    (`release::deploy_text`), and its unreadable-file branch `"deployText": null`.
*   orchestrator.rs: `wake_briefing`'s instruction reads "what waits for the owner (decisions, stuck tasks, open
    proposals, deploy notices)".
*   Tests (through `tools::call_api(&jobs, chief(), "POST", "/api/repos/0/ship/deploy", …)`, as main.rs's existing
    tests call routes): the route refuses an agent caller with 403; the GET carries `deploys` and `newest` after
    `Fx::landed`.

#### 3. `test/e2e/fake-host.mjs` (Create, executable, `#!/usr/bin/env node`)

*   `node fake-host.mjs <dir> [port]`: an HTTP server on `127.0.0.1` (port 0 when not given), printing `port <n>` on
    its first line. `GET /<name>` reads `<dir>/<name>.json` (`{ "repo": <bare repository path>, "branch": <branch>,
    "status": 200, "commit": true, "extra": "" }`): the live commit is `git --git-dir <repo> rev-parse
    refs/heads/<branch>` (the host "deploys" the branch at once; `null` when the branch is missing); it answers the
    given status with `{"commit": "<sha or null>"}` (with `extra`, that text placed before it, for D22); when `commit`
    is false, the body is the `extra` text, or `{"ok": true}` when it is empty (D14, D16). `GET /redirect` answers 302.
    Unknown names answer 404.
*   Used by the unit tests of item 1 and the e2e test of item 7.

#### 4. `test/e2e/fake-gh.mjs` (Modify)

*   `api repos/<o/r>/deployments?environment=<env>&per_page=1` (the slug from the path, as C2b's `api repos/…` calls;
    `env` passed through `decodeURIComponent`) → the newest deployment for that environment (`[{ id, sha }]` or `[]`);
    `api repos/<o/r>/deployments/<id>/statuses?per_page=1` → `[{ state }]`.
*   `api repos/<o/r>/branches/<b> --jq .protected` for a branch the bare repository lacks: exit 1 with "Branch not
    found (HTTP 404)" (as GitHub answers).
*   Test-only: `deployments add <o/r> <env> <sha> <state>` appends to `state.repos[<o/r>].deployments` a deployment with
    id `nextDeployment++` and one status.
*   C2b's `fail-protection` prints `fake gh: protection unavailable (HTTP 500)`, never "Branch not found", so D24's
    failure stays "unreadable".

**Phase 1 checkpoint:** `cargo test` (in `app/`) alone, then `node --test test/*.test.ts`. Goldfish diff review (EGM,
with the ponytail plugin's review checks: correct, safe, holds under load, tested, fast, lean). Commit locally on
forge's `main` (not pushed).

### Phase 2: the screens and the e2e proof

#### 5. `web/src/api.ts` (Modify)

*   `Deploy`, `DeployState`; `Ship.deploys?: Deploy[]`; `ShipState.deploys: DeployState[]` and `ShipState.newest: {
    sha: string; task: { id: string; title: string } | null } | null`; `Repo.ship.deployText?: string | null`.

#### 6. `web/src/views/Release.tsx`, `web/src/views/Inbox.tsx`, `web/src/views/RepoView.tsx`, `web/src/ui/company.ts`
(Modify)

*   Release.tsx: Technical Plan §7. `policyNow` carries `deploys`. The Ship dialog reads `newest` and the entry's
    `failed`; its primary posts `/ship/deploy` with `newest.sha`. The banners' Roll back opens the Roll back dialog
    (the notice's text), whose primary posts `rollback` with the entry's `offer`; Dismiss posts `dismiss`; the row's
    Roll back does the same with the offer. Ship to and Roll back are disabled while the entry has a `want`. Each
    action reloads the state from the route's answer.
*   Inbox.tsx: `InboxItem.kind` gains `"release"`; the `glyph` record gains `release: "stuck"`; one item per repository
    whose `ship.deployText` is set: `key` `deploy-${r.root}`, title `${r.name}: a deploy needs you`, detail the text,
    link `href.repo(r.id, "release")`, `at` `Date.now() / 1000` (as the team rows); the item's button reads `Open
    Release` (a branch beside the briefing one in the button's text).
*   RepoView.tsx: the Release tab's count is 1 when `held` or `deployText` is set.
*   company.ts: Release's purpose becomes "Ships and deploys each project by its ship policy (Release tab)."

#### 7. `test/e2e/fake/lead-deploy.json`, `test/e2e/fake/worker-deploy.json`, `test/e2e/deploy.e2e.ts` (Create)

*   `lead-deploy.json`: plans T1 "Add hello.txt" and T2 "Add notes.txt" (deps T1) only when `hello.txt` is missing and
    no task ref exists (as `lead-release.json`); otherwise nothing.
*   `worker-deploy.json`: adds `notes.txt` if `hello.txt` exists, else `hello.txt`; commits.
*   `deploy.e2e.ts`, one test, 10-minute timeout, recording a video, with a `finally` block as `release.e2e.ts` has
    (pause the team, cancel its jobs, PUT the policy at level `local` without `deploys`, restore the App settings, kill
    the fake host, remove the repository, the bare repository and the host folder):
    1. As `landing.e2e.ts` step 1 (never-ship list, repository, fake GitHub), except: on the Release tab choose "No CI:
       land after forge's own checks" under "CI before landing" (Required checks stays empty), then pick "Land on
       main"; the dialog shows "No CI: forge lands right after its own checks"; press "Land on main"; the log shows
       `set to Land on main`. Start `fake-host.mjs` on a temporary folder; `staging.json` and `production.json` point
       at the bare repository's `staging` and `production` branches, status 200.
    2. Add deploy "staging" (branch `staging`, health `http://127.0.0.1:<port>/staging`, watch 1, alert 2, After each
       landing) and "production" (branch `production`, `/production`, watch 1, alert 2, When I press).
    3. Team with `fake:lead-deploy`, `fake:worker-deploy`, `fake:verifier-pass`, started. As soon as T1 is `Review`
       with its PR open, pause the team (Release lands it anyway; T2 cannot start). When T1 is `Done` ("Landed on
       main"), within 30 seconds the bare `staging` branch is T1's commit and the staging row reads "watching".
    4. Press Ship to production; the dialog names T1's short commit and title; confirm. Within 30 seconds the bare
       `production` branch is T1's commit. Within 90 seconds both rows read "good".
    5. Resume the team; when T2 is `Done`, press Ship to production and confirm; within 30 seconds `production` is
       T2's commit; wait until the production row reads "watching"; then set `production.json` status 500. Within 40
       seconds: the release log has `rollback done`; the bare `production` head's tree equals T1's tree and its parent
       is T2's commit; the banner reads "production was rolled back to <T1 short> after 2 failed health checks of <T2
       short>"; Needs you has "<repo>: a deploy needs you". Set `production.json` back to status 200 (the rollback then
       goes live and is watched; the notice stays).
    6. Screenshots of the Release tab at 1440, 1024 and 390 px (no sideways scroll), with the banner and both rows.
    7. Dismiss; the banner is gone.

#### 8. Evidence: `docs/designs/forge-company-c3/evidence/` (Create)

*   `deploy.webm` (the recording of item 7, rewritten only with `FORGE_E2E_EVIDENCE=1`, as C2a's test does) and the
    screenshots of item 7 step 6.

**Phase 2 checkpoint:** `npx tsc --noEmit -p web`, `node --test test/*.test.ts`, `npx oxlint -c .oxlintrc.json
web/src`, `npm --prefix web run build`, then `npm run test:e2e` alone (the whole suite). Goldfish diff review. Commit
locally.

### Phase 3: docs and the manual run

#### 9. `README.md`, `CLAUDE.md`, `docs/designs/forge-company-c3.md` (Modify)

*   README: deploy lines, the watch window, the last good commit, rollback, what forge cannot see.
*   `docs/designs/forge-company-c3.md`: a "Build notes" section (deviations, what was not tested), as C2a's.
*   CLAUDE.md: "Decided, not built yet" marks C3 built and C4 next; the hard rule on pushing adds deploy branches (only
    a landed commit's files, never a protected or base branch; an entry that moves on the owner's press moves only on
    that press or a rollback).

#### 10. Rollout

1.  Install: `npm run app:deploy && systemctl --user restart forge-app`. No project has deploy entries.
2.  Going back to the previous version: remove every deploy entry first (Non-Functional Requirements,
    "Compatibility"), then install the previous binary.

#### 11. The manual run (owner present; not part of the build's checks)

*   A throwaway forge as C2a's item 19 (`FORGE_HOME=$(mktemp -d) FORGE_TEST_RUNTIME=1 FORGE_REAL_GITHUB=1`, no stand-in
    variables, agents scripted), the owner's token through forge's secret request tool into the process's `GH_TOKEN`
    only, deleted after the run.
*   Host: GitHub Pages on `forge-release-sandbox`, publishing from branch `production`. GitHub documents that Pages
    reports deployments under the environment `github-pages`; the entry names it and the Pages URL as health URL, and
    the run confirms the documentation.
*   Steps: Land on main with "No CI"; one landed task; Ship to production (the branch does not exist yet, so this also
    checks the 404 handling of `protection`); see the Pages deployment's commit equal the landed commit and the row
    reach "good". The rollback itself is proven only on the fake host (D8, item 7): breaking a real site on purpose
    would need an agent task written to break it, which the scripted agents do not have.
*   Recorded in `docs/designs/forge-company-c3/evidence/manual/`: a video, `git ls-remote` of `production`, the ship
    file's log (token-free), `notes.md`.

**Phase 3 checkpoint:** the owner reads the README diff; the manual run waits for the owner's token.

### Mockups

The company plan asks for owner-approved mockups before building screens. The owner waived mockup approval for this
whole autonomous run (2026-11-28). C3 adds one card, three dialogs and notice banners to the Release tab from existing
Pyre parts; the owner reviews the built screens (item 8) at the end of the run.

### New Pyre parts

None. If the build finds one missing, it stops and lists it for the owner instead of building a one-off.

### Verification Plan

*   **Unit:** `cargo test` (items 1 and 2: D1 to D27); `node --test test/*.test.ts`.
*   **Static:** `npx tsc --noEmit -p web`; `npx oxlint -c .oxlintrc.json web/src`.
*   **E2E:** `npm run test:e2e` with `deploy.e2e.ts` and the existing suite.
*   **Evidence:** item 8; later the manual run of item 11.
*   **Review:** Goldfish diff review after Phases 1 and 2.

--------------------------------------------------------------------------------

## Build notes (2026-12-18)

The owner can add up to five environments on Release. Existing projects start without any. For production,
choose **When I press Ship to production** on a separate branch. The name alone does not determine the rule.
Automatic rollback still applies to a manual deployment when every rollback condition holds.

### Changes from the plan

*   The confirmation keeps the selected branch and commit across page refreshes caused by polling. A changed
    target requires reopening the dialog. The API requires the branch as well as the name. Dismissing a notice
    keeps its migration warning available in the rollback dialog.
*   Before a push, forge checks that the actual destination's base contains the requested commit. A newly
    advertised commit missing locally waits for another fetch. A missing or unrelated base blocks the push.
    Every automatic rollback attempt checks the current ask list, including retries.
*   A successful push remains visible if automatic deployment was just switched off. Its result keeps any
    newer owner request. A matching remote tree gets an `adopted` log entry, distinct from a push.
*   The health call disables curl URL expansion. Same-files commits explicitly disable signing. The lookup of
    landed commits uses the 300 most recent release steps. A landing outside that history may no longer be offered.

### Verification

The [full browser suite](forge-company-c3/evidence/e2e-suite-2026-12-18.txt) passed 30 tests in 21 files with
no retries or skips. Rust passed 265 tests with two ignored. All 86 Node tests passed, as did both TypeScript
checks and the web build. Oxlint still reports the same 96 comment violations and one effect violation as
the C2b baseline. The separate restart test fix passed 30 consecutive runs.

The local stand-ins cover a staging deploy, manual production shipment, two failing health checks and a
rollback. The test compares the rollback's tree with the first release and checks its parent is the failed
release. It holds an open production dialog through the second landing. The old build failed that assertion.

See [the recording](forge-company-c3/evidence/deploy.webm) and screenshots at
[1440](forge-company-c3/evidence/deploys-1440.png), [1024](forge-company-c3/evidence/deploys-1024.png)
and [390](forge-company-c3/evidence/deploys-390.png) pixels. The real GitHub and host run remains outstanding.

*Drafted with EGM*
