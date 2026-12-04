"""Make a bundled Python runtime smaller: fewer megabytes and far fewer files. Run it WITH the runtime it slims
(the .pyc files it writes must match that interpreter), on a staged copy, never on the cached dev\\build\\runtime:

    <runtime>\\python.exe -I dev\\build\\slim_runtime.py <runtime> <app\\resources\\python>      (Windows)
    <runtime>/bin/python3 -I dev/build/slim_runtime.py <runtime> <app/resources/python>        (Linux)

What it does, in order (user request 2026-12-03; measured on 0.1.8: 230 MB / 5,414 files before):
 1. Runs the helper selftest on the untouched runtime and records every module it loaded.
 2. Removes subpackages of SciPy, SymPy and NumPy that the run never loaded AND that no kept file refers to
    (import lines in .py files, quoted names, names inside compiled modules) - repeated until nothing changes, so a
    package only another removed package needs goes too. Also stubs, Cython sources and C headers.
 3. Compiles every .py to a .pyc beside it and deletes the source ("sourceless": tracebacks lose their source
    lines; nothing in the app reads Python source).
 4. Packs pure-Python trees into zip files Python imports from: SymPy and mpmath (both platforms) and, on Windows,
    the standard library as pythonXY.zip (what python.org's own embeddable build does).
 5. Runs the helper selftest again on the result. Any failure exits non-zero: the build stops.
ponytail: step 2 can't see an import built from strings at run time; the trace, the reference scan and the two
selftest runs are the evidence. If a calculation ever fails with "No module named scipy.x", add x to KEEP.
"""
import json
import os
import py_compile
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import encodings.ascii  # noqa: F401  (everything this script needs is loaded before it packs the standard library away)
import encodings.cp1252  # noqa: F401
import encodings.utf_8  # noqa: F401

ROOT, HELPER = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
WIN = (ROOT / "python.exe").exists()
PY = [str(ROOT / "python.exe" if WIN else ROOT / "bin" / "python3"), "-I", "-X", "utf8"]
VER = f"{sys.version_info[0]}{sys.version_info[1]}"
LIB = ROOT / "Lib" if WIN else ROOT / "lib" / f"python{sys.version_info[0]}.{sys.version_info[1]}"
SITE = LIB / "site-packages"
PRUNE = ("scipy", "sympy", "numpy")                      # packages whose unused subpackages may go
NESTED = {"sympy": ("parsing",)}                           # …and one level deeper here (parsing/latex, parsing/autolev…)
KEEP = {"scipy": {"_lib", "special", "optimize", "signal", "integrate", "sparse", "linalg", "constants"}}  # used by the app, whatever the trace says
ZIPPED = ("sympy", "mpmath")                              # pure Python, no data files read at run time
JUNK = {".pyi", ".pxd", ".pyx", ".h", ".c", ".lib", ".a", ".f", ".f90", ".pyf"}
# Test and documentation support that ships inside the packages: never imported by a calculation, and their import
# lists would keep every subpackage alive (scipy/conftest.py names them all). Removed unless the traced run loaded them.
SUPPORT = {"conftest", "_public_api", "_array_api_docs_tables", "_testutils", "_pytesttester"}
assert Path(sys.prefix).resolve() == ROOT, f"run this with the runtime's own Python ({ROOT}), not {sys.prefix}"


def size(path=ROOT):
    files = [f for f in path.rglob("*") if f.is_file()]
    return sum(f.stat().st_size for f in files) / 2 ** 20, len(files)


def selftest(dump=None):
    """The helper's own selftest on this runtime; dump: write the names of every loaded module there."""
    code = ("import atexit, json, runpy, sys\n"
            f"sys.argv = [{str(HELPER / 'calc_helper.py')!r}, '--selftest']\n"
            + (f"atexit.register(lambda: json.dump(sorted(sys.modules), open({str(dump)!r}, 'w')))\n" if dump else "")
            + "runpy.run_path(sys.argv[0], run_name='__main__')\n")
    r = subprocess.run(PY + ["-c", code], capture_output=True, text=True, encoding="utf-8", cwd=str(ROOT.parent))
    if r.returncode or "selftest ok" not in r.stdout:
        sys.exit("helper selftest failed on this runtime:\n" + (r.stdout + r.stderr)[-3000:])


def candidates(loaded):
    """{dotted name: folder} of subpackages the traced run never touched."""
    out = {}
    for pkg in PRUNE:
        groups = [(pkg, SITE / pkg)] + [(f"{pkg}.{n}", SITE / pkg / n) for n in NESTED.get(pkg, ())]
        for prefix, folder in groups:
            # a dotted folder (.dylibs on macOS) is a wheel's bundled libraries, not a subpackage
            for d in sorted(p for p in folder.iterdir() if p.is_dir() and p.name != "__pycache__" and not p.name.startswith(".")):
                name = f"{prefix}.{d.name}"
                used = name in loaded or any(m.startswith(name + ".") for m in loaded)
                if not used and d.name not in KEEP.get(pkg, ()) and not any(name.startswith(k + ".") or k == name for k in out):
                    out[name] = d
    return out


