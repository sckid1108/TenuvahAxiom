# SymPy and NumPy integration

The current lab is TinyJS **0.73.0 / txiki.js 26.11.0**, updated 2026-11-14. The transport findings originated in 0.72.0 and its bounded six-message host-Python case was replayed on 0.73.0; Python/Pyodide design research dates from 2026-10-13. **A synthetic host-CPython pipe transport was verified; NumPy, SymPy, packaged Python and Pyodide remain unvalidated.** The release probe successfully spawned a bundled txiki helper in development, packaged, and relocated builds. This verifies the new helper packaging mechanism, not Python, NumPy, or SymPy. WebAssembly and Worker availability also do not prove a scientific-computing stack.

Jump to [native Python](#native-python-helper-for-desktop), [Pyodide](#pyodide-in-a-web-worker), [data and expression boundaries](#data-and-expression-boundaries), or [validation](#validation-before-claiming-support).

## Choose the execution model

SymPy and NumPy are Python packages. TinyJS's backend is txiki.js/QuickJS, so neither `npm install` nor bundling Python source gives it Python import support. SymPy supplies symbolic mathematics; NumPy supplies numerical arrays and operations. A Python runtime must execute them. [SymPy installation](https://docs.sympy.org/latest/install.html), [NumPy installation](https://numpy.org/install/).

| Approach | Suitable starting point | Cost or limit |
|---|---|---|
| Native CPython helper | Desktop numerical/symbolic work needing native Python packages and local data | Ship/manage Python and native dependencies for each target; larger distribution and process lifecycle work. |
| Pyodide in a web worker | Browser-style computation and possible shared desktop/mobile implementation | WebAssembly runtime/package assets, load time and memory; browser and package compatibility constraints. |
| Remote Python service | Workloads beyond a phone's capacity or requiring server resources | Network dependency, authentication, latency, operating cost, and data transfer. Explicitly changes an offline/local-only design. |

For this Windows-first TinyJS project, a native helper is the preferred first prototype. If phones become a primary requirement, test Pyodide under Capacitor/Tauri before assuming the desktop helper can be reused. These are recommendations to validate with representative workloads, not benchmark results.

## Native Python helper for desktop

Use this execution path:

```text
Native webview -> tiny.api.call('compute', request)
              -> TinyJS backend validates and starts a helper
              -> CPython imports sympy/numpy and computes
              -> bounded result -> backend -> UI
```

An HTTP server is unnecessary. Start with one helper per job: the backend writes a new request JSON file in an app-controlled temporary directory, passes its absolute path as an argument, and collects a single JSON result on stdout. Diagnostic logs go to stderr. This separates data from shell/Python source and avoids interactive stdin transport. Use unique request IDs/files and the application's approved temporary-file retention/cleanup policy.

Example request and response contracts:

```json
{"id":"job-17","operation":"solveLinear","a":[[3,1],[1,2]],"b":[9,8]}
```

```json
{"id":"job-17","ok":true,"result":{"x":[2,3]}}
```

The backend owns the helper executable/script paths; the frontend chooses an allowed operation, not an executable or arbitrary Python script. Use an argument array with `app.spawnHidden` on Windows, passing the explicit interpreter path, UTF-8/unbuffered options such as `-X utf8 -u`, the worker script, and request path. A frozen helper executable has its own arguments and does not take CPython interpreter flags. Follow [subprocess patterns](api-patterns.md) for txiki streams and status handling.

Drain stdout and stderr concurrently with output limits, check `exit_status`, reject malformed or mismatched responses, and implement a deadline/cancellation path that terminates only the job's owned process and awaits its exit. A timed-out Promise alone does not stop Python. Limit simultaneous workers and account for any numerical-library threads when measuring CPU/memory. One-shot workers repeat interpreter/import startup; measure that before deciding a persistent process is necessary.

For a future **0.76.0+** implementation, use backend `onQuit` for bounded final helper shutdown and make a persistent worker exit on stdin EOF too; the hook cannot cover a killed backend. Use `onBeforeQuit` only for the user's decision about running work, and `app.quit({ ask: true })` for a custom Quit action that should ask. These are [source-reviewed lifecycle rules](api-patterns.md#quit-lifecycle-and-helper-cleanup-0760), not new Python-worker tests on the installed 0.73.0. If choosing in-process FFI instead, **0.75.0+ `system.info().processArch`** must match the native library; a separate executable may target the machine, subject to its own packaging/launch validation.

### Pinned-runtime transport caveat

The old txiki 26.6.0 first-write caveat is historical. On the pinned 26.11.0 runtime, upstream repeated-stdin and Unicode-argument cases pass. Two packaged apps launched with all standard handles absent each used actual `app.spawnHidden` to send six correlated Unicode JSON lines to the existing host CPython: three sequential writes, three queued writes, then EOF and clean exit with empty stderr. The Unicode script path also survived. [Current evidence](D:/Development/Codex/TinyJS/reports/upgrade-v0.72.0/no-handles-checks.json).

This qualifies the bounded echo transport only. NumPy/SymPy imports, worker startup cost, partial-read framing, response-size limits, cancellation, timeout termination, crash restart and sustained concurrency still need implementation and tests. One-shot request files remain a small initial design choice; a persistent worker is now a testable option rather than being ruled out by an unverified old stdin limitation. Keep correlation, queue and output bounds, drain both output streams, and set explicit stdio options even with `app.spawnHidden` in a GUI launch. [Runtime limits](runtime-migration.md#fetch-and-transport).

### Dependencies and shipping

For development, use an approved project-local virtual environment with pinned compatible Python, SymPy, NumPy, and transitive dependencies. Invoke its interpreter by absolute path without changing global PATH. A virtual environment is generally not a relocatable application distribution. [Python venv documentation](https://docs.python.org/3/library/venv.html).

Use the [official resource/helper paths](../../references/release.md#bundled-data-resources-executables-and-app-assets); create each per-job directory and handle write failures.

For release, evaluate either a deliberately bundled CPython runtime plus packages or a packaged worker such as PyInstaller. A self-contained helper can go in `executables/windows-x86_64/` and be resolved with `(await app.paths()).executables`; validate that path is non-null before spawning it. Scripts and non-executable package data belong in `resources/`, resolved with `(await app.paths()).resources`. Use argument arrays and app-owned absolute paths, not shell concatenation or the current working directory. [TinyJS helper packaging](https://github.com/tarwin/tinyjsapp/blob/v0.70.0/README.md#bundled-executables-sidecars).

The official flat-helper layout means a PyInstaller one-folder output with `_internal/`, or a nested CPython environment, needs an explicit packaging/loading design. A PyInstaller one-file worker is a candidate first prototype; it still needs import/data/native-library collection and cold-launch testing. A multi-file runtime requires an explicitly designed binary/data layout and loading configuration, validated after packaging and relocation. One-folder mode remains useful for diagnosing collection, not an automatic TinyJS shipping recipe. [PyInstaller packaging](https://pyinstaller.org/en/stable/operating-mode.html).

Test the full helper distribution, including NumPy's native libraries, on each intended OS/architecture and a machine without development Python. Runtime entitlements, library search paths and notarization need target validation; use the official platform layout rather than inventing a Python-specific helper location. Keep writable data out of both packaged directories. Include the Python stack in download, disk, memory, license, and update accounting; do not retain a claim of a roughly 6 MB complete app after adding it. See [packaging rules](build-release.md).

## Pyodide in a web worker

Pyodide runs Python through WebAssembly in a browser-compatible environment. Its published package set includes **NumPy and SymPy**. Load the packages from one pinned Pyodide distribution rather than attempting to install an ordinary native desktop NumPy wheel. [Supported packages](https://pyodide.org/en/stable/usage/packages-in-pyodide.html).

Run computation in a dedicated frontend worker to keep the UI responsive; putting an `async` function around CPU work on the UI thread does not relocate that work. The worker can exchange operation/data messages with the UI. It should not require direct access to TinyJS's injected window bridge. Initialization includes:

```js
// Inside the worker after importing loadPyodide from a pinned distribution.
const pyodide = await loadPyodide({ indexURL: configuredAssetBase });
await pyodide.loadPackage(['numpy', 'sympy']);
// Dispatch validated operations to application-owned Python functions.
```

This is an API sketch, not a complete runnable worker. Queue jobs during initialization, report load failures, and serialize access to one interpreter or deliberately use a bounded worker pool. [Package loading](https://pyodide.org/en/stable/usage/loading-packages.html), [worker integration](https://pyodide.org/en/stable/usage/webworker.html).

Keep loader, WASM, standard library, package index, and package assets from the same selected release. Bundle the required files for offline use; a CDN URL or a warm browser cache does not prove offline installation. [Deployment options](https://pyodide.org/en/stable/usage/downloading-and-deploying.html).

**Packaged asset loading is an unresolved TinyJS integration test.** TinyJS normally loads frontend files using `file://`. Test worker creation, module imports, WASM/package fetches, origin rules, and content security policy in the actual packaged webview on each target. A successful Vite/HTTP preview does not prove this loading path. Do not silently introduce a localhost server to solve asset loading when no ports is a requirement; establish a compatible loading strategy first.

Convert Python/JS values deliberately and release any created PyProxy objects when finished. Transfer suitable ArrayBuffers between UI and worker for larger numerical inputs; this can avoid message copies but does not make every Python conversion zero-copy. Browser memory, network/origin policies, available packages, and Python OS functionality differ from native CPython. Benchmark actual jobs and test cancellation; a worker can be terminated/recreated if cooperative interruption is unavailable. [Pyodide compatibility](https://pyodide.org/en/stable/usage/wasm-constraints.html), [type conversions](https://pyodide.org/en/stable/usage/type-conversions.html).

This design could share computation code with Capacitor/Tauri mobile frontends. It is not mobile support for TinyJS itself, and phone memory/lifecycle behavior still needs validation. A native Python mobile integration is a separate option requiring embedded-runtime and native-package work; CPython's iOS documentation describes that platform-specific approach. [Python on iOS](https://docs.python.org/3/using/ios.html).

## Data and expression boundaries

Expose bounded operations such as linear solving, polynomial differentiation, and statistical summaries. Validate shapes, dtypes, finite values, allowed symbols, and workload size. Do not offer arbitrary `exec`, shell commands, imports, or host paths as the calculator API.

For symbolic input, prefer a constrained expression tree or coefficient representation converted into SymPy objects by application code. SymPy's `parse_expr` uses Python evaluation; `evaluate=False` controls mathematical simplification and is not a security sandbox. A subprocess also retains the privileges of the app unless separately restricted. [SymPy parsing semantics](https://docs.sympy.org/latest/modules/parsing.html).

Return small NumPy arrays as lists with explicit shape/dtype where needed; normalize NumPy scalars. Define representations for complex numbers, non-finite floats, and integers beyond JavaScript's safe range. Return symbolic results as text/LaTeX or a defined structured form rather than Python object representations. Use strict JSON encoding that rejects unhandled NaN/Infinity. For large local arrays, consider app-controlled binary files and small result handles instead of enormous JSON messages; NumPy `.npy` data need a compatible reader and `allow_pickle=False` when loading untrusted data. [NumPy load](https://numpy.org/doc/stable/reference/generated/numpy.load.html).

## Validation before claiming support

- Prove imports using the exact interpreter/runtime and packaged assets; record Python, NumPy, SymPy, OS, architecture, and webview versions.
- Check a known symbolic result, such as the derivative of `x**3 + 2*x` being `3*x**2 + 2`, and a numerical solve such as the contract above, using a justified numerical tolerance.
- Check invalid dimensions, singular matrices, malformed expressions, unsupported operations, output encoding/precision, timeout/cancellation, and responsiveness during work.
- For a native helper, test Unicode/spaced paths, clean exit/crash recovery, missing helper/runtime errors, and installation on a clean target machine. Test multiple stdin requests separately before enabling persistence.
- For Pyodide, test a cold packaged offline launch with no cached CDN assets, worker/package loading, representative memory use, app background/resume, and device-specific behavior.

Report the verified execution model explicitly. Passing a native Windows Python job does not validate Pyodide, mobile execution, or equivalent numerical performance across platforms.

## Current packaging and platform implications

The backend now uses txiki.js 26.11.0; it still supplies no Python or Node/NumPy compatibility. Matching `tjs.d.ts` improves checking and does not install a scientific runtime. Windows ARM64 requires matching Python/helper/native-library builds and its own validation; do not reuse an x64 payload while claiming native ARM64 support. Put Python licence/install notes in `extras/`, executable helpers in `executables/`, and application-loaded scripts/data in `resources/`. No Python dependencies were installed by this update.
