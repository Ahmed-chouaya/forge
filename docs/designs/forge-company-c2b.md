# Forge company Phase C2b: Release II, landing on GitHub's base

*   **Author:** Ahmed Chouaya (with Claude)
*   **Status:** Built 2026-12-02 (see Build notes); reviewed with EGM 2026-12-02: all five stages, one re-review each
    of Stages 7 and 9; every finding resolved or recorded (`.egm/c2b/consolidated_review_report.md`). The manual run on
    real GitHub waits for the owner's token. Mockup approval waived for this run
    (owner, 2026-11-28); owner decisions OD1 to OD10 taken by default, OD1, OD3 and OD7 change the approved plan
*   **Date:** 2026-12-02
*   **Builds on:** [forge-company.md](forge-company.md) (approved 2026-11-27: Phase C2b under "Detailed Implementation
    Plan", Technical Plan §3 "Release and operations", CUJ 2), [forge-company-c2a.md](forge-company-c2a.md) (built
    2026-12-01 on local main `9223e05`: level Pull request, `followed`, the ask list, Ship it, Accept, the look at
    GitHub, the fake `gh`), [forge-control.md](forge-control.md) (D9 and the fence),
    [bar-and-plumbing.md](bar-and-plumbing.md) (built: held tasks, setup fixes),
    [forge-company-c1.md](forge-company-c1.md) (built: never-ship list, `Task.outside`)
*   **Imitates:** [forge-company-c2a.md](forge-company-c2a.md) (layout of a finished forge EGM design)

--------------------------------------------------------------------------------

## Owner summary

**Words used here.** *Main* is the main branch of a project's code, on this machine and on GitHub. *A commit* is one
saved change. *To push* is to upload commits to GitHub. *A pull request (PR)* asks to merge a branch into GitHub's
main. *CI* is the set of checks GitHub runs on every uploaded commit; each check ends green (passed), red (failed) or
grey (skipped). *A fast-forward* moves a branch forward to a newer commit that already contains it, so nothing on the
branch is replaced. *A protected branch* is one GitHub guards with rules (reviews required, no direct uploads). *A
conflict* is when two changes edit the same lines and git cannot combine them on its own. The team's agents: the
*lead* plans tasks, a *worker* builds one task, the *verifier* checks it. *The look* is forge checking GitHub, once a
minute per project. *Raising* a project means setting it to a higher ship level on its Release tab.

**What it does.** Today (C2a) a project can be set to **Pull request**: forge uploads each checked task to its own
branch and opens a PR, and a person merges it. This step adds a third setting, **Land on main**. For such a project
forge still opens the PR, then waits for the project's CI on that exact commit. When CI is green and GitHub's main has
not moved, forge moves GitHub's main forward to exactly the commit it checked (a fast-forward, never an overwrite). The
task is done, the tasks that depend on it start, and this machine's main follows. Nobody has to press anything.

**When something gets in the way.**

*   **CI fails.** Forge reruns a failed GitHub Actions check once (checks fail by chance sometimes). If it fails again,
    the task goes back to its worker with CI's output, like a "fail" from the verifier. That uses one of the task's
    three tries.
*   **GitHub's main moved meanwhile** (usually another forge task landed first). At its next look, even while CI is
    still running, forge combines the task with the new main itself, in its own copy, away from the agents. If that
    works without a conflict, forge checks the combined commit itself and waits for CI again; no agent runs again.
    (If the task touches the ask list, it asks for your Ship it again, because the commit is new.) If there is a
    conflict, the worker resolves it and the task is checked in full again.
*   **Someone outside forge keeps moving main.** Forge brings a task up to date at most twice because of changes that
    did not come from forge. When a third such update would be needed, it hands the task to you instead.
*   **CI says nothing for an hour**, or a check you listed as required is skipped: forge hands the task to you.
*   **Someone changed forge's branch on GitHub, or GitHub now protects main:** forge stops at the pull request for that
    task, as at Pull request; you merge or close it on GitHub.

**"Handed to you"** means the PR stays open on GitHub and the task shows as stuck in Needs you with the reason. You
have two ways out:

*   Press **Ship it** on the task's run page. After a CI hand-off (no result, or a skipped check), forge lands the commit
    it checked without waiting for CI. After main kept moving, forge starts counting again, brings the task up to date
    and lands it after CI. Both are recorded in the log as your choice.
*   Or merge or close the PR on GitHub. Forge sees it at its next look: merged means done, closed means the task goes
    to its lead.

