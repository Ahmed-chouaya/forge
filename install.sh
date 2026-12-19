#!/usr/bin/env bash
# Installs forge from this checkout: the CLI on your PATH, the Rust app built, and the app as an always-on user service.
set -euo pipefail
cd "$(dirname "$0")"

os=$(uname -s)
if [[ "$os" != Linux && "$os" != Darwin ]]; then
  echo "On Windows run install.ps1 in PowerShell. This installer supports Linux and macOS." >&2
  exit 1
fi

need() { command -v "$1" >/dev/null 2>&1 || { echo "forge needs $1: $2" >&2; exit 1; }; }
need node "install Node 24 or newer (https://nodejs.org or nvm)"
need npm "it comes with Node"
need git "install git"
need cargo "install Rust (https://rustup.rs)"
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' || { echo "forge needs Node 24 or newer (found $(node -v))" >&2; exit 1; }
command -v claude >/dev/null 2>&1 || echo "Claude Code is missing. Install it for Claude agents or use OpenCode."

if [[ "$os" == Darwin ]]; then
  need sandbox-exec "Seatbelt is required for isolated work"
elif ! bwrap --version 2>/dev/null | awk -F'[ .]' '$2 > 0 || $3 >= 11 {ok=1} END {exit !ok}' ||
   ! command -v pasta >/dev/null || ! command -v ip >/dev/null; then
  echo "Forge can open, but isolated work needs bubblewrap 0.11+, pasta (passt), iproute2 and working Linux namespaces. Check App settings after installation." >&2
fi

echo "· installing dependencies"
npm install --no-audit --no-fund
npx --yes playwright install --only-shell chromium

echo "· linking the forge command"
npm link

echo "· building the app"
npm run app:build

if [[ "$os" == Linux ]] && command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  echo "· starting the app as a user service"
  forge app --install "$@"
else
  echo "· no systemd user session here: start the app with 'forge app --open'"
fi

echo
echo "done. Next: open http://127.0.0.1:4545, click Add repository, and point it at a git repository (a branch or worktree copy you can experiment on)."
