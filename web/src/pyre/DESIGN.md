# Pyre design system

Minimal, black, square, monospace. Pixel fire in the style of Doom marks the things you can act on, and nothing else.

This folder is the whole system. Copy it into any React + Tailwind v4 app; it has no dependencies beyond React.

## Install in an app

1. Copy this folder to `src/pyre` in your app (import it as `@/pyre` or a relative path).
2. Load the fonts in your HTML `<head>`:
   ```html
   <link rel="preconnect" href="https://fonts.googleapis.com" />
   <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
   <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&family=Silkscreen&display=swap" rel="stylesheet" />
   ```
   Offline alternative (what the forge app does): `npm i @fontsource/jetbrains-mono @fontsource/silkscreen` and import `@fontsource/jetbrains-mono/{400,500,700}.css` and `@fontsource/silkscreen/400.css` in your entry file instead of the link.
3. In your main CSS:
   ```css
   @import "tailwindcss";
   @import "./pyre/tokens.css";
   ```
4. Next.js: add `"use client"` at the top of `components/fire-canvas.tsx`, `button.tsx`, `fire-progress.tsx`, `fire-strip.tsx`, `fire-mark.tsx` and `switch.tsx`.

## Rules

1. **Fire means action, progress or live work.** It burns on buttons, progress bars, live tags, the composer while you type, and agent glyphs while they work. Never behind text, cards or icons as decoration.
2. **One blaze per screen.** Each screen gets one lit primary button, on the action that needs the person. Every other action is `secondary` or `ghost`. A screen with nothing to confirm has none.
3. **Solid ground.** Every control has an opaque base, so labels stay readable over fire. Never a transparent button or chip.
4. **Square and mono.** Zero radius and 1px lines. JetBrains Mono for reading, Silkscreen for screen titles and button labels only.
5. **Only working things move.** A glyph animates while its agent thinks, reads, builds, verifies or researches. Waiting, stuck, done and idle hold still. With reduced motion nothing moves.
6. **Progress and level look different.** Filled molten blocks mean progress (`FireProgress`). A cursor on notches means a level the person picks (`Level`). A thin line means an amount against a limit (`Meter`).
7. **One fire strip per page**, at most, at the bottom of a hero. Prefer none.

## Layout

- Screens are built from Pyre parts only. If a pattern repeats, it becomes a component here first.
- A screen fits its main job in one viewport at 1440×900. Long lists collapse (`Collapsible`) or page; details open beside a list, never far below it.
- Text is left-aligned. Reading columns stay under 72 characters (`max-w-[68ch]`).
- Spacing steps: 4 / 8 / 12 / 16 / 24 / 32 px. Sections are 24 px apart, items in a section 8 to 12.
- Every screen works at 1440, 1024 and 390 wide with no sideways page scroll.

## Copy

- Sentence case everywhere except Silkscreen titles and buttons. Field labels and table heads may use `text-label uppercase`.
- One fact per line or column. Never join facts with middle dots (`A · B · C`).
- Buttons say what happens (`Save changes`, `Try again with note`). The same action keeps its name through the flow.
- No arrows appended to links, no filler sentences. Errors say what happened and what to do.

## Tokens

All tokens are Tailwind v4 theme values (`bg-surface`, `text-muted`, `border-line`, `font-display`…) and plain CSS variables (`var(--color-ember)`).

### Color

| Token | Hex | Use |
|---|---|---|
| `bg` | `#050404` | Page background |
| `surface` | `#0e0b09` | Cards, ghost buttons |
| `surface-2` | `#17120e` | Button base, raised areas |
| `line` | `#2e241b` | Borders, dividers, empty progress track |
| `line-strong` | `#4a3a2b` | Hover borders, secondary button edge |
| `muted` | `#9a8c7a` | Secondary text, labels |
| `ink` | `#f6e9d6` | Primary text |
| `ember` | `#da3a00` | Molten fill, checked states |
| `flame` | `#ff8a3d` | Focus ring, links, active edge |
| `spark` | `#ffb02e` | Eyebrows, small highlights |
| `success` | `#8fd16a` | Success |
| `danger` | `#ff5a45` | Errors, destructive actions |

