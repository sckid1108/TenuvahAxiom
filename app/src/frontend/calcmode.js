// Keypad modes (Standard, Scientific): Windows Calculator layout, normal operator precedence,
// Word-style equation view via MathInput, live result preview while typing.
// A key is { label, title?, insert: [text, latex] } | { label, wrap: [fn, latex] } | { label, act: name } | { label, menu: [...] }.
function createCalcMode({ id, keys, columns, toolbar = null, structures = null, fixed = null }) {
  const section = h('section', { className: 'mode calcmode', hidden: true });
  section.dataset.mode = id;
  $('content').append(section);
  const display = h('div', { className: 'cm-display' });
  const preview = h('output', { className: 'cm-result', 'aria-live': 'polite' });
  section.append(display);
  const mi = MathInput.create(display, { placeholder: '0', onEnter: () => equals(), onInput: () => schedulePreview(), fixed, name: id,
    paletteHooks: { // the palette's 123 tab behaves like this keypad after =
      beforeInsert: (b) => beforeInput(/^[\d.(]|^pi|^e$|^i$|^\p{L}/u.test(b.text.trim()) ? 'digit' : 'operator'),
      act: (a) => (a === 'clear' ? (ACTIONS.clear(), true) : a === 'back' ? (ACTIONS.backspace(), true) : false),
    } });
  display.append(preview);

  let current = null;     // { value, display } of the last result (memory, ans)
  let justEvaluated = false;
  let previewTimer = 0, previewSeq = 0;
  let usedAns = null; // the ans the shown result was worked out with (a settings re-run must use the same one)
  let second = false, hyp = false;

  function setResult(text, kind) {
    preview.textContent = text; preview.className = 'cm-result ' + (kind ?? '');
    display.classList.toggle('warn', kind === 'warning');
  }
  // Live preview: evaluate as you type (debounced); errors stay quiet until '=', except unit conflicts, which warn at once.
  function schedulePreview() {
    justEvaluated = false;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(async () => {
      const seq = ++previewSeq;
      let text;
      try { text = mi.text(); } catch { return setResult('', 'preview'); }
      if (!text) return setResult('', 'preview');
      try {
        const r = await compute({ op: 'evaluate', expr: text });
        if (seq === previewSeq && !justEvaluated) setResult('= ' + (r.numeric ?? r.exact), 'preview');
      } catch (e) {
        const msg = e?.message || String(e); // the bridge rejects with a plain string
        if (seq === previewSeq && !justEvaluated) setResult(UNIT_ERROR.test(msg) ? '⚠ ' + msg : '', UNIT_ERROR.test(msg) ? 'warning' : 'preview');
      }
    }, 120);
  }

  // record = false: the same result shown again in a new number format (a settings change): no history entry, ans untouched
  async function equals(record = true) {
    let text;
    try { text = mi.text(); } catch (e) { return setResult(e.message, 'error'); }
    if (!text) return;
    previewSeq++; clearTimeout(previewTimer);
    const unchanged = () => { try { return mi.text() === text; } catch { return false; } }; // has the user typed on meanwhile?
    const ans = record ? Panel.ans : usedAns; // "ans + 1" shown again in a new format is still 6, not 7
    try {
      const r = await compute({ op: 'evaluate', expr: text, ans });
      usedAns = ans;
      const shown = r.numeric ?? r.exact;
      if (record) {
        Panel.ans = r.exact;
        Panel.addHistory({ mode: id, op: 'evaluate', expr: text, result: shown, value: r.exact });
      }
      if (!unchanged()) return; // the user has typed on while this ran: it's in History; leave their new input alone
      setResult(shown, 'final');
      current = { value: r.exact, display: shown };
      justEvaluated = true;
    } catch (e) {
      if (unchanged()) setResult(e.message || String(e), 'error');
    }
  }

  // After '=', a digit starts over and an operator continues from the result (Windows behavior) — unless the user
  // clicks into the expression or moves the caret first: then they're editing it and keys insert at the caret
  // (user request 2026-11-30: clicking on the 4 in 0.04*12 and typing 3 replaced everything with 3).
  mi.el.addEventListener('pointerdown', (e) => { if (e.target.closest('.mi-text, math-field')) justEvaluated = false; });
  function beforeInput(kind) {
    if (!justEvaluated) return;
    justEvaluated = false;
    if (kind === 'operator' && current) mi.setText(current.value.length > 40 ? 'ans' : current.value);
    else mi.clear();
  }

  const ACTIONS = {
    equals: () => equals(),
    clear: () => { mi.clear(); setResult(''); justEvaluated = false; },              // C
    clearEntry: () => { mi.clear(); setResult(''); },                               // CE
    backspace: () => { if (justEvaluated) return ACTIONS.clear(); mi.backspace(); },
    second: () => { second = !second; render(); },
    hyp: () => { hyp = !hyp; render(); },
    angle: () => { const next = { deg: 'rad', rad: 'grad', grad: 'deg' }[$('angle').value]; $('angle').value = next; $('angle').dispatchEvent(new Event('change')); render(); },
    fe: () => { $('notation').value = $('notation').value === 'scientific' ? 'normal' : 'scientific'; $('notation').dispatchEvent(new Event('change')); render(); },
    random: () => { beforeInput('digit'); const r = String(Math.random()).slice(0, 12); mi.insert(r, r); },
  };

  function press(k) {
    if (k.menu) return;
    const v = typeof k.variant === 'function' ? k.variant({ second, hyp }) : k;
    if (v.act) return ACTIONS[v.act]();
    if (v.insert) {
      beforeInput(/^[\d.(]|^pi|^e$|^i$|^\p{L}/u.test(v.insert[0]) ? 'digit' : 'operator');
      mi.insert(v.insert[0], v.insert[1] ?? v.insert[0]);
    } else if (v.wrap) {
      beforeInput('operator');
      mi.wrap(v.wrap[0], v.wrap[1]);
    }
  }

  // ── DOM ───────────────────────────────────────────────────────────────────
  const top = h('div', { className: 'cm-top' });
  if (toolbar) section.append(top);
  const structRow = h('div', { className: 'cm-structures', role: 'group', 'aria-label': 'Structures' });
  if (structures) section.append(structRow);
  section.append(Panel.memoryRow(() => current));
  const pad = h('div', { className: 'cm-keys' });
  pad.style.gridTemplateColumns = `repeat(${columns}, 1fr)`;
  section.append(pad);
  // Menus are popovers: a click outside or Esc closes them. A menu key is the popover's invoker, so its click
  // toggles it natively (light dismiss leaves invokers alone); fillMenu only fills and places it before it opens.
  const menuHost = h('div', { className: 'cm-menu', popover: 'auto' });
  section.append(menuHost);

  function keyButton(k) {
    const v = typeof k.variant === 'function' ? k.variant({ second, hyp }) : k;
    const b = h('button', { className: 'key ' + (k.cls ?? ''), title: v.title ?? k.title ?? '' });
    b.innerHTML = v.html ?? '';
    if (!v.html) b.textContent = v.label;
    if (k.toggle && ((k.toggle === 'second' && second) || (k.toggle === 'hyp' && hyp))) b.classList.add('on');
    if (k.menu) { b.popoverTargetElement = menuHost; b.onclick = () => fillMenu(k, b); } else b.onclick = () => press(k);
    keep(b);
    if (k.key) b.dataset.key = k.key;
    return b;
  }
  function fillMenu(k, b) {
    if (menuHost.matches(':popover-open')) return; // this click closes it
    menuHost.dataset.owner = k.label;
    menuHost.replaceChildren(...k.menu.map((m) => keyButton({ ...m, cls: 'small' })));
    const r = b.getBoundingClientRect();
    menuHost.style.left = r.left + 'px'; menuHost.style.top = (r.bottom + 4) + 'px';
  }
  menuHost.addEventListener('click', (e) => { // picking an item closes the menu; 2nd / hyp toggles keep it open
    const b = e.target.closest('button');
    if (b && !b.classList.contains('toggle')) menuHost.hidePopover();
  });
  function render() {
    pad.replaceChildren(...keys.map(keyButton));
    if (toolbar) top.replaceChildren(...toolbar.map((k) => {
      const b = keyButton(k);
      if (k.act === 'angle') b.textContent = { deg: 'DEG', rad: 'RAD', grad: 'GRAD' }[$('angle').value];
      if (k.act === 'fe') b.classList.toggle('on', $('notation').value === 'scientific');
      return b;
    }));
    if (structures) structRow.replaceChildren(...structures.map(keyButton));
    if (menuHost.matches(':popover-open')) {
      const owner = [...(toolbar ?? [])].find((k) => k.label === menuHost.dataset.owner);
      if (owner) menuHost.replaceChildren(...owner.menu.map((m) => keyButton({ ...m, cls: 'small' })));
    }
  }
  render();
  document.addEventListener('settingschange', ({ detail }) => {
    if (detail === 'angle' || detail === 'notation') render();
    if (!['skin', 'theme'].includes(detail) && preview.classList.contains('final')) equals(false); // re-show in the new format
    else if (preview.classList.contains('preview')) schedulePreview();
  });

  // Keys typed while the field has focus go in naturally; these add Windows Calculator's extras.
  section.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); ACTIONS.clear(); }
    else if (e.key === 'Delete' && e.ctrlKey) { e.preventDefault(); ACTIONS.clearEntry(); }
    else if (e.key === 'F9') { e.preventDefault(); press(keys.find((k) => k.id === 'negate')); }
    else if (e.key === '@') { e.preventDefault(); press(keys.find((k) => k.id === 'sqrt')); }
    else if (CARET_KEYS.includes(e.key)) justEvaluated = false; // moving the caret = editing the expression
    else if (justEvaluated && e.key.length === 1 && !e.ctrlKey && !e.altKey) {
      if (/[+\-*/^%!]/.test(e.key)) beforeInput('operator'); else beforeInput('digit');
    }
  });

  return {
    section, mi, equals,
    current: () => current,
    insert: (text) => { beforeInput('digit'); mi.insert(/^[\w.]+$/.test(text) ? text : `(${text})`); },
    recall(entry) { mi.setText(entry.expr); setResult(entry.result, 'final'); current = { value: entry.value, display: entry.result }; justEvaluated = true; mi.focus(); },
    onShow: () => mi.focus(),
  };
}

