# Pyre v2: every screen on the design system

*   **Author:** Ahmed Chouaya
*   **Status:** Approved
*   **Date:** 2026-11-27

--------------------------------------------------------------------------------

## Overview

Forge's web app (the Rust server in `app/` serves the React UI in `web/`) was built screen by screen with hand-styled
markup. A UI audit on 2026-11-26 ([audit.md](pyre-v2-screens/audit.md)) found that the screens share one look but not
one structure: the Team page is about 10,000 px tall, details open thousands of pixels away from what was clicked,
lists and their details are shown three different ways, saving works three different ways, and most repeated patterns
live outside the design system (Pyre, `web/src/pyre`).

Two phases are already done and committed: Pyre's foundation (type scale, `Glyph`, `Composer`, `Level`, banners,
`Flare`, gallery at `#/pyre`) and its layout parts (`AppShell` with a phone menu, `SplitView`, `Pipeline`, `Board`,
`TaskCard`, `Table`, `List`, `ActionCard`, `ChatThread`). The home page is already the orchestrator chat.

This design covers the rest: the Pyre parts listed under "New and changed Pyre parts", a message box with attachments
and a Pyre-styled model menu, and rebuilding every remaining screen from Pyre parts only, following HTML mockups the
owner reviews before any code is written ([mockups](pyre-v2-screens/mockups/), regenerated with
`python3 docs/designs/pyre-v2-screens/mockups/build.py`).

## The Problem

The owner runs Forge like a CEO: they open it, see what needs them, decide, and leave. The audit measured where that
fails:

*   **Team**: 9,835 px tall at 1440 px wide. Clicking a task puts its details 7,152 px down the page; "Talk to the lead"
    sits 8,874 px down. The Done column holds 50 cards and makes up most of that height.
*   **Overview** shows 100 runs in one table (4,657 px); **Features** shows 118 rows (6,105 px). Neither has
    pagination.
*   **List and details** are shown three ways: below the list (Team), beside the list under a large form (Agents), and
    in a popup (Overview runs and the Features editor).
*   **Saving** works three ways: instantly (method switches, team "agents at once"), through one page-level button
    placed mid-page (repo settings: checks, verifiers, dev server), and through a button per card (team settings:
    models and brief).

It also has these structural problems:

*   **Seven repo tabs** (Overview, Team, Agents, Features, Rules & debt, Automations, Settings); Team and Agents both
    show "tasks".
*   The chat message box cannot attach files and uses the browser's native dropdown for the model, which does not
    match Pyre.

## Background and terms

*   **Teams.** Each repository can have a team of agents. The **lead** plans tasks from the owner's **brief** (a
    written description of the product; changing it makes the lead plan again), writes reports, and asks the owner
    **decisions** it cannot make alone. **Workers** build one task each in their own git worktree. A read-only
    **verifier** checks each task and passes or fails it. Forge's **gate** runs the repository's checks again and
    merges passing work into the main branch. **Keys** are environment secrets the lead asks the owner to enter.
*   **The orchestrator** is the single agent behind the home chat; it sees every repository and hands work to leads.
*   **The method** is forge's set of rules for agents, which the owner can loosen per repository: the gate, the
    **ratchet** (existing lint problems are recorded as **debt** that may only go down; new ones fail), required
    verification, required evidence, and protection of the rules themselves. **Presets** are optional starter
    configurations (for example a Python linter setup) copied into a repository.
*   **Runs** are recorded results of `forge check` (the repository's linters and type checks) and `forge verify`
    (opening each touched page in a browser, following its steps, and saving screenshots and video as evidence).
    `features.json` lists those pages and their steps; `forge verify` uses it.
*   **Systms** is the owner's current project, used in examples.
*   **Pyre vocabulary** (defined in `web/src/pyre/DESIGN.md`): a **lit** button is the one primary button with live
    pixel fire; **flame**, **spark** and **ember** are the three fire colours; **molten** progress is the fire-filled
    progress bar; `Bracket` shows a number as `[ label value ]`; `Level` is a stepped control with a cursor; `Glyph`
    is a 4x4 pixel agent state.
*   **Ponytail** is the project's rule for code size: the smallest complete change, reuse before adding, no
    unrequested features or dependencies.

## Goals

*   Every screen is built from Pyre parts only; no screen-level hand-styled colours, raw text sizes, raw `<button>` or
    `<table>` outside Pyre.
*   At 1440 x 900, with the page not scrolled, each screen shows:
    *   Team: the pipeline, the board (each column scrolls inside itself) and the side panel.
    *   Runs: the numbers, the actions, the filter and the first rows of the table, with the selected item's details
        beside it.
    *   Quality: the debt number, the progress bar and the top of both tables (Rules and debt), or the filter and the
        first rows (Features).
    *   Automations, Settings and Needs you: the first group and its first rows.
*   One pattern for a list and its details everywhere: `SplitView` (details beside the list from 1280 px, below it
    on narrower screens).
*   One saving rule everywhere: a settings row saves when it changes (switches, selects and levels at once; text
    fields on blur or Enter) and confirms with a short "Saved". No page-level Save buttons. Turning a method switch
    off asks for confirmation first.
*   Five repo tabs: Team, Runs, Quality, Automations, Settings. Old links keep working.
*   The message box (home chat and Talk to the lead) attaches files with a paperclip button, drag and drop, and paste;
    shows each file as a chip with its upload state and a remove button; and picks the model from a Pyre-styled menu.
*   Every screen works at 1440, 1024 and 390 px wide with no sideways page scroll, keeps one lit button at most, shows
    keyboard focus, and respects reduced motion.
*   Every screen change ships with updated `features.json` steps and passing `forge check` and `forge verify`.
*   **Pyre stays enforced and clean** (owner decision, 2026-11-27):
    *   A lint rule fails any screen that bypasses Pyre (raw buttons, tables or form fields, hand-set text sizes or
        colours, imports of the old `ui/bits` helpers). It starts in commit 1 under the ratchet, so the about 50
        problems in today's screens are recorded as debt that reaches zero with commit 9, and nothing new slips in
        during the rebuild.
    *   Pyre grows only with the owner's approval: a new part, or a change to how an existing part looks, needs an
        HTML mockup the owner approved first. `web/src/pyre/**` becomes a protected path, so the gate blocks any
        agent change to it; an agent that needs a new part asks for it instead of building it.

## Non-Goals

*   No new backend features except where a screen needs data it cannot get today (listed under Technical Plan).
*   No change to how teams, agents, the gate or the orchestrator behave.
*   No "Handled this week" history on the Needs you page (nothing records handled items yet).
*   No per-chat repository scope chip in the message box (the orchestrator already sees every repository).
*   No per-state fire glyphs and no flame Level (see Alternative H).
*   No desktop app work (Tauri is decided for later).

## Critical User Journeys (CUJs)

### CUJ 1: Send a sketch to the orchestrator

*   **Given**: the owner is on the home page with a screenshot on the clipboard.
*   **When**: they paste it into the message box, type "add this to Systms", open the model menu, pick opus 5.5 and
    press Enter.
*   **Then**: the screenshot shows as a chip with its upload state before sending; Enter does nothing until the
    upload finishes; the message is sent with the file; the chat shows the file chip on the owner's message; the
    replies in this chat use opus 5.5 (the app default does not change); the menu closes after the pick and focus
    returns to the model button.

### CUJ 2: Unblock a stuck task without scrolling

*   **Given**: Systms has 48 tasks, 2 stuck, and a decision waiting.
*   **When**: the owner opens the Team tab at 1440 x 900.
*   **Then**: the pipeline, the board (Done collapsed to one strip with its count; each column scrolls inside itself)
    and the side panel (decision card at the top) are all visible; clicking the stuck task replaces the side panel
    with its details, journey, the agents' logs and a lit "Try again with note"; Close returns to the lead panel.

### CUJ 3: Change a setting

*   **Given**: the owner is on a repo's Settings tab.
*   **When**: they edit the dev server command and press Enter, then turn off the Ratchet switch.
*   **Then**: the command saves on its own and shows "Saved" beside its row; turning off the ratchet first asks
    "Turn off the ratchet for sponsypal-forge?" with what changes, and saves only after "Turn off the ratchet"; a
    failed save shows the error in that row and puts back the server's value; there is no Save button on the page.

### CUJ 4: Review an agent's work

*   **Given**: an agent the owner started finished on its own branch.
*   **When**: they open the Runs tab, choose the "Agent tasks" filter and click the task.
*   **Then**: the details open beside the list with the agent's summary, its commits and the review actions (Merge,
    Send back with a note, Make a rule, Discard).

