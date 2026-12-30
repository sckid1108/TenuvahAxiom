// Backend: validates requests and talks to one persistent Python worker (JSON lines over stdin/stdout).
// The worker starts with the app and exits on stdin EOF when the app shuts down.

import { dlopen, types } from 'tjs:ffi';
import { icoFromPng, setWindowIcon } from './winicon.js';

const BOOT_AT = Date.now(); // the backend's start, for the self-test's startup timings
const enc = new TextEncoder();
const dec = new TextDecoder();
const OPS = new Set(['evaluate', 'checkVar', 'checkVars', 'graph', 'symbolic', 'convert', 'constants', 'physics', 'xlsx']);
const DATA_FILES = new Set(['variables', 'memory', 'history']);
const TIMEOUT_MS = 30000;
// TinyJS 0.58: app.paths() / app.info() are async, and the generated entry doesn't await init(). init() reads
// them once into `boot`; every API handler waits for that first (see the wrapper after `api`).
// resources = app/resources under `tinyjs dev`, <exe folder>/resources in the portable ZIP.
// Python: TENUVAH_PYTHON if set, else the bundled runtime (resources/runtime, ZIP/tar.gz only), else the dev venv.
// Windows and Linux (dev\linux\build-linux.sh): txiki has no tjs.platform; TinyJS's bridge.js tests OS the same way.
const IS_WIN = tjs.env.OS === 'Windows_NT';
const IS_LINUX = !IS_WIN && /linux/i.test(globalThis.navigator?.platform ?? ''); // as bridge.js decides; else macOS
const nativePath = (p) => (IS_WIN ? p.replace(/\//g, '\\') : p); // for the shell (Explorer wants backslashes)
const boot = { paths: null, info: null };
let booted = null;
const DEV_DIR = tjs.env.TENUVAH_DEV || tjs.cwd + '/../dev'; // self-test/gallery output only
let python = null;
let currentIcon = null; // the skin's PNG last set with app.icon (the manual window gets it too: manualIcon)
async function pythonPath() {
  if (python) return python;
  await booted;
  const bundled = boot.paths.resources + (IS_WIN ? '/runtime/python.exe' : '/runtime/bin/python3');
  const venv = boot.paths.resources + (IS_WIN ? '/../../dev/venv/Scripts/python.exe' : '/../../dev/venv/bin/python3');
  python = tjs.env.TENUVAH_PYTHON || (await tjs.stat(bundled).then(() => bundled, () => venv));
  // the packages ship the helper compiled only (calc_helper.pyc beside its siblings); dev runs the source
  const source = boot.paths.resources + '/python/calc_helper.py';
  helper = await tjs.stat(source).then(() => source, () => source + 'c');
  return python;
}
let helper = null;
const SELF_TEST = ['1', 'gallery'].includes(tjs.env.TENUVAH_SELFTEST);
if (SELF_TEST) OPS.add('sleep'); // a calculation that takes a while, for the Stop button test (the helper allows it only under self-test too)
const GALLERY = tjs.env.TENUVAH_SELFTEST === 'gallery';
let worker = null;
let seq = 0;
let stopCount = 0; // Stop presses (stopCompute); a request that sees it change before reaching the worker is cancelled
const manual = { section: null, shown: { shown: null, sections: 0, splitter: false } }; // the user manual window's state

// Crash logs: the calculations recently sent to Python, saved when one kills the worker or times out, so the
// crash can be reproduced. One text file per crash in <data>/crash-logs (Help → Crash logs opens the folder).
// ponytail: worker deaths and timeouts only; ordinary helper errors are answers, not crashes. No pruning.
const RECENT_MAX = 20;
const recent = []; // [{ at, request }], oldest first
const crashDir = () => dataDir() + '/crash-logs';
async function writeCrashLog(w, reason, crashed) {
  const json = (r) => { const s = JSON.stringify(r); return s.length > 4000 ? s.slice(0, 4000) + '…' : s; };
  const now = new Date();
  const text = ['Tenuvah Axiom crash log', 'Time: ' + now.toISOString(), 'Reason: ' + reason,
    'Versions: ' + JSON.stringify({ App: boot.info.version, TinyJS: boot.info.tinyjs, ...(w.versions ?? {}) }), '',
    'Crashed on (resend these to reproduce):', ...crashed.map((r) => '  ' + json(r)), '',
    `Steps before it, oldest first (last ${RECENT_MAX} calculations):`,
    ...recent.map((s, i) => `  ${i + 1}. ${s.at}  ${json(s.request)}`), '',
    'Python stderr (tail):', w.stderr.trim() || '(empty)', ''].join('\r\n');
  const path = crashDir() + '/crash-' + now.toISOString().replace(/[:.]/g, '-') + '.txt';
  try {
    await tjs.makeDir(crashDir(), { recursive: true });
    await tjs.writeFile(path, enc.encode(text));
    return path;
  } catch (e) {
    console.log('crash log not written:', e?.message ?? e);
    return null;
  }
}
// TinyJS 0.87: a built app that didn't close properly last time (crash, force quit) is reported once at the next
// start. Save it as a crash log with the end of that run's app.log. Other errors already reach app.log.
export async function onError(err) {
  if (err?.source !== 'last-run') return;
  await booted;
  const { version, started, log } = err.lastRun ?? {};
  const now = new Date();
  const text = ['Tenuvah Axiom crash log', 'Time: ' + now.toISOString(), 'Reason: ' + err.message,
    'Last run: version ' + version + ', started ' + (started ? new Date(started).toISOString() : '?'),
    'Versions now: ' + JSON.stringify({ App: boot.info.version, TinyJS: boot.info.tinyjs }), '',
    'End of the last run\'s app.log:', (log ?? '').trim() || '(empty)', ''].join('\r\n');
  try {
    await tjs.makeDir(crashDir(), { recursive: true });
    await tjs.writeFile(crashDir() + '/crash-' + now.toISOString().replace(/[:.]/g, '-') + '-last-run.txt', enc.encode(text));
  } catch (e) { console.log('crash log not written:', e?.message ?? e); }
}
// Linux throws ESRCH for a process that has already exited (Windows doesn't); an uncaught throw in a timer ends the backend.
const kill = (child) => { try { child?.kill(); } catch { /* already gone */ } };
const withLog = (error, path) => error + (path ? '. A crash log was saved (Help → Crash logs).' : '');

async function eachLine(stream, fn) {
  const reader = stream.getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) fn(line);
    }
  }
}

