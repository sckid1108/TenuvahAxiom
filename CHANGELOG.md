# Changelog

All notable changes to Tenuvah Axiom. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.8] - 2026-12-29

### Fixed
- °C and °F inside a compound unit (62 °C/W, 10 mV/°C, W/(m²·°C), ppm/°C) were read as an absolute temperature, giving
  wrong answers with no warning: 62 °C/W became 335.15 K/W. They are now temperature differences, so 5 W × 62 °C/W = 310 K.
  They also work as targets (1 K/W to °C/W). A temperature on its own, like 25 °C, still converts as before. This applies
  in every mode, in saved variables and in Physics fields.
- `mil` was read as an angle. It is now a thousandth of an inch: 10 mil = 0.254 mm.
- Text with a degree sign (25 °C, 30°) can now be switched to the Equation view.

## [0.2.7] - 2026-12-29

### Added
- If the app crashed or was force-quit, it saves a crash log about it the next time it starts (Help → Crash logs),
  with the end of that run's log.

### Changed
- Built on TinyJS 0.87.0.

## [0.2.6] - 2026-12-29

### Fixed
- Power levels in dBm, dBW and dBµW were treated as multipliers, giving wrong answers with no warning (30 dBm showed
  37.8 mW, 10 mW to dBm showed 7.94). They now convert logarithmically both ways: 30 dBm = 1 W, 10 mW to dBm = 10 dBm,
  and 10 dBm + 10 dBm = 20 mW. This applies in every mode, in saved variables and in Physics fields.
- Plain dB and nepers now explain that they need a ratio, since dB can mean power or amplitude, instead of giving a
  number. dBu (power or audio voltage?), octave and decade are refused with a reason too.

## [0.2.5] - 2026-12-28

### Changed
- Built on TinyJS 0.86.0. On Windows and Linux the app no longer unpacks a copy of itself into `.tjs` in your home
  folder for every version: its files are plain files in `app-files/` beside the program. Keep that folder with it.
  The new version removes the copies older versions left there.
- On macOS the app also opens from a folder with `#` or `%` in its name.

## [0.2.4] - 2026-12-28