### CUJ 5: Act on what needs you

*   **Given**: two repositories have work waiting on the owner: a decision, missing keys, a finished agent task and a
    failing verification.
*   **When**: the owner opens Needs you.
*   **Then**: each item is one row with what it is in plain words and its action (Answer, Enter keys, Merge, See
    evidence); Merge merges without leaving the page; Answer opens the decision on its Team tab.

### CUJ 6: Use it on a phone

*   **Given**: the owner opens any screen on a 390 px wide phone.
*   **When**: they open the menu, pick a repository and its Team tab.
*   **Then**: the menu closes after the pick; the pipeline becomes a short vertical list; the board becomes filter
    chips (Stuck, Live, To do, Done) over one column of cards; nothing scrolls sideways.

## Technical Plan (Architecture)

### Information architecture

```text
Sidebar (AppShell)                 Main area
├─ New chat                        ├─ Home: new chat  (#/)          composer, status line
├─ Chats (orchestrator threads)    ├─ Chat thread     (#/c/<id>)    messages, cards, composer
├─ Needs you  (#/inbox)            ├─ Needs you                     list of rows with actions
├─ Repositories                    ├─ Repository      (#/r/<n>/<tab>)
│   ├─ Systms                      │    ├─ Team        pipeline, board, side panel
│   └─ …                           │    ├─ Runs        numbers, actions, filter, table │ details
├─ App settings (#/settings)       │    ├─ Quality     Rules and debt │ Features
└─ Design system (#/pyre)          │    ├─ Automations list of automations, templates
                                   │    └─ Settings    groups of settings rows
                                   └─ App settings                  groups of settings rows
```

`#/r/<n>` with no tab opens Team. Old repo tab ids redirect inside the route hook, which also rewrites the address
with `location.replace` so copied links use the new ids: `overview` and `agents` go to `runs` (an item id is kept;
when it names an agent job, Runs opens with the Agent tasks filter on), `features` and `rules` go to `quality` with the
matching segment. Every in-app link that points at an old id is updated too.

Where things moved:

*   **Agents tab** becomes the "Agent tasks" filter of Runs. Its "New task" form becomes a "New agent task" button that
    opens a `Dialog` with a `Composer` (attachments and model menu included). Review actions move into the Runs detail
    panel unchanged in behaviour.
*   **Overview** becomes Runs: a strip of `Bracket` numbers, the action buttons, the filter, the table and the detail
    panel. The live output box goes into the detail panel of the running item.
*   **Features** and **Rules & debt** become the two segments of Quality. Rule ideas stay inside Rules and debt.
*   **Team settings** (models per role, agents at once, auto-merge, brief) move to a "Team" group on the repo Settings
    tab, following the save-on-change rule. The brief keeps an explicit "Edit brief" dialog because a change makes the
    lead plan again.

### New and changed Pyre parts

All live in `web/src/pyre/components`, are exported from `web/src/pyre/index.ts`, documented in `DESIGN.md` and
shown in the `#/pyre` gallery.

| Part | What it is |
|---|---|
| `Menu` | A square popover list: optional filter field, groups with labels, current item marked with a flame square, notes per item, a footer note. With a filter it follows the WAI-ARIA combobox pattern (the filter field is `role="combobox"` with `aria-controls`, `aria-expanded` and `aria-activedescendant` pointing into a `role="listbox"`); without one it is a plain `listbox`. Arrow keys, Home, End, Enter, Escape; focus returns to the trigger; closes on outside click. |
| `ModelMenu` | A trigger button showing runtime and model (`Claude │ opus 5.5 ▾`) plus a `Menu` of the models it is given, grouped by runtime, with "Default model" first saying what it resolves to. Pyre makes no API calls: the app wrapper `web/src/ui/ModelPicker.tsx` keeps `useModels` and renders `ModelMenu`, so every existing `ModelPicker` caller (new project dialog, team roles, send back, app default) switches with no change at the call site; the chat moves from its own `ChipSelect` to `ModelPicker`. |
| `AttachButton` | Moved from `Paperclip` in `Team.tsx`: a square 32 px button with a paperclip outline (24 px viewBox, square caps) wrapping a hidden multi-file input, labelled "Attach files". |
| `FileChip` | Moved from `Files` in `Team.tsx` and given a state: thumbnail or type label (PDF, TEXT), name, size or state (uploading with a `reading` glyph, error in red with the reason), remove button. |
| `Composer` (changed) | Gains `files` (chips above the text), `onFiles(File[])` for the paperclip, drop and paste, a drag-over state (dashed spark border, "Drop to attach" text), and `busy`: while true, Enter and the send action do nothing. |
| `useAttachments` (moved) | The upload hook now inside `Team.tsx`, moved to `web/src/hooks/useAttachments.ts` and extended with per-file state (`uploading`, `ready`, `error`) and a type and size check before upload that matches the server's (images, PDF, text, at most 15 MB). |
| `Tabs` (changed) | Gains `variant="segmented"` (the boxed look of the Quality segments, the Runs filter, the Team panel and the phone board filter), `onSelect` for in-page filters that are not links, and a `label` prop replacing the hard-coded "Sections". Toggle buttons (automation days) stay `Button`s with `aria-pressed`. |
| `SettingRow` | A row inside a `Card` (the card's title is the group name; its action slot holds "Add a check" and the like): name, one-line help, the control, and a right-hand slot that shows "Saved", an error, or a value. |
| `useSaveQueue` | Runs a page's saves one at a time in order and gives each row its note: "Saved" for 2 s, or the error. For a whole document (a repository's config, its method, the app settings) each save fetches the newest copy from the server, applies the one change and sends it, so it never writes back a stale copy; after a failure the field takes the server's value. The team uses its existing partial update (`PUT /api/repos/{id}/team` with only the changed field). New checks and verifiers stay local drafts until they pass the server's rules. |
| `Timeline` | The task journey list: one dot per event, tone `work` (flame), `fail` (danger) or `ok`. |
| `EvidenceCard` | A screenshot thumbnail (opens full size in a `Dialog`), feature id, viewport tag, problems in red, optional "Watch video". |
| `Level` (changed) | Accepts a value between two steps: no notch is lit, the cursor sits between them, and the first arrow key moves to the next step in that direction. |
| `Board` (changed) | Each column gets a maximum height (the space left in the viewport, at least 320 px) and scrolls inside itself. |

