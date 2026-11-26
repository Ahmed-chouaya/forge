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

1. **Fire means action.** Only buttons, progress bars and live status may burn. Never put fire behind text, cards or icons.
2. **One blaze per view.** Each screen gets one lit primary button. Every other action is `secondary` or `ghost`.
3. **Solid ground.** Every control has an opaque base, so labels stay readable whether the fire is on or out. Never use a transparent button.
4. **Square and mono.** Zero radius and 1px lines. JetBrains Mono for reading, Silkscreen for headings and button labels only.
5. **One fire strip per page**, at most. Use it at the bottom edge of the hero, never between sections.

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

| Role | Class | Notes |
|---|---|---|
| Display 48 / 32 / 24 | `font-display text-5xl` / `text-[32px]` / `text-2xl` | Silkscreen, `leading-[1.05]`, headings only |
| Body 16 | `text-base` | Long text |
| Body 14 | `text-sm` | Default UI text |
| Small 12 | `text-xs text-muted` | Hints, metadata |
| Label 11 | `text-[11px] text-muted uppercase` | Field labels, table heads |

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
| `Badge` | `tone` (`neutral` · `fire` · `success` · `danger`) | Square, 11px, uppercase. |
| `Switch` | `checked`, `onCheckedChange`, `label`, `disabled` | `role="switch"`, ember when on. |
| `Textarea` | `label`, `hint`, `error`, plus all `<textarea>` props | Same field style as `Input`, resizable vertically. |
| `Select` | `label`, `hint`, `options` (`{ value, label }[]`), plus all `<select>` props | Native select, square, with a pixel caret. |
| `Dialog` | `open`, `onClose`, `title`, `wide` | Native `<dialog>` modal: `surface` body, `line-strong` edge, Esc closes. |
| `Checkbox` | all `<input type="checkbox">` props | Square, `line-strong` edge, ember fill with a white tick when checked. |
| `Tabs` | `items` (`{ id, label, href, count }`), `active` | Square link tabs; the active tab has a 2px `flame` underline; `count` shows an ember counter. |
| `FireCanvas` | `mode` (`molten` · `flame`), `lit`, `igniteOnHover`, `reach` | Low-level. Fills its positioned parent; the parent receives the pointer events. |
| `startFire(canvas, options)` | Same options | Framework-free engine for non-React code. Returns `{ setLit, stop }`. |

## Fire behaviour

- **Molten** (buttons, progress): fire fills the box from the bottom like a liquid gauge with a churning surface. Hovering bends the flames toward the cursor, and pressing (or Enter or Space) sends a burst.
- **Flame** (strip, mark): the classic doom-fire spread. Translucent at the tips, so the background shows through.
- Canvases pause while off-screen and resize with their box.
- With `prefers-reduced-motion: reduce`, nothing animates. A lit control shows a solid molten fill, and a flame shows a single still frame.

## Credits

The molten engine is adapted from Serafim's PixelFireButton (MIT, 21st.dev). The flame spread follows filipedeschamps/doom-fire-algorithm.