// A worker that never says it's ready (a hung import, a stuck antivirus scan of the bundled runtime) is given up
// on, so calculations fail with a clear error instead of waiting forever; the next one starts a fresh worker.
// Cold starts took ~10 s before SciPy loaded lazily; this leaves plenty of room.
const START_TIMEOUT_MS = 90000;
function startWorker(app, startTimeout = START_TIMEOUT_MS) {
  const w = { child: null, writer: null, pending: new Map(), requests: new Map(), stderr: '', versions: null };
  let onReady;
  w.ready = new Promise((resolve, reject) => { onReady = { resolve, reject }; });
  const giveUp = setTimeout(() => {
    w.gaveUp = true; // a spawn still on its way is killed as soon as it happens (spawnWorker)
    onReady.reject(new Error("The math engine (Python) didn't start in time; the next calculation tries again"));
    if (worker === w) worker = null;
    kill(w.child);
  }, startTimeout);
  w.ready.catch(() => {}).finally(() => clearTimeout(giveUp));
  // Spawned once the Python path is known (a file check); callers only use child/writer after `await w.ready`.
  pythonPath().then((exe) => spawnWorker(app, w, exe, onReady)).catch((e) => {
    onReady.reject(new Error('Could not start Python: ' + (e?.message ?? e)));
    if (worker === w) worker = null;
  });
  return w;
}