`ChipSelect` is deleted once nothing uses it. `web/src/ui/bits.tsx` is deleted at the end: `PageTitle` becomes
`PageHeader`, `Empty` becomes `EmptyState`, `ErrorNote` comes from Pyre, `Stat` becomes `Bracket`, `RunBadge` becomes `Badge`
calls, `JobBadge` moves with `JobLog`, the `th`/`td`/`rowButton` strings become `Table`/`Tr`/`Td`, and
`JobLog` moves to `web/src/ui/JobLog.tsx` styled with Pyre tokens (it needs `useJobLog`, which is app code).

### Screens

Each screen follows its mockup in [pyre-v2-screens/mockups](pyre-v2-screens/mockups/).

*   **Home and chat** (`01-home.html`, `02-chat.html`, `00-composer.html`): unchanged layout; the composer gains the
    paperclip, chips, drag and paste, and `ModelMenu`. Owner messages show their files as chips that open the file.
*   **Team** (`03-team.html`, `04-team-task.html`, phone in `12-phone.html`): `Pipeline` strip; a strip with the
    tasks-done progress, `Bracket` numbers, Pause and "Ask for a report"; `Board` with Done collapsed (opening it shows
    Done as a `Collapsible` list under the board); the side panel is `SplitView`'s detail column. The panel's default
    view has segmented `Tabs` Lead, Keys, Reports, Activity. Lead shows open decision cards (`ActionCard` tone `ember`,
    option buttons, answer field, the one lit Answer button) above the chat with the lead and its `Composer`.
    Selecting a task (`#/r/<n>/team/T26`) replaces the panel with the task view: stuck banner, `Timeline`,
    what done means and its dependencies, the agents' logs, note field, lit "Try again with note", ghost "Cancel task", Close. A repo with no team shows
    `EmptyState` with a brief `Composer`, model menus per role, and "Start the team". Below 1280 px the panel sits
    under the board, which stays short because its columns scroll inside themselves.
*   **Runs** (`05-runs.html`): `Bracket` strip (checks and verify pass rates, reverts in 30 days, lint debt, spent
    today); buttons (lit "Verify my changes", "Run checks", ghost "Verify everything", ghost "Find new
    pages", ghost "New agent task");
    segmented `Tabs` filter All runs, Checks, Verify, Agent tasks (with the count of agent tasks waiting for review),
    kept in page state; a branch `Menu`. The three run filters show runs only: the latest 50, then a "Load older"
    button that raises the limit by 50. Agent tasks shows the repo's agent jobs only. `SplitView` details for a run
    (evidence cards, failed first, passed collapsed) or an agent task (summary, commits, live log while running,
    review actions).
*   **Quality** (`06-quality-rules.html`, `07-quality-features.html`): segmented `Tabs` Rules and debt, Features.
    Rules and debt: lint debt number, molten progress for paid-down debt, by-rule and by-file tables, checks as list
    rows with last result, "Make a rule from a correction" composer, rule ideas. Features: filter field, counts, "Find
    new pages", lit "Verify N selected", table with checkboxes; the feature editor stays a `Dialog`.
*   **Automations** (`08-automations.html`): list rows with name, kind tag, schedule, next and last run, an on/off
    switch, Run now, Edit (the existing editor `Dialog`); a second group of templates with Set up.
*   **Repo settings** (`09-repo-settings.html`, confirmation in `13-confirm-loosen.html`): `Card`s of `SettingRow`s:
    The method, Team (when a team exists), Checks, Verifiers, Dev server and features, Browser checks, Agents in this
    repository, Presets, Maintenance. Every row saves on change; turning a method switch off asks first.
*   **App settings** (`10-app-settings.html`): groups Models (`ModelMenu` default, permissions, where agents work),
    Budgets and limits (one `Level` per number with six steps each: per task $2 to $40, per repository per day $10 to
    $200, stop a silent agent 2 to 30 minutes, silent inside a step 5 to 60 minutes,
    most tool calls 50 to 1000; a stored value between steps is kept,
    shown exactly, and selects no notch until the owner moves it), Remote access, This machine.
*   **Needs you** (`11-inbox.html`): `PageHeader`, then one `List` of rows across repos, each with a glyph, a title, a
    plain line and its actions (Answer and Open for decisions, Enter keys, Merge and Review for finished agent work,
    See evidence for failing verification). Empty: `EmptyState` "Nothing needs you".

### Data the screens need

Everything above already has an API (routes in `app/src/main.rs`, function `router`), except where noted:

*   **Orchestrator message files**: `app/src/orchestrator.rs` already stores `files` on each `Message` and the chat
    endpoints accept them; the web type `ChatMessage` gains `files: Attachment[]`.
*   **Runs**: `GET /api/repos/{id}/runs?limit=` returns the newest `limit` runs (default 200; `runs_api`).
*   **Agent tasks**: the jobs list `App.tsx` already polls (`GET /api/jobs`), filtered to this repository and to jobs
    of kind `agent` or `rule` that do not belong to a team (the same filter `RepoView.tsx` and `Inbox.tsx` use today).
*   **Task journey and evidence**: each team task already carries its verdicts and job ids (`GET /api/repos/{id}/team`)
    and each run its per-feature evidence files (`GET /api/repos/{id}/runs/{run}`, files at
    `/api/repos/{id}/evidence/...`).
*   **Model per chat**: `PUT /api/chats/{id} { model }` (`update_thread`).
*   **Uploads**: `POST /api/uploads` (request body limit 16 MB; files over 15 MB or of other types are refused by
    `save_upload` in `app/src/team.rs`).

```text
Composer ──onFiles──▶ useAttachments ──uploadFile──▶ POST /api/uploads ──▶ Attachment{id}
   │
   └──onSubmit──▶ POST /api/chats  |  POST /api/chats/{id}/messages  |  POST /api/repos/{id}/team/chat
                  body { text, files: [id…] }
ModelPicker ──GET /api/models──▶ ModelMenu ──onChange──▶ the caller's own save (chat, team role, app default, task)
SettingRow ──useSaveQueue.save(field)──▶ GET newest ▶ apply ▶ PUT config | method | settings | team ──▶ "Saved"
```

## Non-Functional Requirements

*   **Accessibility**: every interactive part is reachable by keyboard and shows the flame focus outline; `Menu`
    follows the combobox pattern when it has a filter and the listbox pattern otherwise; `AttachButton` and every
    icon-only control have a label; glyphs have names; `Table` rows with details open on Enter and Space; reduced
    motion stops every animation including pseudo-elements.
*   **Performance**: polling intervals stay as today (team 3 s, chat 2 s, repos 5 s); Runs renders at most 50 rows
    until "Load older"; board columns and long logs scroll inside fixed-height boxes. A settings save costs one extra
    GET (the newest document) before its PUT.
*   **Rollout and rollback**: each screen is one local commit on `main` after `forge check` and `forge verify` pass.
    The commit list in the implementation plan says which commits can be reverted alone. Old URLs keep working through
    the route redirects.
*   **Security**: attachments keep using the existing upload endpoint and its limits; the client check of type and
    size only avoids a useless upload, the server stays the boundary. Files the owner attaches are passed to agents as
    file paths to read, like today's Talk to the lead attachments; agents treat file contents as data, not
    instructions. Secrets keep going only through the Keys panel.

## Alternatives Considered

### Alternative A: Keep seven tabs and only restyle

*   **Pros**: smallest change; no redirects.
*   **Cons**: Team and Agents keep overlapping; Overview and Features stay separate long pages; the audit's structural
    problems stay.
*   **Reason for Rejection**: Rejected by author: the audit's main findings are structural, not visual.

### Alternative B: Four tabs (Automations folded into Settings)

*   **Pros**: one tab fewer.
*   **Cons**: automations are things that run and fail (their last run lands in Needs you); hiding them among settings
    makes a failing automation harder to reach.
*   **Reason for Rejection**: Rejected by author: Automations is work, not configuration.

### Alternative C: A page-level Save bar for settings (sticky "Unsaved changes" bar)

*   **Pros**: one save action, easy to undo before saving.
*   **Cons**: switches elsewhere still save at once, so two behaviours stay; leaving the page with the bar open loses
    the edits.
*   **Reason for Rejection**: Rejected by author: one behaviour everywhere, and no edits lost on navigation.

### Alternative D: Field-level PATCH endpoints instead of a client save queue

*   **Pros**: the server merges each field; no stale writes even with two tabs open.
*   **Cons**: new endpoints for config, method and app settings, each with its own validation, for documents that
    only the owner edits.
*   **Reason for Rejection**: Rejected by author: fetching the newest document before each save closes the same gap
    for a single owner without backend work.

### Alternative E: A drawer over the board for Team task details

*   **Pros**: the board keeps its full width.
*   **Cons**: it hides the board while open; a third pattern for list and details next to `SplitView`.
*   **Reason for Rejection**: Rejected by author: one list-and-details pattern everywhere.

### Alternative F: The Runs filter in the URL

*   **Pros**: a filtered view can be linked.
*   **Cons**: the URL's item slot then means either a filter or a selected run, which old `agents/<id>` links would
    collide with.
*   **Reason for Rejection**: Rejected by author: keep the item slot unambiguous; the filter is cheap to set again.

### Alternative G: A headless UI library for the model menu (Radix, Headless UI)

*   **Pros**: tested accessibility for menus and popovers.
*   **Cons**: a new dependency for one component; its styling model works against Pyre's square, token-based parts.
*   **Reason for Rejection**: Rejected by author: one dependency for one component is not worth it under ponytail.

### Alternative H: Per-state fire glyphs and a flame Level

*   **Pros**: more fire in the identity.
*   **Cons**: at 12 to 24 px the fires lost their shape; it added blue, violet and crimson outside Pyre's palette; it
    competed with the one lit button for attention.
*   **Reason for Rejection**: Rejected by the owner after reviewing prototypes in this design's working session on
    2026-11-27; Glyph and Level stay as plain pixels and notches.

## Risks and Mitigations

| Risk | Mitigation |
|---|---|
| A settings save writes back a stale copy over a change made elsewhere (a second tab, a forge setup update) | `useSaveQueue` fetches the newest document before each save and changes one field; the team uses its partial update |
| One click loosens the rules that constrain agents | turning a method switch off asks for confirmation that says what changes; turning it on does not |
| A budget stored between two `Level` steps is changed by accident | the exact value is kept and shown; no notch is selected until the owner moves the control |
| Old links land on the wrong screen | redirects in the route hook with a unit test for every old id; the address is rewritten |
| A file fails mid-upload or is refused | its chip shows the reason; Send stays blocked only while uploads run; refused files are never sent |
| Deleting `bits.tsx` breaks a view that still imports it | it is deleted in its own commit after every screen moved; `tsc` fails the commit otherwise |
| Agents build a one-off look inside a screen because the part they need is missing | the lint rule fails it and tells them to ask for a Pyre part; Pyre itself is a protected path, so the request reaches the owner |
| The lint rule blocks good work by mistake | it only matches clear patterns (element names, `text-[Npx]`, hex and rgb colours, one import path); the owner can loosen it per repository |
| `Menu`'s outside-click handling behaves differently in the future Tauri webview | the handler uses standard pointer events; checked when the desktop app starts |
| The board still overflows at 1024 px | columns scroll inside themselves and the side panel moves under a board of capped height |

## Open Questions

*   **Unlocking Pyre for an approved change**: once `web/src/pyre/**` is a protected path, the gate also guards the
    owner's own Claude Code sessions in this repository. Today the only unlock is editing the protected paths, which
    the gate reads as a method change in the same diff. Commit 1 tests this flow; if it is clumsy, a small "Approve
    this design" unlock in the app is proposed to the owner (it overlaps with Phase 5 approved features, which are
    discussed with the owner before building).

