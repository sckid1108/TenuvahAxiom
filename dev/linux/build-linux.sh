#!/usr/bin/env bash
# Build the portable Linux archive: dev/build/TenuvahAxiom-<version>-linux-<x86_64|arm64>.tar.gz (the CPU it runs on)
# Untar anywhere and run TenuvahAxiom/tenuvah-axiom: no installer, no root, nothing outside the folder except the
# user's data (XDG dirs) and the .desktop entry TinyJS registers on first run. Needs WebKitGTK 4.1 (libwebkit2gtk-4.1-0).
#   wsl -d Ubuntu -- bash dev/linux/build-linux.sh      (from the project folder on Windows)
# Downloads once into dev/dl/linux (sha256-checked): the portable CPython (python-build-standalone) and the
# Linux wheels of the same packages the Windows runtime ships. Staging happens on the Linux filesystem
# (/tmp: symlinks and exec bits; NTFS mounts keep neither reliably) and is removed afterwards.
set -euo pipefail
DEV=$(cd "$(dirname "$0")/.." && pwd)
APP=$(cd "$DEV/../app" && pwd)
OUT=$DEV/build
TINY=$DEV/tinyjs-0.87.0-linux/tinyjs   # release tarball from github.com/tarwin/tinyjsapp v0.87.0 for this CPU, SHA-256 checked (dev/dl/tinyjs-0.87.0)
# Same Python and packages as the Windows ZIP (dev/build/make_runtime.py lists them from the dev venv).
# The "stripped" build: no debug symbols (binutils 2.42's strip corrupts these binaries, so don't strip them here).
# x86_64 or ARM64 follows the machine it runs on (the slim step runs the bundled Python's selftest, so build natively).
case $(uname -m) in
  x86_64)  ARCH=x86_64; PY_ARCH=x86_64;  DL=$DEV/dl/linux;       PY_SHA=d0080766b6b74aeb81e1949ef0d9a20e6c17f7b160fb295a69b936ccb17660be ;;
  aarch64) ARCH=arm64;  PY_ARCH=aarch64; DL=$DEV/dl/linux-arm64; PY_SHA=69a30ed26198178732c37b8de0b6b5191479fbacfe526954da776befe38f18e7 ;;
  *) echo "unsupported CPU $(uname -m)"; exit 1 ;;
esac
PY_TGZ=cpython-3.13.16+20261013-$PY_ARCH-unknown-linux-gnu-install_only_stripped.tar.gz
PY_URL=https://github.com/astral-sh/python-build-standalone/releases/download/20261013/${PY_TGZ/+/%2B}
PKGS="numpy==2.5.4 scipy==1.18.1 sympy==1.14.0 mpmath==1.3.0 Pint==0.26.1 typing_extensions==4.16.0 platformdirs==4.13.0 flexparser==0.4 flexcache==0.3"

cfg() { python3 -c "import json,sys; print(json.load(open('$APP/tinyjs.json'))['$1'])"; }
VERSION=$(cfg version); NAME=$(cfg name); TITLE=$(cfg title)
PRODUCT=TenuvahAxiom   # folder name: no spaces on Linux
WORK=$(mktemp -d /tmp/tenuvah-build.XXXXXX)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$DL/wheels" "$OUT"

# 1. Portable Python + the app's packages, trimmed and precompiled
if [ ! -f "$DL/$PY_TGZ" ]; then curl -fsSL -o "$DL/$PY_TGZ.part" "$PY_URL"; mv "$DL/$PY_TGZ.part" "$DL/$PY_TGZ"; fi
echo "$PY_SHA  $DL/$PY_TGZ" | sha256sum -c --quiet -
tar -xzf "$DL/$PY_TGZ" -C "$WORK"          # -> $WORK/python
PY="$WORK/python/bin/python3 -I"   # -I: a copy in ~/.local/lib/python3.13 would otherwise count as installed
$PY -m pip download -q --only-binary=:all: --no-deps --disable-pip-version-check -d "$DL/wheels" $PKGS
# Wheel hashes are recorded the first time and checked on every later build (a changed wheel stops the build).
if [ -f "$DL/wheels.sha256" ]; then (cd "$DL/wheels" && sha256sum -c --quiet "$DL/wheels.sha256")
else (cd "$DL/wheels" && sha256sum *.whl > "$DL/wheels.sha256"); fi
$PY -m pip install -q --no-index --find-links "$DL/wheels" --no-deps --no-compile --disable-pip-version-check $PKGS
$PY -m pip uninstall -q -y pip
LIB=$WORK/python/lib/python3.13
rm -rf "$WORK/python/include" "$WORK/python/share" "$LIB"/{test,idlelib,tkinter,turtledemo,ensurepip,lib2to3,venv}
rm -rf "$LIB"/config-3.13-* "$LIB"/lib-dynload/_tkinter* "$WORK"/python/lib/{libtcl,libtk,tcl,tk,itcl,thread}* 2>/dev/null || true
find "$WORK/python/bin" -mindepth 1 ! -name 'python3*' ! -name python -delete
find "$LIB/site-packages" -mindepth 2 -type d \( -name tests -o -name test \) -prune -exec rm -rf {} +
find "$WORK/python" -name __pycache__ -type d -prune -exec rm -rf {} +
$PY -c 'import numpy, scipy, sympy, mpmath, pint, scipy.optimize, scipy.signal, scipy.integrate, scipy.linalg'
# Slim it (same step as the Windows build): unused SciPy/SymPy parts out, compiled-only Python, SymPy/mpmath in a zip.
# Runs the helper selftest before and after; a failure stops the build (set -e).
$PY "$DEV/build/slim_runtime.py" "$WORK/python" "$APP/resources/python"

