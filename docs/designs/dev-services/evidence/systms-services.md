# Systms with dev services (Phase 4, item 26), 2026-11-28 20:33–23:12

The owner's real Systms project (Expo `mobile/` + Django `backend/`), live forge app (dev services deployed 20:33),
team on claude-haiku-5-5. Two runs: 20:37–22:21 with 2 agents, which ended when the machine ran out of memory (see
Memory), then 22:25–23:02 with 1 agent, stopped by the memory watch at 2.45 GB available.

## Result

| Measure | Result |
|---|---|
| Tasks merged by forge's own pre-merge check | **1**: T121 "Backend: deterministic decomposition steps when SYSTMS_ENVIRONMENT=verify has no key" (merge `b488667`). Target was 3 to 5: **not met** |
| Signed-in check with forge-started services | **passed**: see "The check" |
| Refused by forge's pre-merge check | T107 (its own proxy to a hard-coded port 8000) and T113 (README only; `mobile-test` failed with no message, see Open problems) |
| Total cost | **$3.63** for 66 jobs (cap $10) |
| Left listening at the end | nothing (`ss -ltnp`: no node, python, expo or chromium from Systms) |
| Team at the end | paused, `maxAgents` 1 |

## The `dev` object (applied with `PUT /api/repos/1/config`, only `dev` changed)

```json
"dev": {
  "command": "mkdir -p .forge/runs/tmp && cd mobile && CI=1 TMPDIR=$PWD/../.forge/runs/tmp EXPO_PUBLIC_API_URL=http://127.0.0.1:{port:backend} npx expo start --web --port {port:dev}",
  "url": "http://localhost:8081",
  "services": [{ "name": "backend", "command": "mkdir -p .forge/runs/uv-cache && cd backend && export DATABASE_URL=sqlite:///$PWD/db.sqlite3 SYSTMS_ENVIRONMENT=verify CELERY_TASK_ALWAYS_EAGER=1 OPENROUTER_API_KEY= CALENDAR_PROVIDER= DJANGO_DEBUG=1 DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1 UV_CACHE_DIR=$PWD/../.forge/runs/uv-cache && uv run --frozen python manage.py migrate --noinput && uv run --frozen python manage.py ensure_verifier_account && exec uv run --frozen python manage.py runserver 127.0.0.1:{port:backend} --noreload" }]
}
```

Differences from the design's example, and why:

* **`DATABASE_URL` is set, not unset.** `backend/systms/settings.py` reads the repository's `.env` itself
  (`os.environ.setdefault`), and Systms' `.env` has a non-empty `DATABASE_URL`. With `unset DATABASE_URL` the check
  backend would have used the owner's Postgres. Setting it to the checkout's SQLite file wins, because a variable that
  is already set beats `.env`.
* **`OPENROUTER_API_KEY=` and `CALENDAR_PROVIDER=` are set empty** for the same reason, so a check never calls a paid
  service (OpenRouter) or real Google. `DJANGO_DEBUG=1` and `DJANGO_ALLOWED_HOSTS` keep CORS and the hosts right
  whatever `.env` says.
* There is **no readiness URL field**: the design has none. Readiness is "answers `GET /`", and Django answers with a
  404, which counts (the logs show `GET / 404`, then the logins).

The settings save and forge's "Update forge setup" both left the owner's checkout with uncommitted tracked changes
(`forge.json`, then `.claude/skills/forge/SKILL.md` at 21:26, written by three "Update forge setup" jobs this run
did not start). Forge refuses to merge into a dirty checkout, so both were committed in Systms' `main` by hand
(`593bb42`, `ad92532`, local, not pushed).

## The check

* **Signed-in `today` through forge, with the backend forge started:** the owner's "Verify today" job (the same host
  path as the pre-merge check: the forge CLI with `FORGE_WRAP`, every command fenced) on Systms' `main`, twice:
  * `~/Projects/Systms/.forge/evidence/2026-11-28T19-36-08-739Z-verify/` (backend on port 34373): `today (phone)` ok,
    10 s in all; `services/backend.log` shows `POST /api/auth/login 200` and `GET /api/v1/today 200`. Video:
    `today--phone/video.webm`.
  * `~/Projects/Systms/.forge/evidence/2026-11-28T21-25-02-086Z-verify/` (backend on port 35733): the same, run again
    after the memory incident. Video: `today--phone/video.webm`.
