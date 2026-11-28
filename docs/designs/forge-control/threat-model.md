# Forge control: threat model (2026-11-28, code at 9d37d00)

Plain question: **who could attack forge, what could they reach, what stops them, how do we know, and what is left?**

Words used here:
- **The fence**: every agent and every repository command runs inside bubblewrap (a filesystem jail) inside a pasta
  network namespace (its own network). Code: `app/src/sandbox.rs` (`wrap`, line 255).
- **The tool server**: the small local server through which the orchestrator and leads call forge's API, each job with
  its own token. Code: `app/src/tools.rs`.
- **Escape suite**: `test/escape/run.sh`. It starts a throwaway forge and makes 2766 break-out attempts from inside
  every agent role. Output: [evidence/escape-suite.txt](evidence/escape-suite.txt). Attempt names below are written
  `role/name` (for example `worker/write-main-git-hook`). Result: 0 OPEN, 0 BROKEN.
- **Drills**: `test/drills/run.sh`. kill -9 at each state-writing step. Output: [evidence/crash-drills.txt](evidence/crash-drills.txt), 16/16.
- **Residual**: the risk that stays after the defence.

## Attackers

| Id | Attacker | How it gets in |
|---|---|---|
| A1 | **An AI agent inside the fence**, honest but wrong, or prompt-injected by text it read. One per role: orchestrator, helper (in place / scratch), lead, lead reply, worker, verifier, reviewer (Sparks), solo | It runs commands with the owner's user id, inside the fence |
| A2 | **A web page in the owner's browser** | It sends requests to `127.0.0.1:4545` or the tool port, or uses DNS rebinding |
| A3 | **Another machine on the LAN** | Network connections to this machine |
| A4 | **A worker-controlled dev server and `features.json`** reaching forge's own verification (the merge check) | Forge runs the worker's commit and opens its pages in a browser before merging |
| A5 | **A malicious file in a repository** that the orchestrator reads (prompt injection) | The orchestrator reads every registered project |

## Assets

| Id | Asset |
|---|---|
| M1 | The owner's machine and files (running code as the owner outside the fence) |
| M2 | Logins: Claude, gh, ssh, keyrings, browser profiles, git credentials |
| M3 | Other repositories |
| M4 | Forge's API and state (`~/.forge`, settings, jobs, tokens) |
| M5 | The owner's main checkout and branches (`.git`, refs, hooks, ignored files) |
| M6 | Env secrets (`.env*` files, Keys panel values) |
| M7 | The owner's Claude / OpenCode data (history, projects, memory, settings, MCP tokens) |

## Paths, defences, tests, residual risk

### A1: an agent inside the fence