## Additional Resources

*   [UI audit, 2026-11-26](pyre-v2-screens/audit.md).
*   `web/src/pyre/DESIGN.md`: rules, tokens, parts.
*   [Mockups](pyre-v2-screens/mockups/) for every screen in this design.

## Future Improvements

*   **Platform popover**: once the Tauri webview (WebKitGTK) is confirmed to support the `popover` attribute, `Menu`
    can drop its outside-click handler.
*   **History of handled items** for the Needs you page.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Commit order

The work lands as nine local commits on `main`, in this order. Each commit ends with `npx tsc --noEmit -p web`,
`npx tsc --noEmit`, `npm test`, `forge check`, `npm run app:build`, `forge verify --changed`, a look at every evidence screenshot of the
changed screens next to its mockup, and then the commit. Each commit updates the `features.json` entries of the
screens it changes (item 26), so `forge verify --changed` always checks the current screens.

1.  **Pyre parts and the rules that keep Pyre clean**: items 1 to 9c, 25, 27, the pure helpers with their test
    (item 29), the design-system lint rule (item 30) and Pyre as a protected path (item 31). `Team.tsx` switches
    to the moved `AttachButton` and `FileChip` in this commit.
2.  **Home chat message box**: items 10, 11 and 12. `Team.tsx` switches to the moved `useAttachments` in this commit.
3.  **Team**: item 15 and the Team card of repo Settings (item 19, first part), so team settings are never missing.
4.  **Runs, Quality, routes and the five tabs** (Team, Runs, Quality, Automations, Settings), together so no tab ever
    points at a missing screen: items 13, 14, 16, 17, 24 and 28 (route test).
5.  **Automations**: item 18.
6.  **Repo settings**: item 19, second part.
7.  **App settings**: item 20.
8.  **Needs you and the sidebar**: items 21 and 22.
9.  **Cleanup**: item 23 (deletes `web/src/ui/bits.tsx`).

Commits 3 and 5 to 8 each change one area and can be reverted on their own as long as commit 9 has not landed (after
it, they import Pyre parts that replaced `bits`). Reverting commit 4 means reverting every later commit too, because
they link to its tabs. At the end, `forge verify` runs on every feature.

### Target Files to Create/Modify

#### 1. `web/src/pyre/components/menu.tsx` (Create)

*   **Type / Scope**: TypeScript React component.
*   **Proposed Changes**: `Menu({ open, onClose, anchorRef, label, groups, value, onChange, filter, footer })` with
    `open: boolean`, `onClose: () => void`, `anchorRef: RefObject<HTMLElement | null>`, `label: string`,
    `groups: { label?: string; options: { value: string; label: string; note?: string; disabled?: boolean;
    tag?: string }[] }[]`, `value: string`, `onChange: (value: string) => void`, `filter?: boolean`,
    `footer?: ReactNode`.
    *   Position: an absolutely positioned panel under the anchor, or above it when less than 320 px is left below.
    *   Roles: the list is `role="listbox"` with `aria-label={label}`; options are `role="option"` with
        `aria-selected` and ids `${useId()}-${index}`. With `filter`, the filter input is `role="combobox"` with
        `aria-controls` (the listbox id), `aria-expanded="true"`, `aria-autocomplete="list"` and
        `aria-activedescendant`, and holds focus while open. Without `filter`, the listbox takes focus and carries
        `aria-activedescendant`.
    *   Keys: ArrowDown and ArrowUp move and skip disabled options; Home and End; Enter picks and closes; Escape
        closes. Typing in the filter narrows options by label.
    *   Closing: a pointer-down outside closes. On close, focus returns to `anchorRef`. The outside listener is an
        effect, which the repository's lint rules allow in `web/src/pyre/**`.

