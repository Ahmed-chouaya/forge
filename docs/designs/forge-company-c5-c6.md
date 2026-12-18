# Forge company C5 and C6 • Phone and Linux desktop
Author • Ahmed Chouaya, drafted with Codex. Follow-on to [company design](forge-company.md) sections 4 and 5.

## The problem and the goal

A decision can hold up work all day when the owner leaves the computer. Today the browser only shows it while open.
The previous network option exposed the app on the LAN, reused a fast password hash and offered no device removal.
Give the owner a private way to read the briefing and answer from a phone, plus a Linux window that can stay in the tray.
Both use the existing engine and board. Success means a pending decision at the next sample dispatches alerts to both enrolled, connected clients,
the first final answer wins under the board lock, a removed device loses access and quitting the desktop leaves work running.

## What the owner sees

1. Open App settings locally. Set a password of at least twelve characters. Old network passwords and sessions stop
   working on upgrade. Read the warning about public certificate logs, other devices on the tailnet and never enabling
   Funnel. Choose Set up Tailscale. Forge checks the installed, signed-in Tailscale client and reserves HTTPS port 8443
   only if free. It displays the private link or a specific failure. Other ports, including an occupied 443, stay alone.
   A tailnet is a private Tailscale network. Serve forwards its HTTPS traffic to 127.0.0.1:4547. Funnel can make
   it public. The machine's DNS name appears in public certificate logs. Forge checks both proxy headers and local Host,
   rejects local identity headers, slows password guessing with Argon2id and limits sign-in attempts.
   Existing LAN startup flags give a migration notice and fall back to loopback. Local use still works without Tailscale.
2. On the phone join the same tailnet, open the link, sign in and install from the browser. At 390 CSS pixels use Company,
   Needs you, Chat and Briefing. Tap an option in Needs you to answer immediately. The losing client refreshes.
   A device is one sign-in. If installation uses separate browser storage, sign in again and remove each session separately. App settings offers Enable alerts on
   supported devices. Permission denied or unavailable leaves the inbox usable. Messages say “Forge needs you”,
   “A Forge run failed” or “Your briefing is ready”. Tapping opens the inbox or briefing. No project details on lock screens.
3. Back at the engine, see a list of signed-in devices with an approximate last use, an unverified Tailscale label
   and a short ID. Remove one, rotate the password to remove all, or turn off remote access. Turning off immediately
   denies new remote calls. New stream and push deliveries stop for revoked sessions. In-flight alerts may arrive. The Serve mapping stays reserved until explicitly removed using the documented Tailscale command.
4. Run the Linux installer and open Forge. The window uses the local engine by default. A launch argument can select
   a trusted HTTPS tailnet address, requiring the same login. Close hides the window. The tray menu shows Needs you
   and its count, opens the app, offers Start at login, and quits the client. Native alerts work while the client runs.
   A stopped engine needs a restart outside the client. The app must give a way to reload.

## Technical plan and trade-offs

Only the local loopback listener accepts local requests. The phone listener uses its configured tailnet host and port
and always requires a device session for private data. The proxy label never authorizes a request. The signed-in owner
has the regular owner's powers including running agents and deploying, except changing remote access and managing devices.
Store a bearer token in origin-scoped browser storage. Anyone who copies it can reuse it until expiry or revocation. Cookies would leak to unrelated HTTPS services on other ports of the same
machine. Treat script injection as credential theft. Serve user content sandboxed, restrict script origins, never put
a bearer in a link. Trust the local OS user, the configured proxy and the selected desktop endpoint. No public hosting,
third-party login, native phone app, offline data or offline writes.

Serve persists across engine restarts. Another local process could take over port 4547 while Forge is down.
Remove the mapping before retiring Forge. The engine accepts 20 sessions, one subscription each, and 32 concurrent
streams. Reject excess streams. Only Apple, Google and Mozilla HTTPS push services qualify. No redirects.
At most four simultaneous push requests time out after ten seconds. Drop overflow instead of stalling the sampler.

The engine watches for new decisions, failures and briefing replies, once per ten seconds. It fans out generic titles
and local links to enrolled push subscriptions and a signed-in event stream for Linux. No new database. Events that
come and go between samples or while disconnected can be missed. The board stays authoritative. A shared web client
keeps phone and desktop decisions consistent. A native rewrite would duplicate that logic. The tray reads the existing
web inbox count. Web Push alone would leave the Linux webview without notifications.

