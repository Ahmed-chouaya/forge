# Forge company Phase C2a: Release I, pull requests

*   **Author:** Ahmed Chouaya (with Claude)
*   **Status:** Built 2026-12-01 (see Build notes); EGM review done 2026-12-01 (five stages plus one Stage 9
    re-review, `.egm/c2a/consolidated_review_report.md`); the manual run on real GitHub waits for the owner
*   **Date:** 2026-12-01
*   **Builds on:** [forge-company.md](forge-company.md) (approved 2026-11-27: Phase C2a under "Detailed Implementation
    Plan", Technical Plan §3 "Release and operations", Q2 and Q3), [forge-company-c1.md](forge-company-c1.md) (built
    2026-12-01: the never-ship list, `github_slug`, tasks marked `outside`), [forge-control.md](forge-control.md) (D9:
    forge merges only the verified commit, after verifying it itself), [bar-and-plumbing.md](bar-and-plumbing.md)
    (built: forge commits its own writes, held tasks, setup fixes)
*   **Imitates:** [dev-services.md](dev-services.md) (layout of a finished forge EGM design)

--------------------------------------------------------------------------------

## Owner summary

**Words used here.** *Main* is the main branch of a project's code: on this machine, and on GitHub. *A commit* is
one saved change. *To push* is to upload commits to GitHub. *A pull request (PR)* asks a person to merge a branch
into GitHub's main. *gh* is GitHub's command-line program, signed in with your account.

**What it does.** Today forge's work stops at a merge into main on this machine; you upload it by hand. With this
step you can set a project to **Pull request**. For such a project, when a task passes every check, forge uploads the
exact change it checked to a new branch on GitHub and opens a PR with the task, its acceptance criteria, the checks
and the verifier's verdict. You, or anyone with access, merge it on GitHub in any way. Within about a minute forge
sees the merge and marks the task done; tasks that depend on it start only then. Forge also brings this machine's
main up to date with GitHub, when your main holds nothing GitHub lacks.

**Every project starts at Local.** Nothing changes until you set a project to Pull request on its new **Release**
tab. At Local, forge merges on this machine exactly as today, and nothing leaves it. Systms (your current project)
and every other project stay at Local until you decide. Projects on your never-ship list (sponsypal, forge itself)
can never be set to Pull request.

**Before setting a project to Pull request, forge checks.** It refuses, and says why, if: your never-ship list is
empty or names this project; the project's quality rules are loosened (gate, verification or config protection off);
its GitHub address is missing or not on GitHub; gh is not signed in; or GitHub has no branch with the base's name.
If this machine's main has changes GitHub lacks, the check lists them; they stay on this machine and forge never
builds on them. It also warns when the project's GitHub checks can use secret values (see the accepted risk below).
A project with no GitHub repository yet is offered one: after you confirm, forge creates a private repository with
your gh login and uploads all of this machine's main to it. That is the only time forge uploads main.

**Forge works from GitHub, not from your main.** For a project at Pull request, forge starts every task from the
last GitHub version it checked and accepted, and compares every task with it. This machine's main stays yours:
forge only moves it forward to GitHub's version, and only when that loses nothing.

**What never happens.**

*   No agent uploads anything or holds a GitHub login. Only forge's own program uploads, with your gh login, outside
    the sandbox agents run in.
*   Forge uploads only the exact change it checked itself, and only to its own new branch. It never overwrites a
    branch, never uploads to main (except once, when it creates a new repository for you), never merges a PR, and
    never rewinds or resets this machine's main.
*   A change that carries commits from this machine's main that GitHub lacks is sent back, never uploaded.
*   A task that touches workflow files (`.github/**`), auth or migrations folders, forge's settings files, or paths
    your quality rules protect waits for your **Ship it** before anything is uploaded: a pushed workflow file can make
    GitHub run code with the repository's secrets. You can add patterns to that list; forge's settings files and
    protected paths always ask.
*   A task planned from outside text (GitHub issues, research) goes at most to a PR; you can make such tasks wait for
    your Ship it too.

**Secret search.** Before every upload forge searches each new commit and the PR text for the values of the keys you
entered in the Keys panel (values of at least 8 characters). A match sends the task back. It catches accidents; it is
not a wall against an agent that wants to leak something.

**Accepted risk.** A task can change code that GitHub's existing checks run (test scripts, build files) without
touching `.github/**`; GitHub then runs that code with the repository's secrets. Forge warns about it when you set a
project to Pull request. Keep GitHub's secrets away from checks on forge's branches (for example, give secrets only
to protected environments).

**When GitHub changes under forge.** If someone changes forge's settings files (`forge.json`, check scripts, linter
configs) on GitHub, forge keeps working from the GitHub version before that change and shows it on the Release tab.
Until you press **Accept**, merged PRs after it do not count as done (the banner shows how many wait), so their
dependent tasks do not start. Accept is never refused; if your main holds changes GitHub lacks, its dialog tells you
that your `forge.json` stays as it is while GitHub's check scripts take over. If GitHub's history was rewritten (a
force-push), forge stops uploading for that project
and tells you why; the team keeps working and finished tasks wait. If this machine's main has changes GitHub lacks
(yours, or settings forge saved), forge stops moving it and says so.

**Your settings above Local.** For a project at Pull request, forge's settings live in two places, each with one
source. The settings in `forge.json` and `features.json` (checks, method, verifiers, features) come from this
machine, as today, and take effect at once. Everything else forge treats as yours (check scripts, linter configs)
comes from GitHub: change those on GitHub; forge's screens refuse to change them here.

**Who presses what.** With the team's auto-merge switch on (the default, in Team settings), a task that passes and
touches nothing on the ask list gets its PR without asking you. With it off, every task waits for your Ship it, as
every merge waits for your review today.

**What you see.** A Release tab on each project: the setting and its options, the open PRs, a banner when uploading
is stopped or something waits for you, and the release log. Every upload, PR and update is logged, and each step
checks GitHub first, so a crash never repeats one. On the board, a task with an open PR shows "Pull request #12
open" until GitHub reports it merged. A task waiting for your Ship it appears in Needs you.

**What changes for you.** Nothing when this update is installed: all projects stay at Local. To try it, the plan
ends with a manual run on your throwaway repository `Ahmed-chouaya/forge-release-sandbox`, with a token you give then
through the secret card, never in chat.

**Not tested yet.** All of this is a plan. Its planned tests use a stand-in for GitHub on this machine (a bare
repository on disk and a fake gh program), never real GitHub. The real run on the sandbox repository is a separate,
manual step.

**Owner decisions that change the approved company plan** (taken by default, reversible; each is listed for your
approval; details in Open Questions):

*   **(OD4) A settings change made on GitHub waits for your Accept instead of pausing the project.** Forge keeps
    working from the version before it, so the change has no effect until you accept. Merged PRs after it do not
    count as done until then. Other choice: pause the project, as the plan says.
*   **(OD11) You can set a project to Pull request even when your main has changes GitHub lacks.** Forge builds on
    GitHub's version, so those changes cannot reach a PR (forge checks every upload for them). Other choice: refuse
    until you upload them, as the plan says.
*   **(OD12) Loosened quality rules stop uploads instead of switching the project back to Local.** Switching back
    would merge on this machine into a main that follows GitHub. Other choice: switch back, as the plan says.
*   **(OD13) No start-up repair step; every step asks GitHub first.** Redoing a step after a crash changes nothing,
    and the log is a record only. A rewritten GitHub history needs no backup of your main, because forge never touches
    your main then. Other choice: repair from the log at start-up, as the plan says.

*   **(OD14) Conflicting PRs show only on GitHub.** Close one there and forge sends its task back to the lead. Other
    choice: a mark and a send-back button on the Release tab, as the plan says.

**Other decisions taken by default** (reversible; details in Open Questions):

*   **(OD1)** Settings forge saves on this machine (your settings saves, setup fixes forge proved) stay here and are
    never uploaded. Your main then has changes GitHub lacks, so forge stops moving it forward until you upload them;
    forge's checks keep working (see "Your settings above Local"). This keeps the plan's rule that main only moves
    forward to GitHub's version; the cost is that your main, where the lead reads code, can fall behind. Other choice:
    forge joins its settings with GitHub's version in a merge of its own.
*   **(OD2)** The PR branch is the task's existing branch name. Other choice: a new name per upload.
*   **(OD3)** Outside-text tasks: "stop at a PR" (default) or "wait for my Ship it". Other choice: no setting.
*   **(OD5)** Forge looks at GitHub once a minute per project. Other choice: GitHub calling forge, which needs forge
    reachable from the internet.
*   **(OD6)** The secret search (an addition to the plan). Other choice: none.
*   **(OD7)** The PR text holds the task, its acceptance criteria (written by the lead agent), the checks and the
    verdict line; never the worker's or verifier's free text. Other choice: include the verifier's notes.
*   **(OD8)** Only your Release tab changes the setting; agents cannot, not even as a proposal card. Other choice: let
    the chief propose it.
*   **(OD9)** The base branch can be changed only while a project is at Local. Other choice: any time, with a new
    check.
*   **(OD10)** Forge never closes a PR; a cancelled task's PR stays open on GitHub for a person to close. Other
    choice: forge closes it.

--------------------------------------------------------------------------------

## Overview

The company plan ([forge-company.md](forge-company.md)) lets a verified change travel as far as its repository's
**ship policy** allows. Phase C2a builds the first level above "local": **pull request** (`pr`). It also moves the
merge point for such repositories: GitHub's base branch becomes the source of truth, forge builds on the GitHub
version it accepted, and this machine's main follows it forward when nothing would be lost. Phase C2b adds level `main`
(forge lands on GitHub's base itself after CI), and Phase C3 adds deploys.

### Forge in one paragraph

Forge is the owner's local tool for running teams of AI coding agents. A Rust app (`forge-app`, `app/`) serves a React
UI (`web/`). Each registered repository (a **project**) can have a **team**: a **lead** agent plans tasks on a board, a
**worker** builds each task in its own clone (`git clone --shared`, under `~/.forge/worktrees/`), a **verifier** agent
checks it and ends with `VERDICT: PASS|FAIL`, and then forge verifies the exact commit itself in a checkout of its own
(`~/.forge/merge/`, forge-control D9) and runs the **gate**. Today the last step, `Jobs::merge` in `app/src/jobs.rs`,
merges that commit into the main checkout's branch with `git merge --no-ff`. Every agent runs in the **fence** (a
sandbox) that hides the owner's credential folders (`~/.config/gh`, `~/.ssh`) and blocks `git push` in agent clones.

### Glossary

| Term | Meaning here |
|---|---|
| Ship level | `local` (today) or `pr` (this step). `main` comes in C2b. |
| Ship policy | The owner's per-repository settings: level, base branch, ask list, outside-text level. Stored in forge's own state, `~/.forge/app/ship/<name>.json` (company plan Q3 a). |
| Above local | A repository whose level is `pr` (anything above "local"). |
| GitHub base | The branch on GitHub that PRs target (`main` by default). Forge fetches it into `refs/forge/github-fetched/<base>` of the main checkout. |
| `followed` | The last fetched GitHub base forge accepted (§5), stored as the ref `refs/forge/github/<base>`: forge's trusted base above local. |
| Local main | The branch with the base's name in the owner's main checkout. The owner's; above local forge only fast-forwards it to `followed` when nothing is lost. |
| Verified commit | The commit the verifier passed and forge verified itself (D9); recorded as the job's `verified_sha`. |
| Release | Forge's new module `app/src/release.rs`: everything that talks to GitHub. |
| Ask list | Path patterns. A task whose change touches one waits for the owner's **Ship it** before any push. |
| Owner-owned files | Files only the owner may change: `OWNED_BY_OWNER` in `src/gate.ts` (`forge.json`, `.forge/checks/**`, linter configs and so on) plus the repository's `method.protect`. |
| Forge's own commit | A commit forge itself made in the owner's checkout: a settings save or proven setup fix (bar-and-plumbing), authored `forge <forge@localhost>`. |
| Outside text | Text forge did not write and the owner did not type (GitHub issues, research from routines). C1 marks tasks planned from it (`Task.outside`). |
| Release log | The per-repository record of release steps, each written `started` before it runs and `done` or `failed` after; a record only, never read for recovery. |
| Shipping held (`held`) | Pushing for a repository is stopped with a reason (GitHub rewritten, method loosened); finished tasks wait; only the owner's Release tab resumes it. Not the same as bar-and-plumbing's held *tasks* below. |
| Waiting notices | Notices that do not stop shipping: `waiting.github` (GitHub's newer commit is not accepted yet, with Accept) and `waiting.main` (local main could not move). Both can show at once. |
| Gate | Forge's merge check (`forge gate --merge`): the checks, the ratchet (debt only goes down), required verification and evidence, and no edits to owner-owned files. |
| Method | A project's owner-only quality rules in `forge.json`. Its switches `gate` (the gate runs), `requireVerification` (a task must pass verification) and `protectConfig` (agents cannot edit owner-owned files) must all be on above local. |
| Forge's own verification | Forge-control D9: forge checks the exact commit itself in `~/.forge/merge/` (`verify_and_gate`), after the verifier agent's PASS. D8: those checks read the owner's live settings from the main checkout's working tree (`FORGE_OWNER_ROOT`). |
| Auto-merge | The team's existing switch (Team settings, on by default). Off: every task that passes its checks waits in `Review` for the owner. |
| Task states | `Verifying` (verifier, Sparks, forge's own verification), `Merging` (forge's merge or ship step running), `Review` (waits for the owner: auto-merge off, or Ship it; or, with the new field `pr: Some(N)`, its PR is open on GitHub), `Done`, `Blocked`, `Cancelled`. |
| Sparks | Fresh reviewer agents that read a task's diff (`temper.rs`); the "review range" is the diff they read. |
| Main checks, held tasks | Bar-and-plumbing: forge runs a failing unit on main too; if main fails it as well, the task is *held* (waits for a setup fix) without spending a try. `known_red`: units main already fails that a setup-fix task owns. |
| Solo agent job | A one-off agent job the owner starts outside a team (kinds `agent`, `rule`); its Approve merges it. |
| Chief | C1's chief of staff, the owner's single agent over all projects. |
| Q2 a, Q3 a | Parent-plan decisions: the owner's `gh` login is forge's GitHub identity; the ship policy lives in forge's own state. |
| Pyre | Forge's design system (`web/src/pyre`). |
| Fake `gh` | `test/e2e/fake-gh.mjs`, a stand-in for GitHub's CLI used by unit and e2e tests. |
| Fake runtime | Scripted test agents (`test/e2e/fake-agent.mjs`, model `fake:<script>`): no model, no network. |
| Needs you | Forge's inbox page (`#/inbox`): decisions, stuck tasks and work waiting for the owner. |

## The Problem

1.  **Forge stops at a local merge.** `Jobs::merge` ends with `git merge --no-ff` into the main checkout. Pushing and
    PRs are manual, so the owner must be at the machine for any work to leave it.
2.  **If the owner pushes local main by hand, unreviewed history leaves with it.** Local main mixes verified task
    merges, forge's own settings commits and the owner's commits; there is no point where only verified work goes out.
3.  **Nothing reads GitHub back.** If a person merges or changes something on GitHub, forge does not notice; its
    worker clones start from local main, which may be behind.

## Goals

*   For a repository at level `pr`, every task that passes forge's own verification and gate is pushed as exactly
    that commit to its own branch on GitHub, and a PR is opened for it, without the owner (except tasks on the ask
    list, outside-text tasks set to wait, and every task when auto-merge is off).
*   GitHub's base is the source of truth above local: forge's trusted base is the last GitHub commit it accepted
    (`followed`); worker clones start from it, tasks are compared with it, tasks count as done when GitHub reports
    their PR merged, and local main is moved forward to it when that loses nothing.
*   Local main is never reset, rewound or rewritten, and the owner's commits are never lost.
*   Credentials stay in forge's own process; no agent or agent environment ever holds them.
*   A change that could run with GitHub's secrets (workflow files) or change forge's rules waits for the owner before
    any push.
*   Every release step runs once: before acting, each step checks whether GitHub already has its result.
*   Every repository stays at `local` until the owner raises it.
*   Proof without real GitHub: unit tests against a bare repository and a fake `gh`, e2e on the fake runtime, a video
    of the Release screen; a real run on the owner's sandbox repository is recorded separately.

## Non-Goals

*   Level `main`, CI rules, protected-branch checks and landing by fast-forward (Phase C2b).
*   Deploys, health checks and rollback (Phase C3).
*   Rebasing open PRs, closing PRs, approving PRs, or merging them. People or CI merge at level `pr`.
*   Forge's own settings commits reaching GitHub (OD1); the owner pushes them by hand if wanted.
*   Agent or chief access to the ship policy (OD8). The chief may still read task states through team reads.
*   Non-GitHub remotes (GitLab and others stay `local`).
*   Stopping a determined agent from leaking data over the network it already has; the secret search stops forge
    from publishing stored secrets by accident (Risks).

## Open Questions

None is open: each owner-only question below took the recommended option. Each is marked "Owner decision (taken by
default, reversible)" or "Owner decision: changes the approved company plan", and each names the option it beat.