#### 2. `web/src/pyre/components/model-menu.tsx` (Create)

*   **Type / Scope**: TypeScript React component.
*   **Proposed Changes**: `ModelMenu({ value, onChange, models, defaultLabel, allowDefault = true, label = "Model" })`
    with `models: { ref: string; runtime: "claude" | "opencode"; label: string; free?: boolean }[]` (the existing
    `ModelOption` shape).
    *   Trigger: a button with `aria-haspopup="listbox"`, `aria-expanded` and `aria-label={label}`, showing the
        runtime name (Claude or OpenCode), a divider, the model label and a caret.
    *   Options: a `Menu` with `filter`, grouped by runtime. When `allowDefault`, the first option is "Default model"
        with value `""` (the value used today) and the note `defaultLabel`. Models with `free` get a "free" tag. A
        `value` not in the list shows "(not on this machine)".
    *   Footer: "Switching keeps the chat. The next reply uses the new model." only when the caller passes it (the
        chat does; team roles and settings do not).
    *   Pyre makes no API calls: the models come in through props.

#### 3. `web/src/pyre/components/attach.tsx` (Create, moved from `web/src/views/Team.tsx`)

*   **Type / Scope**: TypeScript React components.
*   **Proposed Changes**:
    *   `AttachButton({ onFiles, accept, disabled })`: moved from `Paperclip` in `Team.tsx`. A square 32 px button
        with the paperclip outline from the mockups (24 px viewBox, 1.75 stroke, square caps), labelled "Attach
        files", wrapping a hidden `<input type="file" multiple>`. `accept` defaults to the string `Team.tsx` uses
        today.
    *   `FileChip({ name, size, state, error, thumbUrl, href, onRemove })` with
        `state: "uploading" | "ready" | "error"`: moved from `Files` in `Team.tsx` with the state added. Uploading
        shows a `reading` glyph; error shows the reason in danger colour.
    *   This commit deletes `Paperclip` and `Files` from `Team.tsx` and imports these instead.

#### 4. `web/src/pyre/components/composer.tsx` (Modify)

*   **Type / Scope**: TypeScript React component.
*   **Proposed Changes**: new props `files?: ReactNode` (a wrapping row above the textarea),
    `onFiles?: (files: File[]) => void` and `busy?: boolean`.
    *   While `busy` is true, Enter and the send path do nothing; the textarea stays editable.
    *   When `onFiles` is set, the textarea forwards pasted files, and the container handles dragover, dragleave and
        drop. While dragging, it shows a dashed spark border and the text "Drop to attach: images, PDF, text files"
        in place of the textarea.
    *   The `tools` slot stays; views put `AttachButton` and `ModelPicker` there.

#### 5. `web/src/pyre/components/settings.tsx` (Create)

*   **Type / Scope**: TypeScript React component and hook.
*   **Proposed Changes**:
    *   `SettingRow({ name, help, children, aside })`: a grid of 240 px, 1fr and auto, one column under 900 px. Rows
        sit inside a `Card` and are divided by a 1 px line. `aside` is the right-hand slot.
    *   `useSaveQueue()` returns `{ run, note }`. It wraps `createSaveQueue` (item 29) and keeps the notes in state.
        *   `run(field: string, task: () => Promise<unknown>, onError?: () => void)` queues `task` after the
            previous one, so saves go one at a time in order; after a failure it calls `onError`.
        *   `note(field): ReactNode` returns "Saved" in success colour for 2 s after a task succeeds (the timer lives
            in the hook) or the error in danger colour after it fails.
    *   Views build the task themselves:
        *   Whole documents (config, method, app settings): `run(field, async () => put(url, apply(await api<D>(url))),
            reload)`, where `api` is the existing fetch helper and `reload` the view's `usePoll` reload. Fetching the newest document right before each PUT means a save never writes back a stale
            copy. The control shows its new value at once from local state.
        *   The team's partial update: `run(field, () => put("/api/repos/{id}/team", { [field]: value }), reload)`
            for `autoMerge` and `maxAgents`. `models` is replaced whole by `update_team` (`app/src/main.rs:733`), so
            a role change fetches the newest team first and sends all three roles with the one changed.
        *   `onError` reloads the document, so the field shows the server's value.
    *   Text fields save on blur and on Enter only. A view that needs confirmation asks first and calls `run` only
        after a yes.

#### 6. `web/src/pyre/components/parts.tsx` (Modify)

*   **Type / Scope**: TypeScript React components.
*   **Proposed Changes**: add `Timeline({ items: { tone: "work" | "fail" | "ok"; text: ReactNode }[] })`. `ChipSelect`
    is deleted in commit 2, when `Chat.tsx` (its only user) stops using it.

#### 6b. `web/src/pyre/components/tabs.tsx` (Modify)

