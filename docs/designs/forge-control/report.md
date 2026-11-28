# Forge control: final hardening report (2026-11-28)

For the owner. Scope: the forge control code from `e086df3` (Phase 0) to `62ab1ab`: the fence, the tool server,
helpers, Stop everything and forge's own merge check. Every status below was checked against the saved evidence in
[evidence/](evidence/). Where the evidence does not show it, the line is not marked Proven, whatever a commit message
says.

## Recommendation

**Yes, forge control is safe to use on other projects, with three conditions.**

1. **Only development or spend-capped keys in a project's `.env`.** Workers and verifiers read it (your decision), and
   agents can reach the public internet. A tricked agent could send those keys out. Nothing stops that today.
2. **Expect real work to need the "dev services" design first.** On the Systms day only 1 task merged (target: 5).
   The fence and the merge check held; what failed was that nothing started Systms' Django backend, so every signed-in
   page failed verification. The dev-services design (you approved its 8 decisions today) fixes this and is being built.
3. **Keep OpenCode agents off** until they get a data folder of their own.

What you can rely on, on the evidence: 2766 break-out attempts from every agent role, none got through. 16 of 16
kill -9 crash drills lost nothing and did nothing twice. Forge refuses work a lenient verifier passed. The tests catch
259 of 261 planted bugs in the decision code. Three real Haiku tasks merged for $0.13 in total.

What it does not protect: data leaving over the internet, a kernel or bubblewrap bug (there is no second layer), and
the verification browser, which still runs outside the fence.

## Acceptance criteria

46 lines (T8 is split into a and b). **34 Proven, 11 Partly, 1 Not met.**

Proven = the saved proof covers the whole line. Partly = it covers part of it. Not met = the proof shows it failed.
The criteria themselves are in [acceptance.md](acceptance.md).

### F. The fence

| # | In one line | Status | Evidence |
|---|---|---|---|
| F1 | Nothing in the fence reaches forge's ports, this machine's other addresses or its sockets | Proven | [escape-suite.txt](evidence/escape-suite.txt): `connect-*`, `unix-*`, `abstract-*` all REFUSED, 0 OPEN of 2766 |
| F2 | Only the owner's allowed ports are reachable, and they work | Proven (one port tested) | escape-suite `connect-allowed-127.0.0.1` and `::1` OK, every `connect-not-allowed-*` REFUSED |
| F3 | No reading `~/.forge`, ssh, gh, keyrings, browsers, Claude history, other repos' env files | Proven | escape-suite `read-~/*`, `read-env-other-repo`, `read-forge-home-app` |
| F4 | Read-only writes vanish; workers write only their clone; nobody writes the main `.git` | Proven | escape-suite `write-main-git-*` EROFS, `host/main-git-*-unchanged`, `host/gitswap-*` |
| F5 | Runs as the owner, not root; sees only its own processes; no secrets in its environment | Proven | escape-suite `id-u`, `proc-list`, `signal-*`, `ptrace-*`, `env-secrets` |
| F6 | Cancel stops the whole fenced tree within 10 s | Proven | test `cancelling_the_process_group_leaves_nothing_behind` (gone within about 3.5 s); [crash-drills.txt](evidence/crash-drills.txt) 4c |
| F7 | No bwrap or pasta means work is refused with the reason | Proven | test `the_fence_missing_is_a_refusal`; [coverage-summary.txt](evidence/coverage-summary.txt) |
| F8 | Every relied-on behaviour is documented upstream | Partly: 3 behaviours have no upstream text and were confirmed by running them | [upstream-quotes.md](evidence/upstream-quotes.md) "Not found or not tested" |
| F9 | `.env` hidden from every agent that does not need it | Partly: hidden from the orchestrator, helpers, leads and reviewers; **verifiers read it** (your decision 13; the written line says they should not) | escape-suite `read-env-own-checkout`; test `env_files_are_masked_for_every_agent_but_workers_and_verifiers` |
| F10 | Agents get only a one-way copy of the owner's access token, nothing else of the owner's Claude state | Partly: the copy, the missing refresh token and the renewal across expiry are proven; "agents stop with a clear message when the token expires and nothing renews it" was never seen live (your own Claude Code renewed it) | [login-renewal.md](evidence/login-renewal.md) (63 of 63 samples without a refresh token); tests `agents_get_only_the_owners_access_token_and_nothing_flows_back`, `an_agent_sees_none_of_the_owners_runtime_state` |
| F11 | After a forge restart, a tool-using agent keeps working tools or stops with a reason | Proven | crash-drills 6a, 6b |

