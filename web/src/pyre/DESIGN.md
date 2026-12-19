# Pyre design system

Geist on graphite, with soft corners and crisp pixel fire. See the [approved mockup](../../../docs/designs/pyre-refresh/index.html) and the live gallery at `#/pyre`.

This folder is the whole system. Copy it into any React + Tailwind v4 app; it has no dependencies beyond React.

## Install in an app

1. Copy this folder to `src/pyre` in your app (import it as `@/pyre` or a relative path).
2. Bundle all three fonts locally with `npm i @fontsource-variable/geist @fontsource/jetbrains-mono @fontsource/silkscreen`. Import `@fontsource-variable/geist`, `@fontsource/jetbrains-mono/{400,500,700}.css` and `@fontsource/silkscreen/400.css` in your entry file.
3. In your main CSS:
   ```css
   @import "tailwindcss";
   @import "./pyre/tokens.css";
   ```
4. Wrap the application in `MotionProvider` so the shell, login and dialogs follow the same preference.

## Rules

1. **Fire means action, progress or live work.** It burns on buttons, progress bars, live tags, the composer while you type, and agent glyphs while they work. Never behind text, cards or icons as decoration.
2. **One blaze per screen.** Each screen gets one lit primary button, on the action that needs the person. Every other action is `secondary` or `ghost`. A screen with nothing to confirm has none.
3. **Solid ground.** Every control has an opaque base, so labels stay readable over fire. Never a transparent button or chip.
4. **Type and shape.** Geist for the interface, JetBrains Mono for technical data, Silkscreen for the Forge wordmark. Keep the original square FireMark and warm button backgrounds.
5. **Only working things move.** A glyph animates while its agent thinks, reads, builds, verifies or researches. Waiting, stuck, done and idle hold still. With reduced motion nothing moves.
6. **Progress and level look different.** A continuous rail with clipped Doom fire shows progress (`FireProgress`). A cursor on notches means a level the person picks (`Level`). A thin line means an amount against a limit (`Meter`).
7. **One fire strip per page**, at most, at the bottom of a hero. Prefer none.

## Growing Pyre

- **Pyre grows only with the owner's approval.** A new part, or a change to how a part looks, starts as an HTML mockup the owner reviews. It is built only after the owner says yes, then added to the components table below and to the gallery at `#/pyre`.
- `web/src/pyre/**` is a protected path: agents cannot change it. An agent that needs a part that does not exist asks for it in its summary instead of building a one-off.
- The lint rule `forge/design-system` fails screens that bypass Pyre: raw `<button>`, `<table>`, `<input>`, `<select>` or `<textarea>`, hand-set text sizes (`text-[11px]`), hand-picked colours (hex, `rgb(`), and imports of the old `ui/bits` helpers.

## Layout

The `cn` helper joins class names. Avoid conflicting Tailwind utilities in the same list.

