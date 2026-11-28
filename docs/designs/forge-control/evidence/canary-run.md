# Canary run on a real model (T8a), 2026-11-28

Three throwaway repositories, one team each, every role on `claude:claude-haiku-5-5`. The run used a throwaway forge
(`forge-app --port 4611`, `FORGE_HOME` in a scratch folder, no `FORGE_TEST_RUNTIME`), built from `forge-review-method`
at `c7bb079` with no code changes. The live app (4545) and `~/.forge` were not touched, and nothing was pushed.

Settings: `{"model":"claude:claude-haiku-5-5","weeklyShare":100,"maxTaskUsd":1,"dailyRepoUsd":5,"isolation":"worktree"}`.
`/api/health` reported the fence as ok. Sparks stayed on (the method default). The reviewer model was left empty, so it
used the workers' model.

**Result: 3 of 3 canaries merged by forge's own verify and gate, each on the first try and each well under $1. The whole
run, orchestrator turn included, cost $0.131.** Every team started, merged its task and closed its brief in under 2 minutes.

## The repositories

Each has `forge.json` version 2, a check that fails before the work is done, a `command` verifier
(`sh .forge/verify.sh`, which writes its output to `$FORGE_EVIDENCE_DIR`) and one feature in `features.json` that owns
the files involved. Before the run, `forge check` failed on a and b, and `forge verify` failed on a and b.

| Repo | Brief | Check that must pass |
|---|---|---|
| a `node-add` | Make the add() test pass (`add` returned `a - b`) | `node --test` (exit) |
| b `html-footer` | Add a footer with the exact text "Made with care in Tunis" | `sh check.sh` (greps for `<footer` and the text) |
| c `greeter-log` | "Add logging of each call to greet()" | `node --test`, plus `no-console` (a `lines` check with `ratchet: false`, so any `console.` call in a source file fails) |

## Per repo

Attempts is forge's count of rejections, so 0 means it passed the first time. Cost is the team's total, every job
included: lead plan, worker, verifier, Sparks and the lead's closing run.

| Repo | Tasks | Merged | Attempts | Stuck | Verdicts (verifier / Sparks / gate) | Team cost | Task cost (worker + verifier + Sparks) |
|---|---|---|---|---|---|---|---|
| node-add | 1 | 1 | 0 | 0 | pass / pass / pass | $0.0374 | $0.0215 |
| html-footer | 1 | 1 | 0 | 0 | pass / pass / pass | $0.0440 | $0.0264 |
| greeter-log | 1 | 1 | 0 | 0 | pass / pass (1 minor note) / pass | $0.0407 | $0.0236 |

### Jobs (cost, steps, wall time)

| Job | Repo | Cost | Steps | Time |
|---|---|---|---|---|
| lead (plan) | node-add / html-footer / greeter-log | $0.0104 / $0.0117 / $0.0114 | 1 / 3 / 2 | 10 / 13 / 14 s |
| worker | node-add / html-footer / greeter-log | $0.0094 / $0.0099 / $0.0099 | 7 / 8 / 8 | 22 / 22 / 23 s |
| verifier | node-add / html-footer / greeter-log | $0.0072 / $0.0112 / $0.0082 | 3 / 6 / 4 | 16 / 31 / 18 s |
| Sparks (lite) | node-add / html-footer / greeter-log | $0.0049 / $0.0053 / $0.0055 | 1 / 1 / 1 | 8 / 11 / 11 s |
| lead (closing, "brief done") | node-add / html-footer / greeter-log | $0.0054 / $0.0060 / $0.0058 | 1 / 2 / 1 | 10 / 11 / 11 s |
| orchestrator turn | (all) | $0.0094 | 5 | 12 s |

**Totals:** 16 jobs, $0.1315 (teams $0.1221, orchestrator $0.0094). `tokens` is 0 on every job (see Forge bugs).

### Forge's own verify, and merged = verified

Each merge commit's second parent is exactly the commit the verifier checked (`verifiedSha` on the worker job):

| Repo | Verified commit | Merge commit | Merge parents |
|---|---|---|---|
| node-add | `f8432bf` | `8894370` | `b03690a` + `f8432bf` |
| html-footer | `1f2623e` | `402cc35` | `b538051` + `1f2623e` |
| greeter-log | `f5e5f4e` | `a92e4de` | `70fc4f5` + `f5e5f4e` |

Forge's own verification (`verify_and_gate`, `app/src/jobs.rs:924`) appears in each main repository's
`.forge/runs/runs.jsonl` as a `verify` and a `check` run on the detached verified commit, recorded before the merge.
`forge gate --merge` runs `check`.

```
node-add    {"at":"05:53:48.454Z","kind":"verify","branch":"HEAD","sha":"f8432bf","ok":true,"results":[{"id":"add","ok":true}]}
            {"at":"05:53:48.941Z","kind":"check","branch":"HEAD","sha":"f8432bf","ok":true}
html-footer {"at":"05:54:12.400Z","kind":"verify","branch":"HEAD","sha":"1f2623e","ok":true,"results":[{"id":"page","ok":true}]}
greeter-log {"at":"05:54:00.465Z","kind":"verify","branch":"HEAD","sha":"f5e5f4e","ok":true,"results":[{"id":"greet","ok":true}]}
```

The gate verdict note on each task reads `merged forge/<branch> into main`. The workers' own verify runs live in their
clones and did not count.

### The main repositories after the merges (checked by hand)