**What never happens.** Everything C2a promised still holds: no agent uploads or holds a GitHub login; only the exact
commit forge checked is uploaded; forge never overwrites or force-pushes anything; this machine's main is never reset;
the ask list (workflow files, auth, migrations, forge's settings) still waits for your **Ship it** before any upload;
projects on the never-ship list (sponsypal, forge itself) can never be raised. New in this step: forge moves GitHub's
main only by a fast-forward, only to a commit it checked itself, and never on a protected branch. It waits for green CI
first, unless the project is set to "No CI" or you pressed Ship it on a task handed to you. Forge never bypasses a
protection, even though your login could.

**Setting a project to Land on main.** On the Release tab, pick "Land on main". The same check as for Pull request
runs, plus one more: if GitHub protects the branch, forge refuses and says so (keep the project at Pull request; people
merge there). You choose which CI checks must pass. Naming them (for example `test`) is safer than "every check",
because a check that starts late could be missed. "No CI" lands right after forge's own checks, for projects without
CI.

**What changes for you.** Nothing when this update is installed: every project stays where it is (Local or Pull
request) until you raise it.

**Not tested yet.** All of this is a plan. Its tests use a copy of GitHub simulated on this machine, never real GitHub.
A manual run on your sandbox repository `Ahmed-chouaya/forge-release-sandbox`, with a token you give through the
secret card, comes later and is not part of the build's checks.

**Owner decisions** (taken by default, reversible; details in Open Questions). Three of them, marked **changes the
approved plan**, differ from the company plan's wording:

*   **(OD1, changes the approved plan)** Landings start from forge's once-a-minute look at GitHub, and the team's merge
    work pauses between items to let a landing through. Still one landing or merge at a time per project. Other
    choice: the team's merge queue does the landing itself, which needs a new task state.
*   **(OD2)** A task handed to you waits in Needs you; you press Ship it, or merge or close its PR on GitHub. Other
    choice: only GitHub's buttons, which build commits forge never checked.
*   **(OD3, changes the approved plan)** Only GitHub Actions checks are rerun; a failed check from another service goes
    straight back to the worker, because forge cannot rerun it. Other choice: reruns through each service, which needs
    their passwords.
*   **(OD4)** With "every check", checks GitHub skipped on purpose are ignored, at least one check must pass, and the
    result must stay green for a minute. A check you named that is skipped hands the task to you. Other choice: treat
    skipped checks as failures, which sends work back for nothing the worker did.
*   **(OD5)** A task forge lands becomes forge's new starting point at once, even when you approved a change to forge's
    settings files with Ship it: you already approved it. Other choice: ask you to Accept it again on the Release tab.
*   **(OD6)** After main moved, a task that touches the ask list asks for your Ship it again, because its commit
    changed. Other choice: remember your Ship it across forge's own combination, which saves a press but loosens a
    safety check.
*   **(OD7, changes the approved plan)** Agent jobs you start by hand outside a team stop at a pull request at Land on
    main; people merge them. Other choice: land them too, which needs two more "handed to you" paths, because forge has
    no worker to send them back to.
*   **(OD8)** Tasks the lead planned from GitHub issues or research still stop at a pull request by default. Other
    choice: let them land like any task.
*   **(OD9)** At most one landing per project per minute. When many tasks finish together each needs CI again after the
    one before it lands, so with 10-minute CI expect about 5 landings an hour. Other choice: none better without merge
    trains (a later phase).
*   **(OD10)** When CI fails, the worker sees the last lines of CI's log, with every value from your Keys panel and env
    files removed. Other choice: send only the names of the failed checks, which keeps CI output away from agents but
    leaves the worker guessing.

--------------------------------------------------------------------------------

## Overview

The company plan ([forge-company.md](forge-company.md)) lets a verified change travel as far as its repository's
**ship policy** allows. C2a built level `pr`: forge pushes the verified commit to its own branch, opens a PR, and
follows GitHub's base. C2b adds level `main`: forge waits for CI on the exact commit and then lands it on GitHub's base
by fast-forward. Phase C3 adds deploys.

### Forge in one paragraph

Forge is the owner's local tool for running teams of AI coding agents. A Rust app (`forge-app`, `app/`) serves a React
UI (`web/`). Each registered repository (a **project**) can have a **team**: a **lead** agent plans tasks on a board, a
**worker** builds each task in its own clone, a **verifier** agent checks it (`VERDICT: PASS|FAIL`), fresh reviewer
agents (**Sparks**) may read its diff, and forge then verifies the exact commit itself (`verify_and_gate`,
forge-control D9) and merges it. Above level `local`, C2a's Release (`app/src/release.rs`) replaces the local merge: it
pushes the verified commit to a `forge/…` branch and opens a PR, and a look at GitHub once a minute (`release::tick`)
follows GitHub's base and the PRs' states. Agents run in a sandbox (the **fence**) with no GitHub login.

### Glossary

Terms from C2a and earlier, briefly (full definitions in [forge-company-c2a.md](forge-company-c2a.md) "Glossary"):

| Term (from C2a or earlier) | Meaning |
|---|---|
| Ship file | `~/.forge/app/ship/<repo>.json`: the owner's policy, `held`, waiting notices, the PR entries and the release log. Only forge's process reads or writes it. |
| `followed` | The git ref `refs/forge/github/<base>` in the owner's checkout: the last GitHub base commit forge fetched and accepted. Above local, tasks start from it and are compared with it. |
| Accept, owner-owned check | When GitHub's base changes files only the owner may change (`forge.json`, check scripts, linter configs, protected paths, and `features.json`), `follow` does not move `followed`; it sets the notice `waiting.github` and waits for the owner's **Accept** on the Release tab. |
| `follow` | The part of the look that fetches GitHub's base and moves `followed` (or waits for Accept, or holds on a rewritten history), then fast-forwards local main when nothing would be lost. Each move is logged as a `follow` or `accept` step. |
| `held` | Shipping stopped for a project, with a reason (GitHub's history rewritten, the method loosened); only the owner's Resume clears it. |
| Method checks | A project's quality switches in `forge.json` (`gate`, `requireVerification`, `protectConfig`) must all be on above local; if one is off, shipping is held. |
| Ask list, Ship it | Path patterns (workflow files, auth, migrations; owner-owned files always). A task touching one waits for the owner's **Ship it** (the run page's approve button above local) before anything is pushed. A ship the owner started this way has `owner` true. |
| C2a's `ship` steps | 1 refuse force; 2 held waits; 3 an open PR entry for this job at this commit returns at once; 4 never-ship and method checks; 5 the ask check (skipped when `owner` is true); 6 no commits from the owner's local refs; 7 secret and ignored-file search; 8 `verify_and_gate` on `followed`; 9 push to the task's `forge/…` branch if needed; 10 open or adopt the PR and record its entry; 11 return "opened pull request #N". |
| The look | `release::tick`, once a minute per project above local (5 s in tests), in a background task: `follow`, then one `gh pr view` per live PR entry (merged on GitHub and contained in `followed` → task `Done`; closed → stuck for the lead). |
| Merge lock, ship mutex | The merge lock (`jobs::merge_lock`) allows one merge, ship, main check or (new) landing per repository at a time, held for minutes. The ship mutex guards the ship file and `followed` during a read-modify-write only. Order: merge lock, then ship mutex. |
| Task statuses | `Todo` (waits for a worker), `Working`, `Verifying` (verifier and Sparks), `Merging` (forge's own check and the ship step), `Review` (waits for the owner, or, with `Task.pr` set, its PR is open), `Blocked` (stuck: for the lead first when `awaiting_lead` is true, else for the owner), `Done`, `Cancelled`. The team loop makes one pass every 4 seconds. |
| `verified_sha` | The commit forge will ship for a task, recorded on the worker's job (`set_verified`); `ship` refuses any other. |
| Auto-merge | The team's switch in Team settings (on by default). When off, every task that passes its checks waits in `Review` for the owner's Ship it; at level `main` that press opens the PR, and forge lands it after CI as usual. |
| D9, the fence | Forge-control's rules: forge verifies the exact commit itself in its own checkout; agents run sandboxed without the owner's GitHub login. |
| Pyre | Forge's design system (`web/src/pyre`). |
| Test variables | `FORGE_TEST_RUNTIME=1` (a test forge: scripted agents, 5-second looks), `FORGE_TEST_GH` and `FORGE_TEST_GITHUB` (the fake `gh` and the folder of bare repositories standing in for GitHub), `FORGE_REAL_GITHUB=1` (a test forge allowed to reach real GitHub, for the manual run), `FORGE_E2E_EVIDENCE=1` (the e2e test rewrites the committed evidence). |

New or changed terms:

| Term | Meaning here |
|---|---|
| Ship level | `local`, `pr` or, new, `main`. "Above local" means `pr` or `main`. In prose, "level `main`" always names the setting; "GitHub's base" is the branch on GitHub; "local main" is the owner's branch. |
| Landing | Release pushes the verified commit to GitHub's base branch: a normal push GitHub accepts only as a fast-forward. Afterwards GitHub's base is exactly the verified commit. |
| Contains | Commit A contains commit B when B is A or one of A's ancestors (`git merge-base --is-ancestor B A`). |
| CI | The checks GitHub reports for a commit: *check runs* (GitHub Actions and apps) and *commit statuses* (older services). |
| CI policy | `ship.ci`: wait or not (`wait`), and the required check names (`required`; empty means every check). The timeout is fixed at 60 minutes. |
| PR entry state (`Pr.ci`) | `pending` (waiting for CI), `green` (may land), `reship` (forge combined the task with a newer base; the new commit still has to be checked and pushed), `rework` (back with its worker: CI failed or the update conflicted), `owner` (handed to the owner), `stop` (stops at a PR: hand-started jobs, outside-text tasks, PRs opened before the raise, a changed PR head, a protected base). Empty at level `pr`. Not to be confused with the level `pr`, the task field `Task.pr` (its open PR's number) or the job review text `pr #<n>`. |
| Rerun | `gh run rerun <run id> --failed`: GitHub runs the failed jobs of an Actions run again on the same commit, as new check runs. |
| Base moved | `followed` no longer is contained in the task's verified commit: the commit was built on an older base. Checked at every look while the PR waits, and again just before landing. |
| Outside movement | `followed` moved by a C2a `follow` or `accept` step (GitHub changed without forge landing it). Forge's own landings are logged as `land` steps and never count. |
| Outside round | One update of a task made while a `follow` or `accept` step's commit was missing from it. A third one hands the task to the owner instead. |
| Forge's update | Forge combines `followed` with the task's verified commit in the owner's checkout with hardened git (`git merge-tree --write-tree`, no agent configuration), and on success writes the merge commit itself (`git commit-tree`, author forge). The worker's clone is only moved forward to that commit. |
| Cheap re-verify | After forge's update without a conflict: forge's own `verify_and_gate` on the merge commit, a push, and CI again; no verifier agent and no Sparks, because the merge commit is forge's own and the task's change in it was already judged. |
| Handed to the owner | The task's PR stays open; the entry state is `owner` with a kind (`ci`, `rounds`, `ask`); the task is `Blocked` for the owner, who presses Ship it or merges or closes the PR on GitHub. |
| Release worker | A background task per project, at most one at a time, started by the look with one action: a landing, or forge's update and re-ship of a task. It holds the merge lock for its action; the look never does. |
| Protected | GitHub's classic branch protection (the branch API reports `protected: true`) or any ruleset rule for the base (the rules API returns a non-empty list). |

## The Problem

1.  **At level `pr` a person must merge every PR.** The owner wants work to reach main without them, once the checks
    they trust (forge's and CI's) pass.
2.  **GitHub's merge button builds commits forge never checked** (merge or squash commits), so "main is what forge
    verified" cannot hold through the button (company plan Alternative C).
3.  **Tasks finish in parallel.** When one lands, the others were built on the old main; landing them needs them
    brought up to date, without spending another verifier and review round on a merge no agent wrote.

## Goals

*   At level `main`, every task that passes forge's own checks, opens its PR and gets green CI on that exact commit is
    landed on GitHub's base by fast-forward, without the owner (except ask-list tasks, outside-text tasks by default,
    and every task when auto-merge is off).
*   GitHub's base after a landing equals the verified commit; `followed` and local main follow it.
*   The company plan's CI rules: zero checks never count as green; skipped and neutral do not count as success for a
    named check; a failed check is rerun once (GitHub Actions only, OD3), then the task goes back to its worker; a
    timeout goes to the owner; `ci` off skips the wait.
*   A moved base sends the task through a cheap re-verify after forge's update without a conflict, and a full review
    after a conflict; only outside movement counts toward the limit of three rounds.
*   A protected base never gets a landing: raising to `main` is refused, and a landing that finds protection hands the
    task to the owner.
*   C2a's guarantees hold unchanged (credentials only in forge's process, only verified commits, never force, never
    reset local main, ask list before any push, never-ship list).
*   Proof without real GitHub: unit tests on a bare repository and the fake `gh`, e2e on the fake runtime, a video of
    CUJ 2 up to the landing; the real run on the sandbox repository is recorded separately.

## Non-Goals

*   Deploys, health checks and rollback (Phase C3).
*   Merge trains, landing several tasks in one CI run (company plan "Later").
*   Working with protected branches at level `main` (the plan keeps them at `pr`).
*   Rebasing or rewriting commits; GitHub's merge queue (company plan Alternative C).
*   Rerunning checks of services other than GitHub Actions (OD3).
*   Landing hand-started agent jobs (OD7): they stop at a PR.
*   A configurable CI timeout: fixed at 60 minutes.
*   Any change to level `pr` behaviour, except that shared code reads "above local" as `pr` or `main`.

## Open Questions

None is open: each owner-only question took the recommended option. OD1, OD3 and OD7 are marked "changes the
approved plan".

*   **OD1. Where the landing runs.** *Owner decision: changes the approved company plan (taken by default,
    reversible).* The plan says "the push happens in forge's existing merge step, which already runs one task at a
    time". Chosen: the look at GitHub lands a PR whose CI is green, under the repository's merge lock, the same lock
    `Jobs::merge` holds for the merge step. The team's background work runs its queued items one after another and
    takes the lock for each with no gap, so a landing would rarely find it free. Therefore the look never takes the lock
    itself: it hands one action per look (a landing, or forge's update of a task) to a per-project release worker in
    the background, which raises a flag (`release::wants_lock`), takes the lock with a blocking wait, and clears the
    flag when done. The team's work loop checks the flag before each item and stops taking new items while it is set
    (the skipped items are queued again on the next pass, since their task states did not change). So `follow`, the PR
    questions and CI reads never wait, as at C2a. Other choice: the team loop does the landing as merge work, which
    needs a new task state to tell landings from merges.
*   **OD2. What "owner decision" means at level `main`.** *Owner decision (taken by default, reversible).* The PR stays
    open; the entry state becomes `owner` with a kind (`Pr.handoff`) and a reason; the task becomes `Blocked` with
    `awaiting_lead` false (Needs you shows it as stuck; the lead is not asked) and keeps `Task.pr`; the job's review
    becomes `pr #<n> waits for you`, so the run page offers Ship it. Kinds and what Ship it does: `ci` (timeout,
    skipped named check) → the entry becomes `green` and the next look lands it with every landing check except CI (if
    the base moves before that, forge's update makes a new commit and CI is awaited again: the owner's choice was for
    that commit); `rounds` → the round count goes back to 0 and the entry to `pending`; `ask` (forge's updated commit
    touches the ask list) → the normal ship path with `owner` true. In each case the task returns to `Review` with
    `Task.pr` and the log records "the owner chose to land it". Merging or closing on GitHub works as at C2a. A changed
    PR head or a protected base is not a hand-off: the plan says such tasks stop at `pr`, so the entry becomes `stop`
    with the reason and the task stays an open PR (§4 step 3, §5 step 4). Other choice: only GitHub's buttons, which
    build commits forge never checked (Problem 2).
*   **OD3. Rerunning failed checks.** *Owner decision: changes the approved company plan (taken by default,
    reversible).* `gh` can rerun only GitHub Actions runs, so a failed check run from an Actions run (its `details_url`
    names `/actions/runs/<id>/`) is rerun once per commit; a failed commit status or a check from another app goes
    straight back to the worker. Other choice: other services' own APIs, which need their tokens.
*   **OD4. Skipped, neutral and late checks.** *Owner decision (taken by default, reversible).* With required names, a
    named check that ends `skipped`, `neutral` or `stale` hands the task to the owner at once. With "every check",
    such checks are ignored, at least one check must succeed, none may be pending or failed, and the green result must
    be seen at two looks at least one poll interval apart: the first green look only records `Pr.greenAt` and keeps
    the entry `pending`, so the next look reads CI again; any other result clears `greenAt`. The two-look rule is
    extra hardening beyond the company plan, which accepted the late-check risk and recommended named checks; it costs
    one field and one minute per landing. Other choice: treat skipped checks as failures.
*   **OD5. A landed commit becomes `followed` directly.** *Owner decision (taken by default, reversible).* The commit
    is the verified one, and every file the owner-owned check covers was asked about before the push: C2a's ask check
    covers the owner-owned files, and at level `main` `ship` adds `features.json` to it (C2a's ask did not; `follow`
    did). So forge's own landings skip `follow`'s owner-owned check; changes from outside forge still wait for Accept.
    Two places move `followed` to a landed commit: normally `land`, right after its push; after a crash between the
    push and that step, `follow` at the next look, which accepts a fetched base without the owner-owned check when that
    commit is the commit of a `land` log step of any status (a push can succeed on GitHub and still report an error)
    and records a `land` step, not a `follow` step. Other choice: ask for Accept again.
*   **OD6. Ship it after a moved base.** *Owner decision (taken by default, reversible).* Forge's updated commit is a
    new commit, so `ship`'s ask check runs again; a task touching the ask list is handed to the owner (`ask`) and
    waits for Ship it. Other choice: remember the owner's Ship it across forge's own merge commit (a field and a skip
    in the ask check); it saves a press for a rare case and loosens a security check, so it is left out.
*   **OD7. Hand-started jobs at level `main`.** *Owner decision: changes the approved company plan (taken by default,
    reversible).* The plan sends agent jobs the owner starts outside a team through the same landing. Chosen: their PR
    entry gets state `stop` at level `main`, so they stop at a PR. Landing them would need two more hand-off paths
    (moved base, failed CI), because forge has no worker to send them back to. Other choice: land them when CI is green
    and the base has not moved, and hand them to the owner otherwise.
*   **OD8. Outside-text level at `main`.** *Owner decision (taken by default, reversible).* `outsideTextLevel` gains
    `"main"`. The default stays `"pr"`: such a task's entry gets state `stop`, so forge never lands it. Other choice:
    default `"main"`.
*   **OD9. Pace.** *Owner decision (taken by default, reversible).* At most one landing per repository per look (60
    seconds; 5 seconds in tests). When several tasks wait together, each landing moves the base for the others, which
    then need forge's update, `verify_and_gate` and a full CI run again; with 10-minute CI that is about 5 landings an
    hour, in line with the company plan's estimate of about 6 (its Technical Plan §3, "If the base moved"). Other
    choice: land several green PRs per look; only the first can be a fast-forward anyway.
*   **OD10. CI output for the worker.** *Owner decision (taken by default, reversible).* The worker gets each failed
    check's name, result and summary, and the last 80 lines of the failed Actions jobs' logs, with every line removed
    that contains a value of at least 8 characters from the Keys panel or the env files forge copies into clones, or
    that value in base64 (at each of the three byte offsets a value can start at inside a longer encoded text). GitHub masks only secrets registered with it, in Actions logs; other services' text is not
    masked. Other choice: names and results only.

## Critical User Journeys (CUJs)

### CUJ 1: The owner sets a project to Land on main

*   **Given**: Project `sandbox` is at Pull request; GitHub's `main` is not protected; its CI has a check named `test`.
*   **When**: On the Release tab the owner types `test` under "Required checks", then picks Level "Land on main".
*   **Then**: A dialog runs the raise check: "github.com/owner/sandbox, base main. Forge lands a task when CI check test
    is green on its exact commit." The owner presses "Land on main"; the log shows "set to Land on main". Had GitHub
    protected `main`, the dialog would say "GitHub protects main (branch protection): forge never lands on a protected
    branch. Keep the project at Pull request" and offer only Close. Had no check named `test` run on GitHub's latest
    `main` commit, the dialog would warn "check test did not run on main's latest commit: check the name" (not a
    refusal).

### CUJ 2: A task lands after CI (the company plan's CUJ 2)

*   **Given**: `sandbox` is at level `main`, required check `test`; task T21 has a dependent T22.
*   **When**: T21 passes the verifier; forge verifies commit `abc123` (built on `followed`) itself.
*   **Then**: Forge pushes `abc123` to `forge/123456-t21` and opens PR #7 (as at C2a). T21 shows "Pull request #7:
    waiting for CI". At the first look after `test` turns green, forge finds GitHub's `main` still equal to `followed`
    and contained in `abc123`, checks that `main` is not protected, logs `land started`, pushes `abc123` to `main`, logs
    `land done`, moves `followed` to `abc123` and fast-forwards local main. T21 is done ("Landed on main: pull request
    #7"), its clone is removed, and T22 starts from `abc123`. GitHub shows PR #7 as merged.

### CUJ 3: Another task landed first

*   **Given**: T23 and T24 both wait for CI, built on `followed` = `b0`.
*   **When**: T23's CI goes green first and lands (`followed` = T23's commit).
*   **Then**: At its next look, forge sees `followed` is not contained in T24's commit, while T24's CI is still running.
    The only movement is T23's landing (a `land` step), so no outside round counts. Forge combines `followed` with
    T24's commit in its own checkout: no conflict, so it writes the merge commit `m24`, moves T24's clone forward to it,
    and records `m24` as T24's verified commit. Forge's own check of `m24` passes; forge pushes it to the same branch
    (PR #8 now shows it), and T24 waits for CI again. No verifier or Spark runs. When CI is green, T24 lands. Had the
    combination conflicted, T24 would go back to its worker ("conflicts with newer work"; no try spent), and its next
    commit would be reviewed in full.

### CUJ 4: CI fails

*   **Given**: T25 waits for CI on PR #9.
*   **When**: The Actions check `test` fails.
*   **Then**: Forge reruns the failed jobs once (`gh run rerun <id> --failed`) and logs it; T25 shows "Pull request #9:
    check test failed; forge reran it once". The rerun fails too: T25 goes back to its worker with the check's name, its
    summary and the last lines of its log, with stored secret values removed ("CI failed on GitHub: …"), one try spent,
    as after a verifier FAIL. The PR stays open; the worker's next commit is pushed to the same branch.

### CUJ 5: Main keeps moving from outside forge

*   **Given**: T26 waits at level `main`; a collaborator pushes to GitHub's `main`, forge updates T26 (round 1), the
    collaborator pushes again, forge updates T26 again (round 2).
*   **When**: The collaborator pushes a third time.
*   **Then**: T26 is handed to the owner without a third update: "GitHub's main moved 3 times from outside forge while
    this task waited: press Ship it, or merge or close pull request #10 on GitHub". T26 is stuck in Needs you; its PR
    stays open. The owner presses Ship it: the round count goes back to 0, forge updates T26 (a cheap re-verify), CI
    runs, and T26 lands. (Several pushes between two looks count as one round.)

### CUJ 6: CI is silent

*   **Given**: T27 waits for CI on PR #11; no check reports anything.
*   **When**: 60 minutes pass since forge pushed T27's commit.
*   **Then**: T27 is handed to the owner: "CI gave no result for 60 minutes: press Ship it, or merge or close pull
    request #11 on GitHub". The owner presses Ship it; at the next look forge lands T27's commit without CI (still only
    by fast-forward, never on a protected branch), and the log records "the owner chose to land it".

### CUJ 7: Forge crashes right after the landing push

*   **Given**: The log's last step for T21 is `land started` with `abc123`; forge restarted.
*   **When**: The next look runs.
*   **Then**: `follow` fetches GitHub's `main`, finds `abc123`, sees it is the commit of forge's own `land` step, and
    accepts it as `followed` without asking for Accept. C2a's PR question then finds PR #7 merged, with its merge
    commit contained in `followed`, and finishes T21 with the note "Landed on main: pull request #7". GitHub's `main` is
    changed once. The old `land started` shows as "interrupted". (If GitHub had not marked the PR merged, the same look
    sees `abc123` contained in `followed` and finishes T21 as landed without pushing.)

## Technical Plan (Architecture)

```text
 Team loop (team.rs)                       Release (release.rs, forge's own process)
  verifier PASS ─► checks_passed ─► Merge ─► Jobs::merge ─► ship (C2a steps 1-11; at level main the PR entry
                                                           gets state pending, stop or green)
  Review + Task.pr ◄── "opened pull request #N" ◄────────┘
                                            tick (every 60 s): follow (accepts forge's own landed commit directly)
                                              then poll_prs, for each entry whose task is Review with this PR:
                                                merged / closed on GitHub ─► as C2a
                                                already contained in followed ─► finish as landed
                                                head changed ─► stop at the PR
                                                base moved / reship ─► release worker (one action per look):
                                                     [merge lock] forge's update in the owner's checkout:
                                                     conflict ─► worker (rework)   3rd outside round ─► owner
                                                     clean ─► merge commit, clone moved ─► ship it again
                                                pending ─► read CI of the exact commit (gh api):
                                                     failed ─► rerun once (Actions) ─► worker (rework)
                                                     timeout / named skipped ─► owner      green ─► state green
                                              or, first, one green entry ─► release worker [merge lock] land:
                                                fetch; GitHub base == followed, contained in the commit; not
                                                protected ─► push the commit to base (fast-forward) ─► followed ─► done
```

### 1. The policy and the PR entry

```text
Ship {
  level: "local" | "pr" | "main",
  base, ask,                                        // unchanged (C2a)
  outsideTextLevel: "local" | "pr" | "main",        // "main" is new (OD8)
  ci: { wait: true, required: [] }                  // required empty = every check; wait false = no CI
}
Pr { …C2a fields…,
     ci: "" | "pending" | "green" | "reship" | "rework" | "owner" | "stop",
     ciSince, greenAt, lastTry: time, failedRuns: [check run id], why: text?,
     handoff: "ci" | "rounds" | "ask"? }
```

*   `ci` is written to the ship file only when it differs from its default, so ship files at defaults stay readable by
    the C2a binary (its `Ship` refuses unknown keys). C2a's `Pr` has no such rule, so an older binary reads entries
    with the new fields and drops them when it saves. Level `main` and `outsideTextLevel: "main"` are values an older
    binary would misread; rollback says to lower such projects first (Non-Functional Requirements).
*   `shipping` returns the file for `pr` and `main`. Every place C2a tests `level == "pr"` for "above local" tests
    "not local" instead.
*   The CI timeout is fixed: 60 minutes from `ciSince` (the push of the commit; a rerun restarts it).

### 2. Raising to Land on main

`set_policy` accepts `main`. Raising from `local` to `main` runs C2a's whole raise check (never-ship, method, origin,
`gh`, base exists) and records `followed` as C2a does; raising from `pr` to `main` runs the same check
under the merge lock and keeps `followed`. Both add:

*   **A refusal when protected:** GitHub's branch API reports the base protected, or its rules API lists a rule for the
    base. A failure to read either is a refusal too. Texts in "Exact strings".
*   **A warning, not a refusal, for unknown check names:** each required name that did not report on the base's latest
    commit (one check-runs and one combined-status call) is named in the dialog.
*   **The CI rule in one line**, built from the policy (one name, several names, every check with "a named list is
    safer: a check that starts late can be missed", or no CI).

**PRs opened before the raise stay pull requests.** On raising to `main`, each live entry's state changes as follows,
so only commits shipped at level `main` ever land:

| State before | State after | Why |
|---|---|---|
| "" (recorded at level `pr`) | `stop` | shipped under level `pr`'s rules (for example without `features.json` in the ask); people merge it, as before |
| `stop` | `stop` | hand-started jobs, outside-text tasks, earlier `pr` entries, changed heads and protected bases stay stopped across `main → pr → main` |
| `pending`, `green` | `pending`, `ciSince` = now, `greenAt` cleared | CI is read again; no timer or earlier green carries over |
| `reship`, `rework`, `owner` | unchanged | the task's own work decides them |

**A project with no GitHub repository yet** (the raise check offers to create one) can be raised only to Pull request:
raising to `main` then is refused with "create the repository at Pull request first, then raise it to Land on main",
because GitHub's protection cannot be read for a repository that does not exist. Validation: `ci.required` at most 30
names, none empty or with surrounding spaces.

Saving the CI rows while already at `main` does not run the raise check again; only a raise does. `outsideTextLevel:
"main"` has no effect at level `pr`. Lowering `main` to `pr` or `local` is always allowed. Entries keep their state, but nothing lands, updates or reruns
while the level is not `main`; they behave as C2a PRs.

### 3. Shipping at level `main`

`ship` (C2a's steps 1 to 11) gets three changes, all at level `main`:

*   **Step 5, the ask check:** `features.json` is added to the paths that ask (OD5).
*   **Step 3, the owner's Ship it on a handed-off task** (`owner` true and this job's entry in state `owner`; if the
    project was lowered to Pull request meanwhile, Ship it only returns the task to `Review` as a plain C2a PR, state
    ""): by
    `handoff`: `ci` → state `green` (set directly: the every-check two-look wait does not apply, the owner chose not to
    wait); `rounds` → state `pending`, `ciSince` = now, and the task's round count goes back to 0. Then: `why` and
    `handoff` cleared, log `ship` "the owner chose to land it", `team::pr_resumed` (the task returns from `Blocked` to
    `Review` with `Task.pr`), the job's review back to `pr #<n>`, and `ship` returns "opened pull request #N: <url>".
    For the `ask` kind the commit is new, so step 3 does not match; the normal steps run with `owner` true and step 10
    records the entry, after which `team::pr_resumed` runs the same way.
*   **Step 10, recording the PR entry:** state `stop` for a hand-started job (OD7) or a task carrying `outside` while
    `outsideTextLevel` is `pr` (OD8); otherwise `green` when `ci.wait` is false (the next look lands it); otherwise
    `pending`. `ciSince` = now; `greenAt`, `lastTry`, `failedRuns`, `why`, `handoff` cleared. An existing entry (the same
    PR after forge's update or a worker's fix; C2a adopts it) gets these fields reset with the new commit.

The return value stays `opened pull request #N: <url>`, so team.rs keeps C2a's handling (`Review`, `Task.pr`, note
"Pull request #N open"), and the look replaces the note with the CI wording. `ship` never pushes to the base.

### 4. The look at level `main`

C2a's look runs `follow`, which now accepts forge's own landed commit directly (OD5), then asks `gh pr view` for each
live PR entry and handles merged and closed PRs as before; the merged note is "Landed on main: pull request #N" when
the log has a `land` step for the entry's commit. The look never waits for the merge lock (C2a's rule holds): work that
needs the lock is handed to the project's **release worker** (below). Only at level `main`, for each entry whose PR is
`OPEN`:

