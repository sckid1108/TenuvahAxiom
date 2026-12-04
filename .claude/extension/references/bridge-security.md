# Bridge findings and security-test boundaries

Use the official [wrapper recipe](../../references/recipes.md#wrapping-a-hosted-web-app), [cookie API](../../references/api.md#cookies-backend-only) and [platform caveats](../../references/platforms.md) for general policy. The following adds source discrepancies and local evidence; it is not a security audit.

## Gate policy and remote content

The wrapper recipe's statement that an unmatched origin gets nothing needs one qualification: **an explicit top-level gate supplies its fallback**. `compileApiGate` in source-reviewed 0.70.3 uses `base ?? strangerGate` after no origin match. With only `origins`, strangers get bootstrap calls; a top-level enable list can grant more. Use an explicit deny fallback when that is the intended contract. [Pinned implementation](https://github.com/tarwin/tinyjsapp/blob/f84b6b61db184b889515d0f92b4c80f125fd63b4/runtime/bridge.js#L1127).

The 0.70.0 synthetic gate/event/dialog suites exercise restrictive forms, per-call discovery and transport behavior. They do not establish authorization for a product's custom operations. Backend native dialogs retain backend privileges; opening a picker does not authorize every subsequent renderer-supplied path.

## Source-reviewed packaged environment and quit gates (0.75+)

**macOS 0.75.0** removes inherited `TINYJS_*` variables at packaged-launcher startup before reading configuration or starting the backend. The old environment path could override injection, inspector, file-read and device-trust settings of a signed app. Dev is unchanged; Windows/Linux already filtered their packaged paths. A copied skill or fresh CLI cannot harden an older shipped launcher: rebuild affected distributions. This is tagged upstream behavior, not a local macOS security test. [Tagged changelog](https://github.com/tarwin/tinyjsapp/blob/v0.76.1/CHANGELOG.md).

**0.76.0 before-quit subscriptions** add `app.beforeQuit` / `app.beforeQuitAnswer` page capabilities; the wrapper preset leaves them off. The source correlates each answer to the requested window. Allowing a hosted origin these capabilities gives it a role in vetoing shutdown; it is not required for remote playback. [Lifecycle and failure semantics](api-patterns.md#quit-lifecycle-and-helper-cleanup-0760).

## Application boundaries

Platter's redirect URL said loopback while txiki's default listener bound all interfaces. The working copy explicitly supplies `listenIp: '127.0.0.1'`; real bind address, foreign-state rejection and synthetic cancellation/closure were tested without authentication. This optional packaged listener still violates a strict no-listener requirement. [Exact callback evidence](examples-windows.md#no-port-transport-versus-application-listeners).

A fresh HOME/APPDATA profile does not isolate Windows native credential identities. Use a fresh app ID and unique synthetic names. Hush's manual run used its original ID with a unique synthetic entry; no secret value was recorded. Keep that narrower isolation boundary explicit. [Authentication evidence](remaining-nine-ui.md#platform-authentication-and-secret-storage).

## Cookies and persisted sessions (0.58+)

Nine synthetic cookie assertions and absence of a page cookie API passed in three execution modes using an unvisited `.invalid` host. Real sign-in, HTTP delivery, session restoration from native secrets and all webview engines were not tested. The official cookie example is a contract illustration, not permission to copy a user's session.

## Webview-specific caveats

The tagged 0.70.0 source rejects subframe RPC on Windows/Linux; macOS needs explicit matching subframe-origin grants. The bundled Linux warning about main-frame attribution describes a different concern from committed-document tokens rejecting untokened subframe RPC. Media permission attribution remains separate. Keep the official conservative iframe warning when designing with untrusted embedded frames; do not infer complete frame isolation from this source review. [Tagged Windows/Linux implementations](https://github.com/tarwin/tinyjsapp/tree/v0.70.0/native).

Upstream 0.73.0 Windows already appends local-file-access, WebGPU/GPU-blocklist and no-gesture autoplay arguments when spawning WebView2. These are runtime defaults, not introduced by the relay patch or test. Do not assume normal browser autoplay/local-file restrictions when evaluating untrusted page behavior. The [embed follow-up](embed-playback.md#verified-windows-behavior) links source and owned-process evidence; this task did not change those defaults.

## Embed message relay

The lab's **local 0.73.0 embed patch** adds a fixed CSP-nonced relay script to the loopback wrapper. Only its actual parent can supply the command envelope; replies must come from its actual iframe at the registered HTTPS provider origin. Serialized JSON is bounded to 65,536 UTF-16 code units. For an opaque `file://` parent, a reply needs `targetOrigin:'*'`, but it is sent only to the verified parent WindowProxy. The receiving app still validates wrapper source/origin, protocol envelope and provider origin. The relay grants no TinyJS capability or authentication privilege and does not authorize provider payloads to become backend commands.

Host/nonce tests and mocked source/origin rejection pass; a real Vimeo run verifies replies. This is not a full security audit, resource-exhaustion guarantee or authorization review of an application's handlers. Cross-origin provider redirects are intentionally not trusted for messaging. See [protocol, reusable adapter and exact evidence](embed-playback.md).

## Update trust

The official [signed-update guide](../../references/release.md#auto-update--one-manifest-three-platforms) describes publishing. The lab adds synthetic signature/platform/CPU/redirect assertions; no real installed-client update, rollback or signing deployment was qualified. An empty/missing public-key pin still permits unsigned updates. Keep this distinction when interpreting passing synthetic tests.
