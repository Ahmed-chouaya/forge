---
name: forge
description: Use on every code change in this repo. Forge runs this repository's own checks and verification and will not let you finish until they pass and you have looked at the evidence. Also use when adding a feature (register it in features.json) and when a check blocks you.
---

# Forge: the method

This codebase is the input for every future agent. It must only get cleaner. Forge enforces that with this repository's own tools and rules (see `forge.json`): you follow the method, the repository decides the rules.

## The loop

1. Make the change. Keep it small and about one thing.
2. `forge check` runs every check this repository defines (its linters, type checker, scripts). Existing problems are recorded debt; anything **new** fails. Fix each new problem at its root cause.
3. `forge verify --changed` runs this repository's verification on every feature your change touches and saves evidence (video and screenshots for screens; whatever the repository's verifiers record otherwise). `forge verify <feature-id>` targets one, `forge verify` runs all.
   It starts the dev server and every service in `forge.json` `dev.services` itself, each on its own port: do not start them yourself (their output is in the run's evidence folder under `services/`). It may first wait its turn (one browser check at a time on the machine): start it with the Bash tool's background option and wait with one `sleep 540` at a time, each call with the Bash tool's timeout set to 600000 ms, then read its output; never poll in short loops.
4. Look at the evidence (open the screenshots and files it lists) and confirm it shows what the task asked for. A green run on the wrong screen is not done.
5. End with: what you changed, the verify run id, what the evidence shows, and anything the owner must decide.

A stop hook (`forge gate`) enforces this: you cannot finish while a check fails, while a feature you touched has no passing verification since your last edit, or while you changed what constrains you.

## What you may not change

The rules, the checks and the method belong to the owner. Do not edit `forge.json`, `.forge/` rule files, linter or checker configuration, or recorded debt, and never disable a rule inline (`eslint-disable`, `noqa`, `@ts-ignore`, `#[allow]` and the like) to get past a check. The gate blocks it. Read the message: it says how to fix the cause. If you believe a rule is wrong or missing an allowance, finish the task without breaking it and say so in your summary.

(Rule tasks are the exception: when the owner asks you to turn a correction into a rule, you add that rule.)

## Features

`features.json` maps the product from the user's side. Each feature has an `id` and either a `path` (a screen) or files it owns (`paths`, globs), an optional `verifier`, and optional `steps` for screens:

```json
{ "id": "pricing", "path": "/pricing", "steps": [{ "click": "text=Yearly" }, { "expectText": "per year" }] }
```

Step kinds: `goto`, `click`, `fill` (`{ "selector", "value" }`), `press` (`{ "selector", "key" }`), `expectUrl` (regex), `expectText`, `expectVisible`, `wait` (ms). When you add a screen or behavior, add its feature or steps in the same change. When behavior changes, add steps that exercise it.

## Gardening

When you touch a file with old debt, fix it while you are there: forge lowers the recorded debt by itself, and it can never grow back.
