# API findings from the Windows lab

Use the [official API reference](../../references/api.md) for signatures and normal behavior. This supplement retains exceptions and observations from the **0.73.0 Windows x64** lab and explicitly versioned earlier runs.

## Quit lifecycle and helper cleanup (0.76.0+)

These are **0.76.1 source-reviewed contracts, not local native acceptance**. The retained official skill/API snapshot does not cover them. Use the [tagged quitting guide](https://github.com/tarwin/tinyjsapp/blob/v0.76.1/docs/docs/api.md) and [types](https://github.com/tarwin/tinyjsapp/blob/v0.76.1/template/types/tiny.d.ts) for signatures.

- Put unsaved-work decisions in backend `onBeforeQuit(info, app)` or page `tiny.app.onBeforeQuit(fn)`; return `false` to veto. Backend is asked first, then registered pages, main first and sequentially. The page registration returns an unsubscribe.
- Put final owned-helper cleanup in backend `onQuit(app)`. The renderer is already gone, so do not ask it for state or open UI there. Cleanup is awaited for **at most five seconds**, even after a launcher crash; backend termination itself can prevent the hook. A helper that must exit with its parent should also handle stdin EOF. Autosave/transactions remain necessary.
- A native main-window close asks with reason `'window'`; a hide-on-close action only hides. Plain `tiny.quit()` / `app.quit()` bypass before-quit decisions. Use `app.quit({ ask: true })` for a custom tray/menu Quit action; it asks with reason `'quit'` and resolves `false` if vetoed. Windows/Linux logout does not provide the macOS `'session'` veto path.
- The **two-second deadline is for a page's acknowledgement**, not the whole handler or dialog. Missing acknowledgement or a thrown handler allows quitting. Once acknowledged, the handler has no overall timeout. A veto hook is not a durable-save guarantee; handle errors and keep long computation out of it.
- Under a restrictive page gate, registration/answers require **`app.beforeQuit` and `app.beforeQuitAnswer`**; invoking `tiny.quit` still requires its own `quit` permission. The wrapper preset omits before-quit grants. Granting them lets a remote page participate in blocking shutdown; do not widen origins to make a handler register.

The installed 0.73.0 cannot run these hooks. After an actual upgrade, replay native close/Alt+F4, veto/allow, custom tray Quit with `ask`, programmatic Quit, helper EOF/termination and multiwindow dialog ordering. Upstream reports these routes on its named platforms; local 0.70 tray-dialog focus evidence is a different contract.

## Backend and bridge

The generated entry does not await `appMod.init(app)` through the inspected 0.73.0 CLI. Async folder/database initialization therefore needs a shared readiness promise awaited by dependent handlers. Pasta/Cheese early-call tests exposed this race. Preserve initialization errors and existing data; see [readiness and legacy data](examples-windows.md#startup-readiness-and-existing-data).

## Canonical API migration

The [official API introduction](../../references/api.md#the-tiny--app-api--full-tour-current-as-of-tinyjs-0703) already lists the canonical 0.57+ names. Follow it rather than the stale `app.paths` property examples in the official overview/Electron map. Change all copied declarations, callers and test doubles together; metadata doubles must also be async functions. Old callable-record property/spread compatibility is not a migration strategy. Earlier examples incorrectly declared dialogs under `tiny.win`; that stale declaration compiled while calls failed at runtime.

For newer FFI, absent-handle spawning, fetch and optional embed hosting, read [runtime migration](runtime-migration.md); the unchanged local official catalogue predates them.

## Files and subprocesses

- Awaited `app.paths()` attempts to prepare data/cache/logs but suppresses mkdir errors in the reviewed bridge. Treat returned paths as locations, not proof of write permission. Create application subfolders and handle failures.
- Mixed Windows separators worked for filesystem reads but failed `ILCreateFromPathW` and a resolved `C:\Windows\system32/cmd.exe`. Normalize native targets and executable filenames. Convert file-URL `/D:/...` pathnames before backend IO; do not infer UNC support from a drive-path test. [Examples and exact failures](examples-windows.md#normalize-at-the-actual-native-boundary).
- The tested subprocess status is `status.exit_status`; drain stdout/stderr concurrently and use `stdin: 'ignore'` when appropriate. Hidden spawning does not supply shell quoting. Procsy's repeated PowerShell pipe exchanges passed, including the native hidden-launcher path; a separate 0.72.0 packaged probe now qualifies a bounded Unicode Python JSON-lines echo protocol, not a scientific stack. See [Python transport limits](python-compute.md#pinned-runtime-transport-caveat).
- For managed cleanup, the pinned stat record uses POSIX `mode` bits. Use `lstat`/`realPath` and validate regular owned files before removal. Only `ENOENT` proves absence; sharing/access errors propagate. [Tested containment and image ownership](trolley-storage.md#delete-only-managed-regular-image-files).
- Native reveal success alone is insufficient: the tested Windows launcher ignores the selection HRESULT. Observe selection of the actual database/file. [Explorer evidence](trolley-storage.md#reveal-through-the-native-shell).

## SQLite and persistence

The [official store/SQLite section](../../references/api.md#store--secrets--sqlite) covers synchronous calls, statement methods and failed-store semantics. Our addition is the tested transaction across **SQLite plus assets plus a settings switch**: serialize asynchronous writers, take a verified WAL-consistent snapshot, prepare the candidate connection, persist the switch and retain recovery data. Restore both database and setting if persistence fails; a `false` store result already changed memory. See [Trolley's full protocol and limitations](trolley-storage.md).

## Windows, dialogs, menus, and events

Creation-time chrome is already covered by [official recipes](../../references/recipes.md#desktop-pet--overlay--hud). The [raven follow-up](remaining-nine-ui.md#select-transparent-chrome-before-creation) adds observed Windows alpha-compositing failure/recovery, rather than assuming a successful option call proves rendering.

### Native dialog contracts

Use the [official dialog contracts](../../references/api.md#dialogs-native-application-modal-all-three-oses). Our packaged 0.70.0 no-frontend run covers **16 distinct contracts after a focused retry**, including empty accepted prompt versus cancellation, Unicode/spaced paths and Save selecting without writing. The initial 14/16 and focused 2/2 remain separate. Native modals do not appear in `app.win.windows()`; a missing automation owner target does not establish failure. [Exact evidence](windows-validation.md#versioned-evidence).

### Real tray activation

The 0.70.0 follow-up uses actual notification-area menu input over a separate foreground witness. Confirm, Prompt and Save cancellation/acceptance have user focus acceptance plus real `onTray` callbacks and results. Keep target/witness process trees separate: the witness legitimately starts WebView2, while 22 samples saw none in the windowless target. This is manual focus qualification on one Windows desktop, not unattended shell-menu automation.

The initial Save assertion wrongly demanded one disposable directory. A suggested basename selects no directory; the corrected focus fixture accepts a new `report.json` in the owned test tree. A retry that logged only Quit contributes no coverage. Disable Finish until expected callbacks complete and guard early Quit; read live `app.menu.get` states before readiness. Keep original failures and the final 1/1 retry. [Provenance and limits](D:/Development/Codex/TinyJS/reports/tray-dialog-focus-0.70.0-2026-11-01/VALIDATION.md).

### Initially hidden windows

The upstream fixture's fixed 1.5-second delay raced cold WebView2 startup. A bounded page-ready handshake removed that fixture failure. Two-launch dev and packaged runs on 0.70.0 verified hidden execution/show, saved normal position and deferred maximize. These are state checks, not frame-by-frame proof of flash-free display. See [the upgrade report](D:/Development/Codex/TinyJS/reports/upgrade-v0.70.0/VALIDATION.md).

The [official window API](../../references/api.md#windows) describes **0.70.3** changed-size restoration. The [0.70.3 native follow-up](D:/Development/Codex/TinyJS/reports/upgrade-v0.70.3/VALIDATION.md) passes **48/48 checks in nine launches**: user sizes survive unchanged declarations, changed main/hidden-child declarations win while positions persist, and an actual 0.70.0 placement file resets size once then retains a new user resize. The 0.72.0 upgrade replayed all 48 assertions. Its initial hidden replay missed saved placement/maximize. Readback alone passed once but failed on repetition; staged main/page readiness and normal-position/maximize persistence barriers then passed eight fresh-profile launches, including an independent repetition. Native state queries alone do not prove disk persistence. See [the full ordering lesson](runtime-migration.md#evidence-and-replay), including the retained failures. These checks do not reclassify the older 0.70.0 evidence or certify every display/layout. Reopening an existing ID ignores new creation options; loading failure recovery remains untested here.

### Menu item icons

The official [Menus](../../references/api.md#menus) and [Tray](../../references/api.md#tray) sections own icon syntax. The 0.70.0 probe checked Windows checked/disabled state after relabelling; the user separately accepted Tiny Deck icons, checkmark, disabled item and native action. The real-tray fixture uses a packaged PNG. These checks do not establish every example menu, other-platform rendering or all tray settings.

## Capabilities, input and screen placement

Use the [official per-call capability and screen APIs](../../references/api.md#system). Our native placement/size checks cover this host and the named restart cases, without physical replug, changed monitor layouts, mixed-DPI matrices or macOS panels. The [evidence index](windows-validation.md#versioned-evidence) preserves these boundaries.

## Tray title styling and portable cleanup

The [tagged official API guide](https://github.com/tarwin/tinyjsapp/blob/v0.76.1/skill/references/api.md) owns tray-title styling syntax and platform scope. `tiny.capabilities.can('tray.set')` establishes method availability, not support for each optional styling field. The Windows probe accepted valid/invalid/default variants while preserving real checked/disabled menu state; it does not qualify macOS colors, appearance switching or font metrics.

Tiny Deck 0.23.0's new ticking-title recipe initially called `applyTray()` when stopping after the icon had been removed. Since `tray.set` recreates the whole item, the next timer callback resurrected it. Guard the stop-time redraw with `if (trayOn) applyTray()`; clearing a timer alone does not undo that final redraw. [Actual example fix and evidence](examples-windows.md#ticking-tray-recipe-cleanup). The source-backed Windows fixture passed the clock/removal sequence with actual native tray calls, not a simulated notification-area click.
