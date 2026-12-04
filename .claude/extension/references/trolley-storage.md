# Trolley storage, reveal, and image cleanup

These lessons come from the local **TinyJS 0.58.1 / txiki.js 26.6.0 Windows x64** Trolley follow-up on **2026-10-20**. Apply them when migrating SQLite plus filesystem assets, revealing a file, or replacing/removing managed images. The pristine upstream clones and previous-version copies remain unchanged. This is an application patch, not a TinyJS runtime fix.

For the general shell, store and SQLite API, use the [official reference](../../references/api.md#store--secrets--sqlite). The protocol below is Trolley-specific.

## Copy, verify, switch, and retain recovery data

The original example invoked `/bin/sh`, `cp`, `rm -f`, and macOS `open -R`; first-run Windows success did not exercise these paths. The working copy now uses built-in txiki filesystem/SQLite APIs and `app.shell.reveal` without new dependencies.

Trolley's Settings **Move…** now follows this contract:

1. Validate a drive-absolute or UNC-shaped Windows path; reject drive-relative, root-relative, NUL, and device namespace paths. Use `import path from 'tjs:path'` for normalization. Resolve existing ancestors with `tjs.realPath` so a junction cannot disguise a nested destination. An alias of the current folder is a no-op. Reject either folder containing the other.
2. Require an empty destination. Reserve the new database with `tjs.open(file, 'wx')`; do not merge an existing database or asset tree. The migration creates a missing destination but never overwrites its pre-existing contents.
3. Create a consistent SQLite snapshot using a prepared `VACUUM INTO ?`, binding the destination path. Raw copying a live WAL database can omit committed changes. The pinned SQLite module exposes no Node-style backup method. Open the result with `{ readOnly: true, create: false }` and require `PRAGMA integrity_check` to return exactly `ok`.
4. Copy regular background directories/files with `tjs` APIs. Refuse links and special files. Reserve each destination file exclusively, then copy and compare SHA-256 of source-before, destination, and source-after. The pinned hashing API is `createHash('sha256')`, `.update(bytes)`, `.digest()` returning hex. This detects observed changes during the copy; it does not lock out other processes.
5. Open/initialize the destination before closing the old connection. Switch the active database and persist `storagePath`. Treat `app.store.set(...) === false` as failure: the store may already contain the new value in memory, so restore both the database and the original stored value. Report a secondary recovery failure separately.
6. Clear the image cache and broadcast `storage-changed`. The frontend updates its path after success and listens for this event in other windows. Retain the original storage files as a recovery copy. Subsequent mutations affect the destination; the original is no longer a synchronized backup.

On failure, reopen the source if necessary and restore its setting. Leave partial destination files for inspection, and tell the user where they are. A retry needs a different empty destination or explicitly authorized cleanup. A failed migration must not imply that partial data was verified or that a nonempty destination can be merged safely.

`VACUUM INTO` is synchronous and can block this QuickJS backend while copying a large database. Both old and new data need disk space. Retaining the source is deliberate; there is no automatic deletion or background synchronization. See [SQLite's documented snapshot and interruption behavior](https://sqlite.org/lang_vacuum.html).

## Serialize asynchronous ownership changes

Filesystem work yields even though SQLite calls are synchronous. Trolley serializes API handlers through a promise queue, and advances the queue after both success and rejection. This prevents a queued card/image change from writing to an old database while storage switches. The periodic due-date sweep and quick-add opening skip migration. Guard every application writer relevant to your design; a queue around one window does not protect other instances or outside tools.

Keep the source database usable until destination preparation succeeds. A candidate-open error must restore the previous connection and directory. Do not close the only working handle before a fallible copy begins.

## Reveal through the native shell

Backend:

```js
async revealStorage(_params, app) {
  const file = db.dbPath();
  if (!file) throw new Error('No storage is open');
  return app.shell.reveal(absoluteStoragePath(file));
}
```

Here `absoluteStoragePath` is Trolley's validating helper, returning `path.normalize(file)` from `tjs:path`. Windows filesystem IO accepted a mixed-separator path, but the 0.58.1 native shell uses `ILCreateFromPathW`, which rejected it as “no such file.” Normalize separators before passing file paths to native shell operations. The real native UI test caught this after a mocked reveal passed; the regression double now rejects forward slashes.

The returned promise resolves `true` or rejects a native error. The settings caller awaits it and shows `tiny.dialog.alert` on rejection. Use platform labels: **Reveal in Explorer**, **Reveal in Finder**, or **Reveal in Files**. Windows validation must observe selection of the actual database, not merely a successful spawn or the existence of an Explorer window: this Windows launcher does not check the HRESULT from `SHOpenFolderAndSelectItems`. Do not assemble an Explorer command line or substitute shell `open -R`.

## Delete only managed regular image files

Trolley accepts its historical `board-<id>-<timestamp>.<ext>` names and new names with an additional UUID. It does not accept separators, absolute paths, traversal, unrelated filenames, directories, or links as background file references. Resolve the storage root and validate that `backgrounds` is a real directory and the target remains a regular file within it before calling `tjs.remove`. Treat only `ENOENT` as an already-completed removal. Access/sharing errors must propagate.

New images use exclusive `wx` creation, a timestamp plus UUID, complete-write handling, and file sync/close. When replacing an image, write the new file first, remove the old managed file, then change the database reference. Remove the newly created file if replacement fails. Preset selection and board deletion remove the old image before changing database metadata. This preserves metadata and visible state when Windows refuses a locked-file deletion.

Await backend success before changing the visible preset or closing its picker. Catch failures in preset, upload, board-delete, storage-move, and reveal callers and display a native alert. Disable storage controls during the folder picker/move and reset busy state in `finally`, including cancellation. These filesystem/SQLite changes are not a crash-atomic transaction across both stores; a journaled recovery design would be needed for that guarantee.

## Evidence and regression scope

The [follow-up validation report](D:/Development/Codex/TinyJS/reports/trolley-windows-fixes-2026-10-20/VALIDATION.md) records the current native UI observations, exact logs, hashes, source diff, and file inventory. Current automated checks:

| Check | Verified boundary |
|---|---|
| Normal Trolley build | Vue type checking, Vite assets, backend bundle, and native executable. |
| 23 Windows workflows | Actual generated backend with real SQLite/filesystem and controlled app-context doubles. Setup/CRUD, WAL snapshot, Unicode/spaces/apostrophes/ampersands, hashes/IDs, original retention, queueing, malformed paths, aliases/junctions, nonempty destination, partial-copy recovery, simulated store persistence failure, and native reveal call/error forwarding. |
| Real Windows sharing violation | An owned helper holds a fixture image with `FileShare.None`; preset, delete-board, replacement, and migration fail while original references/data remain usable. Replacement leaves no new orphan image. |
| Two fresh-process checks | Reopen the final persisted destination, retain newest card/notes, and load its migrated image. |
| Four original backend checks | Existing setup/path/CRUD regression remains green. |
| Eight packaged native checks | Actual bridge, app store, SQLite/filesystem, image decoding, replacement/preset/delete cleanup, migration persistence, nonempty failure, and source recovery retention. Uses the actual patched backend and compiled Vue assets under a separate fixture app ID. |

Agent-observed native UI: folder-picker cancellation restored controls and left storage unchanged; selecting an empty fixture folder changed the visible path; selecting a populated recovery folder showed a native error and retained active storage; Explorer selected the actual database in the Unicode/apostrophe/ampersand folder. A normal quit and fresh native restart reopened the migrated board/card and persisted destination. This is separate from the historical user UI confirmation and from a full replay of every Trolley feature.

Repeat only affected checks after a change. Use fresh fixture paths/identities and expected result counts. Preserve failed harness evidence: the first dev probe passed eight checks, then `TINYJS_HTML` staged its test as `index.html`, so navigating there reran it against populated data. The corrected packaged harness uses distinct test and application pages. Do not mistake harness reuse failures or stale native-dialog accessibility indexes for application regressions.

Not established: macOS/Linux execution, Windows ARM64, live UNC/network shares, actual ACL-denied/full-disk conditions, simultaneous external writers, multiple app instances, long/device-path support, migration cancellation after copying starts, or power-loss/crash recovery. Real native persistence success was exercised; persistence failure was injected through a test double. Sharing violations and partial-copy failures were exercised on Windows. The fixture omits normal Trolley hotkey/tray/update initialization; it does not retest those unrelated features. Preserve upstream update precautions for this local fork.

Local reusable tests: [Windows workflows](D:/Development/Codex/TinyJS/scripts/Test-Trolley-Windows.js) and [baseline regression](D:/Development/Codex/TinyJS/scripts/Test-Trolley.js). Current replay uses [txiki.js 26.11.0](https://github.com/saghul/txiki.js/tree/v26.11.0); original observations above used 26.6.0. Match filesystem behavior and declarations to the actual test runtime.

## Current working copies and replay scope

These historical application fixes are retained under `D:\Development\Codex\TinyJS\work\v0.73.0`. The [current report](D:/Development/Codex/TinyJS/reports/upgrade-v0.73.0/VALIDATION.md) records new builds and affected-workflow checks, including the [seven FFI migrations](runtime-migration.md#seven-ffi-examples). Reusable lab scripts now target 0.73.0. Earlier screenshots, real Explorer observations, native UI adapters and human Hush/Treez acceptance retain their original version; no new manual acceptance was inferred from a rebuild.
