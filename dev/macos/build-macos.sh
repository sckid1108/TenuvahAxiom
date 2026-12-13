#!/usr/bin/env bash
# Build the macOS app: dev/build/TenuvahAxiom-<version>-macos-<arm64|x86_64>.zip holding "Tenuvah Axiom.app", for the
# architecture of the Mac it runs on (Apple Silicon or Intel; GitHub Actions: .github/workflows/release.yml runs both),
# with TinyJS's macOS release for that architecture in dev/tinyjs-0.82.0-macos:
#   bash dev/macos/build-macos.sh
# Same steps as dev/linux/build-linux.sh: a portable CPython (python-build-standalone, SHA-256 checked) plus the
# app's packages, slimmed by dev/build/slim_runtime.py (which runs the helper selftest before and after). The runtime
# is copied into the .app AFTER `tinyjs build` (its resource copy drops exec bits and refuses symlinks), then the bundle is re-signed
# (ad-hoc: no Apple Developer ID, so Gatekeeper asks once; see README).
# shortcut: not notarized; add notarization when there is an Apple Developer ID.
set -euo pipefail
DEV=$(cd "$(dirname "$0")/.." && pwd)
APP=$(cd "$DEV/../app" && pwd)
OUT=$DEV/build
ARCH=$(uname -m)                           # arm64 | x86_64: the slim step runs the bundled Python, so build natively
DL=$DEV/dl/macos-$ARCH
TINY=$DEV/tinyjs-0.82.0-macos/tinyjs
case $ARCH in
  arm64)  PY_ARCH=aarch64; PY_SHA=16a5332fb0dcb77f163fc8f8cbccd95be1644cc53e68e5d2a79f50afd6680a0e ;;
  x86_64) PY_ARCH=x86_64;  PY_SHA=f507ae04eb7747cd97cb484e8c5d83936cbfc52d9b08a1f35c00b47c707b1ae1 ;;
  *) echo "unsupported Mac architecture $ARCH"; exit 1 ;;
esac
PY_TGZ=cpython-3.13.16+20261013-$PY_ARCH-apple-darwin-install_only_stripped.tar.gz
PY_URL=https://github.com/astral-sh/python-build-standalone/releases/download/20261013/${PY_TGZ/+/%2B}
PKGS="numpy==2.5.4 scipy==1.18.1 sympy==1.14.0 mpmath==1.3.0 Pint==0.26.1 typing_extensions==4.16.0 platformdirs==4.13.0 flexparser==0.4 flexcache==0.3"

cfg() { python3 -c "import json,sys; print(json.load(open('$APP/tinyjs.json'))['$1'])"; }
VERSION=$(cfg version); TITLE=$(cfg title)
WORK=$(mktemp -d /tmp/tenuvah-build.XXXXXX)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$DL/wheels" "$OUT"

# 1. Portable Python + the app's packages, trimmed, slimmed and checked
if [ ! -f "$DL/$PY_TGZ" ]; then curl -fsSL -o "$DL/$PY_TGZ.part" "$PY_URL"; mv "$DL/$PY_TGZ.part" "$DL/$PY_TGZ"; fi
echo "$PY_SHA  $DL/$PY_TGZ" | shasum -a 256 -c --quiet -
tar -xzf "$DL/$PY_TGZ" -C "$WORK"          # -> $WORK/python
PY="$WORK/python/bin/python3 -I"
$PY -m pip download -q --only-binary=:all: --no-deps --disable-pip-version-check -d "$DL/wheels" $PKGS
$PY -m pip install -q --no-index --find-links "$DL/wheels" --no-deps --no-compile --disable-pip-version-check $PKGS
$PY -m pip uninstall -q -y pip
LIB=$WORK/python/lib/python3.13
rm -rf "$WORK/python/include" "$WORK/python/share" "$LIB"/{test,idlelib,tkinter,turtledemo,ensurepip,lib2to3,venv}
rm -rf "$LIB"/config-3.13-* "$LIB"/lib-dynload/_tkinter* "$WORK"/python/lib/{libtcl,libtk,tcl,tk,itcl,thread}* 2>/dev/null || true
find "$WORK/python/bin" -mindepth 1 ! -name 'python3*' ! -name python -delete
find "$LIB/site-packages" -mindepth 2 -type d \( -name tests -o -name test \) -prune -exec rm -rf {} +
find "$WORK/python" -name __pycache__ -type d -prune -exec rm -rf {} +
$PY -c 'import numpy, scipy, sympy, mpmath, pint, scipy.optimize, scipy.signal, scipy.integrate, scipy.linalg'
$PY "$DEV/build/slim_runtime.py" "$WORK/python" "$APP/resources/python"

