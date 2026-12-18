// Physics: formula library (app/resources/python/physics.py). Pick a formula, enter the knowns with units
// ("36 km/h", "2 mA", "25 degC"; bare numbers use the unit shown), choose what to solve for.
// Filter formulas also draw a Bode plot.
const Physics = (() => {
  const section = h('section', { className: 'mode physics', hidden: true });
  section.dataset.mode = 'physics';
  $('content').append(section);
  const search = h('input', { id: 'phSearch', type: 'search', spellcheck: false, autocomplete: 'off', placeholder: 'Search formulas', 'aria-label': 'Search formulas' });
  const list = h('nav', { className: 'ph-list', 'aria-label': 'Formulas' });
  const card = h('div', { className: 'ph-card' });
  section.append(h('div', { className: 'ph-side' }, search, list), card);

  let catalog = { topics: [], formulas: [] }, formula = null, unknown = null, current = null, last = null, lastInput = null;
  const inputs = {}; // formula id -> { var name -> typed text }, kept while the app runs
  const byId = (id) => catalog.formulas.find((f) => f.id === id);

  function renderList() {
    const q = search.value.trim().toLowerCase();
    const match = (f) => !q || [f.name, f.topic, ...(f.vars ?? []).map((v) => v.desc)].some((s) => s.toLowerCase().includes(q));
    const kids = [];
    for (const t of catalog.topics) {
      const fs = catalog.formulas.filter((f) => f.topic === t && match(f));
      if (!fs.length) continue;
      kids.push(h('h3', { textContent: t }));
      for (const f of fs) {
        const b = h('button', { textContent: f.name, onclick: () => open(f.id) });
        b.dataset.id = f.id;
        if (f.id === formula?.id) b.setAttribute('aria-current', 'true');
        kids.push(b);
      }
    }
    list.replaceChildren(...(kids.length ? kids : [h('p', { className: 'muted', textContent: 'No formula matches.' })]));
  }
  search.addEventListener('input', renderList);
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') list.querySelector('button')?.click(); });

  function open(id, opts = {}) {
    const f = byId(id);
    if (!f) return;
    formula = f;
    unknown = opts.unknown ?? (f.vars?.find((v) => !v.const)?.name ?? null);
    if (opts.values) inputs[id] = { ...opts.values };
    tiny.store.set('physics', { id });
    renderList();
    list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    renderCard();
  }

  function renderCard() {
    const f = formula;
    const head = h('div', { className: 'ph-head' }, h('span', { className: 'sy-head', textContent: f.topic }), h('h2', { textContent: f.name }));
    if (f.refs) {
      card.replaceChildren(head, ...f.refs.map(([label, latex]) => h('div', { className: 'ph-ref' }, h('div', { className: 'sy-head', textContent: label }),
        h('div', { className: 'ph-eq' }, mathSpan(latex)))), f.note ? h('p', { className: 'ph-note', textContent: f.note }) : '');
      current = null;
      return;
    }
    const vals = (inputs[f.id] ??= {});
    for (const v of f.vars) if (!v.const && v.default && vals[v.name] == null) vals[v.name] = v.default;
    const rows = f.vars.map((v) => {
      if (v.const) {
        return h('tr', { className: 'const' }, h('td'), h('td', {}, mathSpan(v.latex)), h('td', { textContent: v.desc }),
          h('td', { className: 'ph-constval', textContent: v.value }), h('td'));
      }
      const radio = h('input', { type: 'radio', name: 'phUnknown', checked: v.name === unknown, title: 'Solve for ' + v.name,
        onchange: () => { unknown = v.name; renderCard(); } });
      radio.setAttribute('aria-label', 'Solve for ' + v.desc);
      const isUnknown = v.name === unknown;
      const inp = h('input', { className: 'ph-input', spellcheck: false, autocomplete: 'off', value: isUnknown ? '' : vals[v.name] ?? '',
        placeholder: isUnknown ? '?' : v.unit || 'number', disabled: isUnknown });
      inp.dataset.var = v.name;
      inp.setAttribute('aria-label', v.desc);
      inp.addEventListener('input', () => { vals[v.name] = inp.value; });
      inp.addEventListener('focus', () => { lastInput = inp; });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') solve(); });
      return h('tr', { className: isUnknown ? 'unknown' : '' }, h('td', {}, radio), h('td', {}, mathSpan(v.latex)), h('td', { textContent: v.desc }),
        h('td', {}, inp), h('td', { className: 'ph-unit', textContent: v.unit }));
    });
    const uv = f.vars.find((v) => v.name === unknown);
    const unitIn = h('input', { id: 'phUnit', className: 'ph-input', spellcheck: false, autocomplete: 'off', placeholder: uv.unit || 'no unit', 'aria-label': 'Answer unit' });
    unitIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') solve(); });
    const go = h('button', { id: 'phSolve', className: 'accent sy-run', onclick: () => solve() }, 'Solve for ', mathSpan(uv.latex));
    card.replaceChildren(head, h('div', { className: 'ph-eq' }, mathSpan(f.latex)),
      h('table', { className: 'ph-vars' }, h('tbody', {}, ...rows)),
      h('div', { className: 'sy-runrow' }, go, h('label', { className: 'sy-field' }, 'Answer in', unitIn)),
      h('div', { className: 'ph-result', 'aria-live': 'polite' }));
    current = null;
  }

  async function solve() {
    const f = formula;
    if (!f || f.refs) return;
    const out = card.querySelector('.ph-result');
    const values = {};
    for (const v of f.vars) if (!v.const && v.name !== unknown && (inputs[f.id][v.name] ?? '').trim()) values[v.name] = inputs[f.id][v.name].trim();
    const unit = $('phUnit').value.trim(), go = $('phSolve'), want = unknown; // (the card may be rebuilt while Python works)
    out.replaceChildren(h('div', { className: 'sy-busy', textContent: 'Working…' }));
    go.disabled = true;
    current = null; // the old answer no longer matches what's on screen
    try {
      const r = await compute({ op: 'physics', action: 'solve', expr: f.id, unknown: want, values, unit });
      if (!out.isConnected || unknown !== want) return; // another formula or unknown was picked meanwhile
      last = { ...r, id: f.id, unknown: want };
      render(out, r);
      // Memory gets the answer with its unit (review 2026-12-02 #09: 6 kΩ was stored as 6); calc = null means the helper
      // can't write it as calculator text (a temperature difference), so there's nothing reusable to store.
      const best = r.results[0];
      current = best.calc === null ? null : { value: best.calc ?? best.value, display: best.text };
      Panel.addHistory({ mode: 'physics', op: 'physics', expr: `${f.name}: ${f.vars.find((v) => v.name === want).desc}`, result: r.results.map((x) => x.text).join(', '),
        value: current?.value ?? best.value, id: f.id, unknown: want, values, unit });
    } catch (e) {
      if (out.isConnected) out.replaceChildren(h('div', { className: 'sy-card error', textContent: e.message || String(e) }));
    } finally {
      go.disabled = false;
    }
  }

  function render(out, r) {
    const answers = r.results.map((x) => h('div', { className: 'ph-answer' }, mathSpan(r.latex_unknown), h('span', { textContent: ' = ' + x.text })));
    const copy = h('button', { className: 'icon', title: 'Copy the answer', textContent: '⧉',
      onclick: () => navigator.clipboard?.writeText(r.results.map((x) => x.text).join(', ')).catch(() => {}) });
    const cardEl = h('div', { className: 'sy-card' }, h('div', { className: 'sy-head' }, r.results.length > 1 ? 'Solutions' : 'Answer'),
      ...answers, h('div', { className: 'sy-tools' }, h('span', { className: 'spacer' }), copy));
    if (r.bode) cardEl.append(bodePlot(r.bode));
    for (const old of out.querySelectorAll('.ph-bode')) Plotly.purge(old); // each plot holds a window-resize listener
    out.replaceChildren(cardEl, stepsList(r.steps));
  }

  function bodePlot(b) {
    const div = h('div', { className: 'sy-plot ph-bode' });
    const axis = plotAxis();
    requestAnimationFrame(() => Plotly.react(div, [
      { x: b.f, y: b.mag, name: 'Magnitude (dB)', mode: 'lines', line: { color: tokens.series[0], width: 2.5 } },
      { x: b.f, y: b.phase, name: 'Phase (°)', mode: 'lines', yaxis: 'y2', line: { color: tokens.series[1], width: 2.5 } },
    ], {
      ...plotTheme(), margin: { t: 10, r: 10, b: 40, l: 56 }, height: 360,
      xaxis: { ...axis, type: 'log', anchor: 'y2', title: { text: 'Frequency (Hz)' } }, // ticks under the phase plot
      yaxis: { ...axis, domain: [0.55, 1], title: { text: 'dB' } }, yaxis2: { ...axis, domain: [0, 0.45], title: { text: 'Phase (°)' } },
      legend: { orientation: 'h', y: 1.12 }, showlegend: true,
    }, { displaylogo: false, responsive: true }));
    return div;
  }
  document.addEventListener('skinchange', () => { const out = card.querySelector('.ph-result'); if (last?.bode && out?.querySelector('.ph-bode') && last.id === formula?.id && last.unknown === unknown) render(out, last); });

  const load = pythonData(card, () => Promise.all([compute({ op: 'physics', action: 'catalog', expr: '' }), tiny.store.get('physics')]).then(([c, saved]) => {
    catalog = c;
    renderList();
    open(byId(saved?.id) ? saved.id : catalog.formulas[0].id);
  }));

  return {
    section, get ready() { return load(); }, open, solve, // loads on first show or ask (physics.py brings Pint and SciPy's constants)
    get catalog() { return catalog; }, get formula() { return formula; },
    setValue(name, text) { inputs[formula.id][name] = text; const el = card.querySelector(`[data-var="${name}"]`); if (el) el.value = text; },
    setUnknown(name) { unknown = name; renderCard(); },
    search(text) { search.value = text; renderList(); },
    current: () => current,
    insert: (text) => { if (lastInput && !lastInput.disabled && card.contains(lastInput)) { lastInput.value = text; lastInput.dispatchEvent(new Event('input')); } },
    async recall(entry) {
      try { await load(); } catch { return; } // the mode says why the list didn't load
      open(entry.id, { unknown: entry.unknown, values: entry.values });
      // (the formula may be gone from the library, or the list not loaded yet: then there is nothing to solve —
      // it used to solve whatever formula was showing and record that under this entry)
      if (formula?.id !== entry.id || formula.refs) return;
      if (entry.unit) $('phUnit').value = entry.unit;
      solve();
    },
    onShow: () => { load().catch(() => {}); (card.querySelector('.ph-input:not([disabled])') ?? search).focus(); }, // retries a failed list
  };
})();
