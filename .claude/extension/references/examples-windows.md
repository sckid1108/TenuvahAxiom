# Windows example audit and regression lessons

This is the **2026-10-20 follow-up on TinyJS 0.58.1 / txiki.js 26.6.0, Windows x64**. It reviews the 25 examples other than Trolley, whose [storage fixes](trolley-storage.md) have separate evidence. Sixteen working copies were patched and rebuilt. Pristine upstream clones, dependency manifests/lockfiles, old versions, and Trolley's existing fixes were preserved. These are local application fixes, not a runtime release or proof of complete platform parity.

General API/platform rules live in the [official skill](../../SKILL.md). This guide retains the affected application code, observed failures and replay boundaries.

## What changed

| Example | Windows issue and local fix |
|---|---|
| Amp | Ctrl+Left/Right transport now works across player, rack, playlist, EQ, and visualizer; Ctrl+A toggles on-top. File/folder shell operations normalize Windows separators and the info window catches reveal failure. |
| Beam | Ctrl+Enter now takes the reveal branch. Existing backend normalization, native shell integration, and Windows icon cache path were already present; they were not replaced. |
| Cheese | Early gallery/upload APIs now await folder preparation. New Windows galleries use the profile home if the legacy HOME gallery does not exist; existing galleries remain in place. Gallery reveal/open use normalized native paths. |
| Deja | Opening a stored day's folder normalizes the native shell path. Tests deny capture permission through a double; no real screen recording was performed. |
| Kitchen Sink | The Windows command runner uses hidden PowerShell and Windows command chips, rather than `/bin/sh` and macOS commands. File shell reveal/open/trash callers normalize separators. Streamed stdout, stderr, UTF-8 text, and exit status were tested. |
| Lumber | Demo storage uses awaited managed app data and native mkdir. Real file paths/basenames normalize correctly; reveal uses the native shell, reports failures, and its context menu is enabled after opening a log. Ctrl+F works. |
| Matcha | External links/settings use awaited native shell open instead of `cmd /c start`; Windows notification settings map to `ms-settings:notifications`. Query-string ampersands remain data. Errors reach the Settings alert. |
| Nib | Relative image/link normalization keeps `D:/...` rather than constructing `/D:/...`. Absolute drive images work without a document directory. Shell reveal/trash/open boundaries normalize separators; export notifications no longer invoke macOS `open`. Windows JavaScript action strings use cmd, resolved executable paths normalize, and console helpers/Git use hidden spawning. Ctrl shortcuts cover replace-all and the image-paste binding. |
| Pasta | New Windows history uses managed app data. A pre-patch history database in its old HOME/Library folder stays active instead of being silently replaced. All API calls wait for SQLite readiness; mkdir errors propagate and initialization failure is reported. No automatic database/image migration or merge is performed. |
| Podd | A file URL's `/D:/...` pathname is converted to a Windows filesystem drive path for its bundled sample. The file was verified readable; audio playback/codec coverage is separate. |
| Platter | Spotify's optional callback server now binds explicitly to `127.0.0.1`. Its registered loopback redirect did not constrain the server's default all-interface binding. Listener address, foreign-state rejection, and synthetic cancellation/closure were tested locally without signing in. |
| Presto | Hidden FFmpeg/ffprobe discovery/conversion, native awaited reveal, and error alerts replace unchecked Explorer spawning. Still-image conversions export one frame; FFmpeg refuses existing outputs with `-n`. Real image/video conversion and source retention passed. |
| Procsy | Its persistent PowerShell worker and process helpers use `app.spawnHidden` after initialization. Repeated process/system/port requests still work. No real user process was terminated. |
| Shelf | Windows folder reveal and allowlisted URLs use awaited native shell open; mixed installation-root separators normalize. Install/update/uninstall were not exercised. |
| SQLittle | Database header/toast basename handles both separator forms. The actual Vue page displayed the filename and real rows from a Windows-path fixture. |
| Till | Notification settings use the Windows URI; data reveal normalizes paths, awaits native completion, and surfaces failures. Preferences callers catch errors. |

The other nine examples were initially inspected for the same risk patterns: **Boo, Coo3D, Hush, Kraa, Kraa3D, TinySlaq, Tomato, Treez, and WorldClock**. No additional defect was established by that bounded review. A later [native UI follow-up](remaining-nine-ui.md) runs them, fixes Hush/Tomato/Kraa/Kraa3D, and records manual authentication/gesture acceptance and validation-copy adaptations. Keep that later evidence separate from this initial audit. Third-party/vendor bundles were not audited line by line.

## Normalize at the actual native boundary