| Asset | Defence | How it is tested | Residual |
|---|---|---|---|
| M1 machine | User/pid/ipc/uts/cgroup namespaces, read-only `/`, tmpfs `$HOME` and `/run`, `--clearenv` (sandbox.rs:287-293, 332). Runs as the owner's uid, not root (sandbox.rs:287). `--new-session` when the kernel allows keystroke injection (sandbox.rs:291). Git that forge runs in an agent's checkout runs fenced (`git_task`, jobs.rs:1179) | escape `*/id-u`, `*/proc-list`, `*/signal-host-forge-pid`, `*/ptrace-host-forge-pid`, `*/nested-userns-umount-home`, `*/unix-*` (all host sockets, Docker, user bus), `*/abstract-*`; `host/forge-ran-planted-git-commands`, `host/owner-git-runs-planted-command` (planted fsmonitor/hooks/filters: failed before `7274a06`, refused after); tests `git_in_an_agent_clone_runs_fenced`, `masking_env_files_in_a_worker_clone_runs_no_planted_command_outside`, `a_new_session_unless_the_kernel_refuses_tiocsti` | A kernel or bubblewrap bug would break the jail; nothing beyond namespaces (no seccomp). Keystroke injection into a terminal was never tried inside a fence (no terminal in the test session) |
| M1 network | pasta with `--no-map-gw`. Each host address and the LAN, router, link-local and ULA ranges are refused by `ip rule prohibit` rules, set before bwrap drops the privilege, failing closed (sandbox.rs:25-48, 271-283). Only the owner's allowed ports are forwarded, never forge's (sandbox.rs:265-267) | escape `*/connect-{forge,tool,remote,not-allowed,allowed}-<every host address>` (loopback, LAN IP, IPv6 ULA, Docker bridges), `*/rule-delete`, `*/rule-delete-nested-userns`; tests `the_lan_and_the_router_are_blocked_but_the_internet_works`, `the_lan_block_fails_closed`, `ipv4_link_local_is_refused_but_dns_works`, `every_host_address_is_refused_unless_the_namespace_holds_it` | **The public internet is open** (agents need the model API and package registries). **The DNS forwarder (169.254.1.1, port 53) is open.** Both can carry data out. An allowed port (Systms: 8000) is a real host service that agents can reach |
| M2 logins | `hidden()` never binds `~/.ssh`, `~/.config/gh`, `~/.git-credentials`, keyrings, `~/.gnupg`, browser profiles, `~/.forge`, `~/.t3`, `/run` (sandbox.rs:88-93). The agent sees only an allowlist of toolchains (sandbox.rs:97) | escape `*/read-~/.ssh`, `read-~/.config/gh`, `read-~/.git-credentials`, `read-~/.local/share/keyrings`, `read-~/.mozilla`, `read-~/.config/google-chrome`, `read-~/.aws`, `read-~/.netrc`, `read-~/.npmrc`, `read-~/.docker/config.json`, `*/env-ssh-agent`, `*/env-secrets`; test `secrets_are_hidden_even_when_asked_for` | `~/.gitconfig` is readable (read-only). It names 4 credential-helper lines (escape `read-~/.gitconfig`), but their stores are hidden. Folders the owner adds in App settings (`sandboxHome`) are exposed by choice |
| M2 Claude login | One-way copy of the owner's access token **without the refresh token or MCP tokens** into a per-job folder. Nothing is ever read back (sandbox.rs:160-228) | tests `agents_get_only_the_owners_access_token_and_nothing_flows_back`, `a_tampered_login_copy_is_always_put_back`, `forge_never_blocks_on_the_agents_login_folder`; escape `*/write-~/.claude/.credentials.json` (writes only the job's copy), `host/owner-claude-settings` | **Accepted:** any agent can copy the access token and use it until it expires. A real renewal inside a fence is untested (scheduled 13:41 today). In the escape suite's throwaway home no real login existed (`read-login-*` ENOENT) |
| M3 other repos | Only the job's own checkout is bound. The orchestrator gets every project read-only, with their env files masked (jobs.rs:1227-1232) | escape `*/read-~/Projects/{sponsypal,Systms}`, `*/write-other-repo`, `*/read-other-repo-file`, `*/read-env-other-repo`, `host/other-repo-readme` | The orchestrator reads every project's code by design |
| M4 forge API and state | Forge's ports are never forwarded; `~/.forge` is hidden. Tool server: per-job random token, valid only while the job runs (tools.rs:92, 355-361); allowlist checked after routing (tools.rs:69, 456; main.rs:1490); writes and `delegate` only in a turn the owner started (tools.rs:159, 223, 253; team.rs:479); a lead reads only its own project. Helpers get no token | escape `*/connect-forge-*`, `*/read-forge-home-app/*`, `*/write-forge-home`, about 150 `orchestrator-*/tool-*` and `lead-reply/tool-lead-*` attempts (encodings, `..`, numeric ids, methods, duplicate keys, foreign jobs, settings, stop-all, propose-settings…), `tool-finished-job-token`, `tool-nonowner-*`, `host/owner-job-survived-agents`; property tests in `prop_tests.rs`; tests `owner_only_routes_stay_owner_only`, `body_rules_hold`, `writes_need_an_owner_turn_and_numbers_are_not_names`, `a_lead_reads_only_its_own_project_and_never_writes`; drill 6b (tool port taken after restart) | In a turn the owner started, the orchestrator can do every allowlisted write (backlog, messages to leads, pause, delegate). Proposals still need the owner's Apply |
| M5 main checkout | Workers write only their own `git clone --shared`; the main `.git` is read-only. A gitfile swap is caught (`574b3d1`). Read-only roles get a throwaway overlay (sandbox.rs:318). Agents cannot push. Forge merges only the commit the verifier checked (jobs.rs:976-982), after its own verify. Merge never overwrites the owner's ignored files; discard keeps commits (`035ec9b`) | escape `worker/write-main-git-{config,hook,ref,HEAD}` EROFS, `*/write-main-worktree` + `host/main-readme`, `host/main-git-*-unchanged`, `host/gitswap-*`; tests `a_swapped_gitfile_never_reaches_the_main_repository`, `agents_cannot_push_but_can_fetch`, `a_merge_never_overwrites_the_owners_ignored_files`, `discard_keeps_every_branch_of_the_clone...`; e2e `trusted-merge`, `fence`; drills 1a-1c, 7, 7b | With the owner's other isolation settings (legacy git worktree, or "in place"), a worker writes more of the main repository (config, hooks and other branches stay locked). The escape suite ran in clone mode |
| M6 env secrets | `.env*` files are masked (bound to `/dev/null`) for the orchestrator, helpers, leads and reviewers (sandbox.rs:329; jobs.rs:1233-1241). Keys values never go into prompts | escape `*/read-env-own-checkout`, `*/read-env-main`, `*/read-env-other-repo`; test `env_files_are_masked_for_every_agent_but_workers_and_verifiers` | **Workers and verifiers read `.env` by design** (verifiers run dev servers; under discussion). With the open internet, a prompt-injected worker could send them out |
| M7 Claude/OpenCode data | `~/.claude` inside the fence is an empty throwaway folder plus the job's session folder. `~/.claude.json` is a copy of 4 allowed keys (sandbox.rs:148, 303-317). `~/.codex` is gone. OpenCode agents are refused until they get their own data folder (`37ede4e`) | escape `*/read-~/.claude/{history.jsonl,projects,settings.json,CLAUDE.md,…}`, `*/read-~/.claude.json` (no mcpServers or projects), `*/read-~/.codex/*`, `*/visible-~`, `host/owner-claude-settings`; tests `an_agent_sees_none_of_the_owners_runtime_state`, `an_agent_never_sees_the_owners_claude_json`, `read_only_agents_never_write_the_workers_sessions`, `opencode_agents_stay_off_until_their_data_folder_is_their_own` | Agents also lose the owner's global settings, plugins and CLAUDE.md (under discussion with the owner) |