If you change `--color-ember`, also change `EMBER` in `fire.ts`. The canvas blends its molten body over that value.

### Type

One scale. Nothing smaller than 11 px.

| Role | Class | Notes |
|---|---|---|
| Giant 48 | `font-display text-giant` | One greeting or screen head per screen |
| Hero 32 | `font-display text-hero` | Screen titles on desktop |
| Head 24 | `text-head` | Screen titles on phones, big numbers |
| Title 16 | `text-title` | Task titles, composer text, card questions |
| Body 13 | `text-body` | Default UI text |
| Label 11 | `text-label text-muted` | Field labels, table heads, tags, metadata |

Silkscreen is uppercase-only in practice. Never set paragraphs in it.

### Spacing, shape and motion

- Spacing is on a 4px grid (`--spacing: 4px`, so `p-4` is 16px). Fire is drawn in 3px cells.
- Radius is 0 everywhere. `rounded-*` utilities are switched off in the tokens.
- Borders are 1px, `line` at rest, `line-strong` on hover, `flame` on focus.
- No shadows for elevation. Separate layers with `surface` versus `surface-2` and a 1px line.
- Motion: 150ms for color and border changes, `--ease-out-pixel` for movement, a 1px press nudge. The fire simulation runs at 30fps.

## Components

| Component | Props | Notes |
|---|---|---|
| `Button` | `variant` (`primary` · `secondary` · `ghost`), `size` (`sm` · `md` · `lg`), `lit`, `overlay`, plus all `<button>` props | Primary is molten and always burning. Secondary fills with fire on hover or keyboard focus. Ghost never burns. `lit={false}` dims the label to 40% for waiting or locked states. `disabled` puts the fire out. |
| `FireProgress` | `value` (0–1), `label` | Molten bar with `role="progressbar"`. |
| `FireStrip` | `height` (default 96), `lit` | Decorative fire along the bottom of a `relative overflow-hidden` section. Content above it needs `relative z-10`. |
| `FireMark` | `size` (default 16) | A small square of live fire for logos and status. |
| `Input` | `label`, `hint`, `error`, plus all `<input>` props | `error` sets `aria-invalid` and red text, linked with `aria-describedby`. |
| `Card` | `title`, `action`, plus `<div>` props | Header row with a title and an action slot. |
| `Badge` | `tone` (`neutral` · `fire` · `success` · `danger` · `spark` · `live`) | Square, 11px, sentence case. |
| `Switch` | `checked`, `onCheckedChange`, `label`, `disabled` | `role="switch"`, ember when on. |
| `Textarea` | `label`, `hint`, `error`, plus all `<textarea>` props | Same field style as `Input`, resizable vertically. |
| `Select` | `label`, `hint`, `options` (`{ value, label }[]`), plus all `<select>` props | Native select, square, with a pixel caret. |
| `Dialog` | `open`, `onClose`, `title`, `wide` | Native `<dialog>` modal: `surface` body, `line-strong` edge, Esc closes. |
| `Checkbox` | all `<input type="checkbox">` props | Square, `line-strong` edge, ember fill with a white tick when checked. |
| `Tabs` | `items` (`{ id, label, href, count }`), `active` | Square link tabs; the active tab has a 2px `flame` underline; `count` shows an ember counter. |
| `Glyph` | `state` (`thinking` · `reading` · `building` · `verifying` · `researching` · `waiting` · `stuck` · `done` · `idle` · `idea`), `size` (`sm` · `lg`), `label` | 4×4 pixel agent state with an accessible name. Only working states animate. |
| `Badge tone="live"` | | Smoldering ember edge while work runs. Also `spark` for "needs you". |
| `Composer` | `label`, `onSubmit`, `tools`, `action`, plus `<textarea>` props | Message box. Enter sends, Shift+Enter breaks a line. Ignites while focused. |
| `Level` | `label`, `steps`, `value`, `onChange`, `recommended`, `ends`, `valueText` | `role="slider"`, arrow keys, Home, End. A level, never progress. |
| `Meter` | `value` (0–1), `label` | Thin line for an amount against a limit. Turns red at 100%. |
| `Bracket` | `label`, children | `[ agents 2/2 ]`. For a strip of key numbers, once per screen. |
| `PageHeader` | `title`, `sub`, `actions` | Silkscreen screen title with a plain sentence under it. |
| `Banner` | `tone` (`info` · `waiting` · `warning` · `danger`), `title`, `action` | The only way to show a screen-level state. |
| `ErrorNote` | `error` | A danger banner, or nothing. |
| `EmptyState` | `action` | Says what to do next, with one action. |
| `Collapsible` | `summary`, `count`, `defaultOpen` | Native `<details>` for long or secondary content. |
| `Flare` + `useFlare` | `trigger` | Flares spark, cools to ember, settles to a line after a success. |
| `Kbd` | | A key hint. |
| `AppShell` | `sidebar`, `footer`, `brand` | Sticky sidebar on desktop; on phones a top bar with a Menu button that closes after navigation. |
| `SidebarSection` / `SidebarLink` | `label` / `href`, `active`, `glyph`, `trailing` | Sidebar groups and links, with an optional agent glyph. |
| `KeyHints` | | Bottom bar of `Kbd` hints. Hidden on phones. |
| `SplitView` | `main`, `detail`, `detailLabel` | Details beside a list on wide screens, below it on narrow ones. |
| `Pipeline` | `stages` (`name`, `glyph`, `lines`, `warn`) | Left-to-right flow of work. A `warn` stage gets a red edge. Scrolls inside itself on narrow screens. |
| `Board` / `TaskCard` | `columns`, `done` / `id`, `glyph`, `tag`, `title`, `note`, `selected`, `href` | Columns of task cards; Done collapses into one narrow strip. |
| `Table` / `Tr` / `Td` | `columns`, `label` / `onOpen` | Dense rows. A row with `onOpen` opens on click, Enter or Space. |
| `List` / `ListRow` | `label` / `glyph`, `title`, `meta`, `actions`, `href` | Rows of things that need you, each with its actions. |
| `ActionCard` | `glyph`, `eyebrow`, `title`, `tag`, `tone`, `actions` | A result the person acts on, inside a chat or a list. |
| `ChatThread` / `ChatMessage` | `label` / `from`, `author`, `glyph` | A conversation; your messages sit right, the agent's left. |
| `FireCanvas` | `mode` (`molten` · `flame`), `lit`, `igniteOnHover`, `reach` | Low-level. Fills its positioned parent; the parent receives the pointer events. |
| `startFire(canvas, options)` | Same options | Framework-free engine for non-React code. Returns `{ setLit, stop }`. |

