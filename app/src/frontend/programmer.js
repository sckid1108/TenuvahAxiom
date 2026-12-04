// Programmer mode: integer expressions in HEX/DEC/OCT/BIN at BYTE…QWORD, signed or unsigned,
// bitwise operators and shifts (progcore.js), a bit-flipping view, and an IEEE 754 view.
// Settings persist in tiny.store: progBase, progWord, progSigned, progShift, progView, ieeeFormat.
const Programmer = (() => {
  const P = Prog;
  const BASES = ['HEX', 'DEC', 'OCT', 'BIN'];
  const WORDS = ['QWORD', 'DWORD', 'WORD', 'BYTE'];
  const SHIFTS = { arithmetic: 'Arithmetic shift', logical: 'Logical shift', rotate: 'Rotate circular shift' };
  const st = { base: 'DEC', word: 'QWORD', signed: true, shift: 'arithmetic', view: 'keypad', ieee: 32 };
  let value = 0n, justEvaluated = false, current = null;
  const opts = () => ({ base: st.base, word: st.word, signed: st.signed, shift: st.shift });
  const bits = () => P.WIDTH[st.word];
  const dec = (v) => P.toBase(v, 'DEC', bits(), st.signed);

  // ── DOM ───────────────────────────────────────────────────────────────────
  const section = h('section', { className: 'mode programmer', hidden: true });
  section.dataset.mode = 'programmer';
  $('content').append(section);
  const intView = h('div', { className: 'pg-int' });
  const input = h('input', { className: 'pg-input', spellcheck: false, autocomplete: 'off', placeholder: '0', 'aria-label': 'Expression' });
  const result = h('output', { className: 'cm-result', 'aria-live': 'polite' });
  const baseRows = h('div', { className: 'pg-bases', role: 'radiogroup', 'aria-label': 'Number base' });
  const toolbar = h('div', { className: 'cm-top pg-toolbar' });
  const keys = h('div', { className: 'cm-keys' });
  keys.style.gridTemplateColumns = 'repeat(5, 1fr)';
  const bitGrid = h('div', { className: 'pg-bits', role: 'group', 'aria-label': 'Bits' });
  const ieee = h('div', { className: 'pg-ieee' });
  const menu = h('div', { className: 'cm-menu', popover: 'auto' }); // like calcmode's menus: the ▾ buttons are its invokers
  intView.append(h('div', { className: 'cm-display' }, input, result), baseRows, Panel.memoryRow(() => current), keys, bitGrid);
  section.append(toolbar, intView, ieee, menu);

  // ── Evaluation ────────────────────────────────────────────────────────────
  function show(text, kind) { result.textContent = text; result.className = 'cm-result ' + (kind ?? ''); }
  function preview() {
    justEvaluated = false;
    const t = input.value.trim();
    if (!t) { show(''); value = 0n; renderValue(); return; } // (the base rows and bits follow the empty field)
    try { value = P.evaluate(t, opts()); show('= ' + P.group(P.toBase(value, st.base, bits(), st.signed), st.base), 'preview'); renderValue(); }
    catch { show('', 'preview'); }
  }
  function equals() {
    const t = input.value.trim();
    if (!t) return;
    try {
      value = P.evaluate(t, opts());
      const shown = P.group(P.toBase(value, st.base, bits(), st.signed), st.base);
      show(shown, 'final');
      const d = dec(value);
      current = { value: d, display: d };
      Panel.ans = d;
      Panel.addHistory({ mode: 'programmer', op: 'evaluate', expr: t, base: st.base,
        result: st.base === 'DEC' ? shown : `${shown} (${d})`, value: d });
      justEvaluated = true;
      renderValue();
    } catch (e) { show(e.message, 'error'); }
  }
  function setInput(text) { input.value = text; input.focus(); input.setSelectionRange(text.length, text.length); }
  // After '=', a digit starts over and an operator continues from the result (like Standard).
  function insertText(text, kind = /^[0-9A-F(]/i.test(text.trim()) && !/^\s*(AND|OR|XOR|XNOR|NAND|NOR|MOD|ROL|ROR)\b/.test(text) ? 'digit' : 'operator') {
    if (justEvaluated) setInput(kind === 'operator' ? P.toBase(value, st.base, bits(), st.signed) : '');
    justEvaluated = false;
    const s = input.selectionStart ?? input.value.length;
    input.setRangeText(text, s, input.selectionEnd ?? input.value.length, 'end');
    input.focus();
    preview();
  }
  function negate() { // toggle a minus on the number before the caret
    const caret = input.selectionStart ?? input.value.length, before = input.value.slice(0, caret);
    if (justEvaluated) { setInput(P.toBase(P.wrap(-value, bits(), st.signed), st.base, bits(), st.signed)); preview(); return; }
    // 5 -> -5 -> 5; after an operator 5-3 -> 5-(-3) -> 5-3 (the minus of a subtraction is not the number's sign)
    const m = /\(-([0-9A-F]+)\)$/i.exec(before) ?? /([0-9A-F]+)$/i.exec(before);
    if (!m) return insertText("-", "operator");
    const head = before.slice(0, before.length - m[0].length);
    const sign = !m[0].startsWith('(') && /(?:^|[(+\-*/%&|^~<>]|[A-Z]\s)\s*-$/i.test(head);
    const repl = m[0].startsWith('(') || sign ? m[1] : head.trim() ? `(-${m[1]})` : `-${m[1]}`;
    input.setRangeText(repl, caret - m[0].length - (sign ? 1 : 0), caret, 'end');
    input.focus(); preview();
  }
  function clear() { setInput(''); show(''); value = 0n; justEvaluated = false; renderValue(); }

  // ── Rendering ─────────────────────────────────────────────────────────────
  function renderValue() {
    baseRows.replaceChildren(...BASES.map((b) => {
      const row = h('button', { className: 'pg-base', role: 'radio', onclick: () => setBase(b) },
        h('span', { className: 'pg-base-name', textContent: b }),
        h('span', { className: 'pg-base-val', textContent: P.group(P.toBase(value, b, bits(), st.signed), b) }));
      row.setAttribute('aria-checked', String(b === st.base));
      row.dataset.base = b;
      return row;
    }));
    // One's complement (NOT x) and two's complement (−x = NOT x + 1) at the current word size, in the
    // current base; clicking a row puts that value in the expression.
    for (const [label, v, title] of [["1's comp", ~value, 'One\'s complement: every bit inverted (NOT x)'],
      ["2's comp", -value, 'Two\'s complement: NOT x + 1 (the negation; same as ±)']]) {
      const w = P.wrap(v, bits(), st.signed);
      const row = h('button', { className: 'pg-base pg-comp', title, onclick: () => { setInput(P.toBase(w, st.base, bits(), st.signed)); preview(); } },
        h('span', { className: 'pg-base-name', textContent: label }),
        h('span', { className: 'pg-base-val', textContent: P.group(P.toBase(w, st.base, bits(), st.signed), st.base) }));
      row.dataset.comp = label[0];
      baseRows.append(row);
    }
    if (st.view === 'bits') renderBits();
  }
  function renderBits() {
    const n = bits(), r = P.raw(value, n), rows = [];
    for (let top = n - 1; top >= 0; top -= 16) {
      const nibbles = [];
      for (let nb = top; nb > top - 16 && nb >= 0; nb -= 4) {
        const cells = [];
        for (let i = nb; i > nb - 4; i--) {
          const on = (r >> BigInt(i)) & 1n;
          const b = h('button', { className: 'pg-bit' + (on ? ' on' : ''), textContent: on ? '1' : '0', title: `Bit ${i}`,
            onclick: () => flip(i) });
          b.dataset.bit = i;
          cells.push(b);
        }
        nibbles.push(h('div', { className: 'pg-nibble' }, h('div', { className: 'pg-nibble-bits' }, ...cells), h('span', { textContent: String(nb - 3) })));
      }
      rows.push(h('div', { className: 'pg-bitrow' }, ...nibbles));
    }
    bitGrid.replaceChildren(...rows);
  }
  function flip(i) {
    value = P.wrap(value ^ (1n << BigInt(i)), bits(), st.signed);
    setInput(P.toBase(value, st.base, bits(), st.signed));
    preview();
  }
  const KEYS = [
    ['A', 'A', 'hex'], ['<<', 'lsh', 'op'], ['>>', 'rsh', 'op'], ['C', 'clear', 'act', 'Clear (Esc)'], ['⌫', 'back', 'act', 'Backspace'],
    ['B', 'B', 'hex'], ['(', '(', 'op'], [')', ')', 'op'], ['mod', ' MOD ', 'op', 'Remainder'], ['÷', ' / ', 'op'],
    ['C', 'C', 'hex'], ['7', '7', 'num'], ['8', '8', 'num'], ['9', '9', 'num'], ['×', ' * ', 'op'],
    ['D', 'D', 'hex'], ['4', '4', 'num'], ['5', '5', 'num'], ['6', '6', 'num'], ['−', ' - ', 'op'],
    ['E', 'E', 'hex'], ['1', '1', 'num'], ['2', '2', 'num'], ['3', '3', 'num'], ['+', ' + ', 'op'],
    ['F', 'F', 'hex'], ['+/−', 'negate', 'act', "Negate = two's complement (F9)"], ['0', '0', 'num'], ['.', '.', 'dot', 'Programmer mode works with whole numbers'], ['=', 'equals', 'act', 'Equals (Enter)'],
  ];
  function renderKeys() {
    keys.replaceChildren(...KEYS.map(([label, val, kind, title]) => {
      let text = label;
      if (val === 'lsh' && st.shift === 'rotate') text = 'RoL';
      if (val === 'rsh' && st.shift === 'rotate') text = 'RoR';
      const b = h('button', { textContent: text, title: title ?? '' });
      b.dataset.k = kind === 'hex' ? 'hex-' + val : val.trim() || label;
      if (kind === 'num' || kind === 'hex') b.className = 'digit';
      if (val === 'equals') b.className = 'accent';
      const usable = kind === 'dot' ? false : kind === 'hex' ? st.base === 'HEX'
        : kind === 'num' ? /^[0-9]$/.test(val) && Number(val) < P.RADIX[st.base] : true;
      b.disabled = !usable;
      keep(b);
      b.onclick = () => {
        if (val === 'clear') clear();
        else if (val === 'back') { if (justEvaluated) return clear(); const s = input.selectionStart; if (s > 0) input.setRangeText('', s - 1, s, 'end'); input.focus(); preview(); }
        else if (val === 'negate') negate();
        else if (val === 'equals') equals();
        else if (val === "lsh") insertText(st.shift === 'rotate' ? ' ROL ' : ' << ', 'operator');
        else if (val === "rsh") insertText(st.shift === 'rotate' ? ' ROR ' : ' >> ', 'operator');
        else insertText(val, kind === 'op' && val !== '(' ? 'operator' : 'digit');
      };
      return b;
    }));
  }
  function renderToolbar() {
    const btn = (label, title, onclick, cls = '') => {
      return keep(h('button', { textContent: label, title, onclick, className: cls }));
    };
    const views = [['keypad', 'Keypad'], ['bits', 'Bits'], ['ieee', 'IEEE 754']].map(([v, l]) => {
      const b = btn(l, { keypad: 'Full keypad', bits: 'Bit toggling keypad', ieee: 'IEEE 754 floating point (binary32/binary64)' }[v], () => setView(v), st.view === v ? 'on' : '');
      b.dataset.view = v;
      return b;
    });
    const intOnly = st.view === 'ieee' ? [] : [
      btn(st.word, 'Word size (click to change)', () => setWord(WORDS[(WORDS.indexOf(st.word) + 1) % WORDS.length]), 'pg-word'),
      btn(st.signed ? 'Signed' : 'Unsigned', 'Signed (two\'s complement) or unsigned', () => setSigned(!st.signed), 'pg-signed'),
      btn('Bitwise ▾', 'AND, OR, NOT, NAND, NOR, XOR, XNOR', (e) => fillMenu('bitwise', e.currentTarget)),
      btn('Bit shift ▾', SHIFTS[st.shift], (e) => fillMenu('shift', e.currentTarget)),
    ];
    for (const b of intOnly.slice(2)) b.popoverTargetElement = menu;
    toolbar.replaceChildren(...views, h('span', { className: 'spacer' }), ...intOnly);
  }
  function fillMenu(which, anchor) {
    if (menu.matches(':popover-open')) return; // this click closes it
    const items = which === 'bitwise'
      ? ['AND', 'OR', 'NOT', 'NAND', 'NOR', 'XOR', 'XNOR'].map((op) => h('button', { textContent: op, onclick: () => { menu.hidePopover(); insertText(op === 'NOT' ? 'NOT ' : ` ${op} `, op === 'NOT' ? 'digit' : 'operator'); } }))
      : Object.entries(SHIFTS).map(([k, l]) => {
        const b = h('button', { textContent: l, className: st.shift === k ? 'on' : '', onclick: () => { menu.hidePopover(); set('shift', k); renderKeys(); renderToolbar(); preview(); } });
        b.dataset.shift = k;
        return b;
      });
    items.forEach(keep);
    menu.className = 'cm-menu ' + (which === 'shift' ? 'pg-menu-list' : '');
    menu.replaceChildren(...items);
    const r = anchor.getBoundingClientRect();
    menu.style.left = Math.min(r.left, innerWidth - 290) + 'px'; menu.style.top = (r.bottom + 4) + 'px';
  }

  // ── Settings ──────────────────────────────────────────────────────────────
  const STORE = { base: 'progBase', word: 'progWord', signed: 'progSigned', shift: 'progShift', view: 'progView', ieee: 'ieeeFormat' };
  const set = (k, v) => { st[k] = v; tiny.store.set(STORE[k], v); };
  function setBase(b) {
    if (b === st.base) return;
    try { if (input.value.trim()) input.value = P.convertExpr(input.value, st.base, b, st.word, st.signed); } catch { /* keep text; '=' will explain */ }
    set('base', b);
    renderKeys(); renderValue();
    if (justEvaluated) show(P.group(P.toBase(value, st.base, bits(), st.signed), st.base), 'final'); else preview();
    input.focus();
  }
  function setWord(w) {
    set('word', w);
    value = P.wrap(value, bits(), st.signed);
    if (justEvaluated) { setInput(P.toBase(value, st.base, bits(), st.signed)); show(P.group(P.toBase(value, st.base, bits(), st.signed), st.base), 'final'); justEvaluated = true; }
    else preview();
    renderToolbar(); renderValue();
  }
  function setSigned(s) {
    set('signed', s);
    value = P.wrap(value, bits(), st.signed);
    if (justEvaluated) { show(P.group(P.toBase(value, st.base, bits(), st.signed), st.base), 'final'); } else preview();
    renderToolbar(); renderValue();
  }
  function setView(v) {
    set('view', v);
    keys.hidden = v !== 'keypad'; bitGrid.hidden = v !== 'bits'; intView.hidden = v === 'ieee'; ieee.hidden = v !== 'ieee';
    menu.hidePopover();
    renderToolbar(); renderValue();
    if (v === 'ieee') renderIeee(); else input.focus();
  }

  // ── IEEE 754 view ─────────────────────────────────────────────────────────
  let ieeeBits = 0n, typed = '0.1';
  const ieeeIn = h('input', { className: 'pg-ieee-in', spellcheck: false, autocomplete: 'off', value: typed, 'aria-label': 'Decimal value' });
  const hexIn = h('input', { className: 'pg-ieee-hex', spellcheck: false, autocomplete: 'off', 'aria-label': 'Hex bits' });
  const fmtBar = h('div', { className: 'cm-top' });
  const strip = h('div', { className: 'pg-strip', role: 'group', 'aria-label': 'Sign, exponent and mantissa bits' });
  const info = h('table', { className: 'pg-info' });
  const ieeeErr = h('div', { className: 'mi-error' });
  const presets = h('div', { className: 'cm-structures' });
  ieee.append(fmtBar, h('label', { textContent: 'Decimal value' }), ieeeIn, ieeeErr, presets, strip, h('label', { textContent: 'Hex' }), hexIn, info);
  const PRESETS = [['0.1', '0.1'], ['1', '1'], ['−2.5', '-2.5'], ['π', String(Math.PI)], ['−0', '-0'], ['∞', 'Infinity'], ['NaN', 'NaN'],
    ['Max', 'max'], ['Min normal', 'minNormal'], ['Min subnormal', 'minSub']];
  function special(name) {
    const { e, m } = P.FMT[st.ieee];
    if (name === 'max') return ((1n << BigInt(e)) - 2n) << BigInt(m) | ((1n << BigInt(m)) - 1n);
    if (name === 'minNormal') return 1n << BigInt(m);
    if (name === 'minSub') return 1n;
    return null;
  }
  function fromText(t) {
    typed = t;
    try { ieeeBits = P.floatToBits(P.parseFloatText(t), st.ieee); ieeeErr.textContent = ''; }
    catch (err) { ieeeErr.textContent = err.message; return; }
    renderIeee(false);
  }
  function fromBits(b) {
    ieeeBits = BigInt.asUintN(st.ieee, b);
    typed = null;
    renderIeee(true);
  }
  function renderIeee(updateText = true) {
    const fmt = st.ieee, f = P.fields(ieeeBits, fmt);
    fmtBar.replaceChildren(...[32, 64].map((n) => {
      const b = h('button', { textContent: n === 32 ? 'binary32 (float)' : 'binary64 (double)', className: fmt === n ? 'on' : '',
        onclick: () => { if (n === st.ieee) return; set('ieee', n); typed != null ? fromText(typed) : fromBits(P.floatToBits(P.bitsToFloat(ieeeBits, n === 32 ? 64 : 32), n)); } });
      b.dataset.fmt = n;
      return b;
    }));
    presets.replaceChildren(...PRESETS.map(([l, v]) => h('button', { textContent: l, onclick: () => {
      const b = special(v);
      if (b != null) { fromBits(b); ieeeIn.value = P.exactDecimal(b, fmt).length > 30 ? String(P.bitsToFloat(b, fmt)) : P.exactDecimal(b, fmt); }
      else { ieeeIn.value = v; fromText(v); }
    } })));
    const cells = [];
    for (let i = fmt - 1; i >= 0; i--) {
      const part = i === fmt - 1 ? 'sign' : i >= f.manBits ? 'exp' : 'man';
      const on = (ieeeBits >> BigInt(i)) & 1n;
      const c = h('button', { className: `pg-fbit ${part}${on ? ' on' : ''}`, textContent: on ? '1' : '0', title: `${part === 'sign' ? 'Sign' : part === 'exp' ? 'Exponent' : 'Mantissa'} bit ${i}`,
        onclick: () => fromBits(ieeeBits ^ (1n << BigInt(i))) });
      c.dataset.bit = i;
      cells.push(c);
    }
    strip.replaceChildren(...cells);
    strip.style.setProperty('--cols', fmt === 32 ? 32 : 64);
    const hex = ieeeBits.toString(16).toUpperCase().padStart(fmt / 4, '0');
    if (document.activeElement !== hexIn) hexIn.value = hex;
    const exact = P.exactDecimal(ieeeBits, fmt);
    if (updateText && document.activeElement !== ieeeIn) ieeeIn.value = f.kind.startsWith('NaN') ? 'NaN' : exact.length > 40 ? String(P.bitsToFloat(ieeeBits, fmt)) : exact;
    // stored − typed, only when the value came from a typed decimal
    const err = typed != null && /^[+-]?(\d|\.\d)/.test(typed.trim()) && !f.kind.startsWith('NaN') && !f.kind.endsWith('Infinity')
      ? P.decimalDiff(exact, typed.trim().replace(/^\+/, '')) : null;
    const mant = f.exponent === 0 ? '0.' : '1.';
    const rows = [
      ['Class', f.kind],
      ['Stored value', exact],
      ['Conversion error', err == null ? '—' : err === '0' ? '0 (exact)' : err],
      ['Sign', `${f.sign} (${f.sign ? 'negative' : 'positive'})`],
      ['Exponent', `${f.exponent} − ${f.bias} = ${f.kind === 'Normal' || f.kind === 'Subnormal' ? f.unbiased : '—'}  (bits ${f.exponent.toString(2).padStart(f.expBits, '0')})`],
      ['Mantissa', `${mant}${f.mantissa.toString(2).padStart(f.manBits, '0').replace(/0+$/, '') || '0'}₂  (0x${f.mantissa.toString(16).toUpperCase()})`],
    ];
    info.replaceChildren(...rows.map(([k, v]) => h('tr', {}, h('td', { textContent: k }), h('td', { textContent: v }))));
  }
  ieeeIn.addEventListener('input', () => fromText(ieeeIn.value));
  hexIn.addEventListener('input', () => {
    const t = hexIn.value.trim().replace(/^0x/i, '');
    if (/^[0-9a-f]+$/i.test(t) && t.length <= st.ieee / 4) { ieeeErr.textContent = ''; fromBits(BigInt('0x' + t)); }
    else ieeeErr.textContent = 'Hex bits: up to ' + st.ieee / 4 + ' hex digits';
  });

  // ── Input events ──────────────────────────────────────────────────────────
  input.addEventListener('input', preview);
  // Clicking into the expression or moving the caret after '=' means editing it: keys then insert at the caret.
  input.addEventListener('pointerdown', () => { justEvaluated = false; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); equals(); }
    else if (e.key === 'Escape') { e.preventDefault(); clear(); }
    else if (e.key === 'F9') { e.preventDefault(); negate(); }
    else if (CARET_KEYS.includes(e.key)) justEvaluated = false;
    else if (justEvaluated && e.key.length === 1 && !e.ctrlKey && !e.altKey) {
      if (/[+\-*/%&|^<>]/.test(e.key)) { setInput(P.toBase(value, st.base, bits(), st.signed)); } else setInput('');
      justEvaluated = false;
    }
  });

  const ready = Promise.all(Object.values(STORE).map((k) => tiny.store.get(k))).then(([b, w, s, sh, v, f]) => {
    if (BASES.includes(b)) st.base = b;
    if (WORDS.includes(w)) st.word = w;
    if (typeof s === 'boolean') st.signed = s;
    if (sh in SHIFTS) st.shift = sh;
    if (f === 32 || f === 64) st.ieee = f;
    renderKeys(); fromText(typed);
    setView(['keypad', 'bits', 'ieee'].includes(v) ? v : 'keypad');
  });

  return {
    section, ready, equals, setBase, setWord, setSigned, setView, clear,
    get state() { return { ...st, value, justEvaluated }; },
    ieeeFromText: (t) => { ieeeIn.value = t; fromText(t); },
    ieeeFromHex: (t) => { hexIn.value = t; hexIn.dispatchEvent(new Event('input')); },
    current: () => current,
    insert(text) { // MR / memory click: a whole number, converted to the current base
      if (!/^-?\d+$/.test(String(text))) return show("Memory value isn't a whole number", 'error');
      insertText(P.toBase(BigInt(text), st.base, bits(), st.signed), 'digit');
    },
    onShow: () => (st.view === 'ieee' ? ieeeIn : input).focus(),
    recall(entry) {
      if (entry.base) setBase(entry.base);
      setInput(entry.expr); equals();
    },
  };
})();
