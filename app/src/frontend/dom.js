// Shared by the calculator (index.html) and the user manual window (manual.html): error reporting, DOM helpers,
// skin colours and the resizable-column splitter. Classic script: these are globals.

// Uncaught page errors go to the backend console (visible in `tinyjs dev` output and dev\last-run.log).
const reportError = (what) => { try { tiny.api.call('log', { msg: 'ERROR ' + what }); } catch { /* bridge not up */ } };
window.addEventListener('error', (e) => reportError(`${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => reportError(e.reason?.stack || String(e.reason)));
const $ = (id) => document.getElementById(id);
// A button that leaves focus (and the caret) in the expression field when clicked.
const keep = (b) => { b.addEventListener('pointerdown', (e) => e.preventDefault()); return b; };
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
// LaTeX -> static MathLive markup (results, formulas); falls back to the raw LaTeX text.
const mathSpan = (latex, className = 'sy-math') => {
  const el = h('span', { className });
  try { el.innerHTML = MathLive.convertLatexToMarkup(latex); } catch { el.textContent = latex; }
  return el;
};

// Worked steps (Symbolic, Physics): text, then the step's math.
const stepsList = (steps) => h('ol', { className: 'sy-steps' }, ...steps.map((s) => h('li', {},
  h('div', { className: 'sy-steptext', textContent: s.text }), s.latex ? h('div', { className: 'sy-stepmath' }, mathSpan(s.latex)) : '')));

// A unit as equation-view LaTeX: one upright block after a thin space (5\,\mathrm{k\Omega}).
const unitLatex = (u) => `\\,\\mathrm{${u.replace('Ω', '\\Omega ').replace('µ', '\\mu ')}}`;

// A skin's colours as CSS variables on <html> (brand/skins.js); returns its tokens (Plotly uses them).
function setSkinVars(skin, mode) {
  const tokens = BRAND.skins[skin][mode], root = document.documentElement;
  Object.assign(root.dataset, { skin, theme: mode });
  root.style.colorScheme = mode;
  for (const k of ['bg', 'panel', 'btn', 'fg', 'muted', 'accent']) root.style.setProperty('--' + k, tokens[k]);
  root.style.setProperty('--on-accent', tokens.onAccent);
  tokens.series.forEach((c, i) => root.style.setProperty('--series-' + i, c));
  return tokens;
}

// Resizable left columns (user request): drag the bar between a view's left column and the rest. The width is
// remembered per view in store 'columns' (read again before each save: the manual window shares the key);
// CSS clamps it to the window (style.css --left); double-click resets it.
function splitter(id, box) {
  const bar = h('div', { className: 'splitter', role: 'separator', tabIndex: 0,
    title: 'Drag to change the width (arrow keys too); double-click for the default' });
  bar.setAttribute('aria-orientation', 'vertical');
  box.firstElementChild.after(bar);
  const apply = (w) => {
    if (w == null) box.style.removeProperty('--left'); else box.style.setProperty('--left', w + 'px');
    window.dispatchEvent(new Event('resize')); // Plotly refits
  };
  const save = async (w) => {
    const columns = { ...(await tiny.store.get('columns')) };
    if (w == null) delete columns[id]; else columns[id] = w;
    tiny.store.set('columns', columns);
  };
  const clamp = (w) => Math.round(Math.max(160, Math.min(w, box.clientWidth - 320)));
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault(); try { bar.setPointerCapture(e.pointerId); } catch { /* synthetic events (tests) */ } bar.classList.add('dragging');
    const left = box.getBoundingClientRect().left;
    const move = (ev) => apply(clamp(ev.clientX - left));
    const up = (ev) => {
      bar.removeEventListener('pointermove', move); bar.classList.remove('dragging');
      save(clamp(ev.clientX - left));
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up, { once: true });
    bar.addEventListener('pointercancel', () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.classList.remove('dragging'); }, { once: true });
  });
  bar.addEventListener('dblclick', () => { apply(null); save(null); });
  bar.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
    if (!step) return;
    e.preventDefault();
    const w = clamp(box.firstElementChild.getBoundingClientRect().width + step);
    apply(w); save(w);
  });
  tiny.store.get('columns').then((saved) => { if (Number.isFinite(saved?.[id])) apply(saved[id]); });
}
