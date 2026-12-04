#!/usr/bin/env bash
# Does the running app's X11 window carry an icon (_NET_WM_ICON) and a WM_CLASS that matches its .desktop entry?
#   wsl -d Ubuntu -- bash dev/linux/icon-check.sh        (starts the built app from /tmp, checks, closes it)
set -uo pipefail
DEV=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(python3 -c "import json; print(json.load(open('$DEV/../app/tinyjs.json'))['version'])")
ROOT=$(mktemp -d /tmp/tenuvah-icon.XXXXXX); trap 'kill $PID 2>/dev/null; rm -rf "$ROOT"' EXIT
tar -xzf "$DEV/build/TenuvahAxiom-$VERSION-linux-x86_64.tar.gz" -C "$ROOT"
export HOME="$ROOT/home" XDG_CONFIG_HOME="$ROOT/home/.config" XDG_DATA_HOME="$ROOT/home/.local/share" XDG_CACHE_HOME="$ROOT/home/.cache" XDG_STATE_HOME="$ROOT/home/.local/state"
mkdir -p "$HOME"
"$ROOT/TenuvahAxiom/tenuvah-axiom" >/dev/null 2>&1 & PID=$!
for i in $(seq 1 40); do W=$(xwininfo -root -tree 2>/dev/null | grep '"Tenuvah Axiom"' | awk '{print $1}' | head -1); [ -n "$W" ] && break; sleep 0.5; done
[ -z "$W" ] && { echo "window not found"; exit 1; }
sleep 4   # the skin icon is set once the page has loaded
echo "window $W"
xprop -id "$W" WM_CLASS _NET_WM_NAME
xprop -id "$W" _NET_WM_ICON | head -c 200; echo
echo "desktop entries:"; ls "$XDG_DATA_HOME/applications" 2>/dev/null && grep -h -E '^(Name|Icon|Exec|StartupWMClass)=' "$XDG_DATA_HOME"/applications/*.desktop