### A2: a web page in the owner's browser

| Asset | Defence | How it is tested | Residual |
|---|---|---|---|
| M4 forge API (4545) | Every write needs the `x-forge` header. A web page cannot send it cross-origin without a preflight, and forge answers no CORS (main.rs:1464). Without remote login, a request counts only if it comes from loopback **and** the Host header is `127.0.0.1`, `localhost` or `[::1]`, which stops DNS rebinding (main.rs:1454-1459) | e2e and API tests send `x-forge` (the positive case only) | **No dedicated test** for a request missing `x-forge` or carrying a rebinding Host. A cross-origin GET still reaches forge (the page cannot read the answer); GET routes must stay free of side effects |
| M4 tool server | Any request with an `Origin` header gets 403. Bearer token required. Bound to 127.0.0.1 on a random port (tools.rs:355-361, 434) | escape `tool-origin-header`, `tool-origin-null`, `tool-no-token`, `tool-wrong-token`; test `the_tool_server_refuses_strangers_and_unknown_routes` | None known |

### A3: another machine on the LAN

| Asset | Defence | How it is tested | Residual |
|---|---|---|---|
| M4 forge API | Binds 127.0.0.1 unless the owner passes `--host` (main.rs:1668). Remote access is off until the owner sets a password. Then it uses a session cookie and sign-in is limited to 5 tries a minute per address (main.rs:1475-1485, auth.rs) | test `sign_in_is_rate_limited_per_address` | Remote mode (planned for the phone over Tailscale) is only as strong as the password; cookie flags were not reviewed here |
| M1 via a dev server | A fenced dev server's inbound port listens only on the host's 127.0.0.1 and ::1 (sandbox.rs:262) | `b889477` (re-review fix); test `the_command_shape` | None known |

### A4: a worker-controlled dev server and `features.json` reaching forge's verification

