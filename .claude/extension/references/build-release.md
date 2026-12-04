# Local build, maintenance and release findings

Use the [official release guide](../../references/release.md) for packaging selection, platform builds, signing and publishing. These additions concern source-reviewed maintenance behavior and the **0.73.0 Windows** lab.

## Source-reviewed CLI and release changes through 0.76.1

The following is documentation/source review from **2026-11-26**, not a runtime installation or new release test. The selected lab remains 0.73.0.

- **0.76.1, PowerShell 7:** the CLI's Windows PowerShell 5.1 child now omits inherited `PSModulePath`, case-insensitively, so 5.1 reconstructs its own module search path. This fixes `tinyjs update` failing to find `Get-FileHash` and also covers a checkout's dev launcher rebuild. It changes the child's environment, not the user's persistent environment. A new CLI is required; updating only an app's bundled runtime does not repair an old CLI updater. [Pinned implementation](https://github.com/tarwin/tinyjsapp/blob/v0.76.1/cli.js).
- **0.74.0, Git Bash:** the sh wrapper passes `cli.js` as a native Windows path. Earlier imports could resolve against the app cwd and fail unless run from the checkout. The existing `tinyjs.cmd` PowerShell workflow was unaffected. After upgrading, test `version`, `build` and `dev` from an app directory; the checkout cwd hid the old failure.
- **0.74.0, notarization:** file-based keychain support is already described by the [tagged official release guide](https://github.com/tarwin/tinyjsapp/blob/v0.76.1/skill/references/release.md), including `notarize.keychain` / `TINYJS_NOTARY_KEYCHAIN`, project-relative paths and unlocking. The retained local official guide lacks that addition; use the tagged guide rather than inventing a separate signing workflow. No local signing/notarization acceptance is added.
- New native hooks, context-menu placement and standby fixes require **rebuilding distributions with the newer launcher/bridge**. Updating documentation, copied declarations or the development CLI does not replace binaries already shipped. Preserve the local Vimeo patches and validate their scope before refreshing the runtime.

## Installation and project maintenance

`tinyjs update` follows the upstream update target rather than selecting an exact requested version. This lab pins a verified platform archive under `tools/` and uses project-local launchers. Preserve local example patches when refreshing their upstream source.

The selected **0.73.0 runtime now has one intentional local change**, `runtime/bridge.js`, for the [Vimeo embed relay](embed-playback.md). The official archive stays intact; its other 148 runtime payload files match. A normal runtime update can replace this patch. Existing distributions embed the old runtime and must be rebuilt to receive the fix; the new packaged Vimeo fixture includes it. The 26-example upgrade report predates this follow-up and remains unchanged. Keep patch provenance separate from the official release checksum.

Source-reviewed `update-project` synchronizes recognized copied skill directories and types, including **removing extra skill files** and overwriting edits; symlink paths are skipped. Per-file errors can allow other writes before exit 1. It does not migrate application callers or dependencies. Its standard targets include `.claude/skills/tinyjs` and `.agents/skills/tinyjs`; this workspace's official root layout was installed separately. Inspect actual targets before invoking it, and recheck the one extension pointer after an official refresh. Never point destructive synchronization at `extension/`. [Pinned CLI](https://github.com/tarwin/tinyjsapp/blob/v0.73.0/cli.js).

The 0.73.0 refresh again verified **37 copied declaration files**. Keep complete backend `tjs.d.ts` outside Vite's frontend type-check globs; it is not a browser global. A schema top-level coverage check does not validate every nested value. Current native fixtures and the seven migrated FFI examples require the qualified 0.73.0 target; other example minimums differ.

## Development modes

Example Vite builds use `--base=./`; preserve their multi-page settings/palette inputs. Some backend bundle paths can invoke `npx` when local esbuild is absent, so successful packaging does not prove a cold offline build. The optional Platter listener is separate from a Vite development server; [its loopback fix](examples-windows.md#no-port-transport-versus-application-listeners) also matters in packaged apps.

The unawaited-init and native-path findings are centralized in [API findings](api-patterns.md#backend-and-bridge). Keep validation-only app IDs, taskbar presence, callback shortcuts and disabled update checks out of production manifests.

## Build on Windows

Official prose mentions a portable `frontend/` folder. **The observed 0.70.0 builds embed frontend assets and extract them under a `tjs-<build-id>` temporary directory**. Output includes the application EXE, `launcher.exe` and any selected resource/helper folders. Inspect and distribute the complete actual output instead of assuming one fixed layout. The official final bare-binary warning applies to macOS's `.app`; it does not forbid Windows/Linux portable folders.

Close the owned app before rebuilding its locked executable. Packaged and relocated probes pass from a different cwd. A focused 0.58.1 test also terminated only its owned launcher and verified a nonzero app status, separately from normal Quit and pre-connection failure. Existing tests are not clean-machine installer evidence.

Built launchers strip inherited development/test environment switches. `TINYJS_TEST_AUTODLG` worked in dev but was filtered in a packaged run, which then waited for actual input. Preserve that filtering. `TINYJS_HTML` is also a dev override and can stage its page as `index.html`; distinct packaged test/app filenames avoided the Trolley fixture reloading itself into populated data.

Packaged 0.73.0 also strips inherited `WEBVIEW2_*` overrides. The [Vimeo decoder workaround](embed-playback.md#windows-decoder-failure-and-accepted-retry) therefore used a separately copied runtime with a one-switch patch and rebuilt its fixture. Do not change the selected toolchain globally or claim a parent-shell variable fixed an EXE without verifying its actual WebView2 arguments.

The 0.72.0 probe also qualifies packaged startup with independently verified absent standard handles; avoid passing NUL streams and claiming to reproduce an Explorer launch. Rebuild 0.71.0 Windows distributions. [Native process and FFI findings](runtime-migration.md).

Windowless and tray tests use manual native input plus backend/process assertions; their target/witness process trees are separate. See [Windows evidence](windows-validation.md#versioned-evidence) rather than treating a dev test hook as packaged native acceptance.

## Runtime data, helper programs, and shared code

The official [resource/helper guide](../../references/release.md#bundled-data-resources-executables-and-app-assets) owns selection/layout rules. Our probe resolves a real resource and runs a bundled txiki helper returning `42` in dev, packaged and relocated modes. This does not qualify a nested Python runtime. [Python packaging implications](python-compute.md#dependencies-and-shipping).

## Publishing and updates

The tested 0.69+ comparator has **34 cases**, but its rules are inside the **installed app's updater**. A new development CLI or hosted manifest does not change old clients. Likewise, managed helper/resource removal depends on the installed updater version. Real old-client transitions and rollback remain untested.

Example feeds still point upstream and can replace local compatibility fixes. Before distributing a patched fork, choose its own identity/feed. The active Trolley build includes later storage/reveal/image cleanup fixes; the historical upgrade binary hashes remain dated evidence. Do not overwrite them with new results.

## Current packaging and signed updates

Refer to the official [download extras](../../references/release.md#download-extras) and [update manifest](../../references/release.md#auto-update--one-manifest-three-platforms) sections. The lab's signed-manifest assertions are synthetic. Hosted publishing, OS signing/notarization, installers, real installation/removal/rollback and clean-target deployment were not performed.

## Nib TypeScript tooling and isolated fixtures

The 0.73.0 refresh retains standalone Nib 0.8.1. Its approved frozen pnpm lock installs build tools in the new working copy with a project-local store; the scoped launcher PATH supplies pnpm 11.1.2 through a local wrapper. Do not silently use the user's different pnpm version or modify the upstream lock. Strict backend/frontend/tests typechecking passed. The action-module regression needs the current typed actions bundled for txiki before replay; the upgrade report retains its source, bundle and build command.

The separate native-smoke fixture reuses that installation through a junction. Running pnpm in the changed fixture identity tried to reconcile/purge modules and safely aborted without a TTY. Do not force a purge across the junction. The fixture instead invokes `node node_modules/vite/bin/vite.js build` directly. An intermediate quoted absolute command also failed; relative CLI paths worked. These are retained harness limitations, not new production runtime fixes. The fixture's app ID, disabled update feed, reporter and inspection delay remain test-only.
