// Core: settings (persisted), skins, the compute wrapper, dialogs, native menu.
// Classic scripts share globals; load order in index.html (dom.js first, shell.js last).
// reportError, $, h, mathSpan, setSkinVars and splitter come from dom.js (shared with the manual window).

// ── Persisted select settings ────────────────────────────────────────────────
// Each is a <select> in the Settings dialog, stored under its id. 'bits' is stored as a number.
const SETTINGS = ['skin', 'theme', 'bits', 'notation', 'complexForm', 'angle'];
const setting = (id) => (id === 'bits' ? Number($(id).value) : $(id).value);
for (const [id, s] of Object.entries(BRAND.skins)) $('skin').add(new Option(s.name, id));
for (const id of SETTINGS) {
  $(id).addEventListener('change', () => {
    tiny.store.set(id, setting(id));
    document.dispatchEvent(new CustomEvent('settingschange', { detail: id }));
  });
}
const settingsReady = Promise.all(SETTINGS.map((id) => tiny.store.get(id))).then((values) => {
  SETTINGS.forEach((id, i) => {
    const v = values[i];
    if (v != null && [...$(id).options].some((o) => o.value === String(v))) $(id).value = String(v);
  });
  if (!BRAND.skins[$('skin').value]) $('skin').value = BRAND.defaultSkin;
});

// Unit conflicts from the helper (quantity.py / graphing.py wording): shown as warnings, live while typing.
// ponytail: matched by text; give errors a code if more kinds need special treatment.
const UNIT_ERROR = /^Can't (add|convert) |needs a plain number, not |^A unit can't be raised|^This row (is|needs one unit)/;
// Every compute call carries the calculation settings and the user's variables; ans only when the request or a
// variable refers to it (review 2026-12-02 #01: a 5,001-digit answer rode along on every call and the size check
// then refused even 2+2). The backend allows ans up to the worker's own result size.
function calcParams() {
  return { bits: setting('bits'), notation: setting('notation'), complexForm: setting('complexForm'),
    angle: setting('angle'), vars: Panel.variables(), ans: Panel.ans };
}
// pendingComputes: how many helper calls are in flight (tests wait for 0).
let pendingComputes = 0;
const compute = (params) => {
  const { ans, ...rest } = { ...calcParams(), ...params }; // a caller may pass its own ans (a settings re-run)
  const refersToAns = rest.op !== 'xlsx' && /\bans\b/.test(JSON.stringify(rest));
  pendingComputes++;
  return tiny.api.call('compute', { ...rest, ans: refersToAns ? ans : null }).finally(() => { pendingComputes--; });
};

// ── Skins (data in brand/skins.js) ───────────────────────────────────────────
let systemDark = matchMedia('(prefers-color-scheme: dark)').matches;
let tokens = BRAND.skins[BRAND.defaultSkin].dark;

function applySkin() {
  const skin = $('skin').value;
  const mode = $('theme').value === 'system' ? (systemDark ? 'dark' : 'light') : $('theme').value;
  tokens = setSkinVars(skin, mode);
  if ($('splashIcon')) $('splashIcon').src = `brand/icons/${skin}.svg`; // the loading splash spins this skin's icon
  document.dispatchEvent(new Event('skinchange'));
}
// Plotly colours from the skin: a layout's background and font, and an axis's grid and zero line.
const plotTheme = () => ({ paper_bgcolor: tokens.bg, plot_bgcolor: tokens.bg, font: { color: tokens.fg, size: 12.5 } }); // Plotly's 12 + 0.5
const plotAxis = () => ({ gridcolor: tokens.fg + '22', zerolinecolor: tokens.fg + '77' });
const skinIcon = () => tiny.api.call('skinIcon', { skin: $('skin').value }).catch(() => {});
document.addEventListener('settingschange', ({ detail }) => {
  if (detail === 'skin' || detail === 'theme') applySkin();
  if (detail === 'skin') skinIcon();
});
tiny.theme.on((dark) => { systemDark = dark; applySkin(); });
const skinReady = Promise.all([settingsReady, tiny.theme.get()]).then(([, sys]) => {
  if (sys) systemDark = sys.dark;
  applySkin();
  return skinIcon();
});