1.  **Whose turn.** A team task's entry is handled only while its task is `Review` with `Task.pr` equal to the PR
    number. Entries in `rework`, `owner` or `stop` get only C2a's merged and closed handling.
2.  **Already landed:** the entry's commit is contained in `followed` → finish it as landed (§5 step 6, without a push;
    this needs no lock: it only records what GitHub already shows).
3.  **The head changed:** GitHub's head for the PR is not the entry's commit (someone pushed to forge's branch) → state
    `stop` with `why` "pull request #N was changed on GitHub after forge verified it"; the task stays `Review` with its
    PR, as at level `pr`, with the note "<why>: forge stops at the pull request; merge or close it on GitHub".
4.  **The base moved,** or state `reship`: the entry needs forge's update (§6) or a new ship; the release worker does
    it (below). Nothing else happens to the entry this look.
5.  **Read CI** (state `pending` only) for the exact commit: the check runs (`check-runs?per_page=100`; GitHub returns
    the latest run per name) and the combined status (`/status`, the latest status per context). A failure to read
    leaves the entry `pending` (logged on stderr; the timeout still applies).
6.  **Judge** with one pure function (one table test covers it):
    *   each report's result is *success* (`success`), *failed* (`failure`, `timed_out`, `cancelled`,
        `startup_failure`, `action_required`; status `failure`, `error`), *pending* (not completed; status
        `pending`), or *other* (`neutral`, `skipped`, `stale`). A failed check run whose id is in `failedRuns` (the run
        before forge's rerun) counts as pending;
    *   reports with the same name are combined: any failed → failed, else any pending → pending, else any *other* →
        other, else success. A check run and a status with the same name are one check, so a stray success cannot hide
        a real failure or a pending check;
    *   **named checks** (`required` not empty): any named check failed → failed; any named check *other* → owner
        ("required check X was skipped"); any named check missing or pending → pending; otherwise green;
    *   **every check** (`required` empty): any failed → failed; any pending → pending; no success at all → pending
        (zero checks never count as green); otherwise green, *other* ignored.
7.  **Act:**
    *   pending, past 60 minutes → hand to the owner (`ci`, "CI gave no result for 60 minutes"); otherwise set the note
        "Pull request #N: waiting for CI" once.
    *   failed, no rerun yet for this commit, and at least one failed check came from an Actions run → rerun those runs'
        failed jobs (no rerun yet means `failedRuns` is empty), put their failed check run ids in `failedRuns`, `ciSince` = now, log a `rerun` step, note "Pull
        request #N: check X failed; forge reran it once". A rerun command that fails counts as no rerun possible.
    *   failed otherwise → state `rework`; build the CI output (OD10); `team::pr_ci_failed`; log a `ci` step "failed".
    *   owner → hand to the owner (`ci`).
    *   green with named checks → state `green`, log `ci` "green". Green with every check (extra hardening beyond the
        company plan, which accepted this risk; OD4): if `greenAt` is unset, set it and stay `pending` (the next look
        reads CI again); if it is at least one poll interval old, state `green`. Any other verdict clears `greenAt`.
        (With `ci.wait` false the entry is already `green` from step 10 of `ship`.)

While `followed` waits for the owner's Accept (an outside change to forge's settings), green entries get the note "Pull
request #N: waits for you to accept GitHub's newer version (Release tab)".

