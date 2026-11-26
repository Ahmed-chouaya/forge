---
name: forge
description: Use on every code change in this repo. Runs forge's checks (typecheck + lint ratchet) and runtime verification (the app opened in a real browser, with screenshots and video) before you call work done. Also use when adding a page or screen (register it in features.json) and when a forge lint rule blocks you.
---

# Forge: prove it works before you say it works

This repo uses forge. A change is done only when both commands pass and you have looked at the evidence.

## The loop

1. Make the change.
2. `forge check` — typecheck plus lint. Existing lint debt is allowed; anything **new** fails. Fix every new violation at the root cause.
3. `forge verify --changed` — starts the dev server if needed, follows imports from your changed files to the pages that use them, opens those in a real browser, records screenshots, video, console errors, uncaught errors and 5xx responses. Use `forge verify <feature-id>` to target one, `forge verify` for all.
4. Open the screenshots it lists (Read the PNG files) and confirm the screen shows what the task asked for. A green run on the wrong screen is not done.
5. In your final message, give the verify run id and say what you saw.

A Stop hook (`forge gate`) enforces this: you cannot finish while `forge check` fails or a feature you touched has no passing verification since your last edit.

## When a lint rule blocks you

The rules encode corrections the owner already made. Never add `eslint-disable`, `oxlint-disable`, `@ts-ignore` or an allowlist entry to get past one. Read the message: it says how to fix the cause. If you believe a rule is wrong, finish the task without breaking it and say why in your final message.

## Features

`features.json` is the map of the app from the user's point of view. Each feature has an `id`, a `path`, `auth` (needs a signed-in user) and optional `steps`:

```json
{ "id": "pricing", "path": "/pricing", "auth": false, "steps": [{ "click": "text=Yearly" }, { "expectText": "per year" }] }
```

Step kinds: `goto`, `click` (Playwright selector), `fill` (`{ "selector", "value" }`), `press` (`{ "selector", "key" }`), `expectUrl` (regex), `expectText`, `expectVisible`, `wait` (ms). With `"phone"` in `forge.json` viewports, every feature is also checked at phone width and fails if the layout overflows sideways. Broken third-party resources (images from other sites) show as warnings, not failures. When you add a page, add its feature in the same change. When you change a behavior, add steps that exercise it. Dynamic routes are skipped until someone sets a real example `path`.

## Gardening

When you touch a file that has old lint debt, fix it while you are there: forge lowers the recorded debt automatically, and debt can never grow back.