*   **Type / Scope**: TypeScript React component.
*   **Proposed Changes**: add `variant?: "line" | "segmented"` (default `line`, today's look), `label?: string`
    (default "Sections", used as the nav's `aria-label`; every segmented use passes its own label) and
    `onSelect?: (id: string) => void`. With `onSelect`, items render as buttons with `aria-pressed` for in-page
    filters instead of links.

#### 7. `web/src/pyre/components/evidence.tsx` (Create)

*   **Type / Scope**: TypeScript React component.
*   **Proposed Changes**: `EvidenceCard({ title, viewport, ok, flaky, path, at, shotUrl, videoUrl, links, problems,
    warnings, onOpen })`. It carries everything `RunDetail` in `Overview.tsx` shows today: the flaky tag, path and
    time, extra evidence links, console and page errors (`problems`), warnings, and a "No image" box when `shotUrl` is
    missing. `onOpen({ kind: "image" | "video", url })` lets the view show it in a `Dialog`, using the existing
    `Viewer` from `Overview.tsx`, which moves into `evidence.tsx` as `EvidenceViewer`.

#### 8. `web/src/pyre/index.ts` (Modify)

*   **Type / Scope**: TypeScript module.
*   **Proposed Changes**: export every new part. Commit 2 removes the `ChipSelect` export.

#### 9. `web/src/pyre/DESIGN.md` (Modify)

*   **Type / Scope**: Markdown design document.
*   **Proposed Changes**: in commit 1, add each new part to the components table, and add two rules under Layout: the
    saving rule (rows save on change, "Saved" note, the server's value after a failure, confirmation before
    loosening the method) and the attachment rule (paperclip, drop and paste, chips with state).

#### 9b. `web/src/pyre/components/level.tsx` (Modify)

*   **Type / Scope**: TypeScript React component.
*   **Proposed Changes**: `value` stays a step index (0 to `steps - 1`) but may be fractional: 2.4 means between the
    third and fourth step. A fractional value lights no notch and places the cursor between them.
    *   ArrowRight and ArrowUp go to `nextStep(value, steps, 1)`; ArrowLeft and ArrowDown to
        `nextStep(value, steps, -1)` (item 29). `onChange` fires with the new whole index.
    *   New prop `valueText?: string`, used as `aria-valuetext` (for example "$12, between steps"). `aria-valuenow`
        stays `value + 1`.

#### 9c. `web/src/pyre/components/layout.tsx` (Modify: `Board`, `ActionCard`)

*   **Type / Scope**: TypeScript React components.
*   **Proposed Changes**: `Board` columns get `max-height: max(320px, calc(100dvh - 360px))` and `overflow-y: auto`,
    with the column header kept sticky. `ActionCard` tone `spark` drops its inset left bar and uses a full 1 px
    border `rgba(255,176,46,.5)`, as in the mockups. `Board` accepts the existing Pyre `TaskCard`, which Team uses
    instead of its local `TaskCard`.

#### 10. `web/src/hooks/useAttachments.ts` (Create, moved from `web/src/views/Team.tsx`)

*   **Type / Scope**: TypeScript hook.
*   **Proposed Changes**: state `{ key, file: File, state, error?, attachment? }[]`.
    *   `add(files: File[])` runs `checkFile` (item 29) on each file. Refused files get state `error` with the
        reason; the rest upload one by one through the existing `uploadFile`.
    *   Also `remove(key)`, `clear()`, `ids` (the ready attachment ids) and `busy` (any upload running). Object URLs
        for image thumbnails are revoked on remove and clear.
    *   This commit deletes the local copy in `Team.tsx` and imports this one.

#### 11. `web/src/views/Chat.tsx` (Modify)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**:
    *   Both composers (new chat and thread) use `useAttachments`, pass the chips as `files`, pass `onFiles`, and pass
        `busy` to `Composer` so Enter and Send wait for uploads.
    *   `tools` holds `AttachButton` and `ModelPicker`. `ChipSelect` and the local `useModelOptions` are
        deleted; `useModels` stays (`ModelPicker` uses it).
    *   The request bodies send `files: ids`. Owner messages show their `files` as `FileChip`s linking to
        `uploadUrl(file)`.
    *   Before a chat exists, the picked model stays in page state and goes with the first message, as today.

#### 12. `web/src/api.ts` (Modify)

*   **Type / Scope**: TypeScript API types.
*   **Proposed Changes**: `ChatMessage` gains `files: Attachment[]`.

#### 13. `web/src/route.ts` (Create) and `web/src/hooks/useRoute.ts` (Modify)

*   **Type / Scope**: TypeScript module with no React import, and the hook that uses it.
*   **Proposed Changes**:
    *   `parseRoute`, `href` and the `Route` type move to `web/src/route.ts`, so tests can import them without React.
        `useRoute.ts` re-exports them, so existing imports keep working.
    *   `parseRoute` maps the repo tabs `overview` and `agents` to `runs` (keeping `item`), `features` to `quality`
        with item `features` (a feature id after it is dropped), and `rules` to `quality`. A repo with no tab, in
        `parseRoute` and in `href.repo`, opens `team`.
    *   New `canonicalHash(raw: string): string | null` returns the new hash when the raw one used an old tab id.
        `useRoute` calls `location.replace` with it.
    *   Every in-app link with an old id moves to `href.repo(id, "runs", job)` or the matching new tab:
        `Agents.tsx:56,102`, `RuleIdeas.tsx:33`, `RulesDebt.tsx:47`, `Team.tsx:414`, `Automations.tsx:131`,
        `Inbox.tsx:17,23`. A final grep for `href.repo(` calls with an old tab id finds none outside
        `route.ts`.

#### 14. `web/src/views/RepoView.tsx` (Modify)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: the tabs become Team, Runs, Quality, Automations, Settings (the Team count is unchanged).
    The header keeps the repository name and branch line. The not-initialised and missing-folder states stay, drawn
    with `EmptyState` and `Banner`. The "Update setup" banner for outdated setups (from `Overview.tsx:138-143`) moves
    here, above the tabs.

#### 15. `web/src/views/Team.tsx` (Modify, largely rewritten)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: layout per `03-team.html` and `04-team-task.html`.
    *   `Pipeline` with `label="Team pipeline"`. Its stages come from the team state: Lead from `leadJob`, Workers
        from tasks `working`, Verifier from `verifying`, Gate from `merging`, main from `done`.
    *   A progress strip: tasks done over all tasks as molten progress, `Bracket` numbers, Pause and "Ask for a
        report".
    *   `Board` with Pyre `TaskCard`s. Task status to column:

        | Status | Column |
        |---|---|
        | `todo` | To do |
        | `working` | Building |
        | `verifying`, `merging` | Checking |
        | `review` | Checking, with a "review" tag |
        | `blocked` | Stuck |
        | `done` | Done (collapsed) |
        | `cancelled` | Done list, dimmed, with its reason |

        Done shows as one strip with its count and a link to `#/r/<n>/team/done`, which opens a `Collapsible` Done
        list under the board. Task ids always have the form `T<number>`, so the item `done` never matches one.
    *   The side panel is the `SplitView` detail column with `detailLabel="Team panel"`. Its default view has
        segmented `Tabs` (label "Team panel") Lead, Keys, Reports, Activity.
        *   Lead: open decision cards (`ActionCard` tone `ember`), each keeping what `DecisionCard` has today: option
            buttons, answer field with paste, drop and `AttachButton`, "Ask the lead", the decision thread and
            "Change answer". Then the chat with the lead in a `Composer` with attachments and a `ModelPicker` for the
            lead role.
        *   Keys: `SettingRow`s with the existing local Show/Hide secret field.
    *   A selected task (`#/r/<n>/team/T26`) replaces the panel with its view: stuck banner; description, acceptance
        criteria and dependencies; a `Timeline` built from the task's `verdicts` and `jobs` (each verdict is a
        `fail` or `ok` event with its notes, each job a `work` event); the per-agent `JobLog`s in `Collapsible`s;
        the review link; note field, lit "Try again with note", ghost "Cancel task", Close. Everything `TaskDetail`
        shows today stays. Team tasks carry no run id, so the task view shows no `EvidenceCard`; evidence stays on
        Runs. 
    *   `TeamSettings` is deleted from this file in this commit; its controls move to the Team card in repo Settings
        (item 19, first part) in the same commit.

#### 16. `web/src/views/Runs.tsx` (Create; replaces `Overview.tsx` and `Agents.tsx`)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: per `05-runs.html`.
    *   Numbers strip, all from `repo.stats` and `repo.spend`: Checks pass (`stats.check.rate`), Verify pass
        (`stats.verify.rate`), Reverts in 30 days (`stats.reverts30d`), Lint debt (`stats.debt.now`), Spent today
        (`spend.today` of `spend.dailyLimit`).
    *   Buttons: lit "Verify my changes", "Run checks", ghost "Verify everything" (the all-features run
        `Overview.tsx:155` offers today), ghost "Find new pages", ghost "New agent task".
    *   Filter: segmented `Tabs` (label "Show") All runs, Checks, Verify, Agent tasks, kept in page state. It starts
        on Agent tasks when `jobs.some(j => j.id === item)`, otherwise on All runs. A branch `Menu` sits beside it.
    *   The three run filters load the latest 50 runs; "Load older" raises `limit` by 50. Agent tasks lists the
        repository's agent tasks (jobs of kind `agent` or `rule` outside a team), above a "Repository state" card
        (uncommitted changes and recent commits, moved from `Agents.tsx:171-182`).
    *   `SplitView` details, `detailLabel="Run details"` or `"Agent task details"`:
        *   A verify run: `EvidenceCard`s, failed first, passed in a `Collapsible`.
        *   A check run: the type output and new violations (moved from `Overview.tsx:31-53`).
        *   An agent task: summary, `Changes` and `Review` (moved from `Agents.tsx`), live `JobLog` while running.
        *   A check or verify job started from this page and still running: its live `JobLog` (moved from
            `Overview.tsx:163-165`), selected automatically when started. "Set up forge" keeps its `JobLog`.
    *   "New agent task" opens a `Dialog` with a `Composer` (attachments, `ModelPicker`, budget line).
        Not-initialised repositories keep the "Set up forge" card.

#### 17. `web/src/views/Quality.tsx` (Create; takes over the routes to `Features.tsx` and `RulesDebt.tsx`)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: segmented `Tabs` (label "Quality") Rules and debt, Features, as links (`#/r/<n>/quality` and
    `#/r/<n>/quality/features`), rendering the existing `RulesDebt` and `Features`. `RulesDebt.tsx`, `Features.tsx`
    and `RuleIdeas.tsx` stay as files and are restyled with Pyre parts per the `06` and `07` mockups.

