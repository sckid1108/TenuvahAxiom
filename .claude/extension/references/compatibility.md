# Version requirements and compatibility

Local official skill snapshot: **0.70.3**, preserved with its extension link. Documentation/source reviewed through **0.76.1 on 2026-11-26**. Installed/native-tested lab baseline remains **0.73.0 / txiki.js 26.11.0 on Windows x64, 2026-11-14**. No runtime/example update accompanied this skill review. Even the tagged 0.76.1 official skill still labels itself 0.70.3; read [current tagged docs and migration decisions](runtime-migration.md#source-reviewed-upgrade-from-0730-to-0761). Check the actual executable and matching declarations, then set `minTinyjsVersion` for the highest requirement used. Types alone cannot add a feature to an old binary.

Use the [official API reference](../../references/api.md) for method definitions. This table adds version floors and upgrade boundaries; it is not a second API catalogue.

## Feature minimums

| Requirement | Version floor / handling |
|---|---|
| Public shared modules, resource/helper packaging, save-name suggestion | 0.56.0; [packaging rules](build-release.md#runtime-data-helper-programs-and-shared-code) |
| Canonical backend API namespaces and awaited metadata | 0.57.0; [migration map](api-patterns.md#canonical-api-migration) |
| `doctor` / `update-project` | 0.57.6 / 0.57.7; [maintenance scope](build-release.md#installation-and-project-maintenance) |
| `app.paths()` prepares data/cache/logs | 0.57.10; errors still require handling |
| Backend webview cookies | 0.58.0; [session boundaries](bridge-security.md#cookies-and-persisted-sessions-058) |
| Windows logical mixed-DPI layout, screen-relative placement, stable screens, `rememberWindows` | 0.59.0; [placement](api-patterns.md#capabilities-input-and-screen-placement) |
| Alert/confirm detail shorthand; custom Windows dialog button labels | 0.59.1 / 0.59.2 respectively; use native `tiny.dialog`, not bare browser dialogs |
| Human-facing `extras/` | 0.60.0; [selection and delivery](build-release.md#current-packaging-and-signed-updates) |
| Optional Ed25519 update manifests | 0.61.0; [trust and pins](bridge-security.md#update-trust) |
| Native Windows ARM64 | 0.62.0; matching toolchain and target tests required |
| Correct restrictive gates, remote shell targets, platform/CPU update selection | 0.63.0; [gate policy](bridge-security.md#gate-policy-and-remote-content) |
| macOS non-activating panel windows; Windows accessory first-show focus fix | 0.65.0; creation-time option, ignored on Windows/Linux |
| Per-page `tiny.capabilities` | 0.66.0; use **0.66.1+** for bounded readiness and corrected support flags |
| Backend `app.dialog`, including windowless apps | 0.67.0; **0.67.1+** fixes Linux X11 tray-dialog focus |
| Menu item icons and Windows relabelling state preservation | 0.68.0; [platform behavior](api-patterns.md#menu-item-icons) |
| SemVer prerelease update comparison | 0.69.0; [installed-client transition rules](build-release.md#publishing-and-updates) |
| Initially hidden `win.open(..., {show:false})` | 0.70.0; [load/show lifecycle](api-patterns.md#initially-hidden-windows) |
| macOS 27.2 parent-window drag/minimize workarounds | 0.70.1; source-reviewed, not executed here |
| macOS local media across disks through `tiny.fileURL` | 0.70.2; source-reviewed, not executed here |
| Changed configured size overrides remembered size on next launch | 0.70.3; older saved placements reset size once while retaining position; verified on 0.70.3, including main/hidden-child sizes and actual 0.70.0 state migration |
| txiki 26.11.0; removed old FFI names; repeated stdin and Unicode argv fixes | 0.71.0; migrate callers and retain dlopen handles; see [qualified Windows behavior](runtime-migration.md#seven-ffi-examples) |
| Packaged Windows startup with absent console handles | 0.71.1+; rebuild 0.71.0 apps; own spawn calls also need explicit streams |
| Optional embed URL host | 0.72.0; creates a loopback HTTP listener; incompatible with strict no-port requirements. Vimeo control here uses the **local 0.73.0 relay patch/adapter**; this host additionally needed an **isolated software-video retry** for user-confirmed picture/sound. Neither workaround is established by a version floor alone. [Tested configurations and limits](embed-playback.md) |
| macOS non-resizable windows no longer save a false maximized state | 0.72.1; source-reviewed macOS fix; Windows normal-size/position restart regression passed on 0.73.0 |
| Tray title color/font | 0.73.0; macOS only. Windows/Linux ignore these fields; [compatibility and cleanup lesson](api-patterns.md#tray-title-styling-and-portable-cleanup) |
| CLI from Git Bash outside the checkout | 0.74.0; native Windows CLI-path conversion; cmd/PowerShell were unaffected |
| File-based notarization keychain selection | 0.74.0; `notarize.keychain` / `TINYJS_NOTARY_KEYCHAIN`; [tagged release guidance](build-release.md#source-reviewed-cli-and-release-changes-through-0761) |
| Correct keyboard-opened custom-menu location | Windows 0.75.0 / Linux 0.75.1; Linux iframe keyboard path retains its mouse-location limitation |
| `system.info().processArch`; corrected Intel-Mac machine architecture | 0.75.0; use process CPU for in-process native libraries and machine CPU for machine-native downloads |
| macOS packaged inherited-`TINYJS_*` hardening | 0.75.0; rebuild old distributions; dev unchanged; [source-reviewed boundary](bridge-security.md#source-reviewed-packaged-environment-and-quit-gates-075) |
| macOS packaged accessory→normal menu activation | 0.75.2; dev starts regular and does not exercise the same transition |
| Backend `onQuit` / `onBeforeQuit`, page before-quit handler, Quit `{ask:true}` | 0.76.0; [cleanup deadlines, gates and platform distinctions](api-patterns.md#quit-lifecycle-and-helper-cleanup-0760) |
| Windows Modern Standby sleep/wake and PowerShell 7 updater/rebuild child environment | 0.76.1; event delivery can occur only on resume; child-only module-path fix |

This is an implementation checklist, not every upstream release change. For target-specific regressions, consult the [0.76.1 changelog](https://github.com/tarwin/tinyjsapp/blob/v0.76.1/CHANGELOG.md). New 0.74–0.76.1 rows are **upstream/source-reviewed only**, not locally executed. Earlier macOS/Linux fixes also retain their source-only qualification.

## Upgrade without losing working behavior

Read affected code before reapplying historical patches; some fixes may now be upstream. Migrate backend names, every copied declaration and test doubles together using [API patterns](api-patterns.md). Keep the shared asynchronous readiness guard: the generated entry still does not await `init()` through 0.73.0.

Retain the [Windows invariants](windows-validation.md#windows-invariants), [Trolley recovery contract](trolley-storage.md), and [example-specific fixes](examples-windows.md). Do not let an upstream example update replace local application fixes. Review `update-project` before using it: it synchronizes copied upstream metadata, not app code or this custom skill.

The 0.70.0 run adds hidden-page/show and remembered-position/maximize checks across two launches in dev and packaged modes, actual windowless dev dialogs, user-verified packaged dialogs, native menu relabel/state checks, and 34 SemVer cases. See the [0.70.0 report](D:/Development/Codex/TinyJS/reports/upgrade-v0.70.0/VALIDATION.md) for menu UI acceptance and exact evidence levels. The [packaged windowless follow-up](D:/Development/Codex/TinyJS/reports/windowless-dialogs-0.70.0-2026-11-01/VALIDATION.md) now verifies native dialogs without a frontend using user input plus backend/process assertions. The [real-tray follow-up](D:/Development/Codex/TinyJS/reports/tray-dialog-focus-0.70.0-2026-11-01/VALIDATION.md) adds Confirm/Prompt/Save activation over a foreground witness using actual tray clicks, user focus acceptance and recorded results. Page-load failure recovery, every visual transition, unattended tray/dialog UI and broader foreground-app/fullscreen/DPI matrices, physical display replug and prerelease transitions through a real old installed updater remain unqualified.

## Evidence and historical releases

Use the [versioned evidence index](windows-validation.md#versioned-evidence) for exact counts, manual acceptance and remaining limits. The local [reports archive](D:/Development/Codex/TinyJS/reports/skill-history/README.md) retains release narratives and the earlier validation chronology. Read those as dated records, not a second source of active instructions.

## Official documentation versus the installed runtime

Local official files remain at **0.70.3** except for their existing extension pointer, as requested. Installed runtime and examples use **0.73.0**; current extension guidance reaches **0.76.1**. The [source-review report](D:/Development/Codex/TinyJS/reports/skill-update-v0.76.1-2026-11-26/REVIEW.md) records the exact tag, official-file differences and scope; the [0.73 upgrade report](D:/Development/Codex/TinyJS/reports/upgrade-v0.73.0/VALIDATION.md) preserves executed tests. Older manual dialog/tray/authentication/gesture acceptance retains its original version. Do not overwrite official files with custom findings or assume a new skill upgraded the runtime.
