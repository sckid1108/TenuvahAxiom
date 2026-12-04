# Packaged YouTube and Vimeo playback on Windows

Use the [official embed guide](https://tinyjs.app/docs/embeds) for URL selection and host policy, and [runtime findings](runtime-migration.md#optional-embed-hosting-changes-the-no-ports-contract) for its optional loopback listener. Current Vimeo findings use **locally patched TinyJS 0.73.0 / txiki.js 26.11.0, Windows x64, 2026-11-14**. This is a local fix, not a feature shipped in upstream 0.73.0.

**Source review, 2026-11-26:** the upstream embed-host block is unchanged through **0.76.1**; that release supplies neither this relay nor the decoder workaround. No newer runtime/player acceptance is implied. [Tagged comparison and review scope](D:/Development/Codex/TinyJS/reports/skill-update-v0.76.1-2026-11-26/REVIEW.md).

## Vimeo message relay

The wrapper adds a frame. Sending commands to `outerIframe.contentWindow.frames[0]` reaches Vimeo, but Vimeo replies to its **immediate parent**, the wrapper. An unscripted wrapper loses those replies. Adding legacy `api=1`/`player_id` parameters did not repair this in the earlier probe. Playback alone never proved API messaging worked.

The selected runtime, `tools/tinyjs-0.73.0/runtime/bridge.js`, now includes a bounded two-way relay. The [version-specific patch](../assets/tinyjs-0.73.0-embed-relay.patch) is based on the original release archive; the clean framework clone and official skill files remain unchanged. Existing EXEs need rebuilding. An upstream runtime refresh can replace this patch: compare the new implementation before reapplying it and rerun the relay and real-player checks. [Patch hashes and provenance](D:/Development/Codex/TinyJS/reports/vimeo-controls-v0.73.0-2026-11-14/patch-provenance.json).

Send to the **outer wrapper**, with its exact loopback origin:

```js
outerIframe.contentWindow.postMessage({
  tinyjsEmbed: 'v1', type: 'command', message: { method: 'pause', value: {} }
}, new URL(localEmbedURL).origin);
```

Replies have `{tinyjsEmbed:'v1', type:'event', origin:providerOrigin, message:providerPayload}`. The wrapper checks the sending parent WindowProxy, exact player WindowProxy/origin and a serialized JSON string limit of 65,536 UTF-16 code units. A fixed script uses a random per-page CSP nonce; host restrictions, GET-only routing, HTTPS frame policy and loopback binding remain. Independently check the wrapper WindowProxy, loopback origin, envelope and provider origin in the page. No remote player receives desktop API grants. [Security boundaries](bridge-security.md#embed-message-relay).

## Using the tested Vimeo adapter

Copy [vimeo-relay.js](../assets/vimeo-relay.js) into the frontend. It is dependency-free and implements the tested path. **Stock `new Vimeo.Player(outerIframe)` is not a drop-in replacement**: the official SDK checks for a Vimeo iframe URL and direct player message source. [SDK implementation](https://github.com/vimeo/player.js/blob/master/src/player.js).

```js
import { connectVimeo } from './vimeo-relay.js';
const source = 'https://player.vimeo.com/video/76979871?h=8272103f6e&autoplay=0';
const local = await tiny.embedURL(source);
const loaded = new Promise(resolve => outerIframe.addEventListener('load', resolve, { once: true }));
outerIframe.src = local;
await loaded; // Bound load/error handling in a production UI.
const player = await connectVimeo(outerIframe, local, data => { /* consume needed events */ });
await player.call('pause');
await player.call('setCurrentTime', 20);
await player.call('play');
const state = await player.status();
// When replacing the iframe or tearing down:
player.dispose();
```

- Readiness can be either `event:'ready'` or `method:'ping'`; accept both. Waiting only for a ping-method response caused the first packaged timeout.
- Match the SDK's command shapes: `play`/`pause` carry `value:{}`, while getters omit the value. An initial play call without that object, while already playing, timed out; the successful sequence explicitly pauses before playing with the SDK shape. This does not isolate omission as the sole cause or qualify repeated idempotent Play calls. Do not resolve a command merely because an unrelated play/pause event arrived.
- The adapter serializes RPCs, subscribes to tested events and rejects provider errors. Failed initialization removes its listener. An eight-second command timeout invalidates the connection until reload so a late reply cannot satisfy a later call. Its `status()` reads sequential getters; it is not an atomic snapshot or the entire Player SDK. [Official wire handling](https://github.com/vimeo/player.js/blob/master/src/lib/postmessage.js).
- Listen before assigning `src`, retain required Vimeo `h` parameters and preserve both iframe levels' `allow`/fullscreen permissions. Use a real gesture for interactive playback. Record the runtime's actual playback policy; do not add overrides simply to turn a blocked result into a pass.
- With an explicit `api.enable`, include **custom backend handler names** (`ready`, `record`, etc.). A name `api.call` does not authorize arbitrary backend methods; keep `embed.url` explicit. This was a separate initial fixture failure in the older playback run.
- Record compact playback fields; full provider session/debug metadata is unnecessary for normal UI status.

## Verified Windows behavior

The [packaged test app](D:/Development/Codex/TinyJS/work/v0.73.0/vimeo-controls/tinyjs.json) runs its frontend from `file://`, with a fresh profile and no inherited standard handles. No Vite server, remote debugging, signed-in browser profile or npm Player SDK was used. The test added no autoplay override, but **stock TinyJS 0.73.0 on Windows supplies `--autoplay-policy=no-user-gesture-required`** when spawning WebView2, alongside its existing local-file/WebGPU flags. Live owned-process arguments confirmed it. These results qualify the TinyJS default, not ordinary Chrome policy. [Upstream implementation](https://github.com/tarwin/tinyjsapp/blob/v0.73.0/runtime/bridge.js#L1888), [current report and retained failures](D:/Development/Codex/TinyJS/reports/vimeo-controls-v0.73.0-2026-11-14/VALIDATION.md).

- **API controls: 8/8.** Genuine replies/readbacks verify play advancing 3.777→5.461 s, pause remaining at 5.468 s, resume advancing 5.540→6.993 s, seek reply and position at 20 s, mute/unmute and volume 0.25. The unmuted sample then advances to 21.358 s. These establish API behavior, not physical audibility.
- **Fullscreen:** the app video container enters HTML/native fullscreen at 2560×1440 and restores its 1000×840 client size. Vimeo's own Fullscreen/Exit full screen buttons also work through both wrapper levels. Native state and the visible fullscreen/control transition were inspected. No Escape key was needed. The adapter does not add an SDK fullscreen API; use a real gesture with HTML fullscreen and native window integration where needed.
- **Cold autoplay:** muted autoplay advances to 1.693 s; unmuted autoplay advances to 1.908 s. Each uses a fresh profile, records zero top-page gestures and receives no iframe input. These run under TinyJS's built-in no-gesture policy; they do not prove physical audibility or ordinary browser policy acceptance. Allow buffering: four-second observation initially misclassified a starting player. The corrected fixture samples for up to 15 seconds and preserves the original failures.
- **Host/security checks:** 45 actual host assertions, 16 checks of the served relay with mocked WindowProxy sources and 20 adapter checks pass. Mocks qualify filtering/dispatch; real-player runs qualify replies and playback state.

The later manual review failed on the original decoder path: the user reported **“Video is black”** and **“NO VIDEO NO SOUND.”** An isolated software-video retry then received explicit confirmation of **moving video and audible sound in the new window**. Captures of that working retry still showed black video, so screen-capture pixels alone cannot settle physical-display acceptance. See the separate decoder findings below; the earlier API/fullscreen/autoplay counts retain their original runtime configuration.

## Windows decoder failure and accepted retry

The failed review's Vimeo debug payload showed **zero decoded frames**, `readyState:1`, position **8.103 s**, and media buffered through **30.03 s**. A later real control attempt also failed its advancing-timeline assertion. Buffered data, `paused:false`, an acknowledged play call and an “Audio playing” accessibility label do not establish successful decoding or audible output.

The accepted retry uses **`--disable-accelerated-video-decode`**, added only to an isolated copy of the relay-patched 0.73.0 runtime before rebuilding a separate packaged fixture. Its live WebView2 arguments contained the switch. The user confirmed **“Yes—video and audio work in the new window”**; genuine telemetry reached **61.27 s**. [Retry report and exact app/runtime paths](D:/Development/Codex/TinyJS/reports/vimeo-controls-v0.73.0-2026-11-14/VIDEO-RETRY.md), [additive decoder patch](../assets/tinyjs-0.73.0-software-video.patch).

- This is a **same-host workaround**, not a global TinyJS default or proven GPU/driver root cause. The retry also used a fresh profile/app ID; those variables were not isolated. The project's selected runtime and other example binaries were left unchanged. Retest another machine before choosing this tradeoff; software decoding's CPU/power/performance impact was not measured.
- Packaged 0.73.0 strips inherited `WEBVIEW2_*` environment overrides before appending its own flags. Merely setting `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` in the parent shell does not reproduce this packaged fix. The lab [retry launcher](D:/Development/Codex/TinyJS/reports/vimeo-controls-v0.73.0-2026-11-14/start-video-retry.py) copies the toolchain, applies the one-switch change, builds and launches with fresh project-local data. It does not change Windows settings or dependencies. Existing EXEs need rebuilding with that toolchain.
- The successful retry qualifies manual video/audio and real playback telemetry. The full eight-assertion control/fullscreen/autoplay matrix was **not repeated on the software-decoding variant**. Do not merge these evidence scopes or infer DRM support from the debug panel's `DRM: true/default` label.
- A later [software-controls replay](D:/Development/Codex/TinyJS/reports/vimeo-controls-v0.73.0-2026-11-14/software-controls-final-1794720319908284200) was stopped by the user's physical Escape key. It is interrupted evidence, not a completed matrix; the prepared autoplay replay was not run. This skill update does not resume that UI work or promote its partial checks into acceptance.
- Vimeo's copied debug payload here was base64 of a browser binary string, not UTF-8 bytes; Latin-1 decoding preserved the multiplication sign in valid JSON. Save a compact diagnostic summary, omitting client IP, session identifiers and CDN request headers. [Sanitized summary](D:/Development/Codex/TinyJS/reports/vimeo-controls-v0.73.0-2026-11-14/video-retry-1794719677483351700/user-debug-summary.json).

## Earlier evidence and remaining limits

On **0.72.0, 2026-11-07**, the user said **“players work”** after trying YouTube and Vimeo. Genuine YouTube messages reached playing/paused and advanced through **10.232672 seconds**; Vimeo replies were absent then. That [report](D:/Development/Codex/TinyJS/reports/embed-playback-v0.72.0-2026-11-07/VALIDATION.md) stays unchanged. It is not a new 0.73 YouTube control-matrix pass.

Autoplay is engine/site-policy dependent; one host's observed result is not a portability guarantee. No macOS/Linux/mobile, full SDK surface, DRM, private/restricted catalogs, captions/PiP, all codecs, long playback, network failure/recovery or clean-machine deployment was qualified. A provider redirect to a different origin can render but does not pass the exact-origin message relay. This local patch changes all wrappers generated by the selected runtime; other providers' messaging was not rerun. Ordinary TinyJS IPC stays port-free, but **embedding starts its loopback HTTP listener**. Do not select it for strict no-ports designs.