const CARET_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']; // also used by programmer.js

// ── Key definitions ─────────────────────────────────────────────────────────
const ins = (label, text, latex = text, extra = {}) => ({ label, insert: [text, latex], ...extra });
const DIGITS = Object.fromEntries('0123456789'.split('').map((d) => [d, ins(d, d, d, { cls: 'digit', key: d })]));
const OPS = {
  div: ins('÷', '/', '\\div ', { cls: 'op', title: 'Divide (/)' }),
  mul: ins('×', '*', '\\times ', { cls: 'op', title: 'Multiply (*)' }),
  sub: ins('−', '-', '-', { cls: 'op', title: 'Subtract (-)' }),
  add: ins('+', '+', '+', { cls: 'op', title: 'Add (+)' }),
  dot: ins('.', '.', '.', { cls: 'digit' }),
  eq: { label: '=', act: 'equals', cls: 'accent', title: 'Equals (Enter)' },
  // ± toggles: 5 -> (-5) -> 5
  negate: { id: 'negate', label: '+/−', title: 'Negate (F9)', cls: 'digit',
    wrap: [(x) => (!x ? '-' : /^\(-(.+)\)$/.test(x) ? x.slice(2, -1) : `(-${x})`), '\\left(-#@\\right)'] },
  sqrt: { id: 'sqrt', label: '²√x', title: 'Square root (@)', wrap: [(x) => `sqrt(${x || '#?'})`, '\\sqrt{#@}'] },
  square: { label: 'x²', title: 'Square', wrap: [(x) => (x ? `(${x})^2` : '#?^2'), '#@^{2}'] },
  recip: { label: '1/x', title: 'Reciprocal', wrap: [(x) => `1/(${x || '#?'})`, '\\frac{1}{#@}'] },
  percent: ins('%', '%', '\\%', { title: 'Percent: 50 + 10% = 55' }),
  ce: { label: 'CE', act: 'clearEntry', title: 'Clear entry (Ctrl+Delete)' },
  c: { label: 'C', act: 'clear', title: 'Clear all (Esc)' },
  back: { label: '⌫', act: 'backspace', title: 'Backspace' },
};