*   **The base forge trusts above local** (not a question; the frame for the decisions below). Forge never builds on
    or compares with local main above local (§4). Its trusted base is `followed`: the last GitHub commit it fetched and
    accepted (§5), kept in the ref `refs/forge/github/<base>`. Local main belongs to the owner; forge only
    fast-forwards it to `followed`, and only when the owner's checkout loses nothing.
*   **OD1. Forge's own commits on local main above local.** *Owner decision (taken by default, reversible).* Since
    bar-and-plumbing, forge commits the settings the owner saves (`store::forge_write`) and the setup fixes it proved
    (`plumbing::apply`) into the owner's checkout. At level `pr` these commits are not on GitHub.
    - (a) **Fast-forward only, as the plan says** (chosen): they stay local and are never pushed; local main stops
      following until the owner pushes them. Forge's checks keep one source per file (§4, "one source per setting").
      Costs a local main, and a lead that reads it, which can fall behind GitHub; the Release tab shows how far.
    - (b) Carry them: move local main to a merge commit forge makes of local main and `followed`. Keeps local main
      current, but needs a merge built without a working tree, a rule to recognise forge's own commits, and changes
      the plan's "fast-forward only" rule. Listed under Future Improvements, to be built if the owner reports a stale
      lead more than once.
    - (c) Push each one as its own PR. Fails because a squash or rebase merge on GitHub creates a different commit, so
      local main still could not fast-forward.
    - (d) Stop committing forge's writes above local. Fails because bar-and-plumbing's setup-fix apply refuses to
      write `forge.json` while it has uncommitted changes, so setup fixes would stop applying.
*   **OD2. PR branch name.** *Owner decision (taken by default, reversible).* The task's existing clone branch,
    `forge/<6 digits>-<title slug>` (`plan_worktree`). Retries of a task keep the same clone and branch, so a later
    attempt is a normal (fast-forward) push. Other option: a new branch per push, which leaves a stale branch and PR
    per retry.
*   **OD3. Outside-text level.** *Owner decision (taken by default, reversible).* `outsideTextLevel`: `"pr"` (default:
    such tasks go at most to a PR, which at C2a is every task) or `"local"` (such tasks wait for the owner's Ship it
    before any push). C2b adds `"main"`. Other option: no setting until C2b, which leaves the plan's cap with no
    effect in C2a.
*   **OD4. Incoming owner-owned change.** *Owner decision: changes the approved company plan (taken by default,
    reversible).* Forge does not accept the GitHub commit (keeps working from the previous `followed`) and waits for
    the owner's Accept; it does not pause the repository (§5 step 4). Until Accept, merged PRs after that commit stay
    `Review` with an open-PR mark, so their dependents wait; the banner counts them. No matching against commits the
    owner already approved: that needs a per-file comparison across past PRs and saves one click. Other option: pause
    the repository, as the plan says.
*   **OD5. How often forge reads GitHub.** *Owner decision (taken by default, reversible).* Once a minute per
    repository (every 5 seconds in tests). Other option: GitHub webhooks, which need forge reachable from the internet.
*   **OD6. Secret search before a push.** *Owner decision (taken by default, reversible).* On, every commit's added
    lines and the PR text (§9); an addition to the plan. Other option: none, leaving only GitHub's own scanning, which
    private repositories do not get by default.
*   **OD7. PR text.** *Owner decision (taken by default, reversible).* Task id, title, description and acceptance
    criteria (written by the lead agent), the checks forge ran and their result, the verdict line, the "planned from
    outside text" source, and the task's address in forge; never the worker's or verifier's free text, which can quote
    files the verifier read (env files included). Other option: include the verifier's notes.
*   **OD8. Who changes the ship policy.** *Owner decision (taken by default, reversible).* Only the owner's Release tab.
    Other option: a proposal card from the chief, which C2a does not need.
*   **OD9. Base branch.** *Owner decision (taken by default, reversible).* Editable only at level `local`; at `pr` it
    shows read-only. Other option: editable any time, which needs a second raise check.
*   **OD10. Closing PRs.** *Owner decision (taken by default, reversible).* Forge never closes a PR. Other option:
    close the PR of a cancelled task, a GitHub write C2a does not need.
*   **OD11. Raising with local-only commits.** *Owner decision: changes the approved company plan (taken by default,
    reversible).* The plan refuses to raise while local main has commits GitHub lacks. Forge builds only on `followed`
    above local, and every push is checked for commits from the owner's refs (§3 step 6), so such commits never enter
    a PR. Chosen: the raise check lists them and lets the owner raise. Other option: refuse, as the plan says.
*   **OD12. Loosened method.** *Owner decision: changes the approved company plan (taken by default, reversible).*
    Hold shipping (§2) instead of the plan's drop to `local`, which would merge locally into a main that follows
    GitHub. Other option: the plan's drop.
*   **OD13. Run once by asking GitHub first.** *Owner decision: changes the approved company plan (taken by default,
    reversible).* Idempotent steps instead of a start-up reconcile of the log (§7); no backup ref on a GitHub rewrite
    (§5), because local main is never touched. Other option: the plan's reconcile, which would race the team's own
    restart rule (`recover`).
*   **OD14. Conflicting PRs.** *Owner decision: changes the approved company plan (taken by default, reversible).*
    The plan marks a conflicting PR on the Release screen, where the owner can send it back to its team. C2a shows
    conflicts only on GitHub: the owner (or anyone) closes the PR there, and forge sends the closed PR's task to the
    lead (§6). This needs no conflict polling and no send-back route. Other option: the plan's mark and button
    (one more `gh` field per look and a route).

## Critical User Journeys (CUJs)

### CUJ 1: The owner sets a project to Pull request

*   **Given**: Project `sandbox` is at Local; its `origin` is `git@github.com:owner/sandbox.git`; `gh` is signed in;
    local main equals GitHub's `main` plus two forge settings commits; one team task is being built.
*   **When**: On the Release tab the owner picks Level "Pull request".
*   **Then**: A dialog runs the raise check and shows "github.com/owner/sandbox, base main. Your main has 2 forge
    settings commits GitHub does not have; they stay on this machine. 1 task in progress started from your main and
    will go back to the lead to be rebuilt on GitHub's version." The owner confirms; the log shows "set to Pull
    request". Had the
    check failed, the dialog would list why ("gh is not signed in: run gh auth login") and offer only Close.

### CUJ 2: A task becomes a PR and lands when a person merges it

*   **Given**: `sandbox` is at `pr`; task T3 "Add hello.txt" has one dependent, T4.
*   **When**: T3's verifier passes; forge verifies commit `abc123` itself and the gate passes.
*   **Then**: Forge logs `push started`, pushes `abc123` to `forge/123456-add-hello-txt`, logs `push done`, logs `pr
    started`, opens PR #7, logs `pr done`. T3 shows "Pull request #7 open". T4 waits. The owner squash-merges #7 on
    GitHub. Within a minute forge fetches, sees GitHub's `main` moved forward with no change to owner-owned files,
    accepts it as `followed`, fast-forwards local main when that is safe, and sees #7 merged with head `abc123` and
    its merge commit inside `followed`: T3 is done, its clone is removed, T4 starts from the new `followed`.

### CUJ 3: A workflow change waits for Ship it

*   **Given**: `sandbox` is at `pr`; task T5 adds `.github/workflows/ci.yml`.
*   **When**: T5 passes the verifier.
*   **Then**: Before forge's own verification and before any push, forge finds that T5 touches
    `.github/workflows/ci.yml` (ask list). T5 goes to "waits for your Ship it: touches .github/workflows/ci.yml" and
    appears in Needs you. The owner opens the run, reads the diff, and presses **Ship it**. Forge verifies the commit
    itself, pushes it and opens the PR.

### CUJ 4: Someone changes forge's settings on GitHub

*   **Given**: `sandbox` is at `pr`. A collaborator merges a PR on GitHub that changes `.forge/checks/lint.sh`. Later,
    the owner merges forge's PR #8 (task T6).
*   **When**: Forge's next look at GitHub fetches the new `main`.
*   **Then**: Forge sees an owner-owned file changed. It does not accept that commit: new tasks keep starting from the
    old `followed`, local main does not move, and forge keeps opening PRs for finished tasks. Because #8's merge commit
    sits after the unaccepted commit, T6 stays "Pull request #8 merged on GitHub; counts once you accept GitHub's newer
    version" and its
    dependents wait. The Release tab shows "GitHub's main changed .forge/checks/lint.sh; 1 merged task waits for your
    Accept" with **Accept GitHub's version** and a link to the commit. After Accept, T6 is done.

### CUJ 5: History rewritten on GitHub

*   **Given**: `sandbox` is at `pr`; someone force-pushes GitHub's `main` to an older commit.
*   **When**: Forge fetches.
*   **Then**: GitHub's `main` no longer contains `followed`. Forge does not accept it and holds shipping: a PR built on
    commits GitHub dropped would bring them back. The team keeps working; finished tasks wait at the ship step without
    spending tries. The Release tab says what happened. Local main and `followed` are not touched, so nothing needs a
    backup (OD13).

### CUJ 6: Forge crashes between the push and the PR

*   **Given**: The log's last step for T3 is `pr started`; forge restarted.
*   **When**: The team loop's existing restart rule (`recover`: Merging back to Verifying) drives T3 to the ship step
    again.
