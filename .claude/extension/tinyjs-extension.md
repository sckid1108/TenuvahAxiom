# TinyJS extension

Read the [official skill](../SKILL.md) and its relevant reference first. This extension contains local findings and additional planning guidance. It does not repeat the official API catalogue, CLI tutorial, platform matrix or Electron migration map.

Documentation reviewed through **0.76.1**, commit [`e6b19c7`](https://github.com/tarwin/tinyjsapp/tree/e6b19c7f9dba7e013e85a9c5b8d8f62ff61b1e81), on **2026-11-26**. Read [current migration guidance](references/runtime-migration.md#source-reviewed-upgrade-from-0730-to-0761) for quit hooks, Modern Standby, PowerShell 7 updating, process architecture and keyboard menus. The [review report](D:/Development/Codex/TinyJS/reports/skill-update-v0.76.1-2026-11-26/REVIEW.md) separates upstream claims from local evidence.

The installed and Windows-tested lab remains **0.73.0 / txiki.js 26.11.0**, tested **2026-11-14**. This skill update installs no runtime or example changes. Official files remain the **0.70.3 snapshot** with their existing extension link. Even v0.76.1's official skill still labels itself 0.70.3 and omits the new quit hooks; use tagged docs/types linked here for newer contracts. [Original runtime validation](D:/Development/Codex/TinyJS/reports/upgrade-v0.73.0/VALIDATION.md).

The [Vimeo follow-up](references/embed-playback.md) fixes bidirectional messaging with a **local 0.73.0 runtime patch**, verifies eight API control checks, fullscreen and fresh-profile muted/unmuted autoplay, and supplies a reusable adapter. Later physical-display review found black video and silence on the original decoder path; an **isolated software-video build has user-confirmed moving video and audible sound**. The guide distinguishes these configurations and acceptance scopes. The selected toolchain includes only the relay patch; the decoder workaround remains scoped to the separate Vimeo fixture. Earlier example binaries and upgrade evidence retain their original scope.

## Additional guidance by task

| Task | Extension |
|---|---|
| Packaged YouTube/Vimeo playback, local relay patch/adapter, verified controls and acceptance limits | [Embed playback](references/embed-playback.md) |
| Current release requirements, process architecture, standby, FFI/fetch and optional embed ports | [Runtime migration](references/runtime-migration.md) |
| Windows setup, environment restoration, native testing, exact results and untested areas | [Windows validation](references/windows-validation.md) |
| Quit hooks/helper cleanup, startup races, native paths, hidden windows, packaged dialogs and tray focus | [API findings](references/api-patterns.md) |
| Trolley SQLite/WAL migration, recovery, Explorer selection and image cleanup | [Trolley storage](references/trolley-storage.md) |
| Example-specific path, process, shortcut, media and OAuth callback fixes | [Windows examples](references/examples-windows.md) |
| Nine-app UI coverage, Hush authentication and Treez manual gestures | [Native UI follow-up](references/remaining-nine-ui.md) |
| Origin fallback, subframe caveats, credential-test isolation and security-test boundaries | [Bridge findings](references/bridge-security.md) |
| Maintenance overwrite scope, actual Windows output, packaged test filtering and installed-updater behavior | [Build findings](references/build-release.md) |
| Minimum versions and upgrade boundaries | [Compatibility](references/compatibility.md) |
| Framework choices beyond the official Electron porting guide and limits of size comparisons | [Framework comparison](references/framework-comparison.md) |
| Mobile code reuse and Capacitor/Tauri choices | [Mobile reuse](references/mobile-reuse.md) |
| Native Python/SymPy/NumPy helpers and Pyodide designs | [Python compute](references/python-compute.md) |

## Resolve these differences before implementing

- **Runtime differences:** old FFI imports are removed; rebuild callers and keep library handles alive. The optional embed helper starts a loopback HTTP listener, so it changes a strict no-ports design. See [runtime migration and limits](references/runtime-migration.md).
- **New APIs need a newer runtime:** `system.info().processArch` requires 0.75.0; quit hooks require 0.76.0. The installed 0.73.0 cannot acquire them from this skill or copied types. Modern Standby and PowerShell 7 updater fixes require 0.76.1. [Version requirements](references/compatibility.md).
- **Callable metadata:** the retained official API reference uses callable metadata; a few overview/Electron examples still describe backend `app.paths` as a property. Use `(await app.paths()).data` and `(await app.info()).version`. See [migration](references/api-patterns.md#canonical-api-migration).
- **Windows native paths:** the official advice that `/` works everywhere applies too broadly. Mixed separators passed txiki IO but failed Explorer reveal and a resolved `cmd.exe` launch here. Normalize at those native boundaries; retain the application's internal path convention. See [the tested failures](references/examples-windows.md#normalize-at-the-actual-native-boundary).
- **Origin fallback:** an origins map alone restricts unmatched origins, but an explicit top-level policy supplies their fallback. Do not assume every origins map denies every stranger. See [source-backed policy details](references/bridge-security.md#gate-policy-and-remote-content).
- **Distribution:** official prose mentions a Windows `frontend/` directory. The tested Windows builds through 0.72.0 embed/extract frontend assets; distribute the actual complete output. The official final “bare binary is local-only” rule concerns macOS; Windows/Linux ship their complete portable folder. See [Windows output](references/build-release.md#build-on-windows).
- **Claims and versions:** official performance/platform statements are upstream guidance. Our evidence covers its named Windows workflows and versions. The 0.73.0 upgrade qualifies tray compatibility and non-resizable Windows restoration. The 0.72.0 report retains the broader changed-size/legacy placement tests. Its Python sample verifies JSON-lines transport only; no scientific Python stack, Pyodide, mobile integration or competitor benchmark was qualified. Earlier native dialog/tray acceptance remains 0.70.0 evidence.

For other conflicts, check the installed release's source and declarations, retain the failure evidence, and record the version and execution mode. Do not silently generalize an older workaround to a newer runtime.

## Evidence discipline

Keep build/type checks, real native workflows, test doubles and human acceptance distinct. A callback adapter does not establish a real tray click or dialog focus. Preserve initial failed assertions and focused retries; do not relabel manual responses as automatic passes. The [versioned evidence index](references/windows-validation.md#versioned-evidence) retains exact counts and the [remaining limitations](references/windows-validation.md#remaining-limitations).

Historical logs and release narratives remain under the project's [reports archive](D:/Development/Codex/TinyJS/reports/skill-history/README.md). These absolute lab links are evidence pointers; implementation guidance remains in this directory and the official references.

## Maintaining this split

Keep official `references/` unchanged. The only local addition to the official `SKILL.md` is its link here. After refreshing official files, verify that pointer, compare this extension against the new official coverage, and remove custom explanations that upstream now supplies. Preserve applicable local exceptions and versioned evidence even when the general rule moves upstream.

All new custom guidance belongs under `extension/`; do not recreate a second active TinyJS skill. [Integration decisions and content comparison](D:/Development/Codex/TinyJS/reports/skill-extension-2026-11-04/INTEGRATION.md).