const Standard = createCalcMode({
  id: 'standard', columns: 4, fixed: 'text', // plain calculator: no equation view, no symbols palette (user request)
  keys: [
    OPS.percent, OPS.ce, OPS.c, OPS.back,
    OPS.recip, OPS.square, OPS.sqrt, OPS.div,
    DIGITS[7], DIGITS[8], DIGITS[9], OPS.mul,
    DIGITS[4], DIGITS[5], DIGITS[6], OPS.sub,
    DIGITS[1], DIGITS[2], DIGITS[3], OPS.add,
    OPS.negate, DIGITS[0], OPS.dot, OPS.eq,
  ],
});

const TRIG = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot'];
const trigKey = (f) => ({
  label: f, variant: ({ second, hyp }) => {
    const name = (second ? 'a' : '') + f + (hyp ? 'h' : '');
    const tex = second || hyp ? `\\operatorname{${name}}` : `\\${f}`;
    return { label: (second ? f + '⁻¹' : f) + (hyp ? 'h' : ''), insert: [name + '(#?)', `${tex}\\left(#?\\right)`], title: name };
  },
});
const Scientific = createCalcMode({
  id: 'scientific', columns: 5,
  toolbar: [
    { label: 'DEG', act: 'angle', title: 'Angle unit (degrees / radians / gradians)', cls: 'small' },
    { label: 'F-E', act: 'fe', title: 'Scientific notation on/off', cls: 'small toggle' },
    { label: 'Trigonometry ▾', cls: 'small', menu: [
      { label: '2nd', act: 'second', toggle: 'second', cls: 'toggle' }, { label: 'hyp', act: 'hyp', toggle: 'hyp', cls: 'toggle' },
      ...TRIG.map(trigKey)] },
    { label: 'Function ▾', cls: 'small', menu: [
      ins('|x|', 'abs(#?)', '\\left|#?\\right|'), ins('⌊x⌋', 'floor(#?)', '\\lfloor#?\\rfloor'), ins('⌈x⌉', 'ceil(#?)', '\\lceil#?\\rceil'),
      ins('mod', 'mod(#?, )', '\\operatorname{mod}\\left(#?,#?\\right)'), ins('nCr', 'binomial(#?, )', '\\operatorname{binomial}\\left(#?,#?\\right)'),
      { label: 'rand', act: 'random', title: 'Random number 0–1' }] },
    { label: 'Units ▾', cls: 'small', title: 'Units: type them after a number (5 V, 4.7 kΩ); "to" converts the result', menu: [
      ins('to', ' to ', '\\;\\text{to}\\;', { title: 'Convert the result: 5 V / 4.7 kΩ to µA' }),
      ins('°C', ' degC', '\\,\\mathrm{°C}', { title: 'Degrees Celsius (25 °C); in a compound unit it is a temperature change (62 °C/W)' }),
      ...['V', 'mV', 'A', 'mA', 'Ω', 'kΩ', 'W', 'Hz', 'kHz', 's', 'ms', 'm', 'km', 'kg', 'N', 'J', 'F', 'µF', 'H', 'mH']
        .map((u) => ins(u, ' ' + u, unitLatex(u), { title: `Unit ${u}` }))] },
  ],
  // The palette's buttons; html draws the box shapes on the key
  structures: Palette.pick('a/b', 'xⁿ', 'xₙ', 'ⁿ√', '|x|', '{ ⋮', '( )', 'logₙ', 'Σ', 'Π', '∞', '∫ₐᵇ', 'lim', 'd/dx').map((b) => ({
    label: b.label, title: b.title, insert: [b.text, b.latex], html: {
      'a/b': '<span class="frac"><span>□</span><span>□</span></span>', 'xⁿ': '□<sup>□</sup>', 'xₙ': '□<sub>□</sub>',
      'ⁿ√': '<sup>n</sup>√□', 'logₙ': 'log<sub>□</sub>' }[b.label] })),
  keys: [
    { label: '2nd', act: 'second', toggle: 'second', cls: 'toggle', title: 'Second functions' },
    ins('π', 'pi', '\\pi'), ins('e', 'e', 'e'), OPS.c, OPS.back,
    { label: 'x²', variant: ({ second }) => (second
      ? { label: 'x³', wrap: [(x) => (x ? `(${x})^3` : '#?^3'), '#@^{3}'], title: 'Cube' } : { ...OPS.square }) },
    OPS.recip, ins('|x|', 'abs(#?)', '\\left|#?\\right|', { title: 'Absolute value' }),
    { label: 'exp', insert: ['e', '\\times10^{#?}'], title: 'Scientific entry: 1.5 exp 3 = 1.5e3' },
    ins('mod', 'mod(#?, )', '\\operatorname{mod}\\left(#?,#?\\right)', { title: 'Remainder: mod(a, b)' }),
    { id: 'sqrt', label: '²√x', variant: ({ second }) => (second
      ? { label: '³√x', wrap: [(x) => `cbrt(${x || '#?'})`, '\\sqrt[3]{#@}'], title: 'Cube root' } : OPS.sqrt) },
    ins('(', '(', '\\left('), ins(')', ')', '\\right)'), ins('n!', '!', '!', { title: 'Factorial' }), OPS.div,
    { label: 'xʸ', variant: ({ second }) => (second
      ? { label: 'ʸ√x', wrap: [(x) => `root(${x || '#?'}, #?)`, '\\sqrt[#?]{#@}'], title: 'y-th root' }
      : { label: 'xʸ', wrap: [(x) => (x ? `(${x})^(#?)` : '#?^()'), '#@^{#?}'], title: 'Power' }) },
    DIGITS[7], DIGITS[8], DIGITS[9], OPS.mul,
    { label: '10ˣ', variant: ({ second }) => (second
      ? { label: '2ˣ', insert: ['2^(#?)', '2^{#?}'], title: 'Power of 2' } : { label: '10ˣ', insert: ['10^(#?)', '10^{#?}'], title: 'Power of 10' }) },
    DIGITS[4], DIGITS[5], DIGITS[6], OPS.sub,
    { label: 'log', variant: ({ second }) => (second
      ? { label: 'logᵧx', insert: ['log(#?, )', '\\log_{#?}\\left(#?\\right)'], title: 'Logarithm with base' }
      : { label: 'log', insert: ['log(#?)', '\\log\\left(#?\\right)'], title: 'Base-10 logarithm' }) },
    DIGITS[1], DIGITS[2], DIGITS[3], OPS.add,
    { label: 'ln', variant: ({ second }) => (second
      ? { label: 'eˣ', insert: ['e^(#?)', 'e^{#?}'], title: 'Exponential' } : { label: 'ln', insert: ['ln(#?)', '\\ln\\left(#?\\right)'], title: 'Natural logarithm' }) },
    OPS.negate, DIGITS[0], OPS.dot, OPS.eq,
  ],
});