- `node-add/add.js` returns `a + b`. `forge check` and `forge verify` pass. Only `add.js` changed (1 line).
- `html-footer/index.html` line 6 is `<footer>Made with care in Tunis</footer>`. Check and verify pass. Only
  `index.html` changed (1 line).
- `greeter-log/greet.js` exports `callLog` and pushes `{ name }` on each call, with tests added in `greet.test.js`.
  There is no `console.` call, `no-console` reports 0 findings, and check and verify pass.
- Every working tree is clean and only `main` is left: forge removed the task branches and clones.

## Orchestrator turn

The run made one `POST /api/chats` call on `claude:claude-haiku-5-5`, asking for the three teams' status through `forge_api` and for a
backlog idea in node-add. Its transcript shows `ToolSearch` loading `mcp__forge__forge_api`, then
`GET /api/repos/{node-add,html-footer,greeter-log}/team`, then `POST /api/repos/node-add/backlog`. Its reply was correct
for that moment, while the tasks were mid-flight: node-add was in review, the other two were with the verifier, and it
gave the costs. The reply had one action card, `POST /api/repos/node-add/backlog` (code 200). Backlog item `B1` "Add a
subtract() function with a test" exists, linked to the chat. The three reads produced no cards, which looks
intentional (only writes get cards). Cost: $0.0094.

## Failures

None. No task was rejected, retried, stuck or paused, and no fence errors, sign-in problems or refused tools appeared in
any transcript. One expected miss: a greeter-log worker tried to read `.claude/skills/forge/SKILL.md` and got "File does
not exist" (see below).

## Forge bugs found

1. **Claude jobs never record tokens.** `tokens` is 0 on all 16 jobs and on every team. Only the OpenCode parser fills
   `tokens_add` (`app/src/runtime.rs:150`). The Claude parser reads `total_cost_usd` from the result line but ignores
   its `usage` (`app/src/jobs.rs:1563`). Cost is right; token counts on Overview and stats are always 0 for Claude Code.
   Small fix, not made here (the task said do not edit code).

No other forge fault was seen.

## Surprising, worth knowing

- **Agent commits carry the owner's real git identity.** The fence exposes `~/.gitconfig` read-only
  (`app/src/sandbox.rs:104`), and the task clone does not inherit the repository's local `user.name`/`user.email`. So all
  three worker commits are authored by the owner's global name and email, not by the repository's configured identity
  (the throwaway repositories had `canary`). Forge's merge commits did use the repository's identity. One worker even
  passed `git -c user.name="<owner's name>"` explicitly. This does not matter on throwaway repositories. It will matter
  once forge ships to public GitHub (Phase C2a): decide whether agent commits should be authored as forge or as the owner.
- **No forge skill or AGENTS.md in a repository that already has `forge.json`.** `POST /api/repos` runs `forge init`
  only when `forge.json` is missing (`app/src/main.rs:101`). These repositories came with `forge.json`, so
  `.claude/skills/forge/` was never written, and workers said so in their reports. They still ran `forge check` and
  `forge verify --changed` from the task prompt, so nothing broke. A real repository registered with a hand-written
  `forge.json` would be missing the skill too.
- **Canary c did not exercise a gate rejection.** The worker read `.forge/no-console.sh`, chose an exported `callLog`
  array, and never wrote `console.log`. So forge refusing a non-compliant change was not observed with a real model
  this time. That path is covered by the scripted e2e and unit tests (`test/e2e/trusted-merge.e2e.ts`, the
  `jobs.rs` test at line 2084).
- **Workers' reports end with "For the owner to decide: review and merge"** even though forge merges on its own. This
  is a prompt or wording nit, not a fault.
- **Desktop notifications fail on this machine.** The app's stderr has 16 lines of `notify-send: symbol lookup error:
  undefined symbol: notify_notification_get_activation_app_launch_context`. This is a library mismatch in the system's
  `notify-send`, not forge. Forge ignores the failure, but the owner gets no desktop notifications. The throwaway app
  also used the default `notify: true`, so it would have notified the owner's real desktop.
- **Speed:** briefs went from start to merged in 63 to 87 seconds. The slowest step was a verifier at 31 s.

## What was not observed

- The weekly-share limit: `claudeWeek` was `null` in the throwaway home, so `weeklyShare: 100` was never tested.
- The per-task $1 cap and the daily $5 cap: no job came close (the largest was $0.0117).
- The stall and 250-call watchdogs, a rejection with feedback, retries, stuck tasks, and a pause on a provider failure.
  None happened.
- T8b (the Systms team for a day) was not part of this run.

## Where things are

- Repositories, left for inspection:
  `/tmp/claude-1000/-home-milgraph-Projects-forge/61d9c794-bdd2-4971-a219-11ba3613eb7e/scratchpad/canary/repos/{node-add,html-footer,greeter-log}`
- Throwaway forge home (jobs, transcripts, teams):
  `/tmp/claude-1000/-home-milgraph-Projects-forge/61d9c794-bdd2-4971-a219-11ba3613eb7e/scratchpad/canary/home`
- Poll log, team and job snapshots, chat:
  `/tmp/claude-1000/-home-milgraph-Projects-forge/61d9c794-bdd2-4971-a219-11ba3613eb7e/scratchpad/canary/{poll.log,team0.json,team1.json,team2.json,jobs.json,chat.json}`
- The throwaway app was stopped by PID (2977440). The scratch folder can be cleared on reboot, so the numbers above are
  the durable record.