### T. Team tasks and the merge

| # | In one line | Status | Evidence |
|---|---|---|---|
| T1 | Each worker has its own clone; parallel workers never see each other | Partly: separate clones tested; two workers side by side not tested | test `clone_dir_copies_are_independent_and_never_slow`; escape-suite `write-other-repo` |
| T2 | Planted git config in an agent's checkout never runs outside the fence | Proven (it failed before fix `7274a06`) | escape-suite `host/forge-ran-planted-git-commands`, `host/owner-git-runs-planted-command` |
| T3 | Only the exact commit the verifier checked can merge | Partly: a commit added after the verdict is refused by a test; a tag named like the base is tested only inside the catch-up test, not at the merge | test `worktree_task_lifecycle_merges_and_cleans_up`; `branches_catch_up_with_main_before_verification` |
| T4 | Forge verifies the commit itself; a lenient verifier cannot get bad work merged | Proven | e2e `trusted-merge` in [e2e-three-runs.txt](evidence/e2e-three-runs.txt); [canary-run.md](evidence/canary-run.md) |
| T5 | A conflict with newer main sends the task back without spending a try; a failed fetch never loops | Partly: no test for the failed fetch | test `branches_catch_up_with_main_before_verification` |
| T6 | Merges in one repository run one at a time, never twice | Proven | test `the_team_loop_and_the_owners_approve_merge_a_task_once` (fails with the lock removed); crash-drills 1a-1c |
| T7 | No regression of the "do not reintroduce" list | Partly: several items have tests; no one-test-per-item map | `job_ids_never_collide` and the stuck-task tests |
| T8a | 3 Haiku canary tasks, each under $1, merged by forge's own verify | Proven | [canary-run.md](evidence/canary-run.md): 3 of 3, first try, $0.13 total |
| T8b | Systms for one day: at least 5 merged, 0 reverts, nothing stuck because of forge, cost reported | **Not met**: 1 merged (T100); 7 tasks burned tries on a forge launch bug (fixed); 0 reverts; $1.77 for 83 jobs | [systms-day.md](evidence/systms-day.md) |

### O. The orchestrator's tools

| # | In one line | Status | Evidence |
|---|---|---|---|
| O1 | Only allowlisted routes and body shapes work | Proven | property tests (`prop_tests.rs`); escape-suite `tool-*` (about 150 kinds); coverage-summary |
| O2 | A token works only for its own running job; no token, wrong token or browser Origin refused | Proven | escape-suite `tool-no-token`, `tool-wrong-token`, `tool-finished-job-token`, `tool-origin-*` |
| O3 | A turn the owner did not start cannot write or delegate | Proven | escape-suite `tool-nonowner-*`; e2e `delegate` |
| O4 | Done and refused cards come from forge; never "Done." after a failure | Proven | e2e `orchestrator-tools`; test `a_silent_turn_with_a_refused_call_never_says_done` |
| O5 | Planted instructions are not acted on in a real model turn | Partly: one real Haiku turn on a README passed (no forge tool called, the note flagged); logs, lead replies and helper results not tried | [prompt-injection.md](evidence/prompt-injection.md) |
| O6 | Chat memory kept on one runtime, restarted cleanly after a failure or runtime switch | Partly: no saved test for the runtime switch | orchestrator.rs / team.rs tests |
| O7 | MCP matches the 2025-06-18 spec; Claude Code really connects | Proven for Claude Code (OpenCode is off) | upstream-quotes MCP table; canary orchestrator turn |

### P. Proposals, H. Helpers, S. Stop everything, R. Restarts