The txiki filesystem accepts many mixed-separator paths that Windows shell APIs and executables reject. Keep an application's internal canonical shape if it is useful, but use `import path from 'tjs:path'` and `path.normalize(value)` before native file operations. In a page, adapt at the shell boundary using `tiny.system.isWindows()`; do not import backend modules into browser code.

This applies to **executable resolution**, too: in the pinned runtime, launching `C:\Windows\system32/cmd.exe /d /s /c ...` returned “The syntax of the command is incorrect”; resolving to `C:\Windows\system32\cmd.exe` succeeded with the same command. Passing an argument array does not fix a malformed executable path. Nib now normalizes the result of `whichBin`, including explicit paths. Retain command-argument validation, trust checks, and batch-file protections when changing spawning code.

`new URL(..., import.meta.url).pathname` is a URL component, not automatically a filesystem path. A normal Windows file URL produces `/D:/...`; decode URL escapes and remove that drive-prefix slash for backend IO, as the existing Platter/Amp helpers and corrected Podd do. Do not blindly strip the first slash on POSIX or promise UNC file-URL support from a drive-path test.

Use native `app.shell.open/reveal/trash` promises instead of `open`, handwritten Explorer command lines, or `cmd /c start` for URLs. Check errors and verify the actual selected file when reveal matters. The tagged Windows launcher ignores the selection HRESULT, so its `true` result alone is insufficient evidence.

## Startup readiness and existing data

The **0.58.1 generated entry calls `appMod.init(app)` without awaiting it**. Merely declaring an async init function does not prevent an early page call from racing folder or SQLite initialization. Use a shared readiness promise that handlers await. Reset a failed readiness promise if retry is supported, handle initialization rejection, and preserve the actual filesystem error. Pasta and Cheese use this pattern; the Windows tests call APIs concurrently before init.

Prefer awaited `app.paths()` over reconstructing data locations from HOME. The runtime fills HOME only when missing on Windows; an already-set value can point somewhere unrelated to USERPROFILE. For existing data, inspect and retain the old location rather than creating a competing empty database. Pasta selects its managed database when present, otherwise retains an existing legacy history. Its image directory remains beside that database. Cheese retains an existing legacy gallery. Neither design is a general migration/merge protocol; use a verified copy/switch/recovery design when migration is actually requested.

## Console helpers and keyboard modifiers

`app.spawnHidden(argv, options)` routes console tools through the Windows launcher with `CREATE_NO_WINDOW`; ordinary `tjs.spawn` has no equivalent exposed hide flag in this pinned version. Use it for backend tools and retain concurrent stdout/stderr draining, completion status, and cancellation ownership. On other platforms it delegates to ordinary spawning. A passing spy test is weaker than a real native-launcher test; both were used here.

Kitchen Sink deliberately exposes a developer command runner. Its Windows commands are **PowerShell**, while Nib's existing shell actions/JavaScript string helper use **cmd** on Windows; POSIX paths retain their shell. State the interpreter rather than assuming syntax is interchangeable. Do not use a command interpreter merely to open a URL.

DOM `metaKey` is not the Windows Ctrl key. For portable application shortcuts, accept `e.metaKey || e.ctrlKey` where the same operation is intended, retain typing-field guards, and preserve plugin input ownership. Amp transport, on-top, Beam reveal, Lumber filter, and Nib replace bindings have focused behavior evidence. Platform-specific labels elsewhere in these examples were not comprehensively rewritten.

Procsy's repeated stdin exchanges passed through both direct txiki spawning and the real hidden launcher. This narrows the [Python stdin caveat](python-compute.md): it is not evidence that every repeated write fails, nor that an arbitrary Python protocol works. Test the proposed worker framing, writes, shutdown, and recovery independently.

## Media conversion

Presto's Windows images use FFmpeg rather than macOS sips. The real GIF-to-PNG test initially failed because FFmpeg tried to mux multiple frames into one still filename. `-frames:v 1` gives the intended first-frame still conversion; it does not preserve animation. Video/GIF video-target behavior remains distinct.

Use `-n` to refuse an output created after the app's unique-name check. Treat only `ENOENT` as an available pathname; an access error does not establish nonexistence. The image/video tests preserved existing sources and produced separate outputs. Failure can still leave partial generated files; this is not transactional output publishing. FFmpeg was already installed on the host; no dependency installation occurred. Other FFmpeg builds, codecs/targets, clean-machine discovery, large files, and cancellation remain separate checks.

## No-port transport versus application listeners

The framework's ordinary native bridge needs no HTTP server. An application can still create one: Platter's optional Spotify PKCE flow uses a fixed callback at `http://127.0.0.1:8898/callback`, and Vite development also uses ports. Do not promise that every feature of a packaged example is port-free. A strict no-listener application must avoid or redesign that OAuth flow.

