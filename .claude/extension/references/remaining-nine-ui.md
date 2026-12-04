# Remaining nine: native Windows UI follow-up

This **2026-10-20 TinyJS 0.58.1 / txiki.js 26.6.0, Windows x64** follow-up runs the nine examples that previously had only bounded source review. It adds native UI evidence and fixes **Hush, Tomato, Kraa, and Kraa3D** in six source files. Keep the [earlier audit](examples-windows.md) and its counts as historical evidence of its own scope.

## What was exercised

| Example | Result and evidence boundary |
|---|---|
| Boo | Actual SVG ghost rendered; shipped Ctrl+Alt+C created a cookie window; feeding persisted trust (`tame=1`). Direct mouse actions against the roaming window were tool-limited. Long-term friendship/sleep/poof timing was not comprehensively replayed. |
| Coo3D | Actual WebGL pigeon and crumb window rendered. Shipped feeding hotkey worked. Validation-only shortcuts called original tray handlers: count 3→4→3→2 for add/fewer/reset; reopening restored two pigeons. Native accessibility reported audio playing; audible quality and the 20-bird workload were not assessed. |
| Hush | Incorrect Windows Keychain/Touch ID text now names Credential Manager/Windows Hello. Unlock rejection/cancellation reaches an inline error. The user manually confirmed unlock/add/reveal/lock, then locked startup and entry persistence after relaunch. Automated backend/DOM doubles separately cover lock guards and errors. No automated credential/authentication UI operation. |
| Kraa | Both SVG ravens, shipped seed hotkey, visible seed, feeding and persisted trust passed. The companion's opaque rectangle was corrected by supplying chrome at window creation. Rebuilt companion and seed visibly show desktop content through their transparent regions; trust survived relaunch. |
| Kraa3D | Actual main/companion GLB rendering, transparent secondary compositing, shipped seed hotkey and feeding (`trust=1`) passed. Same open-time chrome fix as Kraa. Every animation, tray toggle, and audible output was not independently assessed. |
| TinySlaq | Actual packaged UI sent a Unicode channel message and DM, received a canned reply, switched posting identity/workspace, filtered conversations, and restored workspace/channel/message history after relaunch. It is a local SQLite demo; no messages were transmitted to people or a chat service. |
| Tomato | Actual countdown, stable pause, resume, reset, short-break display and native context-menu quit passed. A real-module accelerated-clock regression found and fixed long break after session three instead of four. The four-session sequence now passes; two hours of wall-clock UI operation were not observed. |
| Treez | Actual transparent canvas rendered; shipped Ctrl+Alt+T opened a second ornament. Computer Use rejected drag ownership through its click-through surface. The user manually confirmed sideways drag, snap/fall, and rehanging. Exact pool-slot identity reuse and the ten-ornament workload were not measured. |
| WorldClock | Actual city times/day offsets, 24h toggle, home selection, cycling, invalid-zone rejection, valid Unicode-labelled city addition, and relaunch persistence passed. Real blur dismissal was observed first; the stable validation wrapper suppressed blur hiding during subsequent control tests. No login-item setting was changed. |

## Select transparent chrome before creation

The [official overlay recipe](../../references/recipes.md#desktop-pet--overlay--hud) already requires creation-time chrome. Our addition is the observed failure: Kraa's companion retained an opaque GDI surface after late transparency; both raven examples were corrected at creation. Actual rebuilt WebGL/SVG compositing showed desktop content through transparent regions, alongside the real-module option regression. A module assertion alone would not establish alpha rendering. [Pinned Windows implementation](https://github.com/tarwin/tinyjsapp/blob/v0.58.1/native/launcher-win.cc).

## Platform authentication and secret storage

On the pinned Windows launcher, `app.authenticate` uses Windows Hello and `app.secrets` uses Windows Credential Manager. Hush must not tell Windows users that Touch ID/macOS Keychain are handling their secrets. False authentication leaves it locked; bridge errors must remain visible. Do not replace unavailable authentication with automatic unlock.

The [official secrets/authentication contracts](../../references/api.md#store--secrets--sqlite) cover provider limits and unavailable authentication. This Hush run did not test the maximum-value boundary; its backend/DOM checks preserve locked-session guards and visible errors.

An isolated HOME/APPDATA profile does **not** give native credential stores a new service identity: use a fresh app ID plus unique synthetic names for future native-secret tests. This manual Hush run used the original app ID and a unique synthetic name; its profile isolated the name index/browser data. No secret value was recorded in the test report. Respect the available automation policy: password-manager and authentication controls may require manual acceptance. Do not treat passing in-memory authentication doubles as native Windows Hello evidence.

## Test complete transitions and keep user gestures realistic

Tomato computed `nextPhase()` after incrementing its completed-focus counter even though that function already accounts for the next completion. Moving phase selection before the increment fixes the third/fourth-session error without changing skip semantics. Test multiple complete transitions; start/pause alone cannot expose this off-by-one.

Kraa places seed at the cursor. Move the cursor away after scattering so wild ravens can feed without repeatedly fleeing. Kraa3D deliberately places its seed randomly instead. Run apps that share Ctrl+Alt+C (Boo/Coo3D) or Ctrl+Alt+S (Kraa/Kraa3D) separately; one binding can otherwise mask another. Follow actual UI state when a window roams, hides, or closes.

## Describe validation adaptations honestly

Seven accessory apps were exercised in project-local copies with fresh IDs, normal taskbar presence, and update checks removed. Backend/frontend source and assets matched their working copies. Computer Use did not list the ordinary accessory main windows as targets, although native diagnostics showed Tomato visible. This is a tool-targeting limitation, not a demonstrated application startup failure.

WorldClock's validation wrapper opens through the original `onTray('open')`, adds a reopening shortcut, and later holds the popover open for stable input. Coo3D's wrapper adds shortcuts to the original flock callbacks. These verify actual native pages and underlying operations, **not native notification-area menu hit testing**. Test-only wrappers, identities, and shortcuts must not enter production manifests. The working-copy manifests were preserved.

Treez's transparent window rejected automation ownership checks against the app beneath it. Refresh/activation/retry did not solve it; manual drag acceptance avoided modifying its hover-only behavior for the test. User replies are manual evidence, not automated passes. Preserve failed tool attempts separately from product regressions.

The [full report](D:/Development/Codex/TinyJS/reports/remaining-nine-ui-2026-10-20/VALIDATION.md) links native observations, manual acceptance, before/after regressions, build hashes, and every retained changed file. These checks do not establish other OSes, ARM64, every tray setting, clean-machine behavior, complete audio quality, performance, signing, or update-installation readiness.

## Current working copies and replay scope

These historical application fixes are retained under `D:\Development\Codex\TinyJS\work\v0.73.0`. The [current report](D:/Development/Codex/TinyJS/reports/upgrade-v0.73.0/VALIDATION.md) records new builds and affected-workflow checks, including the [seven FFI migrations](runtime-migration.md#seven-ffi-examples). Reusable lab scripts now target 0.73.0. Earlier screenshots, real Explorer observations, native UI adapters and human Hush/Treez acceptance retain their original version; no new manual acceptance was inferred from a rebuild.