// Requests go over the worker's stdin through one writer held for its life. (txiki 26.6.0 on Linux stalled after the
// first stdin write, so the Linux builds up to 0.1.4 used a named pipe there; txiki 26.11.0 fixed it: dev/linux/stdin-probe.js.)
function spawnWorker(app, w, exe, onReady) {
  const child = app.spawnHidden([exe, '-I', '-X', 'utf8', '-u', helper, '--serve'], // -I: isolated (ignores PYTHON* variables and the user's site-packages)
    { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
  w.child = child;
  if (w.gaveUp) { kill(child); return; }
  w.writer = child.stdin.getWriter();
  eachLine(child.stderr, (line) => { w.stderr = (w.stderr + line + '\n').slice(-2000); }).catch(() => {});
  eachLine(child.stdout, (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.ready) { w.versions = msg.versions; onReady.resolve(); return; }
    const done = w.pending.get(msg.id);
    if (done) { w.pending.delete(msg.id); done(msg); armTimeout(w); } // the next request in line is running now
  }).catch(() => {}).finally(async () => {
    // stdout closed: the worker exited or was killed. Fail what's in flight; next call restarts it.
    if (worker === w) worker = null;
    let error = w.stopped ? 'Stopped' : 'Python worker stopped' + (w.stderr ? ': ' + w.stderr.trim().split('\n').pop() : '');
    clearTimeout(w.timer);
    onReady.reject(new Error(error));
    // a calculation crashed it (a timeout has already written its own log: the requests behind it only need the error)
    if (w.pending.size && !w.stopped && !w.timedOut) error = withLog(error, await writeCrashLog(w, error, [...w.requests.values()]));
    for (const done of w.pending.values()) done({ ok: false, error });
    w.pending.clear();
  });
}

// Self-test runs get their own folder so they never touch the user's variables/history.
const dataDir = () => boot.paths.data + (SELF_TEST ? '/selftest' : '');
const dataPath = (name) => dataDir() + '/' + name + '.json';
const writeChains = {};
const locked = new Set(); // data files that couldn't be read at start: never overwritten this session (loadData)

// Write tmp then rename, so a crash mid-write never leaves a truncated file. One write per file at a
// time (overlapping renames fail on Windows); retry briefly when Defender/indexer holds the target.
function writeJsonAtomic(name, text) {
  const run = async () => {
    await tjs.makeDir(dataDir(), { recursive: true });
    const path = dataPath(name), tmp = path + '.tmp';
    await tjs.writeFile(tmp, enc.encode(text));
    for (let attempt = 0; ; attempt++) {
      try { await tjs.rename(tmp, path); return true; } catch (e) {
        if (attempt >= 5) throw e;
        await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
      }
    }
  };
  writeChains[name] = (writeChains[name] ?? Promise.resolve()).then(run, run);
  return writeChains[name];
}

// Window frame: restored at startup, saved when it changes. Maximized windows keep their last
// normal frame so un-maximizing after a restart lands where the user left it.
let maximized = false;
const validFrame = (f) => f && [f.x, f.y, f.width, f.height].every(Number.isFinite) && f.width >= 200 && f.height >= 200;
async function restoreWindow(app) {
  const main = app.window('main');
  const saved = await app.store.get('window');
  if (validFrame(saved)) {
    main.setSize(Math.max(saved.width, 640), Math.max(saved.height, 480));
    main.setPosition(saved.x, saved.y);
    main.ensureOnScreen(); // a monitor may have been unplugged since (setPosition doesn't rescue: dev\native-check.ps1 -At '-9000,140')
    if (saved.maximized) main.zoom();
  }
  const last = { window: JSON.stringify(saved), miniWindow: JSON.stringify(await app.store.get('miniWindow')) };
  setInterval(async () => {
    const s = await main.getState().catch(() => null);
    // A closing window can report a hidden or zero-size frame; saving it would reopen the app at 0,0, minimum size.
    if (!s || s.minimized || s.fullscreen || switching || s.visible === false || !(s.width >= 200 && s.height >= 200)) return;
    // A frame as big as the screen is a maximize whose event (onWindowState) hasn't arrived yet: saving it would
    // become the "normal" frame (seen in the packaged native check). getState() doesn't report maximized itself.
    if (!maximized && s.screen && s.outer.width >= s.screen.width && s.outer.height >= s.screen.height * 0.9) return;
    const key = mini ? 'miniWindow' : 'window'; // mini mode keeps its own frame
    const prev = JSON.parse(last[key] ?? 'null');
    const frame = maximized && prev ? prev : { x: s.x, y: s.y, width: s.width, height: s.height };
    const next = JSON.stringify(mini ? frame : { ...frame, maximized });
    if (next !== last[key]) { last[key] = next; app.store.set(key, JSON.parse(next)); }
    // The manual window's frame, while it's open (same rules: skip hidden, minimized or half-closed frames).
    if (!(await app.windows()).includes('manual')) return;
    const m = await app.window('manual').getState().catch(() => null);
    if (!m || m.minimized || m.visible === false || !validFrame(m)) return;
    const mf = JSON.stringify({ x: m.x, y: m.y, width: m.width, height: m.height });
    if (mf !== last.manual) { last.manual = mf; rememberManual(app, JSON.parse(mf)); }
  }, 1000);
}

// The user manual window (user request 2026-10-20): its frame and last section are remembered in store
// 'manualWindow' {x, y, width, height, section, open}; a manual still open when the app closed reopens at the next
// start. Self-tests use the default frame and remember nothing (like the main window).
const MANUAL_DEFAULT = { width: 980, height: 760 };
const rememberManual = async (app, patch) => {
  if (!SELF_TEST) await app.store.set('manualWindow', { ...(await app.store.get('manualWindow')), ...patch });
};
async function openManualWindow(app) {
  const saved = SELF_TEST ? null : await app.store.get('manualWindow');
  const f = validFrame(saved) ? saved : MANUAL_DEFAULT;
  if (manual.section == null && saved?.section) manual.section = saved.section; // reopen where the reader was
  // No menu bar: its items act on the calculator window (the page sets the full title from BRAND).
  app.win.open('manual', { page: 'manual.html', title: 'User manual', size: `${f.width}x${f.height}`, minSize: '480x360',
    ...(validFrame(saved) ? { x: f.x, y: f.y } : {}), chrome: { menu: false } });
  if (validFrame(saved)) app.window('manual').ensureOnScreen(); // a monitor may have been unplugged since
  await rememberManual(app, { open: true });
}

// The skin's icon on the manual window: the PNG wrapped as an .ico in the cache folder (made once per skin).
async function manualIcon() {
  if (!IS_WIN || !currentIcon || !manual.title) return; // Linux: app.icon covers every window (X11)
  const ico = boot.paths.cache + '/' + currentIcon.split('/').pop().replace(/\.png$/, '.ico');
  try {
    await tjs.writeFile(ico, icoFromPng(await tjs.readFile(currentIcon))); // every time: a cached copy would outlive a redrawn icon
    setWindowIcon(manual.title, nativePath(ico));
  } catch (e) {
    console.log('manual window icon not set:', e?.message ?? e); // cosmetic: the window still works
  }
}

// Mini mode (Microsoft Calculator's "Keep on top"): compact, always on top, no menu bar, its own frame.
// Not restored at startup: the app always opens in full view.
let mini = false, switching = false, fullFrame = null, miniQueue = Promise.resolve();
const MINI_DEFAULT = { width: 340, height: 540 };
// Linux: GTK re-lays the window out after a menu bar change and drops a resize made in the same moment
// (dev/linux/window-probe), so the frame is set once the change has settled.
const chromeSettled = () => new Promise((r) => setTimeout(r, IS_WIN ? 0 : 300));
async function setMini(on, app) {
  if (on === mini) return;
  const main = app.window('main');
  switching = true; // the frame poll must not save a half-switched frame under the wrong key
  try {
    const s = await main.getState();
    if (on) {
      // maximized: s is the screen-sized frame; the frame to come back to is the saved normal one, then maximize
      const normal = maximized ? await app.store.get('window') : null;
      fullFrame = validFrame(normal) ? { ...normal, maximized: true } : { x: s.x, y: s.y, width: s.width, height: s.height, maximized };
      if (maximized) main.restore();
      const saved = SELF_TEST ? null : await app.store.get('miniWindow');
      const f = validFrame(saved) ? saved : { ...MINI_DEFAULT, x: s.x + s.width - MINI_DEFAULT.width - 24, y: s.y + 24 };
      main.setChrome({ menu: false });
      await chromeSettled();
      main.setSize(f.width, f.height);
      main.setPosition(f.x, f.y);
      main.ensureOnScreen();
      main.setAlwaysOnTop(true); // last: set before the move, Windows sometimes lost it (self-test, about 1 run in 3)
    } else {
      main.setAlwaysOnTop(false);
      main.setChrome({ menu: true });
      await chromeSettled();
      const f = fullFrame ?? await app.store.get('window');
      if (f) { main.setSize(f.width, f.height); main.setPosition(f.x, f.y); if (f.maximized) main.zoom(); }
    }
    mini = on;
  } finally {
    setTimeout(() => { switching = false; }, 1500);
  }
}

// Linux: the WebKitGTK version the launcher renders with, read from the library itself (once).
let webkit;
function webkitVersion() {
  try {
    const parts = ['major', 'minor', 'micro'];
    webkit ??= ((lib) => { try { return parts.map((k) => lib.symbols[k]()).join('.'); } finally { lib.close(); } })(
      dlopen('libwebkit2gtk-4.1.so.0', Object.fromEntries(parts.map((k) => [k, { name: `webkit_get_${k}_version`, returns: types.uint }]))));
  } catch (e) {
    webkit ??= 'unknown';
  }
  return webkit;
}

const live = (app) => (worker ??= startWorker(app)); // the running worker, or a fresh one

// Python answers one request at a time, in order, so the 30 s limit belongs to the request at the head of the line.
// (It used to run from the moment each request was sent: a short one queued behind a slow one was killed and blamed.)
// ponytail: a stuck job kills the whole worker (Python can't be interrupted mid-call); it restarts on next use.
function armTimeout(w) {
  clearTimeout(w.timer);
  const id = w.pending.keys().next().value;
  if (id === undefined) return;
  w.timer = setTimeout(async () => {
    const done = w.pending.get(id), request = w.requests.get(id);
    w.pending.delete(id);
    w.timedOut = true;
    if (worker === w) worker = null; // the next calculation starts a fresh worker, not this dying one
    kill(w.child);
    const error = 'Timed out after ' + TIMEOUT_MS / 1000 + ' s; worker restarted';
    done?.({ ok: false, error: withLog(error, await writeCrashLog(w, error, [request])) });
  }, TIMEOUT_MS);
}

async function compute(request, app) {
  const w = live(app), stops = stopCount;
  await w.ready;
  if (stopCount !== stops) throw new Error('Stopped'); // Stop pressed while this request waited for the worker
  const id = 'job-' + (++seq);
  const reply = new Promise((resolve) => w.pending.set(id, resolve));
  w.requests.set(id, request);
  recent.push({ at: new Date().toISOString(), request });
  if (recent.length > RECENT_MAX) recent.shift();
  if (w.pending.size === 1) armTimeout(w); // nothing ahead of it: it starts now
  try {
    await w.writer.write(enc.encode(JSON.stringify({ ...request, id }) + '\n'));
    const res = await reply;
    if (!res.ok) throw new Error(res.error);
    return res.result;
  } finally {
    if (w.pending.delete(id)) armTimeout(w); // the write failed: it never reached Python
    w.requests.delete(id);
  }
}

export const api = {
  // Shapes only; the helper validates meaning (syntax, names, formats) and owns the error wording.
  compute(params, app) {
    if (!params || !OPS.has(params.op)) throw new Error('Unknown operation');
    const str = (v, max) => typeof v === 'string' && v.length <= max;
    if (params.op === 'graph') {
      const items = params.items ?? [], sliders = params.sliders ?? [];
      if (!Array.isArray(items) || items.length > 30 || !items.every((it) => it && str(it.text ?? '', 500))) throw new Error('Invalid input');
      if (!Array.isArray(sliders) || sliders.length > 50 || !sliders.every((s) => s && str(s.name, 32) && Number.isFinite(s.value) && str(s.unit ?? '', 64))) throw new Error('Invalid input');
    } else if (params.op !== 'checkVar' && params.op !== 'checkVars' && !str(params.expr, params.op === 'symbolic' ? 8000 : 500)) throw new Error('Invalid input'); // 8000: a 16 × 16 matrix
    if (params.ics != null && !str(params.ics, 500)) throw new Error('Invalid input');
    if (params.T != null && !str(params.T, 8000)) throw new Error('Invalid input');
    if (params.k != null && !str(params.k, 8)) throw new Error('Invalid input');
    for (const k of ['action', 'category', 'from', 'unknown', 'unit', 'coords', 'var', 'dir', 'order']) if (params[k] != null && !str(String(params[k]), 64)) throw new Error('Invalid input');
    for (const k of ['a', 'b', 'point', 't0', 't1']) if (params[k] != null && !str(String(params[k]), 500)) throw new Error('Invalid input'); // parsed as expressions
    if (params.op === 'xlsx') {
      const sheets = params.sheets;
      if (!Array.isArray(sheets) || sheets.length > 10 || !sheets.every((s) => s && str(s.name, 64) && Array.isArray(s.rows) && s.rows.length <= 20000
        && s.rows.every((r) => Array.isArray(r) && r.length <= 20 && r.every((c) => str(c, 10000)))
        && (s.text_columns == null || (Array.isArray(s.text_columns) && s.text_columns.length <= 20 && s.text_columns.every(Number.isInteger))))) throw new Error('Invalid export data');
    }
    if (params.values != null) {
      const e = params.values;
      if (typeof e !== 'object' || Array.isArray(e) || Object.keys(e).length > 40
        || !Object.entries(e).every(([k, v]) => k.length <= 32 && str(v, 200))) throw new Error('Invalid input');
    }
    if (params.op === 'checkVar' && !(str(params.name, 32) && str(params.value, 500))) throw new Error('Invalid input');
    // ans: as long as a result the worker can produce (integers stop at a million digits; review 2026-12-02 #01).
    // The page sends it only when the request or a variable refers to it.
    if (params.ans != null && !str(params.ans, 1_100_000)) throw new Error('Invalid input');
    const vars = params.vars ?? [];
    if (!Array.isArray(vars) || vars.length > 500 || !vars.every((v) => v && str(v.name, 32) && str(v.value, 500))) {
      throw new Error('Invalid variables');
    }
    return compute(params, app);
  },

  // The Stop button: kill the worker mid-calculation (Python can't be interrupted); in-flight calls fail with
  // 'Stopped', no crash log, and the next call starts a fresh worker.
  // ponytail: also cancels any other in-flight request (a graph redraw re-requests on its own).
  stopCompute() {
    stopCount++; // also cancels a request still waiting for the worker to be ready
    const w = worker;
    if (!w?.pending.size) return;
    w.stopped = true;
    worker = null;
    kill(w.child);
  },

  // Variables / memory / history: one JSON file each in the app data dir. A missing file is an empty list (a new
  // profile). Anything else that goes wrong must not let the next save replace the user's file (review 2026-12-02 #15):
  // unreadable contents are kept beside it (<name>.unreadable-<time>.json) before the list starts empty; a file that
  // couldn't be read at all is locked against saving for this session. `problems` tells the page which and why.
  async loadData() {
    const out = { problems: {} };
    for (const name of DATA_FILES) {
      out[name] = [];
      let bytes;
      try { bytes = await tjs.readFile(dataPath(name)); } catch (e) {
        if (/ENOENT|no such file|not found/i.test(`${e?.code ?? ''} ${e?.message ?? e}`)) continue; // a new profile
        locked.add(name);
        out.problems[name] = `Your saved ${name} couldn't be read (${e?.message ?? e}); changes won't be saved until the app restarts, so the file stays as it is.`;
        continue;
      }
      try {
        const v = JSON.parse(dec.decode(bytes));
        if (!Array.isArray(v)) throw new Error('not a list');
        out[name] = v;
      } catch {
        const kept = dataPath(name).replace(/\.json$/, `.unreadable-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
        try {
          await tjs.writeFile(kept, bytes);
          out.problems[name] = `Your saved ${name} file was damaged, so it starts empty. The old file was kept as ${kept.split('/').pop()}.`;
        } catch (e) {
          locked.add(name);
          out.problems[name] = `Your saved ${name} file is damaged and couldn't be backed up (${e?.message ?? e}); changes won't be saved, so it stays as it is.`;
        }
      }
    }
    return out;
  },

  saveData({ name, data } = {}) {
    if (!DATA_FILES.has(name) || !Array.isArray(data)) throw new Error('Invalid data');
    if (locked.has(name)) throw new Error(`Not saved: your ${name} file couldn't be read when the app started, so it isn't overwritten`);
    const text = JSON.stringify(data, null, 1);
    if (text.length > 2_000_000) throw new Error('Too much data to save');
    return writeJsonAtomic(name, text);
  },

  async versions(_params, app) {
    const w = live(app);
    await w.ready;
    return {
      App: boot.info.version, // the frontend labels this with BRAND.product
      TinyJS: boot.info.tinyjs,
      'txiki.js': tjs.version,
      QuickJS: tjs.engine.versions.quickjs,
      libuv: tjs.engine.versions.uv,
      ...(IS_LINUX ? { WebKitGTK: webkitVersion() } : {}), // the page's user agent names a frozen WebKit version
      ...w.versions,
    };
  },

  // Swap the title-bar/taskbar icon to the skin's PNG.
  async skinIcon({ skin } = {}, app) {
    if (typeof skin !== 'string' || !/^[a-z]{1,20}$/.test(skin)) throw new Error('Invalid skin');
    const path = boot.paths.resources + '/icons/' + skin + '.png';
    await tjs.stat(path);
    app.icon(path);
    currentIcon = path;
    if (manual.shown.sections) await manualIcon(); // the manual window is open: it follows the skin too
    return true;
  },

  async config() {
    if (!SELF_TEST) return { selfTest: false, gallery: false };
    const exportDir = dataDir() + '/export';
    await tjs.makeDir(exportDir, { recursive: true });
    return { selfTest: true, gallery: GALLERY, exportDir, bootAt: BOOT_AT };
  },

  // Export (File menu): the page builds the content; the path comes from the save dialog.
  // Markdown arrives as text, Excel as base64 (built by the Python helper). PDF is tiny.win.printToPDF.
  async writeExport({ path, text, b64 } = {}) {
    if (typeof path !== 'string' || path.length > 1000 || !(IS_WIN ? /^[A-Za-z]:[\\/]/ : /^\//).test(path)) throw new Error('Invalid export path');
    let bytes;
    if (/\.md$/i.test(path) && typeof text === 'string' && text.length <= 20_000_000) bytes = enc.encode(text);
    else if (/\.xlsx$/i.test(path) && typeof b64 === 'string' && b64.length <= 30_000_000) bytes = Uint8Array.fromBase64(b64);
    else throw new Error('Invalid export');
    await tjs.writeFile(path, bytes);
    return true;
  },

  setMini({ on } = {}, app) {
    // One switch at a time: a call that arrives mid-resize waits for the previous one.
    const run = () => setMini(!!on, app);
    return (miniQueue = miniQueue.then(run, run));
  },

  // Self-test only: read back an exported file (size, first bytes, text for Markdown).
  async readExport({ path } = {}) {
    if (!SELF_TEST || typeof path !== 'string' || !path.startsWith(dataDir() + '/export/')) throw new Error('Not available');
    const bytes = await tjs.readFile(path);
    return { size: bytes.length, head: dec.decode(bytes.slice(0, 8)), text: /\.md$/.test(path) ? dec.decode(bytes) : null };
  },

  // Gallery mode only: this window's page into dev/screenshots/skins/<name>.png (TinyJS 0.85 snapshot: the page
  // without title bar, also while the window is covered, so a gallery run no longer needs it in front).
  async galleryShot({ name } = {}, app) {
    if (!GALLERY || typeof name !== 'string' || !/^[a-z0-9-]{1,40}$/.test(name)) throw new Error('Not available');
    const dir = DEV_DIR + '/screenshots/skins';
    await tjs.makeDir(dir, { recursive: true });
    await app.window('main').snapshot(nativePath(dir + '/' + name + '.png'));
    return true;
  },

  // Self-test only: simulate a worker crash so the restart path gets exercised. With `during`, the worker dies
  // while that request is in flight, as a crashing calculation would: returns its error and the crash log.
  async killWorker({ during } = {}, app) {
    if (!SELF_TEST) throw new Error('Not available');
    if (during) {
      const w = live(app);
      const failed = compute(during, app).then(() => null, (e) => e.message);
      while (!w.pending.size) await new Promise((r) => setTimeout(r, 1));
      kill(w.child);
      const error = await failed;
      const path = /crash log was saved/.test(error ?? '') ? (await tjs.readDir(crashDir()).then(async (it) => {
        const names = []; for await (const e of it) names.push(e.name); return names.sort().pop();
      })) : null;
      return { error, log: path ? dec.decode(await tjs.readFile(crashDir() + '/' + path)) : null };
    }
    const w = worker;
    worker = null;
    kill(w?.child);
    await w?.child?.wait();
    return true;
  },

  // Help → Crash logs: open the folder (created on first use so the user sees where logs go).
  async openCrashLogs(_params, app) {
    await tjs.makeDir(crashDir(), { recursive: true });
    await app.shell.open(nativePath(crashDir()));
    return true;
  },

  // The user manual's own window (manual.html): opened, or brought forward and scrolled, at a section.
  async openManual({ section } = {}, app) {
    if (section != null && !(typeof section === 'string' && /^[a-z0-9-]{1,40}$/.test(section))) throw new Error('Invalid section');
    manual.section = section ?? null;
    if ((await app.windows()).includes('manual')) {
      app.window('manual').push('manual-show', { section: manual.section });
      app.window('manual').show();
    } else await openManualWindow(app);
    return true;
  },
  manualStart: () => manual.section, // the section a newly opened manual window starts at
  // Try it in the manual window: the calculator window fills the example (manual.js) and comes to the front.
  manualTry({ index } = {}, app) {
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid input');
    app.window('main').push('manual-try', { index });
    app.window('main').show();
    return true;
  },
  async manualShown({ section, sections, splitter, title } = {}, app) {
    // The window has drawn and named itself: give it the skin's icon (winicon.js; app.icon reaches the main window only).
    const first = !manual.shown.sections;
    manual.shown = { shown: section ?? null, sections, splitter: !!splitter };
    if (first && typeof title === 'string') { manual.title = title; await manualIcon(); }
    if (section) await rememberManual(app, { section });
    return true;
  },
  // Self-test only: what the manual window last reported.
  manualInfo() {
    if (!SELF_TEST) throw new Error('Not available');
    return manual.shown;
  },

  // Self-test only: loadData/saveData against a damaged memory file ('damaged': bad JSON) or one that can't be read
  // ('unreadable': a folder in its place). Puts the real file back and unlocks it afterwards.
  async dataProbe({ kind } = {}) {
    if (!SELF_TEST || !['damaged', 'unreadable'].includes(kind)) throw new Error('Not available');
    const path = dataPath('memory'), orig = await tjs.readFile(path).catch(() => null);
    const keptFiles = async () => { const names = []; for await (const e of await tjs.readDir(dataDir())) if (/^memory\.unreadable-/.test(e.name)) names.push(e.name); return names; };
    try {
      await tjs.remove(path).catch(() => {});
      if (kind === 'damaged') await tjs.writeFile(path, enc.encode('[{"value": "1", "disp'));
      else await tjs.makeDir(path);
      const r = await api.loadData();
      const kept = await keptFiles();
      const keptText = kept.length ? dec.decode(await tjs.readFile(dataDir() + '/' + kept[0])) : null;
      const refused = await api.saveData({ name: 'memory', data: [] }).then(() => false, () => true);
      return { problem: r.problems.memory ?? null, loaded: r.memory, keptText, refused };
    } finally {
      await tjs.remove(path, { recursive: true }).catch(() => {});
      for (const n of await keptFiles()) await tjs.remove(dataDir() + '/' + n).catch(() => {});
      locked.delete('memory');
      if (orig) await tjs.writeFile(path, orig);
    }
  },

  // Self-test only: a worker given 1 ms to start fails with the start-timeout error (it's killed; the app's own worker is untouched).
  async startTimeoutCheck(_params, app) {
    if (!SELF_TEST) throw new Error('Not available');
    return startWorker(app, 1).ready.then(() => 'ready', (e) => e.message);
  },

  // Self-test only: the menu bar as defined (the page can't read the native menu).
  menuItems() {
    if (!SELF_TEST) throw new Error('Not available');
    return MENU;
  },

  // The loading splash waits for this: resolves once the Python worker has imported its libraries.
  async workerReady(_params, app) {
    await live(app).ready;
    return true;
  },

  // Self-test sink: write results where dev/run.ps1 can read them, then quit.
  async reportSelfTest(results, app) {
    if (!SELF_TEST) throw new Error('Not available');
    await tjs.writeFile(DEV_DIR + '/ui-test-results.json', enc.encode(JSON.stringify(results, null, 2)));
    setTimeout(() => app.quit(), 1500); // leaves time for dev/snap.ps1
    return true;
  },
};
// Every handler waits for init()'s boot (paths, info): TinyJS 0.58 doesn't await init() before serving calls.
let pageCallAt = 0; // last call from any page: proof a page is alive after a crash recovery (onNavigate)
for (const [name, fn] of Object.entries(api)) api[name] = async (...args) => { pageCallAt = Date.now(); await booted; return fn(...args); };

// Tools lists the hamburger's modes (same order, names and Alt keys as shell.js MODES; the self-test compares them).
const MODE_MENU = [['standard', 'Standard'], ['scientific', 'Scientific'], ['graphing', 'Graphing'], ['programmer', 'Programmer'],
  ['date', 'Date calculation'], ['symbolic', 'Symbolic solver'], ['physics', 'Physics'], ['constants', 'Constants'], ['conversion', 'Conversion']];
const MENU = [
  { title: 'File', items: [
    { id: 'export-pdf', label: 'Export history as PDF…' },
    { id: 'export-md', label: 'Export history as Markdown…' },
    { id: 'export-xlsx', label: 'Export history as Excel…' },
  ] },
  { title: 'View', items: [{ id: 'mini', label: 'Keep on top (mini)' }, { separator: true }, { id: 'settings', label: 'Settings…', key: ',' }] },
  { title: 'Tools', items: MODE_MENU.map(([id, name], i) => ({ id: 'mode-' + id, label: `${name} (Alt+${i + 1})` })) },
  { title: 'Help', items: [{ id: 'help-manual', label: 'User manual (F1)' }, { id: 'help-crashlogs', label: 'Crash logs' }, { separator: true },
    { id: 'help-coffee', label: 'Buy me a coffee ☕' }, { id: 'help-about', label: 'About' }] },
];

export function init(app) {
  booted = Promise.all([app.paths(), app.info()]).then(([paths, info]) => { boot.paths = paths; boot.info = info; });
  worker = startWorker(app); // warm up imports while the UI loads
  // The menu bar must exist BEFORE the frame is restored: adding it later shrinks the content by its
  // height, and a window restored maximized would keep that shorter frame as its normal size.
  // Clicks reach the page as tiny.menu.on events (handled in app.js).
  app.menu.set(MENU);
  // Self-tests need the default 1280x720 window, so they neither restore nor save the frame.
  if (!SELF_TEST) {
    restoreWindow(app).catch((e) => console.log('window restore failed:', e?.message ?? e));
    app.store.get('manualWindow').then((m) => m?.open && openManualWindow(app)).catch((e) => console.log('manual reopen failed:', e?.message ?? e));
  }
}

// The page's WebView2/WebKit process died: a crash, or an Evergreen WebView2 update replacing the runtime under us.
// TinyJS (0.83+) reports only the page's own process dying as 'crash' and closes WebView2 on quit; its launcher owns
// the controller, so creation retries are TinyJS's to do. A dead renderer: load the page again. A dead browser
// process (every window gets 'crash'; WebView2 left the window black in testing): no page answers, so the packaged app relaunches
// itself the way TinyJS's updater does. One attempt per 30 s, so a page that dies while loading can't loop.
let recoveredAt = 0;
export function onNavigate(info, app) {
  if (info?.kind !== 'crash') return;
  console.log('page process failed:', JSON.stringify(info));
  const at = Date.now();
  if (at - recoveredAt < 30_000) return console.log('already recovering');
  recoveredAt = at;
  if (info.window === 'manual') {
    try { app.window('manual').close(); } catch {}
    openManualWindow(app).catch((e) => console.log('manual reopen failed:', e?.message ?? e));
  } else app.reload().catch((e) => console.log('reload failed:', e?.message ?? e));
  setTimeout(() => { if (pageCallAt < at) relaunch(app); }, 8000); // every page calls the backend as it loads
}

// Start a fresh copy and quit: `--tinyjs-relaunched` makes the new one wait for this one's single-instance lock
// (TinyJS runtime/update.js relaunch). On Windows a tjs.spawn child dies with us, so launcher --spawn detaches it,
// and we wait for it to finish: quitting at once killed it before the new copy started (tested on a built app).
async function relaunch(app) {
  const exe = tjs.exePath, dir = exe.replace(/[\\/][^\\/]*$/, '');
  if (/^tjs(\.exe)?$/i.test(exe.slice(dir.length + 1))) return console.log('no page after the reload; dev runs cannot relaunch');
  console.log('no page after the reload: relaunching');
  try {
    const p = tjs.spawn(IS_WIN ? [dir + '\\launcher.exe', '--spawn', exe, '--tinyjs-relaunched'] : [exe, '--tinyjs-relaunched'],
      { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
    if (IS_WIN) await p.wait();
    else await new Promise((r) => setTimeout(r, 250)); // Linux: the new copy is our child; give it time to start
  } catch (e) { return console.log('relaunch failed:', e?.message ?? e); }
  app.quit();
}

export function onWindowState(info) {
  if (info.win === 'main' && typeof info.maximized === 'boolean') maximized = info.maximized;
}

export function onWindowClosed(id, app) {
  if (id === 'main') kill(worker?.child);
  // Only a manual the user closes reports here: when the calculator closes, the app (backend included) is gone
  // before any event, so a manual still open then stays "open" and reopens next start (dev\native-check.ps1).
  if (id === 'manual') {
    manual.shown = { shown: null, sections: 0, splitter: false }; // a reopened window reports (and gets its icon) afresh
    rememberManual(app, { open: false });
  }
}
