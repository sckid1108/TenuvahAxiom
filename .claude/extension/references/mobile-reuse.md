# Mobile scope and code reuse

TinyJS scope rechecked at 0.70.0 on 2026-11-01; the framework-selection guidance was researched on 2026-10-13. TinyJS's supported targets remain Windows, macOS, and Linux; there is no supported Android/iOS build workflow. Upstream points mobile users toward Tauri. Do not equate WebKit availability on iOS or Android's Linux kernel with compatibility with TinyJS's desktop launchers. [Pinned TinyJS documentation](https://github.com/tarwin/tinyjsapp/blob/v0.70.0/README.md), [platform description and FAQ](https://tinyjs.app/index.html).

This is planning guidance. No TinyJS mobile port, Capacitor app, Tauri mobile app, or phone performance test was built in this workspace.

## What can carry over

| Existing code | Reuse expectation | Work still required |
|---|---|---|
| HTML/CSS and React/Vue/Svelte components | Often reusable when browser-compatible | Touch controls, responsive layout, safe areas, virtual keyboard, accessibility, phone navigation. |
| Pure JS/TS calculations and business rules | Usually reusable if independent of host APIs | Check imported packages for Node, txiki, DOM, or native dependencies; measure heavier work on devices. |
| Schemas, validation rules, API contracts, suitable assets | Usually reusable | Keep secrets out of shipped assets; adapt platform-specific formats where needed. |
| Backend domain logic | Reusable only after separating it from host services | Move pure logic into shared modules; implement storage, process, networking, and secrets adapters. |
| `tiny.api`, `tiny.dialog`, window/tray/menu calls | Requires another implementation | Map required operations to Capacitor plugins or Tauri commands/plugins; some desktop concepts have no useful phone equivalent. |
| `tjs` files/processes/FFI and `tjs:sqlite` | Requires replacement | Use supported mobile storage/database/native APIs. A reusable SQL schema does not make the driver, file paths, or migration workflow portable. |
| Packaged desktop binaries and updater | Not reusable as phone packages | Native project setup, signing, device builds, distribution, and lifecycle integration. |

These are engineering expectations, not measured reuse percentages. Avoid promising a single unchanged application across all targets.

Expose a small application-owned interface, such as `storage.readDocument`, `dialogs.chooseDocument`, and `compute.solve`, with separate desktop/mobile adapters. Keep `tiny` and `tjs` imports inside the TinyJS adapter. Share domain code and tests above that interface. Adapt long-running work to foreground/background transitions and permission changes rather than assuming a permanently running desktop process.

The [official shared-module layout](../../SKILL.md#project-layout) supports extracting pure domain code, not a mobile bridge. Keep TinyJS-specific imports in adapters; public shared modules cannot hold credentials.

## When to choose Capacitor

Choose Capacitor for evaluation when retaining the web UI and JavaScript workflow is the priority and Android/iOS device features can be supplied by available plugins or small native additions. It hosts web applications on phones and exposes native integration through plugins. Existing frontend frameworks can be retained. It does not supply TinyJS's separate privileged JavaScript backend. [Capacitor introduction](https://capacitorjs.com/docs).

A reasonable mixed architecture is TinyJS for desktop and Capacitor for mobile, sharing frontend/domain modules and providing different host adapters. This retains two packaging and integration stacks. Check the actual plugins needed for SQLite, files, notifications, authentication, and background work before committing; the existence of the bridge alone does not prove those workflows.

## When to choose Tauri 2

Choose Tauri 2 for evaluation when one framework across Windows/macOS/Linux/Android/iOS matters and a Rust application core with commands/plugins is acceptable. Tauri supports all five targets with a web frontend; deeper native integration can involve Swift or Kotlin. Existing TinyJS JavaScript backend code does not automatically become a Tauri Rust core. [Tauri 2 supported platforms and languages](https://v2.tauri.app/).

Audit plugin availability and semantics per target. Desktop process helpers, tray windows, global shortcuts, and unrestricted filesystem assumptions cannot be treated as universal mobile capabilities. A native Python desktop helper also does not become an iOS helper executable merely by switching frameworks; see [Python computing](python-compute.md).

## Phone constraints and an acceptance slice

Mobile applications operate within platform permissions, storage boundaries, and lifecycle rules. TinyJS's desktop full-system-access model does not transfer. Android's application sandbox applies even to native code. Native CPython on iOS is an embedded application integration with Xcode/platform binaries, not the desktop `python.exe` workflow. [Android application sandbox](https://source.android.com/docs/security/app-sandbox), [CPython on iOS](https://docs.python.org/3/using/ios.html).

Before selecting a framework, build one representative phone workflow covering navigation, input, persistence, permission denial/cancellation, and resume after backgrounding. Include the required computation workload and offline launch if applicable. Verify on actual intended devices and iOS/Android versions. Keep this result separate from the earlier Windows TinyJS UI passes.

## Current desktop scope

No phone integration was executed. The [official desktop platform guide](../../references/platforms.md) describes supported desktop targets; Windows ARM64 and per-call capabilities do not add an Android/iOS build workflow. Framework-selection research retains its original date, rather than claiming a fresh mobile qualification.