#### 18. `web/src/views/Automations.tsx` (Modify)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: per `08-automations.html`: a `Card` "Running on their own" with `List` rows (switch, Run
    now, Edit) and a `Card` "Add one" with templates. The editor `Dialog` stays; its day toggles become `Button`s with
    `aria-pressed`.

#### 19. `web/src/views/RepoSettings.tsx` (Modify)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: per `09-repo-settings.html`, every block becomes a `Card` of `SettingRow`s.
    *   **First part (commit 3), the Team card**: `RepoSettings` polls `GET /api/repos/{id}/team` with `usePoll`
        and shows the card only when a team exists: one `ModelPicker` per role,
        how many agents work at once as a `Level` (1 to 8), the auto-merge switch, and "Edit brief" opening a
        `Dialog` with a `Textarea` and Save. That is the only explicit save, because a new brief makes the lead plan
        again. Saves use the team's partial update through `useSaveQueue`.
    *   **Second part (commit 6), everything else**:
        *   One `useSaveQueue` for the config (`PUT /api/repos/{id}/config`) and one for the method (`PUT .../method`).
            Protected paths save on blur.
        *   New checks and verifiers start as local drafts in their card and are queued only once they pass the
            rules of `validate_config` (`app/src/store.rs:207-244`), copied exactly: a check needs a name unique
            among checks, a command, a format among oxlint, eslint, sarif, ruff, lines and exit, and for `lines` a
            pattern with `?<file>`; a verifier needs a name and a kind, a `command` verifier needs a command, and a
            `browser` verifier needs the dev server command and a dev URL starting with http. Until then the row
            shows what is missing; nothing is sent. The same check function is a pure helper in item 29.
        *   Turning a method switch (gate, ratchet, verification, evidence, protection) off first opens a `Dialog`
            per `13-confirm-loosen.html` ("Turn off the ratchet for <repo>?", what changes, ghost "Keep it on",
            danger "Turn off the ratchet"); only a yes calls `run`. Turning one on saves at once.
        *   The page-level "Save settings" and "Discard" buttons are removed.

#### 20. `web/src/views/AppSettings.tsx` (Modify)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: per `10-app-settings.html`, rows save on change through one `useSaveQueue`
    (`PUT /api/settings`, whole document).
    *   Models: default model through `ModelPicker` with `allowDefault={false}`, keeping today's `claude:` prefix
        normalisation; permissions; where agents work.
    *   Agents: the `commit` and `notify` switches.
    *   Budgets and limits, one `Level` each: per task `[2, 5, 10, 20, 30, 40]` USD; per repository per day
        `[10, 20, 40, 80, 120, 200]` USD; stop a silent agent (`stallMinutes`) `[2, 5, 7.5, 10, 20, 30]` minutes;
        silent inside a step (`toolStallMinutes`) `[5, 10, 15, 20, 30, 60]` minutes; most tool calls
        `[50, 100, 150, 250, 500, 1000]`. `stepIndex` (item 29) turns the stored value into a possibly fractional
        index; the row's aside shows the exact value. Time limit per task (`maxTaskMinutes`) stays a number `Input`
        where 0 means no limit.
    *   Remote access and This machine as today, in `Card`s of `SettingRow`s.

#### 21. `web/src/views/Inbox.tsx` (Modify)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: per `11-inbox.html`: `PageHeader` "Needs you" and one `List` of `ListRow`s.
    *   Each repository whose `TeamBrief` has decisions or keys waiting gets a small child component that polls
        `GET /api/repos/{id}/team` every 5 s with `usePoll`, and adds one row per open decision ("Systms asks: …",
        Answer links to `href.repo(id, "team")`) and one row for missing keys ("Systms needs 3 keys", Enter keys
        links to the same place).
    *   Finished agent tasks: Merge calls `POST /api/jobs/{id}/review { action: "approve" }` as today; Review links
        to `href.repo(id, "runs", job)`.
    *   Failing verification: See evidence links to `href.repo(id, "runs", runId)`.
    *   Failed agent tasks and failed automations keep their rows (Open the log, Open the automation); jobs
        without a worktree keep Dismiss.
    *   The team row from `TeamBrief` stays for stuck tasks, tasks to review and a paused team.
    *   The sidebar count in `App.tsx` keeps using `inboxItems` (one per repository with something waiting), so it
        needs no per-repository fetch.
    *   The one lit button is the first row's main action.

#### 22. `web/src/App.tsx` (Modify)

*   **Type / Scope**: TypeScript React app shell.
*   **Proposed Changes**: the sidebar label "Inbox" becomes "Needs you" with the waiting glyph; "App settings" moves to
    the bottom of the sidebar. The `ui/bits` import goes in commit 9.

#### 23. `web/src/ui/JobLog.tsx` and `web/src/ui/format.ts` (Create), `web/src/ui/bits.tsx` (Delete)

*   **Type / Scope**: TypeScript modules.
*   **Proposed Changes**:
    *   `JobLog` and the `JobBadge` it uses move to `JobLog.tsx`, styled with Pyre tokens.
    *   `ago`, `pct` and `seconds` move to `format.ts`.
    *   The other helpers are replaced as listed under "New and changed Pyre parts".
    *   Every file importing `ui/bits` is updated in this commit: `App.tsx`, `Login.tsx`, `RepoView.tsx`, `Team.tsx`,
        `Runs.tsx`, `RulesDebt.tsx`, `RuleIdeas.tsx`, `Features.tsx`, `Automations.tsx`, `RepoSettings.tsx`,
        `AppSettings.tsx`, `Inbox.tsx`. Then `bits.tsx` is deleted; `tsc` fails the commit if any import is left.

#### 24. `web/src/views/Overview.tsx`, `web/src/views/Agents.tsx` (Delete)

*   **Type / Scope**: file deletion.
*   **Proposed Changes**: deleted in commit 4, once `Runs.tsx` covers them.

#### 25. `web/src/views/PyreGallery.tsx` (Modify)

*   **Type / Scope**: TypeScript React view.
*   **Proposed Changes**: demos for `Menu`, `ModelMenu` with sample models, `AttachButton`, `FileChip` in all three
    states, the composer with files and the drag state, segmented `Tabs`, a `Card` with three `SettingRow`s (one
    showing a failed save), a `Level` with a value between steps, `Timeline` and `EvidenceCard`.

#### 26. `features.json` (Modify, in each commit)

*   **Type / Scope**: JSON feature list used by `forge verify`.
*   **Proposed Changes**: every new or changed entry sets `auth` and `source` like the existing ones. Steps never send
    messages or start paid agents.
    *   Commit 1: `design-system` gains steps for the model menu (click the trigger, expect `role=listbox`, press
        Escape).
    *   Commit 2: `home` expects the "Attach files" button.
    *   Commit 3: new `team` (`/#/r/2/team`, expect `ol[aria-label='Team pipeline']` and the board).
    *   Commit 4: `overview` becomes `runs` (`/#/r/0/runs`, expect "Verify my changes"); `run-detail` clicks the first
        row and expects `aside[aria-label='Run details']`; `agents` becomes `agent-tasks` (click the "Agent tasks"
        filter, expect "New agent task" and "Repository state"); `features`, `rules` and `rule-ideas` move under
        `/#/r/0/quality` (Features at `/#/r/0/quality/features`).
    *   Commit 5: `automations` expects "Running on their own".
    *   Commit 6: `repo-settings` expects "The method" and toggles nothing.
    *   Commit 7: `app-settings` expects "Budgets and limits".
    *   Commit 8: `inbox` expects "Needs you".