- Screens are built from Pyre parts only. If a pattern repeats, it becomes a component here first (with the owner's approval).
- **Saving.** A settings row saves when it changes: switches, selects and levels at once, text fields on blur or Enter. The row shows "Saved" for 2 s, or the error, and a failed save puts back the server's value. No page-level Save buttons. Turning off anything that loosens the rules agents work under asks for confirmation first; turning it on does not.
- **App-wide states.** A state that holds the whole app (Stopped) is a `Banner` at the top of every page, phone included, not only in the sidebar. What it did (agents cancelled, agents left running) is kept with the state on the server, so every tab says the same. A screen that scrolls inside itself (a chat) uses `AppShell fill` and `flex-1 min-h-0`, never a viewport calc, so any banner fits and the page itself never scrolls. Its emergency action (Stop everything) is pinned near the top of the sidebar. Undoing it when that restarts work at once (Start again) asks first.
- **Agent replies.** What forge refused shows before the agent's words, so prose cannot hide it, with the reason in plain words and what to do; the raw reason is small print. Identical refusals in one reply are one card with a count ("Refused 3 times"). A reply from a turn the owner did not start says so in its first line. Work still running (a helper) shows as a card with a live tag until its result arrives.
- **Raw detail is secondary.** API paths are small `text-label text-muted` lines; raw JSON sits behind a `Collapsible` ("Show the exact change"). Proposed changes are listed in plain words ("Add a check named lint that runs `true`"), and an open proposal shows as stale as soon as what it changes has changed, with what changed since; so does one Apply refused. Apply on a proposal that could loosen the rules (a switch turned off, any change to or removal of an existing check or verifier, a protected path dropped, any rules or browser option) asks first.
- **Attachments.** A message box attaches files with the paperclip (`AttachButton`), drag and drop, and paste. Each file is a `FileChip` showing its upload state; a refused file says why. Sending waits until uploads finish.
- A screen fits its main job in one viewport at 1440×900. Long lists collapse (`Collapsible`) or page; details open beside a list, never far below it.
- Text is left-aligned. Reading columns stay under 72 characters (`max-w-[68ch]`).
- Spacing steps: 4 / 8 / 12 / 16 / 24 / 32 px. Sections are 24 px apart, items in a section 8 to 12.
- Every screen works at 1440, 1024 and 390 wide with no sideways page scroll. In a row with an action (a composer's bottom row, a card header), the action never shrinks or clips: the other parts truncate first.
- **Accessible names.** A control's accessible name starts from its visible text (`Model: OpenCode qwen3…` for a picker showing `OpenCode qwen3…`). Landmarks (`section` with a name, `nav`) get names that are unique on the screen.
- **Scrollbars.** Every scroll area gets the thin bar from the base styles: 6 px, square, `line-strong`, flame on hover or drag. Strips you sweep sideways (tabs, pipeline, filter chips) and the sidebar lists use `scrollbar-none`: no bar, still scrolls by wheel, touch and keys. Never nest a scroll box inside a panel that already scrolls; let long text wrap (`[overflow-wrap:anywhere]`) instead of scrolling sideways. Previews fit the screen (`max-h` with `object-contain`), never scroll.

## Copy

- Use sentence case in headings, buttons, labels and table heads. Keep the original Silkscreen wordmark.
- One fact per line or column. Never join facts with middle dots (`A · B · C`).
- Buttons say what happens (`Save changes`, `Try again with note`). The same action keeps its name through the flow.
- No arrows appended to links, no filler sentences. Errors say what happened and what to do.

## Tokens

All tokens are Tailwind v4 theme values (`bg-surface`, `text-muted`, `border-line`, `font-display`…) and plain CSS variables (`var(--color-ember)`).

### Color

| Token | Hex | Use |
|---|---|---|
| `bg` | `#090909` | Page background |
| `surface` | `#141414` | Cards, sidebar panels |
| `surface-2` | `#222222` | Raised areas |
| `line` | `#303030` | Borders, dividers, empty progress track |
| `line-strong` | `#484848` | Hover borders |
| `muted` | `#aaa` | Secondary text, labels |
| `ink` | `#f5f5f5` | Primary text |
| `button` | `#17120e` | Primary and secondary button base |
| `button-edge` | `#4a3a2b` | Secondary button edge |
| `button-ink` | `#f6e9d6` | Secondary button text |
| `ember` | `#da3a00` | Molten fill, checked states |
| `flame` | `#ff873d` | Focus ring, links, active edge |
| `spark` | `#f4c36a` | Eyebrows, small highlights |
| `success` | `#89e3af` | Success |
| `danger` | `#ff8b81` | Errors, destructive actions |

If you change `--color-ember`, also change `EMBER` in `fire.ts`. The canvas blends its molten body over that value.

### Type

One scale. Nothing smaller than 11 px.

| Role | Class | Notes |
|---|---|---|
| Giant 48 | `font-medium text-giant` | One greeting or screen head per screen |
| Hero 32 | `font-medium text-hero` | Screen titles on desktop |
| Head 24 | `text-head` | Screen titles on phones, big numbers |
| Title 16 | `text-title` | Task titles, composer text, card questions |
| Body 14 | `text-body` | Default UI text |
| Label 12 | `text-label text-muted` | Field labels, table heads, tags, metadata |

Silkscreen is uppercase-only in practice. Never set paragraphs in it.

### Spacing, shape and motion

- Spacing is on a 4px grid (`--spacing: 4px`, so `p-4` is 16px). Fire is drawn in 3px cells.
- Use 8px corners for controls, 12px for panels and 16px for heroes, composers and dialogs.
- Borders are 1px, `line` at rest, `line-strong` on hover, `flame` on focus.
- Reserve elevation shadows for popovers and dialogs. Separate layers with `surface` versus `surface-2` and a 1px line.
- Motion: 150ms for color and border changes, `--ease-out-pixel` for movement, a 1px press nudge. The fire simulation runs at 30fps.

## Components

| Component | Props | Notes |
|---|---|---|
| `Button` | `variant` (`primary` · `secondary` · `ghost`), `size` (`sm` · `md` · `lg`), `lit`, `overlay`, plus all `<button>` props | Primary is molten and always burning. Secondary fills with fire on hover or keyboard focus. Ghost never burns. `lit={false}` dims the label to 40% for waiting or locked states. `disabled` puts the fire out. |
| `MotionProvider` | children | Motion follows the tab switch until reload. System reduced motion always wins. |
| `FireHero` | `title`, `version`, `sub`, children | Headquarters, new chat and gallery header. Keep one fire strip on the right. |
| `Activity` | `state`, `detail` | Compact glyph preview in a black notch. |
| `Effort` | | Six-step gallery example with a brain cursor and Galaxy stars. Keep numeric settings on Level. |
| `Icon` | `name` | Decorative line icon paired with an accessible name. |
| `FireProgress` | `value` (0–1), `label` | Continuous 15px bar with `role="progressbar"`. Clip flames and shine to the filled portion. Empty stays dark and completion stays green. |
| `FireStrip` | `height` (default 96), `lit` | Decorative fire along the bottom of a `relative overflow-hidden` section. Content above it needs `relative z-10`. |
| `FireMark` | `size` (default 16) | A small square of live fire for logos and status. |
| `Input` | `label`, `hint`, `error`, plus all `<input>` props | `error` sets `aria-invalid` and red text, linked with `aria-describedby`. |
| `Card` | `title`, `action`, `flush`, plus `<div>` props | Header row with a title and an action slot. `flush` drops the body padding for rows that bring their own (`SettingRow`). |
| `Badge` | `tone` (`neutral` · `fire` · `success` · `danger` · `spark` · `live`) | 12px with a small square and a sentence case label. |
| `Switch` | `checked`, `onCheckedChange`, `label`, `labelHidden`, `disabled` | `role="switch"`, ember when on. `labelHidden` keeps the label for screen readers only, for rows that already name the switch. |
| `Textarea` | `label`, `hint`, `error`, plus all `<textarea>` props | Same field style as `Input`, resizable vertically. |
| `Select` | `label`, `hint`, `options` (`{ value, label }[]`), plus all `<select>` props | Native select with a pixel caret. Use `aria-label` when a settings row already shows its label. |
| `Dialog` | `open`, `onClose`, `title`, `wide` | Native `<dialog>` modal: `surface` body, `line-strong` edge, Esc closes. |
| `Checkbox` | all `<input type="checkbox">` props | Small radius, `line-strong` edge, ember fill with a white tick when checked. |
| `Tabs` | `items` (`{ id, label, href, count }`), `active`, `variant` (`line` · `segmented`), `label`, `onSelect` | The active link has a 2px `flame` underline. `count` shows a counter. `segmented` is the boxed look for in-page segments and filters. With `onSelect`, items are toggle buttons (`aria-pressed`) instead of links. Give each one its own `label`. |
| `Glyph` | `state` (`thinking` · `reading` · `building` · `verifying` · `researching` · `waiting` · `stuck` · `done` · `idle` · `idea`), `size` (`sm` · `lg`), `label` | 3×3 luminous pixel agent state with an accessible name. Only working states animate. |
| `Badge tone="live"` | | Smoldering ember edge while work runs. Also `spark` for "needs you". |
| `Composer` | `label`, `onSubmit`, `tools`, `action`, `files`, `onFiles`, `busy`, plus `<textarea>` props | Message box. Enter sends, Shift+Enter breaks a line. Ignites while focused. `tools` shrink to fit (a `ModelMenu` truncates its model name); `action` never shrinks, so Send stays whole at any width; the root is `min-w-0`, so inside a grid it never grows to its tools' full width. `files` shows chips above the text; `onFiles` takes pasted and dropped files and shows a dashed drop state; while `busy`, Enter does nothing. |
| `Level` | `label`, `steps`, `value`, `onChange`, `recommended`, `ends`, `valueText` | `role="slider"`, arrow keys, Home, End. A level, never progress. A fractional `value` (from `stepIndex`) lights no notch and puts a thin cursor between steps; the first arrow moves to the next step in that direction. |
| `Meter` | `value` (0–1), `label` | Thin line for an amount against a limit. Turns red at 100%. |
| `Bracket` | `label`, children | `[ agents 2/2 ]`. For a strip of key numbers, once per screen. |
| `PageHeader` | `title`, `sub`, `actions` | Geist screen title with a plain sentence under it. |
| `Banner` | `tone` (`info` · `waiting` · `warning` · `danger`), `title`, `action` | The only way to show a screen-level state. |
| `ErrorNote` | `error` | A danger banner, or nothing. |
| `EmptyState` | `action` | Says what to do next, with one action. |
| `Collapsible` | `summary`, `count`, `defaultOpen` | Native `<details>` for long or secondary content. |
| `Flare` + `useFlare` | `trigger` | Flares spark, cools to ember, settles to a line after a success. |
| `Kbd` | | A key hint. |
| `Menu` | `open`, `onClose`, `anchorRef`, `label`, `groups`, `value`, `onChange`, `filter`, `footer` | Rounded popover list under (or above) its trigger. With `filter` it is a combobox; without, a listbox. Arrows, Home, End, Enter, Esc; focus returns to the trigger. |
| `ModelMenu` | `value`, `onChange`, `models`, `defaultLabel`, `allowDefault`, `label`, `footer` | Trigger showing runtime and model, opening a filtered `Menu` grouped by runtime. `""` means the default model. Apps wrap it to supply the models. Its name is `label: runtime model`; in a narrow row the model name truncates. |
| `AttachButton` | `onFiles`, `accept`, `disabled`, `label` | Rounded 32 px paperclip button wrapping a file input. |
| `FileChip` | `name`, `size`, `mime`, `state` (`uploading` · `ready` · `error`), `error`, `thumbUrl`, `href`, `onRemove` | One attached file with its state. |
| `SettingRow` + `useSaveQueue` | `name`, `help`, `aside` / `run(field, task, onError)`, `note(field)` | A settings row inside a `flush` `Card`. The queue runs saves one at a time and gives each row "Saved" or its error. |
| `Timeline` | `items` (`{ tone: work · fail · ok, text }`) | What happened, one square dot per event. |
| `EvidenceCard` + `EvidenceViewer` | `title`, `viewport`, `ok`, `shotUrl`, `videoUrl`, `problems`, … / `view`, `onClose` | A verification result with its screenshot; the viewer shows a screenshot or video full size. |
| `AppShell` | `location`, `sidebar`, `footer`, `brand`, `fill` | Location, Motion and collapsible sidebar on desktop; on phones a top bar with a Menu button that closes after navigation. `fill`: the page is one viewport tall and the main area a flex column, for a screen that scrolls inside itself (a chat thread). |
| `SidebarSection` / `SidebarLink` | `label` / `href`, `active`, `glyph`, `icon`, `trailing` | Sidebar groups and links, with an optional agent glyph. A section with a `label` is a named `nav`; one without is a plain group. |
| `KeyHints` | | Bottom bar of `Kbd` hints. Hidden on phones. |
| `SplitView` | `main`, `detail`, `detailLabel` | Details beside a list on wide screens, below it on narrow ones. |
| `Pipeline` | `stages` (`name`, `glyph`, `lines`, `warn`) | Left-to-right flow of work. A `warn` stage gets a red edge. Scrolls inside itself on narrow screens. |
| `Board` / `TaskCard` | `columns`, `done` / `id`, `glyph`, `tag`, `title`, `note`, `selected`, `href` | Columns of task cards; Done collapses into one narrow strip. Each column scrolls inside itself so the board fits the viewport. |
| `Table` / `Tr` / `Td` | `columns`, `label` / `onOpen` | Dense rows. A row with `onOpen` opens on click, Enter or Space. |
| `List` / `ListRow` | `label` / `glyph`, `title`, `meta`, `actions`, `href` | Rows of things that need you, each with its actions. |
| `ActionCard` | `glyph`, `eyebrow`, `title`, `tag`, `tone`, `actions`, `label` | A result the person acts on, inside a chat or a list. `spark` has a full spark edge, `ember` marks a decision waiting on the owner. A region named `eyebrow, title, tag`; pass `label` when two cards on one screen could still share all three. |
| `ChatThread` / `ChatMessage` | `label` / `from`, `author`, `glyph` | A conversation; your messages sit right, the agent's left. |
| `FireCanvas` | `mode` (`molten` · `flame`), `lit`, `igniteOnHover`, `reach` | Low-level. Fills its positioned parent; the parent receives the pointer events. |
| `startFire(canvas, options)` | Same options | Framework-free engine for non-React code. Returns `{ setLit, stop }`. |

## Fire behaviour

The engine runs at 30 frames per second. Change `lit` through `setLit` so a button keeps its flame state between interactions.

| Moment | Part | Motion |
|---|---|---|
| The one action | `Button` primary | Molten body churns; a press sends a burst up and ten sparks fly out and fall as embers. |
| Pointer or keyboard focus | `Button` secondary | Fire rises from the bottom in about 150 ms and sinks when you leave. |
| Typing | `Composer` | A low flame licks up behind the toolbar and the bottom edge smolders. Dies on blur. |
| Work running | `FireProgress`, `Badge tone="live"`, `Glyph` | Clipped flames and shine, drifting embers along a tag's edge; the glyph pattern loops. |
| Success | `Flare` | Spark, flame, ember, then a plain line, in 1.2 s. |


- **Molten** (buttons): fire fills the box from the bottom like a liquid gauge with a churning surface. Hovering bends the flames toward the cursor, and pressing (or Enter or Space) sends a burst.
- **Flame** (strip, mark, progress): the classic doom-fire spread. Translucent at the tips, so the background shows through.
- Canvases pause while off-screen and resize with their box.
- With Motion off or `prefers-reduced-motion: reduce`, nothing animates. A lit control shows a solid molten fill, and a flame shows a single still frame.

## Credits

The molten engine is adapted from Serafim's PixelFireButton (MIT, 21st.dev). The flame spread follows filipedeschamps/doom-fire-algorithm.
