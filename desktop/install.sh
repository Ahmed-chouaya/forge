#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "$HOME" in
  *[!A-Za-z0-9_./\ -]*) echo "Use a home path safe for a desktop entry." >&2; exit 1 ;;
esac
cargo build --locked --release -j "${CARGO_BUILD_JOBS:-2}"
bin="$HOME/.local/bin/forge-desktop"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
install -Dm755 "${CARGO_TARGET_DIR:-target}/release/forge-desktop" "$bin"
install -Dm644 icons/icon.png "$data/icons/hicolor/64x64/apps/forge-desktop.png"
install -d "$data/applications"
cat >"$data/applications/forge-desktop.desktop" <<ENTRY
[Desktop Entry]
Type=Application
Name=Forge
Exec="$bin"
Icon=forge-desktop
Terminal=false
Categories=Development;
ENTRY
echo "Installed $bin"