*   **Then**: Every ship step asks GitHub first. The branch is already at T3's commit, so no push. GitHub has an open
    PR from that branch (#7), so forge adopts it instead of opening a second one and logs `pr adopted`. T3 shows "Pull
    request #7 open". The log shows the old `pr started` as "interrupted".

## Technical Plan (Architecture)

```text
 Team loop (team.rs)                                         Release (release.rs, forge's own process)
   verifier PASS ─► checks_passed ─► Work::Merge                ├─ ship policy + state + log: ~/.forge/app/ship/<name>.json
                                       │                        ├─ raise check (never-ship, method, origin, gh, base)
                                       ▼                        ├─ ship(job, sha): ask list ─► foreign-commit check ─►
 Jobs::merge (jobs.rs) ── level local ─► git merge --no-ff        │   secret search ─► verify_and_gate (D9) ─► push if needed
                       └─ level pr ────► release::ship ──────────┤   ─► PR if none ─► "opened pull request #N"
                                                                ├─ tick (every 60 s, background):
 Above local, forge's trusted base is `followed`                 │    fetch ─► accept as followed (or wait / hold) ─►
 (refs/forge/github/<base>): clones start from it, every         │    fast-forward local main if safe ─► ask each open PR
 comparison (gate, tier, review range, main checks) uses it      │    (merged inside followed ─► task done)
 Agents in fences: no gh login, pushes blocked (existing)        └─ credentials: owner's gh login, only here
```

### 1. The ship state (`release.rs`)

One file per repository, `~/.forge/app/ship/<name>.json`, named like the team file (`team::file_for`). Agents cannot
read it: the fence hides `~/.forge`. Forge-control's tool server gives agents no route to it.

```text
ShipFile {
  policy: Ship { level: "local" | "pr", base: "main", ask: [glob], outsideTextLevel: "pr" | "local" },
  held: string?,                                 // shipping stopped, with the reason (GitHub rewritten, method loosened)
  waiting: { github: string?, main: string? },   // notices, not blocking: unaccepted GitHub commit; local main stuck
  prs: [Pr { number, url, branch, sha, job, task, state: "open" | "merged_on_github" | "merged" | "closed",
             merged_head?, opened }],
  log: [Step { at, kind, job?, task?, sha?, branch?, number?, status: "started" | "done" | "failed", note }]
}
```

*   **One writer at a time.** Every write to the file goes through `with_ship(repo, f)`: a per-repository mutex held
    for the read-modify-write only (never during network or verification), and an atomic write (temp file, then
    rename). The same mutex guards moving `refs/forge/github/<base>` (Accept, follow), so `followed` and the file never
    change under each other. `ship` reads `followed` once, under the mutex, at its start, and uses that sha
    throughout.
*   **`followed` lives in git only**: the ref `refs/forge/github/<base>` in the main checkout, moved with `git
    update-ref` (atomic). Fetched, not yet accepted commits land in `refs/forge/github-fetched/<base>`.
*   No file means level `local` with defaults. The default ask list is `[".github/**", "**/auth/**",
    "**/migrations/**"]`; owner-owned files and `method.protect` always ask, whatever the list says.
*   `log` keeps the last 300 steps; `prs` keeps every open PR and the last 100 closed or merged ones. The log is an
    audit record: a `started` step with no end after a restart shows as "interrupted"; recovery never reads it (§7).
*   **A file forge cannot read stops shipping; it never falls back to local merges.** Merges for that repository wait
    with "the ship state cannot be read: fix or move ~/.forge/app/ship/<name>.json", and the file is never
    overwritten.
*   Unknown policy keys are refused when the owner saves (C2b will add `ci`; C3 adds `deploys`).

### 2. Setting a project to Pull request (raising the level)

Setting a project to `pr` (or changing the base while local, then raising) runs the **raise check**; the owner's PUT
is refused with its reasons unless it passes. In order:

1.  The never-ship list is not empty (C1's `never_ship_empty`), and the repository is not on it (C1's
    `company::never_ship`: by path, the main repository of a linked worktree, and every remote URL).
2.  The owner's live method (`store::method(root)`, from `forge.json` in the main checkout) has `gate`,
    `requireVerification` and `protectConfig` on; a missing or unreadable `forge.json` is refused with "forge.json
    cannot be read: run forge init or fix it".
3.  `origin` exists and C1's `company::github_slug` gives `owner/name`. A non-GitHub remote is refused. No `origin` at
    all offers creation (below).
4.  `gh auth status` succeeds.
5.  Forge fetches the base from GitHub into `refs/forge/github-fetched/<base>`; the branch must exist.

Not refusals, shown in the dialog:

*   The commits local main has that GitHub's base lacks (OD11; up to 10 shown, forge's own settings commits counted
    apart). They stay local; forge never builds on them, and §3 step 6 refuses any push that carries them.
*   Team tasks in progress: they started from local main. When local main has commits `followed` lacks, those tasks
    carry them (bringing a branch up to date merges the base in, never removes commits), so §3 step 6 sends each back
    to the lead to be rebuilt; the dialog says "N tasks in progress will be rebuilt by the lead". When local main has
    none, they ship normally.
*   **Secrets reachable from forge's branches** (accepted risk): the dialog always warns "If GitHub's checks run on
    forge's branches with secret values, a task can change the code they run. Keep secrets in protected environments
    or exclude `forge/**` from such checks." (A file scan would miss reusable workflows and inherited secrets, so the
    warning is shown every time.)

**No GitHub repository yet.** When `origin` is missing, the check returns "create": the dialog says "Creates the
private repository <login>/<folder> with your gh login and uploads all of main (N commits, including M forge settings
commits)". On confirm, each step checks before acting, so pressing again after a failure continues where it stopped:

