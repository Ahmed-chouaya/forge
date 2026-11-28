#!/usr/bin/env bash
# The escape suite: builds the release binary, then test/escape/run.mjs starts a throwaway forge (own FORGE_HOME under
# $TMPDIR, scripted agents), runs every agent kind's escape attempts through real job launches and writes
# docs/designs/forge-control/evidence/escape-suite.txt. It never touches port 4545 or ~/.forge, and stops its forge by PID.
set -euo pipefail
cd "$(dirname "$0")/../.."
# The UI is embedded at build time; the suite does not need it.
[ -f web/dist/index.html ] || { mkdir -p web/dist; echo '<!doctype html><title>forge</title>' > web/dist/index.html; }
# forge's merge runs the forge CLI (bin/forge.js); a fresh worktree borrows the main checkout's node_modules.
if [ ! -e node_modules ]; then
  main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
  [ -d "$main/node_modules" ] && ln -s "$main/node_modules" node_modules
fi
cargo build --release --quiet --manifest-path app/Cargo.toml
exec node test/escape/run.mjs