#### 27. `web/src/ui/ModelPicker.tsx` (Modify)

*   **Type / Scope**: TypeScript React component (app code).
*   **Proposed Changes**: keeps `useModels` and its props (`value`, `onChange`, `hint`, `allowDefault`), makes `label`
    optional, and adds `footer?: ReactNode`. It renders the visible `label` and `hint` around a Pyre `ModelMenu` instead of a
    `Select`; with no `label` (the chat composer), nothing visible is drawn and the menu's aria label is "Model".
    When `allowDefault`, it fetches `/api/settings` once on mount and passes `model` from it as `defaultLabel`.
    shortcut: one settings fetch per picker, no shared cache; fine for a local app with at most six pickers on a
    screen. Callers keep their calls: New project in `App.tsx`, team roles, send back in the agent review,
    `AppSettings`.

#### 28. `test/route.test.ts` (Create)

*   **Type / Scope**: node:test unit test, run by `npm test`.
*   **Proposed Changes**: imports `parseRoute` and `canonicalHash` from `../web/src/route.ts` and checks:
    *   `#/r/0/overview` → runs, and `canonicalHash` gives `#/r/0/runs`.
    *   `#/r/0/agents/job1` → runs with item `job1`, and `canonicalHash` gives `#/r/0/runs/job1`.
    *   `#/r/0/features` → quality with item `features`; `#/r/0/rules` → quality.
    *   `#/r/0` → team; `#/r/0/team/done` is unchanged (`canonicalHash` gives `null`).
    *   `#/c/x` → chat; an unknown hash → home.

#### 29. Pure helpers and `test/pyre-logic.test.ts` (Create)

*   **Type / Scope**: TypeScript modules with no React or DOM import (so the root `tsc` and `node --test` can load
    them), and one node:test file.
*   **Proposed Changes**:
    *   `web/src/pyre/steps.ts`: `nextStep(value: number, steps: number, dir: 1 | -1): number` (from a fractional
        value, 1 goes to `floor + 1` and -1 to `ceil - 1`; from a whole one, plus or minus one; clamped) and
        `stepIndex(amount: number, values: number[]): number` (exact match gives its index; between two values a
        fraction; outside the range, clamped).
    *   `web/src/pyre/save-queue.ts`: `createSaveQueue(onResult: (field: string, error: string | null) => void)`
        returning `run(field, task)`. Tasks run one at a time in order; a failed task reports its error and does
        not stop later tasks.
    *   `web/src/config-check.ts`: `missing(config): Record<string, string>` returning, per draft check or
        verifier, what `validate_config` would refuse (the rules listed in item 19), so the row can say it.
    *   `web/src/attach-check.ts`: `checkFile({ name, size }): string | null`. It uses the extensions
        `attachment_mime` in `app/src/team.rs` accepts (png, jpg, jpeg, gif, webp, pdf, txt, md, csv, json, log),
        refuses 0 bytes and more than 15 × 1024 × 1024 bytes, and returns the reason shown on the chip.
    *   The test checks: `nextStep` from 2.4 both ways and at the ends; `stepIndex` for 7.5, 12 and 500 against the
        stall and budget steps; the queue runs tasks in order when the first is slower, and a failure does not stop
        the next; `checkFile` for each allowed type, `.exe`, 0 bytes, exactly 15 MB and one byte over; `missing` for an empty
        check, duplicate check names, a `lines` check without `?<file>`, and a browser verifier without a dev URL.

#### 30. The design-system lint rule: `.forge/rules/index.mjs`, `.oxlintrc.json`, `forge.json` (Modify)

*   **Type / Scope**: oxlint JS plugin rule (same file and style as `forge/no-comments` and `forge/no-use-effect`),
    its configuration, and a test.
*   **Proposed Changes**:
    *   New rule `forge/design-system`, turned on as `error` in `.oxlintrc.json`.
    *   Configured in `forge.json` under `rules.designSystem`, so nothing about forge's own stack is hard-coded in
        the rule: `parts` (the folder that holds the design system, here `web/src/pyre/**`, where the rule never
        applies), `rawElements` (here `button`, `table`, `input`, `select`, `textarea`) and `bannedImports` (here
        `ui/bits`). With no `rules.designSystem`, the rule does nothing.
    *   It reports, outside `parts`: a JSX element whose name is in `rawElements`; a `className` string or template
        with `text-[<n>px]`, a hex colour or `rgb(`/`rgba(`; an import whose path ends with a `bannedImports` entry.
    *   Message: "Build screens from the design system (<parts>). If no part fits, do not build a one-off: ask the
        owner for a new part with a mockup, and say so in your summary."
    *   Commit 1 runs `forge check` once to record today's problems as debt (the ratchet); each screen commit lowers
        it; commit 9 ends at zero for this rule.
    *   `test/local-rules.test.ts` gains cases: a raw `<button>` in a view fails, the same in `web/src/pyre` passes,
        `text-[11px]` and `#fff` in a view's `className` fail, `text-label` passes, an import of `../ui/bits` fails.

#### 31. `web/src/pyre/**` as a protected path: `forge.json`, `web/src/pyre/DESIGN.md`, `AGENTS.md` (Modify)

*   **Type / Scope**: method configuration and agent instructions.
*   **Proposed Changes**:
    *   `forge.json` `method.protect` gains `web/src/pyre/**` (the existing protected-paths feature in
        `src/gate.ts`, shown in repo Settings). It is added at the end of commit 1, after the approved parts land.
    *   `DESIGN.md` gains the rule: "Pyre grows only with the owner's approval. A new part, or a change to how a part
        looks, starts as an HTML mockup the owner reviews; it is built only after the owner says yes, and then it is
        added to the components table and the gallery."
    *   `AGENTS.md` says the same, next to its Ponytail rules (`CLAUDE.md` already says it since 2026-11-27).
    *   Commit 1 checks how an approved Pyre change gets through the gate afterwards (see Open Questions) and reports
        it to the owner before relying on it.

### Verification Plan

*   **Compilation/Build**: `npx tsc --noEmit -p web`, `npx tsc --noEmit` (root, which includes `test/`) and
    `npm run app:build`.
*   **Unit Tests**: `npm test` runs node:test (including `test/route.test.ts` and `test/pyre-logic.test.ts`) and
    `cargo test`.
*   **Static Analysis & Linting**: `forge check` with no new problems in any commit; the `forge/design-system` debt
    goes down with each screen commit and is zero after commit 9.
*   **E2E/Integration**: `forge verify --changed` after each commit (desktop and phone). Every screenshot of the
    changed screens is compared with its mockup. At the end, `forge verify` on all features.
*   **Manual checks per screen**: at 1440, 1024 and 390 px wide, no sideways scroll; every control reachable by
    keyboard with a visible focus outline; with reduced motion on, nothing animates; at most one lit (primary) button.
    In repo Settings, add a check with an empty command (nothing is sent; the row says what is missing) and turn the
    ratchet off and back on (the dialog appears only when turning off).

--------------------------------------------------------------------------------

*Drafted with EGM*