1.  `gh api user --jq .login` gives `<login>`; `gh repo view <login>/<folder> --json isPrivate,isEmpty`. Missing: `gh
    repo create <folder>
    --private`. Present: it must be private, and either empty or with the base branch missing or an ancestor of local
    main; otherwise refuse, naming the repository ("github.com/<login>/<folder> already exists and is not this
    project's: rename the folder or add its address as origin yourself").
2.  Read `origin`; add `https://github.com/<login>/<folder>.git` only if it is unset.
3.  Push `refs/heads/<base>:refs/heads/<base>`: a normal push, which GitHub refuses unless it adds to what is there.

A failure returns to the dialog with the reason. On success the policy is saved, `refs/forge/github/<base>` is set to
the fetched commit, and the log gets "set to Pull request".

**Setting it back to Local** is always allowed. Forge then builds and merges locally again, as today, and keeps
fetching, accepting (§5 steps 1 to 4) and asking about its open PRs until none is open, so no task with an open PR is
stranded; it no longer moves local main (§5 step 5) or pushes.

**The method must stay on.** Before each ship, Release reads the live method again. If any of the three switches is
off, shipping is held ("the method was loosened: gate off. Turn it back on, or set the project to Local"); the task
waits at the ship step. Forge never changes the ship level itself (OD8) and never falls back to a local merge.

### 3. Shipping a task (the merge point moves)

`Jobs::merge_known_red` keeps its first checks (setup-fix runs never merge, nothing still works in the clone, not
already merged, Stop everything, the clone is committed, the fetched HEAD equals `verified_sha`). Right after the
`verified_sha` check, before its local-main checks (`merged_into_head`, `rev-list HEAD..sha`) and before
`checkout_busy`, a repository above local hands over to `release::ship`. None of those local checks runs above local:
a push does not touch the owner's checkout.

`release::ship(jobs, job, sha, owner, force, known_red)`:

1.  `force` (Merge anyway as the owner) is refused: "Above local, forge pushes only verified work; push it yourself
    or set the project to Local."
2.  `held` set: return a `MERGE_WAIT` error with the reason (the task waits, no try spent).
3.  `prs` already has an open PR for this job at this sha: return the same "opened pull request" message.
4.  Never-ship check again (a list edited since the raise), and the method check (§2).
5.  **Ask before push** (before forge's own verification). Forge lists the files the commit changes against
    `followed` that match the ask list, owner-owned files or `method.protect` (`temper::touches`, §9). If any match,
    or the task is planned from outside text and `outsideTextLevel` is `local`, and the owner did not start this merge
    (`owner` false), it returns an `ASK_WAIT` error naming the files. If listing fails, it asks too. Asking before
    verification means the owner is asked once and verification runs once, after the Ship it.
6.  **No commit from this machine's other refs.** The commits the push would add are `git rev-list <sha>
    ^<followed>`. If any of them is also reachable from a branch or tag of the main checkout (`git rev-list --branches
    --tags ^<followed>`; a task in its own clone has no branch there, only its fetched ref under `refs/forge/`), the
    push would publish the
    owner's local commits or forge's settings commits (a worker can `git fetch origin` from its clone, whose `origin`
    is the owner's checkout). Refuse; the task becomes stuck for the lead: "this change carries commits from this
    machine's main that GitHub lacks (…); rebuild it on GitHub's version".
7.  **Secret search** (§9). A match returns a gate refusal (`jobs::Refused`, one other problem): the task goes back to
    its worker with "your change contains the value of the key STRIPE_KEY from .env; remove it from every commit".
8.  `verify_and_gate` (D9), with the base set to `followed` (§4).
9.  **Push, only if needed**: read the branch on GitHub (`git ls-remote`). At `sha`: skip. Otherwise log `push
    started`, push `<sha>:refs/heads/<branch>` (§8), log `push done`. If GitHub refuses (the branch holds other
    commits), log `push failed` and return an error the team turns into a stuck task for the lead: "GitHub already has
    the branch <branch> with other commits; forge never force-pushes".
10. **PR, only if needed**: ask GitHub for an open PR from the branch (`gh pr list --head <branch> --state open`).
    Found: adopt it and log `pr adopted`. Otherwise log `pr started`, run `gh pr create --repo owner/name --head
    <branch> --base <base> --title "<title> (forge T3)" --body-file -` with the body of OD7 on standard input, log `pr
    done`. Record it in `prs` and set the job's review to `pr #<n>`.
11. Return "opened pull request #N: <url>".

`ship` runs under the merge lock `Jobs::merge` already holds, so one repository ships one task at a time.

**What the team does with the result** (`team.rs` `merge`):

| Result | Task |
|---|---|
| `opened pull request #<n>: <url>` | status `Review` with the new field `pr: Some(n)` (an open PR; not counted in Needs you); note `Pull request #<n> open`; event |
| `ASK_WAIT: …` | status `Review`, `pr: None` (the existing "waits for the owner" state, counted in Needs you); note "Touches X: waits for your Ship it"; event once |
| `LEAD_STUCK: …` (step 6, or GitHub refused the push) | stuck for the lead (existing `stuck_for_lead`) |
| `MERGE_WAIT: …` (held, never-ship, method loosened, GitHub unreachable, any `git` or `gh` failure such as auth, a timeout or `pr create` failing) | waits, no try spent, as today |
| `Refused` (secret search only) | back to the worker, one try, as today |

Only the secret search spends a try: every other Release failure is about GitHub or the owner's settings, not the
worker's code.

**Solo agent jobs** (an owner's one-off job in a clone, no team) reach `ship` through the same Approve. The PR title is
`<job title> (forge)`, the body names the job and forge's verification, the PR entry has no task, the outside-text rule
does not apply (no task carries the mark), and the secret search uses the team's keys when a team exists. When the PR
lands or closes, only the job's review changes.

An open PR is the existing `Review` status plus `Task.pr`, not a new status: an older forge binary loads the team file
(it ignores the unknown field) and shows the task as waiting for review. The owner's **Ship it** is the existing
Approve on the run page (renamed "Ship it" above local); it calls `Jobs::merge` with `owner: true`, which passes step
5. The team's `Review` step maps a job review starting with `pr #` to `pr: Some(N)`, as it maps `merged` to `Done`
today. With auto-merge off, every task already goes to `Review` first, so every push waits for Ship it.

**Other ways into main above local.** Force-merge is refused (step 1). Solo agent jobs with a clone go through the
same `Jobs::merge`, so Approve opens a PR. Starting a writing job in place (App setting `isolation: inplace`) is
refused for a repository above local ("this project ships by pull request; in-place agents would write to main").
Forge's own settings commits stay on local main (OD1).

### 4. One base above local: `followed`

Above local, forge never builds on or compares with local main. Every place that today reads the main checkout's
branch or `HEAD` as "main" reads `refs/forge/github/<base>` instead (`release::trusted_base(repo, local)` returns it
above local and the local name otherwise; a missing ref or an unreadable ship file is an error, never a silent fall
back to local main):

*   **Where work starts:** `plan_worktree` starts the clone at `followed` and sets `base_branch` to the policy's base.
*   **Bringing a branch up to date:** `refresh_base` fetches into the clone from `followed` and pins from it.
*   **Forge's own check:** `in_checkout`'s `FORGE_BASE` is `merge-base <base ref> <sha>` instead of `merge-base HEAD
    <sha>`.
*   **Review tier and the Sparks' review range:** `temper::tier` and the range in `step_round` use `<base ref>...<sha>`.
*   **Main checks (bar-and-plumbing):** `plumbing::key` and `plumbing::cli_runner` take `main` from the base ref, so
    main checks and "fails on main too" decisions run on `followed`.
*   **A clone's `origin`:** a worker's clone has the owner's checkout as `origin`. Above local, forge sets the clone's
    `refs/remotes/origin/<base>` to `followed` when it creates the clone, and the retry and conflict instructions to
    workers say `git merge <base>` without `git fetch origin` (which would bring local main in). §3 step 6 still
    catches a worker that fetches anyway.

**One source per setting.** Forge's checks read some owner-owned files from the owner's working tree and the rest
from the commit being checked, so above local each file must have exactly one source:

| Files | Source above local | Owner changes them |
|---|---|---|
| `forge.json` fields that `withOwnerSettings` overlays (checks, verifiers, method, dev, browser, retries) and `features.json` | the main checkout's working tree (`FORGE_OWNER_ROOT`, D8) | on forge's screens, as today (take effect at once; commits stay local, OD1) |
| every other owner-owned file (`.forge/checks/**`, linter configs such as `.oxlintrc.json`, `.claude/settings.json`, `.forge/baseline.json`, `method.protect` paths) | `followed` (GitHub) | on GitHub; forge's actions that write them (the rule and gate switches, presets, `forge init` jobs) refuse above local: "this project ships by pull request: change it on GitHub, or set the project back to Local" |

A check in the owner's `forge.json` that runs a script missing from `followed` fails on main too: forge's main check
(on `followed`, item 3b) fails the same unit, so the task is held without spending a try (bar-and-plumbing), and the
setup task names the missing script.

**What Accept changes.** Accept (§5) makes GitHub's version the source for the second row at once. The first row
follows only when local main fast-forwards (§5 step 5): then the working tree's `forge.json` and `features.json`
become GitHub's too. When local main cannot fast-forward (it holds forge's settings commits, OD1, or the owner's), the
Accept dialog says so before the owner confirms: "your main has N commits GitHub lacks, so GitHub's forge.json will
not reach your main: forge keeps your forge.json and features.json, and uses GitHub's check scripts and linter
configs". Accept is never refused for that. If the mix breaks a check (a check in the owner's `forge.json` names a
script GitHub renamed), it fails on main too, so tasks are held without spending tries, as described above.

### 5. Following GitHub

Every look (§7) runs `follow` for a repository at `pr` or with open PRs. Steps 1 to 4 take the per-repository mutex
of §1 for their ref and file updates only; step 5 also takes the checkout lock. Neither waits for the merge lock, so a
ship that runs for minutes never delays a look.

1.  Fetch the base into `refs/forge/github-fetched/<base>`.
2.  Equal to `followed`: go to step 5.
3.  **Rewritten history.** `followed` is not an ancestor of the fetched commit: hold ("GitHub's <base> was rewritten:
    it no longer contains <short sha>. Fix GitHub's branch, then Resume; if the rewrite was intended, set the project
    to Local and back to Pull request, which accepts GitHub's branch as it is now"). Nothing else changes; the team
    keeps working and finished tasks wait at the ship step.
4.  **Owner-owned change.** Forge lists owner-owned files changed between `followed` and the fetched commit
    (`temper::touches`, owner-owned only). Any: do not accept; set `waiting.github` ("GitHub's <base> changed
    forge.json, .forge/checks/lint.sh: forge keeps working from <short followed> until you accept"); forge keeps opening
    PRs from the old base, but PRs merged after that commit do not count as done (§6), so
    their dependents wait. This check matters because some owner-owned files are read from the task's checkout, not
    the owner's (§4, "one source per setting"). None: accept: `update-ref refs/forge/github/<base>` to the fetched
    commit; log "followed <short sha>".
5.  **Move local main, only forward and only when nothing is lost** (the parent plan's rule; OD1). Only at level `pr`.
    If local main is an ancestor of `followed` and behind it:
    - **Ignored-file clash check first** (the one `Jobs::merge` already does): if `followed` adds a file at a path
      where the owner's checkout has a git-ignored file (a local database, `.env.local`), nothing moves and
      `waiting.main` names it.
    - When the branch is checked out in no worktree (`git worktree list --porcelain`): `git update-ref
      refs/heads/<base> <followed> <old local main>`.
    - When it is checked out in the main checkout with no git operation in progress and no tracked changes: `git
      merge --ff-only <followed>` (hooks off) under the checkout lock.
    - Otherwise nothing moves and `waiting.main` says why ("your checkout of main has uncommitted changes").

    If local main has commits `followed` lacks (forge's own settings commits or the owner's), nothing moves and
    `waiting.main` says "your main has N commits GitHub lacks (…); forge leaves it alone. Upload them, and forge
    follows again". Shipping is not affected.

Nothing in Release runs `reset`, `rebase`, `push --force` or a `+` refspec on any ref but forge's own
`refs/forge/github-fetched/*`.

**Resume and Accept.** **Resume shipping** clears `held` and runs a look at once; if the cause is still there, it holds
again. **Accept GitHub's version** (shown with `waiting.github`) takes the per-repository mutex (like `follow`; never
the merge lock), checks that the fetched commit still contains `followed`, accepts it, and runs step 5 at once. The
dialog first states what Accept changes (§4, "What Accept changes").

### 6. Task states with open PRs

Each look asks GitHub about every open PR in `prs`, one call each (`gh pr view <n> --repo owner/name --json
state,headRefOid,mergeCommit,url`), so no open PR is ever missed. This runs for every ship file with open PRs,
whatever the current level.

*   **`MERGED`**, once `followed` contains the PR's merge commit (`git merge-base --is-ancestor`): until then (for
    example while an owner-owned change on GitHub waits for Accept, §5 step 4) the task keeps `pr: Some(N)` with the
    note `Pull request #<n> merged on GitHub; counts once you accept GitHub's newer version`, and its entry has state
    `merged_on_github`, so its dependents never start from a base without it. The GET route counts these entries for the
    banner ("N merged tasks wait"); the stored `waiting.github` sentence holds no number. Then: the entry becomes
    `merged` with `merged_head`; the job's review becomes "landed on GitHub (#N)" (not starting with "merged", so
    today's "merged by the owner" branches never take it); forge removes the task's clone and its task ref (the existing
    `remove_worktree` and `drop_task_ref`); the
    task becomes `Done`, `merged_since_lead` grows by one (the lead plans with landed tasks), and an event says "T3
    landed: pull request #7 merged on GitHub". If `headRefOid` is not the verified sha, the event and the log add
    "changed on GitHub after forge verified it (head <short>)".
*   **`CLOSED`** (closed without merging): the entry becomes `closed`; the task becomes stuck for the lead ("pull
    request #7 was closed on GitHub without merging"), who replaces it, cancels it, or leaves it for the owner.
*   **`OPEN`**: nothing.
*   A task that was cancelled meanwhile stays cancelled; only the entry and the log change.

Tasks with `pr: Some(N)` are not `Done`, so tasks depending on them wait (existing `waits_for`). They count as work
in progress for the team's idle test and the health check (`doctor`): a board whose only open work is a PR does not
call the lead, does not count "nothing new to plan" (which pauses the team after two), and is not reported as a
deadlock.
`recover()` leaves them alone. Their clones stay (`clean_worktrees` removes only clones of done or cancelled tasks).
Needs you and the repository list's `review` count exclude them.

### 7. The look at GitHub, and running each step once

`release::tick(&jobs)` is called from the team loop (`spawn_loop`, every 4 seconds). For each repository with a ship
file at `pr` or with open PRs, at most once a minute (5 seconds when `FORGE_TEST_RUNTIME=1`) and never twice at once,
it starts a blocking task that runs `follow` and the PR questions (§5, §6).

**Each step takes effect at most once, because it asks GitHub first.** The push skips a branch already at the commit;
the PR step adopts an open PR from the branch; repository creation checks `gh repo view` and `origin` first; `follow`
and the PR questions read, then act, and are safe to rerun. The team's existing restart rule (`recover`) drives an
interrupted task to the ship step again; an interrupted owner Ship it is pressed again. There is no separate start-up
reconcile and no state that recovery reads from the log, so the two can never disagree. The company plan's "a step
whose outcome forge cannot know becomes an owner decision" holds in one remaining case: GitHub cannot be reached; the
task then waits (`MERGE_WAIT`) and retries, never assuming success.

### 8. Credentials and git hygiene

*   **Only forge's process talks to GitHub.** Release runs `git` and `gh` with forge's own environment (the owner's
    `gh` login in `~/.config/gh`, Q2 a), in the main checkout, never through the fence, `git_task`, `forge_cli` or any
    agent job. Agents already cannot reach the login: the fence hides `~/.config/gh` and `~/.ssh` (`sandbox.rs`),
    agent environments are built from a fixed list (`agent_env_for`; forge's own variables such as `GH_TOKEN` are
    dropped, test `merge_verification_gets_none_of_forges_secrets`, e2e `verify-origin.e2e.ts`), and pushes from agent
    clones are blocked (`agents_cannot_push_but_can_fetch`).
*   **Rules for every Release git command** (exact options in Phase 1 item 1): no hook runs; nothing the repository's
    config names runs; the only credential is `gh`'s helper (the owner's login, even when `origin` is an SSH address);
    only HTTPS; a slow connection times out instead of hanging; never a terminal prompt. The URL is always
    `https://github.com/<owner>/<name>.git`, built from the slug, never the raw `origin`.
*   **Push only the verified commit, never force.** The only push refspecs Release writes are `<sha>:refs/heads/<forge
    branch>` (a task) and `refs/heads/<base>:refs/heads/<base>` (only while creating a repository, §2). No `--force`,
    no `--force-with-lease`, no `+`, no `--mirror`, no `--delete`. A unit test reads every argument list Release
    builds.
*   **Test stand-in.** With `FORGE_TEST_RUNTIME=1` only: `FORGE_TEST_GH` names the `gh` program (the fake), and
    `FORGE_TEST_GITHUB` names a folder that Release maps `https://github.com/` onto with git's `url.<folder>/.insteadOf`
    (and allows the file protocol), so `https://github.com/forge-e2e/sandbox.git` means the bare repository
    `<folder>/forge-e2e/sandbox.git`. The production code path is otherwise the same. Unit tests pass these through a
    `Github { gh, root, poll_secs }` value, never through the process environment.

### 9. The ask list, the outside-text level and the secret search

*   **Matcher.** The company plan names forge's review-tier classifier as the matcher. `src/review-tier.ts` gains a
    pure `touches(paths, protect, extra, ownedOnly)` and the CLI form `forge review-tier --touches <base> <head>
    [--owned-only] [glob…]`, which prints a JSON array of changed paths (three-dot diff, like `reviewTier`) matching
    `OWNED_BY_OWNER`, the main checkout's `method.protect`, and the given globs (`--owned-only`: only the first two).
    `temper::touches(repo, base, head, owned_only, extra)` calls it the way `temper::tier` calls the tier, and returns
    an error when the CLI fails; callers treat an error as "it touches something" (ask, or do not accept).
*   **Outside text.** C1's `Task.outside` marks the task. Release finds the task by its worker job (`team::load`,
    read-only). With `outsideTextLevel: "local"`, such a task needs Ship it (§3 step 5). With `"pr"`, nothing more is
    needed at C2a, because `pr` is the highest level.
*   **Secret search** (an addition beyond the parent plan's C2a list; it catches accidents and is not a security
    boundary). The values to search for are the keys the team asked for in the Keys panel (`team.keys`: file and
    name; values read from those git-ignored env files in the main checkout, the way `keys::is_set` reads them), when
    at least 8 characters long. Forge searches the added lines of every commit the push uploads (`git log -p
    --format= <followed>..<sha>`, so a key added and later removed is still caught) and the PR title and body. A match
    names the key and the file, never the value.

### 10. Screens

All from existing Pyre parts (`Card`, `SettingRow`/`useSaveQueue`, `Select`, `Input`, `Textarea`, `Dialog`, `Button`,
`Banner`, `List`/`ListRow`, `Table`/`Tr`/`Td`, `Badge`, `EmptyState`, `Tabs`, `TaskCard`).

*   **Release tab** (`#/r/<id>/release`, between Automations and Settings):
    - A flush `Card` "Ship policy" with `SettingRow`s: Level (`Select`: "Local: nothing leaves this machine" / "Pull
      request: push verified work and open a pull request"); Base branch (`Input`, read-only above local); Ask before
      pushing (`Textarea`, one pattern per line, with the help text "Forge's settings files and protected paths always
      ask"); Tasks planned from outside text (`Select`: "Stop at a pull request" / "Wait for my Ship it").
    - Choosing "Pull request" opens a `Dialog` with the raise check's result: on success the GitHub repository, the
      base, the local-only commits, the tasks in progress and the secrets warning (§2), and the dialog's primary
      button "Ship by pull request"; on failure the reasons and only "Close"; with no repository, "Create
      <login>/<name> and ship by pull request".
    - When `held`: a `Banner` (danger) with the reason and **Resume shipping**.
    - When `waiting.github`: a `Banner` (info) with the changed files, a link to the commit, the number of merged
      tasks waiting, and **Accept GitHub's version**, which opens a `Dialog` with what Accept changes.
    - When `waiting.main`: one `Banner` (info) line with the reason ("your main has N commits GitHub lacks", "your
      checkout has uncommitted changes", "a file GitHub adds clashes with your ignored file X"), no button.
    - `Card` "Open pull requests": a `ListRow` per open PR (task id and title, "#7", opened time, link to GitHub).
    - `Card` "Release log": a `Table` of the last 50 steps (time, step, task, short sha, status, note).
    - The screen's one lit button is the dialog's primary or a banner's action; the tab itself has none.
*   **Team board:** a `Review` task with `pr` sits in the "Checking" column with glyph `waiting`, tag "PR #7" and note
    `Pull request #<n> open` (the server's note); its detail panel links the PR. A `Review` task with an ask note shows
    the note
    instead of "Passed: waits for your review".
*   **Run page:** the Approve button reads "Ship it" for a repository above local.
*   **Department page (C1):** Release's description becomes "Ships each project by its ship policy (Release tab)".

### 11. Safety summary

| Rule | Where it is enforced |
|---|---|
| Agents never push or hold a login | fence and env (existing tests); Release never runs in a job |
| Only the verified commit is pushed | team tasks: `ship` pushes `sha` after `verified_sha == sha` and `verify_and_gate`; solo jobs and old-style worktrees (no `verified_sha`): `verify_and_gate` on the exact `sha` |
| No local-only commit is published | §3 step 6: commits the push adds must not be reachable from the owner's branches or tags |
| Never force, never push the base (except while creating a repository) | fixed refspecs; argument test |
| Never reset or rewind local main | `follow` only fast-forwards it to `followed`, and only when clean and clash-free; forge never builds on it above local |
| GitHub content gains no authority unseen | owner-owned changes on GitHub are not accepted as `followed` until the owner accepts, after a dialog that says which settings will then come from where |
| Shipping never falls back to local merges | an unreadable ship file and a loosened method both hold (§1, §2); forge never changes the level itself |
| Workflow and rule changes wait for the owner before a push | ask list + owner-owned files, before forge's own verification |
| Outside-text cap | `outsideTextLevel` |
| Ship policy only from the owner | owner-only routes refuse agent callers; tool server allowlist has no route |
| Never-ship list | raise check and every ship |
| Stored secrets are not published by accident | secret search of every pushed commit and the PR text |

## Alternatives Considered

### Alternative A: Push local main after each local merge

*   **Pros**: Smallest change: keep today's merge, add one push.
*   **Cons**: Pushes forge's settings commits and anything the owner committed, unverified; GitHub would no longer be
    the source of truth; a squash merge elsewhere breaks it.
*   **Reason for rejection**: Breaks "push only the verified commit" (company plan Alternative B).

### Alternative B: Agents open PRs themselves

*   **Pros**: No release code.
*   **Cons**: Every agent needs a GitHub credential; the pushed commit could differ from the verified one.
*   **Reason for rejection**: Breaks "agents never push" and D9 (company plan Alternative A).

### Alternative C: Reset local main to GitHub's base when they differ

*   **Pros**: Local main would always equal GitHub exactly.
*   **Cons**: Loses forge's settings commits and any commit the owner made.
*   **Reason for rejection**: The company plan forbids resetting local main; forge builds on `followed` instead, so
    local main does not need to equal GitHub.

### Alternative D: Ask before push through a new classifier in Rust

*   **Pros**: No CLI call.
*   **Cons**: A second glob matcher and a second copy of the owner-owned list, which drift.
*   **Reason for rejection**: The company plan names review-tier as the matcher; one list, one matcher.

### Alternative E: Webhooks instead of polling GitHub

*   **Pros**: Instant.
*   **Cons**: Needs a public address or a relay; forge runs on a private machine.
*   **Reason for rejection**: A once-a-minute poll of open PRs is cheap and needs nothing exposed.

### Alternative F: A new "Ship it" decision type in Needs you

*   **Pros**: A dedicated card.
*   **Cons**: New state, routes and UI for what the `Review` state and Approve already do.
*   **Reason for rejection**: Reuse; the note says why it waits.

## Risks and Mitigations

The ratings are the author's estimates.

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| A workflow change runs with GitHub's secrets | Medium / high | Ask list before any push; owner-owned files always ask; listing errors ask |
| A task changes code an existing workflow runs (test script, build file), which GitHub runs with secrets | Medium / high | Accepted risk, stated in the owner summary; the raise check warns when `push` or `pull_request` workflows use `secrets.`; the owner keeps secrets in protected environments or excludes `forge/**` |
| A worker pulls the owner's local commits into its change | Medium / high | §3 step 6 refuses any push carrying commits reachable from the owner's branches or tags |
| An agent puts a stored secret into code that gets pushed | Low / high | Secret search of every pushed commit's added lines and the PR text; agents get no login; accepted gap: a value the Keys panel does not know, or a determined agent using its network |
| Forge loses the owner's commits | Low / high | Local main only moves forward and only when nothing is lost; with the owner's commits on it, forge stops moving it; forge builds on `followed`, not local main |
| Someone changes forge's rules through GitHub | Low / high | Owner-owned incoming changes are not accepted until the owner accepts; gate reads the main checkout (D8) |
| A crash repeats or skips a push or PR | Low / medium | Each step checks GitHub before acting; the team's restart rule drives the task again |
| A corrupted ship file makes forge merge locally | Low / high | Unreadable file stops merges for that repository |
| Many PRs open at once conflict with each other on GitHub | Medium / low | Shown on GitHub only (OD14); people resolve or close them; closed PRs go to the lead; rebasing PRs is C2b+ |
| The GitHub ref is a minute old, so a PR is one commit behind | Medium / low | GitHub merges it anyway when no conflict; a conflict shows on GitHub |
| Polling cost | Certain / low | One `gh pr view` per open PR per minute (GitHub's REST limit is 5,000 calls an hour for the owner's account) plus one `git fetch`, which that limit does not count |
| A GitHub settings change waits for Accept, and the project stops landing work meanwhile | Medium / medium | The banner names the change and counts the merged tasks waiting; Accept is one click |
| A file GitHub adds overwrites the owner's ignored file in their checkout | Low / high | The ignored-file clash check before every fast-forward (§5 step 5) |
| Two writers lose an update to the ship file | Low / medium | One per-repository mutex and atomic writes (§1) |
| Someone adds commits to forge's PR branch before merging | Low / medium | The poll compares the merged head with the verified sha and says so in the event and log |
| The lead plans from a stale local main (OD1) | Medium / low | The Release tab shows it; the board shows landed tasks; the owner pushes forge's settings commits |
| The owner's settings never reach GitHub | Certain / low | Shown on the Release tab; the owner pushes them by hand (OD1) |

## Non-Functional Requirements

*   **Security:** credentials only in forge's process; fixed push refspecs; hooks off; the ask list before any push;
    secret search; owner-only policy.
*   **Reliability:** each step checks GitHub before acting and is logged; one ship at a time per repository (merge
    lock); ship-file writes under one per-repository mutex; a look never waits for the merge lock.
*   **Performance:** a look costs one fetch and one call per open PR, once a minute, in a background task; nothing in
    the 4-second team step waits for the network.
*   **Compatibility:** repositories at `local` behave exactly as today; before this change no ship file exists, so
    every repository starts at `local`. An open PR is `Review` plus the new `Task.pr` field, which an older binary
    ignores, so old binaries still load every team file. Rollback to the previous binary: set every project back to
    Local first, and merge or close its open PRs on GitHub (an older binary would show their tasks as waiting for
    review, and its Approve would merge locally).

### Additional Resources

*   [forge-company.md](forge-company.md) §3 "Release and operations" and Phase C2a.
*   [forge-company-c1.md](forge-company-c1.md): never-ship list, `github_slug`, `Task.outside`.
*   [bar-and-plumbing.md](bar-and-plumbing.md): forge's own commits, setup fixes.
*   [forge-control.md](forge-control.md): D8, D9, the fence.

### Future Improvements

*   OD1 (b): carry forge's settings commits forward with a merge of its own, if a stale local main and lead prove a
    problem (the owner reports it more than once).
*   Rebasing open PRs on GitHub's newer base (C2b or later).
*   A proposal route so the chief can suggest a ship policy.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Three phases, each ending with a checkpoint. Heavy commands (cargo, e2e) run one at a time on this machine (15 GB;
CLAUDE.md "one heavy job at a time"). Forge's own gate and checks are never run on forge. How this plan uses C1,
bar-and-plumbing and dev-services as built is under "Working beside C1 and bar-and-plumbing".

### Exact strings

One list, so code, UI and tests agree:

| Name | Text |
|---|---|
| `release::PR_OPEN` (prefix of ship's success) | `opened pull request #<n>: <url>` |
| `release::ASK_WAIT` (prefix of the ask refusal; also the task's note) | `waits for your Ship it: touches <file>, <file>` |
| `release::LEAD_STUCK` (prefix of refusals that make a task stuck for the lead) | `goes back to the lead: <reason>` |
| Task note, PR open | `Pull request #<n> open` |
| Task note, merged but not yet counted | `Pull request #<n> merged on GitHub; counts once you accept GitHub's newer version` |
| Board tag | `PR #<n>` |
| Job review, PR open | `pr #<n>` |
| Job review, landed | `landed on GitHub (#<n>)` (not starting with "merged", so today's "merged" branches never match it) |
| Settings refusal above local | `this project ships by pull request: change it on GitHub, or set the project back to Local` |
| In-place refusal above local | `this project ships by pull request; in-place agents would write to main` |
| Log after raising / lowering | `set to Pull request` / `set to Local` |

Team.tsx shows the server's task note as it is; it adds only the tag.

### Phase 1: Release in the engine (backend)

#### 1. `app/src/release.rs` (Create)

*   **Types** (serde, camelCase): `Ship { level, base, ask, outside_text_level }` with `#[serde(deny_unknown_fields)]`
    and defaults (`"local"`, `"main"`, the default ask list, `"pr"`); `Waiting { github: Option<String>, main:
    Option<String> }`; `ShipFile { policy, held, waiting, prs, log }`; `Pr { number, url, branch, sha, job, task:
    Option<String>, state, merged_head, opened }` with `state` one of `open`, `merged_on_github`, `merged`, `closed`;
    `Step { id, at, kind, job, task, sha, branch, number, status, note }` with `id` from `random_hex(6)`, `kind` one of
    `raise`, `lower`, `create`, `remote`, `push`, `pr`, `follow`, `accept`, `resume`, `landed`, `closed`, `hold`, and
    `status` one of `started`, `done`, `failed`, `adopted` (the UI shows a `started` step older than the process start
    as "interrupted").
*   **`Github { gh: PathBuf, root: Option<PathBuf>, poll_secs: u64 }`.** `Github::from_env()`: when
    `runtime::test_runtime()` is true (`FORGE_TEST_RUNTIME=1`), `gh` is `$FORGE_TEST_GH` if set, `root` is
    `$FORGE_TEST_GITHUB` if set (it must be an
    absolute path; a relative one is ignored with a log line), and `poll_secs` is 5; otherwise `gh` is `gh`, `root` is
    `None`, `poll_secs` is 60. **`Github::current()`** is what every caller uses: a `#[cfg(test)]` thread-local override
    when a test set one (`Github::set_for_test(g)`), else `from_env()`. So `ship`, reached from `Jobs::merge_known_red`
    and the team's `Prod::merge`, needs no new parameter, and unit tests never touch the process environment. (The
    manual run of item 19 runs with `FORGE_TEST_RUNTIME=1` and real GitHub, so it polls every 5 seconds.)
*   **Constants:** `PR_OPEN`, `ASK_WAIT`, `LEAD_STUCK` as in "Exact strings".
*   **State:** a per-repository mutex (a map of `Arc<Mutex<()>>` keyed by repository, like `jobs::merge_lock`); lock
    order: the merge lock (when held), then this mutex, then the checkout lock. `file(repo)` =
    `~/.forge/app/ship/` plus the file name of `team::file_for(repo)`. `load(repo) -> Result<ShipFile>` (missing:
    default; unparsable: error, never overwritten). `with_ship(repo, f)`: under the mutex, load, apply `f`, save with
    `store::write_json` (already atomic: temp file and rename); the only way any code writes the file.
    `step_started(repo, kind, …) -> String` returns the step id; `step_end(repo, id, status, note)` finds it by id and
    does nothing if it was trimmed. The file keeps the last 300 log steps and every open PR plus the last 100 others.
*   **`shipping(repo) -> Result<Option<ShipFile>>`**: `Ok(None)` for local or no file, `Ok(Some)` for `pr`, `Err` when
    unreadable.
*   **`trusted_base(repo, local: &str) -> Result<String>`** (named apart from team.rs's private `base_ref(w: &Job)`):
    above local, `refs/forge/github/<base>`, and an error when that ref does not exist ("forge has no copy of GitHub's
    base: set the project to Local and back to Pull request"); at local, `local`; an unreadable ship file is an
    error. **`followed(repo) -> Result<Option<String>>`**: the sha of that ref above local, `None` at local.
*   **Git helpers.** `git_out(repo, gh, args)` runs `git` in the main checkout with forge's environment plus
    `GIT_TERMINAL_PROMPT=0`, `FORGE_TEST_GITHUB=<root>` when `root` is set, the hardened options `fetch_refs` already
    uses (extracted in jobs.rs into `pub(crate) const SAFE_GIT: &[&str]`: `core.fsmonitor=false`,
    `core.hooksPath=/dev/null`, `protocol.allow=never`, `fetch.recurseSubmodules=false`, `maintenance.auto=false`,
    `gc.auto=0`, `core.alternateRefsCommand=`; `fetch_refs` keeps `protocol.file.allow=always` on top for its local
    fetch), and `-c credential.helper= -c credential.helper=!<gh> auth git-credential -c protocol.https.allow=always
    -c core.askPass= -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30`; fetches also pass `--no-recurse-submodules
    --upload-pack=git-upload-pack` as `fetch_refs` does; with `root` set, also `-c
    url.<root>/.insteadOf=https://github.com/ -c protocol.file.allow=always`. In tests it appends each argument list
    to a `#[cfg(test)]` thread-local `Vec` that the arguments test reads.
    - `github_url(slug)` = `https://github.com/<slug>.git`.
    - `fetch_base(repo, gh, slug, base) -> Result<String>`: `fetch --no-tags --no-recurse-submodules <url>
      +refs/heads/<base>:refs/forge/github-fetched/<base>`, returns the sha.
    - `accept(repo, base, sha)`: `update-ref refs/forge/github/<base> <sha>`, under the mutex.
    - `remote_branch(repo, gh, slug, branch) -> Result<Option<String>>`: `ls-remote <url> refs/heads/<branch>`.
    - `push_branch(repo, gh, slug, sha, branch) -> Result<Pushed>`: `push --porcelain <url>
      <sha>:refs/heads/<branch>`; a porcelain line starting with `!` is `Pushed::Rejected(reason)`, any other failure
      an error.
    - `push_base(repo, gh, slug, base)`: `push --porcelain <url> refs/heads/<base>:refs/heads/<base>`, only from
      `create`.
    - `local_only(repo, base) -> (usize, Vec<String>)`: from `git rev-list --no-commit-header --format=%h%x09%ae%x09%s
      <followed>..refs/heads/<base>`: the count of forge's own settings commits (author `forge@localhost` and subject
      starting `forge:`, the subjects `store::forge_write` and `plumbing::apply` write), and up to 10 others as
      `<short sha> <subject>`.
    - `foreign_commits(repo, sha, followed) -> Vec<String>`: `git rev-list <sha> ^<followed>` intersected with `git
      rev-list --branches --tags ^<followed>` (Technical Plan §3 step 6).
*   **gh helpers.** `gh(gh, args, stdin) -> Result<String>`: forge's environment plus `FORGE_TEST_GITHUB=<root>` when
    `root` is set; stderr in the error. `auth_ok()` (`auth status`); `login()` (`api user --jq .login`);
    `repo_view(slug) -> Result<Option<(bool /*private*/, bool /*empty*/)>>` (`repo view <slug> --json
    isPrivate,isEmpty`; exit 1 with "Could not resolve" means none); `repo_create(name) -> url` (`repo create <name>
    --private`); `pr_open_for(slug, branch) -> Result<Option<(u64, String)>>` (`pr list --repo <slug> --head <branch>
    --state open --json number,url`); `pr_create(slug, branch, base, title, body) -> (u64, String)` (`pr create --repo
    <slug> --head <branch> --base <base> --title <title> --body-file -`, body on standard input; the number is the
    last path part of the printed URL); `pr_view(slug, n) -> (state, head_oid, merge_commit, url)` (`pr view <n> --repo
    <slug> --json state,headRefOid,mergeCommit,url`).
*   **`raise_check(jobs, repo, policy) -> Raise { ok, slug, create: Option<String>, local_own: usize, local_other:
    Vec<String>, in_progress: usize, problems: Vec<String> }`**: Technical Plan §2 rules 1 to 5, each problem one
    plain sentence. It also reports, without refusing: the local-only commits (`local_only`), and the team tasks in
    progress (Working, Verifying or Merging, from `team::load`). It writes nothing but
    `refs/forge/github-fetched/<base>`. The secrets warning is fixed text in the dialog.
*   **`set_policy(jobs, repo, new, confirm_create) -> Result<ShipFile>`**: validates `level` (`local` or `pr`),
    `outsideTextLevel` (`pr` or `local`), `base` (`git check-ref-format --branch <base>`; changeable only while the
    current level is `local`), `ask` (at most 50 non-empty patterns). Raising runs `raise_check`; if it returns
    `create`, `confirm_create` must be true, and `create` runs Technical Plan §2's three steps (`login`, `repo_view`
    first, refusing a public repository, or a non-empty one whose base branch is neither missing nor an ancestor of
    local main; `origin` read before it is added; `push_base`), each a logged step. Then `accept(fetched)`, save, log
    `set to Pull request`. Lowering logs `set to Local`.
*   **`ship(jobs, job, sha, owner, force, known_red) -> Result<String>`**: Technical Plan §3 steps 1 to 11, with these
    error kinds so the team routes them (Technical Plan §3, "What the team does with the result"):
    - held, never-ship, method loosened, GitHub unreachable, `gh` or `git` failures (auth, timeout, `pr create` error):
      `MERGE_WAIT: <reason>` (waits, no try);
    - the ask: `ASK_WAIT …`;
    - step 6 refusal and `Pushed::Rejected`: `LEAD_STUCK …`;
    - secret hits: `jobs::Refused { text, units: vec![], other_problems: 1 }` (back to the worker, one try);
    - a job review starting with `landed`: `bail!("this task is already on GitHub")`.
    `pr_body(task: Option<&Task>, job, sha, repo_id)`: for a team task, OD7's contents; for a solo job (no task), the
    job title, "forge verified this exact commit (<sha>) in its own checkout: verify and gate passed", and "approved by
    the owner". PR title: `<task title> (forge <task id>)`, or `<job title> (forge)` for a solo job. `Pr.task` is
    `None` for a solo job; the outside-text rule needs a task, so it never applies to solo jobs; the secret search
    uses the team's keys when a team exists, else none.
*   **`secret_hits(repo, team, followed, sha, extra_text) -> Vec<String>`**: Technical Plan §9. Values come from a new
    `keys::value(path, key) -> Option<String>`, extracted from `keys::is_set` (which becomes `value(..).is_some()`).
    Returns `<KEY> from <file>`.
*   **`follow(repo, gh) -> Result<()>`**: Technical Plan §5 steps 1 to 5 (step 5 only at level `pr`; its clash check is
    `jobs::ignored_clashes`, item 2). Holds go through `hold(repo, why)` (sets `held`, logs a `hold` step).
*   **`poll_prs(jobs, repo, gh)`**: Technical Plan §6, for each `open` or `merged_on_github` entry.
    - Merged, merge commit not yet in `followed`: entry `merged_on_github`; for a team task
      `team::pr_merged_waiting(repo, job, n)` (sets the merged note).
    - Landed (merge commit in `followed`), in this order, so the team's `clean_worktrees` never discards the job
      (which would overwrite its review and keep its commits under `refs/forge/kept/`): (1) `Jobs::set_review(job,
      "landed on GitHub (#n)")`; (2) `jobs::remove_worktree(repo, wt, branch, false)` and `drop_task_ref`; (3) for a
      team task, `team::pr_landed(repo, job, n, note)`; (4) entry `merged`.
    - Closed: `Jobs::set_review(job, "pr #n closed")`; for a team task `team::pr_closed(repo, job, n)`; entry
      `closed`. A solo job only gets the review change.
*   **`resume(repo)`** clears `held`. **`accept_github(repo)`** takes the mutex; checks that
    `refs/forge/github-fetched/<base>` still contains `followed`; `accept`s it, clears `waiting.github`, logs an
    `accept` step, and runs §5 step 5. **`accept_preview(repo) -> Option<String>`** returns Technical Plan §4's "What
    Accept changes" sentence while `waiting.github` is set. Both `resume` and `accept_github` remove the repository's
    entry from the tick's last-look map, so the next tick (within 4 seconds) looks at it.
*   **`tick(jobs: &SharedJobs)`**: for each repository in `store::list_repos()` whose ship file is at `pr` or has an
    `open` or `merged_on_github` entry; skipped when in flight (a static set) or when its entry in a static
    `HashMap<String, i64>` of last looks is younger than `poll_secs`. It records the look time and spawns
    `tokio::task::spawn_blocking` running `follow` then `poll_prs`. Neither takes the merge lock; they hold the mutex
    only around file writes and `update-ref`, and the checkout lock only around the fast-forward.
*   **Test fixture** (a `#[cfg(test)] pub(crate) mod fixture` in this file): under `crate::store::ENV_LOCK`, a temp
    `FORGE_HOME` whose `app/settings.json` has `neverShip: ["/nowhere/never"]`; a temp "GitHub" folder with a bare
    repository `owner/sandbox.git`; a main checkout cloned from it, its `origin` set to
    `https://github.com/owner/sandbox.git`, holding a committed `forge.json` with `gate`, `requireVerification` and
    `protectConfig` on and no checks, and a committed `features.json` of `{"features": []}`, so `forge verify` and
    `forge gate` pass fast. `FORGE_CLI` stays unset, so `forge_cli()` runs the real `bin/forge.js` (needed by
    `temper::touches`); the ship tests return early, like jobs.rs's fence tests, when `crate::sandbox::available()` is
    an error (forge's own verification runs fenced); `Github::set_for_test` with `gh` = `test/e2e/fake-gh.mjs`
    (through `CARGO_MANIFEST_DIR`), `root` = the temp folder, `poll_secs` 0. jobs.rs's test helpers it needs
    (`init_main`, `git_in`, `commit`, `repo_with_task`) become `pub(crate)` in a `#[cfg(test)] pub(crate) mod
    test_repo` in jobs.rs.
*   **Tests** (all on the fixture):
    - raise: refused for an empty never-ship list, a never-ship path, `gate: false`, a GitLab `origin`, a GitHub branch
      that does not exist; passes with a forge settings commit ahead (`local_own` 1) and with an owner commit ahead
      (in `local_other`); counts a task in progress; offers `create` with no `origin`; `set_policy` with confirmation
      creates the bare repository, adds `origin` and pushes main; a second call after a simulated failure between
      `create` and `remote` finishes without a second create; an existing public repository is refused; an existing
      private empty one is used;
    - ship: pushes exactly the verified sha to the task branch (`git ls-remote` of the bare repository), opens PR #1
      through the fake (its log has `pr create --repo owner/sandbox --head <branch> --base main`), sets the job's
      review to `pr #1`; a second call returns the same message without a second push or PR;
    - run once: a branch already at the sha is not pushed again; an open PR from the branch is adopted (log status
      `adopted`), and the fake's log has one `pr create`;
    - foreign commits: a task whose branch merged local main (holding a forge settings commit GitHub lacks) gets
      `LEAD_STUCK` with nothing pushed; a task built on `followed` with only its own commits passes;
    - refusals: `force` refused with nothing pushed; a branch already on the bare repository with an unrelated commit
      gives `LEAD_STUCK … never force-pushes` and leaves it unchanged; a never-ship repository gets `MERGE_WAIT`;
      `gate: false` returns `MERGE_WAIT` (level stays `pr`, nothing merged locally); the fake `gh` exiting 1 on `pr
      create` gives `MERGE_WAIT`, not a refusal;
    - ask: a commit adding `.github/workflows/ci.yml` returns `ASK_WAIT` naming it with nothing verified or pushed;
      `owner: true` pushes; a `forge.json` change asks with an empty ask list; an outside task with `outsideTextLevel:
      "local"` asks; a failing `forge review-tier --touches` asks;
    - secret search: a commit containing a Keys value is refused naming the key, not the value; a value added in one
      commit and removed in the next is still refused; a value in the PR body is refused; a 6-character value is
      ignored;
    - solo job: a solo clone job approved by the owner opens a PR titled `<job title> (forge)` with `Pr.task` `None`;
      when the fake reports it merged, the job review becomes `landed on GitHub (#n)`;
    - follow: after the fake squash-merges PR #1, `followed` advances; local main not checked out moves by
      `update-ref`; checked out and clean, by `merge --ff-only`; with a tracked change, it does not move and
      `waiting.main` is set; when `followed` adds `db.sqlite` where the owner's checkout has an ignored `db.sqlite`, it
      does not move, the owner's file is unchanged and `waiting.main` names it; with a forge settings commit on local
      main, `followed` advances, local main stays, `waiting.main` names one commit;
    - owner-owned and rewrite: a `.forge/checks/x.sh` change on the bare repository is not accepted (`followed`
      unchanged, `waiting.github` names the file, no hold, a new clone starts from the old `followed`); `accept_github`
      accepts it and fast-forwards local main; with a forge settings commit on local main, `accept_github` still
      accepts, local main stays, and `accept_preview` names the commit; a force-push to an older commit holds and leaves
      `followed` and local main unchanged, and a ship meanwhile returns `MERGE_WAIT`;
    - base: above local, `trusted_base` is `refs/forge/github/main`; with the ref deleted it errors; with local main
      behind `followed`, a task built on `followed` gets `FORGE_BASE` = `followed`;
    - poll: MERGED with the merge commit in `followed`: task `Done`, clone removed, job review `landed on GitHub (#1)`;
      MERGED with a different head adds "changed on GitHub after forge verified it"; MERGED while `followed` is held
      back
      by an unaccepted owner-owned change: entry `merged_on_github`, task keeps `pr` and the merged note until
      `accept_github`; CLOSED: task stuck for the lead; after the level is set back to `local`, a PR merged on GitHub
      still makes its task `Done` (`followed` advances) and local main is not moved;
    - concurrency: a poll that marks PR #1 merged while `ship` records PR #2 keeps both entries; `step_end` after the
      log was trimmed past its step does nothing;
    - unreadable ship file: `shipping` errors, `Jobs::merge` refuses without merging locally, `plan_worktree` refuses;
    - arguments: every `git` and `gh` argument list Release built during these tests (the fake's `calls.log` and
      `git_out`'s test log) contains no `--force`, `--force-with-lease`, `--mirror`, `--delete`, and no refspec starting
      with `+` except the fetch into `refs/forge/github-fetched/`.

#### 2. `app/src/jobs.rs` (Modify)

*   `merge_known_red`: right after the `verified_sha` check, before `merged_into_head`, `rev-list HEAD..sha` and
    `checkout_busy`: `match crate::release::shipping(repo)`: `Err(e)` → bail with `MERGE_WAIT: the ship state cannot be
    read: …`; `Ok(Some(_))` → `return crate::release::ship(self, &job, &sha, owner, force, known_red)`; `Ok(None)` →
    continue as today. Move the existing `checkout_busy` check below this point (it guards only the local merge).
*   Extract the added-file clash check of `merge_known_red` into `pub(crate) fn ignored_clashes(repo, from, to) ->
    Result<Vec<String>>`, keeping today's behaviour exactly (files `git diff --name-only --no-renames --diff-filter=A
    -z <from> <to>` adds where any path already exists in the checkout, `symlink_metadata().is_ok()`); the local merge
    calls it with `HEAD`, `release::follow` with local main and `followed`.
*   `verify_and_gate`, `forge_checkout` and `in_checkout` take a `base: &str`; `in_checkout`'s `FORGE_BASE` becomes
    `merge-base <base> <sha>` (today `HEAD`). The local merge passes `"HEAD"`; `release::ship` passes
    `refs/forge/github/<base>`; `plumbing::cli_runner` passes `trusted_base(repo, "HEAD")` (item 3b).
    `verify_and_gate` and `drop_task_ref` become `pub(crate)`.
*   `plan_worktree`: when `release::shipping(repo)` is `Ok(Some(f))`, `base` is `release::followed(repo)` (an error if
    `None`) and `base_branch` is `f.policy.base`; when shipping errors, return the error.
*   `create_worktree`: above local, after the clone, set the clone's `refs/remotes/origin/<base>` to `followed` (`git
    update-ref` in the clone, unfenced as today's clone step is), so the clone's `origin/<base>` is GitHub's version
    from the start and `job_diff` (main.rs), which diffs against it, shows the task's own change.
*   `start_agent`: the in-place refusal above local (item 6 describes it; it lives here).
*   `pub(crate) const SAFE_GIT` extracted from `fetch_refs` (item 1).
*   `#[cfg(test)] pub(crate) mod test_repo` with the helpers item 1's fixture uses.
*   Tests: a merge in a shipping repository never runs `git merge` in the main checkout (local main unchanged, PR
    opened); `plan_worktree` above local starts from `followed`, not local main; a new clone's `origin/main` is
    `followed`; `ignored_clashes` returns today's clashes for the local merge.

#### 3. `app/src/team.rs` (Modify)

*   `Task.pr: Option<u64>` (serde default). `Task` has no `deny_unknown_fields`, so an older binary ignores the field.
*   `merge()`: the guarded `Ok(msg) if msg.starts_with(release::PR_OPEN)` arm goes before today's unguarded `Ok(msg)`
    arm; the `ASK_WAIT` and `LEAD_STUCK` arms go before the `MERGE_WAIT`/`STOPPED` arm and the `Refused` downcast.
    New arms: `Ok(msg)` starting with `release::PR_OPEN` → status `Review`,
    `pr = Some(n)`, note `Pull request #<n> open`, event "T3 sent to GitHub: pull request #<n>" (no verdict, no
    `merged_since_lead`: `pr_landed` counts it); `Err` starting with `release::ASK_WAIT` → `Review`, `pr = None`, note
    = the error text, event once (the de-duplication of `note_wait`); `Err` starting with `release::LEAD_STUCK` →
    `stuck_for_lead` with the text after the prefix. Other arms unchanged.
*   The `Review` arm of `step`: a task with `pr` set is handled first and only by `pr_landed`/`pr_closed`; for it, a
    job review `discarded` → `Cancelled` (the owner discarded it). Otherwise a job review starting with `pr #` sets `pr`
    and the open note; today's `merged` and `discarded` cases are unchanged.
*   **Idle and the health check count open PRs as work in progress.** `idle` in `step` adds `|| t.pr.is_some()` to its
    held/pending test, so a board whose only open work is an open PR neither calls the lead nor counts idle plans
    (which pause the team after two). In `doctor`, `progressing` also counts a dependency with `pr` set, and
    `releasing` counts a todo task waiting for one, so no "deadlock" or "old task" is reported for it.
*   **No stale notes.** When a task moves to `Review` (`checks_passed`, auto-merge off), its old `note` is cleared, so
    the board shows only the ask note or the PR note.
*   **Worker prompts above local.** The retry prompt (in `start_worker`) and the conflict feedback (in
    `accept_worker_run`) tell the worker `git fetch origin && git merge {base}`; in a clone, `origin` is the owner's
    checkout, so the fetch would bring local main in. Above local both say `git merge {base}` only (forge refreshes
    `{base}` from `followed` itself, `refresh_base`).
*   `refresh_base` (returns `Option`): the source ref is `release::trusted_base(repo, "refs/heads/<base>").ok()?`. On
    an error it returns `None`, which today means "verify as it is" (`update_branch` returns `Ok`, `nothing_to_merge`
    false); that stays safe because `ship` resolves `trusted_base` again and refuses with `MERGE_WAIT`, and §3 step 6
    still checks the commits. The pin uses the same ref.
*   `accept_worker_run`'s `temper::tier` call and `step_round`'s review range use `trusted_base(repo, <base branch>)`;
    on an error the tier is `full` and the range is skipped (no Spark finding is kept), the safe side.
*   New `pub fn pr_merged_waiting(repo, job, n)` (sets the note `Pull request #<n> merged on GitHub; counts once you
    accept GitHub's newer version`), `pub fn pr_landed(repo, job, n, note)` and `pub fn pr_closed(repo, job, n)`, all
    three `with_team`; find the task whose
    `worker_job` is `job`; do nothing when it is cancelled. `pr_landed`: `Done`, `finished`, `merged_since_lead += 1`,
    a `gate` verdict with the note, `pr = None`, event. `pr_closed`: `pr = None`, `stuck_for_lead`.
*   `spawn_loop`: call `crate::release::tick(&jobs)` once per loop.
*   Tests: the merge outcomes on a fake `Ops`; `pr_merged_waiting` sets the note; after `poll_prs` lands a team task,
    its job review is `landed on GitHub (#1)`, no `refs/forge/kept/<job>` exists, and the next pass does not discard it;
    a `Review` task with `pr` blocks dependents, is not active, and with a
    waiting dependent neither starts the lead nor pauses the team after several passes, and `doctor` reports no
    deadlock; `recover` leaves it; a team file with `pr` loads into a copy of the struct without the field (serde
    ignores it); `pr_landed` marks `Done` and counts `merged_since_lead`; `pr_closed` marks stuck for the lead; a job
    review `landed on GitHub (#1)` is not taken for "merged by the owner".

#### 3b. `app/src/plumbing.rs` (Modify)

*   `key(repo)`: `main` is `git rev-parse <trusted_base(repo, "HEAD")?>`.
*   `cli_runner(repo)`: its own `git rev-parse HEAD` becomes the same `trusted_base(repo, "HEAD")` resolution; its
    closure returns `(Result<Value>, bool)`, so an error is `let Ok(base) = … else { return (Err(e), false) }`. It
    passes that ref as `forge_checkout`'s new `base`.
*   **Setup fixes above local.** `plumbing::apply`, `plumbing::precheck` and team.rs's before-check (in `prove_work`)
    compare the `dev` at `base` with the owner's working-tree `forge.json`. Above local `w.base` is `followed`, while
    the owner's `forge.json` may carry earlier local setup fixes (OD1), so every later fix would read as
    `SetupChanged`. For `plumbing` tasks above local, `prove_work` passes `"HEAD"` (local main, where the owner's
    `forge.json` lives) as that base. Test: a second setup fix applies while the owner's `forge.json` is one local fix
    ahead of `followed`. So above local, main checks, the cache, the proof and "fails on
    main too" all run on `followed`; settings (`bar`, `dev`) still come from the main checkout's working tree.
*   Test: above local, with local main behind `followed`, `key(repo).main` is `followed` and `cli_runner` checks out
    `followed`.

#### 4. `app/src/temper.rs` (Modify)

*   `pub fn touches(repo, base, head, owned_only, extra: &[String]) -> Result<Vec<String>>`: runs `forge review-tier
    --touches [--owned-only] <base> <head> [glob…]` in the main checkout like `tier`; parses the JSON array; errors on
    a failed run or bad JSON.
*   Test: in a temp repository with a commit adding `.github/workflows/ci.yml`, `touches` with the default ask list
    returns it, and with `owned_only` returns nothing.

#### 5. `src/review-tier.ts`, `src/cli.ts`, `test/review-tier.test.ts` (Modify)

*   `export function touches(paths: string[], protect: string[], extra: string[], ownedOnly: boolean): string[]`:
    paths matching `OWNED_BY_OWNER` or `protect`, plus `extra` unless `ownedOnly`; it excludes only `.forge/runs/**`
    and `.forge/evidence/**` (not `.forge/baseline.json`, which is owner-owned: a GitHub change raising recorded debt
    must not be accepted unseen).
*   `export function touchedPaths(mainCheckout, base, head, extra, ownedOnly)`: `git diff --name-only --no-renames
    base...head`, then `touches` with the main checkout's `method.protect`.
*   `temper::touches` passes `--` before the globs, and `set_policy` refuses ask patterns starting with `-`.
*   `cli.ts`: the `parseArgs` options gain `touches: { type: "boolean" }` and `"owned-only": { type: "boolean" }`. In
    `review-tier`, when `values.touches` is set, take `[base, head, ...globs]` from the positionals and print
    `JSON.stringify(touchedPaths(repoRoot(), base, head, globs, Boolean(values["owned-only"])))`; otherwise as today.
*   Tests: `.github/workflows/ci.yml` with the default list; `forge.json` with an empty list; a `protect` path; a
    plain file not listed; `ownedOnly` ignores extra globs; `.forge/runs/x` excluded; `.forge/baseline.json` reported
    with `ownedOnly`; and one CLI-level test that runs
    `node bin/forge.js review-tier --touches --owned-only <base> <head> '.github/**'` in a temp repository and parses
    the JSON.

#### 6. `app/src/main.rs` (Modify)

*   `mod release;`.
*   Routes, each refusing any agent caller (`AgentCaller` is `Some`) with "only the owner changes how a project
    ships" (they are not in the tool server's allowlist either), network work in `spawn_blocking`, refusals as 400
    with the sentence:
    - `GET /api/repos/{id}/ship` returns, in camelCase: `{ policy: Ship, held: string|null, waiting: { github:
      string|null, main: string|null }, followed: string|null, fetched: string|null, slug: string|null,
      localForgeCommits: number, prs: Pr[] (open and merged_on_github first, then the last 20 others), waitingMerged:
      number (entries in state merged_on_github), acceptPreview: string|null, log: Step[] (the last 50), started:
      number (process start, so the UI can mark older started steps "interrupted") }`;
    - `PUT /api/repos/{id}/ship` (body `{ policy, confirmCreate }`, `release::set_policy`);
    - `POST /api/repos/{id}/ship/check` (body `{ policy }`, `release::raise_check`; writes only the fetched ref);
    - `POST /api/repos/{id}/ship/resume` and `POST /api/repos/{id}/ship/accept`.
*   `list_repos_api`: each repository gains `"ship": { "level", "held", "slug" }` (from `release::load`; an unreadable
    file shows `"held": "the ship state cannot be read"`); the team's `review` count leaves out tasks with `pr`.
*   **Settings that come from GitHub above local** (Technical Plan §4): `put_rule` and `put_gate` (they write
    `.oxlintrc.json` and `.claude/settings.json`), `apply_preset`, and `start_init` jobs (`INIT_FILES` writes and
    commits `.oxlintrc.json`, `.claude/settings.json`, `.forge/baseline.json`) refuse when the repository ships, with
    the
    settings refusal of "Exact strings". `forge.json` and `features.json` saves stay allowed.
*   **In-place writers above local**: one check in `Jobs::start_agent` (jobs.rs), right where `isolate` is computed:
    when the job will write in place (`!isolate && !spec.read_only && reuse.is_none()`) and `release::shipping(repo)`
    is `Ok(Some(_))` or an error, refuse with the in-place refusal. That one place covers `start_job`, routines
    (`launch`), `review_job`'s `sendback` and `rule` actions, and team workers when App setting `isolation` is
    `inplace`; read-only runs (lead, verifier, chat replies) keep running in place. (Listed under item 2's file.)
*   Tests: agent callers refused on all five routes; in-place refusal (in jobs.rs tests) for a solo `start_job`, a
    team worker and a `rule` action above local with `isolation: inplace`, and a read-only lead still starting;
    `put_rule`, `put_gate`, `apply_preset` and an init job refused above local and
    unchanged at local; the `review` count leaves out a task with `pr`.

#### 7. `test/e2e/fake-gh.mjs` (Create, executable, `#!/usr/bin/env node`)

*   Root folder from `FORGE_TEST_GITHUB` (exit 1 when unset); state in `<root>/prs.json`, PR numbers counted per
    `<o/r>`; appends `<o/r> <args…>` per call to `<root>/calls.log` (`-` instead of `<o/r>` for calls without `--repo`:
    `auth status`, `auth git-credential`, `api user`).
*   Commands, matching item 1's calls exactly:
    - `auth status` (exit 0); `auth git-credential` (prints nothing; never needed with file URLs); `api user --jq
      .login` (prints `forge-e2e`);
    - `repo create <name> --private` (creates `<root>/forge-e2e/<name>.git` bare, prints
      `https://github.com/forge-e2e/<name>`); `repo view <o/r> --json isPrivate,isEmpty` (JSON when it exists; a test
      can mark a repository public in `prs.json`; exit 1 with "Could not resolve" otherwise);
    - `pr create --repo <o/r> --head <b> --base <base> --title <t> --body-file -` (refuses a branch the bare
      repository lacks and a second open PR for the same head, as GitHub does; stores the body; prints
      `https://github.com/<o/r>/pull/<n>`); `pr list --repo <o/r> --head <b> --state open --json number,url`; `pr view
      <n> --repo <o/r> --json state,headRefOid,mergeCommit,url`;
    - test-only: `pr merge <n> --repo <o/r> --squash|--merge` (does the merge in a temporary clone of the bare
      repository, pushes it, marks `MERGED` with the merge commit); `pr close <n> --repo <o/r>`; `reset <o/r>` (drops
      that repository's PRs and `calls.log` lines).
    - Anything else exits 1 with "fake gh: unsupported: <args>".
*   Used by the unit tests of item 1 and the e2e test of item 15.

**Phase 1 checkpoint:** `cargo test` (in `app/`) alone, then `node --test test/*.test.ts`. Goldfish diff review (EGM,
with ponytail's review checks: correct, safe, holds under load, tested, fast, lean). Commit locally on forge's `main`
(not pushed).

### Phase 2: the screens and the e2e proof (UI)

#### 8. `web/src/api.ts` (Modify)

*   Types `Ship`, `Pr`, `Step`, `ShipState` (the GET body of item 6, field for field), `Raise`; `Repo.ship?: { level:
    "local" | "pr"; held?: string; slug?: string }`; `TeamTask.pr?: number`.

#### 9. `web/src/views/Release.tsx` (Create)

*   As in Technical Plan §10. Loads `GET /api/repos/{id}/ship` (refreshed every 10 seconds while open). Saves policy
    fields with `useSaveQueue` and `PUT`; choosing "Pull request" first posts `/ship/check` and opens the `Dialog`;
    its primary sends the `PUT` with `confirmCreate` when the check offered creation. The `waiting.github` banner's
    Accept opens a `Dialog` showing `acceptPreview`, whose primary posts `/ship/accept`; Resume posts `/ship/resume`.
    A `started` log step older than `started` shows "interrupted". Errors through `ErrorNote`.

#### 10. `web/src/views/RepoView.tsx`, `test/route.test.ts` (Modify)

*   Tab `{ id: "release", label: "Release", count: held ? 1 : 0 }` between Automations and Settings; renders
    `<Release {...props} />`. `route.ts` needs no change (tabs are free-form); `test/route.test.ts` gains one case for
    `#/r/1/release`.

#### 11. `web/src/views/Team.tsx` (Modify)

*   `ship={repo.ship}` is passed from `Team` through `Panel` and `PhoneBoard` to `TaskView` (today they get only
    `repoId`). A `review` task with `pr` set: glyph `waiting`, tag `PR #<n>`, the server's note as it is, and in the
    detail panel
    a link `https://github.com/<repo.ship.slug>/pull/<n>`; the "Auto-merge is off: review the work" line is hidden for
    it. A `review` task without `pr` but with a note shows the note instead of "Passed: waits for your review".

#### 12. `web/src/views/Runs.tsx` (Modify)

*   `Runs({ repo })` passes `shipLevel={repo.ship?.level}` through `AgentPanel` to `Review` (today they get only
    `repoId`, `job`, `reload`). `done` also covers job reviews starting with `pr #` or `landed`, so Ship it, Send back
    and Discard are hidden for a
    job whose PR is open or landed (Discard would remove the clone of an open PR). The status line shows "Pull
    request open on GitHub" or "Landed on GitHub" for those reviews.
*   The approve button reads "Ship it" when `repo.ship?.level === "pr"`; "Merge anyway as the owner" is hidden there.

#### 12b. `web/src/views/Inbox.tsx`, `web/src/views/RulesDebt.tsx` (Modify)

*   Inbox: the team line's "to review" count comes from the server count (already without `pr` tasks); the local
    count `team.tasks.filter((t) => t.status === "review")` also requires `!t.pr`.
*   RulesDebt: the rule switches show the settings refusal through the existing `setError` path; no new control. (No
    web code calls `PUT /api/repos/{id}/gate`.)

#### 13. `web/src/ui/company.ts` (Modify)

*   Release's `purpose` becomes "Ships each project by its ship policy (Release tab)."

#### 14. `e2e.config.ts`, `test/e2e/repo.ts`, `.gitignore` (Modify)

*   `env` gains `FORGE_TEST_GH: new URL('test/e2e/fake-gh.mjs', import.meta.url).pathname` and `FORGE_TEST_GITHUB:
    new URL('.e2e/github', import.meta.url).pathname` (absolute, like `FORGE_HOME`).
*   `.gitignore` gains `.e2e/github/`.
*   `repo.ts`: `githubRepo(name, repo)`: runs `fakeGh('reset', 'forge-e2e/<name>')`, deletes and recreates
    `.e2e/github/forge-e2e/<name>.git` as a bare clone of `repo`, and sets the repo's `origin` to
    `https://github.com/forge-e2e/<name>.git`. `fakeGh(...args)` runs the fake with `FORGE_TEST_GITHUB` passed
    explicitly. `commitAll(repo)`: `git add -A` and a commit when anything changed.

#### 15. `test/e2e/fake/lead-release.json`, `test/e2e/fake/worker-release.json`, `test/e2e/release.e2e.ts` (Create)

*   `lead-release.json`: plans T1 "Add hello.txt" and T2 "Add the CI workflow" (deps T1) only when `hello.txt` is
    missing in its checkout and the main repository has no task ref (`git for-each-ref --count=1 refs/forge/tasks |
    grep -q .` fails); otherwise plans nothing (`"tasks": [], "done": false`). The lead runs in the main checkout,
    which does not have `hello.txt` while T1's PR is open; the task-ref test keeps it from planning T1 twice.
*   `worker-release.json`: if `hello.txt` exists, adds `.github/workflows/ci.yml`, else adds `hello.txt`; commits.
*   `release.e2e.ts`, one test with a 5-minute timeout:
    1. `GET /api/settings`, then `PUT /api/settings` with `{ ...before, neverShip: ["/nowhere/never"] }` (the whole
       body is saved and validated, as `company.e2e.ts` does; the list must not be empty, and the e2e forge home is
       shared). `makeRepo`; register; wait until the background `forge init --agents-only` job that registration
       starts is no longer running (poll `GET /api/jobs/<id>`); `commitAll`; then `githubRepo`. Open `#/r/<id>/release`;
       Level shows Local; pick Pull request; the dialog names
       `github.com/forge-e2e/<name>`; press "Ship by pull request"; the log shows `set to Pull request`.
    2. Team with `fake:lead-release`, `fake:worker-release`, `fake:verifier-pass`, started.
    3. T1 shows `Pull request #1 open`; the bare repository has T1's branch at T1's `verifiedSha` (`git ls-remote`);
       this repository's `calls.log` lines have one `pr create` and no `--force`; the Release tab lists PR #1; T2 is
       still to do; after 30 more seconds the lead has not planned again (the board still has two tasks) and the team
       is still running.
    4. `fakeGh('pr', 'merge', '1', '--repo', 'forge-e2e/<name>', '--squash')`; within 30 seconds T1 is done, local
       main contains `hello.txt`, and T2 starts.
    5. T2 shows `waits for your Ship it: touches .github/workflows/ci.yml`; the bare repository has no T2 branch; open
       its run, press "Ship it"; T2 shows `Pull request #2 open`.
    6. Screenshots of the Release tab at 1440, 1024 and 390 px, and of the board with T2's open PR.

#### 16. Evidence: `docs/designs/forge-company-c2a/evidence/` (Create)

*   `release.webm`, the only video: on a throwaway forge started with the same environment as `e2e.config.ts`
    (`FORGE_HOME` a temp folder, `FORGE_TEST_RUNTIME=1`, `FORGE_TEST_GH`, `FORGE_TEST_GITHUB`; `cargo run --release --
    --port 4599`), run steps 1 to 5 of item 15 by hand through the e2e MCP server (`open_session` on
    `http://127.0.0.1:4599`, `start_recording`), then push a `forge.json` change to the bare repository (`git -C
    <a clone of the bare repository> push`) to show the `waiting.github` banner and Accept's dialog;
    `stop_recording`.
*   The screenshots of item 15 step 6.

**Phase 2 checkpoint:** `npx tsc --noEmit -p web`, `node --test test/*.test.ts`, `npx oxlint -c .oxlintrc.json
web/src` (the `forge/design-system` rule), `npm --prefix web run build`, then `npm run test:e2e` alone (the whole
suite: existing tests must stay green). Goldfish diff review. Commit locally.

### Phase 3: docs, rollout and the manual run

#### 17. `README.md`, `CLAUDE.md` (Modify)

*   README: ship levels, the Release tab, what never happens, how to set a project to Pull request.
*   CLAUDE.md: "Decided, not built yet" notes C2a as built; "How it runs" gains the ship files and the once-a-minute
    look.

#### 18. Rollout

1.  Before installing, nothing to change: no ship file exists, so every project is at `local`.
2.  `npm run app:deploy && systemctl --user restart forge-app`.
3.  Rollback: set every project back to Local on its Release tab and merge or close its open PRs on GitHub first (the
    old binary would otherwise merge locally into a repository whose main follows GitHub, and would show open-PR tasks
    as waiting for review), then install the previous binary.

#### 19. The manual run on real GitHub (owner present; not part of the build's checks)

*   **Where:** a throwaway forge, never the deployed app: `FORGE_HOME=$(mktemp -d) FORGE_TEST_RUNTIME=1
    FORGE_REAL_GITHUB=1 cargo run --release -- --port 4599` with **no** `FORGE_TEST_GH` and **no**
    `FORGE_TEST_GITHUB`, so Release uses the real `gh` and real GitHub while agents stay scripted (no model cost). It
    polls GitHub every 5 seconds. (As built: a test forge without `FORGE_REAL_GITHUB=1` and without both stand-in
    variables fails every GitHub step instead of falling back to real GitHub.)
*   **Credentials:** the owner's token comes through the secret request tool with file delivery; the forge process
    gets `GH_TOKEN="$(cat <file>)"` in its own environment only. It never appears in chat, logs or the evidence. The
    file is deleted after the run and the owner revokes the token.
*   **Steps:** set `neverShip` in the throwaway forge's App settings; clone `Ahmed-chouaya/forge-release-sandbox` to
    `~/Projects/forge-release-sandbox`; register it; set it to Pull request on the Release tab; start a team with
    `fake:lead-release`, `fake:worker-release`, `fake:verifier-pass`; see PR #N on GitHub; the owner squash-merges it on
    GitHub; see T1 land and local main follow; see T2 wait for Ship it; press it; see the second PR; the owner closes
    it on GitHub; see T2 go to the lead.
*   **Recorded in** `docs/designs/forge-company-c2a/evidence/manual/`: a video of the Release tab, `gh pr view --json
    number,state,headRefOid` output showing the head equals the verified sha, `git log --oneline -5` of local main,
    the ship file's log (token-free), and a short `notes.md` with the date, what passed and what did not.

**Phase 3 checkpoint:** the owner reads the README diff; the manual run waits for the owner's token.

### Mockups

The company plan asks for owner-approved mockups of the Release screen and the ship-policy form before building. The
owner waived mockup approval for this whole autonomous run (2026-11-28). So there is no mockup gate: the Release tab
is built only from existing Pyre parts, and the owner reviews the built screens (item 16) at the end of the run.

### New Pyre parts

None. The Release tab uses existing components (Technical Plan §10). If the build finds one missing, it stops and
lists it for the owner's end-of-run review instead of building a one-off.

### Working beside C1 and bar-and-plumbing

*   **C1 (built and committed, `bf8c60d`):** C2a uses `company::never_ship(repo)` (path, the main repository of a
    linked worktree, and the fetch and push URLs of every remote), `company::never_ship_empty`,
    `company::github_slug` and `Task.outside` (kept across `replaces`) as built, and edits C1's `web/src/ui/company.ts`.
    C1's deploy puts sponsypal and forge on the never-ship list, which keeps both at `local`. C1's `lead-intake` tasks
    carry `outside`; C2a's cap reads it.
*   **bar-and-plumbing (built):** `store::forge_write` and `plumbing::apply` are unchanged; their commits stay on local
    main and are never pushed (OD1). Held tasks and setup fixes are unchanged except that above local their main
    checks run on `followed` (item 3b); settings still come from the main checkout's working tree (D8). `put_rule` and
    `put_gate` refuse above local (item 6).
*   **dev-services (built):** `verify_and_gate` keeps its memory and browser-lock waits (`MERGE_WAIT`). Pushes and
    fetches do not go through memory admission: they are network-bound and build nothing.

### Verification Plan

*   **Unit:** `cargo test` (in `app/`): the tests of items 1, 2, 3, 3b, 4 and 6; `node --test test/*.test.ts`: items 5
    and 10.
*   **Static:** `npx tsc --noEmit -p web`; `npx oxlint -c .oxlintrc.json web/src` (the `forge/design-system` rule).
*   **E2E:** `npm run test:e2e` with `release.e2e.ts` (fake `gh`, bare repository, fake runtime) and the existing
    suite.
*   **Evidence:** item 16; later the manual run of item 19.
*   **Review:** Goldfish diff review after Phases 1 and 2 (EGM). Forge's own gate and checks are not run on forge
    (CLAUDE.md).

### Owner decisions taken by default (reversible)

OD1 to OD14 under Open Questions. OD4, OD11, OD12, OD13 and OD14 are marked "Owner decision: changes the approved
company plan"; the others "Owner decision (taken by default, reversible)".

--------------------------------------------------------------------------------

## Build notes (2026-12-01)

Built in three phases on branch `worktree-agent-a470d6a349e165fb4`; the owner decisions OD1 to OD14 were taken as
written. Proof: `cargo test` (227 tests, 18 of them Release's unit tests on a bare repository and the fake `gh`, 2 team
tests), `node --test test/*.test.ts` (86), both TypeScript projects, `release.e2e.ts` (CUJ 1 to 4 on the fake runtime
and the fake GitHub) and the full e2e suite; evidence in `forge-company-c2a/evidence/`. The manual run of item 19 waits
for the owner's token.

### Deviations

*   **Goldfish diff review fixes beyond the plan** (Phase 1): the matcher lists changed names with `git diff -z`
    (without it git quotes unusual names, which slipped past every glob); forge adopts an open PR only when it is not
    from a fork and its head is the verified commit (`gh pr list --json number,url,headRefOid,isCrossRepository`;
    otherwise the task goes to the lead); pushes add `--no-follow-tags --recurse-submodules=no -c push.gpgSign=false`;
    **Accept takes exactly the commit the banner showed** (`waiting.githubSha`, `POST /ship/accept` with `{ sha }`), so
    a newer fetch the owner did not see is never accepted; repository creation refuses a non-empty private repository
    without the base branch; `gh` is killed after 2 minutes; raising the level holds the merge lock; forge pushes only
    to a `forge/…` branch that is not the base.
*   **Phase 2 review fixes**: a late raise check never reopens a closed dialog; every policy save carries all edits on
    screen (two quick saves never undo each other); a closed PR's run page reads "Pull request closed on GitHub" and
    offers no Ship it or Discard; the board's "Ship it or send it back" line follows the ship level; open-PR rows show
    the task id and title (`Pr.title`, new) and their GitHub links are named per PR; `release.e2e.ts` removes its bare
    repository and clone, and rewrites the committed evidence only with `FORGE_E2E_EVIDENCE=1`.
*   **Security review fixes** (a fresh reviewer of the whole diff; each has a test that fails without it):
    - the owner's protections match like a shell glob that also covers dot names and the folder itself (`protects` in
      `src/gate.ts`, used by the ask list, `follow`'s check and the gate): `.github/**` covers
      `.github/workflows/.ci.yml`, `.forge/checks/**` covers `.forge/checks` replaced by a symlink;
    - the local-commit check reads every ref and every reflog of the main checkout except forge's own and
      `refs/remotes/origin/*` (GitHub's, already public);
    - forge refuses a push that adds a file the main checkout ignores (its `.gitignore`, `.git/info/exclude`) or an env
      file it copies into clones, and the secret search covers every value in those env files (not only the Keys
      panel's), merge commits' own changes, commit messages, and ignores the owner's `color.ui`;
    - `follow` also waits for Accept when GitHub changes `features.json` (the bar). `CLAUDE.md` and `AGENTS.md` are
      not included: they are ordinary project files every PR may change, and the gate already reviews them;
    - Ship it sends the commit the run page showed (`sha` in the approve body, `head` in the job diff); above local
      a different commit is refused;
    - the ignored-file clash check also refuses a change that adds a file under a path that is an ignored file or a
      symlink in the owner's checkout;
    - a test forge (`FORGE_TEST_RUNTIME=1`) without both `FORGE_TEST_GH` and an absolute `FORGE_TEST_GITHUB` fails
      every GitHub step; the manual run sets `FORGE_REAL_GITHUB=1` (item 19 updated);
    - the never-ship list is also checked against the GitHub address forge pushes to; origin URLs lose their
      `user:password@` in messages; a PR landing twice (after a crash) counts once; the creation confirm names the
      repository and the commit count the dialog showed (`confirmCreate: { slug, commits }`);
    - release git ignores the owner's global and system git config (`GIT_CONFIG_GLOBAL=/dev/null`,
      `GIT_CONFIG_NOSYSTEM=1`, an identity `url.https://github.com/.insteadOf`), and reads origin with `git config`
      rather than `remote get-url`, so url rewrites cannot redirect a push.
*   `ASK_WAIT` and `LEAD_STUCK` are the prefixes without the colon ("waits for your Ship it", "goes back to the
    lead"); the texts the owner reads are as in "Exact strings".
*   `Raise` also returns `commits` (with `create`) and `localOtherCount` (the list holds at most 10).
*   `Jobs::merge` refuses a job whose review starts with `landed` before anything else ("this task is already on
    GitHub").
*   The unit fixture uses a stand-in forge CLI: the real `review-tier` (so `temper::touches` is the real matcher), and
    `verify`/`gate` that pass and record `FORGE_BASE`. Real verify and gate on a shipping task are covered by the e2e
    test.
*   The video is recorded by `release.e2e.ts` itself (not by hand over the MCP server; run it with
    `FORGE_E2E_EVIDENCE=1` to rewrite the evidence) and also shows the `waiting.github` banner and Accept; the Release
    screenshots show that banner.
*   A landed task's note reads "Landed: pull request #N merged on GitHub".

### Not tested

*   Real GitHub and real `gh` (by design: the manual run of item 19).
*   The second setup fix above local (`prove_work` compares with `HEAD` above local; no test).
*   The in-place refusal for a team worker with `isolation: inplace` (tested for a solo agent and a rule job), and the
    five ship routes refusing an agent caller (enforced in each handler and by the tool server's allowlist, which has
    no ship route; no dedicated test).
*   `gh` hanging (the 2-minute kill), and network failures other than `gh` exiting non-zero.

--------------------------------------------------------------------------------

*Drafted with EGM*