**Hand to the owner** (kinds `ci`, `rounds`, `ask`): state `owner` with `why` and `handoff`, a `handoff` log step, the
job's review `pr #<n> waits for you`, and `team::pr_to_owner`.

**The release worker.** At the end of each look, if no release worker runs for the project (a per-project in-flight
set, like C2a's `LOOKING`), the look starts one in a background task with one action, chosen in this order: land the
`green` entry with the oldest `lastTry` among those whose commit contains `followed` (so one that keeps failing cannot
block the others, and one whose base moved is never picked for landing); otherwise the oldest entry that needs work
(step 4): an entry in `reship` is always re-shipped (its old commit also looks "moved", but updating it again would
count a second round); any other entry whose base moved, `green` included, is updated. The worker raises the yield flag (`release::wants_lock`), takes the merge lock
with a plain blocking `lock()`, and clears the flag when its whole action is done, including the re-ship after an
update (also on a panic), so the re-ship does not queue behind the team's work. (In unit tests the worker runs
on the calling thread, so it uses the test stand-in for GitHub; see Phase 1 item 1.) The team's background work loop
checks the flag before each work item and stops taking items while it is set (the skipped items are queued again on
the next pass, since their task states did not change); queued items otherwise take the lock back to back, so without
the flag a release action could wait until the whole queue drained (OD1). One action per look keeps each look short,
and follows OD9's pace of at most one landing a minute.

### 5. Landing

The release worker, holding the merge lock, sets `lastTry` = now, then:

1.  **Still allowed.** Level `main`; not `held`; the never-ship and method checks of C2a's step 4 (a loosened method
    holds, as C2a does); the entry is still `green`; its task is still `Review` with this PR (§4 step 1); GitHub's head
    for the PR (asked again here) is still the entry's commit, otherwise state `stop` (§4 step 3).
2.  **Fetch** GitHub's base and read `followed` under the ship mutex.
3.  **Base check.** If the fetched base is not `followed` (C2a's `follow` has not accepted it yet, for example while it
    waits for Accept), stop. If the entry's commit is contained in `followed`, go to step 6 without a push. If `followed`
    is not contained in the entry's commit, stop: the next look sees the moved base and schedules forge's update.
4.  **Protected?** Protected → state `stop` with `why` (the protected text of "Exact strings"); the task stays `Review`
    with its PR (the plan: protected projects stop at `pr`), note "<why>: forge stops at the pull request; merge or close
    it on GitHub". Unreadable → stop and try at a later look (logged).
5.  **Push** (`land started`, with the commit): a normal push of the commit to the base with C2a's push function (no
    force, no tags, no hooks, hardened config). Pushing the commit GitHub's base already points to changes nothing.
    Rejected (someone pushed between the fetch and the push) → `land` "failed"; the next look fetches and decides
    again. Any other error → `land` "failed"; the entry stays `green`; a later look retries.
6.  **Finish** (`land done`): under the ship mutex, move `followed` from the fetched value to the commit (OD5); if that
    compare-and-set fails (an Accept moved it meanwhile), leave the entry `green` and stop: the next look's step 2
    finds the commit contained in `followed` and finishes. Then the steps C2a's look runs for a landed PR, shared in
    one function: the entry becomes `merged`; the job's review becomes `landed on GitHub (#N)`; the clone and task ref
    are removed; `team::pr_landed` with "landed on main: pull request #N"; then C2a's move of local main.

The only new push target is the base, and only from `land`, with a commit `ship` recorded after `verify_and_gate`.
C2a's guard in `ship` (push only to a `forge/…` branch that is not the base) stays.

### 6. Forge's update and the team side

**Forge's update** (`release::update`, run by the release worker holding the merge lock, for a team task in `Review`
with this PR whose base moved):

1.  **Still allowed.** Level `main`, not `held`, never-ship and method checks, the task still `Review` with this PR;
    otherwise do nothing.
2.  **Outside round?** The log has a `follow` or `accept` step whose commit is contained in `followed` but not in the
    entry's commit (steps from before a rewritten history, which `followed` no longer contains, are ignored).
    If so, the task's round count goes up by one (`team::count_round`); when it reaches 3, hand to the owner (`rounds`:
    "GitHub's main moved 3 times from outside forge while this task waited") without updating, and stop.
3.  **Combine in forge's own checkout,** with C2a's hardened git (`SAFE_GIT`, `GIT_CONFIG_GLOBAL=/dev/null`,
    `GIT_CONFIG_NOSYSTEM=1`: no hooks, no configured programs, no agent configuration) and attributes read from
    `followed` (`-c attr.tree=<followed>`), not from the owner's working tree: `git merge-tree --write-tree --name-only
    <followed> <commit>` (git 2.38 or newer; this machine has 2.56). Exit 1 (a conflict): the conflicting files come
    back; state `rework`; `team::pr_conflict` (with the worker's job, so the clone's base is refreshed first); stop.
4.  **Clean:** `git commit-tree <tree> -p <commit> -p <followed>` with author and committer `forge <forge@localhost>`
    and the message "Merge GitHub's <base> into <branch> (forge)" gives the merge commit `M`, written into the owner's
    repository, whose objects the clone shares. In the clone, fenced as all clone git runs and with hooks off: `git
    merge --ff-only M`; then `git rev-parse HEAD` must be `M` (otherwise rework, as a conflict). `fetch_task` records
    the clone's head and must return `M`; `set_verified(job, M)`; state `reship`; note "GitHub's main moved: forge
    checks the updated commit".
5.  **Ship `M`**, still in the release worker but after releasing the merge lock (`Jobs::merge` takes it itself):
    `team::merge_now` (below). A later look's worker does the same for an entry left in `reship` (a wait).

So the cheap path is taken only for a merge commit forge wrote itself from a tree it computed without the agent's
configuration; the agent's clone only moves forward to it. A task that reaches `Todo` by any route always gets the
verifier and Sparks again, because nothing is stored that could let it skip them.

**`team::merge_now(jobs, repo, job)`**: nothing unless the level is still `main` and the task is still `Review` with
this PR. It runs the team's own merge path (the same `known_red` rule for setup-fix tasks, then `Jobs::merge` with
`owner` false, which runs `ship` on the recorded commit: the ask check, foreign commits, secrets, `verify_and_gate`,
the push to the same branch, the PR adopted), and the team's result handling, with two differences:

*   if, when the result arrives, the task is no longer `Review` with this PR (the owner cancelled it during the minutes
    `verify_and_gate` takes), the result is ignored and the entry becomes `stop` (reason "cancelled");
*   a refusal that sends the task to its lead (C2a's `LEAD_STUCK`: foreign commits, a branch GitHub already has with
    other commits) makes it stuck for the lead as today, clears `Task.pr`, and sets the entry to `rework`;
*   an ask (`ASK_WAIT`: the commit touches the ask list, so the owner's earlier Ship it does not carry over, OD6) hands
    the task to the owner (`ask`) instead of C2a's ask arm, so `Task.pr` stays and Ship it can find it.

Everything else is the shared handling: "opened pull request" → `Review` with `Task.pr`, state `pending` (step 10); a
wait (memory, a busy lock, Stop everything) → nothing changes and the entry stays `reship`; a refusal that only names
failed units → `task.pending` for bar-and-plumbing's main check, which later holds or rejects it; any other refusal →
back to the worker. After any of the last two, `Task.pr` is cleared and the entry becomes `rework`. `merge_now` does
not go through `checks_passed`, so auto-merge off does not ask the owner again.

**Team functions** (in `team.rs`, each through C2a's `with_pr_task`, which skips cancelled tasks):

*   `Task.base_rounds` (default 0): outside rounds so far; `count_round` adds one and reports whether it reached 3;
    `rounds_reset` (Ship it after a `rounds` hand-off) sets it to 0.
*   `pr_note(repo, job, text)` replaces C2a's `pr_merged_waiting`.
*   `pr_ci_failed(repo, job, n, output)`: `Task.pr` cleared, then the existing `reject(team, tid, "ci", "CI failed on
    GitHub (pull request #N):\n<output>", Some(job))`: back to the worker with one try spent, or stuck after the last
    try (the lead decides first, as today).
*   `pr_conflict(job, repo, n, files)`: first brings the clone's copy of the base up to date (the existing
    `refresh_base`, so the worker merges the current `followed`, not the one it started from); then `Task.pr` cleared,
    the verifier job cleared, status `Todo` with the conflict feedback `accept_worker_run` gives today (no try spent);
    the text is shared with it.
*   `pr_to_owner(repo, job, n, why)`: status `Blocked`, `awaiting_lead` false, `Task.pr` kept, note "<why>: press Ship
    it, or merge or close pull request #N on GitHub", event.
*   `pr_resumed(repo, job, n)`: from `Blocked` with this PR back to `Review` with `Task.pr`, note "Pull request #N open".
*   The team loop's step also clears a stale `Task.pr` on any task that is neither `Review` nor `Blocked`.
*   `idle` and `doctor` already count a task with `Task.pr` as work in progress; a `Blocked` task with it is counted the
    same way, so the lead is not called about it.
*   **Yielding to Release:** the background work loop (`step_and_merge`) checks `release::wants_lock(repo)` before each
    work item and stops when it is set (OD1).

### 7. Screens

All from existing Pyre parts (`Card`, `SettingRow`, `Select`, `Textarea`, `Dialog`, `Button`, `Banner`,
`List`/`ListRow`, `Table`). Mockup approval is waived for this run (owner, 2026-11-28; recorded under Mockups).

*   **Release tab:** Level gains "Land on main: land verified work on main after CI". Two rows, shown at every level
    with the help "Used at Land on main": **CI before landing** (`Select`: "Wait for CI" / "No CI: land after forge's
    own checks") and **Required checks** (`Textarea`, one name per line; help "Empty: every check that runs. Naming
    them is safer."). Choosing "Land on main" opens the raise dialog (title and primary button "Land on main"), which
    adds the protection result, the unknown-name warnings and the CI line. Outside text gains "Land on main like other
    tasks". Open PR rows add the entry state ("waiting for CI", "CI green", "being updated", "back with its worker",
    "waits for you: <why>", "stops at a pull request").
*   **Run page:** "Ship it" shows for both `pr` and `main`, and also for a job whose review is `pr #<n> waits for you`.
*   **Board:** unchanged components; the server's notes say what happens.

### 8. Safety summary (what changes from C2a §11)

| Rule | Where it is enforced |
|---|---|
| Only verified commits land | `land` pushes the entry's commit, which `ship` recorded after `verify_and_gate`; CI is read for that commit |
| Never force; only a fast-forward | a normal push, which GitHub refuses unless it is a fast-forward; `land` also checks that the commit contains `followed`; argument test |
| No agent-written change skips review | the cheap path only for a merge commit forge wrote from a tree computed in its own checkout without agent configuration; every worker run goes through the verifier and Sparks |
| Never on a protected base | raise check and before every landing, also after Ship it; a protected base stops the task at its PR; unreadable protection lands nothing |
| No green from nothing | zero checks never green; named checks each succeed, same-name reports combined; every-check green holds for two looks; timeout to the owner |
| Nothing lands for a cancelled task | the look, `land` and `merge_now` act only while the task is `Review` with this PR; a result for a task cancelled meanwhile is ignored |
| Only commits shipped at level `main` land | PRs opened before the raise become `stop` |
| One landing or merge at a time | the merge lock, taken only by the release worker and the team's work; the team's work loop yields to a waiting release action |
| No GitHub change becomes trusted without the owner's Accept, except forge's own landings | `follow` accepts directly only the commit of a `land` step; `features.json` asks before the push at level `main` |
| Ask list honoured | `ship` asks before every push, also of forge's updated commit (OD6) |
| Never-ship list | raise check, every ship, every landing |
| Run once | a repeated push of the same commit changes nothing; `follow` and the "already contained" check finish a crashed landing |
| Stored secrets not sent to agents through CI logs | log lines holding a stored value (or its base64 at any of the three offsets) are removed (OD10) |

## Alternatives Considered

### Alternative A: GitHub's auto-merge or merge button

*   **Pros**: No landing code; GitHub waits for CI itself.
*   **Cons**: Builds a merge or squash commit forge never checked; auto-merge needs branch protection, which keeps the
    project at `pr` in this plan.
*   **Reason for rejection**: Company plan Alternative C: the base must become exactly the verified commit.

### Alternative B: Land inside the team's merge step (the plan's wording)

*   **Pros**: Matches the plan's text.
*   **Cons**: The look must hand each green PR to the team loop through a new task state, and the loop must tell
    landing work from merge work.
*   **Reason for rejection**: OD1; the merge lock plus the yield flag gives the same one-at-a-time rule from one place.

### Alternative C: Full review after every moved base

*   **Pros**: One rule, with no special case for updates.
*   **Cons**: Every parallel task pays a second verifier and Sparks run for a merge no agent wrote.
*   **Reason for rejection**: The plan asks for a cheap re-verify after a clean update; forge's own checks and CI still
    run on the merge commit.

### Alternative D: Let the worker's clone do the update (`git merge` in the clone)

*   **Pros**: Reuses `update_branch` unchanged.
*   **Cons**: The clone's git configuration belongs to the agent (merge drivers, recorded resolutions,
    `.gitattributes`), so a "clean" merge there could hold any content.