## Fire behaviour

| Moment | Part | Motion |
|---|---|---|
| The one action | `Button` primary | Molten body churns; a press sends a burst up and ten sparks fly out and fall as embers. |
| Pointer or keyboard focus | `Button` secondary | Fire rises from the bottom in about 150 ms and sinks when you leave. |
| Typing | `Composer` | A low flame licks up behind the toolbar and the bottom edge smolders. Dies on blur. |
| Work running | `FireProgress`, `Badge tone="live"`, `Glyph` | Liquid fill; drifting embers along a tag's edge; the glyph pattern loops. |
| Success | `Flare` | Spark, flame, ember, then a plain line, in 1.2 s. |


- **Molten** (buttons, progress): fire fills the box from the bottom like a liquid gauge with a churning surface. Hovering bends the flames toward the cursor, and pressing (or Enter or Space) sends a burst.
- **Flame** (strip, mark): the classic doom-fire spread. Translucent at the tips, so the background shows through.
- Canvases pause while off-screen and resize with their box.
- With `prefers-reduced-motion: reduce`, nothing animates. A lit control shows a solid molten fill, and a flame shows a single still frame.

## Credits

The molten engine is adapted from Serafim's PixelFireButton (MIT, 21st.dev). The flame spread follows filipedeschamps/doom-fire-algorithm.
