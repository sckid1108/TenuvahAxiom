// MathInput: one expression field with two views — plain text (calculator syntax) and an equation
// view (MathLive, Word-equation-editor style: fractions, roots, powers drawn in 2D). Keypads insert into
// whichever view is showing; text() always returns calculator syntax for the helper.
// The preferred view is app-wide (tiny.store 'inputView'); Ctrl+E toggles it. Ω opens the shared equation palette
// (palette.js) docked under the field.
MathLive.MathfieldElement.fontsDirectory = new URL('vendor/mathlive/fonts/', location.href).href;
MathLive.MathfieldElement.soundsDirectory = null;

const MathInput = (() => {
  const instances = [];
  let view = 'text';

  // fixed: 'text' = plain field with no Text/Equation toggle and no Ω (Standard mode); 'equation' = always the equation
  // editor (Graphing's editor popup). A fixed field ignores Ctrl+E and the app-wide view.
  // name: the field's key for the palette's remembered tab; symbols: false hides Ω (a host with its own palette).
  // paletteHooks: passed to the palette (palette.js create → hooks), e.g. a keypad mode's after-= behaviour.
  function create(host, { placeholder = '', onEnter = () => {}, onInput = () => {}, fixed = null, name = null, symbols = true, paletteHooks = {} } = {}) {
    const wrap = h('div', { className: 'mathinput' });
    const bar = h('div', { className: 'mi-bar', role: 'toolbar', 'aria-label': 'Input view', hidden: fixed === 'text' });
    const textBtn = h('button', { type: 'button', textContent: 'Text', title: 'Type as text (Ctrl+E)', hidden: !!fixed });
    const eqBtn = h('button', { type: 'button', textContent: 'Equation', title: 'Equation view, like Word (Ctrl+E)', hidden: !!fixed });
    const symBtn = h('button', { type: 'button', className: 'mi-sym', textContent: 'Ω', hidden: !symbols,
      title: 'Equation palette: keypad, functions, calculus, conditions, Greek, constants, units' });
    bar.append(textBtn, eqBtn, h('span', { className: 'spacer' }), symBtn);
    const vw = () => fixed ?? view; // this field's view
    const input = h('input', { className: 'mi-text', spellcheck: false, autocomplete: 'off', placeholder,
      title: 'Type in calculator syntax: 2x^2, sqrt(x), sin(x), ln, log, pi, i, ans, your variables. Enter runs it' });
    const mf = new MathLive.MathfieldElement();
    mf.className = 'mi-eq';
    mf.mathVirtualKeyboardPolicy = 'manual';
    mf.smartFence = true;
    const err = h('div', { className: 'mi-error', role: 'alert' });
    const palette = h('div', { className: 'mi-palette', hidden: true });
    wrap.append(bar, input, mf, err, palette);
    host.append(wrap);

    const api = {
      el: wrap,
      get view() { return vw(); },
      text() { return vw() === 'text' ? input.value.trim() : latexToCalc(mf.value); }, // may throw (user-facing message)
      setText(t) {
        input.value = t;
        if (vw() === 'equation') { mf.value = toLatex(t); mf.executeCommand('moveToMathfieldEnd'); }
        showError('');
      },
      clear() { input.value = ''; mf.value = ''; showError(''); onInput(); },
      focus() {
        const el = vw() === 'text' ? input : mf;
        el.focus();
        // WebKit (Linux) ignores focusing a math field whose mode was hidden a moment ago: again on the next frame
        if (document.activeElement !== el) requestAnimationFrame(() => el.focus());
      },
      // Insert at the caret: text for the text view, LaTeX (#? = empty box, #@ = previous operand) for the equation view.
      insert(text, latex = text) {
        if (vw() === 'text') {
          const start = input.selectionStart ?? input.value.length, hole = text.indexOf('#?');
          input.setRangeText(text.replace(/#\?/g, ''), start, input.selectionEnd ?? input.value.length, 'end');
          if (hole >= 0) input.setSelectionRange(start + hole, start + hole); // caret into the first empty slot
        } else {
          mf.executeCommand(['insert', latex, { format: 'latex', focus: true, selectionMode: 'placeholder' }]);
        }
        api.focus(); onInput();
      },
      // Wrap the operand before the caret (x², √, 1/x, ±): fn(operand) -> text; latex uses #@.
      wrap(fn, latex) {
        if (vw() === 'equation') { api.insert('', latex); return; }
        const caret = input.selectionStart ?? input.value.length;
        const before = input.value.slice(0, caret), after = input.value.slice(caret);
        const op = lastOperand(before);
        const head = before.slice(0, before.length - op.length);
        const out = fn(op);
        const hole = out.indexOf('#?'); // caret goes into the first empty slot, else after the result
        input.value = head + out.replace(/#\?/g, '') + after;
        const at = head.length + (hole >= 0 ? hole : out.length);
        input.setSelectionRange(at, at);
        api.focus(); onInput();
      },
      backspace() {
        if (vw() === 'equation') { mf.executeCommand('deleteBackward'); onInput(); return; }
        const s = input.selectionStart, e = input.selectionEnd;
        if (s !== e) input.setRangeText('', s, e, 'end'); else if (s > 0) input.setRangeText('', s - 1, s, 'end');
        api.focus(); onInput();
      },
      replaceWith(text, latex = text) { // a template: the field becomes the new shape, with one input event (no empty step)
        input.value = ''; mf.value = ''; showError('');
        api.insert(text, latex);
      },
      move(dir) { // the palette's ← →
        if (vw() === 'equation') mf.executeCommand(dir < 0 ? 'moveToPreviousChar' : 'moveToNextChar');
        else { const at = Math.max(0, Math.min(input.value.length, (input.selectionStart ?? 0) + dir)); input.setSelectionRange(at, at); }
        api.focus();
      },
      showError,
    };
    function showError(m) { err.textContent = m; }
    function sync() {
      wrap.dataset.view = vw();
      textBtn.setAttribute('aria-pressed', String(vw() === 'text'));
      eqBtn.setAttribute('aria-pressed', String(vw() === 'equation'));
      input.hidden = vw() !== 'text'; mf.hidden = vw() !== 'equation';
    }
    api._switch = (to) => { // convert the content into the other view
      if (fixed || to === view) return; // a fixed field never converts
      try {
        if (to === 'equation') mf.value = toLatex(input.value);
        else input.value = mf.value.trim() ? latexToCalc(mf.value) : '';
        showError('');
      } catch (e) { showError(e.message); return false; }
      return true;
    };
    api._sync = sync;
    textBtn.addEventListener('click', () => setView('text'));
    eqBtn.addEventListener('click', () => setView('equation'));
    let pal = null; // the shared equation palette (palette.js), built on first open
    symBtn.addEventListener('click', () => {
      palette.hidden = !palette.hidden;
      if (!palette.hidden && !pal) pal = Palette.create(palette, api, { key: name, onEnter, hooks: paletteHooks });
      api.focus();
    });
    for (const el of [input, mf]) {
      el.addEventListener('input', () => { showError(''); onInput(); });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); onEnter(); }
        if (e.key === 'Escape' && !palette.hidden) { e.stopPropagation(); palette.hidden = true; }
      });
    }
    sync();
    instances.push(api);
    return api;
  }

  const toLatex = (t) => (t.trim() ? calcToLatex(t, MathLive.convertAsciiMathToLatex) : '');

  // Last operand before the caret in text: a number, a name/function call, or a (…) group.
  function lastOperand(s) {
    const m = /(\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+|[\p{L}_][\p{L}\p{N}_]*)!*\s*$/u.exec(s);
    if (!/\)\s*$/.test(s)) return m ? m[0].replace(/\s+$/, '') : '';
    let depth = 0, k = s.trimEnd().length - 1;
    for (; k >= 0; k--) { if (s[k] === ')') depth++; else if (s[k] === '(' && --depth === 0) break; }
    if (k < 0) return '';
    const name = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(s.slice(0, k)); // include a function name: sin(…)
    return s.slice(name ? k - name[0].length : k).trimEnd();
  }

  function setView(to) {
    if (to === view) return;
    const failed = instances.filter((m) => m._switch(to) === false);
    if (failed.length) return; // keep the current view; the field shows why it couldn't convert
    view = to;
    instances.forEach((m) => m._sync());
    tiny.store.set('inputView', view);
    instances.find((m) => m.el.offsetParent)?.focus();
  }

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); setView(view === 'text' ? 'equation' : 'text'); }
  });
  const ready = tiny.store.get('inputView').then((v) => { if (v === 'equation') setView('equation'); });

  return { create, setView, ready, toLatex, get view() { return view; } };
})();
