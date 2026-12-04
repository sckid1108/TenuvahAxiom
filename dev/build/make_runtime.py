"""Build the Python runtime that ships in the portable ZIP (resources/runtime).

Run with the dev venv's interpreter:  dev\\venv\\Scripts\\python.exe dev\\build\\make_runtime.py [--force]
It copies the venv's base CPython (the exact interpreter every test ran on) without tests/Tk/IDLE, adds the
app's packages plus their declared dependencies (file by file from each package's RECORD), drops test
folders, writes a ._pth so the runtime is isolated (ignores PYTHONPATH, PYTHONHOME, user site-packages,
the registry), and precompiles everything (unchecked-hash .pyc: valid wherever the folder is unzipped).
"""
import importlib.metadata as md
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOTS = ["numpy", "scipy", "sympy", "mpmath", "pint"]
OUT = Path(__file__).resolve().parent / "runtime"
BASE = Path(sys.base_prefix)
SITE = Path(next(p for p in sys.path if p.endswith("site-packages")))
SKIP_LIB = {"site-packages", "test", "idlelib", "tkinter", "turtledemo", "ensurepip", "__pycache__", "venv", "lib2to3"}
SKIP_DLLS = re.compile(r"^(_tkinter\.pyd|tcl\d+t?\.dll|tk\d+t?\.dll|zlib1\.dll\.bak)$", re.I)
TEST_DIRS = {"tests", "test"}


def needed():
    """The roots plus everything they require (markers evaluated for this platform, no extras)."""
    seen, todo = {}, list(ROOTS)
    while todo:
        name = todo.pop()
        key = re.sub(r"[-_.]+", "-", name).lower()
        if key in seen:
            continue
        dist = md.distribution(name)
        seen[key] = dist
        for req in dist.requires or []:
            req_name, _, marker = req.partition(";")
            if "extra" in marker:
                continue
            if marker.strip():
                from pip._vendor.packaging.markers import Marker  # pip's vendored copy: always in the venv
                if not Marker(marker.strip()).evaluate():
                    continue
            todo.append(re.split(r"[\s<>=!~\[(]", req_name.strip(), maxsplit=1)[0])
    return seen


def copy_base():
    for f in ["python.exe", "pythonw.exe", "python3.dll", f"python{sys.version_info[0]}{sys.version_info[1]}.dll",
              "vcruntime140.dll", "vcruntime140_1.dll", "LICENSE.txt"]:
        if (BASE / f).exists():
            shutil.copy2(BASE / f, OUT / f)
    (OUT / "DLLs").mkdir()
    for f in (BASE / "DLLs").iterdir():
        if f.is_file() and not SKIP_DLLS.match(f.name):
            shutil.copy2(f, OUT / "DLLs" / f.name)
    shutil.copytree(BASE / "Lib", OUT / "Lib", ignore=lambda d, names: [n for n in names if n in SKIP_LIB or n.endswith(".pyc")])


def copy_packages(dists):
    dest = OUT / "Lib" / "site-packages"
    dest.mkdir(parents=True, exist_ok=True)
    for dist in dists.values():
        for f in dist.files or []:
            src = Path(dist.locate_file(f)).resolve()
            try:
                rel = src.relative_to(SITE)
            except ValueError:
                continue  # console scripts in ..\Scripts: not needed
            if "__pycache__" in rel.parts or src.suffix == ".pyc" or TEST_DIRS & set(rel.parts[1:-1]):
                continue
            (dest / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dest / rel)


def main():
    done = OUT.parent / "runtime.complete"  # written last (beside the folder, so it never ships): an interrupted run leaves a partial folder, which is rebuilt
    if OUT.exists():
        if "--force" not in sys.argv and done.exists():
            print(f"runtime exists: {OUT} (use --force to rebuild)")
            return
        done.unlink(missing_ok=True)
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    copy_base()
    dists = needed()
    copy_packages(dists)
    ver = f"{sys.version_info[0]}{sys.version_info[1]}"
    # Isolated: exactly these paths; no site import, no environment variables, no registry, no user site.
    (OUT / f"python{ver}._pth").write_text("Lib\nDLLs\nLib\\site-packages\n", encoding="ascii")
    py = OUT / "python.exe"
    subprocess.run([str(py), "-m", "compileall", "-q", "-j", "0", "--invalidation-mode", "unchecked-hash", str(OUT / "Lib")], check=False)
    subprocess.run([str(py), "-c", "import numpy, scipy, sympy, mpmath, pint"], check=True)  # the runtime works before it is marked complete
    done.write_text("ok\n", encoding="ascii")
    size = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file()) / 2**20
    print(f"runtime: {OUT}  Python {sys.version.split()[0]}  {size:.0f} MB")
    print("packages:", ", ".join(f"{d.metadata['Name']} {d.version}" for d in sorted(dists.values(), key=lambda d: d.metadata["Name"].lower())))


if __name__ == "__main__":
    main()