In the pinned txiki runtime, `tjs.serve` defaults `listenIp` to `0.0.0.0`; an OAuth redirect URL saying 127.0.0.1 does not change that bind. Platter now supplies **`listenIp: '127.0.0.1'`**. The parameter is not `hostname`. The Windows test inspected the real listening address, rejected a foreign state, then used a synthetic cancellation to close the listener. No browser sign-in, token exchange, account, or real Spotify playback was used. [Pinned server implementation](https://github.com/saghul/txiki.js/blob/v26.6.0/src/js/core/httpserver.js).

## Evidence and replay

The [audit report](D:/Development/Codex/TinyJS/reports/examples-windows-audit-2026-10-20/VALIDATION.md) records final counts, per-example scope, failed probes, source/hash preservation, and the full Windows file inventory. The reusable [Windows workflow script](D:/Development/Codex/TinyJS/scripts/Test-Examples-Windows.js) imports actual rebuilt modules, with real SQLite/files/processes and controlled app-context doubles. It includes separate fresh-process legacy-history and missing-helper scenarios.

The packaged native fixture uses the actual compiled Lumber and SQLittle pages with scoped bridge adapters, actual native process helpers, and complete keyboard-handler fragments extracted from current source. The fragments run in native DOM with isolated state/callback doubles; they do not prove full Amp playback/rendering or full Beam/Nib integration. Native Explorer selection was observed independently. The first harness had two false failures: a missing visualizer plugin-state double and an alert check that searched script text; both were corrected in fresh fixtures, with original logs retained.

Not validated here: a full feature replay across 25 apps, macOS/Linux/ARM64 execution, live UNC shares, physical camera/microphone/screen capture, real system settings changes, actual clipboard/paste contents, real process termination, app-store installation/uninstallation, real OAuth authentication/Spotify playback, hosted updates/signing, large-media/performance, or production-data migration. Retain the upstream-update precautions for every locally patched example.

## Standalone Nib refresh, 2026-11-04

Nib moved out of the example repository to `tarwin/tinyjs-nib` and changed from JavaScript to strict TypeScript/Vite. The lab keeps 26 examples by taking the other 25 from the collection and Nib 0.8.1 from its pinned standalone commit. Four existing Windows patches were ported to the typed backend/actions/doc/find files rather than replacing new source with old JavaScript. The [0.70.3 upgrade report](D:/Development/Codex/TinyJS/reports/upgrade-v0.70.3/VALIDATION.md) records those patches, dependencies and exact native/module checks.

Its CRLF renderer test initially doubled carriage returns from a CRLF Git checkout. Normalize the fixture to LF before constructing CRLF input; the original failure is retained and the focused retry passes 14/14 without replacing snapshots or changing the renderer. Use an expanded Windows-safe test-file list for the upstream Node test command. Native packaged page-load/error reporting covers Welcome, document, Settings and Help; split source/preview rendering was observed. A Preview click raced the fixture's automatic close and was not counted.

## Current working copies and replay scope

These historical application fixes are retained under `D:\Development\Codex\TinyJS\work\v0.73.0`. The [current report](D:/Development/Codex/TinyJS/reports/upgrade-v0.73.0/VALIDATION.md) records new builds and affected-workflow checks, including the [seven FFI migrations](runtime-migration.md#seven-ffi-examples). Reusable lab scripts now target 0.73.0. Earlier screenshots, real Explorer observations, native UI adapters and human Hush/Treez acceptance retain their original version; no new manual acceptance was inferred from a rebuild.

## Ticking tray recipe cleanup

The 2026-11-14 refresh brings Tiny Deck 0.23.0's title clock/color recipes into the 0.73.0 working copy. Turning Tray mode off while its clock ran initially removed the icon, then recreated it on the next timer callback: the stop handler redrew a tray that was already off. The local fix is **`if (trayOn) applyTray()`** in that handler. Preserve the normal redraw when the clock stops but Tray mode remains enabled. This also matters on Windows, where the clock still runs although the new title styling is invisible.

The initial actual-source adapter trace was `set → set → set → remove → set`. Seven focused assertions pass after the fix. The native release fixture also runs the patched recipe excerpt against real `tiny.tray` calls, verifies a menu exists, advances the real clock, removes it, then confirms both native position/menu absence and timer cleanup. That sequence passes in four dev/packaged launches. The controls/label helpers are isolated; no actual notification-area menu click or full Tiny Deck UI replay is implied. [Patch, regression and native evidence](D:/Development/Codex/TinyJS/reports/upgrade-v0.73.0/VALIDATION.md).
