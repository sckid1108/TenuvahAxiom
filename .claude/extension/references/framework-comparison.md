# Framework choices beyond the official Electron guide

Use the [official Electron migration guide](../../references/electron-migration.md) for API mappings, unsupported Electron features and porting steps, and [official performance guidance](../../references/performance.md) for code placement and bridge costs. This supplement keeps the broader framework choices and measurement boundaries originally researched **2026-10-13**; it is not a fresh competitor-release audit.

## Other framework choices

| Consider | Additional decision criterion |
|---|---|
| Tauri 2 | A Rust core and command/plugin work fit the team, or shared desktop/mobile architecture matters. Plugin behavior still needs target checks. |
| Wails 2 | Go is already the backend language; porting an existing JavaScript backend requires an explicit integration or rewrite. |
| Neutralinojs | Its native API/extension model fits, and its documented HTTP/WebSocket transport satisfies the product's listener policy. |

Architecture sources retained from that research: [Tauri](https://v2.tauri.app/concept/architecture/), [Wails 2](https://v2.wails.io/docs/howdoesitwork/), [Neutralino](https://neutralino.js.org/docs/contributing/architecture/). These are decision criteria, not universal rankings or measured performance comparisons.

## What the small footprint claim proves

The official Electron guide's size/startup claims are upstream prose. This lab measures distributions for **26 Windows builds** in [the 0.70.0 inventory](D:/Development/Codex/TinyJS/reports/build-inventory-v0.70.0.json), excluding installed WebView2, browser profiles, extracted temporary assets and development packages. Add any Python/helper/native-library payload when describing a complete application.

No controlled RAM, cold-start, power, battery or throughput comparison was performed. Measure complete process trees, cold/warm starts and realistic identical workloads with engine versions recorded before claiming a comparative advantage. Tiny Deck's FPS display is a functionality observation, not such a benchmark.

## Product constraints outside an API map

A port-free TinyJS bridge does not make every example port-free: Platter's optional OAuth callback uses loopback **8898**. A packaged Electron app can also load local files and use IPC without an HTTP server. Evaluate the actual application; [the local listener regression](examples-windows.md#no-port-transport-versus-application-listeners) makes this distinction concrete.

The Windows lab found stale declarations, startup races and path/storage/process assumptions in examples; it supplies [versioned affected-workflow evidence](windows-validation.md#versioned-evidence), not a comparative defect rate or longevity prediction. Build success does not establish production update/signing readiness. Mobile and Python choices have their own [reuse](mobile-reuse.md) and [compute](python-compute.md) guides.

Prefer a representative migration slice with persistence, cancellation and native packaged behavior before committing a large application. Keep the existing product available until its acceptance criteria pass.
