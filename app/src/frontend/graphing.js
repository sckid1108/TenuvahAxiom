// Graphing mode (Desmos-style): a list of expression rows, auto sliders for unknown letters, a Plotly graph
// that resamples on pan/zoom, points of interest, 2D and 3D. One 'graph' call to the helper draws every row
// (row syntax: app/resources/python/graphing.py). State persists in tiny.store 'graph'.
const Graphing = (() => {
  const gd = $('plot');
  // Ranges left null use their default (shown as the field's placeholder). Angles are in the app's angle unit.
  const st = {
    rows: [{ id: 1, text: 'x^3 - 2x' }], sliders: {}, mode: '2d', poi: true, equal: true,
    c2: 'rect', c3: 'rect', // coordinate system per dimension: 2D rect|polar|complex, 3D rect|cyl|sph
    rowView: 'text', // rows shown as text inputs, or drawn as math (edited in the equation editor popup)
    view: { xmin: -10, xmax: 10, ymin: -6, ymax: 6 }, viewC: { xmin: -3, xmax: 3, ymin: -2, ymax: 2 },
    view3d: { xmin: -5, xmax: 5, ymin: -5, ymax: 5 }, zrange: [null, null], rrange: [null, null],
    tmin: null, tmax: null, pmin: null, pmax: null, // parameter t and polar θ; null = 0 … one full turn
    ranges: { cylR: null, cylTh: null, cylZ: null, sphTh: null, sphPh: null },
    units: { x: '', y: '', z: '' }, // axis units from Graph settings; '' = inferred from the rows (the helper reports last.units)
  };
  const coords = () => (st.mode === '2d' ? st.c2 : st.c3);
  const vkey = () => (coords() === 'complex' ? 'viewC' : 'view'); // complex plane keeps its own Re/Im window
  const COORD_NAMES = { rect: 'Rectangular', polar: 'Polar', complex: 'Complex plane', cyl: 'Cylindrical', sph: 'Spherical' };
  const SURFACE_KINDS = ['surface', 'cylz', 'cylr', 'sph'];
  let nextId = 2, inFlight = false, dirty = false, timer = 0, last = null, focusedRow = null;
  const colorOf = (i) => tokens.series[i % tokens.series.length];

  // ── Persistence ───────────────────────────────────────────────────────────
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const { rows, sliders, mode, poi, equal, view, viewC, view3d, zrange, rrange, tmin, tmax, pmin, pmax, c2, c3, ranges, rowView, units } = st;
      tiny.store.set('graph', { rows: rows.map(({ id, text, hidden }) => ({ id, text, hidden })),
        sliders: Object.fromEntries(Object.entries(sliders).map(([k, s]) => [k, { value: s.value, min: s.min, max: s.max, step: s.step, unit: s.unit }])),
        mode, poi, equal, view, viewC, view3d, zrange, rrange, tmin, tmax, pmin, pmax, c2, c3, ranges, rowView, units });
    }, 300);
  }

  // ── Expression rows ───────────────────────────────────────────────────────
  const rowsEl = $('grRows');
  function renderRows() {
    rowsEl.replaceChildren(...st.rows.map((row, i) => {
      const dot = h('button', { className: 'gr-dot' + (row.hidden ? ' off' : ''), title: row.hidden ? 'Show' : 'Hide',
        onclick: () => { row.hidden = !row.hidden; renderRows(); schedule(); save(); } });
      dot.style.setProperty('--c', colorOf(i));
      dot.setAttribute('aria-label', (row.hidden ? 'Show ' : 'Hide ') + (row.text || 'row ' + (i + 1)));
      let input;
      if (st.rowView === 'math') { // drawn as math; a click opens the equation editor
        input = h('div', { className: 'gr-math', tabIndex: 0, role: 'button', title: 'Edit in the equation editor',
          onclick: () => openEditor(row), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openEditor(row); } } });
        const latex = row.text.trim() ? rowLatex(row.text) : null;
        if (latex) input.append(mathSpan(latex)); else input.append(h('span', { className: row.text.trim() ? 'gr-raw' : 'muted', textContent: row.text || 'Click to enter an expression' }));
      } else {
        input = h('input', { className: 'gr-input', value: row.text, spellcheck: false, autocomplete: 'off',
          placeholder: i === 0 ? 'y = x^2,  r = 1 + cos(θ),  (cos t, sin t),  z = x y' : '' });
        input.addEventListener('input', () => { row.text = input.value; schedule(); save(); });
        input.addEventListener('focus', () => { focusedRow = row; });
        input.addEventListener('keydown', (e) => {
          const at = st.rows.indexOf(row);
          if (e.key === 'Enter') { e.preventDefault(); addRow('', at + 1); }
          else if (e.key === 'Backspace' && !input.value && st.rows.length > 1) { e.preventDefault(); removeRow(row, true); }
          else if (e.key === 'ArrowDown' && at < st.rows.length - 1) { e.preventDefault(); focusRow(at + 1); }
          else if (e.key === 'ArrowUp' && at > 0) { e.preventDefault(); focusRow(at - 1); }
        });
      }
      input.setAttribute('aria-label', `Expression ${i + 1}`);
      const edit = h('button', { className: 'icon gr-edit', title: 'Edit in the equation editor (fractions, roots, Greek letters)', textContent: '✎',
        onclick: () => openEditor(row) });
      edit.setAttribute('aria-label', 'Edit expression ' + (i + 1));
      const del = h('button', { className: 'icon gr-del', title: 'Delete', onclick: () => removeRow(row) });
      del.setAttribute('aria-label', 'Delete expression ' + (i + 1));
      del.innerHTML = '<svg><use href="#i-close"/></svg>';
      const status = h('div', { className: 'gr-status' });
      const li = h('li', { className: 'gr-row' }, dot, input, edit, del, status);
      li.dataset.id = row.id;
      return li;
    }));
    renderStatus();
  }
  function renderStatus() {
    for (const li of rowsEl.children) {
      const it = last?.items?.find((x) => String(x.id) === li.dataset.id);
      const s = li.querySelector('.gr-status');
      const offPolar = coords() === 'polar' && st.mode === '2d' && ['implicit', 'complex'].includes(it?.kind);
      s.textContent = !it || it.kind === 'empty' ? '' : it.kind === 'error' ? it.error
        : it.label + (offPolar ? ' — not drawn on polar axes (use rectangular)' : '');
      const unitIssue = it?.kind === 'error' && UNIT_ERROR.test(it.error);
      s.classList.toggle('error', it?.kind === 'error' && !unitIssue);
      s.classList.toggle('warning', unitIssue);
      if (unitIssue) s.textContent = '⚠ ' + it.error;
    }
  }
  const focusRow = (i) => rowsEl.children[i]?.querySelector('input, .gr-math')?.focus();
  // The backend takes at most 30 rows and 50 sliders per request (review 2026-12-02 #13: a 31st row stopped every
  // graph). Adding past 30 is refused; a saved graph with more keeps them all but draws the first 30.
  const MAX_ROWS = 30, MAX_SLIDERS = 50;
  const TOO_MANY = `Graphing draws up to ${MAX_ROWS} rows: delete one to add another`;
  function addRow(text = '', at = st.rows.length) {
    if (st.rows.length >= MAX_ROWS) { $('grError').textContent = TOO_MANY; return false; }
    st.rows.splice(at, 0, { id: nextId++, text });
    renderRows(); focusRow(at); schedule(); save();
    if (st.rowView === 'math' && !text) openEditor(st.rows[at]); // nothing to type into in Math view: open the editor
  }
  // Row text -> LaTeX for the Math display; null when it can't be drawn (shown as text instead).
  const rowLatex = (text) => { try { return MathInput.toLatex(text) || null; } catch { return null; } };
  function removeRow(row, focusPrev = false) {
    const at = st.rows.indexOf(row);
    st.rows.splice(at, 1);
    if (!st.rows.length) st.rows.push({ id: nextId++, text: '' });
    renderRows(); if (focusPrev) focusRow(Math.max(0, at - 1)); schedule(); save();
  }
  $('grAdd').addEventListener('click', () => addRow());

  // ── Sliders (one per unknown letter, like Desmos) ─────────────────────────
  const slidersEl = $('grSliders');
  function renderSliders() {
    slidersEl.replaceChildren(...Object.entries(st.sliders).map(([name, s]) => {
      const num = h('input', { type: 'number', className: 'gr-sval', value: s.value, step: 'any' });
      const range = h('input', { type: 'range', min: s.min, max: s.max, step: s.step, value: s.value });
      const min = h('input', { type: 'number', className: 'gr-slim', value: s.min, step: 'any', title: 'Minimum' });
      const max = h('input', { type: 'number', className: 'gr-slim', value: s.max, step: 'any', title: 'Maximum' });
      const play = h('button', { className: 'icon gr-play', textContent: s.playing ? '⏸' : '▶', title: s.playing ? 'Pause' : 'Animate' });
      const del = h('button', { className: 'icon', title: 'Remove slider', textContent: '×' });
      const unit = h('input', { className: 'gr-sunit', value: s.unit ?? '', placeholder: 'unit', spellcheck: false, autocomplete: 'off',
        title: 'Optional unit of the value, e.g. kΩ, mA, Hz (blank = a plain number)' });
      range.setAttribute('aria-label', `Slider ${name}`);
      unit.setAttribute('aria-label', `Unit of ${name}`);
      unit.addEventListener('change', () => { s.unit = unit.value.trim(); schedule(0); save(); });
      const set = (v) => { s.value = v; num.value = +v.toPrecision(6); range.value = v; schedule(); save(); };
      range.addEventListener('input', () => set(Number(range.value)));
      // (the value first: renderSliders() rebuilds these inputs from s)
      num.addEventListener('change', () => { const v = Number(num.value); if (Number.isFinite(v)) { if (v < s.min) s.min = v; if (v > s.max) s.max = v; s.value = v; renderSliders(); schedule(); save(); } });
      min.addEventListener('change', () => { s.min = Number(min.value); renderSliders(); save(); });
      max.addEventListener('change', () => { s.max = Number(max.value); renderSliders(); save(); });
      play.addEventListener('click', () => { s.playing = !s.playing; s.dir = s.dir || 1; renderSliders(); if (s.playing) animate(); });
      del.addEventListener('click', () => { delete st.sliders[name]; renderSliders(); schedule(); save(); });
      const row = h('div', { className: 'gr-slider' },
        h('div', { className: 'gr-shead' }, h('span', { className: 'gr-sname', textContent: name + ' =' }), num, unit, play, del),
        h('div', { className: 'gr-sbody' }, min, range, max));
      row.dataset.name = name;
      s.ui = { num, range };
      return row;
    }));
  }
  // Animation: one step per finished redraw, bouncing between min and max. One loop at a time (every play click used
  // to start another); it stops while Graphing is hidden and onShow starts it again.
  let animating = 0;
  function animate() { if (!animating) animateStep(); }
  function animateStep() {
    animating = 0;
    const playing = Object.values(st.sliders).filter((s) => s.playing);
    if (!playing.length || gd.closest('.mode').hidden) return;
    if (!inFlight) {
      for (const s of playing) {
        const step = (s.max - s.min) / 100;
        let v = s.value + s.dir * step;
        if (v > s.max || v < s.min) { s.dir = -s.dir; v = Math.min(s.max, Math.max(s.min, v)); }
        s.value = v; s.ui.num.value = +v.toPrecision(4); s.ui.range.value = v;
      }
      request();
    }
    animating = requestAnimationFrame(animateStep);
  }
  function addSliders(r) {
    const userVars = new Set(Panel.variables().map((v) => v.name));
    let added = false;
    for (const it of r.items) for (const p of it.params ?? []) {
      if (!st.sliders[p] && !userVars.has(p)) { st.sliders[p] = { value: 1, min: -10, max: 10, step: 0.01 }; added = true; }
    }
    if (added) { renderSliders(); save(); }
    const used = new Set(r.items.flatMap((it) => it.params ?? []));
    for (const el of slidersEl.children) el.classList.toggle('unused', !used.has(el.dataset.name));
  }

  // ── Requests ──────────────────────────────────────────────────────────────
  function schedule(ms = 60) { clearTimeout(timer); timer = setTimeout(() => { timer = 0; request(); }, ms); }
  async function request() {
    if (inFlight) { dirty = true; return; }
    inFlight = true;
    try {
      const rect2d = st.mode === '2d' && coords() === 'rect'; // log/dB axes and points of interest are rectangular-2D only
      const pair = (a, b) => (a != null && b != null ? [a, b] : null);
      const rows = st.rows.slice(0, MAX_ROWS);
      // Only sliders in use (stale ones stay in the list but aren't sent), at most 50: a drawn row mentions the letter,
      // or the last reply used it (a letter can come in through a saved variable the row uses)
      const used = new Set(last?.items?.flatMap((it) => it.params ?? []) ?? []);
      const mentions = (name) => used.has(name) || rows.some((row) => new RegExp(`(?<![\\wͰ-Ͽ])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\wͰ-Ͽ])`, 'u').test(row.text));
      const sliders = Object.entries(st.sliders).filter(([name]) => mentions(name)).slice(0, MAX_SLIDERS);
      const r = await compute({
        op: 'graph', items: rows.map(({ id: rid, text, hidden }) => ({ id: rid, text, hidden: !!hidden })),
        coords: coords(), view: st[vkey()], view3d: st.view3d,
        xscale: rect2d ? $('xscale').value : 'linear', yscale: rect2d ? $('yscale').value : 'linear',
        trange: pair(st.tmin, st.tmax), polar: pair(st.pmin, st.pmax), ranges: st.ranges,
        analysis: st.poi && rect2d,
        sliders: sliders.map(([name, s]) => ({ name, value: s.value, unit: s.unit ?? '' })), units: st.units,
      });
      const first3d = r.items.some((it) => [...SURFACE_KINDS, 'param3'].includes(it.kind) && !last?.items?.some((o) => o.id === it.id && o.kind === it.kind));
      last = r;
      addSliders(r);
      if (first3d && st.mode === '2d') { setMode('3d'); return; } // a new surface switches to 3D
      draw();
      renderStatus();
      renderEditorStatus();
      for (const el of $('grUnits').querySelectorAll('input')) el.placeholder = r.units?.[el.dataset.axis]?.unit ?? 'none'; // inferred units
      $('grError').textContent = st.rows.length > MAX_ROWS ? `Only the first ${MAX_ROWS} of ${st.rows.length} rows are drawn: delete some to draw the rest` : '';
    } catch (e) {
      $('grError').textContent = e.message || String(e);
      editorFailed(e.message || String(e));
    } finally {
      inFlight = false;
      if (dirty) { dirty = false; request(); }
    }
  }

  // ── Drawing ───────────────────────────────────────────────────────────────
  let drawing = false;
  function draw() {
    if (!last) return;
    const t = tokens, colorById = Object.fromEntries(st.rows.map((r, i) => [String(r.id), colorOf(i)]));
    const hiddenIds = new Set(st.rows.filter((r) => r.hidden).map((r) => String(r.id)));
    const axis = { ...plotAxis(), linecolor: t.fg + '44', color: t.fg };
    const traces = [], images = [];
    const polar = st.mode === '2d' && coords() === 'polar';
    const U = last.units ?? {}, dbY = st.mode === '2d' && coords() === 'rect' && $('yscale').value.startsWith('db');
    // Axis units: SI-prefixed ticks (4.7kΩ, 220mV) for a plain named unit, else the number + unit
    const hv = (a, v = a, p = 6) => (a === 'y' && dbY ? `%{y:.4g} dB${U.y?.unit ?? ''}` : !U[a] ? `%{${v}:.${p}g}`
      : U[a].si ? `%{${v}:.${p}~s}${U[a].unit}` : `%{${v}:.${p}g} ${U[a].unit}`);
    const ticks = (a) => (!U[a] || (a === 'y' && dbY) ? {} : U[a].si ? { tickformat: '~s', ticksuffix: U[a].unit } : { ticksuffix: ' ' + U[a].unit });
    // Polar graph paper: anything sampled as (x, y) is shown as (r, θ°); a negative r lands opposite, as it should.
    const toPolar = (xs, ys) => ({ r: xs.map((x, i) => (x == null || ys[i] == null ? null : Math.hypot(x, ys[i]))),
      theta: xs.map((x, i) => (x == null || ys[i] == null ? null : Math.atan2(ys[i], x) * 180 / Math.PI)) });
    for (const it of last.items) {
      const color = colorById[String(it.id)], name = st.rows.find((r) => String(r.id) === String(it.id))?.text ?? '';
      if (hiddenIds.has(String(it.id))) continue;
      const hover = `(${hv('x')}, ${hv('y')})<extra>${name.replace(/</g, '&lt;')}</extra>`;
      if (polar) {
        if (['function', 'xofy', 'polar', 'param2', 'point'].includes(it.kind)) {
          traces.push({ type: 'scatterpolar', ...toPolar(it.x, it.y), mode: it.kind === 'point' ? 'markers' : 'lines',
            line: { color, width: 2.5 }, marker: { color, size: 10 },
            hovertemplate: `r = ${hv('x', 'r')}, θ = %{theta:.4g}°<extra>${name.replace(/</g, '&lt;')}</extra>` });
        }
      } else if (st.mode === '2d') {
        if (['function', 'xofy', 'polar', 'param2'].includes(it.kind)) traces.push({ x: it.x, y: it.y, mode: 'lines', line: { color, width: 2.5 }, hovertemplate: hover });
        else if (it.kind === 'point') traces.push({ x: it.x, y: it.y, mode: 'markers', marker: { color, size: 10 }, hovertemplate: hover });
        else if (it.kind === 'implicit') traces.push({ type: 'contour', x: it.x, y: it.y, z: it.z, showscale: false, hoverinfo: 'skip',
          contours: { start: 0, end: 0, size: 1, coloring: 'lines' }, line: { color, width: 2.5 }, colorscale: [[0, color], [1, color]] });
        else if (it.kind === 'complex') images.push({ source: it.image, xref: 'x', yref: 'y', x: it.x0, y: it.y1, sizex: it.x1 - it.x0, sizey: it.y1 - it.y0, sizing: 'stretch', layer: 'below' });
      } else if (SURFACE_KINDS.includes(it.kind)) { // z = f(x, y) has 1-D x/y; cylindrical/spherical are x/y/z grids
        traces.push({ type: 'surface', x: it.x, y: it.y, z: it.z, showscale: false, opacity: 0.95,
          colorscale: [[0, t.series[(st.rows.findIndex((r) => String(r.id) === String(it.id)) + 1) % t.series.length]], [1, color]],
          hovertemplate: `(${hv('x', 'x', 4)}, ${hv('y', 'y', 4)}, ${hv('z', 'z', 4)})<extra></extra>` });
      } else if (it.kind === 'param3') {
        traces.push({ type: 'scatter3d', mode: 'lines', x: it.x, y: it.y, z: it.z, line: { color, width: 5 } });
      }
    }
    if (st.mode === '2d' && coords() === 'rect' && st.poi && last.poi) {
      const label = { root: 'Root', min: 'Minimum', max: 'Maximum', intersection: 'Intersection', 'y-intercept': 'y-intercept' };
      const pts = last.poi.filter((p) => !p.ids.some((i) => hiddenIds.has(String(i))));
      traces.push({ x: pts.map((p) => p.x), y: pts.map((p) => p.y), mode: 'markers', name: 'poi',
        marker: { size: 9, color: t.bg, line: { color: t.fg, width: 2 } },
        text: pts.map((p) => label[p.kind]), hovertemplate: `%{text}<br>(${hv('x')}, ${hv('y')})<extra></extra>` });
    }
    const rect2d = st.mode === '2d' && coords() === 'rect', complex = st.mode === '2d' && coords() === 'complex';
    const xlog = rect2d && $('xscale').value === 'log', ylog = rect2d && $('yscale').value === 'log';
    const db = rect2d && $('yscale').value.startsWith('db');
    const toAxis = (lo, hi, log) => (log ? [Math.log10(lo), Math.log10(hi)] : [lo, hi]);
    const layout = {
      ...plotTheme(), showlegend: false, uirevision: 'graph-' + coords(),
      margin: { t: 16, r: 16, b: 36, l: 48 }, hovermode: 'closest', dragmode: st.mode === '2d' ? 'pan' : 'turntable',
      images,
    };
    const set = (pr) => (pr[0] != null && pr[1] != null ? { range: pr } : { autorange: true });
    if (polar) {
      const pax = { gridcolor: plotAxis().gridcolor, linecolor: t.fg + '44', color: t.fg };
      layout.polar = { bgcolor: t.bg, radialaxis: { ...pax, ...ticks('x'), ...set(st.rrange) },
        angularaxis: { ...pax, thetaunit: 'degrees', direction: 'counterclockwise', rotation: 0 } };
    } else if (st.mode === '2d') {
      const v = st[vkey()];
      Object.assign(layout, {
        xaxis: { ...axis, ...ticks('x'), type: xlog ? 'log' : 'linear', range: toAxis(v.xmin, v.xmax, xlog), title: { text: complex ? 'Re z' : '' } },
        yaxis: { ...axis, ...ticks('y'), type: ylog ? 'log' : 'linear', range: toAxis(v.ymin, v.ymax, ylog),
          title: { text: db ? 'dB' + (U.y?.unit ?? '') : complex ? 'Im z' : '' }, // dBV: decibels relative to 1 V
          ...((st.equal || complex) && !xlog && !ylog && !db && (U.x?.unit ?? '') === (U.y?.unit ?? '') ? { scaleanchor: 'x', scaleratio: 1 } : {}) },
      });
    } else {
      const ax = { ...axis, backgroundcolor: t.bg, showbackground: true };
      layout.scene = { xaxis: { ...ax, ...ticks('x'), title: { text: 'x' } }, yaxis: { ...ax, ...ticks('y'), title: { text: 'y' } },
        zaxis: { ...ax, ...ticks('z'), title: { text: 'z' }, ...set(st.zrange) }, aspectmode: 'cube', bgcolor: t.bg };
    }
    drawing = true;
    Plotly.react(gd, traces, layout, { responsive: true, displaylogo: false, scrollZoom: true,
      modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d', 'toImage'] }).then(() => {
      drawing = false;
      hookPlot(); // .on() exists only once Plotly has drawn into the element
      syncView(); // equal axes may widen the y range: sample what is actually shown
    }, () => { drawing = false; });
  }
  // Read the shown ranges back; resample when they differ from what was sampled.
  function syncView() {
    if (st.mode !== '2d' || coords() === 'polar' || !gd._fullLayout?.xaxis) return;
    const xl = gd._fullLayout.xaxis, yl = gd._fullLayout.yaxis;
    const back = (r, log) => (log ? r.map((v) => 10 ** v) : r);
    const [xmin, xmax] = back(xl.range, xl.type === 'log'), [ymin, ymax] = back(yl.range, yl.type === 'log');
    const v = st[vkey()], tol = (a, b) => Math.abs(a - b) > 1e-6 * Math.max(1, Math.abs(b - a), v.xmax - v.xmin);
    if ([xmin, xmax, ymin, ymax].every(Number.isFinite) && (tol(xmin, v.xmin) || tol(xmax, v.xmax) || tol(ymin, v.ymin) || tol(ymax, v.ymax))) {
      st[vkey()] = { xmin, xmax, ymin, ymax };
      schedule(30); save(); syncDialog();
    }
  }
  function hookPlot() {
    if (gd._axiomHooked) return;
    gd._axiomHooked = true;
    gd.on('plotly_relayout', (ev) => {
      if (drawing) return;
      if (ev['xaxis.autorange'] || ev['yaxis.autorange']) { resetView(); return; }
      syncView();
    });
  }
  document.addEventListener('skinchange', draw);
  window.addEventListener('resize', () => { if (!gd.closest('.mode').hidden) setTimeout(syncView, 50); });

  // ── Toolbar ───────────────────────────────────────────────────────────────
  const plotAspect = () => { const { width = 800, height = 600 } = gd.getBoundingClientRect(); return height / Math.max(width, 1); };
  function resetView() {
    const aspect = plotAspect();
    if (st.mode === '3d') { st.view3d = { xmin: -5, xmax: 5, ymin: -5, ymax: 5 }; st.zrange = [null, null]; }
    else if (coords() === 'polar') st.rrange = [null, null];
    else if (coords() === 'complex') st.viewC = { xmin: -3, xmax: 3, ymin: -3 * aspect, ymax: 3 * aspect };
    else {
      st.view = { xmin: -10, xmax: 10, ymin: -10 * aspect, ymax: 10 * aspect };
      if ($('xscale').value === 'log') Object.assign(st.view, { xmin: 0.01, xmax: 100 });
      if ($('yscale').value === 'log') Object.assign(st.view, { ymin: 0.01, ymax: 100 });
      if ($('yscale').value.startsWith('db')) Object.assign(st.view, { ymin: -80, ymax: 20 });
    }
    draw(); schedule(); save(); syncDialog();
  }
  // Polar and Cartesian (and 2D and 3D) layouts don't morph cleanly in Plotly; purge drops the listeners too.
  const freshPlot = () => { Plotly.purge(gd); gd._axiomHooked = false; };
  function setMode(m) {
    st.mode = m;
    for (const b of document.querySelectorAll('.gr-toolbar .gr-mode button[data-mode]')) b.classList.toggle('on', b.dataset.mode === m);
    freshPlot(); renderCoords(); renderStatus(); draw(); schedule(0); save();
  }
  function setCoords(c) {
    if (st.mode === '2d') st.c2 = c; else st.c3 = c;
    freshPlot(); renderCoords(); renderStatus(); draw(); schedule(0); save();
  }
  function renderCoords() {
    $('grCoordsBtn').textContent = COORD_NAMES[coords()];
    renderChips();
    $('grPoi').hidden = !(st.mode === '2d' && coords() === 'rect');
    syncDialog();
    if (editing) refreshEditorSystem(); // e.g. a surface row switched to 3D while editing
  }
  for (const b of document.querySelectorAll('.gr-toolbar .gr-mode button[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
  $('grPoi').addEventListener('click', () => { st.poi = !st.poi; $('grPoi').classList.toggle('on', st.poi); schedule(0); save(); });
  $('grReset').addEventListener('click', resetView);

  // ── Settings dialog: dimension, coordinate system, its ranges (with defaults), axes ──
  const PI = Math.PI;
  const turn = () => ({ deg: 360, grad: 400 }[$('angle').value] ?? 2 * PI); // one full turn in the angle unit
  const unitName = () => ({ deg: 'degrees', grad: 'gradians' }[$('angle').value] ?? 'radians');
  const num = (v) => String(+Number(v).toPrecision(6));
  const angleText = (v) => {
    if ($('angle').value !== 'rad') return num(v);
    const k = +(v / PI).toPrecision(10);
    return k === 0 ? '0' : k === 1 ? 'π' : k === -1 ? '−π' : Number.isInteger(k) ? k + 'π' : Number.isInteger(2 * k) ? (2 * k) + 'π/2' : num(v);
  };
  const fmt = (v, angle) => (v == null ? 'auto' : angle ? angleText(v) : num(v));
  // "2π", "pi/2", "−π", "1.5", "1e-3" -> number; "" -> null; anything else -> NaN
  function parseNum(s) {
    s = String(s).trim().replace(/\s+/g, '').replace(/−/g, '-');
    if (!s) return null;
    if (Number.isFinite(Number(s))) return Number(s);
    const m = /^(-?)(\d*\.?\d*)\*?(π|pi)(?:\/(\d*\.?\d+))?$/i.exec(s);
    return m ? (m[1] ? -1 : 1) * (m[2] ? Number(m[2]) : 1) * PI / (m[4] ? Number(m[4]) : 1) : NaN;
  }
  const PREFIX = { q: -30, r: -27, y: -24, z: -21, a: -18, f: -15, p: -12, n: -9, µ: -6, μ: -6, u: -6, m: -3, '': 0,
    k: 3, M: 6, G: 9, T: 12, P: 15, E: 18, Z: 21, Y: 24, R: 27, Q: 30 };
  function parseIn(s, a) { // "20 ms" on an s axis -> 0.02 (prefixed forms of the axis unit); else parseNum
    const u = a && last?.units?.[a];
    const m = u?.si && new RegExp(`^(.*?)\\s*([qryzafpnµμumkMGTPEZYRQ]?)${u.unit}$`).exec(String(s).trim());
    if (!m) return parseNum(s);
    const v = parseNum(m[1]);
    return v == null || Number.isNaN(v) ? NaN : v * 10 ** PREFIX[m[2]];
  }
  const HELP = {
    '2drect': 'Bare rows: f(x) means y = f(x). Also x = f(y), r = f(θ), (x(t), y(t)), points (a, b), implicit F(x, y) = G(x, y) and w = f(z).',
    '2dpolar': 'Polar graph paper. Bare rows: f(θ) means r = f(θ). Functions, parametric curves and points are drawn too; implicit curves and complex rows need rectangular.',
    '2dcomplex': 'Bare rows: f(z) is drawn by domain colouring of w = f(z): hue = argument, bright rings where |w| doubles, zeros dark, poles bright.',
    '3drect': 'Bare rows: f(x, y) means z = f(x, y). Also (x(t), y(t), z(t)) space curves.',
    '3dcyl': 'Bare rows: f(r, θ) means z = f(r, θ) (r^2 is a paraboloid). r = f(θ, z) wraps around the z-axis (r = 2 is a cylinder). x and y rows still work.',
    '3dsph': 'Bare rows: f(θ, φ) means r = f(θ, φ), ISO convention: θ from the +z axis, φ around it from +x (r = 1 is the unit sphere).',
  };
  // One entry per range: get/set the stored pair, numeric defaults (null = automatic), angle = in the angle unit,
  // required = can't be blank (blank means "back to the default").
  function fields() {
    const T = turn(), aspect = plotAspect();
    const view = (key, a, b, def) => ({ def, required: true, get: () => [st[key][a], st[key][b]],
      set: ([lo, hi]) => { st[key] = { ...st[key], [a]: lo, [b]: hi }; } });
    const pair = (ka, kb, def) => ({ def, get: () => [st[ka], st[kb]], set: ([lo, hi]) => { st[ka] = lo; st[kb] = hi; } });
    const arr = (key, def) => ({ def, get: () => st[key], set: (v) => { st[key] = v; } });
    const rng = (key, def) => ({ def, get: () => st.ranges[key] ?? [null, null],
      set: ([lo, hi]) => { st.ranges[key] = lo == null && hi == null ? null : [lo, hi]; } });
    const t = { sym: 't', angle: true, ...pair('tmin', 'tmax', [0, T]),
      tip: `Parameter range for ${st.mode === '2d' ? '(x(t), y(t))' : '(x(t), y(t), z(t))'} curves (one full turn draws a whole circle).` };
    return {
      '2drect': [
        { sym: 'x', axis: 'x', ...view('view', 'xmin', 'xmax', [-10, 10]), tip: 'Left and right edges of the graph. Panning, zooming and ⌂ change them too.' },
        { sym: 'y', axis: 'y', ...view('view', 'ymin', 'ymax', [-10 * aspect, 10 * aspect]), tip: 'Bottom and top edges. With equal axis scales the graph may widen this to keep circles round.' },
        t],
      '2dpolar': [
        { sym: 'θ', angle: true, ...pair('pmin', 'pmax', [0, T]), tip: 'Angle range for r = f(θ) rows, counter-clockwise from the +x axis.' },
        { sym: 'r', axis: 'x', ...arr('rrange', [null, null]), tip: 'Radial axis range (the rings). Blank fits the curves. A negative r is drawn on the opposite side.' },
        t],
      '2dcomplex': [
        { sym: 'Re z', ...view('viewC', 'xmin', 'xmax', [-3, 3]), tip: 'Real-part range: the left and right edges of the coloured plane. Panning and zooming change it too.' },
        { sym: 'Im z', ...view('viewC', 'ymin', 'ymax', [-3 * aspect, 3 * aspect]), tip: 'Imaginary-part range: the bottom and top edges.' }],
      '3drect': [
        { sym: 'x', ...view('view3d', 'xmin', 'xmax', [-5, 5]), tip: 'x range sampled for z = f(x, y) surfaces.' },
        { sym: 'y', ...view('view3d', 'ymin', 'ymax', [-5, 5]), tip: 'y range sampled for z = f(x, y) surfaces.' },
        { sym: 'z', ...arr('zrange', [null, null]), tip: 'Visible height. Blank fits the surfaces; set it to clip tall peaks and asymptotes.' },
        t],
      '3dcyl': [
        { sym: 'r', ...rng('cylR', [0, 5]), tip: 'Radius range for z = f(r, θ). From 0 gives a full disc; a larger start leaves a hole in the middle.' },
        { sym: 'θ', angle: true, ...rng('cylTh', [0, T]), tip: 'Angle around the z-axis, counter-clockwise from +x. Less than a full turn cuts out a wedge.' },
        { sym: 'z', ...rng('cylZ', [-5, 5]), tip: 'Height range for r = f(θ, z) rows (r = 2 draws a cylinder this tall).' },
        { sym: 'z axis', ...arr('zrange', [null, null]), tip: 'Visible height. Blank fits the surfaces.' }],
      '3dsph': [
        { sym: 'θ', angle: true, ...rng('sphTh', [0, T / 2]), tip: 'Polar angle from the +z axis (ISO 80000-2): 0 is the top, half a turn the bottom; up to a quarter turn draws the upper hemisphere.' },
        { sym: 'φ', angle: true, ...rng('sphPh', [0, T]), tip: 'Azimuth in the xy-plane, counter-clockwise from +x. Less than a full turn cuts out a wedge.' }],
    }[st.mode + coords()];
  }
  function renderDialog() {
    for (const b of document.querySelectorAll('.gr-dim button')) b.classList.toggle('on', b.dataset.dim === st.mode);
    const options = st.mode === '2d' ? ['rect', 'polar', 'complex'] : ['rect', 'cyl', 'sph'];
    $('grCoords').replaceChildren(...options.map((c) => new Option(COORD_NAMES[c], c)));
    $('grCoords').value = coords();
    $('grCoordsHelp').textContent = HELP[st.mode + coords()];
    $('grAxes').hidden = !(st.mode === '2d' && coords() === 'rect');
    const fs = fields();
    $('grRanges').replaceChildren(...fs.map((f) => {
      const tip = `${f.tip} Default: ${f.def[0] == null ? 'automatic' : `${fmt(f.def[0], f.angle)} to ${fmt(f.def[1], f.angle)}`}${f.angle ? ` (${unitName()})` : ''}.`;
      const [lo, hi] = f.get();
      const input = (v, d, end) => {
        const el = h('input', { type: 'text', inputMode: 'decimal', spellcheck: false, autocomplete: 'off',
          value: v == null ? '' : fmt(v, f.angle), placeholder: fmt(d, f.angle), title: `${f.sym} ${end}: ${tip}` });
        el.dataset.sym = f.sym; el.dataset.end = end;
        el.setAttribute('aria-label', `${f.sym} ${end}`);
        return el;
      };
      const a = input(lo, f.def[0], 'from'), b = input(hi, f.def[1], 'to');
      const err = h('span', { className: 'gr-rerr', role: 'alert' });
      const apply = () => {
        let [l, u] = [parseIn(a.value, f.axis), parseIn(b.value, f.axis)];
        if (Number.isNaN(l) || Number.isNaN(u)) { err.textContent = `Enter a number${last?.units?.[f.axis]?.si ? ` (or with a unit: 20 m${last.units[f.axis].unit})` : ''}, or a multiple of π such as 2π or π/2`; return; }
        if (l == null && u != null) l = f.def[0];
        if (u == null && l != null) u = f.def[1];
        if (f.required && l == null) [l, u] = f.def;
        if (l != null && u != null && !(l < u)) { err.textContent = '“from” must be less than “to”'; return; }
        err.textContent = '';
        f.set([l, u]);
        draw(); schedule(0); save();
      };
      a.addEventListener('change', apply); b.addEventListener('change', apply);
      return h('div', { className: 'gr-range', title: tip }, h('span', { className: 'gr-rsym', textContent: f.sym }),
        h('span', { className: 'muted', textContent: 'from' }), a, h('span', { className: 'muted', textContent: 'to' }), b, err);
    }));
    $('grAngleNote').textContent = fs.some((f) => f.angle) ? `Angles are in ${unitName()} (Settings → Angle unit). π works: 2π, π/2.` : '';
    renderUnits();
  }
  // Axis units: blank = inferred from the rows (shown as the placeholder)
  const UNIT_AXES = { '2drect': [['x', 'x'], ['y', 'y']], '2dpolar': [['r', 'x']], '2dcomplex': [],
    '3drect': [['x', 'x'], ['y', 'y'], ['z', 'z']], '3dcyl': [['x, y, r', 'x'], ['z', 'z']], '3dsph': [['r', 'x']] };
  function renderUnits() {
    const axes = UNIT_AXES[st.mode + coords()];
    $('grUnitsBox').hidden = !axes.length;
    $('grUnits').replaceChildren(...axes.map(([sym, a]) => {
      const el = h('input', { type: 'text', spellcheck: false, autocomplete: 'off', value: st.units[a] ?? '',
        placeholder: last?.units?.[a]?.unit ?? 'none', title: `Unit of the ${sym} axis, e.g. s, ms, V, kΩ, Hz. Blank = inferred from the rows.` });
      el.dataset.axis = a;
      el.setAttribute('aria-label', `${sym} axis unit`);
      el.addEventListener('change', () => { st.units[a] = el.value.trim(); schedule(0); save(); });
      return h('div', { className: 'gr-range' }, h('span', { className: 'gr-rsym', textContent: sym }), el);
    }));
  }
  // (not while a range is being typed: rebuilding the fields dropped the focus and the keystrokes)
  function syncDialog() { if ($('grSettings').open && !$('grRanges').contains(document.activeElement)) renderDialog(); }
  function openSettings() { renderDialog(); if (!$('grSettings').open) $('grSettings').showModal(); }
  $('grSettingsBtn').addEventListener('click', openSettings);
  $('grCoordsBtn').addEventListener('click', openSettings);
  for (const b of document.querySelectorAll('.gr-dim button')) b.addEventListener('click', () => setMode(b.dataset.dim));
  $('grCoords').addEventListener('change', () => setCoords($('grCoords').value));
  $('grDefaults').addEventListener('click', () => {
    for (const f of fields()) f.set(f.required ? f.def : [null, null]);
    draw(); schedule(0); save(); renderDialog();
  });
  for (const id of ['xscale', 'yscale']) {
    $(id).addEventListener('change', () => { tiny.store.set(id, $(id).value); resetView(); });
  }
  $('grEqual').addEventListener('change', () => { st.equal = $('grEqual').checked; draw(); save(); });
  document.addEventListener('settingschange', ({ detail }) => {
    if (!['angle', 'bits'].includes(detail)) return;
    if (detail === 'angle') { // angle ranges were typed in the old unit (0 … 6.283 would be a sliver in degrees): back to the defaults
      st.pmin = st.pmax = null;
      Object.assign(st.ranges, { cylTh: null, sphTh: null, sphPh: null });
      save();
    }
    schedule(); syncDialog();
  });
  document.addEventListener('variableschange', () => schedule(0)); // a variable was saved or deleted in the side panel

  // ── Variable chips: the current coordinate system's variables + a few symbols ──
  const VARS = { '2drect': ['x', 'y', 't'], '2dpolar': ['θ', 't'], '2dcomplex': ['z', 'i'], '3drect': ['x', 'y', 'z', 't'],
    '3dcyl': ['r', 'θ', 'z'], '3dsph': ['θ', 'φ'] };
  const VAR_TIP = { x: 'x', y: 'y', z: 'z', t: 'parameter t (curves)', r: 'radius r', i: 'imaginary unit i', θ: 'angle θ (theta)', φ: 'azimuth φ (phi)' };
  const VAR_TIP_SYS = { '2dcomplex': { z: 'complex variable z = x + iy' }, '3dsph': { θ: 'polar angle θ from +z (theta)' } };
  const VAR_LATEX = { θ: '\\theta', φ: '\\phi' };
  // [label, text (#? = caret), LaTeX, tooltip]
  const SYMS = [['π', 'π', '\\pi', 'pi'], ['√', 'sqrt(#?)', '\\sqrt{#?}', 'Square root'], ['^', '^', '^{#?}', 'Power'],
    ['|x|', 'abs(#?)', '\\left|#?\\right|', 'Absolute value'], ['( )', '(#?)', '\\left(#?\\right)', 'Brackets']];
  const UNIT_CHIPS = [['V', 'volt'], ['A', 'ampere'], ['Ω', 'ohm'], ['W', 'watt'], ['F', 'farad'], ['H', 'henry'], ['Hz', 'hertz'], ['s', 'second'], ['m', 'metre']]
    .map(([u, name]) => [u, ' ' + u, unitLatex(u), `Insert the unit ${u} (${name}) after a number or ")". Add a prefix by typing it: kΩ, mA, µF`]);
  function chipButtons(insert, varsOnly = false) { // varsOnly: the editor, whose palette has the symbols and units
    const sys = st.mode + coords();
    const vars = VARS[sys].map((v) => [v, v, VAR_LATEX[v] ?? v, `Insert ${VAR_TIP_SYS[sys]?.[v] ?? VAR_TIP[v]}`]);
    return [...vars, ...(varsOnly ? [] : [...SYMS, ...UNIT_CHIPS])].map(([label, text, latex, tip], k) => {
      const cls = k < vars.length ? 'var' : k >= vars.length + SYMS.length ? 'unit' : '';
      return keep(h('button', { type: 'button', textContent: label, title: tip, className: cls, onclick: () => insert(text, latex) }));
    });
  }
  // Insert into the text row that has (or last had) the caret.
  function insertInRow(text) {
    const at = Math.max(0, st.rows.indexOf(focusedRow));
    const input = rowsEl.children[at]?.querySelector('input');
    if (!input) return;
    const s = input.selectionStart ?? input.value.length, hole = text.indexOf('#?');
    input.setRangeText(text.replace(/#\?/g, ''), s, input.selectionEnd ?? input.value.length, 'end');
    if (hole >= 0) input.setSelectionRange(s + hole, s + hole);
    input.focus(); input.dispatchEvent(new Event('input'));
  }
  function renderChips() {
    $('grChips').replaceChildren(...chipButtons((text) => insertInRow(text)));
    $('grChips').hidden = st.rowView === 'math'; // Math rows are edited in the popup, which has its own chips
  }

  // ── Equation editor popup: one row in the equation view; the graph updates live behind it ──
  const edMi = MathInput.create($('grEditorField'), { fixed: 'equation', symbols: false, onEnter: () => editorDone(), onInput: () => editorLive() });
  // Row templates per coordinate system ('#?' = empty box); a template replaces the field (one row = one shape)
  // sample/kind: a filled-in row and the row kind it gives (the self-test draws every sample and checks the kind)
  const T = (label, title, text, latex, sample, kind) => ({ label, title, text, latex, replace: true, sample, kind });
  const TEMPLATES = {
    '2drect': [T('y = f(x)', 'A function of x', 'y = #?', 'y=#?', 'y = x^2', 'function'),
      T('x = f(y)', 'A function of y', 'x = #?', 'x=#?', 'x = y^2', 'xofy'),
      T('(a, b)', 'A point', '(#?, )', '\\left(#?,#?\\right)', '(1, 2)', 'point'),
      T('(x(t), y(t))', 'A parametric curve in t', '(#?, )', '\\left(#?,#?\\right)', '(cos(t), sin(t))', 'param2'),
      T('F = G', 'An implicit curve in x and y', '#? = ', '#?=#?', 'x^2 + y^2 = 4', 'implicit'),
      T('y = { ⋮', 'A piecewise function', 'y = piecewise(#?, x < 0, , x >= 0)', 'y=\\begin{cases}#?, & #? \\\\ #?, & #?\\end{cases}',
        'y = piecewise(-x, x < 0, x, x >= 0)', 'function'),
      T('y with units', 'A row with units: t is in seconds', 'y = 5 V sin(2π 50 Hz t)', 'y=5\\,\\mathrm{V}\\sin\\left(2\\pi\\cdot 50\\,\\mathrm{Hz}\\,t\\right)',
        'y = 5 V sin(2π 50 Hz t)', 'function')],
    '2dpolar': [T('r = f(θ)', 'A polar curve', 'r = #?', 'r=#?', 'r = 1 + cos(θ)', 'polar'),
      T('(x(t), y(t))', 'A parametric curve in t', '(#?, )', '\\left(#?,#?\\right)', '(cos(t), sin(t))', 'param2')],
    '2dcomplex': [T('w = f(z)', 'A complex function (domain colouring)', 'w = #?', 'w=#?', 'w = z^2', 'complex')],
    '3drect': [T('z = f(x, y)', 'A surface', 'z = #?', 'z=#?', 'z = x y', 'surface'),
      T('(x(t), y(t), z(t))', 'A 3D curve', '(#?, , )', '\\left(#?,#?,#?\\right)', '(cos(t), sin(t), t)', 'param3')],
    '3dcyl': [T('z = f(r, θ)', 'Height over the polar plane', 'z = #?', 'z=#?', 'z = r^2', 'cylz'),
      T('r = f(θ, z)', 'A surface around the z-axis', 'r = #?', 'r=#?', 'r = 2', 'cylr')],
    '3dsph': [T('r = f(θ, φ)', 'A spherical surface (θ from +z, φ around it)', 'r = #?', 'r=#?', 'r = 1', 'sph')],
  };
  const edPalette = Palette.create($('grEditorPalette'), edMi, { key: 'graphing', onEnter: () => editorDone(),
    extraTabs: [{ id: 'templates', label: 'Templates', wide: true, buttons: () => TEMPLATES[st.mode + coords()] ?? [] }] });
  // How to use: typing tips + worked examples for the current coordinate system
  const TIPS = [['/', 'makes a fraction'], ['^', 'a power, _ a subscript'], ['sqrt, pi, theta', 'turn into √, π, θ as you type'],
    ['Tab or →', 'moves to the next box'], ['Enter / Esc', 'Done / Cancel']];
  const HOW_EXAMPLES = {
    '2drect': [['Parabola', 'y = x^2 - 2x - 3'], ['Damped wave', 'y = e^(-x/5) sin(2x)'], ['Circle', 'x^2 + y^2 = 9'],
      ['Step', 'y = piecewise(1, 0 <= x < 1, 0)'], ['Mains voltage', 'y = 325 V sin(2π 50 Hz t)']],
    '2dpolar': [['Rose', 'r = sin(4θ)'], ['Cardioid', 'r = 1 + cos(θ)'], ['Spiral', 'r = θ/5']],
    '2dcomplex': [['Zeros and poles', 'w = (z^2 - 1)/(z^2 + 1)'], ['Exponential', 'w = e^z']],
    '3drect': [['Saddle', 'z = x^2 - y^2'], ['Ripple', 'z = sin(sqrt(x^2 + y^2))'], ['Helix', '(cos(t), sin(t), t/4)']],
    '3dcyl': [['Paraboloid', 'z = r^2/3 - 2'], ['Wavy cylinder', 'r = 2 + sin(3θ)/3']],
    '3dsph': [['Sphere', 'r = 1'], ['Lobes', 'r = 1 + cos(θ)^2']],
  };
  function renderHowTo() {
    const sys = st.mode + coords();
    const use = ([name, text]) => {
      const b = keep(h('button', { type: 'button', textContent: 'Use', title: `Put ${text} in the field`,
        onclick: () => { edMi.setText(text); editorLive(); edMi.focus(); } }));
      b.dataset.example = name;
      return h('li', {}, h('b', { textContent: name + ' ' }), h('code', { textContent: text }), ' ', b);
    };
    $('grEditorHowBody').replaceChildren(
      h('p', { className: 'gr-help', textContent: `${COORD_NAMES[coords()]} ${st.mode.toUpperCase()}: ${HELP[sys]}` }),
      h('ul', { className: 'gr-ed-tips' }, ...TIPS.map(([k, v]) => h('li', {}, h('code', { textContent: k }), ' ' + v))),
      h('h3', { textContent: 'Examples' }), h('ul', { className: 'gr-ed-examples' }, ...(HOW_EXAMPLES[sys] ?? []).map(use)),
      h('button', { type: 'button', className: 'gr-ed-more', textContent: 'More in the User manual', onclick: () => { editorDone(); if (editing) editorCancel(); Shell.openManual('graph-editor'); } })); // keep the row if it's complete
  }
  // The help column folds itself when the editor is narrow (< 760 px) so the palette keeps its room; there, the fold
  // button opens it for this edit only and the remembered choice (store editorHelp) is left alone.
  let helpOpen = true, narrowHelp = false;
  const narrowEditor = () => parseFloat($('grEditor').style.width) < 760;
  function applyHelp() {
    const open = narrowEditor() ? narrowHelp : helpOpen;
    $('grEditor').classList.toggle('help-closed', !open);
    $('grEditorFold').setAttribute('aria-expanded', String(open));
  }
  $('grEditorFold').addEventListener('click', () => {
    if (narrowEditor()) narrowHelp = !narrowHelp;
    else { helpOpen = !helpOpen; tiny.store.set('editorHelp', helpOpen); }
    applyHelp();
  });
  tiny.store.get('editorHelp').then((v) => { helpOpen = v !== false; applyHelp(); });
  // Live status line: what the row is (from the graph request that already runs on each edit)
  const say = (text, cls = '') => { const s = $('grEditorStatus'); s.className = 'gr-ed-status' + (cls ? ' ' + cls : ''); s.textContent = text; };
  function renderEditorStatus() {
    if (!editing) return;
    try { edMi.text(); } catch (e) { return say(e.message); } // 'Fill in the empty boxes'
    const it = last?.items?.find((x) => String(x.id) === String(editing.row.id));
    if (!it || it.kind === 'empty') return say('Type an expression, or start from a template');
    if (it.kind === 'error') return UNIT_ERROR.test(it.error) ? say('⚠ ' + it.error, 'warning') : say(it.error, 'error');
    const parts = [`This row: ${it.label}`];
    if (it.params?.length) parts.push(`${it.params.join(', ')} ${it.params.length > 1 ? 'become sliders' : 'becomes a slider'}`);
    const U = last.units ?? {};
    const units = ['x', 'y', 'z'].filter((a) => U[a]).map((a) => `${a} in ${U[a].unit}`);
    if (units.length) parts.push(units.join(', '));
    say(parts.join(' · '), 'ok');
  }
  // Size: ~70% of the window, the user's resize remembered (clamped to the window)
  let edSize = null, edOpened = null;
  tiny.store.get('editorSize').then((v) => { if (v && Number.isFinite(v.w) && Number.isFinite(v.h)) edSize = v; });
  function sizeEditor() {
    const d = $('grEditor'), maxW = innerWidth - 32, maxH = innerHeight - 32;
    const w = Math.round(Math.max(Math.min(560, maxW), Math.min(edSize?.w ?? Math.min(innerWidth * 0.7, 1100), maxW)));
    const hgt = Math.round(Math.max(Math.min(420, maxH), Math.min(edSize?.h ?? Math.min(innerHeight * 0.7, 720), maxH)));
    d.style.width = w + 'px'; d.style.height = hgt + 'px';
    d.style.marginTop = Math.round(Math.max(16, Math.min(innerHeight * 0.2, innerHeight - hgt - 16))) + 'px';
    edOpened = { w, h: hgt }; // a size we set ourselves isn't remembered as the user's
    applyHelp();
  }
  // The window changed size with the editor open: fit it again (else Done/Cancel can end up off-screen)
  window.addEventListener('resize', () => { if ($('grEditor').open) sizeEditor(); });
  let editing = null; // { row, before }
  function openEditor(row) {
    editing = { row, before: row.text };
    $('grEditorError').textContent = '';
    refreshEditorSystem(); // chips, templates and examples follow the coordinate system
    narrowHelp = false;
    sizeEditor();
    edMi.setText(row.text);
    if (!$('grEditor').open) $('grEditor').showModal();
    renderEditorStatus();
    edMi.focus();
  }
  function editorLive() { // half-typed input (empty boxes) simply doesn't update the row yet
    if (!editing) return;
    let text;
    try { text = edMi.text(); } catch { renderEditorStatus(); return; }
    if (text === editing.row.text) return renderEditorStatus();
    editing.row.text = text; renderRows(); schedule(); save();
    $('grEditorStatus').classList.add('stale'); // the old answer until the graph request for this text returns
  }
  // The coordinate system changed with the editor open: its chips, templates and examples follow
  function refreshEditorSystem() {
    $('grEditorChips').replaceChildren(...chipButtons((text, latex) => edMi.insert(text, latex), true));
    renderHowTo();
    edPalette.refresh();
  }
  const editorFailed = (msg) => { if (editing) say(msg, 'error'); }; // the whole graph request failed (e.g. a slider's unit)
  function closeEditor() {
    editing = null;
    const d = $('grEditor');
    if (d.open && edOpened && (d.offsetWidth !== edOpened.w || d.offsetHeight !== edOpened.h)) { // the user resized it
      edSize = { w: d.offsetWidth, h: d.offsetHeight };
      tiny.store.set('editorSize', edSize);
    }
    if (d.open) d.close();
  }
  function editorDone() {
    if (!editing) return;
    try { editing.row.text = edMi.text(); } catch (e) { $('grEditorError').textContent = e.message; return; }
    renderRows(); schedule(0); save(); closeEditor();
  }
  function editorCancel() {
    if (!editing) return;
    editing.row.text = editing.before;
    renderRows(); schedule(0); save(); closeEditor();
  }
  $('grEditorDone').addEventListener('click', editorDone);
  $('grEditorCancel').addEventListener('click', editorCancel);
  $('grEditor').addEventListener('cancel', (e) => { e.preventDefault(); editorCancel(); }); // Esc = Cancel

  // ── Row display: Text (inputs) or Math (drawn, edited in the popup) ──
  function setRowView(v) {
    st.rowView = v === 'math' ? 'math' : 'text';
    for (const b of document.querySelectorAll('.gr-rowview button')) b.classList.toggle('on', b.dataset.rowview === st.rowView);
    renderRows(); renderChips(); save();
  }
  for (const b of document.querySelectorAll('.gr-rowview button')) b.addEventListener('click', () => setRowView(b.dataset.rowview));

  // ── Startup ───────────────────────────────────────────────────────────────
  const ready = Promise.all([tiny.store.get('graph'), tiny.store.get('xscale'), tiny.store.get('yscale'), skinReady]).then(([g, xs, ys]) => {
    if (['linear', 'log'].includes(xs)) $('xscale').value = xs;
    if (['linear', 'log', 'db20', 'db10'].includes(ys)) $('yscale').value = ys;
    if (g?.rows?.length) {
      Object.assign(st, g); // keys missing from an older save keep their defaults
      st.ranges = { cylR: null, cylTh: null, cylZ: null, sphTh: null, sphPh: null, ...(g.ranges ?? {}) };
      st.units = { x: '', y: '', z: '', ...(g.units ?? {}) };
      if (!['rect', 'polar', 'complex'].includes(st.c2)) st.c2 = 'rect';
      if (!['rect', 'cyl', 'sph'].includes(st.c3)) st.c3 = 'rect';
      st.sliders = Object.fromEntries(Object.entries(g.sliders ?? {}).map(([k, s]) => [k, { ...s }]));
      nextId = Math.max(...st.rows.map((r) => r.id)) + 1;
    }
    $('grEqual').checked = st.equal; $('grPoi').classList.toggle('on', st.poi);
    for (const b of document.querySelectorAll('.gr-toolbar .gr-mode button[data-mode]')) b.classList.toggle('on', b.dataset.mode === st.mode);
    if (st.rowView !== 'math') st.rowView = 'text';
    for (const b of document.querySelectorAll('.gr-rowview button')) b.classList.toggle('on', b.dataset.rowview === st.rowView);
    renderCoords(); renderRows(); renderSliders();
    request(); // not awaited: the splash waits for this ready, and the first graph needs Python (it draws when Python is up)
  });

  return {
    ready, setMode, setCoords, openSettings, resetView, addRow, parseNum, openEditor, setRowView, edMi, TEMPLATES,
    set editorSize(v) { edSize = v; }, // tests: the size the next open uses (null = default)
    get state() { return st; }, get last() { return last; }, get coords() { return coords(); },
    settled: () => until(() => !inFlight && !timer && !drawing),
    setRows(texts) { st.rows = texts.map((text) => ({ id: nextId++, text })); renderRows(); schedule(0); save(); },
    setView(v) { st.view = { ...v }; draw(); schedule(0); save(); },
    clearSliders() { st.sliders = {}; renderSliders(); schedule(); save(); },
    setSlider(name, props) { st.sliders[name] = { value: 1, min: 0, max: 10, step: 0.01, ...st.sliders[name], ...props }; renderSliders(); schedule(); save(); },
    setPoi(on) { st.poi = on; $('grPoi').classList.toggle('on', on); schedule(0); save(); },
    current: () => null, // nothing to store in memory from a graph
    // MR / memory click: into the focused text row, else a new row
    insert: (text) => (rowsEl.querySelector('input') ? insertInRow(text) : addRow(text)),
    onShow: () => { if (gd.data) Plotly.Plots.resize(gd); animate(); focusRow(0); },
  };
})();
// Small polling helper shared by tests and Graphing.settled().
async function until(fn, ms = 10000) { // fn may be async
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (await fn()) return true;
  return false;
}