*   **Reason for rejection**: The cheap path must not trust anything the agent controls; forge computes the merge in
    its own checkout.

### Alternative E: Rebase the task on the new base

*   **Pros**: A straight history.
*   **Cons**: Rewrites the verified commits; the branch on GitHub would need a force push.
*   **Reason for rejection**: Breaks "never force" and C2a's fast-forward-only pushes to forge's branches.

### Alternative F: Webhooks for CI results

*   **Pros**: Lands seconds after CI.
*   **Cons**: Needs forge reachable from the internet.
*   **Reason for rejection**: As C2a Alternative E; a minute's delay is small next to a CI run of several minutes.

## Risks and Mitigations

The ratings are the author's estimates.

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| A late-starting check is missed with "every check" | Medium / medium | Green must hold for two looks a minute apart; the dialog recommends named checks; with names, a missing check never counts as green |
| A busy team keeps the merge lock, so landings wait | Medium / medium | The team's work loop yields between items when a release action waits (OD1); the action waits only for the current item |
| Protection is added in the seconds between forge's check and its push | Low / medium | The owner's admin login could slip past it in that window; accepted: protection is checked right before every push, and a protected project's later tasks stop at their PRs |
| Task code run by CI prints an encoded secret that reaches the worker | Low / high | Lines holding stored values or their base64 are removed (OD10); other encodings are not caught (accepted, like C2a's accepted risk of CI running task code); the raise dialog's secrets warning (keep secrets in protected environments) shows again |
| A task changes code CI runs, which runs with the repository's secrets | Medium / high | Accepted in C2a; the same warning |
| A flaky check sends good work back | Medium / low | One rerun for Actions checks; the worker sees the log |
| A busy shared repository keeps moving main | Medium / medium | Moved bases are found at every look; forge's update is cheap; after 2 outside updates the owner decides |
| Someone merges a PR on GitHub while its task is back with the worker | Low / low | C2a's look marks the task done (a person's decision); the worker's later run is ignored and its clone removed |
| A crash between the landing push and recording it | Low / medium | `follow` accepts forge's own landed commit; the PR question or the "already contained" check finishes the task |
| A collaborator pushes between forge's fetch and push | Low / low | GitHub refuses the non-fast-forward push; the next look sees the moved base |
| One PR keeps failing to land and blocks others | Low / low | Each look tries the green entry with the oldest last attempt |
| Protection added after raising | Low / medium | Checked before every landing; such tasks stop at their PRs |
| The owner's Ship it lands without green CI | Low / medium | Only on a task handed to them for a CI reason, by an explicit press, logged; every other landing check still applies; a new commit after a moved base waits for CI again |
| A typo in a required check name | Medium / low | The raise dialog names checks that did not run on main's latest commit; otherwise the timeout hands tasks to the owner |
| Real GitHub does not mark a PR merged after a fast-forward of its base | Low / low | `land` finishes the task itself; the PR question is only the crash path; the manual run checks it |
| GitHub's rate limit (5,000 calls an hour) | Low / medium | Per look per waiting PR: C2a's `pr view` plus 2 CI calls, so 180 calls an hour per waiting PR: about 27 PRs waiting at once reach the limit, plus a few calls per landing or rerun; a refused call leaves the entry `pending` and the next look tries again |

## Non-Functional Requirements