* **Forge's own pre-merge check of a merged task:** T121, commit `1671b65`,
  `~/Projects/Systms/.forge/evidence/2026-11-28T21-46-01-711Z-verify/`: `break-it-down` (signs in as the breakdown
  account, breaks a task into steps, saves them), `backend` and `capture-inbox` passed. The backend was created from
  nothing in the fresh merge checkout (new `.venv`, packages downloaded) and answered at 21:48:10. Video:
  `break-it-down--phone/video.webm`. That check did not include `today`, because T121 does not touch its files.
* Agent runs inside the fence worked as well: T102's worker ran `forge verify --changed` four times in one checkout
  (19:52–20:10 UTC), and every run signed in against its own new backend (11 logins with status 200 per full run).

## Measurements

* **Backend start time:** 4 to 5 s on the owner's checkout (existing `.venv`): readiness `GET /` at +5 s (19:36:08 →
  19:36:13) and at +4 s (21:25:02 → 21:25:06). In forge's fresh merge checkout it is slower, because uv creates
  `.venv` and downloads every package (cryptography, django, psycopg-binary, ruff …) into the checkout's empty cache.
  T107's pre-merge check: run start 19:49:30 → backend ready 19:50:15. That 45 s includes the dev server start and
  the command-only verifiers before it, so the backend itself took at most 45 s.
* **MemoryPeak around one check:** with nothing else running in forge, `MemoryPeak` of `forge-app.service` went from
  198 MB to **3.37 GB** for one `today` check (Metro + Django + Chromium + CLI), and `MemoryCurrent` was back at 416 MB
  10 s later. During T121's pre-merge check, with one worker running beside it, the 30 s samples of forge's total
  peaked at 2.48 GB. A README verifier's `forge verify --changed` over about 12 features pushed forge to 5.1 GB
  (23:02). The service's lifetime peak this evening was **8.74 GB** (2 agents, the lead and checks, 20:38–20:48).
