// Conversion (Microsoft Calculator's converter, on Pint) and Constants (CODATA 2022 from SciPy).
// Units and constants live in app/resources/python/units.py; these modules only lay them out.

const Conversion = (() => {
  const section = h('section', { className: 'mode conversion', hidden: true });
  section.dataset.mode = 'conversion';
  $('content').append(section);
  const sel = (id, label) => h('select', { id, 'aria-label': label });
  const category = sel('cvCategory', 'Category'), from = sel('cvFrom', 'From unit'), to = sel('cvTo', 'To unit');
  const value = h('input', { id: 'cvValue', className: 'cv-value', value: '1', spellcheck: false, autocomplete: 'off', 'aria-label': 'Value' });
  const result = h('output', { id: 'cvResult', className: 'cv-value', 'aria-live': 'polite' });
  const swap = h('button', { className: 'cv-swap', title: 'Swap units', textContent: '⇅', onclick: () => { [from.value, to.value] = [to.value, from.value]; value.value = result.dataset.raw || value.value; update(); } });
  const error = h('div', { className: 'cv-error', role: 'alert' });
  const all = h('table', { className: 'cv-all' });
  const typed = h('input', { id: 'cvText', spellcheck: false, autocomplete: 'off', placeholder: '60 mph to km/h · 3 ft + 4 in to cm · 1 kWh', 'aria-label': 'Type a conversion' });
  const typedOut = h('div', { className: 'cv-typed', 'aria-live': 'polite' });
  section.append(
    h('div', { className: 'cv-main' },
      h('label', { className: 'cv-cat' }, 'Category', category),
      h('div', { className: 'cv-row' }, value, from), swap, h('div', { className: 'cv-row' }, result, to), error,
      h('h3', { textContent: 'In every unit' }), all),
    h('div', { className: 'cv-free' }, h('h3', { textContent: 'Any unit' }),
      h('p', { className: 'cv-hint', textContent: 'Type a quantity and a target (to, in, →). Every Pint unit works: prefixes (µF, kΩ), compounds (N·m, km/h), temperatures.' }),
      typed, typedOut));

  // The value memory (MS, Ctrl+M) takes: each input keeps its own, dropped as soon as that input changes, fails or
  // is cleared (review 2026-12-02 #14: an error left the previous answer storable); the input used last wins.
  // value = calculator text WITH the unit when the helper supplies one (#09), so a recalled speed stays a speed.
  let catalog = [], current = null, typedCurrent = null, lastUsed = 'category', timer = 0, seq = 0, typedSeq = 0;
  const unitsOf = (id) => catalog.find((c) => c.id === id)?.units ?? [];
  const label = (sel) => sel.selectedOptions[0]?.textContent ?? '';
  function fillUnits(keep = {}) {
    const units = unitsOf(category.value);
    for (const [s, i] of [[from, 0], [to, Math.min(1, units.length - 1)]]) {
      s.replaceChildren(...units.map(([u, l]) => new Option(l, u)));
      s.value = units.some(([u]) => u === keep[s.id]) ? keep[s.id] : units[i][0];
    }
  }
  const save = () => tiny.store.set('conversion', { category: category.value, from: from.value, to: to.value, value: value.value });

  async function update() {
    clearTimeout(timer);
    const my = ++seq;
    save();
    if (!value.value.trim()) { result.textContent = ''; result.dataset.raw = ''; current = null; all.replaceChildren(); return; } // nothing to record, swap or store
    try {
      const r = await compute({ op: 'convert', action: 'category', category: category.value, from: from.value, expr: value.value });
      if (my !== seq) return;
      const hit = r.values.find(([u]) => u === to.value);
      result.textContent = hit[2]; result.dataset.raw = hit[2];
      current = { value: hit[3] ?? hit[2], display: `${hit[2]} ${label(to)}` };
      error.textContent = '';
      all.replaceChildren(...r.values.map(([u, l, v]) => {
        const tr = h('tr', { title: 'Convert to ' + l, onclick: () => { to.value = u; update(); } }, h('td', { textContent: v }), h('td', { textContent: l }));
        if (u === to.value) tr.className = 'on';
        return tr;
      }));
    } catch (e) {
      if (my !== seq) return;
      result.textContent = ''; result.dataset.raw = ''; current = null;
      error.textContent = e.message || String(e);
    }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(update, 120); };
  value.addEventListener('input', () => { lastUsed = 'category'; current = null; seq++; later(); }); // the old answer no longer applies
  for (const s of [from, to]) s.addEventListener('change', () => { lastUsed = 'category'; update(); });
  category.addEventListener('change', () => { lastUsed = 'category'; fillUnits(); update(); });
  // Enter records the conversion in History (live updates don't).
  value.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    await update();
    if (current) Panel.addHistory({ mode: 'conversion', op: 'convert', expr: `${value.value} ${label(from)} →`, result: current.display, value: current.value,
      state: { category: category.value, from: from.value, to: to.value, value: value.value } });
  });

  async function convertTyped(record = false) {
    const text = typed.value.trim(), my = ++typedSeq;
    typedCurrent = null; lastUsed = 'typed';
    if (!text) { typedOut.replaceChildren(); return; }
    try {
      const r = await compute({ op: 'convert', action: 'text', expr: text });
      if (my !== typedSeq) return; // edited meanwhile: a newer conversion is on its way
      typedOut.className = 'cv-typed';
      typedOut.replaceChildren(h('span', { className: 'muted', textContent: r.input + ' = ' }), h('strong', { textContent: r.result }),
        r.also ? h('span', { className: 'muted', textContent: '  (' + r.also + ')' }) : '');
      typedCurrent = { value: r.calc ?? r.result.split(' ')[0], display: r.result };
      if (record) Panel.addHistory({ mode: 'conversion', op: 'convert', expr: text, result: r.result, value: typedCurrent.value, typed: text });
    } catch (e) {
      if (my !== typedSeq) return;
      typedOut.className = 'cv-typed error';
      typedOut.textContent = e.message || String(e);
    }
  }
  let typedTimer = 0;
  typed.addEventListener('input', () => { lastUsed = 'typed'; typedCurrent = null; typedSeq++; clearTimeout(typedTimer); typedTimer = setTimeout(convertTyped, 200); });
  typed.addEventListener('keydown', (e) => { if (e.key === 'Enter') { lastUsed = 'typed'; clearTimeout(typedTimer); convertTyped(true); } });

  function restore(s) {
    if (catalog.some((c) => c.id === s?.category)) category.value = s.category;
    fillUnits({ cvFrom: s?.from, cvTo: s?.to });
    if (s?.value != null) value.value = s.value;
  }
  const load = pythonData(section.querySelector('.cv-main'), () => Promise.all([compute({ op: 'convert', action: 'catalog', expr: '' }), tiny.store.get('conversion')]).then(([r, saved]) => {
    catalog = r.categories;
    category.replaceChildren(...catalog.map((c) => new Option(c.name, c.id)));
    restore(saved);
    return update();
  }));
  // The list loads when the mode is first shown or asked for (ready, set, recall), not at start: units.py loads Pint
  // and SciPy's constants, and the first calculation shouldn't wait behind that.

  return {
    section, get ready() { return load(); }, convertTyped,
    async set(cat, f, t, v) { await load(); lastUsed = 'category'; category.value = cat; fillUnits({ cvFrom: f, cvTo: t }); value.value = String(v); return update(); },
    current: () => (lastUsed === 'typed' ? typedCurrent : current),
    insert: (text) => { lastUsed = 'category'; value.value = text; update(); },
    async recall(entry) {
      if (entry.typed) { lastUsed = 'typed'; typed.value = entry.typed; convertTyped(); return; }
      try { await load(); } catch { return; } // the mode says why the list didn't load
      lastUsed = 'category'; restore(entry.state); update();
    },
    onShow: () => { load().catch(() => {}); value.focus(); }, // retries a list that failed to load
  };
})();

