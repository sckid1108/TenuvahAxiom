r"""Time from starting the Python worker to its {"ready"} line (what the first calculation waits for).

Usage: python worker-startup.py <resources dir> [python.exe]
  <resources dir> = <unzipped app>\resources (uses its runtime\python.exe) or app\resources with the dev venv's python."""
import subprocess
import sys
import time
from pathlib import Path

res = Path(sys.argv[1])
python = str(Path(sys.argv[2]).resolve()) if len(sys.argv) > 2 else str(res / "runtime/python.exe")
for run in range(3):
    t0 = time.perf_counter()
    p = subprocess.Popen([python, "-X", "utf8", "-u", str(res / "python/calc_helper.py"), "--serve"],
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    p.stdout.readline()
    print(f"run {run + 1}: ready after {time.perf_counter() - t0:.2f} s")
    p.stdin.close()
    p.wait()