* **tmpfs:** a working agent fence's `/tmp` held 29 MB (T110's worker, 21:20). Metro's cache sat on disk in the
  checkout (`.forge/runs/tmp/metro-cache`, 17 MB after four checks in T102's checkout). On the host path the checkout
  is an overlay, so those writes live in memory until the check ends.
* **systemd-oomd and OOM** (journal, 22:19–22:22): oomd marked `forge-app.service` for killing six times ("memory
  pressure for …/app.slice being 81.20% > 80.00% for > 20s"). forge's cgroup held 5.7 GB, under its limit of 11.2 GB
  at the time. Then the kernel's global OOM killer killed T3's `claude` process (22:21:00, `t3code-claude-5ef4a6e5.scope`
  `oom-kill`). forge-app itself was not restarted (`NRestarts=0`, active since 20:33:11). Swap was nearly full (7.9 of
  8 GB). The coordinator then lowered forge's limit to 7 GiB and paused the team. Nothing OOM-related was logged
  in the second run.

## Answers to the Open Questions

* **Expo and environment precedence:** a variable set on the command wins over `mobile/.env`. `mobile/.env` has its
  own `EXPO_PUBLIC_API_URL`, and yet every signed-in run logged in against forge's backend on the run's own port.
  No other env file is needed.
* **Metro's cache:** `--clear` is **not needed**. Four checks in one agent checkout reused the on-disk Metro cache, and
  each one signed in against that run's new backend port. If Metro had served the previous run's port, those logins
  would have failed, because the previous backend was already stopped. `TMPDIR` in `.forge/runs/tmp` works: the
  cache stays on disk in agent checkouts.
* **CORS and CSRF with a per-run dev port:** no problem seen. Logins and API calls from `localhost:<dev port>` to
  `127.0.0.1:<backend port>` succeeded, with `DJANGO_DEBUG=1` set explicitly.
* **The verifier account in a cleared environment:** works. `ensure_verifier_account` ran in every service start
  ("Created/Reset verifier account"), and the feature steps signed in with it. One catch: the project's own `.env`
  is read by `settings.py`, so the service command must set every variable whose `.env` value is wrong for a check
  (`DATABASE_URL`, `OPENROUTER_API_KEY`). A cleared environment is not enough on its own.
* **The Bash tool's timeout for long waits:** not measured. Agents' logs do not show forge's wait lines in the parts
  read, and no agent hit the 15-minute bound.
* **uv inside fences:** works, with `UV_CACHE_DIR` on disk. A fresh merge checkout downloads its packages once per
  check, which takes at most about 45 s (see above). That is acceptable, and `"copy": ["backend/.venv"]` is not
  needed yet.
* **The memory guard's default (2 GiB):** too low for this machine. One Systms check alone is about 3.2 GB, and on
  this machine other programs (T3, the browser, opencode) already use most of the memory outside forge's limit. The
  incident shows that forge's limit (total − 4 GiB) does not protect T3 when the rest of the session uses more than
  4 GiB: the kernel's global OOM killer chose T3, not forge. Recommendation: `memoryFreeGB` of at least 4 on this
  machine, and a forge limit set from what the rest of the session really uses (the coordinator's 7 GiB), not
  total − 4 GiB.

## What the run showed about Systms (task reasons, left to the lead)

* `break-it-down` needs OpenRouter, and the check backend has no key on purpose. Every task touching
  `mobile/auth/api.ts` or `backend/items` failed `forge verify --changed` on it (T109, T102, T110, T94) until T121
  added a deterministic fallback in `SYSTMS_ENVIRONMENT=verify`. T121 merged at 22:50.
* T107's worker had added a Metro proxy to a hard-coded `127.0.0.1:8000`, a workaround for the problem dev services
  fix. Forge's pre-merge check refused it correctly: the login got a 502 from the proxy, and the backend log shows
  only the readiness `GET /`. Main never had that proxy.

## Owner-side messages sent to the lead's chat (as the acting owner)

1. Why T109 failed (break-it-down needs an OpenRouter key the check backend does not have) and a request for a
   small task with a deterministic fallback when `SYSTMS_ENVIRONMENT=verify` has no key (became T121).
2. Why T107 was refused (its proxy to port 8000) and that `EXPO_PUBLIC_API_URL` now carries the backend address.
3. Make T102 wait for T121.
4. Forge starts ready tasks in board order, so T121 had no slot: use the plan block's `update` to make the affected
   tasks wait for T121.

## Open problems found (forge; not patched)

* **Saving settings or updating forge's setup blocks every merge until the owner commits.** `PUT /config` (also used
  by approved proposals) and "Update forge setup" (`forge init` rewrote the tracked skill file) leave tracked changes
  in the owner's checkout. `checkout_busy` then refuses every merge with "has uncommitted changes". No task card says
  so, unless a merge is attempted.
* **No priority for the lead.** Ready tasks start in board order (`Team::ready`), and the lead believed it had no
  way to order them. Only rewiring deps works around it. A fix task can sit behind tasks that keep failing on the
  problem it fixes.
* **A failed check with no message.** T113's pre-merge `forge check` failed `mobile-test` (jest, 11.8 s, 0 problems)
  on a README-only change. Forge's feedback was only "forge check failed (mobile-test):", with no output. jest passed
  on the same main 16 minutes earlier. The cause is unknown: a flaky test, or memory pressure (forge was at 5.1 GB
  four minutes before).
* **The forge limit did not protect T3** (see oomd and OOM).

## Not tested

* Two runs in one checkout on the **host** path. The overlay discards Metro's cache there, so the question does not
  arise.
* Exact tmpfs use of a fence after two checks in the same agent. Only one live fence was measured (29 MB).
* A forge pre-merge check that includes the `today` feature. The `today` checks above are owner jobs on the same
  fenced host path.