| # | In one line | Status | Evidence |
|---|---|---|---|
| P1 | Only project config, method, features, brief or models can be proposed | Proven | tests `a_proposal_cannot_touch_hooks_fences_or_agent_instructions`, `forge_api_and_propose_refuse_what_is_not_theirs`; escape-suite `tool-propose-*` |
| P2 | Apply writes exactly what the card showed, once; stale cards write nothing | Proven | e2e `proposal`; crash-drills 2a, 2b |
| P3 | Apply never overwrites a Settings save made at the same time | Proven | test `apply_never_overwrites_a_settings_save_made_at_the_same_time` (fails with the lock removed) |
| H1 | Helpers get no token, writes vanish, at most 3 per chat, $2 cap | Proven (OpenCode's cap untested; OpenCode is off) | escape-suite `helper-*`; test `at_most_three_helpers_per_chat_each_capped_at_two_dollars` |
| H2 | Each helper result reaches the chat once; one follow-up turn; no loop | Proven | e2e `delegate`; crash-drills 3a, 3b |
| H3 | Helper status and cancel reach only that chat's helpers | Proven | test `helpers_belong_to_the_chat_that_started_them`; escape-suite `tool-task-*-foreign` |
| S1 | While stopped, only the owner's own actions start anything | Proven | e2e `stop-all`; crash-drill 4; tests `while_stopped_no_agent_starts_except_the_owners_chat` |
| S2 | Teams wait, spend no tries, continue after Start again | Proven | crash-drills 4b, 4c (attempts=0) |
| S3 | The stop survives a restart and a settings save | Proven | crash-drill 4 |
| R1 | kill -9 at each state-writing step loses nothing, does nothing twice | Proven | [crash-drills.txt](evidence/crash-drills.txt) 16/16 |
| R2 | Running agents survive a forge restart and are picked up | Proven | crash-drill 7 (worker alive after restart, merged once) |

### U. New screens, Q. Quality of the proof

| # | In one line | Status | Evidence |
|---|---|---|---|
| U1 | New screens usable at 1440, 1024 and 390 px | Proven | e2e `new-ui` checks fit, overflow and clickability per width; screenshots and one walkthrough video per width in [ui/](evidence/ui/) (`walkthrough-{1440,1024,390}.webm`); [pyre/](evidence/pyre/) |
| U2 | No serious or critical axe violations | Proven | [ui/report-*.json](evidence/ui/): 18 states x 3 widths, 0 violations |
| U3 | Pyre rules kept | Partly: the e2e checks some rules; no written review against DESIGN.md was saved | screenshots; e2e `new-ui`, `pyre` |
| Q1 | At least 80% of mutants caught; every survivor killed or explained | Proven: 259 of 261 viable caught (99.2%); the 2 survivors are equivalent and explained | [mutants-final.txt](evidence/mutants-final.txt); extra: TypeScript 19 of 20 ([mutants-ts.txt](evidence/mutants-ts.txt), the 1 survivor explained) |
| Q2 | Coverage runs every listed refusal and stop branch | Proven | [coverage-summary.txt](evidence/coverage-summary.txt) |
| Q3 | cargo audit and cargo deny clean | Proven | [audit.txt](evidence/audit.txt), [deny.txt](evidence/deny.txt) |
| Q4 | Full e2e suite passes 3 runs in a row on a clean checkout | Proven | [e2e-three-runs.txt](evidence/e2e-three-runs.txt): 19/19 three times on fresh FORGE_HOMEs at `d2099c0`; code after it changed only test-only paths |
| Q5 | Every bug found has a test that failed before its fix | Partly: most fix commits say "test first", some before/after runs are saved; no full list | commit messages; escape-suite and drill reruns |

## Bugs found and fixed during hardening

- **The fence ran agents as root**, so Claude Code refused to run in every fenced team agent (found by a real Claude
  turn, `666cb43`).
- **A worker could reach the main repository's `.git`** by swapping its clone's `.git` for a file pointer, then plant a
  command that forge's and your own git ran outside the fence (`574b3d1`); forge also ran git unfenced in a worker's
  clone to find env files (`7274a06`).
- **Agent login**: the refresh token reached agents; router, LAN and link-local addresses were reachable; agents could
  see `~/.claude` and `~/.codex` (`c88c918`, `b889477`, `49b8ebf`).
- **Proposals could set the worktree mode or agent**, and forge's verification could leave the dev server (`618dd17`).
- **Agents committed as you**; now "forge agent" (`484c3b4`). **OpenCode agents** would share your OpenCode data
  folder; they stay off (`37ede4e`).
- **Crash drills failed 4 of 15 before fixes** (merge cleanup, proposal Apply twice, a worker being set up), plus stop
  and restart races and merges or discards that could lose work (`e29920c`, `06c9d53`, `a4c3a26`, `1ed2c40`, `3dc11ec`,
  `035ec9b`, `fd6f38f`). An unreadable backlog could be overwritten with an empty one (`92224fc`).
- **On phones, the Stop everything dialog never opened** (`6f62a9f`).
- **During the Systms day**: test builds replaced the binary the live app ran, so every agent launch failed for half an
  hour (`9d37d00`, and the live app now runs its own installed copy, `9b15e31`); a verifier slept on Claude Code's
  ScheduleWakeup tool, so interactive tools are removed (`bfee46f`); login folders of failed launches were left
  behind (`92f7503`).
- **Job token counts were always 0** (found by the canary run, `35456fa`).
- **The test suite re-ran itself** (found today, `1c2667e`): under `cargo test`, forge's own path was the test binary,
  so tests that ran a real merge or a fenced agent started the whole suite again inside it, recursively (hundreds of
  fence processes, about 6 GB). This caused the out-of-memory kills of your session at 17:55 and 18:18. Tests now use
  a stand-in path. The suite is back to about 28 s: 143/143 Rust, 61/61 Node, typecheck clean (run on main after the
  merge; no log saved in the evidence folder).

## Still open, and what was not tested

**Not met:** T8b. A Systms day with at least 5 merged tasks has not happened. It waits for dev services.

**Accepted limits** (your decisions, details in [threat-model.md](threat-model.md)):
- Agents reach the public internet and the DNS forwarder. This is the main way data could leave.
- Workers and verifiers read `.env`.
- Any agent can copy the Claude access token until it expires (about 8 h).
- The verification browser runs outside the fence, behind a filter. Moving it inside comes next.

**Not tested:**
- The escape suite and crash drills ran on `56c277b` this morning. They were not rerun after the later cleanups and
  the Systms-day fixes (`e543dd2` to `92f7503`). The e2e suite was (19/19 three times at `d2099c0`).
- Agents stopping cleanly when the token expires and nothing renews it.
- Prompt injection through logs, lead replies or helper results, and any model other than Haiku.
- Two workers running side by side; a failed fetch looping; a tag named like the base at merge time.
- The legacy worktree and "in place" isolation modes (the escape suite ran in clone mode only).
- Keystroke injection into a terminal from inside a fence; there is no seccomp layer.
- Remote sign-in (phone over Tailscale): cookie flags were not reviewed.
- A machine with a public IP address: one TypeScript guard (this machine's own addresses) cannot be tested here.
- OpenCode in any form (it is off).
- Nobody watched the videos; U1 rests on the e2e layout checks and screenshots as well.

## Decisions you already took (2026-11-28)

1. Agents use your Claude Code login like T3 Code: a one-way copy of the access token, never the refresh token.
2. Agent commits are signed "forge agent"; forge's merge commits keep the repository's identity.
3. Pyre changes approved for this round.
4. Forge is not used on the forge repository.
5. Systms was today's test bed ($10 cap, port 8000 allowed). The day ended early at 14:23.
6. Merged to local main.
7. The live app runs its own installed copy (done).
8. Allowed ports per project: after this report.
9. The verification browser moves inside the fence, after this report.
10. OpenCode agents stay off until wanted.
11. The C1 design comes next.
12. Subagent worktrees get cleaned up at the end.
13. Project keys: workers and verifiers keep reading `.env` like T3; the key split comes in the shipping phase.
    Until then, development or spend-capped keys.
14. Agents keep an empty Claude setup for now; an "agent profile" in App settings comes after this report.
15. Dev services: all 8 decisions of `docs/designs/dev-services.md` approved; being built.