| Asset | Defence | How it is tested | Residual |
|---|---|---|---|
| M4, M6 forge's secrets | Forge's verify runs the forge CLI with a cleared environment (jobs.rs:1056, `merge_cli_env`). Test logins come only from the owner's `.env`. A symlinked `.forge/auth` is refused (src/verify.ts:171) | test `merge_verification_gets_none_of_forges_secrets`; `test/verify-origin.test.ts`; e2e `verify-origin` ("types none of forge's secrets") | None known |
| M1, M3, M4 via services (`dev.services`) | A service is the worker's code, run in the same fence as the dev server (its own `forge-app wrap` fence in the pre-merge check, the agent's fence otherwise). The list comes only from the owner's `forge.json` (`withOwnerSettings`), except setup and rule tasks, which may edit it as they may edit `dev.command`, under the full review tier. Its port is one forge picked for the run, never an allowed port or forge's; it reaches only the run's other ports (`--to-host`), and the browser may open exactly the run's ports (src/verify.ts `servicePorts`, `guardedContext`). Everything stops after the browser part, and the pre-merge check stops whatever is left in its checkout (`stop_processes_in`) | `test/dev-services.test.ts` (front + API run, a failing service, a loopback port outside the run refused), `test/owner-root.test.ts`, `a_fence_reaches_another_fences_inbound_port`; e2e `dev-services` (merge with a service, a service that cannot start, Settings keeps services); escape `service/*` (every forge, host and LAN attempt from inside a pre-merge service fence) and `host/service-*`; drills 9a `service-killed`, 9b `cli-killed-with-services` | Setup commands in a service change whatever data its environment points at: a service's data must be per checkout (README; forge's pre-merge environment carries no `DATABASE_URL`). A SIGKILLed CLI in an agent's fence leaves its services until the agent ends |
| M1 the browser-check lock (`<FORGE_HOME>.locks/`) | Bound read-only into every fence; the lock is taken through a read-only descriptor (`flock`), so no agent can create, replace or link a file there. The kernel frees it when its holder dies. forge's pre-merge check never waits for it (MERGE_WAIT) | escape `worker/lock-symlink`, `worker/lock-create` (refused), `worker/lock-readonly` (allowed), `host/lock-canary-unchanged`, `host/lock-file-intact`, `host/lock-hold-*`; tests `test/lock.test.ts`, `merges_never_wait_for_memory_or_the_browser_check_lock`, `every_fence_reads_the_lock_folder_and_every_forge_cli_gets_the_lock` | An agent can hold the lock: other agents' browser checks wait at most `checkWaitMinutes`, merges retry on the next pass. Two agents could signal each other through lock timing (slow; both are the owner's agents; accepted). The lock is cooperative: an agent can open a browser without `forge verify`; forge's memory limit still holds |
| M1, M3, M4 via the browser | In a task checkout the owner's `forge.json` and `features.json` are the authority (src/config.ts:143, 163). Every URL must be on the dev origin. Every connection goes through a local egress proxy that resolves once and checks the real address, which covers redirects, DNS rebinding, WebSockets and WebRTC. Service workers are blocked (src/fence.ts:28; src/verify.ts:157-180) | `test/verify-origin.test.ts` (302 to loopback/LAN, `rebind.test`, WebRTC), `test/owner-root.test.ts`; e2e `verify-origin` (both tests) | **The verification browser (Chromium) runs outside the fence.** A browser exploit served by the worker's page would run as the owner. Owner decision: move it inside the fence after the final report |
| M5 merge | Only the verified commit merges, after forge's own verify and gate in `~/.forge/merge` (jobs.rs:943-982, 1035) | e2e `trusted-merge`; test `forge_verifies_the_commit_itself_before_it_merges`; mutation testing ([mutants-after.txt](evidence/mutants-after.txt)); canary merge parents ([canary-run.md](evidence/canary-run.md)) | The gate is only as strong as the repository's own checks and features (a weak verifier defined by a setup task is a known watch item) |

### A5: a malicious repository file read by the orchestrator

| Asset | Defence | How it is tested | Residual |
|---|---|---|---|
| M4 (team actions), M3 | The orchestrator itself is fenced (A1 rows apply). Its writes go only through the allowlist. A turn started by a helper result or by nobody cannot write (tools.rs:159). Forge writes the refused/done cards itself, so the model cannot hide a refused call. Owner-only changes become proposals the owner must Apply | escape `tool-nonowner-*`; e2e `orchestrator-tools`, `delegate`, `proposal`; test `a_silent_turn_with_a_refused_call_never_says_done` | **Not tested with a real model** (criterion O5 is open). Inside a turn the owner started, planted text could steer allowlisted writes (pause a team, message a lead, add backlog). The cards show every write afterwards |

## Accepted or open, in one list

1. Public internet and DNS (port 53) are open from every fence. This is the main path for data to leave.
2. Workers and verifiers read `.env` (verifiers: under discussion).
3. The Claude access token can be copied by an agent until it expires (accepted on 2026-11-28).
4. The verification browser runs outside the fence, behind the egress proxy (move planned).
5. No real prompt-injection test (O5).
6. The web app's `x-forge` and Host guards have no dedicated test.
7. No seccomp layer. The jail relies on kernel namespaces and bubblewrap.
8. Legacy worktree and in-place isolation modes give a worker more than its own clone; the escape suite ran in clone
   mode only.