const Constants = (() => {
  const section = h('section', { className: 'mode constants', hidden: true });
  section.dataset.mode = 'constants';
  $('content').append(section);
  const search = h('input', { id: 'ctSearch', type: 'search', spellcheck: false, autocomplete: 'off', placeholder: 'Search 300+ constants: name, symbol or unit', 'aria-label': 'Search constants' });
  const chips = h('div', { className: 'sy-actions', role: 'toolbar', 'aria-label': 'Show' });
  const info = h('div', { className: 'ct-info' });
  const status = h('div', { className: 'ct-status', role: 'status' });
  const body = h('tbody');
  const table = h('table', { className: 'ct-table' },
    h('thead', {}, h('tr', {}, ...['Symbol', 'Quantity', 'Value', 'Unit', 'Uncertainty', ''].map((t) => h('th', { textContent: t })))), body);
  section.append(h('div', { className: 'ct-top' }, search, chips), info, status, h('div', { className: 'ct-scroll' }, table));

  let rows = [], source = '', show = 'common', selected = null;
  function renderChips() {
    chips.replaceChildren(...[['common', 'Common'], ['all', 'All (CODATA 2022)']].map(([id, text]) => {
      const b = h('button', { textContent: text, className: id === show ? 'on' : '', onclick: () => { show = id; renderChips(); render(); } });
      b.dataset.show = id;
      return b;
    }));
  }
  function addVariable(r) {
    if (r.var) {
      Panel.saveVariable(r.var, r.calc).then(() => { status.textContent = `Added variable ${r.var} = ${r.calc}`; },
        (e) => { status.textContent = e.message || String(e); });
    } else {  // no conventional symbol: open the Variables form with the value filled in, for the user to name it
      Panel.selectTab('variables'); Shell.setPanelOpen(true);
      Panel.newVariable(r.calc);
      status.textContent = `Name the variable for “${r.name}” in the Variables panel`;
    }
  }
  // "k_B" -> k with subscript B
  const symbol = (s = '') => { const [base, sub] = s.split('_'); return sub ? [base, h('sub', { textContent: sub })] : [base]; };
  function render() {
    const q = search.value.trim().toLowerCase();
    const list = q ? rows.filter((r) => [r.name, r.symbol, r.var, r.unit].some((s) => s?.toLowerCase().includes(q)))
      : show === 'common' ? rows.filter((r) => r.symbol) : rows;
    info.textContent = `${list.length} of ${rows.length} constants · ${source} · values in SI units`;
    body.replaceChildren(...list.map((r) => {
      const act = (text, title, fn) => h('button', { textContent: text, title, onclick: (e) => { e.stopPropagation(); fn(); } });
      const tr = h('tr', { onclick: () => { selected = r; for (const x of body.children) x.classList.toggle('sel', x === tr); } },
        h('td', { className: 'ct-sym' }, ...symbol(r.symbol)), h('td', { textContent: r.name }),
        h('td', { className: 'ct-val', textContent: r.value }), h('td', { textContent: r.unit }),
        h('td', { className: 'ct-unc', textContent: r.uncertainty }),
        h('td', { className: 'ct-act' },
          act('Copy', 'Copy the value', () => navigator.clipboard?.writeText(r.value).then(() => { status.textContent = `Copied ${r.value}`; }, () => {})),
          act('Use', 'Insert the value with its unit into Scientific', () => { Shell.setMode('scientific'); Shell.insert(r.calc); }),
          act('+ Variable', 'Save as a named variable', () => addVariable(r))));
      if (r.calc == null) { // no verified calculator spelling of its unit: reuse would drop the unit (review 2026-12-02 #09)
        for (const b of [...tr.querySelectorAll('.ct-act button')].slice(1)) { b.disabled = true; b.title = r.calc_note || 'This unit has no calculator spelling yet'; }
      }
      tr.dataset.name = r.name;
      if (r === selected) tr.classList.add('sel');
      return tr;
    }));
  }
  search.addEventListener('input', render);
  renderChips();
  const load = pythonData(section, () => compute({ op: 'constants', expr: '' }).then((r) => { rows = r.constants; source = r.source; render(); }));

  return {
    section, get ready() { return load(); }, addVariable, // loads on first show or ask, like Conversion's list
    get rows() { return rows; },
    search(text) { search.value = text; render(); },
    setShow(id) { show = id; renderChips(); render(); },
    current: () => (selected ? { value: selected.calc ?? selected.value, display: `${selected.value} ${selected.unit ?? ''}`.trim() } : null), // with its unit (#09)
    insert: (text) => { search.value = text; render(); },
    onShow: () => { load().catch(() => {}); search.focus(); }, // retries a list that failed to load
  };
})();
