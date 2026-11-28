# Systms day (T8b), 2026-11-28 09:34–14:23

The owner's real Systms project (Expo + Django), team on claude-haiku-5-5, 2 agents at once. Ended early at 14:23 by
the owner's decision (after the login renewal test).

| Measure | Result |
|---|---|
| Tasks merged by forge's own verify | **1** (T100, backend) — target was ≥ 5: **not met** |
| Closed with nothing to merge | 1 (T106: main already had the work) |
| Reverts of merged work | 0 |
| Cost | $1.77 for 83 jobs (41.3 M tokens, mostly cache reads) |
| Agent commits | authored "forge agent <forge-agent@localhost>"; merge commit by the repository's owner identity |

Why so few merges:
1. **Forge bug, 09:54–10:25:** test builds replaced the binary the live app ran, so every agent launch failed
   ("could not start …/forge-app (deleted)"); 7 tasks burned their tries, the lead's runs failed, the team paused.
   Fixed (jobs::self_exe, test first), deployed; the 7 tasks were retried, the lead later replaced several of them.
   Since 13:15 the live app runs its own installed copy, so test builds can no longer touch it.
2. **Systms' browser verification needs the Django backend on port 8000, and nothing starts it.** Systms' README says
   to run `forge verify` with the backend running; today nothing was running on 8000 (`ss`), so every signed-in page
   failed at sign-in ("The backend at http://127.0.0.1:8000 is not reachable"). Verifiers failed T89, T93, T95, T98,
   T109 on `forge verify --changed`; T107 passed the verifier and the Sparks, then forge's own pre-merge verify failed
   for the same reason. Only the backend-only task T100 could merge. This is a project-setup gap plus a forge limit:
   forge's own verify runs the dev server fenced and forwards one inbound port (Expo's), so a backend started by the
   dev command would not be reachable by the verification browser either.
3. Two old pre-fence sessions could not be resumed (handled: fresh session, no try spent).

Forge behaviour that held: the fence (no fence errors), the login across expiry (see login-renewal.md), forge's own
verify refusing work that failed (T107), no merge into a dirty or busy checkout, no lost work, cost far under the cap.

Forge issues found and fixed today during the run: the rebuilt-binary launch failure; agents could call Claude Code's
interactive tools (a verifier slept in ScheduleWakeup) — removed; login folders of failed launches not cleaned — fixed.