### Added
- The app keeps a log of what its engine side reports, including errors, in `app.log` in its data folder
  (`Tenuvah Axiom\data\Logs\` on Windows). It stays under 5 MB; attach it to a bug report.

### Changed
- Built on TinyJS 0.85.0. Dropping a file on the window no longer replaces the calculator, large exports and
  long histories pass to the backend faster, and Windows says so plainly when WebView2 is missing.

## [0.2.3] - 2026-12-17

### Changed
- Built on TinyJS 0.83.1. Quitting now closes WebView2 cleanly, so no `msedgewebview2.exe` processes stay behind
  holding the app's data folder, and a minimized window stops rendering in the background.
- The math engine is ready sooner after start (about 0.6 s instead of 0.9 s here), and the first calculation no
  longer waits behind the Conversion, Constants and Physics lists. Units and physical constants now load the first
  time they're used: the first calculation with a unit, or opening one of those modes, takes up to half a second
  longer once.

## [0.2.2] - 2026-12-16

### Added
- A **Sponsor** button on the GitHub repository (`.github/FUNDING.yml`): GitHub Sponsors and Buy Me a Coffee.

### Fixed
- The app recovers when its WebView2 process dies, which happens normally when Windows updates the Evergreen
  WebView2 runtime. Before, the window stayed blank or black. If the page's process dies, the page loads again; if
  WebView2's browser process dies, the app restarts itself.

## [0.2.1] - 2026-12-13

### Changed
- Built on TinyJS 0.82.0.
- Fully portable: everything the app saves (settings, history, memory, variables, crash logs, its browser
  profile and caches) stays in a data folder that ships with it: `Tenuvah Axiom\data\` on Windows,
  `TenuvahAxiom-data/` beside the app folder on Linux, `Tenuvah Axiom Data` beside the app on macOS. Nothing goes
  into `%APPDATA%`, `~/.local/share` or `~/Library`, and Linux no longer adds an applications-menu entry.
  Data from earlier versions stays where it was and isn't moved over.

## [0.2.0] - 2026-12-05

### Changed
- Built on TinyJS 0.80.0.
- The app's own Python scripts ship compiled (`.pyc` only), like the bundled Python runtime.

## [0.1.9] - 2026-12-04

### Added
- Builds for every platform, each native on Intel/AMD and ARM64: Windows x64 and ARM64, Linux x86_64 and ARM64,
  macOS Apple Silicon and Intel. macOS and the ARM64 builds are new.
- GitHub Actions workflow (`.github/workflows/release.yml`) that builds all six packages; pushing a version tag
  publishes a release with `SHA256SUMS.txt`.

### Changed
- Smaller and faster to start: the bundled Python is trimmed at build time. Unused SciPy and SymPy parts are removed,
  only compiled bytecode ships, and pure-Python libraries are packed into zips. Windows download 83 → 68 MB
  (5,414 → 1,151 files), Linux 99 → 87 MB; the math engine starts in ~0.75 s instead of ~0.94 s.
- Help → About lists the WebKitGTK version only on Linux.

## [0.1.8] - 2026-12-02

### Added
- **Buy me a coffee** in the Help menu and as a small button in the top bar.

### Changed
- Built on TinyJS 0.78.0.

### Fixed
- Fixes from a design and code review:
  - A very long answer (thousands of digits) no longer breaks every later calculation.
  - Equation view keeps the sign of a negative denominator and treats scientific notation (`2e-3`) as one number.
  - Angle units no longer leak between calculations (`1 Hz*sin(90 deg)` = 1 Hz, `60 rpm + 1 Hz` = 2 Hz).
  - A zero with a unit keeps it (`0 V to mV` = 0 mV).
  - Physics: temperature differences, filter-order plots and zero-valued answers.
  - Solve keeps the domain of the equation as typed (`x/x = 1` is true for every x except 0).
  - Numeric ODEs reject conflicting conditions.
  - Graph points of interest no longer depend on the zoom.
  - Hidden graph rows are no longer sampled.
  - Excel export decides number vs text cell by cell.
  - Damaged data files are kept aside instead of overwritten.

## [0.1.7] - 2026-11-30

### Changed
- After `=`, clicking into the expression or moving the caret means you're editing it: keys insert at the caret
  instead of starting over.

## [0.1.6] - 2026-11-09

### Fixed
- Fixes from a full code audit:
  - Unit handling: exact offset temperatures, angle units in conversions, `4ac` read as variables, rpm vs Hz.
  - Parser safety: huge powers and factorials answer at once instead of timing out.
  - Symbolic solver variable rules; divergent definite integrals.
  - Number display beyond the float range.
  - Equation-view conversions.
  - Programmer edge cases.
  - Graph rows with integrals or infinite sums.
  - The 30-second calculation limit.
- Only one copy of the app runs at a time; a second launch brings the first to the front.

## [0.1.5] - 2026-11-08

### Changed
- Linux talks to the math engine over standard input like Windows (the FIFO workaround is gone).

## [0.1.4] - 2026-11-08

### Changed
- Built on TinyJS 0.72.0 (txiki.js 26.11).
- The loading screen no longer waits for Python: it closes in ~0.7 s, and calculations queue until the engine is
  ready.

## [0.1.2] - 2026-10-20

### Added
- The User manual opens in its own window, remembered across restarts.
- Loading splash screen.
- Portable Linux build (x86_64).
- Tools menu with every mode.

### Changed
- Built on TinyJS 0.58.1.
- The math engine starts faster: SciPy's large packages load only when first used.

## [0.1.1] - 2026-10-18

### Added
- Adjacency-matrix graphs in the Symbolic solver: draw a matrix as a graph, apply transforms in stages, and see
  each step explained.
- **Graph** button on Symbolic results, and **Stop** for long calculations.
- Help → About shows the author, the website and **Send feedback…**.

## Initial release - 2026-10-15

First portable Windows ZIP. Modes: Standard, Scientific, Graphing, Programmer (with IEEE 754), Date, Conversion,
Symbolic solver (step by step), Physics and Constants. Also units in every mode, six skins with dark and light
themes, history/memory/variables, export to PDF, Markdown and Excel, and mini mode.

[Unreleased]: https://github.com/sckid1108/TenuvahAxiom/compare/v0.2.7...HEAD
[0.2.7]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.2.7
[0.2.6]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.2.6
[0.2.5]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.2.5
[0.2.4]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.2.4
[0.2.3]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.2.3
[0.2.2]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.2.2
[0.2.1]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.2.1
[0.2.0]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.2.0
[0.1.9]: https://github.com/sckid1108/TenuvahAxiom/releases/tag/v0.1.9
