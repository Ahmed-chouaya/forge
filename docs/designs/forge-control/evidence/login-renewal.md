# Login renewal across expiry (2026-11-28)

Watched the live app's Systms agents every 30 s from 13:46 to 14:19 (63 samples) across the owner's Claude login
expiry at 14:00:59. Recorded only expiry times and whether a refresh token was present, never token values
(watcher: scratchpad login-watch.py, run as a transient user service).

| Time | Owner login expires | Running agents' copies |
|---|---|---|
| 13:46–13:50 | 14:00:59 | 14:00:59, no refresh token (verifiers, a worker, a lead, a reviewer) |
| 13:57:40 | **21:57:15** (renewed) | **21:57:15** in both running agents' copies, no refresh token |
| 14:00–14:19 | 21:57:15 | every agent started since gets 21:57:15, no refresh token; agents keep running tools |

Result: pass.
- The owner's login renewed on its own at about 13:57 (Claude Code renews within 5 minutes of expiry when it is in
  use; the owner's own Claude Code session was active).
- Forge copied the new access token to running agents within one 30 s tick.
- No agent copy ever held the refresh token (63 of 63 samples).
- Agents kept working past 14:01: new workers, verifiers, a lead and an orchestrator turn started and ran tools.

Limit: the renewal came from the owner's own Claude Code. If no Claude Code session of the owner's is active near
expiry, nothing renews and agents stop when the access token expires (about 8 h after the last renewal) with a clear
message. Making forge trigger the renewal itself, outside the fence, is a possible follow-up.
