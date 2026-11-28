#!/usr/bin/env bash
# Crash/restart drills: builds the release binary, then test/drills/run.mjs runs each drill on its own throwaway forge
# (own FORGE_HOME under $TMPDIR, scripted agents) and writes docs/designs/forge-control/evidence/crash-drills.txt.
# Never touches port 4545 or ~/.forge. Pass drill-name substrings to run only some (the evidence file is then kept).
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f web/dist/index.html ] || { mkdir -p web/dist; echo '<!doctype html><title>forge</title>' > web/dist/index.html; }
# forge's merge runs the forge CLI (bin/forge.js): it needs node_modules here or in a parent folder (a worktree under
# .claude/worktrees finds the main checkout's). No symlink: bwrap cannot mount over one, which breaks the fence tests.
cargo build --release --quiet --manifest-path app/Cargo.toml
exec node test/drills/run.mjs "$@"
