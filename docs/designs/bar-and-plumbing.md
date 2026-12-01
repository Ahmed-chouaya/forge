# The bar and the plumbing: forge tells a broken setup from a bad task

*   **Author:** Ahmed Chouaya (with Claude)
*   **Status:** Draft, EGM review in `.egm/bar-plumbing/`
*   **Date:** 2026-12-01
*   **Builds on:** [forge-control.md](forge-control.md) (fence, forge's own pre-merge check D9, tool server, proposals),
    [dev-services.md](dev-services.md) (`dev.services`, the browser-check lock, the memory guard)
*   **Built before:** [forge-company-c1.md](forge-company-c1.md) (see "Working beside C1 and dev-services")

--------------------------------------------------------------------------------

## Owner summary

**The problem, from the Systms run on 2026-11-28.** About 20 task runs failed because forge's own way of starting
Systms for a check was wrong (the backend was not started, then started on the wrong address). Verifiers kept
writing "the code meets every criterion; the failure is environmental". Forge could not tell a broken setup from a bad
task: each task spent its 3 tries, the lead replaced it, and the replacement failed the same way. No agent was allowed
to fix the setup, because it lives in `forge.json`, which only you may change. The fix, applied by hand hours later,
was one change to the `dev` part of `forge.json`.

**What changes.** Forge's settings for a project are split in two:

*   **The bar** is what counts as done: the features and their steps (`features.json`), the checks, the verifiers,
    the method, the rules and the recorded debt. It stays yours, and it gets stricter: agents can no longer weaken a
    feature's steps (an agent did exactly that in Systms commit `31fe704`), delete `features.json`, or edit the
    scripts behind forge's script checks.
*   **The plumbing** is how the app is started for a check: the dev server command and address and the extra services
    (`dev` in `forge.json`). Agents may change it without asking you. Forge applies an agent's change only after it
    has run your unchanged bar on main with that change, in forge's own checkout: at least one feature that failed
    must then pass, and nothing that passed before may fail.

**Failures main shares stop costing tries.** Before forge counts a failed try, it checks whether main fails the same
way. It does this every time its own pre-merge check fails, and every time a verifier says the setup is to blame.
Results are kept per main commit, so each feature or check runs at most once per commit. If main fails the same
feature, the task waits and spends no try, and forge adds a "Fix forge's setup" task that runs before other tasks. The
team's verifier reviews that task's change to the plumbing; forge then proves it on main and applies it. The waiting
tasks are then verified again without being rebuilt. If the fix needs code, or only a check (tests, lint) fails on
main, the lead replaces that task with a code task, which also runs first. When a project is registered, forge runs
every feature on main once, so a broken setup shows on day one.

**Two limits stay.** A verifier that blames the setup but ends with a plain FAIL still costs that task one try (forge
tells verifiers which features already fail on main, so they can say so). And a task that was already held twice is judged
normally the third time, so a setup that never gets fixed cannot hold work forever.

**What you see.** The "Fix forge's setup" task on the board, and one line in the activity log and the lead's report
when its change is applied ("Forge fixed its setup (T6): service backend now sets DATABASE_URL (commit `abc123`); proven
on main: 12 features pass, none newly fails"). The setup-fix task reaches you only when it is stuck (like any stuck
task) or when the setup needed fixing a third time within a week.

**Also fixed (same family of bugs from the Systms run).** Saving a project's settings, or forge updating its own
setup files, no longer leaves your checkout with uncommitted changes that block every merge: forge commits its own
writes (locally, never pushed). A failed check always says why on the card (the last lines of output, the exit code,
or "killed by the memory limit"). Saving team settings with a misspelled key (`max_agents`) is now an error instead of
being silently ignored.

**Not tested yet.** Everything here is a plan. Its planned tests use scripted agents on throwaway repositories, never
your real Systms. A run on the real Systms would need your go and about 5 GB of free memory.

**Decisions taken by default** (each reversible; details in Open Questions):

1.  (OD1) The plumbing is the `dev` object already in `forge.json`; no new file.
2.  (OD2) Without a running team, forge shows a broken setup but starts no agent to fix it.
3.  (OD3) Forge commits the files it writes to your checkout as "forge <forge@localhost>", locally; files you had
    already changed are left alone.
4.  (OD4) The setup fix is a board task with the team's normal models, budget and tries; the team's verifier reviews
    its change; it applies even when you turned auto-merge off.
5.  (OD5) "Keeps breaking": when two setup-fix tasks finished in the last 7 days (not counting those that found main
    passing again), the third waits for you.
6.  (OD6) Agents may add features and add steps at the end of a feature; they may not change, reorder, remove or skip
    any existing step or feature.
7.  (OD7) A failure the plumbing cannot affect (a check such as tests or lint, or a command verifier that does not use
    the dev server) is never plumbing: its setup-fix task goes to the lead for a code fix; checks stay yours.

--------------------------------------------------------------------------------

## Overview

Forge runs teams of agents on a project: a lead plans tasks, workers build each task in their own clone, an
independent verifier agent checks the work and ends with `VERDICT: PASS` or `VERDICT: FAIL`, and forge then verifies
the exact commit itself in its own checkout (`~/.forge/merge/`) before it merges (forge-control.md D9). A task gets
3 tries; after that it is stuck and goes to the lead, who replaces it, cancels it, or leaves it for the owner.

Every verification depends on two kinds of configuration that today live together in the owner-only `forge.json`:
what counts as done (checks, verifiers, features) and how to start the app (the `dev` command and services). When the
second is wrong, every task fails for a reason no task can fix, and no agent may change it. This design separates
the two, lets an agent fix the second under proof, and stops charging tasks for failures main shares. It reuses the
board for the fix: the fix is a task, the wait is a dependency, and the escalation is the stuck-task path.

### Glossary

| Term | Meaning here |
|---|---|
| bar | What counts as done (README.md, "forge.json (version 2)"). See the list below the table. Owner-only. |
| plumbing | `forge.json` `dev`: `command`, `url`, `services` (their commands, ports through `{port:<name>}`, env set in the commands, start order = list order). |
| verifier agent | The independent agent that judges a task and ends with `VERDICT: …`. |
| `verifiers` | Config entries of the bar that `forge verify` runs per feature: the built-in browser verifier, or a command. |
| page-opening part | The part of `forge verify` that starts the dev server and services: features checked by the browser verifier and by command verifiers with `server: true` (dev-services.md calls it the browser check). Only these units can change when `dev` changes. |
| unit | One thing a check run passes or fails, named as `forge verify --json` names its results: a feature with one browser viewport (`today--phone`) or with one command verifier (`backend--backend`), or a check (`check:mobile-test`). |
| main check | A run of chosen units on the current commit of the owner's branch (main), in forge's own checkout. Results are cached per main commit. |
| red / green on main | A unit that fails / passes in the main check. |
| setup-fix task | A board task forge adds (`kind: "plumbing"`), "Fix forge's setup: main fails …", owning a list of red units. Its agent may change only `dev`. |
| held task | A task whose failures are all red on main. It depends on a setup-fix task, spends no try, and is verified again (not rebuilt) once its units are green on main. |
| fixer | The setup-fix task, or the task that replaced it (a code fix the lead planned). Replacing uses the lead's existing plan field `replaces`: the old task gets `replaced_by`, and every dependency on it now points at the replacement (`Team::dep_target`). |
| project-setup task | The existing `kind: "setup"` task: the first task of a new project with no checks, allowed to define its checks, verifiers and features. Unrelated to setup-fix tasks. |
| proof | Forge runs every page-opening unit of the unchanged bar on main with the candidate plumbing and compares each unit's result with its result under the current plumbing. |
| orchestrator | Forge's chat agent on the home page (forge-control.md); owner-only changes it wants become proposal cards the owner applies. |
| Sparks | Fresh read-only reviewer agents that review a task's diff after the verifier agent (`app/src/temper.rs`; a task's review "tier" decides how many). |
| overlay | A copy-on-write layer over a checkout that read-only agents (the verifier agent) write into; it is thrown away when they end. |

The bar consists of:

*   `features.json`: the features and their steps;
*   in `forge.json`: `checks` (commands such as lint and tests; format `exit` passes or fails by exit code, `lines`
    reads findings from a script's output), `verifiers`, `method` (the owner's switches: gate, ratchet, required
    verification and evidence, protected paths), `browser`, the `features` key (page discovery options), `rules`,
    `retries`;
*   `.forge/baseline.json` (recorded lint debt that may only go down), `.forge/rules/**`, `.forge/checks/**` (scripts
    behind `lines` checks), and linter configs.

## The Problem

Evidence from the Systms run of 2026-11-28 (`docs/designs/forge-control/evidence/systms-day.md`,
`docs/designs/dev-services/evidence/systms-services.md`, and the verdicts in
`~/.forge/app/teams/home_milgraph_Projects_Systms.json`):

1.  **Setup failures were charged to tasks.** T89, T93, T95, T98 and T109 failed at sign-in because the backend was
    not started or was addressed at `192.168.1.171:8000`; T107 passed its verifier and then failed forge's own
    pre-merge check for the same reason. The verifiers said so ("environmental, not this diff"; "Do not edit
    `forge.json`"). Each task spent its tries, the lead replaced it, and the replacement failed the same way.
2.  **No agent could fix it.** `forge.json` is in `OWNED_BY_OWNER` (`src/gate.ts`); the orchestrator can only
    propose `dev` as an owner card (`app/src/tools.rs` `proposable`). The fix was applied by hand with
    `PUT /api/repos/1/config` hours later.
3.  **The bar had holes.** T89's worker loosened a feature step (commit `31fe704`: the step that required a placed
    time now also accepts "No sessions placed this week."). `features.json` is not checked at merge; `loadFeatures`
    only ignores a worker's edits during that worker's own verification. `.forge/checks/**` is not in
    `OWNED_BY_OWNER` either.
4.  **A fix waited behind the tasks it would unblock.** T121 (a deterministic fallback so `break-it-down` passes
    without an OpenRouter key) waited in board order (`Team::ready`) while T102, T109, T110 and T94 failed on the
    problem it fixed.
5.  **Forge's own writes blocked every merge.** `PUT /config` and "Update forge setup" (`forge init` rewrote the
    tracked `.claude/skills/forge/SKILL.md`) left tracked changes in the owner's checkout; `checkout_busy` then
    refused every merge until the owner committed by hand (Systms `593bb42`, `ad92532`).
6.  **A failure without a reason.** T113 (a README-only change) failed the pre-merge check on `mobile-test` with only
    "forge check failed (mobile-test):". The output of a failed `exit`-format check never reaches the gate's message.
7.  **A misspelled team setting is ignored.** `PUT /api/repos/{id}/team` with `max_agents` (instead of `maxAgents`)
    returns 200 and changes nothing.

## Goals

*   Once forge knows main fails a unit, no task spends a try on that unit: forge checks main before counting any failed
    pre-merge check and any verifier verdict that blames the setup. (The one exception, a plain FAIL, is in the owner
    summary.)
*   An agent can fix the plumbing without the owner, and forge applies the fix only after proving, on main and in its
    own checkout, that the unchanged bar passes at least one unit that failed before and fails nothing that passed.
*   Agents can no longer weaken `features.json` or `.forge/checks/**`.
*   A setup fix, or the code fix that replaces it, runs before the tasks it unblocks.
*   A broken setup is visible the day a project is registered, and after every owner save that changes `dev`.
*   Forge commits its own writes to the owner's checkout. Files the owner had already changed, and writes made during
    the owner's own merge or rebase, stay uncommitted.