document.title = BRAND.product;
$('aboutTitle').textContent = 'About ' + BRAND.product;
// The author link opens in the default browser; following it in the app window would replace the calculator.
// Feedback starts an email in the default mail app (the self-test checks feedbackUrl without opening one).
const feedbackUrl = async () => 'mailto:mike@tenuvahdesigns.com?subject='
  + encodeURIComponent(`${BRAND.product} ${(await tiny.app.info()).version} Feedback`);
const openUrl = (url) => tiny.app.shell.open(url).catch((err) => reportError('open ' + url + ': ' + (err?.message || err)));
$('aboutSite').addEventListener('click', (e) => { e.preventDefault(); openUrl($('aboutSite').href); });
$('aboutFeedback').addEventListener('click', async () => openUrl(await feedbackUrl()));
// Buy me a coffee (user request 2026-12-02): Help menu item + a small yellow top-bar button, both opening the support
// page in the default browser. Drawn locally: the app loads nothing from the network, so not Buy Me a Coffee's own
// script/image button.
const COFFEE_URL = 'https://buymeacoffee.com/tenuvahdesigns';
$('coffeeBtn').addEventListener('click', () => openUrl(COFFEE_URL));

// ── Dialogs and native menu ──────────────────────────────────────────────────
async function showAbout() {
  const body = $('aboutVersions').tBodies[0];
  if (!$('about').open) $('about').showModal();
  try {
    const { App, ...libs } = await tiny.api.call('versions');
    const v = { [BRAND.product]: App, ...libs };
    // Windows: the UA string is frozen to "155.0.0.0"; client hints carry the full build number.
    // Linux: the backend reads the WebKitGTK version from the library.
    if (tiny.system.isWindows()) {
      const brands = (await navigator.userAgentData?.getHighEntropyValues(['fullVersionList']))?.fullVersionList ?? [];
      v.WebView2 = brands.find((b) => /Edge|WebView2/.test(b.brand))?.version
        ?? navigator.userAgent.match(/Edg\/([\d.]+)/)?.[1] ?? 'unknown';
    }
    v['Plotly.js'] = Plotly.version;
    v.MathLive = MathLive.version?.mathlive ?? String(MathLive.version ?? 'unknown');
    body.replaceChildren(...Object.entries(v).map(([name, ver]) => h('tr', {}, h('td', { textContent: name }), h('td', { textContent: ver }))));
  } catch (e) {
    body.replaceChildren(h('tr', {}, h('td', { textContent: 'Could not read versions: ' + (e.message || e) })));
  }
}
const showSettings = () => { if (!$('settings').open) $('settings').showModal(); };

// The menu bar itself is created by the backend in init() (see main.js for why).
tiny.menu.on((id) => {
  if (id === 'settings') showSettings();
  if (id === 'help-about') showAbout();
  if (id === 'help-coffee') openUrl(COFFEE_URL);
  if (id === 'help-crashlogs') tiny.api.call('openCrashLogs').catch((e) => reportError('crash logs: ' + (e?.message || e)));
});

// Window: default 1280x720 content (tinyjs.json "size"), minimum 640x480 content (mini mode: 260x380).
// TinyJS on Windows applies setMinSize to the OUTER window (frame + title + menu), despite documenting page units,
// so add the measured decorations. 0.58.1's getState().outer includes the menu bar (0.56 left it out: +20 px then);
// dev\native-check.ps1 measures the result with Win32. Linux (GTK) limits the content itself, as documented
// (dev/linux/window-probe); reading the frame there mid-resize gave nonsense, so it isn't read at all.
const MIN_CONTENT = [640, 480], MIN_MINI = [260, 380];
const applyMinSize = async (mini = false) => {
  const [w, h] = mini ? MIN_MINI : MIN_CONTENT;
  if (!tiny.system.isWindows()) return tiny.win.setMinSize(w, h);
  const s = await tiny.win.getState();
  return tiny.win.setMinSize(w + (s.outer.width - s.width), h + (s.outer.height - s.height));
};
applyMinSize();