# 2. TinyJS build from a copy of app/ (app/ itself stays sources only)
rsync -a --exclude dist --exclude .build --exclude __pycache__ "$APP/" "$WORK/app/"
(cd "$WORK/app" && "$TINY" build)

# 3. Stage TenuvahAxiom/: TinyJS output + Python + README
STAGE=$WORK/$PRODUCT
mv "$WORK/app/dist" "$STAGE"
[ -f "$STAGE/app-files/entry.js" ] || { echo "app-files/ is missing from the build (the app doesn't start without it)"; exit 1; }
mv "$WORK/python" "$STAGE/resources/runtime"
# the app's own scripts ship compiled only too: calc_helper.pyc beside its siblings (-b), sources removed
"$STAGE/resources/runtime/bin/python3" -I -m compileall -q -b --invalidation-mode unchecked-hash "$STAGE/resources/python" >/dev/null
rm -rf "$STAGE"/resources/python/*.py "$STAGE/resources/python/__pycache__"
cat > "$STAGE/README.txt" <<EOF
$TITLE $VERSION — portable (Linux $ARCH)

Run:      ./$NAME   (from this folder, or double-click it in a file manager). No installation, no root.
Data:     everything the app saves (settings, history, memory, variables, crash logs, caches, its
          browser profile) goes into $PRODUCT-data/ beside this folder; nothing goes into your home
          folder, and no menu entry is added. Keep the two folders together.
Move:     move both folders anywhere (together).
Update:   untar the new version next to $PRODUCT-data/ (or copy that folder beside it).
Remove:   delete both folders.
Needs:    glibc 2.35 or newer (Ubuntu 22.04+, Debian 12+) and two system libraries, WebKitGTK 4.1 and
          Ayatana AppIndicator 3 (most desktop installs have both). Debian/Ubuntu:
            sudo apt install libwebkit2gtk-4.1-0 libayatana-appindicator3-1
Windows:  runs under WSL2 with WSLg (Windows 11): untar inside WSL and run it there. WSLg draws its own
          title bar (no app icon there) and doesn't support "Keep on top".

Bundled:  Python $("$STAGE/resources/runtime/bin/python3" -c 'import sys; print(sys.version.split()[0])') with NumPy, SciPy, SymPy, mpmath and Pint
          (resources/runtime; licences in resources/runtime/lib/python3.13/site-packages/*.dist-info),
          Plotly.js and MathLive (MIT). Help > About lists every version.

Help:     F1 (Help > User manual) explains every mode and lists every function with Try-it examples.
EOF

# 4. tar.gz
TGZ=$OUT/$PRODUCT-$VERSION-linux-$ARCH.tar.gz
# "portable" (tinyjs.json linux block): the data folder beside the app's folder switches it on, so it ships too
mkdir -p "$WORK/$PRODUCT-data"
cat > "$WORK/$PRODUCT-data/README.txt" <<EOF
Tenuvah Axiom keeps everything it saves in this folder: settings, history, memory, variables,
crash logs and its browser profile. Keep it with the app; copy it to a new version's folder to keep
your data. Without this folder the app falls back to the usual per-user location.
EOF
tar -czf "$TGZ.part" -C "$WORK" "$PRODUCT" "$PRODUCT-data" && mv "$TGZ.part" "$TGZ"   # an interrupted build never leaves a truncated archive under the final name
echo "$TGZ: $(find "$STAGE" -type f | wc -l) files, $(du -sm "$STAGE" | cut -f1) MB unpacked, $(du -m "$TGZ" | cut -f1) MB"
echo "SHA-256 $(sha256sum "$TGZ" | cut -d' ' -f1)"