*   Every failed check reaches the card with its reason.
*   Unknown keys in a team update are an error.

## Non-Goals

*   **Agents changing the bar.** Checks, verifiers, features, method, rules and debt stay owner-only. The
    orchestrator's proposal cards stay as they are, including `dev` proposals: they remain the owner's own way to
    change the plumbing from chat.
*   **Protecting every file the bar runs.** Workers can still edit test files, `package.json` scripts behind `exit`
    checks and the scripts behind command verifiers, as today; the verifier agent and Sparks review those changes.
    Protecting every file a check command names would block ordinary work (tests change with code).
*   **Plumbing outside `dev`.** `worktree` (`setup`, `teardown`, `env`, `copy`, `fence`), `agent.instructions`,
    `browser.auth`, the fence's allowed ports and folders stay owner-only. A fix that needs one of them makes the
    setup-fix task stuck with that reason, so it reaches the owner.
*   **Plumbing changes inside task branches.** Workers still cannot change `forge.json`.
*   **A new screen.** Everything shows through the board, the activity log, the lead's report and the Overview runs
    list. A dedicated view needs an owner-approved mockup in Pyre (forge's design system) first.
*   **Flaky-test handling.** A unit that fails on the task and passes on main counts against the task, as today.
*   **Verifying appended feature steps before merge.** Steps a worker appends take effect after the merge (as today,
    `loadFeatures` reads the owner's copy).

## Open Questions

All are owner-level choices with a recommended answer taken by default; each is reversible.

*   **OD1. Where the plumbing lives.** Owner decision (taken by default, reversible): it stays the `dev` object in
    `forge.json` (Alternative A has the trade-off).
*   **OD2. Fixing without a team.** Owner decision (taken by default, reversible): the day-one main check runs for
    every registered repository, but setup-fix tasks exist only on a team's board (a running team is the owner's
    consent to agent spending). Without a team the failed main check shows in the Overview runs.
*   **OD3. Forge's own writes are committed.** Owner decision (taken by default, reversible): forge commits a tracked
    file it changed in the owner's checkout (`forge.json`, `features.json`, `.oxlintrc.json`, the forge skill …) as
    `forge <forge@localhost>`, with hooks off, only that file, never pushed. A file that already had the owner's
    uncommitted changes before forge's write is left uncommitted, and nothing is committed while the owner's own git
    operation (merge, rebase) is in progress (Alternative F has the rejected option).
*   **OD4. The setup-fix task's models and caps.** Owner decision (taken by default, reversible): the team's worker
    model builds it, the team's verifier model reviews it, the normal per-task budget, watchdog and tries apply, and it
    applies after the proof even when the team's auto-merge is off (this design reads the owner's brief, "agents may
    change the plumbing without asking", as covering the apply).
*   **OD5. "Keeps breaking".** Owner decision (taken by default, reversible): when two setup-fix tasks finished in the
    last 7 days (applied, cancelled or replaced; one that found main passing again does not count, so two download
    blips do not gate a real fix), the next one is added stuck, with the reason, so it reaches the owner; the owner's
    Retry button (existing) lets it run. Loops through "main passes again" are bounded by the per-task hold limit.
*   **OD6. What agents may do to `features.json`.** Owner decision (taken by default, reversible): add new features,
    and add steps at the end of an existing feature's `steps`. Everything else on an existing feature (its other
    fields, its earlier steps, their order, a new `skip`, removing it) is refused at the gate, and so is deleting the
    file or making it unreadable. Project-setup tasks and the owner stay free. Appending cannot weaken: every earlier
    step still runs, in the same order, on the same page state.
*   **OD7. Failures the plumbing cannot affect.** Owner decision (taken by default, reversible): checks and command
    verifiers without `server: true` do not start the dev server, so a setup-fix task whose units are only of that kind
    goes straight to the lead ("replace it with a code fix, or cancel it if the failure was temporary"), with no fix
    agent.

## Critical User Journeys (CUJs)

### CUJ 1: A broken setup costs no tries and gets fixed

*   **Given**: A team runs on a project whose `dev` services start the backend on the wrong address. Main's `today`
    feature fails at sign-in.
*   **When**: A worker finishes T5 (touches `today`); the verifier agent finds the code right but `today` failing at
    sign-in and ends with `VERDICT: SETUP today`.
*   **Then**:
    - Forge runs `today` on main in its own checkout; it fails the same way. T5 is held: its try count is unchanged,
      it now depends on a new task T6 "Fix forge's setup: main fails today", and its card says "Waits for T6: main
      fails today too."
    - T6 starts first. Forge checks `today` on main once more (still red), then starts T6's agent with the evidence
      (the failed steps, the service log tails). The agent changes `dev` in its clone until `forge verify` passes there.
    - The team's verifier agent reviews the change; forge proves it on main (`today` passes, nothing newly fails),
      writes `dev`, commits it as forge, and logs one line. T6 is done.
    - Forge checks T5's held unit on main (green now, from the proof's results), so T5 goes straight back to
      verification without being rebuilt. It passes and merges.

### CUJ 2: Forge's own pre-merge check fails for a reason main shares

*   **Given**: T7 passed its verifier agent; main's `mobile-test` check has failed since this morning (a dependency
    download).
*   **When**: Forge's pre-merge check fails `check:mobile-test`.
*   **Then**: Forge runs `check:mobile-test` on main (cached for this main commit), sees it fail, holds T7 without a
    try, and adds T8 "Main fails check mobile-test". When T8 gets a slot, forge checks `mobile-test` on main again: if
    it passes now (the download works again), T8 is done and T7 is verified again. If it still fails, T8 goes to the
    lead (checks are the owner's bar). The lead cancels it (temporary) or replaces it with a code fix (CUJ 3).

### CUJ 3: A code fix replaces the setup-fix task

*   **Given**: T10 "Fix forge's setup: main fails break-it-down" answered `needs: code` (the feature needs a provider
    key the check backend does not have); T11 and T12 are held on it.
*   **When**: The lead plans T13 "deterministic fallback in verify mode" with `"replaces": ["T10"]`.
*   **Then**: T11 and T12 now wait for T13 (dependencies follow replacements). T13 runs first. Its verifier agent is
    told `break-it-down` is red on main and owned by T13. Forge's pre-merge check of T13 ignores `break-it-down`
    failures and requires everything else. After T13 merges, forge checks `break-it-down` on the new main: green
    releases T11 and T12 to verification; red holds them again on a new setup-fix task, whose agent now sees T13's
    code.

### CUJ 4: Day one

*   **Given**: The owner (or C1's chief-of-staff agent, once built) registers an existing repository with features.
*   **When**: Registration finishes.
*   **Then**: Forge queues a main check of every feature and check. When the browser-check lock and memory allow, it
    runs; the run appears in the Overview runs with its evidence. If the repository's team runs and units are red,
    forge adds a setup-fix task for them. Without a team nothing else happens (OD2).

### CUJ 5: An agent cannot loosen the bar

*   **Given**: A worker edits an existing `features.json` step of feature `schedule` to accept an empty state, deletes
    `features.json`, or edits `.forge/checks/x.sh`.
*   **When**: The stop hook or forge's pre-merge gate runs.
*   **Then**: The gate refuses: "you changed feature schedule's existing steps; only the owner changes existing
    features. You may add features, or add steps at the end of a feature."

### CUJ 6: A setup fix that would loosen the bar is refused

*   **Given**: A setup-fix task's agent changes `dev.url` to another machine, points the backend at a fixed port on
    this machine, or edits a committed script beside `forge.json`.
*   **When**: Its run ends.
*   **Then**: Forge refuses the candidate before any review or proof, as a rejected try with the reason, and the agent
    gets the reason in the same session.

### CUJ 7: The owner saves settings, then a task merges

*   **Given**: The owner changes `dev` in Settings while T9 waits to merge.
*   **When**: The save completes.
*   **Then**: `forge.json` is committed in the owner's checkout as forge ("forge: settings saved (forge.json)"), the
    checkout stays clean, T9 merges on the next pass, and a day-one-style main check is queued because `dev` changed.

### CUJ 8: The setup keeps breaking

*   **Given**: Two setup-fix tasks finished on Monday and Wednesday.
*   **When**: On Friday a third setup-fix task would be added.
*   **Then**: It is added stuck: "Forge's setup needed fixing 3 times in 7 days (T6, T14, this one): you decide." It
    shows with the owner's stuck tasks; Retry lets it run; held tasks keep waiting meanwhile.

## Technical Plan (Architecture)

### Flow

```text
 verifier SETUP <names> ──┐
 pre-merge check fails ───┴─► units ─► main check of those units on main
                                       (cached per main commit; forge's checkout; fenced;
                                        never blocks: busy lock, low memory or an OOM kill
                                        = retry next pass)
 verifier FAIL ──► reject: try counted (as today)
                                            │
          at least one unit, nothing else, all red on main, fewer than 2 holds?
                    │ no ──► reject: try counted; notes say which units main fails
                    │ yes
                    ▼
          hold the task (no try): deps += a setup-fix task
                                  (an unstarted one is extended, else a new one)

 setup-fix task gets a slot (tasks that held tasks wait for sort first)
          │ fresh main check of its units
          ├─ all green ──────────────────────► done ("main passes now")
          ├─ only units dev cannot affect ───► stuck, awaiting the lead (OD7)
          └─ otherwise ─► fix agent (own clone of main, fenced; may change only dev)
                            │
                            ▼
                  static rules ─► verifier agent reviews ─► proof on main ─► write dev, commit
                            │ any refusal: rejected try, reason to the same agent session
                            ▼
                  setup-fix task done ─► held tasks: main check of their units
                                          green ─► verified again (no rebuild, no try)
                                          red ──► held again (second hold) or judged normally
```

### Where the plumbing lives and who may change it

The plumbing is the `dev` object in `forge.json` (OD1). Three writers exist:

1.  The owner, in Settings (`PUT /api/repos/{id}/config`) or by approving an orchestrator proposal, freely, as today.
    A change to `dev` queues a full main check.
2.  A project-setup task (`kind: "setup"`, the first task of a new project with no checks), as today.
3.  Forge, when it applies a setup-fix task's proven change: it writes only `dev`, and only if `dev` did not change
    since the setup-fix agent started and the main commit and the bar did not change since the proof started. Only one
    setup-fix task works on a repository at a time, so two fixes never race for `dev`.

Workers still cannot change `forge.json` (it stays in `OWNED_BY_OWNER`), and their checkouts keep using the owner's
`dev` (`withOwnerSettings`). The setup-fix agent is the one agent whose checkout uses its own `dev`: with
`FORGE_TASK_KIND=plumbing`, `withOwnerSettings` keeps the checkout's `dev` and still takes everything else (the bar)
from the owner's checkout. The gate does not block this agent's edit of `dev`: its clone is never merged; forge
copies only `dev` from it, after reviewing and proving it.

### How forge tells that main fails the same unit

*   **Units, not step numbers.** A failure is compared per unit. A feature that fails on main at any step cannot be
    judged on any task, and step numbers shift when steps are appended, so the failed step is kept as evidence only.
*   **Where the units come from.**
    - Forge's own pre-merge check: it already runs `forge verify --changed` and `forge gate --merge`; it now reads the
      failed results from `--json` and the gate's new list of failed checks. These are forge's own runs, trusted.
    - The verifier agent: a new verdict `VERDICT: SETUP <names>` for failures it believes come from how forge starts
      or checks the app. Its prompt lists the units already red on main (from the cache), so it can recognise them.
      Forge resolves each name to a feature id or check name in main's config; unknown names are dropped; none left
      means `FAIL`. A wrong SETUP claim gains nothing: main passes those units, so the try counts.
    - A plain `VERDICT: FAIL` is counted as today, because the verifier agent's reasons may be about the code; holding
      it would drop them. The verifier agent's own `forge verify` runs cannot be read afterwards: they are written into
      its overlay and vanish with it.
*   **The main check** runs `forge verify <feature ids> --json` and `forge check --only <names> --json` in a checkout
    forge makes from the main commit. It uses the pre-merge check's machinery: a detached `git worktree` under
    `~/.forge/merge/`, dependencies and env files from the owner's checkout, and every command fenced through
    `FORGE_WRAP`. It follows the pre-merge check's rules from dev-services.md: memory guard and browser-check lock,
    never blocks (busy means "try again next pass"; nothing is decided meanwhile). If the run failed and forge's
    cgroup counted an OOM kill during it, the run is treated as busy too, not as a result, and that repository's main
    checks and proofs pause for 15 minutes. A task whose main check is busy shows a waiting line in the activity log
    (the existing `note_wait`, written once per reason); it is never decided without main's result. Main checks and
    proofs run in the same background thread as the repository's merges, one after another, so forge's own merges never
    move main during a proof (the board waits meanwhile, as it does for merges today). Their runs land in the
    repository's history, so they show in Overview.
*   **The cache** keeps, per repository, the unit results for one key. A key is three hashes: the main commit, the
    bar (the owner's `forge.json` without `dev`, and `features.json`), and `dev`. One function computes it for the
    cache, the proof and apply. A new key starts empty; only missing units run. When forge applies a setup fix, it
    stores the proof's results under the new key (its own commit would otherwise empty the cache right after the proof
    measured everything).
*   **A dev server or service that never starts** currently makes `forge verify` throw (no JSON). This design makes
    `verify` return every page-opening unit as failed with that reason instead, so start failures are units like any
    other and are recorded with the service logs as evidence.
*   **The decision** (one pure function): hold when the failure lists at least one unit, lists no other problem, every
    listed unit is red on main, and the task was held fewer than 2 times; otherwise reject as today (try counted),
    adding which failing units main also fails. A pre-merge refusal with any other problem (a protection problem such
    as the new `features.json` rule, new lint findings, recorded debt going up, inline disables, unverified features) is
    always rejected.

### Held tasks, release, and fixes running first

*   **Holding.** The task goes back to `Todo` with `held` (its red units), its hold count goes up by one, and a
    setup-fix task's id is added to its `deps`. If a setup-fix task exists that has not started (no agent, no main
    check in flight), it is extended with the new units; if one is already working, forge adds a follow-up setup-fix
    task that depends on it (so only one works at a time); otherwise forge adds a new one. If the lead later replaces the
    setup-fix task (plan field `replaces`), the dependency follows to the replacement (`Team::dep_target` already does
    this for every replaced task). A held task takes no slot while it waits (`waits_for` already keeps it out of
    `ready()`).
*   **Release.** When a held task no longer waits for anything (its dependency is done, or cancelled without a
    replacement), forge runs a main check of its held units (usually from the cache). All green: forge does not start a
    worker; the task's last finished worker run goes through the same path a finished worker run takes today (bring the
    branch up to date with main, record the commit, `Verifying`). Only a merge conflict sends it back to its worker,
    without a try, as today. Any unit still red: it is held again (its second hold), or, after two holds, judged
    normally with the try counted.