// Loading splash (index.html): goes as soon as the page is ready. The calculator doesn't wait for Python: a note in
// the top bar says the math engine is starting (results queue until it is), and goes when the worker is ready
// (or fails: then the error shows on the first calculation).
function finishSplash() {
  if (!$('splash') || $('splash').classList.contains('done')) return; // once (it also runs after a failed start)
  splash(100, 'Ready');
  $('splash').classList.add('done');
  setTimeout(() => $('splash')?.remove(), 350);
  const note = $('engineStatus');
  note.hidden = false;
  tiny.api.call('workerReady').catch(() => {}).finally(() => { note.hidden = true; });
}

// A mode's list from Python (Conversion's units, Constants, Physics' formulas) loads on first use — the mode shown, or
// its list asked for — never at start: the calculator never waits for Python to show (user report: the splash sometimes
// stuck at "Restoring your settings…"), and the first calculation doesn't queue behind Pint and SciPy's constants
// loading (2026-12-17). Until it arrives the mode says it's loading; a failed load says why and retries when the mode
// is shown again. Returns load(): the current attempt (a new one after a failure), resolved once loaded.
function pythonData(section, fetch) {
  const note = h('p', { className: 'py-loading', role: 'status', textContent: 'Loading…' });
  section.prepend(note);
  let attempt = null, loaded = false;
  const load = () => {
    if (loaded) return Promise.resolve();
    attempt ??= fetch().then(() => { loaded = true; note.remove(); }, (e) => {
      attempt = null;
      note.textContent = `Couldn't load this: ${e?.message || e}. It retries when you open this mode again.`;
      throw e;
    });
    return attempt;
  };
  return load; // the mode's onShow calls it (again after a failure)
}

// Self-test / gallery hook (backend decides; see dev\run.ps1 -SelfTest / -Gallery).
// DOMContentLoaded = every <script> has run, so the later modules (Shell, Graphing…) exist. The scripts are deferred,
// so app.js runs with readyState already 'interactive' but before DOMContentLoaded: only 'complete' means it has fired.
const scriptsLoaded = document.readyState === 'complete' ? Promise.resolve() : new Promise((r) => document.addEventListener('DOMContentLoaded', r));
// The splash waits for the page's own state only, never for Python (Conversion, Constants and Physics load their
// lists in the background: pythonData), and it goes even if something failed (the error is in the log).
// Startup timings for the self-test's log (ms from the page's start): Python ready, and each module the splash waits for.
tiny.api.call('workerReady').then(() => { window.engineReadyAt = performance.now(); }, () => {});
window.readyAt = {};
window.appReady = Promise.all([tiny.api.call('config'), skinReady, scriptsLoaded]).then(async ([cfg]) => {
  const gate = { Panel, Shell, MathInput, Programmer, Graphing, Symbolic, DateCalc };
  window.SPLASH_WAITS_FOR = Object.keys(gate); // for the self-test
  for (const [name, m] of Object.entries(gate)) m.ready.then(() => { window.readyAt[name] = Math.round(performance.now()); }, () => {});
  try {
    await Promise.all(Object.values(gate).map((m) => m.ready));
  } finally {
    finishSplash();
  }
  if (!cfg.selfTest) return;
  window.TEST_CFG = cfg;
  await Promise.allSettled([Conversion.ready, Constants.ready, Physics.ready]); // the self-test starts with every list in
  document.body.appendChild(h('script', { src: 'selftest.js' }));
});
window.appReady.catch((e) => { reportError('startup: ' + (e?.stack || e)); finishSplash(); });
