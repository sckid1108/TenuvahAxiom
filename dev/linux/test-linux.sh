#!/usr/bin/env bash
# Test the built Linux archive in WSL (WSLg shows the window):
#   wsl -d Ubuntu -- bash dev/linux/test-linux.sh [--ui-only]
# Untars it under a non-ASCII folder in /tmp, runs the helper selftest on the bundled Python (foreign cwd, bogus
# PYTHONPATH), then the native UI self-test against the packaged exe with an isolated HOME/XDG profile (so the
# .desktop entry and data it creates stay in /tmp). Results: dev/ui-test-results.json; everything in /tmp is removed.
set -uo pipefail
DEV=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(python3 -c "import json; print(json.load(open('$DEV/../app/tinyjs.json'))['version'])")
TGZ=$DEV/build/TenuvahAxiom-$VERSION-linux-x86_64.tar.gz
ROOT=$(mktemp -d /tmp/tenuvah-test.XXXXXX); trap 'rm -rf "$ROOT"' EXIT
DIR="$ROOT/Ünïcödé Folder"; mkdir -p "$DIR" "$ROOT/home" "$ROOT/elsewhere"
tar -xzf "$TGZ" -C "$DIR"
APPDIR="$DIR/TenuvahAxiom"
before=$(find "$APPDIR" -type f | wc -l)
status=0

if [ "${1:-}" != --ui-only ]; then
  echo "== helper selftest (bundled Python)"
  (cd "$ROOT/elsewhere" && PYTHONPATH=/nonexistent/bogus "$APPDIR/resources/runtime/bin/python3" -I -X utf8 \
    "$APPDIR/resources/python/calc_helper.pyc" --selftest 2>&1 | tail -3; exit "${PIPESTATUS[0]}") || status=1
fi

echo "== UI self-test (packaged)"
rm -f "$DEV/ui-test-results.json"
export HOME="$ROOT/home" XDG_CONFIG_HOME="$ROOT/home/.config" XDG_DATA_HOME="$ROOT/home/.local/share" \
  XDG_CACHE_HOME="$ROOT/home/.cache" XDG_STATE_HOME="$ROOT/home/.local/state" TENUVAH_SELFTEST=1 TENUVAH_DEV="$DEV"
unset TENUVAH_PYTHON
start=$(date +%s)
(cd "$ROOT/elsewhere" && timeout 420 "$APPDIR/tenuvah-axiom" > "$DEV/last-run-linux.log" 2>&1)
echo "app exited ($?) after $(( $(date +%s) - start )) s; log: dev/last-run-linux.log"
for i in $(seq 1 60); do [ -f "$DEV/ui-test-results.json" ] && break; sleep 1; done
python3 - "$DEV/ui-test-results.json" <<'EOF'
import json, sys
try:
    r = json.load(open(sys.argv[1]))
except FileNotFoundError:
    sys.exit("no results (crashed or timed out)")
for t in r["results"]:
    if not t["pass"]:
        print("FAIL", t["name"], "|", str(t.get("shown", ""))[:300])
for s in r.get("skipped", []):
    print("SKIP", s["name"], "|", s["why"])
print(f"UI self-test: {r['passed']}/{r['total']} passed in {r['ms']} ms" + (f", {len(r['skipped'])} skipped" if r.get("skipped") else ""))
sys.exit(r["passed"] != r["total"])
EOF
status=$((status + $?))
grep -E 'ERROR|rror' "$DEV/last-run-linux.log" | head -10
echo "files before $before, after $(find "$APPDIR" -type f | wc -l)"
echo "data dirs created in HOME (portable: should be none):"; (cd "$ROOT/home" && find . -maxdepth 3 | grep -i tenuvah)
echo "portable data folder beside the app:"; ls -A "$DIR/TenuvahAxiom-data"
exit $status   # 0 only when the helper selftest and every UI check passed