def referenced(name, text_files, binary_files, inside):
    """Does any kept file refer to the subpackage `name` (e.g. scipy.stats)? inside: files of name's parent package."""
    parent, leaf = name.rsplit(".", 1)
    dotted = re.compile(rf"(?<![\w.]){re.escape(name)}(?![\w])")
    quoted = re.compile(rf"""['"]{re.escape(name)}(?:\.[\w.]*)?['"]""")
    relative = re.compile(rf"from\s+\.+\s*{re.escape(leaf)}\b|from\s+\.+[\w.]*\s+import\s+[^#]*\b{re.escape(leaf)}\b"
                          rf"|from\s+{re.escape(parent)}\s+import\s+[^#]*\b{re.escape(leaf)}\b")
    for f, text in text_files:
        if quoted.search(text):
            return f
        for line in text.splitlines():
            s = line.strip()
            if s.startswith(("from ", "import ")) and (dotted.search(s) or (relative.search(s) and (f in inside or s.startswith(f"from {parent} ")))):
                return f
    needle = name.encode()
    for f, data in binary_files:
        if needle in data:
            return f
    return None


def prune(loaded):
    cand = candidates(loaded)
    texts, binaries = {}, {}
    for f in SITE.rglob("*"):
        if f.is_file() and f.suffix == ".py":
            module = ".".join(f.relative_to(SITE).with_suffix("").parts)
            if f.stem in SUPPORT and module not in loaded:
                f.unlink()
                continue
            texts[f] = f.read_text(encoding="utf-8", errors="replace")
        elif f.is_file() and f.suffix in (".pyd", ".so") or ".so." in f.name:
            binaries[f] = f.read_bytes()
    removed = dict(cand)
    while True:  # a candidate referenced by a kept file is kept, and then its own references count too
        gone = tuple(removed.values())
        kept_text = [(f, t) for f, t in texts.items() if not any(g in f.parents for g in gone)]
        kept_bin = [(f, b) for f, b in binaries.items() if not any(g in f.parents for g in gone)]
        back = {}
        for name, folder in removed.items():
            parent_dir = folder.parent
            inside = {f for f, _ in kept_text if parent_dir in f.parents}
            by = referenced(name, kept_text, kept_bin, inside)
            if by:
                back[name] = by
        if not back:
            break
        for name, by in back.items():
            print(f"  keep {name:28} referenced by {by.relative_to(SITE)}")
            del removed[name]
    for name, folder in sorted(removed.items()):
        mb, n = size(folder)
        print(f"  drop {name:28} {mb:6.1f} MB  {n} files")
        shutil.rmtree(folder)
    return removed


def junk():
    n = 0
    for f in list(LIB.rglob("*")):
        if f.is_dir() and f.name == "__pycache__":
            shutil.rmtree(f)
        elif f.is_file() and f.suffix in JUNK and not any(p.endswith(".dist-info") for p in f.parts):  # licences stay
            f.unlink()
            n += 1
    for d in (SITE / "numpy" / "_core" / "include", SITE / "numpy" / "_core" / "lib"):
        shutil.rmtree(d, ignore_errors=True)
    return n


def sourceless():
    done, kept = [], 0
    for f in LIB.rglob("*.py"):
        try:
            py_compile.compile(str(f), cfile=str(f) + "c", doraise=True, invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)
            done.append(f)
        except (py_compile.PyCompileError, OSError, RecursionError):
            kept += 1  # a template or a Python 2 file: left as it is
    for f in done:
        if not (not WIN and f == LIB / "os.py"):  # Linux finds its standard library by this file
            f.unlink()
    return len(done), kept


def pack(target, base, trees):
    """Move the files under each tree into the zip `target`, stored relative to `base`."""
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for tree in trees:
            for f in sorted(tree.rglob("*")) if tree.is_dir() else [tree]:
                if f.is_file():
                    z.write(f, f.relative_to(base).as_posix())
    for tree in trees:
        shutil.rmtree(tree) if tree.is_dir() else tree.unlink()


def main():
    before = size()
    trace = ROOT.parent / "slim-trace.json"
    selftest(trace)
    loaded = set(json.loads(trace.read_text()))
    trace.unlink()
    print(f"before: {before[0]:.0f} MB, {before[1]} files; the selftest loaded {len(loaded)} modules")
    prune(loaded)
    print(f"  removed {junk()} stub, header and Cython files")
    done, kept = sourceless()
    print(f"  compiled {done} modules to .pyc and removed their source ({kept} left as they were)")
    if WIN:  # (the path files first: once the standard library is packed this process can't load new modules)
        (ROOT / f"python{VER}._pth").write_text(f"python{VER}.zip\nLib\nDLLs\nLib\\site-packages\nLib\\site-packages\\purelibs.zip\n", encoding="ascii")
    else:
        (SITE / "purelibs.pth").write_text("purelibs.zip\n", encoding="ascii")
    pack(SITE / "purelibs.zip", SITE, [SITE / p for p in ZIPPED])
    if WIN:
        pack(ROOT / f"python{VER}.zip", LIB, [p for p in LIB.iterdir() if p.name != "site-packages"])
    selftest()
    after = size()
    print(f"after:  {after[0]:.0f} MB, {after[1]} files; the helper selftest passes on the slim runtime")


if __name__ == "__main__":
    main()