## Detailed Implementation Plan

### C5 • Engine and sign-in

* In app/src/main.rs bind only 127.0.0.1, keeping custom local ports. Start a separate 127.0.0.1:4547 listener only
  with the standard local port. Reserve 4547 even with a custom port. A 4547 bind failure leaves local use intact and disables setup. src/cli.ts, src/app-install.ts
  and their tests retire network host forwarding, including a warning for old units. Keep sandbox.rs exclusions.
* The outer guard reads a server extension identifying the remote router before testing locality. Keep the internal tool
  caller allowlist. Local requires a loopback peer and local Host and refuses proxy identity headers. Remote requires
  loopback, the exact saved host:8443, enabled access and no Funnel header. Reject foreign Origin and keep x-forge for
  writes. Only the static shell, GET /api/remote (minimal status) and POST /api/login are public remotely. Never allow
  remote or agent access to PUT /api/remote, POST /api/remote/setup or DELETE /api/devices/{id}. No CORS, private
  responses no-store. Harden evidence, files and uploads with nosniff and sandbox, shell with frame and script restrictions.
* In app/src/auth.rs use argon2id PHC hashes on blocking threads, serialize file mutations and reuse store's private
  atomic writer. Invalidate legacy hashes. Five attempts per minute shared behind proxy, bounded password size. Issue
  a random 32-byte bearer once. Keep only SHA-256 digest, opaque ID, bounded label, timestamps, optional subscription
  in app/remote.json. Expire at 30 days, cap 20 oldest first, touch once a minute. Never resurrect sessions across a
  concurrent settings write. Fail closed on malformed data. Local GET /api/remote includes sanitized devices and link.
* Setup validates tailscale status --json Self.DNSName and tailscale serve status --json. Refuse occupied 8443 unless
  exactly the desired mapping, or any Funnel there. Run tailscale serve --bg --https=8443 http://127.0.0.1:4547
  with a 15 second timeout per subprocess, no shell, verify result before saving the hostname. Test the pinned proxy's Host forwarding and identity
  logic from its source plus a loopback proxy fixture. Never change live Tailscale in tests. Test runtime disables setup.
* web/src/api.ts sends Authorization on same-origin API calls including uploads. Login.tsx stores the token locally.
  On 401 discard only the failed token and show login again. For private media use a same-origin service worker that
  reads the bearer from IndexedDB and attaches it to API resource requests only. Wait for control before showing remote
  content. Do not cache API responses. AppSettings.tsx adds local controls, state and errors with existing Pyre parts.

### C5 • Phone and notifications

* web/index.html, web/public/manifest.webmanifest, 192 and 512 PNG icons and sw.js install the standalone app. Cache
  only the shell and its built immutable assets, network first on navigation, prune obsolete Forge caches on activation.
  Update web/src/App.tsx and existing views for narrow screens using Pyre and layout classes only. Keep the same routes.