*   **Fixes first.** `ready()` returns setup-fix tasks and tasks that a held task waits for (setup-fix tasks, or the
    tasks that replaced them) before the rest, in board order otherwise.
*   **The fixer is never held on its own units.** When the lead replaces a setup-fix task with a code fix, that fix's
    failures on the setup-fix task's units are neither held nor counted: its verifier agent is told those units are red
    on main and owned by this task; forge's pre-merge check ignores failures on exactly those units (feature units in its
    verify step, check units in its gate) and still requires everything else. After it merges, held tasks are checked again (Release); a unit still
    red holds them on a new setup-fix task, whose agent now sees the new code on main. A code fix that also needs a
    `dev` change therefore lands in two steps instead of deadlocking.

### The setup-fix task

*   **Added by forge** with `kind: "plumbing"`, title "Fix forge's setup: main fails <units>" (or "Main fails check
    <names>" when only units the plumbing cannot affect are red), a description holding the units and the evidence
    (failed steps and problems, the last 40 lines of each service log, bounded to 6 KB), and one acceptance criterion:
    "at least one listed unit passes on main with the unchanged bar, and nothing that passed fails" (the proof's rule;
    units still red afterwards get the next setup-fix task when their held tasks are checked again). One event in the
    activity log.
*   **When it gets a slot**, forge first runs a fresh main check of its units (no agent): all green means done ("main
    passes now"; a temporary failure). If only units the plumbing cannot affect are red (OD7), it becomes stuck and
    awaiting the lead with that reason: the lead replaces it with a code task or cancels it, through its existing plan
    block. Code that broke a feature is found by the agent itself, which then answers `needs: code`.
*   **Otherwise its agent starts**: job kind `plumbing`, worker-like (its own clone of main, fenced like a worker, the
    worker model, the normal budget and watchdog). Its prompt holds the task's description, the current `dev`, the
    rules below and the answer format. It may edit `dev` in its clone's `forge.json` and run `forge verify` there as
    often as it needs, and it must change nothing else. Its final message ends with one block:

    ````text
    ```forge-plumbing
    {"why": "one paragraph"}
    ```
    ````

    or, when `dev` alone cannot fix it, `{"needs": "code" | "owner", "why": "…"}` in the same block.

*   **Forge reads `dev` from the clone's `forge.json`**, which is what the agent tested; the block only explains. Then:
    - The clone must equal its base commit except for `dev` in `forge.json`: no commits, no other changed or new
      tracked file, no other change in `forge.json`. Anything else is a rejected try ("only dev may change"). So the
      review and the proof look at the same files main has.
    - `dev` changed: static rules, then review, then proof (below). A refusal at any step is a rejected try for the
      setup-fix task, with the reason as feedback to the same agent session (the existing try loop).
    - `needs`: the task becomes stuck and awaiting the lead with the reason (code: the lead replaces it with a code
      task; owner: an allowed port, a key or a folder only the owner can give, which the lead leaves for the owner).
    - `dev` unchanged and no `needs`: a rejected try ("no change to dev").
*   **After its tries** it is stuck like any task: the lead decides first, then the owner.
*   **Review** is the team's verifier agent, read-only in the setup-fix agent's clone, with a fixed checklist instead of
    the task prompt (next section). It ends with `VERDICT: PASS` or `VERDICT: FAIL`.
*   **Apply.** After a passing proof, forge writes `dev` and commits it (OD3) even when auto-merge is off (OD4), marks
    the task done, and logs: "Forge fixed its setup (T6): <services and env names added or removed> (commit
    `abc123`); proven on main: N features pass, none newly fails."
*   **Keeps breaking.** If two setup-fix tasks finished in the last 7 days, a new one is added already stuck with the
    reason; the owner's Retry (an existing task action) lets it run (OD5).

### What stops a bar change from being smuggled in as plumbing

| Way to cheat | What stops it |
|---|---|
| Changing checks, verifiers, features, method, rules, debt | Forge takes only `dev` from the agent's clone and writes only `dev` into the owner's `forge.json`. |
| Changing other config (`worktree`, `agent`, `browser.auth`) | Same: only `dev`. |
| Editing a committed script in the clone so that the review reads a clean copy while the proof runs main's | The clone must equal its base commit except `dev`; anything else is refused before the review. |
| Making a feature that passed fail, or trading one feature for another | The proof refuses any unit that passes with the current plumbing and fails with the candidate. |
| Pointing `dev.url` at another machine or a real site | Static rule: the host of `dev.url` must be `localhost`, `127.0.0.1` or `[::1]`. The verification browser already blocks other private addresses. |
| Pointing the app at a process already running on this machine (the owner's own backend, a leftover), or at the owner's real data (a database on an allowed port) | The fence lets commands reach only the owner's allowed local ports, and forge's own check never reuses a server already answering on its port. On top, a static rule: every literal loopback address with a port in `dev.command` and the service commands (`localhost:8000`, `127.0.0.1:5432`) must be a `{port:<name>}` placeholder or text the current `dev` or `worktree.env` already contains; a new endpoint is refused (`needs: owner`). The review also asks whether a connection targets data the check does not own. |
| A dev command or service that serves a fake app (inline code, a committed stub server), or env vars that switch the app into a fake mode (`SKIP_AUTH=1`) | The review: a fresh read-only agent (the team's verifier agent) reads the current and candidate `dev` and every repository file they run, with a fixed checklist: does each command start the repository's real app and real services; does any env change alter what the app does rather than where it runs or what it connects to; does any service answer requests without the real backend code; does any command run code written inline; does any
connection target data the check does not own (an existing database rather than one the command creates for the check);
does any command download and run code that is not in the repository or its lockfiles (`npx -y`, `curl … | sh`). Any
yes is `FAIL`. Programs a command runs from the repository are already on main, so they passed tasks, verifier agents, Sparks and forge's own check. |
| Hiding it | Every applied change is one forge commit with the diff, and one line in the activity log and the lead's report naming the services and env names added or removed. The owner can `git revert` it. A third setup-fix task in 7 days waits for the owner (OD5). |
| Leaving the fence | Plumbing commands run fenced, as every repository command does today (`FORGE_WRAP`, bubblewrap and pasta, the owner's allowed local ports only). The setup-fix agent is fenced like a worker. Plumbing cannot change allowed ports, extra folders or "allow unfenced"; a fix that needs them returns `needs: owner`. |

The review is judgment: a fake hidden well enough in a committed file can pass it. That is the risk tasks already
carry (the verifier agent and Sparks read code too), and the commit and the report line keep every change visible. A
pattern list for inline code was considered and dropped: it is easy to get around (`node -pe`, `npx tsx -e`, a pipe
into `node -`) and would suggest more safety than it gives.

### The proof

In a forge checkout of the current main commit, forge writes the candidate `dev` into the checkout's `forge.json` and
runs `forge verify <page-opening feature ids> --json` with `FORGE_TASK_KIND=plumbing`, so the candidate `dev` is used
and the bar comes from the owner's checkout. Units that fail with the candidate are then compared with the current
plumbing: from the cache, or, for those not cached, one `forge verify <ids> --json` run with the current `dev`. A
refused proof is a rejected try that goes back to the same agent session, which is the retry for a flaky failure.
Accept when:

1.  no unit that passes with the current plumbing fails with the candidate, and
2.  at least one of the setup-fix task's units passes with the candidate.

Checks and command verifiers without `server: true` are not run (they do not use `dev`). The proof follows the main
check's lock, memory and OOM rules, and needs more free memory than a partial main check (Non-Functional
Requirements). It records the key it ran on. It runs in the repository's merge thread, under the merge lock, so forge's
own merges cannot move main meanwhile; each CLI run takes and releases the browser-check lock on its own, so other
repositories' merges and agents' checks can run between them. How long one full Systms run takes was not measured (12
features pushed forge to 5.1 GB); Phase 2 measures it. Apply, in order: if `dev` already equals the candidate (forge
died after its own commit), the task is marked done; if the owner's `dev` differs from `dev` at the commit the agent
started from, the candidate is refused ("the setup changed since you started"); if the owner moved main or changed the
bar since the proof started, the task is queued again for a new proof, without a try, like any other wait; otherwise
forge writes `dev`, commits it, and stores the candidate's results under the new cache key.

### Day one and owner changes

`add_repo` (the owner, or C1's chief-of-staff agent once built) and an owner save that changes `dev` mark the
repository as needing a full main check. When the lock and memory allow, the team loop runs it (every feature and
check) in the repository's background thread; the browser-check lock and the memory guard already keep it to one at a
time across the machine. A `dev` changed outside forge (a `git revert`, a pull) is caught by the first task failure
instead (the cache key includes `dev`). Red units on a repository with a running team become a
setup-fix task; without a team they stay in the cache and the recorded run (OD2). A repository without features or
checks has nothing to run.

### Forge's own writes are committed (Problem 5)

One Rust function, used everywhere forge writes into the owner's checkout: before writing a file, note whether it is
tracked and unchanged; after writing, if it was, and no git operation is in progress, commit only that file as
`forge <forge@localhost>` with hooks off (OD3). It takes the repository's checkout lock, a new short lock that forge's merge
also takes around its final `checkout_busy` check and `git merge` (seconds, not the minutes of its own verification),
so a save never waits behind a verification and never commits during forge's own `git merge`. A git operation found in
progress is therefore the owner's, and the file stays uncommitted, as any other change of the owner's would. Locks are
always taken in one order: the repository's merge lock (only forge's background thread holds it), the config lock,
then the checkout lock; an owner save takes only the last two. The owner's config routes (also used by approved proposals) and the setup-fix apply
write through it. For "Update forge setup" (the CLI `forge init`, run as a job), the app notes which of the files
`forge init` may write are tracked and unchanged when the job starts, and commits those that changed when the job ends
successfully. A first `forge init` writes new, untracked files, which never block merges (`checkout_busy` ignores
untracked files), so nothing changes there.

### Every failed check says why (Problem 6)

*   A failed check's output carries its exit code, or the signal that killed it; empty output says "(no output)".
*   The gate's "forge check failed" problem includes the last 20 lines of each failed check's output.
*   The pre-merge check compares forge's cgroup OOM-kill count before and after; if it grew and the check failed, the
    reason says "a process in forge was killed by the memory limit during this check".

### Unknown team keys (Problem 7)

The team update refuses unknown fields, so a misspelled key gets an error naming it. The UI sends only known keys.

## Alternatives Considered

### Alternative A: The plumbing in its own file (`.forge/plumbing.json`)

*   **Pros**: The split is visible in the file layout; path-based protection only.
*   **Cons**: Every loader merges two files; existing repositories need a migration; a second file to protect.
*   **Reason for Rejection**: Rejected by author: forge, not the worker, writes the plumbing, so writing only the `dev`
    key gives the same protection with no new file and no migration.

### Alternative B: Let workers change `dev` inside their task branch

*   **Pros**: A task that needs a new service could bring it with its code.
*   **Cons**: A plumbing change would be judged with the code that benefits from it, by that task's verifier agent; the
    proof on main would be impossible.
*   **Reason for Rejection**: Rejected by author: the owner asked for proof on main with the unchanged bar.

### Alternative C: A separate "setup issue" record with its own lifecycle

*   **Pros**: Works without a team.
*   **Cons**: A second state machine, id space, escalation path and display beside tasks, each handled separately by the
    health check, the lead prompt and the board (the first draft of this design; its first review, in
    `.egm/bar-plumbing/`, found it doubled the work).
*   **Reason for Rejection**: Rejected by author: the setup fix is a task; the wait is a dependency.

### Alternative D: Refund tries afterwards instead of holding

*   **Pros**: No held state.
*   **Cons**: Tasks keep failing and being re-planned while the setup is broken (the Systms pattern).
*   **Reason for Rejection**: Rejected by author: holding stops the repeated failing runs; refunding only undoes their
    count.

### Alternative E: A full main check after every merge

*   **Pros**: The cache is always complete.
*   **Cons**: A full Systms check of about 12 features pushed forge to 5.1 GB (systms-services.md); after every merge
    that would hold the browser-check lock and starve agents on this 15 GB machine.
*   **Reason for Rejection**: Rejected by author: only the units in question run, cached per main commit.

### Alternative F: Exclude forge's own files from the dirty check

*   **Pros**: No commits in the owner's checkout.
*   **Cons**: A merge would proceed over uncommitted config, and forge's checkouts, made from commits, would not see that
    uncommitted config.
*   **Reason for Rejection**: Rejected by author: committing keeps main and forge's checkouts in agreement.

### Alternative G: Deterministic rules only, no review

*   **Pros**: No agent run per plumbing change.
*   **Cons**: An env switch or a committed stub server passes every rule and the proof.
*   **Reason for Rejection**: Rejected by author: the only automatic change to what the bar inspects gets an
    independent check, like a task does.

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| A verifier agent blames the setup with a plain FAIL: the task loses a try. | Its prompt lists the units already red on main and the SETUP verdict; the gap is named in the owner summary. |
| A setup that never gets fixed holds work forever, or loops (cancelled setup-fix tasks, fixers that fix nothing, "main passes now" that fails again). | Each task is held at most twice, then judged normally; OD5 counts every finished setup-fix task except those that found main passing again. |
| A fixer merges without fixing its units. | Allowed on purpose (a code fix may need a `dev` change too). Its held tasks are checked again after it merges and counted toward their hold limit; the next setup-fix task sees the new code. |
| A fake app hidden in a committed file passes the review. | Same risk as any task's code; the commit and report line show every change; `git revert` undoes it; OD5. |
| A 5 GB proof or day-one check meets low memory and the kernel kills processes in forge, possibly another task's check. | Full checks and proofs need the guard's free memory plus 5 GiB on the machine, and 5 GiB of room inside forge's own memory limit; an OOM kill means "retry later", never a result, and pauses that repository's main checks and proofs for 15 minutes. |
| A long proof makes the repository's board wait. | The same trade-off merges have today; proofs are rare (one per applied fix attempt); Phase 2 measures the time. |
| The cache holds results for a main, bar or `dev` that changed. | The key covers all three; apply re-proves when main or the bar changed since the proof. |
| Forge dies between its commit and marking the task done. | Apply sees `dev` already equal to the candidate and marks the task done. |
| A verify refusal stops before the gate, so a task that also broke a protection rule is held (no try) instead of rejected. | Not a bypass: the gate runs when the task is released and verified again. |
| The `init` job commits a listed file the owner edited while the job ran. | The window is the job's few seconds; the commit is visible as forge's and revertable. |
| A save and a setup-fix apply wait for each other. | One lock order everywhere (config lock, then checkout lock); the checkout lock is held for seconds only. |
| "Never blocks" is best effort: the lock is tested, released, then taken by the CLI, so a check can still wait inside the CLI (an existing gap for merges). | Unchanged; the CLI's wait is bounded by `checkWaitMinutes`; noted for a later fix. |
| Held tasks keep their clones on disk while they wait. | Bounded by the team's tasks; clones are removed when tasks finish, as today. |

## Non-Functional Requirements

*   **Memory.** A main check of a few units costs what a pre-merge check costs and uses the existing guard
    (`memoryFreeGB`). A full main check (day one, or more than 3 page-opening units) or a proof costs about 5 GB for
    Systms, so it starts only when the machine has `memoryFreeGB` plus 5 GiB available (`MemAvailable`) and forge's
    own memory limit has 5 GiB of room (`memory.max - memory.current` of its cgroup; with a 7 GiB limit that means at
    most about one agent running beside it). The 5 GiB is a constant taken from the Systms measurement (5.1 GB peak),
    not a new setting. All run under the browser-check lock and never block (dev-services.md accepted the same retry
    trade-off for merges).
*   **Security.** Unchanged fence for every command; the setup-fix agent is a worker-fenced agent; only `dev` is ever
    applied; forge's commits run git with hooks off and are local.
*   **Cost.** A setup-fix task costs like a task (a worker run and a verifier run per try). Main checks cost no agent.
*   **Rollback.** Each build step (Detailed Implementation Plan) is one commit in the forge repository. Each applied
    setup fix is one commit authored by `forge <forge@localhost>` in the project; `git revert` undoes it.

--------------------------------------------------------------------------------

## Working beside C1 and dev-services

*   **dev-services.md** decision 3 ("the Systms change comes as a proposal card you approve") holds for that one change
    and for the orchestrator's proposals; agents' `dev` changes now go through the setup-fix task without a card. Its
    decision 5 (a check that dies for memory spends a try) still holds, except when main fails the same check. Its
    "pre-merge check never waits" rule is reused for main checks and proofs.
*   **forge-company-c1.md** builds after this. Its chief's repository registration triggers the day-one check; stuck
    setup-fix tasks appear in its "Needs you" page like other stuck tasks; its daily briefing reads the activity log,
    which carries the setup lines. Both designs edit `team.rs` and `main.rs`; this one lands first.

## Future Improvements

*   A Settings view of the plumbing history (needs an owner-approved Pyre mockup).
*   Verifying a worker's appended feature steps before merge.
*   Holding a task before its verifier agent runs when every feature it changes is already red on main.
*   Closing the lock gap between forge's lock test and the CLI's lock (an existing gap).

## Additional Resources

*   Evidence: `docs/designs/forge-control/evidence/systms-day.md`, `docs/designs/dev-services/evidence/systms-services.md`.
*   Related designs: [forge-control.md](forge-control.md), [dev-services.md](dev-services.md),
    [forge-company-c1.md](forge-company-c1.md).
*   Review reports: `.egm/bar-plumbing/`.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Three build steps, each ending at a checkpoint with its own commit in the forge repository: Phase 1 (the bar and the
small bugs), Phase 2a (main checks and held tasks), Phase 2b (the setup-fix agent, the proof and apply).

### Phase 1: the bar gets stricter, and the small bugs

#### 1. `src/gate.ts` (Modify)

*   Add `".forge/checks/**"` to `OWNED_BY_OWNER`. It is already in the allowances of rule tasks and project-setup tasks.
*   New exported `featureProblems(base: Feature[], head: Feature[] | null): string[]`. It returns one sentence per
    violation, naming the feature:
    - `head === null` (the file is missing or does not parse at head, while it parses at base): one problem.
    - For each base feature, head must contain a feature with the same `id`, in any position.
    - That feature's `path`, `paths`, `auth`, `source`, `verifier` and `skip` must deep-equal the base values; an
      absent field equals an absent field.
    - Base `steps` (default `[]`) must be a prefix of head `steps`, compared deep-equal and in order.
*   `protectionProblems` (it runs only when `method.protectConfig` is on, as today): skip when `setupTask` is true
    (`FORGE_TASK_KIND=setup`). Otherwise, if `features.json` at `base` (read with the existing `atBase`) parses, read
    the checkout's `features.json` (`null` if missing or unparsable) and call `featureProblems`. If it returns
    sentences, add one problem: the sentences joined by spaces, then "Only the owner changes existing features. You may
    add features, or add steps at the end of a feature."
*   `gate()`: when `process.env.FORGE_TASK_KIND === "plumbing"`, return `{ block: false, reason: "a setup-fix run is
    proven by forge on main, not by the gate", problems: [] }` before any check.
*   `gate()` builds two problems where it builds one today:
    - failed checks: the `exit` checks that failed and the checks with an `error` (a tool that did not produce its
      format), each as `── <name>` followed by the last 20 lines of its `output` (item 2);
    - new lint findings (as today), including findings of strict (`ratchet: false`) checks.
*   `gate()` also returns `failedChecks: string[]` (the names in the first problem) and `otherProblems: number` (the
    number of entries in `problems` other than the failed-checks entry; all new lint findings together are one entry).
    `forge gate --merge` already prints the returned object as JSON (`src/cli.ts`).
*   `gate()` reads `FORGE_KNOWN_RED` (comma-separated units, set only by forge's pre-merge check of a fixer, item 9):
    failed checks named `check:<name>` there are left out of the failed-checks problem and `failedChecks`; feature ids
    named there (`<id>` or `<id>--<suffix>`) are left out of the "not verified since your last edit" problem.

#### 2. `src/checks.ts` and `src/check.ts` (Modify)

*   `runCheck` (`checks.ts`), `exit`-format branch only: when the check fails, end the output with `\n(exit
    <status>)`, or `\n(killed by <signal>)` when `res.signal` is set; when stdout and stderr are both empty, the output
    is `(no output)` followed by that suffix. The parse-error branch already names the exit code in its `error`; it
    gains only `(killed by <signal>)` when `res.signal` is set.
*   `check()` (`check.ts`): each entry of `run.checks` gains `output` (the result's output, its last 4000 characters).
    `typecheck.output` stays as it is.

#### 3. `app/src/store.rs` (Modify)

*   New `pub fn git_busy(git_dir: &Path) -> Option<&'static str>`: the first of `MERGE_HEAD`, `CHERRY_PICK_HEAD`,
    `REVERT_HEAD`, `rebase-merge`, `rebase-apply`, `BISECT_LOG` that exists. `jobs::checkout_busy` uses it instead of
    its own list.
*   New `pub fn tracked_clean(repo: &Path, rel: &str) -> bool`: `git ls-files --error-unmatch -- rel` succeeds and
    `git -c core.fsmonitor=false status --porcelain -- rel` is empty.
*   New `pub fn commit_forge(repo: &Path, rels: &[&str], message: &str) -> Result<Option<String>>`. The caller holds the
    checkout lock. No commit (`Ok(None)`) when `git_busy` finds an operation or HEAD is detached. Otherwise `git -c
    core.hooksPath=/dev/null -c core.fsmonitor=false -c commit.gpgsign=false commit --only -m <message> -- <rels>`
    with `GIT_AUTHOR_NAME`/`GIT_COMMITTER_NAME` = `forge` and `GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_EMAIL` =
    `forge@localhost`; "nothing to commit" is `Ok(None)`; returns the new HEAD sha.
*   New `pub fn forge_write(repo: &Path, rel: &str, bytes: &[u8], message: &str) -> Result<Option<String>>`: takes
    `jobs::checkout_lock(repo)` (item 5); `let was_clean = tracked_clean(repo, rel)`; writes atomically as `write_json`
    does; if `was_clean`, `commit_forge(repo, &[rel], message)`. Async callers run it in `tokio::task::spawn_blocking`
    (the lock is a `std::sync::Mutex`).
*   Lock order, everywhere: the repository's merge lock (only forge's background thread and `Jobs::merge` hold it),
    then `CONFIG_LOCK`, then the checkout lock. A caller that needs `CONFIG_LOCK` takes it before calling
    `forge_write`; no code takes `CONFIG_LOCK` or the merge lock while holding the checkout lock.
*   `set_method`, `set_rule` (writes `.oxlintrc.json`) and `set_gate` write through `forge_write` with "forge: method
    saved", "forge: rule switched", "forge: gate switched".

#### 4. `app/src/main.rs` (Modify)

*   `put_config` and `put_features` write through `store::forge_write` with "forge: settings saved (forge.json)" and
    "forge: settings saved (features.json)".
*   `TeamPatch`: add `#[serde(deny_unknown_fields)]`. Axum's `Json` extractor then answers 422 with serde's message
    naming the field (``unknown field `max_agents` ``). The UI sends only `running`, `brief`, `models`, `autoMerge`,
    `maxAgents` (`web/src/views/Team.tsx`, `web/src/views/RepoSettings.tsx`); the tool server already restricts agents
    to `running` and `maxAgents`; proposals may only carry `brief` and `models` (`tools.rs` `proposable`).
*   New `fn start_init(jobs, root, title, args) -> Result<String>`, used by every `init` job: `add_repo` ("Set up
    forge", "Add forge's agent files"), `launch` kind `init` ("Update forge setup") and `apply_preset`. Before
    `Jobs::start`, it computes `commit_after`: the files among `forge.json`, `features.json`, `AGENTS.md`, `CLAUDE.md`,
    `.gitignore`, `.claude/settings.json`, `.claude/skills/forge/SKILL.md`, `.forge/baseline.json`, `.oxlintrc.json`
    for which `store::tracked_clean` is true (the files `src/init.ts` and `src/presets.ts` write). After `Jobs::start`
    returns, it calls `jobs.set_commit_after(&id, commit_after)`.

#### 5. `app/src/jobs.rs` (Modify)

*   New `static CHECKOUT_LOCKS` (same shape as `MERGE_LOCKS`) and `pub(crate) fn checkout_lock(repo: &Path) ->
    Arc<Mutex<()>>`; new `pub(crate) fn merge_lock(repo: &Path) -> Arc<Mutex<()>>` returning the `MERGE_LOCKS` entry
    `merge` already takes (keyed by the repository path string).
*   `merge` keeps the merge lock for the whole merge, as today. It also takes the checkout lock once, just before its
    final `checkout_busy` check, and holds it through the added-files check, `git merge`, and `git merge --abort` on
    failure; nowhere else.
*   `Job` gains `#[serde(default)] commit_after: Vec<String>`, set by a new `Jobs::set_commit_after(id, files)`.
*   In `follow`, after the status is set: if the job ended `Ok` and `commit_after` is not empty, run in
    `tokio::task::spawn_blocking`: take `checkout_lock`, then `store::commit_forge(repo, &job.commit_after, "forge:
    setup updated")` (git commits only the listed files that changed).
*   New `fn oom_kills(memory_events: &str) -> u64`: the value on the `oom_kill` line, 0 if absent. `verify_and_gate`
    reads `/sys/fs/cgroup/<forge_cgroup>/memory.events` before and after the CLI runs (no reading when `forge_cgroup`
    returns `None`); when the CLI run failed and the count grew, it appends "\n\nA process in forge was killed by the
    memory limit during this check." to the error.

#### Phase 1 tests

*   `test/method.test.ts` (extend; it holds the `protectionProblems` tests):
    - refused: change a step, reorder steps, remove a feature, add `skip`, change `path`, delete `features.json`, write
      invalid JSON into it, the T89 change (a copy of `31fe704`'s step change, as a fixture), edit `.forge/checks/x.sh`;
    - allowed: append a step, add a feature, a project-setup task changing a step.
*   `test/owner-root.test.ts` (extend; it holds the `gate()` merge-mode tests):
    - a failed `exit` check whose command prints one line and exits 3: the failed-checks problem contains that line and
      `(exit 3)`; `failedChecks` is `["<name>"]`; `otherProblems` is 0;
    - adding one new lint finding makes `otherProblems` 1, and its check is not in `failedChecks`;
    - `FORGE_KNOWN_RED=check:<name>` leaves that check out of `failedChecks`; `FORGE_KNOWN_RED=<id>` leaves feature
      `<id>` out of the "not verified" problem;
    - `FORGE_TASK_KIND=plumbing` never blocks.
*   `app/src/store.rs` tests: `forge_write` commits a clean tracked file as `forge <forge@localhost>` and only that file
    (another staged file stays staged and uncommitted); a file the owner had already changed is written and not
    committed; nothing is committed while `MERGE_HEAD` exists; an untracked file is not committed; a `forge_write`
    started while another thread holds the checkout lock completes after that thread releases it.
*   `app/src/main.rs` tests: after `PUT /api/repos/0/config`, `git status --porcelain --untracked-files=no` is empty;
    `PUT /api/repos/0/team` with `{"max_agents": 2}` is refused with a message containing `max_agents`;
    `{"maxAgents": 2}` works.
*   `app/src/jobs.rs` tests: `oom_kills` parses `memory.events`; an `init` job that rewrites a clean tracked
    `.claude/skills/forge/SKILL.md` leaves the checkout clean with a forge commit; one whose file was already changed
    leaves it uncommitted.

**Checkpoint 1:** `cargo test` (in `app/`), `node --test test/*.test.ts`, `npx tsc --noEmit -p web`. One commit in
the forge repository.

### Phase 2a: main checks, held tasks, day one

#### 6. `src/verify.ts` and `src/cli.ts` (Modify)

*   `verify()`: catch any error thrown inside the existing guarded block that starts the services, the dev server,
    the browser and the sign-in (`verify.ts` around lines 469-485), except `NoRoom`, which propagates as today. On a
    caught error, every page-opening unit of the run gets a full `FeatureResult` (`id`, `viewport`, `verifier`,
    `ok: false`, `status: null`, `finalUrl: ""`, `ms: 0`, `problems: ["the dev server, a service or the browser did not
    start: <message>"]`, `warnings: []`, `consoleErrors: []`, `pageErrors: []`, `failedRequests: []`, `evidence: []`,
    `screenshot: null`, `video: null`); the service logs (`<run evidence>/services/<name>.log`) are named in the
    problem text, not in `evidence`. The run is recorded as usual and the CLI exits 1.
*   `cli.ts`: with `--json`, progress lines go to stderr instead of stdout (one `log` function chosen by the flag,
    passed to `verify` and used for the lines it prints today), so stdout holds only the JSON. "Nothing affected"
    stays `{ "ok": true, "affected": 0 }` and exit 75 stays.

#### 7. `src/config.ts` (Modify)

*   `withOwnerSettings`: when `taskKind === "plumbing"`, return the owner's settings but keep `dev: config.dev`.

#### 8. `app/src/plumbing.rs` (Create; `mod plumbing;` in `main.rs`)

*   **Types and cache file** `store::forge_home().join("app/plumbing").join(<name>)`, where `<name>` is what
    `team::file_for` (made `pub(crate)`) returns for the repository; one global `Mutex` guards every read-modify-write,
    as `team::with_team` does:

    ```text
    UnitResult { unit: String, ok: bool, why: String, run: String, at: i64 }   // run = forge run id, at = seconds
    Key { main: String, bar: String, dev: String }
    Cache { key: Key, units: BTreeMap<String, UnitResult>, pending_check: bool, paused_until: Option<i64> }
    ```

*   `pub fn key(repo: &str) -> Result<Key>`: `main` = `git rev-parse HEAD`; `bar` = SHA-256 over the owner's
    `forge.json` parsed, with `dev` removed, re-serialized with `serde_json::to_vec` (keys sorted, as `Value` keeps
    them), followed directly by the raw bytes of `features.json` (empty if missing); `dev` = SHA-256 of
    `serde_json::to_vec(&forge_json["dev"])`.
*   `pub fn page_opening(repo: &str) -> Vec<String>`: ids of features without `skip` whose verifier (the feature's
    `verifier`, else the first entry of `verifiers`, as `verifierFor` in `src/verify.ts`) is `browser`, or `command`
    with `server: true`. A unit is page-opening when its feature id is in this list.
*   `pub fn main_check(jobs: &Jobs, repo: &str, units: &[String], since: Option<i64>) -> Result<Vec<UnitResult>>`:
    1. Empty `units` → `Ok(vec![])` (callers never decide on an empty list).
    2. `paused_until` in the future → `Err` starting with `MERGE_WAIT`.
    3. Compute `key(repo)`; if it differs from the cached key, empty `units` and store the new key.
    4. Expand names: a bare feature id stands for every unit `<id>--<suffix>` the run reports.
    5. Run the units with no cached result, or whose cached `at` is older than `since` (a setup-fix task's start check
       passes its `created`).
    6. Memory: `heavy = true` when the run covers every unit or more than 3 page-opening units.
    7. One `jobs.forge_checkout` (item 9) at `key.main`, kind `agent` (the current `dev`): `forge verify <ids> --json` for feature units (skipped when
       there are none) and `forge check --only <names> --json` for `check:<name>` units (skipped when there are none);
       unit names `<id>--<viewport>` from each result, and `check:<name>`; `why` = the result's problems joined by
       "; " (for checks, the error or the last 20 lines of output); `run` = the run id.
    8. If `forge_checkout` reports a grown OOM count and the run failed or errored, return a `MERGE_WAIT` error
       ("killed by the memory limit") and set `paused_until = now + 900`; cache nothing. A `MERGE_WAIT` error caches
       nothing. Any other error (no JSON, a crashed CLI, a worktree that could not be made) is returned as is.
    9. Cache and return the results for the requested units.
*   `pub fn decide(units: &[String], other_problems: usize, holds: u32, main: &[UnitResult]) -> Decision`: `Hold` when
    `units` is not empty, `other_problems == 0`, `holds < 2` and every unit is red in `main`; otherwise `Reject { red,
    green }`, where `red` and `green` split `units` by their main result (pure).
*   `pub fn affects_dev(repo: &str, units: &[String]) -> bool`: at least one unit is page-opening.
*   `pub fn static_problems(candidate: &Value, current: &Value, worktree_env: &Value) -> Vec<String>`, hand-written
    (no new crate: `app/Cargo.toml` has neither `regex` nor `url`): the URL host is the text after `http://` or
    `https://` up to the next `/`, without a trailing `:<digits>` (`[::1]` kept with its brackets); a loopback
    endpoint is any occurrence of `localhost:`, `127.0.0.1:`, `[::1]:` or `0.0.0.0:` followed by one or more digits.
    Each failed rule adds one problem:
    - `command` and `url` must be strings;
    - `url` must parse, and its host must be `localhost`, `127.0.0.1` or `[::1]`;
    - `services`, if present, must be a list of objects with string `name` and string `command` (`checkServices`
      enforces the other service rules in the proof run);
    - each loopback endpoint in `command` or any service command must appear verbatim in `current` (the current `dev`)
      or `worktree_env`; otherwise: "`<match>` is a new endpoint: use
      `{port:<name>}`, or answer needs: owner for a new database or service endpoint".
*   `pub fn clone_problems(repo: &Path, clone: &Path, base: &str) -> Vec<String>`, through `jobs::git_task_text` (git
    in an agent's clone runs fenced). One problem, "only dev may change: <what>", for each requirement that does not
    hold: `git rev-list --count <base>..HEAD` is 0; `git status --porcelain --untracked-files=all` lists nothing but
    `forge.json`; the clone's `forge.json` and `git show <base>:forge.json` both parse and are equal once `dev` is
    removed from both.
*   Test seam: `main_check` and `prove` are thin wrappers over `main_check_with(cache: &mut Cache, key: Key, units,
    since, run: &dyn Fn(&[&str], RunKind) -> Result<(Value, bool)>)` and `prove_with(.., run)`, where `run` executes one
    forge CLI command (`["verify", ids.., "--json"]` or `["check", "--only", names, "--json"]`) and returns its parsed
    JSON and the OOM flag; `RunKind` is `Current` or `Candidate(Value)`. The production `run` calls
    `jobs.forge_checkout`; tests pass a closure with fixed results.
*   `pub fn prove(jobs: &Jobs, repo: &str, candidate: &Value, units: &[String]) -> Result<Proof>`; `Proof { key: Key,
    results: Vec<UnitResult>, fixed: Vec<String>, regressions: Vec<String>, accepted: bool }`:
    1. `key = key(repo)`; `ids = page_opening(repo)`; empty → `Ok` with `accepted: false`.
    2. Run 1, in `forge_checkout` with kind `plumbing`, `heavy = true` and a `prepare` step that
       writes `candidate` as `dev` into the checkout's `forge.json`: `forge verify <ids> --json`.
    3. Run 2, kind `agent`, only for units that failed in run 1 and have no cached result under `key`: `forge verify
       <their ids> --json` with the current `dev`; its results are cached under `key`.
    4. `regressions` = units that pass under the current `dev` and fail under the candidate; `fixed` = units of
       `units` that pass under the candidate; `accepted = regressions.is_empty() && !fixed.is_empty()`.
    5. `paused_until` in the future → `MERGE_WAIT`; errors and OOM as in `main_check` step 8.
*   `pub fn apply(repo: &str, proof: &Proof, candidate: &Value, base: &str, message: &str) -> Result<Applied>`;
    `Applied { Committed(String), AlreadyApplied, SetupChanged, OwnerEditing, Reprove }`. The caller holds the merge
    lock; `apply` takes `main::CONFIG_LOCK` (made `pub(crate)`; `blocking_lock`, it runs on a blocking thread), then
    `jobs::checkout_lock`. In order:
    1. The owner's `dev` equals `candidate`: if `forge.json` differs from HEAD only in `dev` (forge died between its
       write and its commit), `commit_forge` it; return `AlreadyApplied`.
    2. The owner's `dev` differs from `dev` in `git show <base>:forge.json` → `SetupChanged`.
    3. `forge.json` is not `tracked_clean` (the owner has uncommitted edits) → `OwnerEditing`.
    4. `key(repo)` `main` or `bar` differs from `proof.key` → `Reprove`.
    5. Otherwise set `dev`, run `store::validate_config`, write atomically as `write_json` does, `commit_forge(repo,
       &["forge.json"], message)`; `Ok(None)` from it (an owner git operation began) → `OwnerEditing` (the next pass
       reaches step 1); else store `proof.results` under the new `key(repo)` and return `Committed(sha)`.
*   `pub fn fix_prompt(task: &Task, current_dev: &Value) -> String`: the task's description; the current `dev`; the
    rules (change only `dev` in `forge.json`, nothing else, make no commit; run `forge verify` until the listed units
    pass; every command must start the repository's real app and services; no new literal loopback endpoints); the
    answer block with its two forms.
*   `pub fn review_prompt(current: &Value, candidate: &Value) -> String`: the checklist from the Technical Plan; "read
    the files the commands run; do not run forge verify (forge proves the change itself)"; ends with exactly
    `VERDICT: PASS` or `VERDICT: FAIL`.
*   `pub fn read_answer(text: &str) -> Answer`; `Answer { Changed(String), Needs(String, String), Unreadable }` from
    `team::read_block(text, "forge-plumbing")`: `{"why"}` → `Changed`; `{"needs": "code"|"owner", "why"}` → `Needs`.
*   `pub fn summary_line(current: &Value, candidate: &Value) -> String`: services added or removed, and env names
    (`NAME=` in the commands) added or removed.
*   `pub fn request_check(repo: &str)` sets `pending_check`. `pub fn run_pending(jobs: &SharedJobs)`, called from
    `team::spawn_loop` on every pass:
    1. For each registered repository with `pending_check` that is not in `team::MERGING` (made `pub(crate)`; the
       per-repository background set), insert it and continue in `spawn_blocking`.
    2. Take `jobs::merge_lock`; `main_check` of every unit (all feature ids and all check names), `since = now`.
    3. On success: clear `pending_check`; if the repository has a team with `running` and some units are red,
       `team::with_team(repo, |t| Ok(add_setup_task(t, red_units, evidence_from(results))))`.
    4. On `MERGE_WAIT`: keep the flag. On another error: clear the flag and add an event to the team, if any.
    5. Remove the repository from `MERGING`.

#### 9. `app/src/jobs.rs` (Modify)

*   New `const FULL_CHECK_GB: f64 = 5.0;` with the comment `// shortcut: the measured Systms full-check peak (5.1 GB,
    2026-11-28); make it per repository if other projects differ much`. `memory_wait(meminfo: &str, settings: &Value,
    heavy: bool, cgroup: Option<(u64, u64)>)` stays pure: with `heavy`, the machine needs `memoryFreeGB +
    FULL_CHECK_GB` and, when `cgroup` (`memory.max`, `memory.current`) is given, `max - current` must be at least
    `FULL_CHECK_GB`. Its callers (`start_agent`, `verify_and_gate`, the
    memory guard tests) pass `false` and `None` where they do not need it.
*   Extract from `verify_and_gate` `pub fn forge_checkout<T>(&self, repo: &Path, label: &str, sha: &str, kind: &str,
    heavy: bool, known_red: &[String], prepare: impl FnOnce(&Path) -> Result<()>, run: impl FnOnce(&dyn
    Fn(&[&str]) -> std::io::Result<Output>) -> Result<T>) -> (Result<T>, bool)`: the `bool` (the OOM count grew) is
    reported whether `run` succeeded or failed. In order:
    1. memory admission (`memory_wait` with `heavy` and the cgroup numbers read beside `memory.events`; no cgroup →
       `None`); the browser-check lock test, as today; either busy → `MERGE_WAIT` error;
    2. `oom_kills` before;
    3. the detached worktree under `merge_dir(repo, label)`, `fill_checkout`, then `prepare`;
    4. the env as today, with `FORGE_TASK_KIND=kind` and, when `known_red` is not empty, `FORGE_KNOWN_RED`;
    5. `run` with the fenced CLI runner;
    6. `oom_kills` after, cleanup, and `(result, grew)`; a memory or lock refusal in step 1 returns `(Err(MERGE_WAIT),
       false)`.
*   `verify_and_gate(job, sha, known_red: &[String])` uses `forge_checkout` with kind = the job's kind and runs `forge
    verify --changed --json`. Its outcomes:
    - exit 75: `MERGE_WAIT` with the CLI's last stderr line, as today;
    - stdout is not JSON, or the CLI threw: refuse with today's text (the last 15 lines of stdout and stderr), `units`
      empty, `other_problems` 1 (never held);
    - `{ "ok": true, "affected": 0 }` or `ok: true`: continue to the gate, as today;
    - failed results: ignore those whose unit (or bare feature id) is in `known_red`; any other failed result refuses
      with those units;
    - exit 1 with run-level `problems` and no failed result left (a service that stopped during the check): refuse
      with those problems, `units` empty, `other_problems` 1;
    - otherwise run `forge gate --merge` (which reads `FORGE_KNOWN_RED`). A refusal returns an error
    wrapping `pub struct Refused { pub text: String, pub units: Vec<String>, pub other_problems: usize }` (the failed
    units, plus `check:<name>` for the gate's `failedChecks`; `other_problems` is the gate's `otherProblems`, 0 when
    the verify step refused). The text keeps today's wording, built from the JSON results' problems. A failed run with
    a grown OOM count appends the item 5 sentence.
*   `merge(id, force, owner, known_red: &[String])` passes `known_red` through; the owner's buttons pass `&[]`.
*   `agent_env_for`: `FORGE_TASK_KIND` is `kind` for `rule`, `setup` and `plumbing`, `"agent"` otherwise.
*   `start_agent`: a `plumbing` job always gets its own clone, even with the `inplace` isolation setting.
*   `AGENT_KINDS` gains `"plumbing"` (and its test at the `every_fence_reads_the_lock_folder…` test is updated).

#### 10. `app/src/team.rs` (Modify, Phase 2a part)

*   `Task` gains, all `#[serde(default)]`: `held: Vec<String>` (its red units), `holds: u32`, `units: Vec<String>`
    (the units a `plumbing` task owns), and `pending: Option<Pending>` with `Pending { by: String, notes: String, job:
    Option<String>, units: Vec<String>, other_problems: usize }` (`by` is `verifier` or `gate`). Saved boards load
    with empty defaults; nothing to migrate.
*   `parse_verdict` returns `Option<Verdict>`, `enum Verdict { Pass, Fail, Setup(Vec<String>) }`. It parses `VERDICT:
    SETUP a, b`; names are separated by commas or spaces; markdown marks are stripped as today. Callers updated.
*   `verifier_prompt` gains the SETUP instruction:

    ```text
    If the change is right and the only failures come from how forge starts the app or runs a check (a backend that
    is not reachable, a service that never starts, a download that times out), end with
    `VERDICT: SETUP <the failed feature ids and check names>` instead of FAIL. Forge checks those on main; if main
    passes them, it counts as a FAIL. Known to fail on main right now: <red units from the cache, or "none">.
    ```

    and, for a fixer: "These units are red on main and this task owns them; judge everything else: <units>."
*   New `fn fixer_units(team: &Team, tid: &str) -> Vec<String>`: the `units` of every `plumbing` task, whatever its
    status, whose `dep_target` is `tid` and is not the `plumbing` task itself (that is, it was replaced by `tid`). A
    `plumbing` task's own units are handled by its own path.
*   A task with `pending` keeps its status (`Verifying` or `Merging`). `step` skips it in the workers-and-verifiers loop
    (no verdict is read again and no merge is pushed) and in the slot loop; the only thing `step` does for it is to
    push `Work::MainCheck { task, kind: Check::Pending }`. `recover` (Merging → Verifying after a restart) leaves
    `pending` as it is.
*   `step`, verifier finished, before today's match:
    - `Verdict::Setup(names)`: map each name to units (a feature id in main's `features.json` → that id; a check name
      in main's `forge.json` → `check:<name>`); drop names that match nothing and units in `fixer_units`. Nothing left
      and the task is a fixer → `verifier_passed`. Nothing left otherwise → `reject` as a FAIL. Else `pending =
      Some(Pending { by: "verifier", units, notes: <verdict summary>, job, other_problems: 0 })`.
    - `Verdict::Fail` → `reject` as today. A `plumbing` task's verifier is its review: `Setup` counts as `Fail` there.
*   `Merge` becomes `enum Work { Merge { task, job }, MainCheck { task, kind: Check }, Prove { task } }`, `enum Check {
    Pending, Release, Start }`. `step` pushes, besides merges:
    - `MainCheck(Pending)` for a task with `pending`;
    - `MainCheck(Release)` for a `Todo` task with `held` not empty and `waits_for` empty;
    - `MainCheck(Start)` when the slot loop reaches a `plumbing` task with `attempts == 0` and no `worker_job`
      (instead of `start_worker`; it takes no slot).
    `Merge` and (Phase 2b) `Prove` items come only from `checks_passed`, as merges do today. `Pending` and `Release`
    pushes happen before `step`'s `if !team.running { return }`, since they start no agent; `Start` happens in the slot
    loop, so only while the team runs. Every item is derived from the board, so a restart pushes it again.
    `run_work` reloads the task first and skips an item whose condition no longer holds (status, `pending`, `held`,
    `worker_job`, kind).
*   `idle` in `step` also requires no task with `held` or `pending`; the "brief is done, stop the team" rule also
    requires no held task. So held tasks never make the lead plan for an idle board or stop the team.
*   The background thread (`step_and_merge`) runs the items one after another, as it runs merges today (the board
    waits meanwhile), through `fn run_work(jobs: &SharedJobs, repo: &str, w: Work, ops: &dyn Ops)`, with
    `trait Ops { fn main_check(&self, repo: &str, units: &[String], since: Option<i64>) -> Result<Vec<UnitResult>>;
    fn prove(&self, repo: &str, candidate: &Value, units: &[String]) -> Result<Proof>; fn apply(&self, repo: &str,
    proof: &Proof, candidate: &Value, base: &str, msg: &str) -> Result<Applied>; fn merge(&self, job: &str, known_red:
    &[String]) -> Result<String>; }`. The production `Ops` calls `plumbing::*` and `jobs.merge`; tests pass a fake.
    `MainCheck` and `Prove` run inside `jobs::merge_lock(repo)`. A `MERGE_WAIT` error leaves the board unchanged and
    writes `note_wait(team, "waiting for forge's main check: <why>", tid)`.
*   `Work::Merge`: load the team first, then `ops.merge(&job, &fixer_units(team, &task))`; an error that downcasts to
    `jobs::Refused` with units sets `pending = Some(Pending { by: "gate", units, notes: text, job, other_problems })`
    instead of `reject`; other errors as today.
*   Unit names: a check unit is `check:<name>`; a feature unit is either `<id>--<suffix>` or a bare feature id (from a
    SETUP verdict). One helper, `plumbing::state(name, results) -> Option<bool>`, decides every comparison: a bare id is
    red when any of its results is red, green when all are green; a name with no result (a feature main does not have)
    is green. `decide`, Release, `Start` and `prove`'s `fixed` all use it. `main_check` returns the expanded results.
*   `Work::MainCheck` results. Another error than `MERGE_WAIT` (a crashed CLI, no JSON): for `Pending` and `Release`,
    the task is judged as if main passes (as today), with the note "forge could not check main: <error>"; for `Start`,
    the task becomes `Blocked`, `awaiting_lead`, note "forge could not check main: <error>", `replan` set.
    - `Pending`: `plumbing::decide(units, other_problems, holds, results)`. `Hold` → `held = units`, `holds += 1`,
      `deps.push(add_setup_task(team, units, evidence))`, `status = Todo`, `verify_job = None`, `verify_resume =
      None`, `verify_tries = 0`, `round = None` (so no old verdict is read again), note "Waits for T<n>: main fails
      <units> too.", a `Verdict { by: "main", pass: false, notes, attempt }` for the history, no `attempts += 1`,
      event.
      `Reject` → `held.clear()`, then `reject(by, notes + " Main passes <green>; it fails <red> too.")`. `pending =
      None` either way.
    - `Release`: all green → `accept_worker_run`. Otherwise `decide(red, 0, holds, results)`: `Hold` replaces `held`
      with the red units and adds a dependency as above; `Reject` clears `held` and rejects.
    - `Start` (`since = task.created`): all green → `Done`, `finished`, note "main passes now". Red, but
      `!plumbing::affects_dev(repo, red)` → `Blocked`, `awaiting_lead`, note "only checks or command verifiers fail on
      main; replace this task with a code fix, or cancel it if the failure was temporary", `team.replan = true`,
      `replan_after = None`. Otherwise: in Phase 2a (no setup-fix agent yet) → `Blocked`, `awaiting_lead`, note "main
      still fails <units>; forge's setup-fix agent comes in the next build step: fix `dev` in Settings, or replace this
      task", `replan` set; from Phase 2b → `start_worker(jobs, team, tid)` with the plumbing prompt.
*   New `pub fn add_setup_task(team: &mut Team, units: &[String], evidence: &str) -> String`:
    - If a `plumbing` task is `Todo` with no `worker_job` and no `pending`, append the new units to its `units` and the
      evidence to its description; return its id.
    - Otherwise create one: `kind: "plumbing"`, `units`, title "Fix forge's setup: main fails <units>" (or "Main fails
      check <names>" when `!affects_dev`), the description and acceptance criterion from the Technical Plan, `deps` =
      the unfinished `plumbing` task that has a `worker_job`, if any.
    - OD5: if two `plumbing` tasks have `finished` within the last 7 days and a note other than "main passes now", the
      new task is `Blocked` and its note starts with "Forge's setup needed fixing 3 times in 7 days" (the marker the
      doctor reads; `awaiting_lead` is cleared by every lead plan, so it cannot be the marker), followed by "(T<a>,
      T<b>, this one): the owner decides"; else `Todo`.
    - One event; returns the id.
*   `apply_plan` (its `cancel` and `replaces` paths) and the owner's cancel (`task_action` in `main.rs`, item 11) set
    `finished = Some(now)` on the task they cancel (so OD5 counts cancelled and replaced setup-fix tasks; the board
    shows cancelled tasks by their note, not by `finished`).
*   `ready()`: skips tasks with `pending` or `held`; returns first the `plumbing` tasks and the tasks a held task waits
    for (by `dep_target`), then the rest in board order.
*   New `fn accept_worker_run(jobs: &SharedJobs, team: &mut Team, tid: &str, w: &Job)`, extracted from the "worker
    finished OK" branch of `step` (update_branch, fetch_task, set_verified, tier, `Verifying`; a conflict goes back to
    the worker without a try). It also clears `held`, the note, `verify_job`, `verify_resume`, `verify_tries` and
    `round`, so a new verifier job starts. `step` uses it in place of that branch.
*   `doctor`: in the deadlock check, a `Todo` task with `held` and empty `waits_for` counts as progressing (its release
    check is queued). In the "waits for X, which is stuck" check, a `plumbing` task whose note starts with "Forge's
    setup needed fixing 3 times in 7 days" (OD5, the owner's) is reported as "waits for the owner's decision on X", not
    as something the lead should replace.
*   `lead_prompt` gains: "Forge adds tasks of kind plumbing ('Fix forge's setup', 'Main fails check …') when main fails
    a unit for reasons outside any task. Tasks held for them wait without spending tries. When one is stuck because it
    needs code, replace it with a code task (it runs first); cancel it if the failure was temporary." `status_table`
    shows "held for T<n>" for held tasks.

#### 11. `app/src/main.rs` (Modify, Phase 2a part)

*   `add_repo`: when `forge.json` exists, `plumbing::request_check(&top)`.
*   `put_config`: compare the old and new `dev`; if they differ, `plumbing::request_check(&root)`.
*   `task_action`, action `cancel`: also set the task's `finished`.

#### 12. `web/src/views/Team.tsx` and `web/src/api.ts` (Modify, words only)

*   `TeamTask` gains `held?: string[]` and `units?: string[]`.
*   `card()`: a task with `held` shows its note (muted) before "Starts after …"; a `plumbing` task in `blocked` shows no
    "3 of 3" tag when its `attempts` are below the maximum.
*   `byLabel.main = "Forge's main check"`; `jobLabel` returns "Setup fix" for kind `plumbing`. No new component, no
    restyle.

#### Phase 2a tests

*   `test/verify-start.test.ts` (new): a dev command that exits at once gives a recorded run in which every page-opening
    unit failed with the start problem, exit code 1, no throw; with `--json`, stdout parses as JSON.
*   `test/owner-root.test.ts` (extend): `withOwnerSettings` keeps the checkout's `dev` for `plumbing`, and only `dev`.
*   `app/src/plumbing.rs` tests:
    - `decide`: all red → hold; one green → reject with both lists; `other_problems > 0` → reject; `holds == 2` →
      reject; empty units → reject;
    - `key()`: the same `bar` for two `forge.json` files that differ only in `dev`, a different `dev`;
    - a new key empties `units`; `since` re-runs a cached unit older than it;
    - `page_opening` uses `verifiers[0]` for features without `verifier` and skips `skip` features; `affects_dev` is
      false for `check:` units and command verifiers without `server`;
    - an OOM wait sets `paused_until`, and the next call waits.
*   `app/src/team.rs` tests, driving `step` and `run_work` with a fake `Ops`:
    - a SETUP verdict sets `pending`; the main check holds the task with attempts unchanged and a setup-fix task added,
      or rejects with the note when main passes; a FAIL is rejected as today; a SETUP naming nothing known is a FAIL;
    - while `pending` is set, `step` pushes no `Work::Merge` and reads no verdict again;
    - a gate `Refused` with units sets `pending`; one with `other_problems > 0` is rejected;
    - a second held task extends the unstarted setup-fix task; one held while a setup-fix task works gets a new one
      that depends on it;
    - `ready()` returns the setup-fix task first and skips held and pending tasks;
    - a held task whose setup-fix task is done gets a release check: green → `Verifying` with no new worker job, its
      old `verify_job` cleared and a new verifier job started on the next pass; red → held again; a third hold → a
      normal reject that clears `held`;
    - with only held tasks and a finished setup-fix task, `step` neither calls the lead as idle nor stops the team;
    - a bare id `home` is red when `home--page` is red and green when all `home--*` results are green;
    - `run_work` skips an item whose task changed since it was pushed (for example cancelled);
    - a fixer (a task that replaced a setup-fix task through `apply_plan` with `replaces`) is neither held nor rejected
      for its own units, and its merge is called with them as `known_red`;
    - `Start`: all green → done; only `check:` units red → stuck awaiting the lead with `replan` set; red page-opening
      units → stuck awaiting the lead (Phase 2a), `start_worker` called (Phase 2b, test updated then); a check error →
      stuck with the error;
    - OD5: two finished in 7 days (one replaced, one cancelled; "main passes now" excluded) → the next is added stuck;
    - `doctor` reports no deadlock for a held task whose release check is queued, and still reports a cycle through a
      held task;
    - a busy main check leaves the board unchanged and writes one waiting line.
*   `test/e2e/setup-hold.e2e.ts` (new; fake runtime; command verifiers only, no browser): `makeRepo` (`test/e2e/repo.ts`)
    with a committed `server.mjs` (a 10-line Node HTTP server on the port given as its first argument) and
    `forge.json` with `dev.command` `node missing.mjs {port:dev}`, `dev.url` `http://127.0.0.1:3999` (forge's checks
    override the port with their own, `withPortOverride`), a command verifier `page` with `server: true` that saves
    `curl -fsS "$FORGE_DEV_URL"` to `$FORGE_EVIDENCE_DIR/page.html`, and `features.json` with one feature `home`
    (`paths: ["**"]`, `verifier: "page"`). After registration, the runs API lists a failed verify run (the day-one
    check). The team starts with `maxAgents` 1 and models `lead: fake:lead-one-task`, `worker: fake:worker-ok`,
    `verifier: fake:verifier-setup` (prints `VERDICT: PASS` when its checkout's `forge.json` names `server.mjs`, else
    `VERDICT: SETUP home`). Expected: the task T1 is held with attempts 0, and the Team tab shows "Waits for T2"
    (`screen.getByText(/Waits for T2/)`); T2 becomes stuck (Phase 2a has no setup-fix agent). The test then saves the
    fixed `dev` (`node server.mjs {port:dev}`) through `PUT /config`: `git log -1 --format=%an -- forge.json` is
    `forge` and `git status --porcelain --untracked-files=no` is empty. The test cancels T2 (`POST …/tasks/T2 {action:
    "cancel"}`, allowed for a stuck task); T1 gets its release check, a new verifier passes it, and it merges. The test
    asserts, through the team API, `hello.txt` on main and T1 done with attempts 0 (the lead fake may plan a duplicate
    "Add hello.txt" task when T2 is stuck; the test does not assert other tasks).
*   New fake script `test/e2e/fake/verifier-setup.json`.

**Checkpoint 2a:** the suites above, `npm --prefix web run build`, `npx e2e run test/e2e/setup-hold.e2e.ts`, then the
whole e2e suite once (one heavy job at a time). One commit in the forge repository.

### Phase 2b: the setup-fix agent, the proof and apply

#### 13. `app/src/team.rs` (Modify, Phase 2b part)

*   `start_worker` for a `plumbing` task: the same path as any task (resume, feedback, `wait_or_pause`, slot), with
    `kind "plumbing"` and the prompt `plumbing::fix_prompt(task, &current_dev)` instead of `task_text`.
*   Worker finished, for a `plumbing` task: a branch placed right after the `session_lost` case and before
    `nothing_to_merge`; it never calls `update_branch` or `fetch_task`. In order:
    1. `plumbing::read_answer`: `Needs(kind, why)` → `Blocked`, `awaiting_lead`, note "<kind>: <why>", `team.replan
       = true`, `replan_after = None`; stop.
    2. `clone_problems(repo, worktree, &w.base)` not empty → `reject` with them; stop.
    3. `dev` in `<worktree>/forge.json` equal to `dev` in `git show <base>:forge.json` → `reject("no change to
       dev")`; stop.
    4. `static_problems(candidate, &current_dev, &worktree_env)` not empty → `reject` with them; stop.
    5. `Verifying` (a verifier job starts at the next free slot).
*   `start_verifier` for a `plumbing` task uses `plumbing::review_prompt(&current_dev, &candidate)`.
*   Verifier `Pass` on a `plumbing` task → `checks_passed` → `Merging` regardless of `auto_merge` (OD4);
    `checks_passed` pushes `Work::Prove` instead of `Work::Merge` (one source, as for merges).
*   `Work::Prove`: read the candidate from `<worktree>/forge.json`; `ops.prove(repo, &candidate, &task.units)`.
    - `MERGE_WAIT` (busy, paused or OOM) → stays `Merging`, `note_wait`; another error (no JSON, a crashed CLI, a
      missing candidate file) → `reject` with the error (a try, bounded by the task's tries).
    - `accepted == false` → `reject("the proof on main refused it: <regressions, or none of the units passes>")`.
    - Otherwise `ops.apply(repo, &proof, &candidate, &w.base, "forge: setup fixed (T<n>): <why>")`:
      `Committed` or `AlreadyApplied` → `Done`, `finished`, the activity line with `summary_line`, and the setup-fix
      job's worktree removed (`jobs.discard`); `SetupChanged` → `reject("the setup changed since you started")`;
      `OwnerEditing` or `Reprove` → stays `Merging`, `note_wait`, pushed again on the next pass (no try).
    - After a restart, `recover` turns `Merging` back into `Verifying`; the verifier's recorded pass sends the task to
      `Merging` again and then to `Work::Prove`.

#### 14. `README.md`, `CLAUDE.md` (Modify)

*   README: in the forge.json table, say that `dev` is the plumbing agents may change under forge's proof, and that
    everything else is the owner's bar; in the team section, describe held tasks, setup-fix tasks, `VERDICT: SETUP`,
    forge's commits of its own writes and the `features.json` and `.forge/checks/**` protection; in the Memory
    paragraph, the full-check rule (`memoryFreeGB` plus 5 GiB, and 5 GiB of room inside forge's limit).
*   CLAUDE.md, "How the team works now": two lines (held tasks; the setup-fix task and its proof).

#### Phase 2b tests

*   `app/src/plumbing.rs` tests:
    - `static_problems` refuses `https://example.com`, `http://192.168.1.10:3000`, a non-string command and a new
      `127.0.0.1:5432` endpoint; accepts an endpoint the current `dev` contains; accepts a fixture copy of Systms' `dev`
      (from `docs/designs/dev-services/evidence/systms-services.md`, stored in the test);
    - `clone_problems` refuses a commit, a changed tracked file, a new file and a change to `checks`; accepts a `dev`
      change;
    - `prove` with injected CLI results: a regression refuses; one of the task's units turning green accepts; nothing
      green refuses; run 2 covers only uncached failures;
    - `apply` returns `AlreadyApplied` (and commits a leftover dev-only change), `SetupChanged`, `OwnerEditing`,
      `Reprove` and `Committed` (author `forge`) in the matching situations;
    - `read_answer` for each form.
*   `app/src/team.rs` tests (fake `Ops`): a setup-fix run that changed another file is a rejected try; an unchanged
    `dev` is a rejected try; `Needs` makes it stuck with `replan` set; a passing review leads to `Work::Prove` even with
    auto-merge off; a refused proof is a rejected try; `Reprove` and `OwnerEditing` keep it `Merging` without a try;
    `Committed` makes it done and the held task gets its release check.
*   `test/e2e/setup-fix.e2e.ts` (new): the Phase 2a repository; models `lead: fake:lead-one-task`, `worker:
    fake:worker-plumbing` (its `resultSh`: when `FORGE_TASK_KIND` is `plumbing`, rewrite `dev.command` in the clone's
    `forge.json` to `node server.mjs {port:dev}` and print a `forge-plumbing` block; otherwise commit `hello.txt`),
    `verifier: fake:verifier-setup` (one rule serves both roles: the review runs in the setup-fix clone, which names
    `server.mjs`, and the task's second verification runs after its branch was brought up to date with the fixed main).
    Expected: the first task is held with attempts 0; T2 "Fix forge's setup" runs a "Setup fix" job and finishes;
    `git log -1 --format=%an -- forge.json` on main is `forge` and `git status --porcelain --untracked-files=no` is
    empty; the activity log has "Forge fixed its setup"; the first task merges with attempts 0 (`hello.txt` on main).
*   `test/e2e/setup-refused.e2e.ts` (new): the same repository; `worker: fake:worker-plumbing-bad` (its plumbing branch
    sets `dev.url` to `http://example.com`). Expected, read through the team API: `forge.json` on main unchanged; T2's
    verdicts are rejections that mention `dev.url`; the first task still held with attempts 0. (The lead fake re-plans
    when T2 is stuck, so the test does not assert the lead's later board.)
*   New fake scripts in `test/e2e/fake/`: `worker-plumbing.json`, `worker-plumbing-bad.json`.

**Checkpoint 2b:** the suites above, `npm --prefix web run build`, `npx e2e run test/e2e/setup-fix.e2e.ts
test/e2e/setup-refused.e2e.ts`, then the whole e2e suite once. Evidence in `docs/designs/bar-and-plumbing/evidence/`
(a new folder: the e2e videos of the Team tab, the forge commit, the activity line). One commit in the forge
repository. A run on the real Systms needs the owner's go; Systms is never broken on purpose, so the evidence there is
the day-one check of its current main and its result.

### Files touched

`src/gate.ts`, `src/checks.ts`, `src/check.ts`, `src/verify.ts`, `src/cli.ts`, `src/config.ts`, `app/src/store.rs`,
`app/src/main.rs`, `app/src/jobs.rs`, `app/src/team.rs`, `app/src/plumbing.rs` (new), `web/src/views/Team.tsx`,
`web/src/api.ts`, `README.md`, `CLAUDE.md`, `test/method.test.ts`, `test/owner-root.test.ts`,
`test/verify-start.test.ts` (new),
`test/e2e/setup-hold.e2e.ts` (new), `test/e2e/setup-fix.e2e.ts` (new), `test/e2e/setup-refused.e2e.ts` (new),
`test/e2e/fake/verifier-setup.json`, `worker-plumbing.json`, `worker-plumbing-bad.json` (new),
`docs/designs/bar-and-plumbing/evidence/` (new, at Checkpoint 2b).