# 2. A copy of app/, precompiled, `tinyjs build`, then the runtime into the .app and a fresh signature
rsync -a --exclude dist --exclude .build --exclude __pycache__ "$APP/" "$WORK/app/"
# the app's own scripts ship compiled only too: calc_helper.pyc beside its siblings (-b), sources removed
"$WORK/python/bin/python3" -I -m compileall -q -b --invalidation-mode unchecked-hash "$WORK/app/resources/python" >/dev/null
rm -rf "$WORK"/app/resources/python/*.py "$WORK/app/resources/python/__pycache__"
(cd "$WORK/app" && "$TINY" build --arch "$ARCH")
BUNDLE="$WORK/app/dist/$TITLE.app"
# tinyjs copies resources as data (no exec bits, no symlinks), so the runtime goes in afterwards, as on Linux;
# ditto keeps both, then the bundle is signed again (ad-hoc) so the seal covers it
ditto "$WORK/python" "$BUNDLE/Contents/Resources/app/resources/runtime"
codesign --force --deep --sign - "$BUNDLE"
[ -x "$BUNDLE/Contents/Resources/app/resources/runtime/bin/python3" ] || { echo "the runtime is not inside $BUNDLE"; exit 1; }
codesign --verify --deep --strict "$BUNDLE"
# the packaged Python answers from inside the bundle (a foreign cwd, a bogus PYTHONPATH: it must ignore both)
(cd "$WORK" && printf '{"id":1,"op":"evaluate","expr":"2+2"}\n' | PYTHONPATH=/nonexistent \
  "$BUNDLE/Contents/Resources/app/resources/runtime/bin/python3" -I -X utf8 "$BUNDLE/Contents/Resources/app/resources/python/calc_helper.pyc" --serve \
  | tail -1 | grep -q '"numeric": "4"') || { echo "the bundled Python worker did not answer"; exit 1; }

# 3. Zip the .app and, beside it, the "portable" data folder that switches portable mode on (tinyjs.json)
#    (ditto keeps symlinks, permissions and the signature)
SHIP=$WORK/ship
rm -rf "$SHIP" && mkdir -p "$SHIP/$TITLE Data"
ditto "$BUNDLE" "$SHIP/$TITLE.app"
cat > "$SHIP/$TITLE Data/README.txt" <<EOF
Tenuvah Axiom keeps everything it saves in this folder: settings, history, memory, variables,
crash logs and its browser profile. Keep it with the app; copy it to a new version's folder to keep
your data. Without this folder the app falls back to the usual per-user location.
EOF
ZIP=$OUT/TenuvahAxiom-$VERSION-macos-$ARCH.zip
rm -f "$ZIP.part"
ditto -c -k "$SHIP" "$ZIP.part" && mv "$ZIP.part" "$ZIP"
echo "$ZIP: $(find "$BUNDLE" -type f | wc -l | tr -d ' ') files, $(du -sm "$BUNDLE" | cut -f1) MB unpacked, $(du -m "$ZIP" | cut -f1) MB"
echo "SHA-256 $(shasum -a 256 "$ZIP" | cut -d' ' -f1)"