* app/src/push.rs samples team decisions and deploy notices, failed jobs and schedules, and completed briefing messages.
  Diff stable IDs against the last sample, seed silently, coalesce by category per pass. Emit title and hash link
  (#/inbox or #/c/briefing) only. Broadcast via bounded tokio channel. GET /api/events uses Axum SSE and keepalives,
  rechecking remote sessions before sends and periodically. No stream access by agents.
* GET /api/push gives the VAPID public key and current enrollment, PUT stores or clears just this device's subscription.
  Use the maintained npm web-push library for VAPID generation and encrypted requests in a Node helper with JSON on
  stdin, private key in app/secrets.json, no secrets in process arguments, responses or logs. Require valid keys and
  strict HTTPS push service hosts (Apple, Google, Mozilla), no credentials, redirects or arbitrary ports. Drop expired
  subscriptions on 404/410. Bound time, queue and concurrency. No outbound delivery in tests. Permission follows a
  button press. The worker only opens fixed same-origin routes.

### C6 • Linux

* Add desktop/Cargo.toml, build.rs, tauri.conf.json, icons and src/main.rs. Tauri 2 with tray-icon and zero remote
  IPC grants. Allow only loopback HTTP or HTTPS ts.net without credentials, query or fragment. Pin navigation to this
  origin. No shell commands with web input. In the Tauri main page use an initialization script to consume the same
  authenticated SSE via fetch with bounded reconnect and pass only count and enumerated alert kinds through title
  changes. Parse strictly in Rust, fixed strings to notify-send. Web app publishes the inbox count. Close hides unless
  the tray could not be created. Reload, Show, Quit and start-at-login are native menu actions.
* desktop/install.sh builds with Cargo and installs a per-user executable, icon and desktop entry. Start at login
  toggles only Forge's file under XDG autostart, preserving the validated engine URL. README covers dependencies,
  troubleshooting, launch, removal, migration and login revocation. Removing the client leaves engine data intact.

### Integration contracts

1. Modify app/Cargo.toml and lock for argon2 and futures-util, package.json and lock for web-push. Locate
   src/web-push.mjs relative to the compiled engine's source tree like jobs::forge_cli. If missing, return a generic
   setup error. Pass {action, keys, subscription, payload} over stdin and return key pair or status only. Use
   fcm.googleapis.com, updates.push.services.mozilla.com and web.push.apple.com only. Before sending check session,
   expiry and current subscription, including on 404/410 cleanup. Cap queue at 64. Drop slow stream subscribers.
2. app/src/auth.rs remote.json stores {hash,host,devices:[{id,label,created,lastSeen,digest,subscription}]}.
   PUT /api/remote accepts {password} (12–1024 UTF-8 bytes with at least 12 characters) or {disable:true}.
   Reject missing or malformed changes. Keep host on rotation and drop devices. Disable removes state. No host
   means no remote login. Reject malformed files. POST /api/login {password} returns {token}. Remove the oldest
   created session on login 21. POST setup verifies listener ownership, refuses any Funnel on 8443 and accepts
   only empty or exact mapping. Serialize setup, recheck password state before saving, keep disabled on concurrent
   disable. Only an exact verified mapping earns a link. Explain cleanup on failure. No automatic global reset.
   Test [v1.106.5 proxy source](https://github.com/tailscale/tailscale/blob/v1.106.5/ipn/ipnlocal/serve.go)
   separately from simulated proxy requests. Preserve [internal calls](../../app/src/tools.rs), reject missing
   network peers. Keep [agent port exclusions](../../app/src/sandbox.rs). Private APIs return 401 on revocation.
3. Bootstrap in web/src/main.tsx before protected polls. Register web/public/sw.js with first-visit claim on
   remote HTTPS. IndexedDB forge, store session, key token. Retire only the rejected token, reload to sign in.
   Denied storage or worker support gives a visible error. Never cache private media or apply an auth header to
   other origins. Only fingerprinted files are immutable. Add web/public/icon-192.png and icon-512.png.
   Use existing [Pyre](../../web/src/pyre/DESIGN.md) layouts in web/src/views/{Chat,Headquarters,Inbox,Team}.tsx.
   Export DecisionCard to Inbox. In app/src/team.rs check closed state in owner_reply under with_team. Keep
   reopen and questions. Refresh after rejection. PUT /api/push {subscription: object or null} returns enrollment,
   GET returns {publicKey,enabled}. Both require the remote session, even on the local machine.
4. In app/src/orchestrator.rs persist the last successful routine briefing job ID, excluding failed cards and
   follow-ups. Use repository plus open decision ID, deployment line plus notice and start time, unreviewed
   non-team failed agent/rule job ID and enabled failed routine ID plus lastRun. Use generic native messages in
   app/src/jobs.rs. Local desktop skips the duplicate agent failure and respects Notify me. In web/src/hooks/usePoll.ts
   allow hidden refresh of the three inbox inputs in desktop mode. Start the authenticated stream only inside
   the signed-in app, fetch with the page's current credentials, reconnect after five seconds and close on 401.
   Validate every 10 seconds. Send SSE data as JSON {kind,title,link}. Use controlled titles Forge|count|kind
   with numeric counts and fixed kinds. No title text becomes command input.
5. test/app-install.test.ts, test/web-push.test.ts, app/src/main.rs tests and test/e2e/phone.e2e.ts cover
   migration, encryption, guards, proxy headers, simultaneous answers and the four screens above. In a throwaway
   runtime use an explicit test proxy fixture with its own port and isolated home to verify login, media and
   revocation. Check desktop/src/main.rs tests, desktop/icons/icon.png, hidden count changes, native alerts,
   autostart and no engine shutdown. Keep evidence for the isolated test separate from live owner verification.

### Proof and rollout

* Rust tests for both guards with spoofed headers and peer, proxy setup failure and preservation, password migration,
  rate, device expiry and removal, malformed subscriptions, alert deduplication and stream revocation. Node tests for
  installation and encryption without sending. Typecheck web and root, build web before cargo test and npm run test:e2e.
  Test phone install assets, worker cache boundaries, 390px journeys and a decision with throwaway repositories.
* Test desktop address and title parsers, installation in a temporary home, build and launch under Xvfb, verify real
  WebKit renders the isolated engine, reload and close without losing engine health. Capture evidence and run fresh
  diff reviews for both phases. Live Tailscale, phone installation and provider delivery require owner devices and
  explicit setup. Record untested steps separately. Roll back by disabling remote, removing the mapping and client,
  and reinstalling the previous local binary with no LAN flags. Never restore a legacy password file.

## Build and owner handoff, 18 December 2026

### Defaults to review across the company plan

| Area | Current behavior |
|---|---|
| [Pull requests](forge-company-c2a.md#open-questions) | The team can continue with its previous settings while a change from GitHub waits for Accept. Merged work waits too. Local-only commits stay local when a project switches to pull requests. Looser quality rules hold uploads without changing the release policy. Each retry checks GitHub first. GitHub shows conflicts and closing a pull request returns the task to its lead. |
| [Landing](forge-company-c2b.md#open-questions) | The background GitHub poll starts landing work. Only GitHub Actions failures get one rerun. Manually started jobs outside a team stop at a pull request. |
| [Deployments](forge-company-c3.md#open-questions) | After a rollback the next deploy can add a new commit on top of the deploy branch. Environments on the base branch are monitored only. Failed rollbacks surface in the inbox, with generic alerts available on enrolled clients. |
| [Departments](forge-company-c4.md#open-questions) | A single trigger covers check and verification failures on main. Routine templates are opt-in per project. The fix reserve defaults to five percentage points inside the configured weekly share while triggers are enabled. New unresolved Sentry issues need at least five events. Sentry prompts repair work. Only the health check can trigger automatic rollback. |
| Phone | Private HTTPS uses port 8443. Setup requires a local password and explicit verification. Recheck the saved address before using it. A sign-in lasts up to 30 days. Each engine needs its own data folder so one process cannot overwrite another’s device removal. |
| Linux | Desktop is a separate per-user client. It connects to the local engine by default. Without a tray host, menu actions remain in the window and close quits the client. Start at login is opt-in. |

### What was verified

* The HTTPS test uses an ephemeral certificate, loopback proxy, isolated home, throwaway checkout and fake lead. It
  exercises the production guards on a test port, duplicate engine refusal, browser sign-in and reload, protected
  media, cache contents, simulated push enrollment, a synthetic Chromium notification, a delayed upload, a
  failed recheck and device removal. The proxy contract was checked against the [pinned Tailscale source](https://github.com/tailscale/tailscale/blob/v1.106.5/ipn/ipnlocal/serve.go).
  Mapping checks include foreground services, alternate hosts and Funnel.
* The phone run at 390 pixels covers [sign-in](forge-company-c5/evidence/sign-in.png),
  [Headquarters](forge-company-c5/evidence/headquarters.png), [Briefing](forge-company-c5/evidence/briefing.png),
  [Chat](forge-company-c5/evidence/chat.png) and [Needs you](forge-company-c5/evidence/inbox.png).
  [The video](forge-company-c5/evidence/phone.webm) follows the signed-in screens. The first decision rejects a late
  answer. Two simultaneous requests on the next decision save exactly one answer.
* A temporary Linux installation produced a valid desktop entry, binary and icon. WebKitGTK ran under Xvfb with a
  test D-Bus tray host and notification receiver. Closing [the window](forge-company-c6/evidence/window.png) hid it.
  A fake lead raised two decisions in one project and the inbox count changed from zero to one while hidden.
  The receiver got only “Forge needs you”. The menu opened [the decisions](forge-company-c6/evidence/decision.png),
  [reloaded the app](forge-company-c6/evidence/reload.png), enabled and disabled login startup and quit the client.
  The engine continued to respond. Additional runs exercised [opening an attachment](forge-company-c6/evidence/attachment.png),
  [no tray host](forge-company-c6/evidence/fallback.png) and [starting the client before the engine](forge-company-c6/evidence/recovered.png).
* File and evidence previews require Linux openat2 with symlink traversal disabled. They fail closed if the system
  cannot enforce this.
* Live GitHub, hosting, Sentry, Tailscale provisioning, physical phone installation and provider delivery still need
  a separate run with the owner’s test accounts and devices. Tests left the owner’s network unchanged.