*   **Security:** as C2a; the base is pushed only by `land`, only as a fast-forward to a commit forge checked itself,
    after green CI (or with CI off, or the owner's Ship it on a CI hand-off) on an unprotected base.
*   **Reliability:** each landing step checks GitHub first and is logged; the merge lock serializes landings, updates,
    ships and merges.
*   **Performance:** a look adds at most two `gh api` calls per PR waiting for CI and never waits for the merge lock;
    at most one release action (a landing, or an update and re-ship, which takes as long as one `verify_and_gate`) runs
    per project at a time, in the background; the 4-second team step never waits for the network.
*   **Compatibility:** projects at `local` and `pr` behave as today. Default `ci` is not written to the ship file.
    Rollback to the C2a binary: set every project at Land on main to Pull request (or Local) first; the old binary
    would otherwise treat level `main` as Local and merge locally.

## Additional Resources

*   [forge-company.md](forge-company.md) §3 "Release and operations", CUJ 2, Phase C2b.
*   [forge-company-c2a.md](forge-company-c2a.md), including its Build notes.
*   [forge-control.md](forge-control.md): D9 and the fence.

## Future Improvements

*   A configurable CI timeout, when a project's CI needs more than an hour.
*   Reruns for checks of services other than GitHub Actions (OD3).
*   Landing hand-started jobs (OD7).
*   Merge trains: one CI run for several tasks (company plan "Later").

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Three phases, each ending with a checkpoint. Heavy commands (cargo, e2e) run one at a time on this machine (CLAUDE.md
"one heavy job at a time": the machine has 15 GB). Forge's own gate and checks are never run on the forge repository
itself (CLAUDE.md "Forge is not used on itself"). This section gives files, signatures, the exact steps where the
Technical Plan leaves them open, and tests; for behaviour it points to the Technical Plan by section.

### Exact strings

`<a|b|c>` means one of the listed words; `<n>`, `<why>` and similar are filled in.

| Name | Text |
|---|---|
| Level option | `Land on main: land verified work on main after CI` |
| Raise dialog title and primary button (level `main`) | `Land on main` |
| Raise dialog failure line | `Forge cannot ship this project <by pull request|to main> yet:` |
| Raise dialog, tasks in progress (raising from Pull request to Land on main) | `<n> task(s) in progress will land on main after CI` |
| Raise dialog, tasks in progress (raising from Local) | as C2a (`… will ship by pull request` / `… will go back to the lead to be rebuilt on GitHub's version`), with "land on main after CI" in place of "ship by pull request" when the level is `main` |
| Stop reason, task cancelled during a re-ship | `cancelled` |
| Log after raising / lowering | `set to Land on main` / `set to Pull request` / `set to Local` |
| Task note, waiting | `Pull request #<n>: waiting for CI` |
| Task note, rerun | `Pull request #<n>: check <name> failed; forge reran it once` |
| Task note, landed | `Landed on main: pull request #<n>` |
| Task note, updating | `GitHub's main moved: forge checks the updated commit` |
| Task note, waits for Accept | `Pull request #<n>: waits for you to accept GitHub's newer version (Release tab)` |
| Task note, handed to the owner | `<why>: press Ship it, or merge or close pull request #<n> on GitHub` |
| Task note, stopped at the PR | `<why>: forge stops at the pull request; merge or close it on GitHub` |
| Run page status line, handed to the owner | `Handed to you: press Ship it, or merge or close the pull request on GitHub` (the run page shows no reason; the board's task note has it) |
| Job review, handed to the owner | `pr #<n> waits for you` |
| Why: timeout | `CI gave no result for 60 minutes` |
| Why: named check skipped | `required check <name> was <skipped|neutral|stale>` |
| Why: rounds | `GitHub's main moved 3 times from outside forge while this task waited` |
| Why: protected (stop and raise refusal) | `GitHub protects <base> (<branch protection|a ruleset>): forge never lands on a protected branch. Keep the project at Pull request` |
| Why: protection unreadable (raise refusal) | `forge could not read GitHub's protection of <base>: <error>` |
| Why: head changed | `pull request #<n> was changed on GitHub after forge verified it` |
| Why: ask | C2a's ask refusal, exactly as `ship` returns it (`waits for your Ship it: touches <files>`) |
| Raise refusal, no repository yet | `create the repository at Pull request first, then raise it to Land on main` |
| Raise warning, unknown name | `check <name> did not run on <base>'s latest commit: check the name` |
| Raise dialog CI line, one name | `Forge lands a task when CI check <name> is green on its exact commit` |
| Raise dialog CI line, several | `Forge lands a task when CI checks <a>, <b> are green on its exact commit` |
| Raise dialog CI line, every check | `Forge lands a task when every CI check that runs is green (a named list is safer: a check that starts late can be missed)` |
| Raise dialog CI line, no CI | `No CI: forge lands right after its own checks` |
| Log steps | `land started`, `land done`, `land failed`; `followed forge's own landing`; `rerun`; `ci green`; `ci failed`; `handoff <kind>`; `stop`; `the owner chose to land it` |
| Ship it result | `opened pull request #<n>: <url>` (C2a's `PR_OPEN`) |
| Merge commit message | `Merge GitHub's <base> into <branch> (forge)` |
| Worker feedback | `CI failed on GitHub (pull request #<n>):\n<output>` |

### Phase 1: the engine

#### 1. `app/src/release.rs` (Modify)

*   **Types.** `Ship.level` accepts `main`; `Ship.outside_text_level` accepts `main`; new `Ship.ci: Ci` with
    `#[serde(default, skip_serializing_if = "Ci::is_default")]`; `Ci { wait: bool, required: Vec<String> }`
    (camelCase, `deny_unknown_fields`, default `true`, `[]`). `Pr` gains `ci: String`, `ci_since: i64`, `green_at:
    i64`, `last_try: i64`, `failed_runs: Vec<u64>` (check run ids), `why: Option<String>`, `handoff: Option<String>` (all
    `#[serde(default)]`); the one `Pr { … }` literal in `ship` (today's `release.rs:922`) gets them through
    `..Default::default()`. `const CI_TIMEOUT_SECS: i64 = 3600`.
*   **Level checks.** `fn above(level: &str) -> bool` = `level != "local"`. The eight C2a places that name `"pr"`
    (today's `release.rs` lines): `shipping` (250, above); `set_policy`'s level validation (658: `local`, `pr`, `main`);
    its `outsideTextLevel` validation (661: `local`, `pr`, `main`); its raise branch (674: from `local` to `pr` or
    `main`, with the log at 697 naming the new level); its lowering branch (702: from `pr` or `main` to `local`, clear
    `waiting.main`, log `set to Local`; from `main` to `pr`, log `set to Pull request`); `follow`'s `move_main` call
    (997, above); `accept_github`'s `move_main` call (1161, above); `tick` (1187, above).
*   **Release worker** (Technical Plan §4). `static WANTS: LazyLock<Mutex<HashSet<String>>>`; `pub fn wants_lock(repo:
    &str) -> bool`; `static ACTING: LazyLock<Mutex<HashSet<String>>>`; `enum Action { Land(u64), Update(u64),
    Reship(u64) }`; `fn start_worker(jobs: &SharedJobs, repo: &str, action: Action, g: Github)`: inserts `repo` into
    `ACTING` before starting (returns at once if it was there), then runs `fn act(jobs, repo, action, g)` in
    `tokio::task::spawn_blocking`, inside `catch_unwind`, and removes `repo` from `ACTING` afterwards. `act` inserts the
    `WANTS` flag (a drop guard removes it, so a panic clears it), binds `let lock =
    crate::jobs::merge_lock(Path::new(repo)); let held = lock.lock()…` (as `set_policy` does), runs `land(…, &g)` or
    `update(…, &g)`, drops `held`, and for `Update` (when `update` returned `true`) and `Reship` calls
    `team::merge_now(jobs, repo, job)` before the guard drops the flag. `g` comes from `tick`, which already calls
    `Github::current()` on the loop thread and passes a clone into its background task; `ship`, reached through
    `merge_now`, calls `Github::current()` itself. **In tests** (`cfg(test)`), `start_worker` calls `act` on the calling
    thread unless the test sets `#[cfg(test)] static SPAWN_WORKER: AtomicBool`, so the thread-local test `Github`
    (C2a's `Github::set_for_test`) is the one every step sees, no Tokio runtime is needed, and the test can assert as
    soon as `poll_prs` returns. `#[cfg(test)] static PANIC_IN_WORKER: AtomicBool` makes `act` panic after raising the
    flag (R26).
*   **`fn protection(g: &Github, slug: &str, base: &str) -> Result<Option<String>>`**: `gh api
    repos/<slug>/branches/<base> --jq .protected` (`true` → `Some("branch protection")`) and `gh api
    repos/<slug>/rules/branches/<base>` (a non-empty JSON array → `Some("a ruleset")`); `None` when neither; an error
    when either call fails.
*   **`raise_check`**: when `policy.level == "main"`: with `create` offered, the refusal "create the repository at Pull
    request first, …"; otherwise the protection refusal (or the unreadable text), and the unknown-name warnings in a
    new `Raise.warnings: Vec<String>` (from `ci_of` on the fetched base). `Raise` gains `ci: String` (the dialog's CI
    line).
*   **`set_policy`**: `ci.required` validation (at most 30 names, none empty or with surrounding spaces). Raising from
    `local` to `pr` or `main` is C2a's path; `pr` to `main` runs `raise_check` under the merge lock and keeps
    `followed`; on raising to `main`, entries change by Technical Plan §2's table; logs `set to Land on main`.
*   **`ship`**: Technical Plan §3's three changes: step 5 adds `features.json` to the ask at level `main`; step 3 for
    the owner's Ship it on an `owner` entry of kind `ci` or `rounds` (calling `team::rounds_reset` for `rounds`, then
    `team::pr_resumed`, the job review back to `pr #<n>`, and returning `opened pull request #<n>: <url>`); step 10
    records the entry (and calls `team::pr_resumed` when the previous state was `owner`, the `ask` case).
*   **`follow`**: before the owner-owned check, if the fetched commit is the commit of a `land` log step (any status),
    accept it directly (`update-ref` with the old value, under the ship mutex) and log `followed forge's own landing`
    as a `land` step (OD5).
*   **CI reading.** `struct Check { name: String, result: CheckResult, id: Option<u64>, run: Option<u64>, summary:
    String }`; `enum CheckResult { Success, Failed, Pending, Other(String) }`; `fn ci_of(g: &Github, slug: &str, sha:
    &str) -> Result<Vec<Check>>`: `gh api repos/<slug>/commits/<sha>/check-runs?per_page=100` (`id` the check run id;
    `run` parsed from a `details_url` containing `/actions/runs/<id>/`; `summary` from `output.title` and
    `output.summary`) plus `gh api repos/<slug>/commits/<sha>/status` (the combined status: each entry of `statuses` a
    `Check` without `id` or `run`). `shortcut: one page of 100 check runs; paginate when a repository has more.`
*   **`enum Verdict { Green, Pending, Failed(Vec<Check>), Owner(String) }`; `fn ci_verdict(checks: &[Check], ci: &Ci,
    failed_runs: &[u64]) -> Verdict`**: Technical Plan §4 step 6, pure. The every-check two-look rule (step 7) is applied
    by `poll_prs` with `green_at`.
*   **`fn secret_values(repo: &str, team: Option<&Team>) -> Vec<(String, String)>`**: the (value, name) list
    `secret_hits` builds today (Keys panel values and env-file values, 8 characters or more), extracted; `secret_hits`
    calls it.
*   **`fn ci_output(repo: &str, g: &Github, slug: &str, failed: &[Check]) -> String`**: OD10 (names, results,
    summaries up to 500 characters each, the last 80 lines of `gh run view <run> --repo <slug> --log-failed` per
    Actions run, at most 8,000 characters); removes every line that contains a value from `secret_values(repo,
    team::load(repo).as_ref())` or that value's base64 at any of the three offsets (the base64 of the value prefixed with
    zero, one and two padding bytes, each with the edge characters that depend on the padding dropped).
*   **`fn rerun(g: &Github, slug: &str, run: u64) -> Result<()>`**: `gh run rerun <run> --failed --repo <slug>`.
*   **`fn handoff(jobs: &Jobs, repo: &str, p: &Pr, kind: &str, why: &str)`** (kinds `ci`, `rounds`, `ask`): entry
    state `owner` with `why` and `handoff`, a `handoff <kind>` log step, `jobs.set_review(job, "pr #<n> waits for
    you")`, then `team::pr_to_owner`. **`fn stop_at_pr(repo: &str, p: &Pr, why: &str)`**: state `stop` with `why`, a
    `stop` log step, `team::pr_note` with the stop note.
*   **`fn outside_moved(f: &ShipFile, repo: &str, sha: &str) -> bool`**: a `follow` or `accept` log step whose commit is
    not contained in `sha`.
*   **`fn update(jobs: &Jobs, repo: &str, number: u64, g: &Github) -> Result<bool>`**: Technical Plan §6 steps 1 to 4, under the
    merge lock the worker holds; `true` when `M` is ready to ship. `merge-tree` and `commit-tree` run through C2a's
    `git_cmd` options (it already sets `SAFE_GIT`, `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`) plus `-c
    attr.tree=<followed>` and, for `commit-tree`, `GIT_AUTHOR_*`/`GIT_COMMITTER_*` set to `forge <forge@localhost>`.
    The clone's fast-forward is `jobs::git_task(clone, repo, ["merge", "--ff-only", M])` (fenced, hooks already off);
    `jobs::fetch_task` then records the clone's head as `refs/forge/tasks/<job>` (which also keeps `M` from garbage
    collection) and must return `M`; `jobs.set_verified(job, Some(M))`. On a conflict, `files` is `merge-tree`'s
    `--name-only` list joined with ", ", and `update` calls `team::pr_conflict(&job_record, repo, number, &files)`.
*   **`poll_prs(jobs: &SharedJobs, repo: &str, g: &Github)`** (its `jobs` parameter becomes `SharedJobs`, which `tick`
    already has): after C2a's merged and closed handling (with the landed note of Technical Plan §4), the level-`main`
    steps of Technical Plan §4; then `start_worker` with one action, chosen as Technical Plan §4's release worker
    paragraph says, passing its own `g`.
*   **`fn landed(jobs: &Jobs, repo: &str, p: &Pr, head: Option<String>, note: &str, task_note: &str) -> Result<()>`**:
    the finishing steps C2a's `poll_prs` runs for a landed PR (`release.rs` `poll_prs` "MERGED" branch: job review,
    worktree, task ref, `team::pr_landed`, entry `merged`, log step), extracted so `poll_prs` and `land` share them.
*   **`fn land(jobs: &Jobs, repo: &str, number: u64, g: &Github) -> Result<()>`**: Technical Plan §5, under the merge
    lock the worker holds (it asks `gh pr view` again for the head).
*   **Fixture** (C2a's `fixture` module): `Fx.jobs` becomes `SharedJobs` (`Arc<Jobs>`); the four existing
    `poll_prs(&fx.jobs, …)` calls and other `fx.jobs` uses compile unchanged through `Deref` or get `&fx.jobs` as
    `&SharedJobs`. The race test uses `#[cfg(test)] thread_local! { static BETWEEN_FETCH_AND_PUSH:
    RefCell<Option<Box<dyn Fn()>>> }` in `release.rs`, which `land` calls after its step 2; `Fx::between_fetch_and_push(f)`
    sets it.
*   **Tests** (C2a's fixture; the fake `gh` of item 4 scripts CI). IDs for the checkpoint and the diff review:
    - **R1** `ci_verdict` table: named success → Green; named missing → Pending; named failed → Failed; named skipped →
      Owner; every-check with zero checks → Pending; every-check with one success and one skipped → Green; one pending
      → Pending; a status `error` → Failed; a status `success` satisfies a named check; a status `success` and a check
      run `failure` with the same name → Failed; a failed check run whose id is in `failed_runs` → Pending.
    - **R2** Landing: at level `main`, a task ships (PR #1, state `pending`, nothing pushed to `main`). CI success on its
      commit; a look lands it. The bare repository's `main` is the verified commit; `followed` and local main equal it;
      the task is `Done` with note `Landed on main: pull request #1`; its clone is gone; the log has `land started` and
      `land done`.
    - **R3** Every-check mode: the first green look does not land; the next look a poll interval later does. A check
      that appears pending at the second look stops it.
    - **R4** CI wait off: the look after the PR opens lands it.
    - **R5** `stop`: an outside-text task with `outsideTextLevel: "pr"` and a hand-started job never land after CI
      success.
    - **R6** Rerun: an Actions check fails → `run rerun <run> --failed` in the calls log; `failed_runs` holds the failed
      check run's id. The next look still sees that old check run and waits. The new check run fails → task `Todo`
      with feedback starting `CI failed on GitHub (pull request #1)` and holding the fake's log text; `attempts` 1;
      state `rework`. A log line holding a Keys value, or its base64, is not in the feedback. A failed commit status
      goes back without a rerun.
    - **R7** Timeout: `ci_since` 61 minutes back with no checks → task `Blocked`, `awaiting_lead` false, `Task.pr` kept,
      job review `pr #1 waits for you`. A merge on the fake GitHub then makes it `Done` (C2a path).
    - **R8** Ship it after a `ci` hand-off: `shown_commit_matches(job, Some(sha))`, then `Jobs::merge(job, false,
      true)` (as main.rs's approve route does). State `green`; log `the owner chose to land it`; task `Review` with
      `Task.pr`; the result is `opened pull request #1: …`. The next look lands it. With protection added before that
      look, the entry becomes `stop` and nothing is pushed.
    - **R9** Ship it after a `rounds` hand-off: `base_rounds` 0, state `pending`; the next look updates the task.
    - **R10** Named check skipped → handed to the owner at once.
    - **R11** Forge's update after a forge landing: two tasks on the same `followed`; the first lands; at the next look,
      with the second's CI still pending, the worker writes `M` (parents: the old commit and `followed`; author forge).
      The clone's HEAD is `M`; `verified_sha` is `M`; `base_rounds` 0; the task is `Review` with `Task.pr`; PR #2's
      head on the bare repository is `M`; state `pending`; no verifier or Spark job was started.
    - **R12** Forge's update ignores the clone's configuration: a merge driver configured in the clone (that would
      rewrite a file) has no effect; `M`'s tree equals `git merge-tree --write-tree` in a plain checkout.
    - **R13** Conflict: both sides edit the same line → task `Todo` with the conflict feedback; the clone's
      `origin/main` is the current `followed`; verifier job cleared; attempts unchanged; state `rework`; nothing pushed.
      The worker's next finished run starts a verifier.
    - **R14** Outside movement: a collaborator commit on the bare repository's `main` → after `follow` accepts it, the
      update counts round 1. At the third outside movement the task is handed to the owner with no update. An outside
      commit hidden behind a later forge landing still counts.
    - **R15** Ask after an update: a task touching `.github/**`, shipped with Ship it, then updated cleanly → handed to
      the owner (`ask`) with `Task.pr` kept; Ship it ships `M` and the task returns to `Review`. A `features.json` change
      asks at level `main`.
    - **R16** Raising: a PR opened at level `pr` (its commit changes `features.json`) becomes `stop` on raising to
      `main` and never lands. An outside-text task's and a hand-started job's entries stay `stop` across `main → pr →
      main`. A `green` entry becomes `pending` on raising back and lands only after CI is read again. Raising from Local
      with no repository yet to `main` is refused with the "create the repository at Pull request first" text.
    - **R17** Auto-merge off: after a clean update the task ships without a second Ship it.
    - **R18** A merge wait for memory during `merge_now` leaves state `reship`; the next look's worker ships it.
    - **R19** Cancelled: a `green` entry whose task was cancelled never lands. A task cancelled while `merge_now` runs
      `verify_and_gate` is not revived by the "opened" result, and its entry becomes `stop`.
    - **R20** `merge_now` with a refusal naming only failed units: `task.pending` set, `Task.pr` cleared, state
      `rework`, no second ship at the next look.
    - **R21** Lowering to Local between the update and `merge_now`: `merge_now` does nothing (no local merge of `M`).
    - **R22** Waiting for Accept (an owner-owned change on the bare repository): nothing lands; the green task's note
      says it waits for Accept.
    - **R23** Protection: raising to `main` refused for classic protection, for a ruleset, and when the call fails.
      Protection added after raising → the entry becomes `stop`, the task stays `Review` with its PR and the stop note,
      nothing is pushed. Protection unreadable at landing → nothing pushed, still `green`. An unknown required name
      gives a warning, not a refusal.
    - **R24** Crash after the push: the bare repository's `main` already at the entry's commit; the log's last step
      `land started`; the task touched `forge.json` (shipped with Ship it) → `follow` accepts it with no
      `waiting.github`; the PR question finishes the task with note `Landed on main: pull request #1`; no second push
      to `main`. The same with the fake's auto-merge marking off → the "already contained" check finishes it.
    - **R25** Race: through `between_fetch_and_push`, a commit lands on the bare repository's `main` → `land failed`,
      nothing recorded as landed; the next look updates the task.
    - **R26** Lock and yield: with the yield flag set, the team's work loop runs no further item. With a spawned worker
      (`SPAWN_WORKER` set, a Tokio runtime built by the test, and, under the fixture's `ENV_LOCK`,
      `FORGE_TEST_RUNTIME=1`, `FORGE_TEST_GH=<fake gh>` and `FORGE_TEST_GITHUB=<fixture GitHub folder>` set in the
      process environment and removed afterwards, so every `Github::current()` on the worker thread resolves to the
      fake), a held merge lock makes the worker wait while a second look still runs `follow`, reads CI and starts no
      second worker; the worker lands once the lock is released. With `PANIC_IN_WORKER` set, the flag and the `ACTING`
      entry are cleared after the panic.
    - **R27** Fairness: a green entry whose push keeps failing does not stop a second green entry from landing at the
      next look.
    - **R28** Head changed (a commit pushed to the forge branch) → state `stop`, task `Review` with the stop note; also
      when found in `land`.
    - **R29** Combined statuses: a context that posted `pending` and then `success` counts as success.
    - **R30** Two green at once: two tasks with named checks both green at the same look; the first lands; the second
      is not picked for landing while its base is moved, is updated by the next look's worker, gets CI again, and
      lands.
    - **R31** Arguments: C2a's argument test extended: the only push refspec to a base is `<sha>:refs/heads/main` from
      `land`, with `sha` a recorded verified commit; still no `--force`, `--force-with-lease`, `--mirror`, `--delete`,
      `+`.

#### 2. `app/src/team.rs` (Modify)

*   `Task.base_rounds: u32` (serde default, skipped when 0).
*   **Merge path.** The team's `merge(jobs, repo, tid, job, ops)` is split: the `known_red` computation and the
    `ops.merge` call stay; the result arms move into `fn merge_result(jobs: &SharedJobs, team: &mut Team, tid: &str,
    job: &str, result: Result<String>, reship: bool) -> After`, where `After` is `Nothing`, `Stop` (task no longer
    `Review` with its PR: the result was ignored), `Rework` or `ToOwner(String)` (an ask). `merge` calls it with `reship`
    false and behaves exactly as today. With `reship` true it differs as Technical Plan §6 says: ignore the result
    unless the task is still `Review` with its PR (`Stop`); an `ASK_WAIT` sets the task `Blocked`, `awaiting_lead`
    false, `Task.pr` kept and the hand-off note (the shared `fn to_owner(team, tid, n, why)` that `pr_to_owner` also
    uses) and returns `ToOwner(text)`; a `LEAD_STUCK` refusal makes the task stuck for the lead as today, clears `Task.pr` and
    returns `Rework`; a units-only refusal or any other refusal also clears `Task.pr` and returns `Rework`.
*   **`pub fn merge_now(jobs: &SharedJobs, repo: &str, job: &str)`** = `merge_now_with(jobs, repo, job,
    &Prod(jobs.clone()))`; **`fn merge_now_with(jobs, repo, job, ops: &dyn Ops)`** (tests pass a fake `Ops`): does
    nothing unless `release::shipping(repo)` is level `main` and the task whose `worker_job` is `job` is `Review` with
    `Task.pr`; then the same path as `merge` (owner false) with `reship` true. After `with_team` returns (the team lock
    released), it applies `After` to the ship file: `Stop` → `release::stop_at_pr` with "cancelled"; `Rework` → state
    `rework`; `ToOwner(text)` → entry state `owner`, kind `ask`, the job review `pr #<n> waits for you`, a log step
    (the team side is already done, so `team::pr_to_owner` is not called again). Lock order: team lock and ship mutex
    are never held together here.
*   **`pub fn count_round(repo: &str, job: &str) -> Result<bool>`** (adds one; `true` when it reached 3),
    **`pub fn rounds_reset(repo: &str, job: &str) -> Result<()>`**, **`pub fn pr_note(repo: &str, job: &str, text:
    &str) -> Result<()>`** (replaces `pr_merged_waiting`; C2a's caller passes its text),
    **`pub fn pr_ci_failed(repo: &str, job: &str, n: u64, output: &str) -> Result<()>`**, **`pub fn pr_conflict(w: &Job,
    repo: &str, n: u64, files: &str) -> Result<()>`** (`w` the worker's job, so `refresh_base(w)`, `base_ref(w)` and
    `update_cmd` work as in `accept_worker_run`; `refresh_base` runs first, then `with_pr_task(repo, &w.id, …)`), **`pub fn pr_to_owner(repo: &str, job: &str, n: u64, why: &str) -> Result<()>`**,
    **`pub fn pr_resumed(repo: &str, job: &str, n: u64) -> Result<()>`**: Technical Plan §6, all through
    `with_pr_task`.
*   **`pr_landed`** gains `task_note: &str` (today it hard-codes "Landed: pull request #n merged on GitHub"); C2a's
    caller passes that text, `landed` passes `Landed on main: pull request #<n>` for forge's landings.
*   `fn conflict_back(team: &mut Team, tid: &str, base: &str, files: &str)`: the conflict feedback and the `Todo` move,
    extracted from `accept_worker_run`, which keeps its behaviour.
*   `step`: clear `Task.pr` on a task neither `Review` nor `Blocked`.
*   `step_and_merge`: before each work item, `if crate::release::wants_lock(&r) { break }`.
*   **Tests** (fake `Ops` and the release fixture):
    - **T1** `merge`'s existing tests pass after the split.
    - **T2** `merge_now_with`: result "opened pull request #2" → `Review` with `Task.pr` 2; a refusal → `Todo`,
      `Task.pr` none, `After::Rework`; a `LEAD_STUCK` refusal → stuck for the lead, `Task.pr` none, `After::Rework`; `ASK_WAIT` → `Blocked`, `awaiting_lead` false, `Task.pr` kept, `After::ToOwner`;
      with auto-merge off the merge still runs; a task cancelled before the result → `After::Stop`, still cancelled.
    - **T3** `pr_conflict` → `Todo` with the conflict feedback, verifier job none, attempts unchanged.
    - **T4** `pr_ci_failed` → verdict `by: "ci"`, attempts +1, `Task.pr` none; on the last try → stuck for the lead.
    - **T5** `pr_to_owner` → `Blocked`, `awaiting_lead` false, `Task.pr` kept; the lead is not started after several
      passes; `doctor` reports no deadlock. `pr_resumed` → `Review`.
    - **T6** `count_round` returns `false`, `false`, `true`; `rounds_reset` sets 0.
    - **T7** The yield flag stops `step_and_merge` before the next item.

#### 3. `test/e2e/fake-gh.mjs` (Modify)

*   The slug of `api repos/<o>/<r>/…` calls comes from the path; test-only commands take `<o/r>` as their third word
    (`checks set <o/r> …`) and log under it.
*   State per repository in `state.repos[<o/r>]`: `checks` (by commit, a list of check runs), `statuses` (by commit, by
    context, the latest state), `protected` (by branch: `classic`, `ruleset` or none), `logs` (by run id), `nextCheck`
    (a counter from 1), `failProtection`, `noAutoMerge`. `reset` clears it as today.
*   New calls, matching item 1 exactly:
    - `api repos/<o/r>/commits/<sha>/check-runs?per_page=100` → `{ total_count, check_runs: [{ id, name, status,
      conclusion, details_url, output: { title, summary } }] }`, the latest check run per name;
    - `api repos/<o/r>/commits/<sha>/status` → `{ state, statuses: [{ context, state }] }` (latest per context);
    - `api repos/<o/r>/branches/<b> --jq .protected` → `true` for `classic`, else `false`; exit 1 with
      `failProtection`;
    - `api repos/<o/r>/rules/branches/<b>` → `[{ "type": "pull_request" }]` for `ruleset`, else `[]`; exit 1 with
      `failProtection`;
    - `run rerun <run> --failed --repo <o/r>` → each failed check run of that run (latest per name) gets a new check
      run with a new id, the same name and run, status `queued`;
    - `run view <run> --repo <o/r> --log-failed` → `logs[run]`;
    - `pr view`: a PR whose head commit is contained in its base branch reports `MERGED` with `mergeCommit` = the head
      (as GitHub does after a fast-forward of the base), unless `noAutoMerge`.
*   Test-only commands:
    - `checks set <o/r> <sha> <name> <queued|in_progress|completed> [conclusion] [run]` adds a check run with id
      `nextCheck++` (the newest per name wins) and, with a run, `details_url`
      `https://github.com/<o/r>/actions/runs/<run>/job/<id>`;
    - `checks list <o/r> <sha>` prints the latest check run per name as JSON (tests read new ids from it);
    - `statuses set <o/r> <sha> <context> <state>`; `protect <o/r> <branch> <classic|ruleset|off>`; `log set <o/r>
      <run> <text>`; `fail-protection <o/r> <on|off>`; `no-auto-merge <o/r> <on|off>`.

**Phase 1 checkpoint:** `cargo test` (in `app/`) alone, then `node --test test/*.test.ts`. Goldfish diff review (EGM,
with the ponytail plugin's review checks: correct, safe, holds under load, tested, fast, lean). Commit locally on
forge's `main` (not pushed).

### Phase 2: the screens and the e2e proof

`app/src/main.rs` needs no change: `ship_state` already serializes `policy` and `prs` with serde, so the new fields
reach the page; `POST /ship/check` serializes `Raise`; the approve route never reads the job's review, so a `pr #<n>
waits for you` job already reaches `ship` (its step 3 handles it).

#### 4. `web/src/api.ts` (Modify)

*   `Ship.level: "local" | "pr" | "main"`, `Ship.outsideTextLevel` adds `"main"`, `Ship.ci?: { wait: boolean;
    required: string[] }` (absent means the default); `Pr` gains `ci`, `ciSince`, `greenAt`, `lastTry`, `failedRuns`,
    `why`, `handoff`; `Raise` gains `ci: string` and `warnings: string[]` (the fallback `Raise` literal in
    Release.tsx's `chooseLevel` gets `ci: ""`, `warnings: []`); `Repo.ship.level` adds `"main"`.

#### 5. `web/src/views/Release.tsx` (Modify)

*   As in Technical Plan §7. `above` becomes `level !== "local"`. The CI rows save through the existing `useSaveQueue`
    and `policyNow` (every save carries all edits on screen).
*   `chooseLevel(level)`: `local` saves directly (as today); a lower level than the current one (`main` → `pr`) saves
    directly too (lowering is always allowed, Technical Plan §2); a higher level opens the raise dialog with
    `policyNow({ level })` (today hard-coded to `"pr"`), whose title and primary button are "Ship by pull request" or
    "Land on main" and whose failure line names the level. `RaiseReport` takes the level and the current level: it shows
    `r.ci`, each of `r.warnings`, and the tasks-in-progress sentence of "Exact strings" for that raise (today's
    hard-coded "ship by pull request" texts become level-dependent). PR rows show the entry state of Technical Plan §7.

#### 6. `web/src/views/Runs.tsx`, `web/src/views/Team.tsx` (Modify)

*   Runs.tsx: `ships` becomes `shipLevel !== undefined && shipLevel !== "local"`. A new `handedOff = /^pr #\d+ waits for
    you$/.test(review)`: such a job shows "Ship it" (with the shown commit, as C2a) and the run page status line of
    "Exact strings" (its own variable, not `onGithub`, which would set `done` and hide Ship it); Send back, the "Send back
    on" model picker and Discard are hidden for it (the PR is open), which needs `!handedOff` on those three since `done`
    is false for this review.
*   Team.tsx: `ships={repo.ship?.level === "pr"}` becomes "not local", so an ask-list task at level `main` reads "Ship it
    or send it back".

#### 7. `test/e2e/fake/lead-landing.json`, `test/e2e/fake/worker-landing.json`, `test/e2e/landing.e2e.ts` (Create)

*   `lead-landing.json`: plans T1 "Add hello.txt" only when `hello.txt` is missing and no task ref exists (as
    `lead-release.json`); otherwise plans nothing.
*   `worker-landing.json`: appends a line with the date to `hello.txt` and commits (every run makes a change).
*   `landing.e2e.ts`, one test, 10-minute timeout, recording a video:
    1. As `release.e2e.ts` step 1 (never-ship list, repository, fake GitHub). On the Release tab, type `ci` in Required
       checks, pick "Land on main"; the dialog names `github.com/forge-e2e/<name>` and "CI check ci is green"; press
       "Land on main"; the log shows `set to Land on main`.
    2. Team with `fake:lead-landing`, `fake:worker-landing`, `fake:verifier-pass`, started.
    3. T1 shows `Pull request #1: waiting for CI`; the bare repository's `main` is unchanged.
    4. With `slug` = `forge-e2e/<name>` and `sha` = T1's `verifiedSha` (the `job()` helper, as in `release.e2e.ts`):
       `fakeGh('log', 'set', slug, '41', 'Error: expected hello')`, then `fakeGh('checks', 'set', slug, sha, 'ci',
       'completed', 'failure', '41')`; within 30 seconds the calls log has `run rerun 41 --failed` and `fakeGh('checks',
       'list', slug, sha)` shows `ci` queued with a new id; report the rerun's result by adding a newer check run,
       `fakeGh('checks', 'set', slug, sha, 'ci', 'completed', 'failure', '41')`; T1 goes back to its
       worker (a `ci` verdict whose notes hold "Error: expected hello"); its next commit appears on the same branch;
       still one `pr create` in the calls log.
    5. While T1 waits for CI on its new commit, a collaborator pushes `notes.md` to the bare repository's `main`; within
       30 seconds, with CI still pending, T1's verified commit changes to a merge whose parents are the old commit and
       GitHub's new `main`, `baseRounds` is 1, T1 has the same number of verifier jobs as before, the new commit is on
       the same branch, and the note returns to `Pull request #1: waiting for CI`.
    6. `fakeGh('checks', 'set', slug, <T1's new verifiedSha>, 'ci', 'completed', 'success')`; within 30 seconds T1 is `Done` with `Landed on main: pull request #1`; the
       bare repository's `main` equals T1's verified commit; local main has `hello.txt` and `notes.md`; no call has
       `--force`.
    7. `fakeGh('protect', slug, 'main', 'classic')`; choose Level "Pull request" (saved directly, log `set to Pull
       request`), then "Land on main": the dialog shows the protected refusal and only Close.
    8. Screenshots of the Release tab at 1440, 1024 and 390 px (no sideways scroll) and of the board with T1 landed.

#### 8. Evidence: `docs/designs/forge-company-c2b/evidence/` (Create)

*   `landing.webm` (the recording of item 7, CUJ 2 up to the landing, rewritten only with `FORGE_E2E_EVIDENCE=1` as
    C2a's test does) and the screenshots of item 7 step 8.

**Phase 2 checkpoint:** `npx tsc --noEmit -p web`, `node --test test/*.test.ts`, `npx oxlint -c .oxlintrc.json
web/src`, `npm --prefix web run build`, then `npm run test:e2e` alone (the whole suite, `release.e2e.ts` included).
Goldfish diff review. Commit locally.

### Phase 3: docs and the manual run

#### 9. `README.md`, `CLAUDE.md` (Modify)

*   README: level Land on main, the CI rules, what "handed to you" means.
*   CLAUDE.md: the hard rule on pushing names Land on main (only a fast-forward of a commit forge checked, after green
    CI or the owner's Ship it, on an unprotected base); "Decided, not built yet" marks C2b built and C3 next.

#### 10. Rollout

1.  Install: `npm run app:deploy && systemctl --user restart forge-app`. No project changes level.
2.  Rollback: as Non-Functional Requirements "Compatibility" says (lower every project at Land on main first), then
    install the previous binary.

#### 11. The manual run on real GitHub (owner present; not part of the build's checks)

*   As C2a's manual run (its item 19): a throwaway forge with `FORGE_HOME=$(mktemp -d) FORGE_TEST_RUNTIME=1
    FORGE_REAL_GITHUB=1` and without `FORGE_TEST_GH` and `FORGE_TEST_GITHUB`, so Release uses the real `gh` while the
    agents stay scripted. The owner's token comes through forge's secret request tool (a private card; the value is
    written to a file, never shown in chat), lives only in the forge process's `GH_TOKEN`, and the file is deleted
    after the run; the owner revokes the token.
*   Before: the owner adds a minimal Actions workflow with one job named `ci` to `forge-release-sandbox` and leaves
    `main` unprotected.
*   Steps: register the clone; set Land on main with required check `ci`; start a team with `fake:lead-landing`,
    `fake:worker-landing`, `fake:verifier-pass`; see PR #N and the `ci` run on GitHub; see the landing (`main` equals
    the verified commit; GitHub shows the PR merged, which also checks the assumption in Risks); then add a branch
    protection rule on GitHub and see the raise dialog refuse Land on main.
*   Recorded in `docs/designs/forge-company-c2b/evidence/manual/`: a video, `git ls-remote` of `main` against the
    verified commit, the ship file's log (token-free), and `notes.md` (date, what passed, what did not).

**Phase 3 checkpoint:** the owner reads the README diff; the manual run waits for the owner's token.

### Mockups

The company plan asks for owner-approved mockups before building screens. The owner waived mockup approval for this
whole autonomous run (2026-11-28). C2b adds only rows, options and texts to the C2a Release tab, from existing Pyre
parts; the owner reviews the built screens (item 8) at the end of the run.

### New Pyre parts

None. If the build finds one missing, it stops and lists it for the owner instead of building a one-off.

### Working beside C2a as built

*   **Changed:** the eight places in release.rs that name `"pr"`, plus Release.tsx, Runs.tsx and Team.tsx, read "not local";
    `follow` accepts forge's own landed commit directly; `ship`'s ask check adds `features.json` at level `main`;
    `pr_merged_waiting` becomes `pr_note`; `pr_landed` takes its task note; C2a's landed-PR steps in `poll_prs` move
    into `landed`; `poll_prs` takes `SharedJobs` (and the fixture's `jobs` becomes `SharedJobs`); `secret_hits`'s value
    list moves into `secret_values`; the team's `merge` result arms move into `merge_result`; `accept_worker_run`'s
    conflict feedback moves into `conflict_back`; `step_and_merge` yields to the release worker; the argument test
    allows one more refspec; the fake `gh` reports a PR merged when the base contains its head.
*   **Kept:** `ship` steps 1 to 11 apart from the three changes, the foreign-commit and secret checks, `follow`'s other
    rules and Accept, the once-a-minute look, the run-once rule (ask GitHub first), the never-ship checks, `with_ship`
    and its mutex, the hardened git options and `gh` timeout, `main.rs`.
*   **C2a statements that change at level `main`:** "never uploads to main" (C2a Owner summary) and "Never push the base
    (except while creating a repository)" (C2a §11) gain "or when landing, at level `main`, a commit forge checked";
    "never merges a PR" stays true (a fast-forward of the base, after which GitHub marks the PR merged). C2a's "a look
    never waits for the merge lock" still holds: landings and updates take the lock in the release worker, outside the
    look.

### Verification Plan

*   **Unit:** `cargo test` (items 1 and 2: R1 to R31, T1 to T7); `node --test test/*.test.ts`.
*   **Static:** `npx tsc --noEmit -p web`; `npx oxlint -c .oxlintrc.json web/src`.
*   **E2E:** `npm run test:e2e` with `landing.e2e.ts` and the existing suite.
*   **Evidence:** item 8; later the manual run of item 11.
*   **Review:** Goldfish diff review after Phases 1 and 2.

--------------------------------------------------------------------------------

## Build notes (2026-12-02)

Built in three phases plus a security pass; OD1 to OD10 taken as written. Proof: `cargo test` (248 passed, 2 ignored;
21 new C2b unit tests (18 on bare repositories and the fake `gh` and 3 team tests) cover R1 to R31 and T2 to T7, `node --test test/*.test.ts`
(86, 85 pass, 1 skipped), both TypeScript projects, `oxlint` (no new findings in the touched files), `landing.e2e.ts`
and the full e2e suite. Evidence: `forge-company-c2b/evidence/` (`landing.webm`, `release-1440.png`,
`release-1024.png`, `release-390.png`, `board-landed.png`, the suite's result). The manual run (item 11) waits for the
owner's token.

### Deviations

*   **Outside-text tasks** stop at the PR unless `outsideTextLevel` is `main` (the plan's step 10 named only `pr`; a
    task at `local` already waited for Ship it and stops too).
*   **Run ids for reruns and logs** are taken only from details URLs of this repository's own Actions runs
    (`https://github.com/<slug>/actions/runs/<id>/`), so another app's check cannot name a run for forge to rerun or
    read. A `#` or `%` in the base name is escaped in the protection calls.
*   **`merge-tree -z`** reads the conflicting names NUL-separated. When forge cannot move the clone forward to its
    merge commit, the task goes back to its worker as after a conflict ("your checkout (forge could not move it to the
    updated commit)").
*   **The rerun note stays** until CI answers; "waiting for CI" is not written over it. While a GitHub change waits for
    Accept, no landing is picked. Extra log steps: `update` (forge's merge commit), `handoff` with the note
    `handoff <kind>: <why>`, `stop`.
*   **Goldfish reviews**: the per-phase diff reviews were replaced by one fresh security review of the whole diff at the
    end (as the run's instructions asked). It found 8 issues, none critical, all fixed (commit `0d9fca3`), each with a
    test that fails without the fix except the round-counting one, whose error path real git cannot produce (it reports
    an unknown commit as a conflict):
    - every write a look makes needs the entry to still have the commit and state the look read (a copy minutes old
      could have marked a newer commit green, or rejected the task's newer run);
    - changing the CI or outside-text rules at level main re-judges waiting entries (§2's table, and outside-text work
      stops when its level is no longer `main`);
    - `with_pr_task` acts only on the task's current worker job, and a landed PR's checkout is not removed while a
      newer run of the task uses it (an obsolete PR closed or merged on GitHub never stops or kills the newer run;
      the plan's Risks row "merged while back with the worker" is therefore not handled: the task carries on);
    - more check runs than one page (100) count as pending, never green;
    - an outside round counts only once forge's merge gave an answer (a commit or a conflict);
    - `land` checks the task and entry again right before the push (a cancel takes the team lock, not the merge lock);
    - CI text is cleaned of secret lines before any cut, and URL-safe base64 is matched too;
    - `follow` moves local main at level `main` as at `pr`.
*   **UI**: the raise dialog shows unknown-name warnings in the danger colour; no new Pyre part.

### Not tested

*   Real GitHub (the manual run): real check-run, status, protection and rules answers, whether GitHub marks a PR
    merged after a fast-forward of its base, `gh run rerun --failed` and `gh run view --log-failed` output.
*   Several hundred check runs per commit (forge reads one page and waits), rulesets in evaluate mode.
*   The release worker under a long real team queue (the yield is unit-tested with a fake queue and a held lock).

--------------------------------------------------------------------------------

*Drafted with EGM*
