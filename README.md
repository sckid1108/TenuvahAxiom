<div align="center">

<img src="app/icon.png" width="128" alt="Tenuvah Axiom icon">

# Tenuvah Axiom

**A graphing, symbolic and engineering calculator for the desktop.**
The ease of Windows Calculator, the graphing of Desmos, the step-by-step algebra of Symbolab,
and the unit sense of an engineer's notebook, in one small portable app that never touches the network.

![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-0b1220)
![License](https://img.shields.io/badge/license-MIT-22d3ee)
[![Version](https://img.shields.io/badge/version-0.2.0-a78bfa)](CHANGELOG.md)
![Offline](https://img.shields.io/badge/network-none%20at%20runtime-f0abfc)

<img src="dev/screenshots/skins/graph-3d.png" alt="Graphing mode: a 3D surface and a space curve, with the history panel" width="900">

</div>

---

## What it is

Tenuvah Axiom is nine calculators that share one memory, one history and one set of variables:

| Mode | What it does |
|---|---|
| **Standard** | The everyday keypad, with real operator precedence (2 + 3 × 4 = 14). |
| **Scientific** | Trig, logs, powers, Σ, Π, ∫, limits and derivatives, typed as text or drawn as 2D math. |
| **Graphing** | Desmos-style rows: functions, polar, parametric, implicit, 3D surfaces, space curves and complex domain colouring. |
| **Programmer** | Hex, decimal, octal and binary at 8–64 bits, every bitwise operation, and a live IEEE 754 inspector. |
| **Date calculation** | The difference between two dates, or a date plus years, months and days. |
| **Symbolic solver** | 26 actions with worked steps: solve, factor, integrate, Laplace, eigenvalues, ODEs, vector calculus and more. |
| **Physics** | About 200 formulas in 26 topics. Enter what you know, with units, and solve for any unknown. |
| **Constants** | All 445 CODATA 2022 constants, with units and uncertainty, one click from a calculation. |
| **Conversion** | 18 unit categories, plus a free-form line for any unit at all: `60 mph to km/h`. |

Everything runs locally. There is no account, no telemetry and no internet connection at runtime.

## A tour

### Math that looks like math

Every expression field in Scientific and Symbolic switches between plain text and a **Word-style equation editor**
(Ctrl+E). Fractions, roots, sums and integrals are drawn as you type them, and both views give the same answer.

<img src="dev/screenshots/skins/scientific-equation.png" alt="Scientific mode with a fraction, a log base and a sum drawn as 2D math" width="820">

### Answers with the working shown

The Symbolic solver explains itself: the discriminant of a quadratic, each rule of a derivative, every
Gauss–Jordan row operation, each substitution in an integral. Results can be copied, reused, or sent to the graph.

<img src="dev/screenshots/skins/symbolic-solve.png" alt="Solving a quadratic equation step by step" width="820">

It also handles differential equations, both symbolically and numerically:

<img src="dev/screenshots/skins/symbolic-ode.png" alt="A damped oscillator solved numerically and plotted" width="820">

### Graphs in every coordinate system

Type a row and it is drawn: y = f(x), r = f(θ), (x(t), y(t)), implicit curves, z = f(x, y) surfaces, 3D curves, and
w = f(z) **domain colouring** for complex functions. Unknown letters become sliders you can animate. Roots, extrema
and intersections are marked for you. Axes can be linear, log or decibel, and rows can carry units such as volts
and seconds.

<table>
<tr>
<td><img src="dev/screenshots/skins/graph-complex.png" alt="Domain colouring of (z²−1)/(z²+1)"></td>
<td><img src="dev/screenshots/skins/pcb-dark.png" alt="x·sin(x) with its roots and extrema marked, in the PCB dark skin"></td>
</tr>
<tr>
<td align="center"><sub>Complex domain colouring: poles and zeros at a glance</sub></td>
<td align="center"><sub>Points of interest, in the PCB green skin</sub></td>
</tr>
</table>

### Units everywhere

Units are understood in every mode that does math: `5 V / 4.7 kΩ` gives `1.0638 mA`. Results use the right SI
prefix, `to` converts any result, and a mismatch explains itself: "Can't add a length (m) and a time (s)".

### An engineer's formula book

Pick a formula, fill in what you know (with units, or shorthand like `4.7k` and `220n`), and solve for any unknown.
Filters come with a Bode plot. The library covers mechanics, electromagnetism with Maxwell's equations,
DC and AC circuits, filters, RF and transmission lines, fluids, heat, waves and optics.

<img src="dev/screenshots/skins/physics-bode.png" alt="Series RLC band-pass quality factor with its Bode plot" width="820">

### Bits, bytes and floating point

Programmer mode works the way an embedded developer thinks: word sizes, signed or unsigned, arithmetic, logical and
rotating shifts, one's and two's complement. The IEEE 754 view shows exactly what a float stores, and how far that is
from what you typed.

<img src="dev/screenshots/skins/programmer-ieee.png" alt="IEEE 754 view of 0.1 as a 32-bit float" width="820">

### Make it yours

Six skins, each with a dark and a light theme. There is also a compact always-on-top mini mode, a resizable history,
memory and variables panel, a full user manual (F1) whose 120 examples you can try in one click, and export of your
history to PDF, Markdown or Excel.

<table>
<tr>
<td><img src="dev/screenshots/skins/aurora-dark.png" alt="Aurora dark"></td>
<td><img src="dev/screenshots/skins/scope-dark.png" alt="Scope dark"></td>
<td><img src="dev/screenshots/skins/indigo-light.png" alt="Indigo light"></td>
</tr>
<tr>
<td align="center"><sub>Aurora</sub></td><td align="center"><sub>Scope</sub></td><td align="center"><sub>Indigo</sub></td>
</tr>
<tr>
<td><img src="dev/screenshots/skins/fluent-light.png" alt="Fluent light"></td>
<td><img src="dev/screenshots/skins/keystone-dark.png" alt="Keystone dark"></td>
<td><img src="dev/screenshots/skins/pcb-light.png" alt="PCB light"></td>
</tr>
<tr>
<td align="center"><sub>Fluent</sub></td><td align="center"><sub>Keystone</sub></td><td align="center"><sub>PCB</sub></td>
</tr>
</table>

---

## How it was built

### The architecture

Tenuvah Axiom is a [TinyJS](https://tinyjs.app) app. TinyJS pairs a small JavaScript backend (txiki.js) with the
operating system's own web view: WebView2 on Windows, WebKitGTK on Linux. That keeps the shell to a few megabytes,
instead of shipping a whole browser the way Electron does.

The mathematics runs in **one persistent Python process** with NumPy, SciPy, SymPy, mpmath and Pint. It starts with
the app, loads its heavy libraries lazily, and answers requests in about a millisecond to a few hundred
milliseconds. The page and the worker talk over plain JSON lines on standard input and output. There are no ports,
no local server and no network.

```mermaid
flowchart LR
    subgraph Window["App window (WebView2 / WebKitGTK)"]
        UI["Nine modes<br/>MathLive equation editor<br/>Plotly graphs"]
    end
    subgraph Backend["TinyJS backend (txiki.js)"]
        B["Validates every request<br/>files, menus, window state<br/>crash logs, timeouts"]
    end
    subgraph Worker["Python worker"]
        P["SymPy · NumPy · SciPy<br/>mpmath · Pint"]
    end
    UI -- "tiny.api.call('compute', …)" --> B
    B -- "one JSON line on stdin" --> P
    P -- "one JSON line on stdout" --> B
    B --> UI
```

### Some of the interesting problems

- **Exact by default.** Decimals are read as exact fractions (4.7 is 47/10), so `0.1 + 0.2` is exactly `3/10`.
  Rounding happens only for display, at 32, 64 or 128-bit precision. The 128-bit mode uses mpmath for 34
  significant digits, because NumPy has no float128 on Windows.
- **Steps that SymPy doesn't give you.** SymPy only exposes worked steps for integrals. The steps for derivatives,
  equations, row reduction, determinants, limits (L'Hôpital), series and ODEs are generated on top of it.
- **Units inside a symbolic engine.** Units become positive symbols for the SI base units inside SymPy, so algebra,
  calculus and solving carry them for free. Angles, offset temperatures (°C, °F), rpm and frequency all need
  special care.
- **Text ↔ equation, both ways.** A hand-written converter turns MathLive's LaTeX into calculator syntax and back.
  A test suite checks 222 round trips against the real Python engine, so no conversion silently changes a value.
- **Fast and small.** The bundled Python is trimmed at build time. A script traces which modules the test suite
  actually loads, removes the unused parts of SciPy and SymPy, keeps only compiled bytecode and packs pure-Python
  libraries into zip archives. Then it runs the full engine test again on the result. That took the Windows
  download from 83 MB to 68 MB, and the file count from 5,414 to 1,146.

### Tested in the real window

Every feature is checked by a **466-check self-test** that drives the real app window: every mode, every skin, the
equation editor, every user-manual example, worker crashes and restarts, and file export. Alongside it run a Python
engine self-test (including a run that solves every physics formula for every unknown), Node tests for the
equation converter and the Programmer core, and a native check that sends real keystrokes and inspects the window
through Win32.

### Built with Claude Code

Tenuvah Axiom was designed by Tenuvah Designs and built in collaboration with
[Claude Code](https://claude.com/claude-code), Anthropic's coding agent. Product decisions came from the designer.
Claude wrote and refactored the code, ran the tests in the native window, audited the code base, and fixed what
the audits found. [`CLAUDE.md`](CLAUDE.md) is the project's living design record: every product decision, quirk
and test result is written down there as it happened.

---

## Getting started

### Run a release

Download the latest build from the [Releases page](https://github.com/sckid1108/TenuvahAxiom/releases/latest). What changed in each version is in the [changelog](CHANGELOG.md).
Tenuvah Axiom is portable: there is no installer, and it needs no administrator rights.

- **Windows 10/11 (64-bit):** unzip `TenuvahAxiom-<version>-win-x64.zip` (Intel/AMD) or `-win-arm64.zip` (Windows on ARM, built natively) anywhere, then run `Tenuvah Axiom.exe`.
  WebView2 is already part of Windows. The exe isn't code-signed yet, so Windows SmartScreen may ask you to confirm
  (More info → Run anyway).
- **Linux (x86_64 or ARM64):** untar `TenuvahAxiom-<version>-linux-x86_64.tar.gz` (or `-linux-arm64.tar.gz`) and run `TenuvahAxiom/tenuvah-axiom`.
  It needs glibc 2.35+, `libwebkit2gtk-4.1-0` and `libayatana-appindicator3-1`.
- **macOS (Apple Silicon or Intel):** unzip `TenuvahAxiom-<version>-macos-arm64.zip` (M1 and later) or `-macos-x86_64.zip` (Intel) and open `Tenuvah Axiom.app`. The app
  isn't notarized by Apple, so the first time macOS blocks it: open System Settings → Privacy & Security and click
  **Open Anyway**. The Mac build is made by GitHub Actions and hasn't been tried on a real Mac yet.

Everything the app saves (settings, history, memory, variables, crash logs, its browser profile) stays next to
the app, not in your user profile: in `Tenuvah Axiom\data\` on Windows, in `TenuvahAxiom-data/` beside the
`TenuvahAxiom/` folder on Linux, and in `Tenuvah Axiom Data` beside `Tenuvah Axiom.app` on macOS. Keep that folder
with the app, and copy it next to a newer version to keep your data. Without it, the app falls back to the usual
per-user folder.

### Build from source

You need Windows with PowerShell 7 and Python 3.13. The Linux build also needs WSL with Ubuntu.

1. Create the dev virtualenv in `dev/venv` with `numpy 2.5.4`, `scipy 1.18.1`, `sympy 1.14.0`, `mpmath 1.3.0` and
   `pint 0.26.1`.
2. Put the [TinyJS 0.82.0](https://github.com/tarwin/tinyjsapp/releases/tag/v0.82.0) release in
   `dev/tinyjs-0.82.0` (Windows), and in `dev/tinyjs-0.82.0-linux` for the Linux build.
3. Then:

```powershell
pwsh -File dev\run.ps1             # run in dev mode (hot reload, F12 dev tools)
pwsh -File dev\run.ps1 -SelfTest   # the 466-check UI self-test in the real window
pwsh -File dev\build.ps1           # portable Windows ZIP -> dev\build\
wsl -d Ubuntu -- bash dev/linux/build-linux.sh   # portable Linux tar.gz
```

GitHub Actions builds all three platforms (`.github/workflows/release.yml`): pushing a tag `vX.Y.Z` that matches
the version in `app/tinyjs.json` builds them and publishes a release; running the workflow by hand only builds.

`CLAUDE.md` has every command, the full layout of the code, and the reasoning behind it.

## Project layout

```
app/                    everything that ships
  src/backend/          TinyJS backend: validation, the Python worker, files, window, menus
  src/frontend/         the page: one script per mode, the equation editor, the palette, the manual
  resources/python/     the math engine: parser, symbolic solver, graphing, units, physics, export
dev/                    everything that doesn't ship: build and test scripts, tests, specs, screenshots
CLAUDE.md               the design record
```

## Acknowledgements

Built on [TinyJS](https://tinyjs.app), [SymPy](https://www.sympy.org), [NumPy](https://numpy.org),
[SciPy](https://scipy.org), [mpmath](https://mpmath.org), [Pint](https://pint.readthedocs.io),
[MathLive](https://cortexjs.io/mathlive/) and [Plotly.js](https://plotly.com/javascript/), and inspired by
Windows Calculator, PowerToys Run, Desmos and Symbolab. Physical constants are CODATA 2022, by way of SciPy.
Each bundled library keeps its own licence.

## License

[MIT](LICENSE) © 2026 Tenuvah Designs

---

[![Buy Me A Coffee](https://cdn.buymeacoffee.com/buttons/default-orange.png)](https://buymeacoffee.com/tenuvahdesigns)

