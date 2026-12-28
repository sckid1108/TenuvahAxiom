// Loaded only when TENUVAH_SELFTEST is 1 (tests) or 'gallery' (screenshots).
// Drives the real DOM in the native window: type -> click -> backend -> Python -> UI.
(async () => {
  const results = [];
  const t0 = Date.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const check = (name, pass, shown = '') => results.push({ name, pass: !!pass, shown: String(shown) });
  const skipped = []; // checks this machine can't run (reported, not counted as passed)
  const skip = (name, why) => skipped.push({ name, why });
  const idle = () => until(() => pendingComputes === 0, 30000);
  const sci = () => Scientific.section.querySelector('.cm-result');
  // Calculations run in Scientific (text view): set the expression, press =, read the result line.
  async function step(name, expr, test) {
    if (Shell.mode !== 'scientific') Shell.setMode('scientific');
    Scientific.mi.setText(expr);
    await Scientific.equals();
    const r = sci();
    let pass = false;
    try { pass = test(r.textContent, r.classList.contains('error')); } catch {}
    check(name, pass, r.textContent);
  }
  // Number settings re-show the last result; wait for that before the next step.
  const choose = async (sel, v) => { $(sel).value = v; $(sel).dispatchEvent(new Event('change')); await sleep(30); await idle(); };
  const key = (k, mods = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...mods }));
  const settle = async () => { await sleep(80); await Graphing.settled(); await idle(); await Graphing.settled(); };
  // Every palette tab inserts something into its field, in each given view (first non-action button of each tab)
  const paletteInsertsEverywhere = (mi, palEl, views) => {
    const bad = [];
    for (const view of views) {
      if (views.length > 1) MathInput.setView(view);
      for (const tab of palEl.querySelectorAll('.pa-tabs button')) {
        tab.click();
        const b = [...palEl.querySelectorAll('.pa-grid button')].find((x) => !['⌫', 'Clear', '←', '→', 'Enter'].includes(x.textContent));
        mi.clear(); b?.click();
        const raw = view === 'text' ? mi.el.querySelector('.mi-text').value : mi.el.querySelector('math-field').value;
        if (!b || !raw.trim()) bad.push(`${view}/${tab.textContent}`);
      }
    }
    mi.clear();
    return bad;
  };
  // Retried: if dev mode restarts the backend mid-call, the first attempt is lost and the window would just sit there.
  const report = async () => {
    const payload = { passed: results.filter((r) => r.pass).length, total: results.length, ms: Date.now() - t0, userAgent: navigator.userAgent, results, skipped };
    for (let attempt = 0; attempt < 10; attempt++) {
      try { return await tiny.api.call('reportSelfTest', payload); } catch { await sleep(1000); }
    }
  };

  try {
    // Known starting state: text view, linear axes, default number settings, empty test data.
    MathInput.setView('text');
    Shell.setMode('scientific');
    for (const [id, v] of [['xscale', 'linear'], ['yscale', 'linear'], ['notation', 'normal'], ['complexForm', 'rect'], ['angle', 'rad'], ['bits', '64']]) await choose(id, v);
    Panel.clearHistory(); await Panel.memoryOp('clear');
    for (const v of Panel.variables()) await Panel.deleteVariable(v.name);
    const win = await tiny.win.getState();
    check('default window 1280x720', win.width === 1280 && win.height === 720, `${win.width}x${win.height}`);

    if (window.TEST_CFG?.gallery) return await gallery();
    check('side panel hidden unless the user showed it', $('app').classList.contains('panel-hidden') === ((await tiny.store.get('panelDocked')) !== true));
    Shell.setPanelOpen(true); // the tests below start with the panel docked

    // ── Calculations and precision (in Scientific) ────────────────────────
    await step('evaluate', '2^10 + sqrt(2)^2', (t) => t === '1026');
    await step('derivative', 'diff(x^3 + 2x, x)', (t) => t === '3*x^2 + 2');
    await step('integrate', 'integrate(sin(x), x, 0, pi)', (t) => t === '2');
    await choose('bits', '32');
    await step('32-bit', 'sqrt(2)', (t) => t === '1.4142135');
    await choose('bits', '128');
    await step('128-bit', 'sqrt(2)', (t) => t === '1.414213562373095048801688724209698');
    await step('128-bit integral', 'integrate(exp(x), x, 0, 1)', (t) => t.startsWith('1.71828182845904523536028747135'));
    check('precision persisted', (await tiny.store.get('bits')) === 128);
    await choose('bits', '64');

    // ── Graphing (Phase 4) ────────────────────────────────────────────────
    Shell.setMode('graphing');
    const G = Graphing, gd = $('plot');
    G.state.c2 = G.state.c3 = 'rect'; // known start: rectangular in both dimensions, rows as text
    G.setRowView('text'); G.setMode('2d'); G.setPoi(true); G.clearSliders(); // no sliders left from earlier runs
    $('grEqual').checked = false; $('grEqual').dispatchEvent(new Event('change'));
    G.setRows(['x^2 - 4', 'x']); G.setView({ xmin: -10, xmax: 10, ymin: -6, ymax: 6 }); await settle();
    check('function row drawn in the first series colour', G.last.items[0].kind === 'function' && gd.data[0].x.length === 800 && gd.data[0].line.color === tokens.series[0],
      `${G.last.items[0].kind} ${gd.data[0]?.x?.length}`);
    check('row shows its type', $('grRows').children[0].querySelector('.gr-status').textContent === 'y = f(x)');
    const poi = G.last.poi.map((q) => `${q.kind}@${+q.x.toFixed(4)},${+q.y.toFixed(4)}`);
    check('points of interest: roots, minimum, intersections', poi.includes('root@-2,0') && poi.includes('root@2,0') && poi.includes('min@0,-4')
      && poi.some((q) => q.startsWith('intersection@2.5616')), poi.join(' '));
    check('point-of-interest markers drawn', gd.data.some((t) => t.name === 'poi' && t.x.length === G.last.poi.length));
    G.setPoi(false); await settle();
    check('Points toggle hides them', !gd.data.some((t) => t.name === 'poi'));
    G.setPoi(true);
    G.setRows(['y = sin(x)', 'r = 1 + cos(θ)', '(cos(t), 2 sin(t))', '(3, 4)', 'x^2 + y^2 = 9', 'x = y^2']); await settle();
    check('row types: function, polar, parametric, point, implicit, x = f(y)', G.last.items.map((i) => i.kind).join() === 'function,polar,param2,point,implicit,xofy',
      G.last.items.map((i) => i.kind).join());
    check('implicit curve drawn as a contour', gd.data.some((t) => t.type === 'contour'));
    check('point drawn as a marker', gd.data.some((t) => t.mode === 'markers' && t.x?.[0] === 3 && t.y?.[0] === 4));
    G.setRows(['a x^2 + b']); await settle();
    check('sliders created for unknown letters', Object.keys(G.state.sliders).sort().join() === 'a,b' && $('grSliders').children.length === 2,
      Object.keys(G.state.sliders).join());
    const rng = $('grSliders').querySelector('[data-name="a"] input[type="range"]');
    rng.value = 2; rng.dispatchEvent(new Event('input')); await settle();
    check('moving a slider redraws: 2x² + 1 at x = 10 is 201', Math.abs(G.last.items[0].y.at(-1) - 201) < 1e-6, G.last.items[0].y.at(-1));
    G.setView({ xmin: 0, xmax: 1, ymin: -1, ymax: 3 }); await settle();
    check('zooming resamples the visible range', gd.data[0].x[0] === 0 && Math.abs(gd.data[0].x.at(-1) - 1) < 1e-12, `${gd.data[0].x[0]}..${gd.data[0].x.at(-1)}`);
    G.setRows(['1/x']); G.setView({ xmin: -10, xmax: 10, ymin: -6, ymax: 6 }); await settle();
    check('asymptote is not joined', gd.data[0].y.slice(395, 405).includes(null));
    G.setRows(['y = 1/']); await settle();
    const status0 = $('grRows').children[0].querySelector('.gr-status');
    check('bad row shows its error', status0.textContent === 'Invalid input' && status0.classList.contains('error'), status0.textContent);
    await choose('xscale', 'log'); await choose('yscale', 'log');
    G.setRows(['x^2']); G.setView({ xmin: 1, xmax: 1000, ymin: 1, ymax: 1e6 }); await settle();
    check('log-log axes', gd.layout.xaxis.type === 'log' && gd.layout.yaxis.type === 'log' && Math.abs(gd.data[0].x[0] - 1) < 1e-9, `${gd.layout.xaxis.type} ${gd.data[0]?.x?.[0]}`);
    await choose('yscale', 'db20');
    G.setRows(['1/x']); G.setView({ xmin: 1, xmax: 1000, ymin: -80, ymax: 10 }); await settle();
    check('dB over log x', gd.layout.yaxis.title.text === 'dB' && Math.abs(gd.data[0].y[0]) < 1e-9 && Math.abs(gd.data[0].y.at(-1) + 60) < 1e-9,
      `${gd.data[0]?.y?.[0]} ${gd.data[0]?.y?.at(-1)}`);
    check('axis scales persisted', (await tiny.store.get('xscale')) === 'log' && (await tiny.store.get('yscale')) === 'db20');
    await choose('xscale', 'linear'); await choose('yscale', 'linear');
    G.setRows(['w = z^2 - 1']); await settle();
    check('complex function: domain colouring image', gd.layout.images?.length === 1 && gd.layout.images[0].source.startsWith('data:image/png'));
    G.setRows(['z = x^2 - y^2']); await settle(); await settle();
    check('a surface switches to 3D', G.state.mode === '3d' && gd.data[0]?.type === 'surface' && gd.data[0].z.length === 60, `${G.state.mode} ${gd.data[0]?.type}`);
    G.setRows(['(cos(t), sin(t), t/5)']); await settle();
    check('3D curve', gd.data[0]?.type === 'scatter3d');
    G.setMode('2d');
    $('grEqual').checked = true; $('grEqual').dispatchEvent(new Event('change'));
    G.setRows(['x^3 - 2x']); G.resetView(); await settle();
    await sleep(400);
    check('graph saved', (await tiny.store.get('graph'))?.rows?.[0]?.text === 'x^3 - 2x');

    // Coordinate systems + the settings dialog (user request: coordinates, ranges per system with defaults, 3D)
    const dlg = $('grSettings');
    const rangeIn = (sym, end) => $('grRanges').querySelector(`input[data-sym="${sym}"][data-end="${end}"]`);
    const syms = () => [...$('grRanges').querySelectorAll('.gr-rsym')].map((s) => s.textContent).join();
    const setIn = (sym, end, v) => { const el = rangeIn(sym, end); el.value = v; el.dispatchEvent(new Event('change')); };
    G.openSettings();
    check('⚙ opens the graph settings dialog (2D: rectangular, polar, complex)', dlg.open && [...$('grCoords').options].map((o) => o.value).join() === 'rect,polar,complex'
      && syms() === 'x,y,t' && !$('grAxes').hidden, syms());
    check('every range field has a tooltip with its default', [...$('grRanges').querySelectorAll('input')].every((i) => /Default: /.test(i.title)),
      rangeIn('x', 'from')?.title);
    $('grCoords').value = 'polar'; $('grCoords').dispatchEvent(new Event('change'));
    G.setRows(['sin(3θ)']); await settle();
    check('polar: bare f(θ) is r = f(θ) on polar graph paper', G.coords === 'polar' && G.last.items[0].kind === 'polar'
      && gd.data[0]?.type === 'scatterpolar' && !!gd._fullLayout.polar, `${G.last.items[0].kind} ${gd.data[0]?.type}`);
    check('polar ranges θ, r, t; no axis scales; no points button', syms() === 'θ,r,t' && $('grAxes').hidden && $('grPoi').hidden, syms());
    check('angle defaults in radians', rangeIn('θ', 'to').placeholder === '2π' && rangeIn('r', 'to').placeholder === 'auto', rangeIn('θ', 'to').placeholder);
    await choose('angle', 'deg');
    check('… follow the angle unit (degrees)', rangeIn('θ', 'to').placeholder === '360', rangeIn('θ', 'to').placeholder);
    G.setRows(['1']); setIn('θ', 'to', '90'); await settle();
    check('θ range applies: a quarter circle', G.state.pmax === 90 && Math.abs(gd.data[0].theta.at(-1) - 90) < 1e-6, `${G.state.pmax} ${gd.data[0]?.theta?.at(-1)}`);
    setIn('θ', 'to', 'abc');
    check('bad range input explained', /Enter a number/.test($('grRanges').querySelector('.gr-rerr').textContent) && G.state.pmax === 90);
    await choose('angle', 'rad');
    setIn('θ', 'to', 'π');
    check('π accepted in ranges', Math.abs(G.state.pmax - Math.PI) < 1e-12 && G.parseNum('π/2') === Math.PI / 2 && G.parseNum('-2pi') === -2 * Math.PI);
    $('grDefaults').click();
    check('Reset ranges puts the defaults back', G.state.pmin === null && G.state.pmax === null && rangeIn('θ', 'to').value === '');
    G.setCoords('complex'); G.setRows(['(z^2 - 1)/(z^2 + 1)']); await settle();
    check('complex plane: bare f(z) domain-coloured on Re/Im axes', G.last.items[0].kind === 'complex' && gd.layout.images?.length === 1
      && gd.layout.xaxis.title.text === 'Re z' && gd.layout.yaxis.title.text === 'Im z' && syms() === 'Re z,Im z', syms());
    dlg.querySelector('.gr-dim button[data-dim="3d"]').click();
    check('3D: rectangular, cylindrical, spherical', G.state.mode === '3d' && [...$('grCoords').options].map((o) => o.value).join() === 'rect,cyl,sph' && syms() === 'x,y,z,t', syms());
    G.setRows(['x y']); setIn('z', 'from', '-1'); setIn('z', 'to', '1'); await settle();
    check('3D z range clips the view', gd.layout.scene.zaxis.range?.join() === '-1,1', JSON.stringify(gd.layout.scene.zaxis.range));
    G.setCoords('cyl'); G.setRows(['r^2', 'r = 2']); await settle();
    check('cylindrical: f(r, θ) height and r = f(θ, z) surfaces', G.last.items.map((i) => i.kind).join() === 'cylz,cylr'
      && gd.data.filter((d) => d.type === 'surface').length === 2 && syms() === 'r,θ,z,z axis', `${G.last.items.map((i) => i.kind)} ${syms()}`);
    G.setCoords('sph'); G.setRows(['1']); await settle();
    const sz = gd.data[0]?.z?.flat().filter((v) => v != null) ?? [];
    check('spherical (ISO): r = 1 is the unit sphere', G.last.items[0].kind === 'sph' && Math.abs(Math.max(...sz) - 1) < 1e-9 && Math.abs(Math.min(...sz) + 1) < 1e-9
      && rangeIn('θ', 'to').placeholder === 'π' && rangeIn('φ', 'to').placeholder === '2π' && $('grCoordsBtn').textContent === 'Spherical', syms());
    check('coordinate systems persisted', await until(async () => { const g = await tiny.store.get('graph'); return g?.c2 === 'complex' && g?.c3 === 'sph'; }, 3000));
    dlg.close();
    G.setCoords('rect'); G.setMode('2d'); G.setCoords('rect'); G.setRows(['x^3 - 2x']); G.resetView(); await settle();
    check('back to rectangular 2D: points of interest again', !$('grPoi').hidden && gd.data[0]?.type !== 'scatterpolar');

    // Resizable left column (user request): drag the bar, remembered per mode; double-click = default; Physics and manual have one too
    const grBox = document.querySelector('.graphing'), grBar = grBox.querySelector(':scope > .splitter'), grLeft = () => grBox.firstElementChild.getBoundingClientRect().width;
    const x0 = grBox.getBoundingClientRect().left, drag = (to) => {
      grBar.dispatchEvent(new PointerEvent('pointerdown', { clientX: x0 + grLeft(), pointerId: 7, bubbles: true }));
      grBar.dispatchEvent(new PointerEvent('pointermove', { clientX: x0 + to, pointerId: 7 }));
      grBar.dispatchEvent(new PointerEvent('pointerup', { clientX: x0 + to, pointerId: 7 }));
    };
    drag(450);
    check('dragging the bar widens the Graphing column, remembered', Math.abs(grLeft() - 450) < 1
      && await until(async () => (await tiny.store.get('columns'))?.graphing === 450, 3000), grLeft());
    drag(5000);
    check('… but always leaves room for the graph', grBox.getBoundingClientRect().width - grLeft() >= 320 - 1, `${grLeft()} of ${grBox.getBoundingClientRect().width}`);
    grBar.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    check('double-click puts the default width back', Math.abs(grLeft() - 340) < 1 && document.querySelectorAll('.physics > .splitter').length === 1, grLeft());

    // Units on the graph: t carries seconds, SI-prefixed ticks, unit ranges, axis unit override, slider units, row errors
    G.setRows(['5 V sin(2π 50 Hz t)', '2 A']); await settle(); G.setView({ xmin: 0, xmax: 0.02, ymin: -6, ymax: 6 }); await settle();
    check('graph row with units: t in s, y in V, prefixed ticks, no equal scales', G.last.units?.x?.unit === 's' && G.last.units?.y?.unit === 'V'
      && gd.layout.xaxis.tickformat === '~s' && gd.layout.xaxis.ticksuffix === 's' && gd.layout.yaxis.ticksuffix === 'V' && !gd.layout.yaxis.scaleanchor,
      JSON.stringify(G.last.units));
    const st1 = $('grRows').children[1].querySelector('.gr-status').textContent;
    check('… a row in another unit is a row warning', st1 === '⚠ This row is in A; the y-axis is in V' && $('grRows').children[1].querySelector('.gr-status').classList.contains('warning'), st1);
    check('… units drawn upright in Math view, unit chips offered', /\\mathrm\{V\}/.test(MathInput.toLatex('5 V sin(2π 50 Hz t)'))
      && /\\mathrm\{Hz\}/.test(MathInput.toLatex('5 V sin(2π 50 Hz t)')) && [...$('grChips').querySelectorAll('button.unit')].map((b) => b.textContent).join() === 'V,A,Ω,W,F,H,Hz,s,m');
    G.openSettings();
    const unitIn = (a) => $('grUnits').querySelector(`input[data-axis="${a}"]`);
    check('Graph settings show the inferred axis units', unitIn('x')?.placeholder === 's' && unitIn('y')?.placeholder === 'V', `${unitIn('x')?.placeholder} ${unitIn('y')?.placeholder}`);
    setIn('x', 'to', '10 ms'); await settle();
    check('ranges accept the axis unit: 10 ms', Math.abs(G.state.view.xmax - 0.01) < 1e-15, G.state.view.xmax);
    unitIn('y').value = 'mV'; unitIn('y').dispatchEvent(new Event('change')); await settle();
    const peak = Math.max(...G.last.items[0].y.filter((v) => v != null));
    check('y-axis unit override: the sine in mV', G.last.units.y.unit === 'mV' && gd.layout.yaxis.ticksuffix === ' mV' && Math.abs(peak - 5000) < 1, `${peak} ${JSON.stringify(G.state.view)} x ${G.last.items[0].x[0]}..${G.last.items[0].x.at(-1)} ${JSON.stringify(G.last.units)}`);
    unitIn('y').value = ''; unitIn('y').dispatchEvent(new Event('change'));
    unitIn('x').value = 'mA'; unitIn('x').dispatchEvent(new Event('change'));
    G.setRows(['b x']); await settle(); G.setView({ xmin: 0, xmax: 10, ymin: -1, ymax: 12 }); await settle();
    const bUnit = $('grSliders').querySelector('[data-name="b"] .gr-sunit');
    bUnit.value = 'kΩ'; bUnit.dispatchEvent(new Event('change')); await settle();
    check('slider with a unit: 1 kΩ × 10 mA = 10 V', G.last.units?.y?.unit === 'V' && Math.abs(G.last.items[0].y.at(-1) - 10) < 1e-9
      && !$('grSliders').querySelector('[data-name="b"]').classList.contains('unused'), `${JSON.stringify(G.last.units)} ${G.last.items[0].y?.at(-1)}`);
    unitIn('x').value = ''; unitIn('x').dispatchEvent(new Event('change'));
    G.setMode('3d'); G.setCoords('sph'); G.setRows(['1 m']); await settle();
    check('spherical r = 1 m: every 3D axis in m, one r unit field', ['xaxis', 'yaxis', 'zaxis'].every((a) => gd.layout.scene[a].ticksuffix === 'm')
      && [...$('grUnits').querySelectorAll('.gr-rsym')].map((s) => s.textContent).join() === 'r', JSON.stringify(G.last.units));
    G.setCoords('rect'); G.setMode('2d'); dlg.close();
    bUnit.value = ''; bUnit.dispatchEvent(new Event('change')); G.setRows(['x^3 - 2x']); G.resetView(); await settle();
    check('plain rows again: no axis units', !G.last.units && !gd.layout.xaxis.ticksuffix, JSON.stringify(G.last.units));

    // Entering θ and φ (user request): chips that follow the coordinate system, the ✎ equation editor popup
    // (live graph, Cancel/Esc restores, Done keeps), and the Text/Math row display.
    const chipVars = () => [...$('grChips').querySelectorAll('button.var')].map((b) => b.textContent).join();
    check('rectangular 2D chips: x, y, t', chipVars() === 'x,y,t', chipVars());
    G.setCoords('polar'); G.setRows(['sin(3)']); await settle();
    check('polar chips: θ, t', chipVars() === 'θ,t', chipVars());
    const row0 = () => $('grRows').querySelector('input');
    row0().focus(); row0().setSelectionRange(5, 5);
    [...$('grChips').children].find((b) => b.textContent === 'θ').click(); await settle();
    check('θ chip inserts at the cursor and draws', G.state.rows[0].text === 'sin(3θ)' && G.last.items[0].kind === 'polar', G.state.rows[0].text);
    G.setMode('3d'); G.setCoords('sph');
    check('spherical chips: θ, φ', chipVars() === 'θ,φ', chipVars());
    G.setCoords('cyl');
    check('cylindrical chips: r, θ, z', chipVars() === 'r,θ,z', chipVars());
    G.setMode('2d'); await settle();
    const ed = $('grEditor'), edField = () => $('grEditorField').querySelector('math-field');
    $('grRows').querySelector('.gr-edit').click();
    check('✎ opens the equation editor with the row as math', ed.open && G.edMi.view === 'equation' && /\\theta/.test(edField().value), edField()?.value);
    check('editor chips follow the system (polar: θ, t)', [...$('grEditorChips').querySelectorAll('button.var')].map((b) => b.textContent).join() === 'θ,t');
    G.edMi.setText('cos(2θ)'); edField().dispatchEvent(new Event('input')); await settle();
    check('the graph updates live while editing', G.state.rows[0].text === 'cos(2θ)' && G.last.items[0].kind === 'polar', G.state.rows[0].text);
    $('grEditorCancel').click(); await settle();
    check('Cancel puts the row back', !ed.open && G.state.rows[0].text === 'sin(3θ)', G.state.rows[0].text);
    G.openEditor(G.state.rows[0]); G.edMi.setText('x'); edField().dispatchEvent(new Event('input'));
    ed.dispatchEvent(new Event('cancel', { cancelable: true })); await settle();
    check('Esc cancels too', !ed.open && G.state.rows[0].text === 'sin(3θ)', G.state.rows[0].text);
    G.openEditor(G.state.rows[0]); G.edMi.setText('sin(3θ)/2'); edField().dispatchEvent(new Event('input'));
    $('grEditorDone').click(); await settle();
    const rmax = Math.max(...G.last.items[0].x.map((x, k) => Math.hypot(x, G.last.items[0].y[k])));
    check('Done keeps it: sin(3θ)/2 stays a fraction (r ≤ 1/2)', !ed.open && G.last.items[0].kind === 'polar' && Math.abs(rmax - 0.5) < 1e-3,
      `${G.state.rows[0].text} r max ${rmax}`);
    G.openEditor(G.state.rows[0]); G.edMi.setText(''); G.edMi.insert('', '\\frac{#?}{#?}'); $('grEditorDone').click();
    check('Done with empty boxes explains instead of closing', ed.open && $('grEditorError').textContent === 'Fill in the empty boxes', $('grEditorError').textContent);
    $('grEditorCancel').click();
    // Larger editor (user request): ~70% of the window, palette with Templates, live status line, how-to panel, remembered size
    G.setCoords('rect'); G.setRows(['x']); await settle();
    // A page restart mid-run (tinyjs dev's NTFS quirk) can leave the later steps' resized editor and folded help in the store.
    G.editorSize = null;
    G.openEditor(G.state.rows[0]); await sleep(50);
    if (ed.classList.contains('help-closed')) $('grEditorFold').click();
    let edRect = ed.getBoundingClientRect();
    check('editor opens large and fully on screen', edRect.width >= 0.6 * innerWidth && edRect.height >= 0.6 * innerHeight
      && edRect.top >= 0 && edRect.bottom <= innerHeight && edRect.right <= innerWidth, `${Math.round(edRect.width)}x${Math.round(edRect.height)} at ${Math.round(edRect.top)}`);
    const edTab = (n) => [...$('grEditorPalette').querySelectorAll('.pa-tabs button')].find((b) => b.textContent === n);
    const edBtn = (l) => [...$('grEditorPalette').querySelectorAll('.pa-grid button')].find((b) => b.textContent === l);
    edTab('123').click(); await sleep(50);
    const padGrid = $('grEditorPalette').querySelector('.pa-grid').getBoundingClientRect(), padEnter = edBtn('Enter').getBoundingClientRect();
    check('the 123 keypad fits at the default size: Enter visible without scrolling', padEnter.bottom <= padGrid.bottom + 1 && padEnter.bottom <= ed.getBoundingClientRect().bottom,
      `Enter bottom ${Math.round(padEnter.bottom)}, grid bottom ${Math.round(padGrid.bottom)}`);
    edTab('Templates').click();
    check('Templates follow the system (rectangular 2D)', !!edBtn('y = f(x)') && !!edBtn('(x(t), y(t))') && !!edBtn('F = G') && !edBtn('r = f(θ)'));
    const rowBefore = G.state.rows[0].text;
    const edBad = paletteInsertsEverywhere(G.edMi, $('grEditorPalette'), ['equation']);
    check('Graphing editor: every palette tab inserts', !edBad.length, edBad.join(' '));
    G.edMi.setText(rowBefore); edField().dispatchEvent(new Event('input')); await settle(); edTab('Templates').click();
    edBtn('y = f(x)').click(); await settle();
    check('a template replaces the field with its shape', /placeholder/.test(edField().value) && $('grEditorStatus').textContent === 'Fill in the empty boxes', edField().value);
    check('… and a half-filled template doesn\'t blank the row meanwhile', G.state.rows[0].text === 'x', JSON.stringify(G.state.rows[0].text));
    G.edMi.insert('a x^2', 'ax^{2}'); await settle();
    check('status line: row type and sliders', $('grEditorStatus').textContent === 'This row: y = f(x) · a becomes a slider', $('grEditorStatus').textContent);
    G.edMi.setText('r = 2'); edField().dispatchEvent(new Event('input'));
    check('status line marks itself out of date until the graph answers', $('grEditorStatus').classList.contains('stale'), $('grEditorStatus').className);
    await settle();
    check('… then shows the new row type', !$('grEditorStatus').classList.contains('stale') && $('grEditorStatus').textContent === 'This row: polar r = f(θ)', $('grEditorStatus').textContent);
    // (only sliders a row uses are sent since review 2026-12-02 #13, so the row uses a)
    G.edMi.setText('r = 2 a'); edField().dispatchEvent(new Event('input')); await settle();
    G.setSlider('a', { unit: 'zzz' }); await settle();
    check('status line shows a graph request that failed', /Unknown unit: zzz/.test($('grEditorStatus').textContent), $('grEditorStatus').textContent);
    G.setSlider('a', { unit: '' }); await settle();
    G.edMi.setText('y = 2 A + 3 V'); edField().dispatchEvent(new Event('input')); await settle();
    check('status line: a unit conflict in plain words, amber', $('grEditorStatus').classList.contains('warning')
      && /Can't add a (current \(A\) and a voltage \(V\)|voltage \(V\) and a current \(A\))/.test($('grEditorStatus').textContent), $('grEditorStatus').textContent);
    const plain = (s) => s.replace(/\s+/g, ''); // the equation view gives x^2+y^2=9 without spaces
    $('grEditorHowBody').querySelector('button[data-example="Circle"]').click(); await settle();
    check('how-to example Use fills the row', plain(G.state.rows[0].text) === 'x^2+y^2=9' && $('grEditorStatus').textContent === 'This row: implicit curve', `${G.state.rows[0].text} | ${$('grEditorStatus').textContent}`);
    $('grEditorFold').click();
    check('how-to panel folds, remembered', ed.classList.contains('help-closed') && await until(async () => (await tiny.store.get('editorHelp')) === false, 3000));
    $('grEditorFold').click();
    edTab('123').click(); edBtn('Enter').click(); await settle();
    check('Enter on the keypad = Done', !ed.open && plain(G.state.rows[0].text) === 'x^2+y^2=9', G.state.rows[0].text);
    const kept = G.state.rows[0].text;
    G.openEditor(G.state.rows[0]); ed.style.width = '700px'; ed.style.height = '500px'; $('grEditorCancel').click();
    check('a resized editor keeps its size', await until(async () => { const s = await tiny.store.get('editorSize'); return s?.w === 700 && s?.h === 500; }, 3000));
    G.openEditor(G.state.rows[0]); edRect = ed.getBoundingClientRect(); $('grEditorCancel').click();
    check('… and reopens at it', Math.round(edRect.width) === 700 && Math.round(edRect.height) === 500, `${edRect.width}x${edRect.height}`);
    G.editorSize = { w: 5000, h: 5000 }; G.openEditor(G.state.rows[0]); edRect = ed.getBoundingClientRect(); $('grEditorCancel').click();
    check('a stored size bigger than the window is clamped', edRect.right <= innerWidth && edRect.bottom <= innerHeight, `${edRect.width}x${edRect.height}`);
    G.editorSize = null;
    const w0 = await tiny.win.getState();
    G.openEditor(G.state.rows[0]); await tiny.win.setSize(800, 600); await sleep(400); // the window shrinks while the editor is open
    const doneR = $('grEditorDone').getBoundingClientRect(); edRect = ed.getBoundingClientRect(); $('grEditorCancel').click();
    check('shrinking the window with the editor open keeps it and Done on screen', doneR.bottom <= innerHeight && edRect.bottom <= innerHeight && edRect.right <= innerWidth,
      `${innerWidth}x${innerHeight}: editor bottom ${Math.round(edRect.bottom)}, Done bottom ${Math.round(doneR.bottom)}`);
    check('… and that is not remembered as a user resize', (await tiny.store.get('editorSize'))?.w === 700, JSON.stringify(await tiny.store.get('editorSize')));
    G.openEditor(G.state.rows[0]); edRect = ed.getBoundingClientRect(); $('grEditorCancel').click();
    check('editor fits a small (800×600) window', edRect.left >= 0 && edRect.top >= 0 && edRect.right <= innerWidth && edRect.bottom <= innerHeight, `${innerWidth}x${innerHeight}: ${edRect.width}x${edRect.height}`);
    await tiny.win.setSize(w0.width, w0.height); await sleep(300);
    G.setCoords('polar'); G.openEditor(G.state.rows[0]); edTab('Templates').click();
    check('polar templates: r = f(θ)', !!edBtn('r = f(θ)') && !edBtn('y = f(x)'));
    edBtn('r = f(θ)').click(); await settle(); $('grEditorCancel').click(); await settle();
    check('Cancel after a template still restores the row', G.state.rows[0].text === kept, G.state.rows[0].text);
    G.openEditor(G.state.rows[0]); G.edMi.setText('r = 2'); edField().dispatchEvent(new Event('input')); await settle();
    $('grEditorHowBody').querySelector('.gr-ed-more').click(); await sleep(150);
    check('"More in the User manual" keeps the row being edited and opens the manual at the editor page', !ed.open && plain(G.state.rows[0].text) === 'r=2'
      && await until(async () => (await tiny.api.call('manualInfo')).shown === 'graph-editor', 8000), `${G.state.rows[0].text} ${JSON.stringify(await tiny.api.call('manualInfo'))}`);
    await tiny.win.close('manual');
    Shell.setMode('graphing'); await settle();
    G.setCoords('rect');
    G.setMode('3d'); G.setCoords('rect'); G.setMode('2d'); G.setCoords('rect'); await settle(); // 3D on rectangular, start in 2D
    G.openEditor(G.state.rows[0]); G.edMi.setText('z = x y'); edField().dispatchEvent(new Event('input')); await settle(); await settle();
    edTab('Templates').click();
    check('a row that switches the graph to 3D refreshes the editor (templates, examples, chips)', G.state.mode === '3d' && !!edBtn('z = f(x, y)')
      && !!$('grEditorHowBody').querySelector('button[data-example="Saddle"]') && [...$('grEditorChips').querySelectorAll('button.var')].map((b) => b.textContent).join() === 'x,y,z,t',
      `${G.state.mode} ${[...$('grEditorChips').querySelectorAll('button.var')].map((b) => b.textContent).join()}`);
    $('grEditorCancel').click(); G.setMode('2d'); await settle();
    // Every template gives the row kind it promises, in its coordinate system
    const tplWrong = [];
    for (const [sys, list] of Object.entries(G.TEMPLATES)) {
      G.setMode(sys.slice(0, 2)); G.setCoords(sys.slice(2)); G.setRows(list.map((t) => t.sample)); await settle(); await settle();
      list.forEach((t, k) => { if (G.last.items[k]?.kind !== t.kind) tplWrong.push(`${sys} ${t.label}: ${t.sample} → ${G.last.items[k]?.kind} ${G.last.items[k]?.error ?? ''}`); });
    }
    check('every template\'s sample draws the row kind it promises', !tplWrong.length && Object.keys(G.TEMPLATES).length === 6, tplWrong.join(' | '));
    G.setMode('2d'); G.setCoords('rect'); G.setRows([kept]); await settle();
    G.setRowView('math');
    check('Math view draws the rows as math', !!$('grRows').querySelector('.gr-math .sy-math') && !$('grRows').querySelector('input') && $('grChips').hidden);
    $('grRows').querySelector('.gr-math').click();
    check('clicking a Math row opens the editor', ed.open);
    $('grEditorCancel').click();
    check('row display persisted', await until(async () => (await tiny.store.get('graph'))?.rowView === 'math', 3000));
    G.setRowView('text');
    check('Text view brings the inputs and chips back', !!row0() && !$('grChips').hidden);
    G.setCoords('rect'); G.setRows(['x^3 - 2x']); G.resetView(); await settle();

    // ── Input syntax and Microsoft Calculator errors ──────────────────────
    await step('log is base 10', 'log(1000)', (t) => t === '3');
    await step('ln, log2', 'ln(e^2) + log2(8)', (t) => t === '5');
    await step('i is imaginary', '(2+3i)(1-i)', (t) => t === '5 + i');
    await step('implicit multiplication', '2y + 3y', (t) => t === '5*y');
    await step('√ binds tightly', '√16 × 2', (t) => t === '8');
    await step('Cannot divide by zero', '1/0', (t, err) => err && t === 'Cannot divide by zero');
    await step('Result is undefined', '0/0', (t, err) => err && t === 'Result is undefined');
    await step('Invalid input', 'x +* (', (t, err) => err && t === 'Invalid input');
    await step('no Python escape', '__import__', (t, err) => err && t === 'Invalid input');

    // ── Number display settings (the shown result re-renders when changed) ─
    await choose('angle', 'deg');
    await step('degrees', 'sin(30)', (t) => t === '0.5');
    await choose('angle', 'grad');
    await step('gradians', 'asin(1)', (t) => t === '100');
    await choose('angle', 'rad');
    await step('SI prefix (setup)', '4700', (t) => t === '4700');
    await choose('notation', 'si');
    check('SI prefix re-renders', await until(() => sci().textContent === '4.7k'), sci().textContent);
    await choose('notation', 'engineering');
    await step('engineering', '0.000047', (t) => t === '47e-6');
    await choose('notation', 'normal');
    await choose('complexForm', 'polar'); await choose('angle', 'deg');
    await step('polar complex', '3+4i', (t) => t === '5 ∠ 53.13010235415598°');
    await choose('complexForm', 'exp'); await choose('angle', 'rad');
    await step('exponential complex', 'i', (t) => t === '1·e^(1.5707963267948966i)');
    await choose('complexForm', 'rect');
    check('number settings persisted', (await tiny.store.get('complexForm')) === 'rect' && (await tiny.store.get('notation')) === 'normal');

    // ── ans ───────────────────────────────────────────────────────────────
    await step('ans setup', '6*7', (t) => t === '42');
    await step('ans', 'ans/2', (t) => t === '21');

    // ── Units (2026-10-15): a unit word after a number; best SI prefix; 'to' converts; errors in plain words ──
    await step('units: 5 V / 4.7 kΩ in mA', '5 V / 4.7 kΩ', (t) => t === '1.0638297872340425 mA');
    await step('units: to converts', '5 V / 4.7 kΩ to µA', (t) => t === '1063.8297872340424 µA');
    await step('units: 9.81 m/s² for 2 s', '9.81 m/s^2 * 2 s', (t) => t === '19.62 m/s');
    await step('units: ans keeps its unit', 'ans * 10', (t) => t === '196.2 m/s');
    await step('units: 2a stays a variable product, 3m is metres', '3m + 2 m', (t) => t === '5 m');
    await step('units: mismatched sum explained', '2 m + 3 s', (t, err) => err && t === "Can't add a length (m) and a time (s)");
    await step('units: impossible conversion explained', '5 V to A', (t, err) => err && t === "Can't convert a voltage (V) to A");
    await step('units: temperature', '100 degC to degF', (t) => t === '212 degF');
    await step('units: angles follow the angle unit', 'sin(30 deg)', (t) => t === '0.5');
    const sciKey = (label) => [...Scientific.section.querySelectorAll('.cm-keys button')].find((b) => b.textContent === label).click();
    sciKey('C'); sciKey('5');
    Scientific.section.querySelector('.cm-top button[title^="Units"]').click();
    [...Scientific.section.querySelectorAll('.cm-menu button')].find((b) => b.textContent === 'kΩ').click();
    check('Units menu inserts a unit after the number', Scientific.mi.text() === '5 kΩ', Scientific.mi.text());
    MathInput.setView('equation'); Scientific.mi.setText('5 V / 4.7 kΩ');
    const sciMf = Scientific.mi.el.querySelector('math-field');
    check('equation view draws units upright and converts back', /\\mathrm\{V\}/.test(sciMf.value) && /k\\Omega/.test(sciMf.value)
      && (await Scientific.equals(), sci().textContent) === '1.0638297872340425 mA', sciMf.value);
    MathInput.setView('text');

    // ── Variables: add, use, edit, errors, delete, persistence ────────────
    Panel.selectTab('variables');
    const addVar = async (name, value) => {
      $('varName').value = name; $('varValue').value = value; $('varError').textContent = '';
      const before = $('varList').children.length;
      $('varForm').requestSubmit();
      await until(() => $('varError').textContent || $('varList').children.length !== before
        || $('varList').textContent.includes(`${name} = ${value}`));
      await sleep(50);
    };
    await addVar('r', '2k');
    check('var with undefined k is symbolic', $('varList').textContent.includes('r = 2k'), $('varList').textContent);
    await addVar('k', '1000');
    await addVar('rate', 'r/k + 1');
    check('variables listed with values', await until(() => Panel.previews.rate === '3'), JSON.stringify(Panel.previews));
    await step('variables in expressions', 'rate * r', (t) => t === '6000');
    await addVar('Rload', '4.7 kΩ');
    check('a variable keeps its unit', await until(() => Panel.previews.Rload === '4.7 kΩ'), JSON.stringify(Panel.previews.Rload));
    await step('variable with units in a calculation', '12 V / Rload to mA', (t) => t === '2.5531914893617023 mA');
    await Panel.deleteVariable('Rload');
    Panel.editVariable('k'); $('varValue').value = '500'; $('varForm').requestSubmit();
    check('edit variable updates dependents', await until(() => Panel.previews.r === '1000'), JSON.stringify(Panel.previews));
    await addVar('sin', '1');
    check('reserved name rejected', $('varError').textContent === "'sin' is a reserved name", $('varError').textContent);
    await addVar('2x', '1');
    check('bad name rejected', $('varError').textContent.startsWith('Variable names'), $('varError').textContent);
    Panel.editVariable('k'); $('varValue').value = 'rate'; $('varForm').requestSubmit();
    check('cycle rejected', await until(() => $('varError').textContent.startsWith('Circular')), $('varError').textContent);
    $('varCancel').click();
    await step('x stays free in d/dx', 'diff(k*x, x)', (t) => t === '500');
    Shell.setMode('graphing');
    G.setRows(['k x']); await settle();
    check('user variables are not sliders', !('k' in G.state.sliders) && Math.abs(G.last.items[0].y.at(-1) - 5000) < 1e-6, `${Object.keys(G.state.sliders).join()} y=${G.last.items[0].y?.at(-1)} ${G.last.items[0].error ?? ''} ${JSON.stringify(G.state.view)}`);
    await Panel.deleteVariable('rate');
    check('delete variable', !Panel.variables().some((v) => v.name === 'rate'));
    const saved = await tiny.api.call('loadData');
    check('variables saved to JSON', JSON.stringify(saved.variables) === JSON.stringify([{ name: 'r', value: '2k' }, { name: 'k', value: '500' }]), JSON.stringify(saved.variables));
    G.setRows(['x^3 - 2x']);

    // ── History ───────────────────────────────────────────────────────────
    check('history records', Panel.history[0]?.expr === 'diff(k*x, x)' && Panel.history.some((e) => e.expr === 'ans/2' && e.result === '21'),
      Panel.history.slice(0, 3).map((e) => e.expr).join(' | '));
    Panel.selectTab('history');
    const newest = $('historyList').querySelector('li button.entry');
    check('history entries drawn as 2D math (expression and result)', !!newest.querySelector('.sub .hist-math .ML__latex') && !!newest.querySelector('.main.hist-math .ML__latex')
      && newest.querySelector('.sub .hist-math').title === 'diff(k*x, x)', newest.innerHTML.slice(0, 200));
    Scientific.mi.clear();
    $('historyList').querySelector('li:nth-child(2) button.entry').click(); // 2nd newest
    check('history click restores expression', Shell.mode === 'scientific' && Scientific.mi.text() === Panel.history[1].expr, Scientific.mi.text());
    await sleep(150); // saves are fire-and-forget
    check('history saved to JSON', (await tiny.api.call('loadData')).history.length === Panel.history.length);
    key('D', { ctrlKey: true, shiftKey: true });
    check('Ctrl+Shift+D clears history', Panel.history.length === 0 && !$('historyEmpty').hidden);
    check('… and its cached math with it (review 2026-12-02 #19)', Panel.mathCacheSize === 0, Panel.mathCacheSize);

    // ── Memory: buttons and Ctrl shortcuts ────────────────────────────────
    await step('memory setup', '10', (t) => t === '10');
    Scientific.section.querySelector('.memrow button:last-child').click(); // MS
    check('MS', Panel.memory[0]?.display === '10', JSON.stringify(Panel.memory));
    await step('memory setup 2', '5', (t) => t === '5');
    await Panel.memoryOp('add', Scientific.current());
    check('M+', Panel.memory[0]?.display === '15', JSON.stringify(Panel.memory));
    await Panel.memoryOp('subtract', Scientific.current());
    await Panel.memoryOp('subtract', Scientific.current());
    check('M−', Panel.memory[0]?.display === '5', JSON.stringify(Panel.memory));
    Scientific.mi.clear(); Scientific.mi.insert('2*');
    key('r', { ctrlKey: true });
    check('Ctrl+R recalls into expression', Scientific.mi.text() === '2*5', Scientific.mi.text());
    key('m', { ctrlKey: true });
    check('Ctrl+M stores', Panel.memory.length === 2);
    // Saves are fire-and-forget: poll the file instead of guessing how long the write takes.
    check('memory saved to JSON', await until(async () => (await tiny.api.call('loadData')).memory.length === 2, 3000));
    key('l', { ctrlKey: true });
    check('Ctrl+L clears memory', Panel.memory.length === 0 && !$('memoryEmpty').hidden);

    // ── Phase 2: Standard / Scientific keypads, text and equation views ──
    MathInput.setView('text');
    const keyIn = (mode, label) => {
      const b = [...mode.section.querySelectorAll('button')].find((x) => x.textContent === label);
      if (!b) throw new Error(`no key "${label}" in ${mode.section.dataset.mode}`);
      b.click();
    };
    const keys = (mode, labels) => labels.forEach((l) => keyIn(mode, l));
    const res = (mode) => mode.section.querySelector('.cm-result');
    const eq = async (mode) => { await mode.equals(); return res(mode).textContent; };
    Shell.setMode('standard');
    const stdIn = Standard.section.querySelector('.mi-text'), warned = () => Standard.section.querySelector('.cm-display').classList.contains('warn');
    stdIn.value = '2 m + 3 s'; stdIn.dispatchEvent(new Event('input'));
    check('unit conflict warns while typing, before =', await until(() => res(Standard).classList.contains('warning'))
      && res(Standard).textContent === "⚠ Can't add a length (m) and a time (s)" && warned(), `${res(Standard).className} [${res(Standard).textContent}]`);
    stdIn.value = '2 m + 3 m'; stdIn.dispatchEvent(new Event('input'));
    check('… and clears once the units agree', await until(() => res(Standard).textContent === '= 5 m') && !warned(), res(Standard).textContent);
    keyIn(Standard, 'C');
    keys(Standard, ['2', '+', '3']);
    check('live preview while typing', await until(() => res(Standard).textContent === '= 5'), res(Standard).textContent);
    keys(Standard, ['×', '4']);
    check('Standard uses precedence: 2+3×4 = 14', (await eq(Standard)) === '14', res(Standard).textContent);
    keys(Standard, ['×', '2']);
    check('operator after = continues from the result', Standard.mi.text() === '14*2' && (await eq(Standard)) === '28', Standard.mi.text());
    keys(Standard, ['7']);
    check('digit after = starts over', Standard.mi.text() === '7', Standard.mi.text());
    // … unless the user clicked into the expression or moved the caret first: then keys insert there (user request 2026-11-30)
    Standard.mi.setText('0.04*12'); await eq(Standard);
    stdIn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); stdIn.setSelectionRange(3, 3); keyIn(Standard, '3');
    check('after =, click into the expression: a digit inserts at the caret (0.04 → 0.034)', Standard.mi.text() === '0.034*12', Standard.mi.text());
    await eq(Standard); stdIn.focus(); stdIn.setSelectionRange(0, 0);
    stdIn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })); keyIn(Standard, '5');
    check('after =, Home then a digit inserts at the start', Standard.mi.text() === '50.034*12', Standard.mi.text());
    keyIn(Standard, 'C'); keyIn(Standard, '7'); // back to "7" for the next check
    keyIn(Standard, 'x²');
    check('x² wraps the operand: 7² = 49', Standard.mi.text() === '(7)^2' && (await eq(Standard)) === '49', Standard.mi.text());
    keyIn(Standard, 'C'); keys(Standard, ['1', '6']); keyIn(Standard, '²√x');
    check('√ wraps: √16 = 4', (await eq(Standard)) === '4', Standard.mi.text());
    keyIn(Standard, 'C'); keys(Standard, ['4', '1/x']);
    check('1/x: 1/4 = 0.25', (await eq(Standard)) === '0.25', Standard.mi.text());
    keyIn(Standard, 'C'); keys(Standard, ['5', '+/−']);
    const neg = Standard.mi.text(); keyIn(Standard, '+/−');
    check('± toggles: 5 → (-5) → 5', neg === '(-5)' && Standard.mi.text() === '5', `${neg} then ${Standard.mi.text()}`);
    keyIn(Standard, 'C'); keys(Standard, ['5', '0', '+', '1', '0', '%']);
    check('% like Windows: 50 + 10% = 55', (await eq(Standard)) === '55', Standard.mi.text());
    keyIn(Standard, 'C'); keys(Standard, ['1', '2', '3', '⌫']);
    check('⌫ deletes one character', Standard.mi.text() === '12', Standard.mi.text());
    keyIn(Standard, 'C');
    check('C clears', Standard.mi.text() === '' && res(Standard).textContent === '');
    // A 5,001-digit answer (review 2026-12-02 #01): ans still reuses it exactly, and the next unrelated calculation runs
    Standard.mi.setText('10^5000'); await eq(Standard);
    Standard.mi.setText('ans / 10^4999'); const tenFromAns = await eq(Standard);
    Standard.mi.setText('10^5000'); await eq(Standard);
    Standard.mi.setText('2+2'); const fourAfterBig = await eq(Standard);
    check('after a 5,001-digit answer: ans/10^4999 = 10 and the next 2+2 = 4', tenFromAns === '10' && fourAfterBig === '4', `${tenFromAns} | ${fourAfterBig}`);
    keyIn(Standard, 'C');
    keys(Standard, ['9', '÷', '4']); await eq(Standard);
    check('Standard result in history', Panel.history[0]?.mode === 'standard' && Panel.history[0]?.expr === '9/4' && Panel.history[0]?.result === '2.25',
      JSON.stringify(Panel.history[0]));
    Standard.section.querySelector('.memrow button:last-child').click(); // MS
    check('Standard MS stores the result', Panel.memory[0]?.display === '2.25', JSON.stringify(Panel.memory[0]));
    await Panel.memoryOp('clear');
    Shell.setMode('graphing'); Shell.recall(Panel.history[0]);
    check('history recall returns to Standard', Shell.mode === 'standard' && Standard.mi.text() === '9/4');

    // Equation view (MathLive): templates fill in place, conversion to text both ways.
    MathInput.setView('equation');
    const mf = (mode) => mode.mi.el.querySelector('math-field');
    const fill = (mode, ...values) => { for (const v of values) { mode.mi.insert(v, v); mf(mode).executeCommand('moveToNextPlaceholder'); } };
    check('equation view shows the math field (Scientific)', !mf(Scientific).hidden && Scientific.mi.el.querySelector('.mi-text').hidden);
    // A real Alt+2 comes with the window focused; WebKit (Linux) takes no caret in an unfocused window (MathLive's
    // focus() does nothing there), so ask for focus. WSLg often refuses it while another Windows app has it: skipped then.
    if (!tiny.system.isWindows()) { await tiny.win.show(); await until(() => document.hasFocus(), 2000); }
    Shell.setMode('graphing'); key('2', { altKey: true, code: 'Digit2' });
    if (!tiny.system.isWindows() && !document.hasFocus()) skip('Alt+2 puts the caret in the equation field', 'the window has no focus (WSLg refused it)');
    else check('Alt+2 puts the caret in the equation field', await until(() => document.activeElement === mf(Scientific), 2000),
      `${document.activeElement?.tagName}.${document.activeElement?.className} window focused=${document.hasFocus()}`);
    // Standard is a plain calculator (user request): no Text/Equation toggle, no Ω, and the app-wide view leaves it in text.
    check('Standard has no view toggle or Ω button', Standard.mi.el.querySelector('.mi-bar').hidden);
    check('Standard stays in text view', Standard.mi.view === 'text' && !Standard.mi.el.querySelector('.mi-text').hidden && mf(Standard).hidden
      && Standard.mi.text() === '9/4', `${Standard.mi.view} ${Standard.mi.text()}`);
    Shell.setMode('standard'); Standard.mi.setText('2 + 3 × 4');
    check('Standard calculates while the equation view is on', (await eq(Standard)) === '14');
    Shell.setMode('scientific');
    keyIn(Scientific, 'C');
    Scientific.section.querySelector('.cm-structures button[title="Fraction"]').click();
    fill(Scientific, '3', '4');
    check('fraction template: 3/4 = 0.75', Scientific.mi.text() === '((3)/(4))' && (await eq(Scientific)) === '0.75', `${mf(Scientific).value} -> ${Scientific.mi.text()}`);
    keyIn(Scientific, 'C');
    Scientific.section.querySelector('.cm-structures button[title^="Sum"]').click();
    fill(Scientific, '1', '10', 'n');
    check('Σ template: Σ n for n=1..10 = 55', (await eq(Scientific)) === '55', `${mf(Scientific).value} -> ${Scientific.mi.text()}`);
    keyIn(Scientific, 'C');
    Scientific.section.querySelector('.cm-structures button[title^="Definite integral"]').click();
    fill(Scientific, '0', '3', 'x^2');
    check('∫ template: ∫₀³ x² dx = 9', (await eq(Scientific)) === '9', `${mf(Scientific).value} -> ${Scientific.mi.text()}`);
    keyIn(Scientific, 'C');
    Scientific.section.querySelector('.cm-structures button[title^="Logarithm to any base"]').click();
    fill(Scientific, '2', '8');
    check('log-base template: log₂ 8 = 3', (await eq(Scientific)) === '3', `${mf(Scientific).value} -> ${Scientific.mi.text()}`);
    keyIn(Scientific, 'C'); keys(Scientific, ['1', '6']); keyIn(Scientific, '²√x');
    check('√ key wraps in equation view', (await eq(Scientific)) === '4', mf(Scientific).value);
    keyIn(Scientific, 'C'); Scientific.mi.setText('0.04*12'); await eq(Scientific);
    mf(Scientific).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); mf(Scientific).executeCommand('moveToMathfieldStart'); keyIn(Scientific, '5');
    check('equation view: after =, click into the expression and a digit inserts at the caret', Scientific.mi.text() === '50.04*12', `${mf(Scientific).value} -> ${Scientific.mi.text()}`);
    keyIn(Scientific, 'C'); keyIn(Scientific, 'π'); keyIn(Scientific, '÷'); keyIn(Scientific, '2');
    MathInput.setView('text');
    check('equation → text conversion', Scientific.mi.text() === 'pi/2', Scientific.mi.text());
    Scientific.mi.setText('sqrt(16)/2 + log(8, 2)');
    MathInput.setView('equation');
    check('text → equation conversion', mf(Scientific).value.includes('\\sqrt{16}') && /\\log\s*_\{2\}/.test(mf(Scientific).value), mf(Scientific).value);
    check('converted equation evaluates the same', (await eq(Scientific)) === '5', Scientific.mi.text());
    key('e', { ctrlKey: true });
    check('Ctrl+E toggles the view', MathInput.view === 'text');
    check('input view persisted', (await tiny.store.get('inputView')) === 'text');

    // Scientific keys: 2nd, trig menu, DEG and F-E toggles, symbols palette
    keyIn(Scientific, 'C');
    keyIn(Scientific, '2nd');
    check('2nd swaps keys', [...Scientific.section.querySelectorAll('.cm-keys button')].some((b) => b.textContent === 'x³')
      && [...Scientific.section.querySelectorAll('.cm-keys button')].some((b) => b.textContent === 'eˣ'));
    keyIn(Scientific, '2nd');
    await choose('angle', 'deg');
    check('DEG button shows the angle unit', [...Scientific.section.querySelectorAll('.cm-top button')].some((b) => b.textContent === 'DEG'));
    keyIn(Scientific, 'Trigonometry ▾');
    keyIn(Scientific, 'sin'); keys(Scientific, ['3', '0']);
    check('trig menu inserts sin( in degrees: sin(30) = 0.5', (await eq(Scientific)).endsWith('0.5') || res(Scientific).textContent === '1/2', `${Scientific.mi.text()} = ${res(Scientific).textContent}`);
    [...Scientific.section.querySelectorAll('.cm-top button')].find((b) => b.textContent === 'DEG').click();
    check('DEG button cycles to RAD', $('angle').value === 'rad');
    await idle();
    [...Scientific.section.querySelectorAll('.cm-top button')].find((b) => b.textContent === 'F-E').click();
    check('F-E toggles scientific notation', $('notation').value === 'scientific');
    await choose('notation', 'normal');
    keyIn(Scientific, 'C');
    // Equation palette (user request): one tabbed palette for every equation field, docked under the field; 123 = keypad
    const pal = () => Scientific.mi.el.querySelector('.mi-palette');
    const palTab = (n) => [...pal().querySelectorAll('.pa-tabs button')].find((b) => b.textContent === n);
    const palBtn = (l) => [...pal().querySelectorAll('.pa-grid button')].find((b) => b.textContent === l);
    Scientific.mi.el.querySelector('.mi-sym').click();
    check('Ω docks the palette under the field with 8 tabs', !pal().hidden && getComputedStyle(pal()).position === 'static'
      && [...pal().querySelectorAll('.pa-tabs button')].map((b) => b.textContent).join() === '123,Basics,Functions,Calculus,Conditions,Greek,Constants,Units',
      [...pal().querySelectorAll('.pa-tabs button')].map((b) => b.textContent).join());
    palTab('Greek').click(); palBtn('α').click();
    check('Ω palette inserts α (Greek tab)', Scientific.mi.text() === 'α', Scientific.mi.text());
    Scientific.mi.clear(); palTab('123').click();
    for (const l of ['2', '×', '3', '+', '1']) palBtn(l).click();
    palBtn('Enter').click(); await idle();
    check('123 tab: mouse-only entry, Enter evaluates (2×3+1 = 7)', sci().textContent === '7', sci().textContent);
    check('palette clicks keep focus in the field', document.activeElement === Scientific.mi.el.querySelector('.mi-text'), document.activeElement?.className);
    palBtn('5').click();
    check('123 after =: a digit starts over, like the keypad', Scientific.mi.text() === '5', Scientific.mi.text());
    palBtn('Enter').click(); await idle(); palBtn('×').click(); palBtn('2').click();
    check('… an operator continues from the result', Scientific.mi.text() === '5*2', Scientific.mi.text());
    palBtn('Enter').click(); await idle(); palBtn('Clear').click();
    check('… Clear also clears the result line', Scientific.mi.text() === '' && sci().textContent === '', `[${Scientific.mi.text()}] [${sci().textContent}]`);
    MathInput.setView('equation'); Scientific.mi.clear();
    palTab('Basics').click(); palBtn('√').click(); palTab('123').click(); palBtn('1').click(); palBtn('6').click();
    check('equation view: √ then digits fill its box', Scientific.mi.text() === 'sqrt(16)', Scientific.mi.text());
    palBtn('⌫').click();
    check('⌫ deletes backward', Scientific.mi.text() === 'sqrt(1)', Scientific.mi.text());
    MathInput.setView('text'); Scientific.mi.clear();
    palTab('Calculus').click(); palBtn('Σ').click();
    check('Calculus tab: Σ inserts sum( , n, 1, 10) with the caret in the first slot', Scientific.mi.text() === 'sum(, n, 1, 10)', Scientific.mi.text());
    const vague = [];
    for (const t of ['123', 'Basics', 'Functions', 'Calculus', 'Conditions', 'Greek', 'Constants', 'Units']) {
      palTab(t).click();
      for (const b of pal().querySelectorAll('.pa-grid button')) {
        if (b.title.length < 6 || b.title === b.textContent) vague.push(`${t}/${b.textContent}`);
        if (['Conditions', 'Units'].includes(t) && !/Example: /.test(b.title)) vague.push(`${t}/${b.textContent} (no example)`);
      }
    }
    palTab('Calculus').click();
    check('every palette button explains itself (Conditions and Units with an example)', !vague.length, vague.join(' '));
    check('palette tab remembered per mode', await until(async () => (await tiny.store.get('paletteTab'))?.scientific === 'calculus', 3000));
    palTab('Constants').click();
    check('Constants tab: π e i ∞ and CODATA constants with units', !!palBtn('π') && !!palBtn('ħ') && /J\*s/.test(palBtn('ħ').title), palBtn('ħ')?.title);
    const cLabels = [...pal().querySelectorAll('.pa-grid button')].map((b) => b.textContent);
    check('constant labels are unique, subscripts drawn (qₑ, k_B as k with B below)', !cLabels.some((l) => l.includes('_')) && new Set(cLabels).size === cLabels.length
      && !!palBtn('qₑ') && !!pal().querySelector('.pa-grid button sub'), cLabels.join(' '));
    check('… no constants data gives no constant buttons (the tab then shows a note)', Palette.constantButtons([]).length === 0
      && typeof Palette.TABS.find((t) => t.id === 'constants').note === 'function');
    const notKept = [...pal().querySelectorAll('button')].filter((b) => {
      const ev = new PointerEvent('pointerdown', { bubbles: true, cancelable: true }); b.dispatchEvent(ev); return !ev.defaultPrevented;
    });
    check('pressing any palette button or tab keeps the focus in the field (pointerdown prevented)', !notKept.length, notKept.map((b) => b.textContent).join(' '));
    const sciBad = paletteInsertsEverywhere(Scientific.mi, pal(), ['text', 'equation']);
    MathInput.setView('text');
    check('Scientific: every palette tab inserts, in the Text and the Equation view', !sciBad.length, sciBad.join(' '));
    palTab('Calculus').click();
    Scientific.mi.el.querySelector('.mi-sym').click();
    check('Ω again closes it', pal().hidden);
    const exWrong = [];
    for (const b of Palette.examples()) {
      const got = await compute({ op: 'evaluate', expr: b.example.expr }).then((r) => r.numeric ?? r.exact, (e) => e?.message || String(e));
      if (got !== b.example.expect) exWrong.push(`${b.label}: ${b.example.expr} gave ${got}, the tooltip says ${b.example.expect}`);
    }
    check(`all ${Palette.examples().length} palette examples give the stated result`, !exWrong.length && Palette.examples().length >= 45, exWrong.join(' | '));
    keyIn(Scientific, 'C');

    // ── Phase 3: Programmer (integers, bases, bitwise, shifts, bits) and IEEE 754 ──
    Shell.setMode('programmer');
    const PG = Programmer, pgs = PG.section;
    PG.setView('keypad'); PG.setBase('DEC'); PG.setWord('QWORD'); PG.setSigned(true);
    const pk = (k) => { const b = pgs.querySelector(`[data-k="${k}"]`); if (!b) throw new Error('no programmer key ' + k); b.click(); };
    const pres = () => pgs.querySelector('.cm-result').textContent;
    const baseVal = (b) => pgs.querySelector(`.pg-base[data-base="${b}"] .pg-base-val`).textContent;
    const tool = (label) => [...pgs.querySelectorAll('.pg-toolbar button')].find((b) => b.textContent === label);
    pk('clear'); ['2', '+', '3', '*', '4'].forEach(pk); pk('equals');
    check('Programmer precedence: 2+3×4 = 14', pres() === '14' && baseVal('HEX') === 'E' && baseVal('BIN') === '1110' && baseVal('OCT') === '16',
      `${pres()} HEX ${baseVal('HEX')} BIN ${baseVal('BIN')}`);
    check('hex keys disabled in DEC', pgs.querySelector('[data-k="hex-A"]').disabled && !pgs.querySelector('[data-k="9"]').disabled);
    PG.setBase('HEX');
    check('switching base re-shows the result', pres() === 'E' && PG.state.base === 'HEX' && !pgs.querySelector('[data-k="hex-F"]').disabled);
    pk('clear'); ['hex-F', 'hex-F'].forEach(pk);
    tool('Bitwise ▾').click(); [...pgs.querySelectorAll('.cm-menu button')].find((b) => b.textContent === 'AND').click();
    ['0', 'hex-F'].forEach(pk); pk('equals');
    check('Bitwise menu: FF AND 0F = F', pres() === 'F', pgs.querySelector('.pg-input').value);
    pgs.querySelector('.pg-input').value = '255 + 1';
    PG.setBase('BIN');
    check('BIN disables 2-9', pgs.querySelector('[data-k="2"]').disabled && !pgs.querySelector('[data-k="1"]').disabled);
    PG.setBase('HEX'); pgs.querySelector('.pg-input').value = 'F0 XOR FF'; PG.setBase('DEC');
    check('base switch converts the expression', pgs.querySelector('.pg-input').value === '240 XOR 255', pgs.querySelector('.pg-input').value);
    PG.equals();
    check('XOR in DEC = 15', pres() === '15');
    const comp = (c) => pgs.querySelector(`.pg-comp[data-comp="${c}"] .pg-base-val`).textContent;
    check("1's / 2's complement of 15 in DEC: -16 / -15", comp('1') === '-16' && comp('2') === '-15', `${comp('1')} / ${comp('2')}`);
    PG.setBase('HEX');
    check("complements in HEX (QWORD)", comp('1') === 'FFFF FFFF FFFF FFF0' && comp('2') === 'FFFF FFFF FFFF FFF1', `${comp('1')} / ${comp('2')}`);
    PG.setWord('BYTE');
    check("complements in HEX (BYTE): F0 / F1", comp('1') === 'F0' && comp('2') === 'F1', `${comp('1')} / ${comp('2')}`);
    pgs.querySelector('.pg-comp[data-comp="2"]').click();
    check("clicking 2's comp uses it", pgs.querySelector('.pg-input').value === 'F1' && pres() === '= F1', `${pgs.querySelector('.pg-input').value} ${pres()}`);
    PG.setWord('QWORD'); PG.setBase('DEC');
    PG.setWord('BYTE');
    pgs.querySelector('.pg-input').value = '127 + 1'; PG.equals();
    check('BYTE signed wraps: 127 + 1 = -128', pres() === '-128', pres());
    tool('Signed').click();
    check('Unsigned shows 128', pres() === '128' && tool('Unsigned'), pres());
    tool('Unsigned').click();
    pgs.querySelector('.pg-input').value = '-128 >> 1'; PG.equals();
    check('arithmetic >> keeps the sign: -128 >> 1 = -64', pres() === '-64', pres());
    tool('Bit shift ▾').click(); pgs.querySelector('.cm-menu [data-shift="logical"]').click();
    PG.equals();
    check('logical >> fills with 0: 0x80 >> 1 = 64', pres() === '64', pres());
    tool('Bit shift ▾').click(); pgs.querySelector('.cm-menu [data-shift="rotate"]').click();
    check('rotate mode relabels shift keys RoL / RoR', pgs.querySelector('[data-k="lsh"]').textContent === 'RoL' && pgs.querySelector('[data-k="rsh"]').textContent === 'RoR');
    pgs.querySelector('.pg-input').value = '129 ROL 1'; PG.equals();
    check('ROL on BYTE: 0x81 rol 1 = 3', pres() === '3', pres());
    tool('Bit shift ▾').click(); pgs.querySelector('.cm-menu [data-shift="arithmetic"]').click();
    PG.setWord('QWORD');
    pgs.querySelector('.pg-input').value = '1/0'; PG.equals();
    check('divide by zero', pres() === 'Cannot divide by zero');
    pgs.querySelector('.pg-input').value = '1.5'; PG.equals();
    check('decimal point rejected', pres() === 'Programmer mode works with whole numbers', pres());
    const pin = pgs.querySelector('.pg-input');
    pin.value = '12+3'; PG.equals();
    pin.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); pin.setSelectionRange(1, 1);
    [...pgs.querySelectorAll('.cm-keys button')].find((b) => b.textContent === '4').click();
    check('after =, click into the expression: a digit inserts at the caret (12 → 142)', pin.value === '142+3', pin.value);
    pin.value = '5'; PG.equals();
    PG.setView('bits');
    const bitOn = (i) => pgs.querySelector(`.pg-bit[data-bit="${i}"]`).classList.contains('on');
    check('bits view shows 5 = 101', bitOn(0) && !bitOn(1) && bitOn(2) && pgs.querySelectorAll('.pg-bit').length === 64);
    pgs.querySelector('.pg-bit[data-bit="1"]').click();
    check('flipping bit 1 gives 7', pgs.querySelector('.pg-input').value === '7' && bitOn(1), pgs.querySelector('.pg-input').value);
    PG.setWord('BYTE');
    check('BYTE shows 8 bits', pgs.querySelectorAll('.pg-bit').length === 8);
    PG.setWord('QWORD'); PG.setView('keypad');
    pgs.querySelector('.pg-input').value = 'FF'; PG.setBase('HEX'); PG.equals();
    check('Programmer history keeps the base', Panel.history[0]?.mode === 'programmer' && Panel.history[0]?.base === 'HEX' && Panel.history[0]?.result === 'FF (255)',
      JSON.stringify(Panel.history[0]));
    pgs.querySelector('.memrow button:last-child').click(); // MS
    check('Programmer MS stores the decimal value', Panel.memory[0]?.value === '255', JSON.stringify(Panel.memory[0]));
    PG.setBase('DEC'); pk('clear');
    Shell.setMode('graphing'); Shell.recall(Panel.history[0]);
    check('history recall returns to Programmer in HEX', Shell.mode === 'programmer' && PG.state.base === 'HEX' && pres() === 'FF');
    pk('clear'); key('r', { ctrlKey: true });
    check('MR inserts memory in the current base', pgs.querySelector('.pg-input').value === 'FF', pgs.querySelector('.pg-input').value);
    await Panel.memoryOp('clear');
    check('Programmer settings persisted', (await tiny.store.get('progBase')) === 'HEX' && (await tiny.store.get('progWord')) === 'QWORD');

    // IEEE 754 view
    PG.setView('ieee');
    const ieeeRow = (k) => [...pgs.querySelectorAll('.pg-info tr')].find((r) => r.cells[0].textContent === k)?.cells[1].textContent;
    pgs.querySelector('.pg-ieee [data-fmt="32"]').click();
    PG.ieeeFromText('0.1');
    check('0.1 → binary32 bits 3DCCCCCD', pgs.querySelector('.pg-ieee-hex').value === '3DCCCCCD', pgs.querySelector('.pg-ieee-hex').value);
    check('0.1f stored value is exact', ieeeRow('Stored value') === '0.100000001490116119384765625', ieeeRow('Stored value'));
    check('0.1f conversion error', ieeeRow('Conversion error') === '1.49011e-9', ieeeRow('Conversion error'));
    check('0.1f fields: Normal, exponent 123 − 127 = -4', ieeeRow('Class') === 'Normal' && ieeeRow('Exponent').startsWith('123 − 127 = -4'), ieeeRow('Exponent'));
    pgs.querySelector('.pg-fbit[data-bit="31"]').click();
    check('flipping the sign bit gives -0.1f', pgs.querySelector('.pg-ieee-hex').value === 'BDCCCCCD' && ieeeRow('Sign').startsWith('1'), pgs.querySelector('.pg-ieee-hex').value);
    pgs.querySelector('.pg-ieee [data-fmt="64"]').click();
    PG.ieeeFromText('0.1');
    check('0.1 → binary64 bits 3FB999999999999A', pgs.querySelector('.pg-ieee-hex').value === '3FB999999999999A' && pgs.querySelectorAll('.pg-fbit').length === 64);
    const preset = (l) => [...pgs.querySelectorAll('.pg-ieee .cm-structures button')].find((b) => b.textContent === l).click();
    preset('−0'); check('−0 preset', ieeeRow('Class') === '−0' && pgs.querySelector('.pg-ieee-hex').value === '8000000000000000');
    preset('NaN'); check('NaN preset is a quiet NaN', ieeeRow('Class') === 'NaN (quiet)');
    preset('∞'); check('∞ preset', ieeeRow('Class') === '+Infinity' && pgs.querySelector('.pg-ieee-hex').value === '7FF0000000000000');
    PG.ieeeFromHex('0000000000000001');
    check('hex 1 is the smallest subnormal', ieeeRow('Class') === 'Subnormal' && ieeeRow('Stored value').startsWith('0.000000000000000000000000'));
    PG.ieeeFromText('1..2');
    check('bad decimal shows a message', pgs.querySelector('.pg-ieee .mi-error').textContent === 'Enter a decimal number, Infinity or NaN');
    pgs.querySelector('.pg-ieee [data-fmt="32"]').click();
    PG.setView('keypad'); PG.setBase('DEC');

    // ── Phase 5: Symbolic solver ──────────────────────────────────────────
    MathInput.setView('text');
    Shell.setMode('symbolic');
    const SY = Symbolic, sys = SY.section;
    const solve = async (action, expr, opts = {}) => {
      SY.setAction(action);
      for (const [k, v] of Object.entries(opts)) $('sy-' + k).value = v;
      SY.mi.setText(expr);
      await SY.run();
      return sys.querySelector('.sy-card.error')?.textContent ?? SY.last?.result_text;
    };
    const stepTexts = () => [...sys.querySelectorAll('.sy-steptext')].map((s) => s.textContent);
    const untitled = [...sys.querySelectorAll('button, input, select')].filter((el) => !el.title && !el.closest('[title]')).map((el) => `${el.tagName}.${el.className}#${el.id} ${el.textContent}`);
    check('every Symbolic button and field has a tooltip', !untitled.length, untitled.join(' | '));
    check('action tooltips explain and give an example', [...sys.querySelectorAll('.sy-actions button')].every((b) => b.title.length > 30)
      && /Laplace transform/.test(sys.querySelector('[data-action="laplace"]').title) && /Example/.test(sys.querySelector('[data-action="fourier"]').title));
    check('quadratic: x = 3, x = 2', (await solve('solve', 'x^2 - 5x + 6 = 0')) === 'x = 3, x = 2', SY.last?.result_text);
    check('quadratic steps shown (discriminant, formula)', stepTexts().some((t) => t.startsWith('Discriminant')) && stepTexts().some((t) => t.startsWith('Quadratic formula')),
      stepTexts().join(' | '));
    check('result rendered as math', !!sys.querySelector('.sy-answer .ML__latex, .sy-answer [class^="ML__"]'), sys.querySelector('.sy-answer')?.innerHTML.slice(0, 80));
    check('steps rendered as math', sys.querySelectorAll('.sy-stepmath .ML__latex, .sy-stepmath [class^="ML__"]').length > 0);
    check('system by Gauss–Jordan', (await solve('solve', 'x + y = 3, x - y = 1')) === 'x = 2, y = 1' && stepTexts().some((t) => t.startsWith('R2 ←')), stepTexts().slice(0, 4).join(' | '));
    check('inequality with sign table', (await solve('solve', 'x^2 - 4 < 0')) === '-2 < x < 2' && stepTexts().some((t) => t.startsWith('Test the sign')));
    check('derivative: product + chain rule steps', (await solve('derivative', 'x^2 sin(x)')) === 'x*(x*cos(x) + 2*sin(x))' && stepTexts().some((t) => t.startsWith('Product rule')));
    check('Graph hint names the rows it sends', sys.querySelector('.sy-graphhint')?.textContent === 'Sends x^2 sin(x) and x*(x*cos(x) + 2*sin(x))'
      && /Sends x\^2 sin/.test(sys.querySelector('.sy-graph').title), sys.querySelector('.sy-graphhint')?.textContent);
    const rowsBefore = Graphing.state.rows.length;
    sys.querySelector('.sy-graph').click();
    check('Graph adds the function and its derivative to Graphing', Shell.mode === 'graphing' && Graphing.state.rows.length === rowsBefore + 2
      && Graphing.state.rows.at(-2).text === 'x^2 sin(x)' && Graphing.state.rows.at(-1).text === 'x*(x*cos(x) + 2*sin(x))', Graphing.state.rows.slice(-2).map((r) => r.text).join(' | '));
    Graphing.setRows(['x^3 - 2x']);
    Shell.setMode('symbolic');
    await solve('solve', '2x + 3 = 7');
    sys.querySelector('.sy-graph').click();
    check('Graph from Solve: both sides, the solution is their intersection', Graphing.state.rows.slice(-2).map((r) => r.text).join(' | ') === 'y = 2x + 3 | y = 7'
      && await until(() => Graphing.last?.poi?.some((p) => p.kind === 'intersection' && Math.abs(p.x - 2) < 1e-6 && Math.abs(p.y - 7) < 1e-6)),
      JSON.stringify(Graphing.last?.poi ?? []).slice(0, 300));
    Graphing.setRows(['x^3 - 2x']);
    Shell.setMode('symbolic');
    await solve('simplify', 'x^2 + y^2');
    sys.querySelector('.sy-graph').click();
    check('Graph of a function of x and y switches Graphing to 3D', Graphing.state.mode === '3d' && Graphing.state.rows.at(-1).text === 'x^2 + y^2', Graphing.state.mode);
    Graphing.setMode('2d');
    Graphing.setRows(['x^3 - 2x']);
    Shell.setMode('symbolic');
    await solve('ode', "y' = y", { ics: '' });
    sys.querySelector('.sy-graph').click();
    check('Graph of an ODE solution makes C_1 a slider', await until(() => 'C_1' in Graphing.state.sliders), Object.keys(Graphing.state.sliders).join(','));
    Graphing.setRows(['x^3 - 2x']);
    Shell.setMode('symbolic');
    await solve('det', '[[1,2],[3,4]]');
    check("a matrix result's Graph button is disabled and says why", sys.querySelector('.sy-graph')?.disabled
      && /matrix or vector can't be graphed/.test(sys.querySelector('.sy-graphhint')?.textContent), sys.querySelector('.sy-graphhint')?.textContent);
    // User's picture (2026-10-18): a coefficient before the prime said "Write the derivative with primes"
    MathInput.setView('equation');
    check("3y' + 4.5y + 20 = 43 with y(0) = 4 (equation view)", (await solve('ode', "3y' + 4.5y + 20 = 43", { ics: 'y(0)=4' })) === '46/9 - 10*exp(-3*x/2)/9',
      `${SY.mi.text()} -> ${sys.querySelector('.sy-card.error')?.textContent ?? SY.last?.result_text}`);
    MathInput.setView('text');
    $('sy-ics').value = '';
    // Stop button: a slow calculation (self-test-only sleep op) is stopped; the next one works
    const call = tiny.api.call;
    tiny.api.call = (name, p) => call.call(tiny.api, name, name === 'compute' && p?.op === 'symbolic' ? { ...p, op: 'sleep', seconds: 20 } : p);
    SY.setAction('simplify'); SY.mi.setText('x + x');
    const slow = SY.run();
    tiny.api.call = call;
    const stop = sys.querySelector('.sy-stop');
    check('Stop shows while the solver runs', await until(() => !stop.hidden));
    const stopAt = performance.now();
    stop.click();
    await slow;
    check('Stop ends the calculation (no crash log) and hides itself', performance.now() - stopAt < 3000 && stop.hidden
      && sys.querySelector('.sy-card.error')?.textContent === 'Stopped. The solver restarts on the next calculation.',
      `${Math.round(performance.now() - stopAt)} ms: ${sys.querySelector('.sy-card.error')?.textContent}`);
    check('… and the next calculation works', (await solve('simplify', 'x + x')) === '2*x', SY.last?.result_text);
    // The same once the calculation is surely running in Python (the press above can land before it gets there)
    tiny.api.call = (name, p) => call.call(tiny.api, name, name === 'compute' && p?.op === 'symbolic' ? { ...p, op: 'sleep', seconds: 20 } : p);
    const slow2 = SY.run();
    tiny.api.call = call;
    await new Promise((r) => setTimeout(r, 1500));
    const stopAt2 = performance.now();
    stop.click();
    await slow2;
    check('Stop kills a running calculation', performance.now() - stopAt2 < 3000
      && sys.querySelector('.sy-card.error')?.textContent === 'Stopped. The solver restarts on the next calculation.',
      `${Math.round(performance.now() - stopAt2)} ms: ${sys.querySelector('.sy-card.error')?.textContent}`);
    check('… and the worker restarts for the next one', (await solve('simplify', 'x + x')) === '2*x', SY.last?.result_text);
    // ── Adjacency-matrix graphs (2026-10-18): one stage = diagram + grid, plain SVG (matrixgraph.js) ──
    const C = '[[0,1,0,0],[0,0,1,0],[0,0,0,1],[1,0,1,0]]'; // 1→2, 2→3, 3→4, 4→1, 4→3
    const v2 = await compute({ op: 'symbolic', action: 'power', expr: C, k: '2' });
    const st = MatrixGraph.stage(v2.matrix, { order: [0, 1, 2, 3], directed: true, prev: v2.input, tokens });
    document.body.append(st);
    const kinds = (k) => st.querySelectorAll(`.mg-edge[data-kind="${k}"]`).length;
    check('stage draws the result diagram and grid', st.querySelectorAll('.mg-v').length === 4 && st.querySelectorAll('.mg-cell').length === 16);
    check('change colours: A → A² has 6 new, 5 gone, 0 changed edges', kinds('new') === 6 && kinds('gone') === 5 && kinds('changed') === 0,
      `${kinds('new')}/${kinds('gone')}/${kinds('changed')}`);
    check('loops for diagonal entries with a smaller arrowhead', st.querySelectorAll('.mg-edge[data-i="2"][data-j="2"]').length === 1
      && /loop/.test(st.querySelector('.mg-edge[data-i="2"][data-j="2"]')?.getAttribute('marker-end')));
    st.remove();
    const sym = MatrixGraph.stage((await compute({ op: 'symbolic', action: 'graphview', expr: '[[0,1,0],[1,0,1],[0,1,0]]' })).matrix, { order: [0, 1, 2], directed: false, prev: null, tokens });
    check('undirected: one line per pair, no arrowheads', sym.querySelectorAll('.mg-edge').length === 2 && ![...sym.querySelectorAll('.mg-edge')].some((p) => p.hasAttribute('marker-end')));
    check('positions follow the order', JSON.stringify(MatrixGraph.positions(4, [2, 0, 1, 3])[2].map(Math.round)) === JSON.stringify([160, 40]));
    // Stages in Symbolic: Graph view, transforms, Apply to result, the chain's style and order
    await solve('graphview', C);
    check('Graph view makes one stage with a diagram and a grid', SY.chain.stages.length === 1 && sys.querySelectorAll('.mg-stage').length === 1, SY.chain.stages.length);
    await solve('power', C, { k: '2' });
    check('a transform run directly makes two stages (input + result)', SY.chain.stages.map((s) => s.label).join(' | ') === 'Stage 1 · A | Stage 2 · A²',
      SY.chain.stages.map((s) => s.label).join(' | '));
    const pos = () => [...sys.querySelectorAll('.mg-stage')].map((s) => [...s.querySelectorAll('.mg-v circle')].map((c) => c.getAttribute('cx') + ',' + c.getAttribute('cy')).join(' '));
    await SY.apply(1, 'glaplacian');
    check('Apply to result chains a third stage; vertices stay put', SY.chain.stages.length === 3 && new Set(pos()).size === 1, pos().join(' / '));
    await SY.apply(0, 'transpose');
    check('applying to an earlier stage replaces the later ones', SY.chain.stages.map((s) => s.label).join(' | ') === 'Stage 1 · A | Stage 2 · Aᵀ',
      SY.chain.stages.map((s) => s.label).join(' | '));
    await solve('graphview', '[[0,1,0],[1,0,1],[0,1,0]]');
    check('symmetric chain draws lines', !SY.chain.directed);
    await SY.apply(0, 'transition');
    check('a non-symmetric stage turns the whole chain into arrows', SY.chain.directed
      && [...sys.querySelectorAll('.mg-stage')].every((s) => [...s.querySelectorAll('.mg-edge')].every((p) => p.hasAttribute('marker-end'))));
    await solve('graphview', '[[0,0,1,0],[0,0,0,1],[1,0,0,0],[0,1,0,0]]');
    const orderSel = sys.querySelector('.mg-order');
    orderSel.value = 'clusters'; orderSel.dispatchEvent(new Event('change'));
    const o = SY.chain.order;
    check('Order: Clusters puts each block side by side', Math.abs(o.indexOf(0) - o.indexOf(2)) === 1 && Math.abs(o.indexOf(1) - o.indexOf(3)) === 1, o.join());
    // Drag a grid header onto another (pointer events: SVG text can't use HTML drag and drop)
    const head = (v) => sys.querySelector(`.mg-head[data-axis="row"][data-v="${v}"]`);
    const first = SY.chain.order[0];
    head(3).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    head(first).dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    const top = sys.querySelector('.mg-stage .mg-v[data-v="3"] circle');
    check('dragging a header moves that vertex (to the top here)', SY.chain.order[0] === 3 && Math.round(+top.getAttribute('cy')) === 40, SY.chain.order.join());
    check('tmul with a typed T', (await solve('tmul', '[[0,1],[1,0]]', { T: '[[1,1],[0,1]]' })) === '[[1, 1], [1, 0]]', SY.last?.result_text);
    await solve('graphview', '[[0, θ], [1, 0]]');
    check('letters: the card says the graph needs numbers', /needs numbers: θ/.test(sys.querySelector('.sy-graphnote')?.textContent ?? ''), sys.querySelector('.sy-graphnote')?.textContent);
    const big = JSON.stringify([...Array(16)].map((_, i) => [...Array(16)].map((_, j) => +((i + 1) % 16 === j))));
    await solve('graphview', big);
    check('a 16 × 16 matrix draws (long input accepted)', sys.querySelectorAll('.mg-stage .mg-v').length === 16, sys.querySelector('.sy-card.error')?.textContent);
    // Explain an entry (click a grid cell) and ▶ Play
    await solve('power', C, { k: '3' });
    sys.querySelectorAll('.mg-stage')[1].querySelector('.mg-cell[data-i="3"][data-j="2"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const exText = () => sys.querySelector('.mg-explain')?.textContent ?? '';
    check('explain a product entry: the sum written out', exText().includes('(A³)₄₃ = row 4 · column 3 = 0·0 + 1·1 + 0·0 + 1·1 = 2'), exText());
    check('… and the walks it counts', exText().includes('Walks of length 3 from 4 to 3: 4 → 1 → 2 → 3, 4 → 3 → 4 → 3'), exText());
    check('… highlighted in the diagram', sys.querySelectorAll('.mg-stage .mg-edge.mg-hl').length > 0);
    await solve('glaplacian', '[[0,1,0],[1,0,1],[0,1,0]]');
    sys.querySelectorAll('.mg-stage')[1].querySelector('.mg-cell[data-i="1"][data-j="1"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    check('explain a Laplacian entry by its rule', exText().includes('L₂₂ = degree of vertex 2 = 2'), exText());
    const dense = [...Array(16)].map(() => Array(16).fill(1));
    const wt0 = performance.now(), wk = MatrixGraph.walks(dense, 0, 1, 8, {});
    check('walk listing stops early on a huge count', !wk.complete && wk.list.length === 10 && performance.now() - wt0 < 500, `${wk.list.length} ${Math.round(performance.now() - wt0)} ms`);
    const s2 = sys.querySelectorAll('.mg-stage')[1];
    sys.querySelectorAll('.mg-card')[1].querySelector('.mg-play').click();
    check('▶ Play animates to the final state', await until(() => s2.dataset.played === '1', 3000));
    // Final review fixes
    check('after Play no inline opacity is left (hover dim and explain highlights work again)', [...s2.querySelectorAll('.mg-edge, .mg-label')].every((e) => !e.style.opacity));
    const deadEnd = [...Array(16)].map((_, i) => [...Array(16)].map((_, j) => +((i < 10 && j < 10) || (i >= 9 && j === i + 1))));
    const wk2 = MatrixGraph.walks(deadEnd, 0, 15, 8, {});
    check('walk search prunes dead ends (10 walks found, not "no walk")', wk2.list.length === 10 && wk2.complete, `${wk2.list.length} ${wk2.complete}`);
    const half = await compute({ op: 'symbolic', action: 'power', expr: JSON.stringify(Array(5).fill(Array(5).fill('1/2'))).replace(/"/g, ''), k: '8' });
    const exHalf = MatrixGraph.explain({ view: half.matrix, action: 'power', short: 'A⁸', k: 8 }, half.input, 0, 1).lines.join(' | ');
    check('weighted walks: no "in all" count from a weight sum', !exHalf.includes('in all') && exHalf.includes('product of'), exHalf);
    const ones = await compute({ op: 'symbolic', action: 'power', expr: JSON.stringify(Array(5).fill(Array(5).fill(1))), k: '8' });
    const exOnes = MatrixGraph.explain({ view: ones.matrix, action: 'power', short: 'A⁸', k: 8 }, ones.input, 0, 1).lines.join(' | ');
    check('0/1 walks still give the total', exOnes.includes(', and more (78125 in all)'), exOnes);
    const loopL = await compute({ op: 'symbolic', action: 'glaplacian', expr: '[[1,1],[1,0]]' });
    const exLoop = MatrixGraph.explain({ view: loopL.matrix, action: 'glaplacian', short: 'L' }, loopL.input, 0, 0).lines[0];
    check('Laplacian diagonal with a loop: degree minus the loop', exLoop === 'L₁₁ = degree of vertex 1 − loop a₁₁ = 2 − 1 = 1', exLoop);
    const sink = await compute({ op: 'symbolic', action: 'transition', expr: '[[0,1],[0,0]]' });
    const exSink = MatrixGraph.explain({ view: sink.matrix, action: 'transition', short: 'P' }, sink.input, 1, 0).lines[0];
    check('transition on a zero row: no division by zero in the text', exSink === 'P₂₁ = 0: vertex 2 has no edges out, so its row stays 0', exSink);
    const d8 = MatrixGraph.stage((await compute({ op: 'symbolic', action: 'graphview', expr: 'dft(8)' })).matrix, { order: [...Array(8).keys()], directed: false, prev: null, tokens });
    const d8labels = [...d8.querySelectorAll('.mg-label')].map((l) => l.firstChild.textContent);
    check('complex edge labels keep the imaginary part', d8labels.some((t) => /^0\.707-0\.707i$/.test(t)) && !d8labels.includes('0.707'), d8labels.slice(0, 8).join(' '));
    await solve('graphview', 'dft(16)');
    check('a long result is stored short in history (keeps history.json small)', Panel.history[0].result.length <= 2001 && Panel.history[0].value === null,
      `${Panel.history[0].result.length} ${Panel.history[0].value?.length}`);
    await solve('graphview', '[[0,1],[1,0]]');
    SY.chain.stages[0].text = '[[' + '1, '.repeat(4000) + '1]]';
    await SY.apply(0, 'transpose');
    check('chaining a matrix too long to send says why', /too long/.test(sys.querySelector('.mg-note')?.textContent ?? ''), sys.querySelector('.mg-note')?.textContent);
    const fnText = Manual.SECTIONS.find((s) => s.id === 'functions')?.html ?? '';
    check('the Functions page lists the graph-matrix functions', ['glaplacian', 'nlaplacian', 'transition', 'incidence', 'dft', 'hadamard', 'jacobian'].every((f) => fnText.includes(f)));
    // Deferred minors (2026-10-18)
    await solve('graphview', C);
    const applying = SY.apply(0, 'transpose');
    check('Apply shows Working…, offers Stop and locks the menus while it runs', !!sys.querySelector('.mg-card .mg-busy') && !sys.querySelector('.sy-stop').hidden
      && [...sys.querySelectorAll('.mg-apply')].every((s) => s.disabled));
    await applying;
    check('… and clears them when done', !sys.querySelector('.mg-busy') && sys.querySelector('.sy-stop').hidden && ![...sys.querySelectorAll('.mg-apply')].some((s) => s.disabled));
    await solve('tmul', '[[0,1],[1,0]]', { T: '[[1,1],[0,1]]' });
    $('sy-T').value = '';
    Shell.recall(Panel.history[0]);
    check('history recall of T·A brings T back', await until(() => SY.last?.result_text === '[[1, 1], [1, 0]]' && $('sy-T').value === '[[1,1],[0,1]]'), `${$('sy-T').value} ${SY.last?.result_text}`);
    await solve('power', C, { k: '3' });
    $('sy-k').value = '2';
    Shell.recall(Panel.history[0]);
    check('history recall of Aᵏ brings k back', await until(() => SY.last?.result_text === '[[0, 0, 0, 1], [1, 0, 1, 0], [0, 1, 0, 1], [1, 0, 2, 0]]' && $('sy-k').value === '3'), `${$('sy-k').value} ${SY.last?.result_text}`);
    const eleven = JSON.stringify([...Array(11)].map((_, i) => [...Array(11)].map((_, j) => +(j === (i + 1) % 11))));
    const p11 = await compute({ op: 'symbolic', action: 'power', expr: eleven, k: '2' });
    const ex11 = MatrixGraph.explain({ view: p11.matrix, action: 'power', short: 'A²', k: 2 }, p11.input, 0, 10).lines[0];
    check('two-digit indices get a comma: (A²)₁,₁₁', ex11.startsWith('(A²)₁,₁₁ = row 1 · column 11'), ex11);
    await solve('graphview', '[[0,1,0],[1,0,1],[0,1,0]]');
    await SY.apply(0, 'glaplacian');
    await SY.apply(1, 'power', { k: '2' });
    await SY.apply(2, 'transpose');
    check('stage labels follow the input (L² of a Laplacian, (L²)ᵀ)', SY.chain.stages.map((s) => s.label).join(' | ') === 'Stage 1 · A | Stage 2 · L | Stage 3 · L² | Stage 4 · (L²)ᵀ',
      SY.chain.stages.map((s) => s.label).join(' | '));
    const order0 = SY.chain.order.join();
    sys.querySelector('.mg-head[data-axis="row"][data-v="2"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    sys.querySelector('.mg-head[data-axis="row"][data-v="0"]').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    check('a drag released outside the cards is forgotten (no move on the next click)', SY.chain.order.join() === order0, `${order0} → ${SY.chain.order.join()}`);
    const incText = Manual.SECTIONS.find((s) => s.id === 'sy-mtransforms')?.html ?? '';
    check('manual: the directed incidence note handles reciprocal pairs', !incText.includes('directed, B·Bᵀ is the Laplacian of the underlying graph') && incText.includes('counts twice'));
    Shell.setMode('graphing');
    Graphing.setRows(['x^3 - 2x']);
    Shell.setMode('symbolic');
    check('definite integral 0..3 of x² = 9', (await solve('integral', 'x^2', { a: '0', b: '3' })) === '9' && stepTexts().some((t) => t.startsWith('Evaluate between the limits')));
    $('sy-a').value = ''; $('sy-b').value = '';
    check('integration by parts', (await solve('integral', 'x e^x')) === 'x*exp(x) - exp(x) + C' && stepTexts().some((t) => t.startsWith('Integration by parts')));
    check("limit with L'Hôpital", (await solve('limit', 'sin(x)/x', { point: '0' })) === '1' && stepTexts().some((t) => t.includes("L'Hôpital")));
    check('Taylor series', (await solve('series', 'e^x', { point: '0', order: '4' })) === 'x^3/6 + x^2/2 + x + 1');
    check('Laplace transform', (await solve('laplace', 'e^(-2t)', { var: '' })) === '1/(s + 2)');
    check('inverse of a singular matrix explains why', (await solve('inverse', '[[1,2],[2,4]]')).includes('singular'));
    MathInput.setView('equation');
    SY.setAction('det'); SY.mi.clear();
    [...sys.querySelectorAll('.cm-structures button')].find((b) => b.title === '2×2 matrix').click();
    const smf = SY.mi.el.querySelector('math-field');
    for (const v of ['1', '2', '3', '4']) { SY.mi.insert(v, v); smf.executeCommand('moveToNextPlaceholder'); }
    await SY.run();
    check('matrix typed in the equation view: det = -2', SY.last?.result_text === '-2', `${smf.value} -> ${SY.last?.result_text}`);
    MathInput.setView('text');
    check('ODE with initial conditions: y = sin(x)', (await solve('ode', "y'' + y = 0", { ics: "y(0) = 0, y'(0) = 1" })) === 'sin(x)'
      && stepTexts().some((t) => t.startsWith('Characteristic')), stepTexts().join(' | '));
    await solve('odenum', "x' = y, y' = -x", { ics: 'x(0) = 0, y(0) = 1', t0: '0', t1: '6.28' });
    const odePlot = sys.querySelector('.sy-plot');
    check('numeric ODE system plotted', await until(() => odePlot?.data?.length === 2), odePlot?.data?.length);
    $('syShowSteps').checked = false;
    await solve('factor', 'x^2 - 1');
    check('Show steps off hides them', SY.last?.result_text === '(x - 1)*(x + 1)' && !sys.querySelector('.sy-steps'));
    $('syShowSteps').checked = true;
    check('symbolic history entry', Panel.history[0]?.mode === 'symbolic' && Panel.history[0]?.action === 'factor', JSON.stringify(Panel.history[0]));
    SY.setAction('auto'); SY.mi.clear();
    Shell.recall(Panel.history[0]);
    check('history recall reruns the action', await until(() => SY.action === 'factor' && SY.last?.result_text === '(x - 1)*(x + 1)' && SY.mi.text() === 'x^2 - 1'));
    check('action persisted', (await tiny.store.get('symbolicAction')) === 'factor');
    check('Auto detects an ODE', (await solve('auto', "y' = 2y")) === 'C1*exp(2*x)', SY.last?.result_text);
    check('units in the Symbolic solver: solve for a current', (await solve('solve', '5 V = I*4.7 kΩ to mA')) === 'I = (50/47) mA'
      && /\\mathrm\{mA\}/.test(SY.last?.result_latex), SY.last?.result_text);
    // Vector calculus (user question: how to do "del dot" / "del cross"): actions with steps, Variables field, ∇ in the equation view
    check('∇·F divergence with each partial derivative', (await solve('div', '[x^2 y, y z, x z]')) === '2*x*y + x + z'
      && sys.querySelectorAll('.sy-steps li').length === 5 && !sys.querySelector('[data-opt="coords"]').hidden, SY.last?.result_text);
    check('∇×F curl by the i j k determinant', (await solve('curl', '[x^2 y, y z, x z]')) === '[[-y], [-z], [-x^2]]'
      && /\\nabla\\times/.test(SY.last?.steps?.[0]?.latex ?? ''), SY.last?.result_text);
    check('… in other variables (Variables box)', (await solve('div', '[u^2, u v]', { coords: 'u, v' })) === '3*u', SY.last?.result_text);
    Symbolic.mi.el.querySelector('.mi-sym').click();
    const syPal = Symbolic.mi.el.querySelector('.mi-palette');
    check('Symbolic: Ω docks the same palette', !syPal.hidden && !!syPal.querySelector('.pa-tabs'));
    const syBad = paletteInsertsEverywhere(Symbolic.mi, syPal, ['text', 'equation']);
    MathInput.setView('text');
    check('Symbolic: every palette tab inserts, in the Text and the Equation view', !syBad.length, syBad.join(' '));
    Symbolic.mi.el.querySelector('.mi-sym').click();
    $('sy-coords').value = '';
    MathInput.setView('equation');
    const dz = await solve('auto', 'div([x, y, z])'), dzField = SY.section.querySelector('math-field')?.value ?? '';
    check('equation view draws ∇· and Auto reads it back as the divergence', dz === '3' && SY.last?.action === 'div' && /\\nabla\\cdot/.test(dzField), `${dz} ${dzField}`);
    // User's picture: ∏ A_k for k = 1…n typed in the equation view stays the product of the sequence (was A_k^n)
    const seqProd = await solve('simplify', 'prod(A_k, k, 1, n)'), pkField = SY.section.querySelector('math-field')?.value ?? '';
    check('∏ A_k (equation view) stays the product of a sequence', seqProd === 'prod(A_k, k, 1, n)' && /\\prod/.test(pkField) && /\\prod/.test(SY.last?.result_latex ?? ''), `${seqProd} ${pkField}`);
    check('Σ, Π and ∞ buttons in Symbolic and Scientific', ['Σ', 'Π', '∞'].every((l) => [...sys.querySelectorAll('.cm-structures button')].some((b) => b.textContent === l)
      && [...Scientific.section.querySelectorAll('.cm-structures button, button')].some((b) => b.textContent === l || b.title?.startsWith(l === 'Π' ? 'Product' : l === 'Σ' ? 'Sum' : 'Infinity'))));
    // User's picture: f(x) = {-x, x < 0; x, x >= 0} as cases in the equation view, integrated across the break; |x| calculus
    const pwInt = await solve('integral', 'piecewise(-x, x < 0, x, x >= 0)', { a: '-1', b: '2' }), pwField = SY.section.querySelector('math-field')?.value ?? '';
    check('piecewise drawn as cases and integrated across the break', pwInt === '5/2' && /\\begin\{cases\}/.test(pwField), `${pwInt} ${pwField}`);
    $('sy-a').value = ''; $('sy-b').value = '';
    check('d/dx |x| = sign(x)', (await solve('derivative', 'abs(x)')) === 'sign(x)', SY.last?.result_text);
    check('piecewise and |x| buttons in Symbolic', ['{ ⋮', '|x|'].every((l) => [...sys.querySelectorAll('.cm-structures button')].some((b) => b.textContent === l)));
    MathInput.setView('text');
    // User report: initial condition typed after the equation gave "Write the derivative with primes".
    check('initial condition typed after the equation', (await solve('auto', "y + y' = 4, y(0) = 2")) === '4 - 2*exp(-x)', SY.last?.result_text);
    MathInput.setView('equation');
    check('… and in the equation view', (await solve('auto', "y + y' = 4, y(0) = 2")) === '4 - 2*exp(-x)', `${SY.mi.text()} -> ${SY.last?.result_text}`);
    MathInput.setView('text');
    SY.setAction('auto');

    // ── Phase 6: Conversion, Constants, Physics ───────────────────────────
    Shell.setMode('conversion');
    const CV = Conversion, cvSec = CV.section;
    await CV.set('temperature', 'degree_Celsius', 'degree_Fahrenheit', '100');
    check('100 °C = 212 °F', $('cvResult').textContent === '212', $('cvResult').textContent);
    const cvAll = () => [...cvSec.querySelectorAll('.cv-all tr')].map((tr) => tr.textContent);
    check('every unit of the category listed', cvAll().length === 4 && cvAll().includes('373.15Kelvin'), cvAll().join(' | '));
    await CV.set('length', 'mile', 'kilometer', '1');
    check('1 mile = 1.609344 km', $('cvResult').textContent === '1.609344', $('cvResult').textContent);
    await CV.set('length', 'inch', 'centimeter', '1/3 + 2/3');
    check('value box takes expressions', $('cvResult').textContent === '2.54', $('cvResult').textContent);
    await CV.set('data', 'kibibyte', 'byte', '1');
    check('1 KiB = 1024 bytes', $('cvResult').textContent === '1024');
    await CV.set('angular_speed', 'revolution/minute', 'revolution/second', '60');
    check('60 rpm = 1 rev/s (not 2π)', $('cvResult').textContent === '1', $('cvResult').textContent);
    await CV.set('length', 'meter', 'foot', 'abc');
    check('bad value message', cvSec.querySelector('.cv-error').textContent === 'Enter a number', cvSec.querySelector('.cv-error').textContent);
    await CV.set('length', 'meter', 'foot', '3');
    $('cvValue').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await idle();
    check('Enter records the conversion in History', Panel.history[0]?.mode === 'conversion' && Panel.history[0].result === '9.84251968503937 Feet',
      Panel.history[0]?.result);
    cvSec.querySelector('.cv-swap').click(); await idle();
    check('swap exchanges units and carries the value', $('cvFrom').value === 'foot' && $('cvTo').value === 'meter' && $('cvResult').textContent === '3',
      `${$('cvFrom').value} ${$('cvValue').value} -> ${$('cvResult').textContent}`);
    check('conversion persisted', (await tiny.store.get('conversion'))?.from === 'foot');
    $('cvText').value = '60 mph to km/h'; await CV.convertTyped(true);
    check('typed conversion', cvSec.querySelector('.cv-typed').textContent.includes('96.56064 km/h') && Panel.history[0]?.typed === '60 mph to km/h',
      cvSec.querySelector('.cv-typed').textContent);
    // review 2026-12-02 #09/#14: memory gets the speed with its unit (it converts back to 60 mph), and a failed
    // conversion leaves nothing storable
    const cvStored = CV.current();
    const cvBack = cvStored ? await compute({ op: 'evaluate', expr: `${cvStored.value} to mph` }).then((r) => r.numeric, (e) => String(e)) : null;
    check('a typed conversion is stored with its unit: it converts back to 60 mph', /^60(\.0+)? mph$/.test(cvBack ?? ''), `${JSON.stringify(cvStored)} → ${cvBack}`);
    $('cvText').value = '3 m to s'; await CV.convertTyped();
    check('incompatible units message', cvSec.querySelector('.cv-typed').textContent === "Can't convert m to s", cvSec.querySelector('.cv-typed').textContent);
    check('… and a failed conversion leaves nothing for memory', CV.current() === null, JSON.stringify(CV.current()));
    Shell.recall(Panel.history[1]); // waits for the mode's list first (it loads on first use)
    check('history recall restores a conversion', await until(() => $('cvFrom').value === 'meter' && $('cvValue').value === '3' && $('cvResult').textContent === '9.84251968503937'),
      `${$('cvFrom').value} ${$('cvValue').value} ${$('cvResult').textContent}`);

    Shell.setMode('constants');
    const ctRows = () => [...Constants.section.querySelectorAll('.ct-table tbody tr')];
    Constants.search(''); Constants.setShow('common');
    check('common constants with symbols', ctRows().length >= 25 && ctRows()[0].textContent.startsWith('cspeed of light in vacuum299792458'), ctRows()[0]?.textContent);
    Constants.setShow('all');
    check('all CODATA 2022 constants', ctRows().length > 300 && Constants.section.querySelector('.ct-info').textContent.includes('CODATA 2022'),
      Constants.section.querySelector('.ct-info').textContent);
    Constants.search('planck');
    check('search finds Planck constants', ctRows().length >= 3 && ctRows().every((tr) => /planck/i.test(tr.textContent)), ctRows().length);
    Constants.search('gravitation'); Constants.setShow('common');
    await Constants.addVariable(Constants.rows.find((r) => r.name === 'Newtonian constant of gravitation'));
    check('+ Variable saves G with its unit', await until(() => Panel.variables().some((v) => v.name === 'G' && v.value === '6.6743e-11 m^3*kg^-1*s^-2')), JSON.stringify(Panel.variables()));
    await step('constant variable usable everywhere', 'G * 10^11', (t) => t === '6.6743 m^3*kg^-1*s^-2');
    await Panel.deleteVariable('G');
    Shell.setMode('constants'); Constants.search('speed of light');
    ctRows()[0].querySelector('button[title^="Insert"]').click();
    check('Use inserts the value with its unit into Scientific', Shell.mode === 'scientific' && Scientific.mi.text().includes('299792458 m*s^-1'), Scientific.mi.text());
    Scientific.mi.clear();

    Shell.setMode('physics');
    const PH = Physics, phSec = PH.section;
    const answers = () => [...phSec.querySelectorAll('.ph-answer')].map((a) => a.textContent.split(' = ').pop());
    const phError = () => phSec.querySelector('.ph-result .error')?.textContent;
    check('formula library loaded', PH.catalog.formulas.length > 150 && PH.catalog.topics.includes("Maxwell's equations"), PH.catalog.formulas.length);
    PH.open('kinematics-velocity-constant-acceleration');
    PH.setValue('u', '36 km/h'); PH.setValue('a', '2'); PH.setValue('t', '5'); await PH.solve();
    check('solve with units: v = u + at', answers().join() === '20 m/s', answers().join() || phError());
    check('steps: formula, rearranged, substituted', phSec.querySelectorAll('.sy-steps li').length === 3);
    PH.setUnknown('t'); PH.setValue('v', '30 m/s'); await PH.solve();
    check('solve for another unknown', answers().join() === '10 s', answers().join() || phError());
    PH.open('dc-circuits-ohm-s-law', { unknown: 'R', values: { V: '12', I: '2 mA' } }); $('phUnit').value = 'kΩ'; await PH.solve();
    check('answer in a chosen unit', answers().join() === '6 kΩ', answers().join() || phError());
    PH.setValue('I', '2 m'); await PH.solve();
    check('wrong unit explained', phError() === 'Current needs a unit like A, not m', phError());
    PH.open('heat-and-gases-ideal-gas-law', { unknown: 'V', values: { P: '1 atm', n: '1', T: '0 degC' } }); $('phUnit').value = 'L'; await PH.solve();
    check('temperatures in °C, answer in litres', answers()[0]?.startsWith('22.41396'), answers().join() || phError());
    PH.open('projectile-motion-range-on-level-ground', { unknown: 'theta', values: { R: '10', v: '10' } }); await PH.solve();
    check('two launch angles', answers().length === 2 && answers().every((a) => a.endsWith('°')), answers().join());
    PH.open('filters-and-amplifiers-rc-low-pass-cutoff', { unknown: 'f_c', values: { R: '1 kohm', C: '1 uF' } }); await PH.solve();
    const bodeEl = phSec.querySelector('.ph-bode');
    check('RC low-pass cutoff + Bode plot', answers().join() === '159.154943091895 Hz' && await until(() => bodeEl?.data?.length === 2 && bodeEl.layout.xaxis.type === 'log'),
      answers().join() || phError());
    PH.open('filters-and-amplifiers-butterworth-low-pass-order', { unknown: 'n', values: { A_s: '40', f_s: '2 kHz', f_c: '1 kHz' } }); await PH.solve();
    check('Butterworth order rounds up', [...phSec.querySelectorAll('.sy-steptext')].some((s) => s.textContent.startsWith('Round up: n = 7')));
    PH.open("maxwell-s-equations-faraday-s-law");
    check("Maxwell's equations: point and integral forms", phSec.querySelectorAll('.ph-ref').length === 2 && !phSec.querySelector('.ph-vars'));
    PH.search('ohm');
    const listed = [...phSec.querySelectorAll('.ph-list button')].map((b) => b.textContent);
    check('formula search', listed.includes("Ohm's law") && listed.length < 20, listed.join(' | '));
    PH.search('');
    PH.open('dc-circuits-ohm-s-law', { unknown: 'V', values: { I: '2 mA', R: '4.7k' } }); await PH.solve();
    check('SI suffix in a value: 4.7k Ω', answers().join() === '9.4 V', answers().join() || phError());
    check('physics history entry', Panel.history[0]?.mode === 'physics' && Panel.history[0].result === '9.4 V', Panel.history[0]?.result);
    PH.open('kinematics-average-speed');
    Shell.recall(Panel.history[0]);
    check('history recall reopens and solves', await until(() => PH.formula.id === 'dc-circuits-ohm-s-law' && answers().join() === '9.4 V'));
    check('formula persisted', (await tiny.store.get('physics'))?.id === 'dc-circuits-ohm-s-law');

    // ── Phase 7: Date calculation, export, mini mode ──────────────────────
    Shell.setMode('date');
    const dt = (id) => $(id).textContent;
    DateCalc.set({ dtKind: 'diff', dtFrom: '2024-01-31', dtTo: '2025-03-15' });
    check('date difference in years, months, weeks, days', dt('dtMain') === '1 year, 1 month, 2 weeks, 1 day' && dt('dtSub') === '409 days',
      `${dt('dtMain')} / ${dt('dtSub')}`);
    DateCalc.set({ dtFrom: '2025-03-15', dtTo: '2024-01-31' });
    check('difference ignores the order', dt('dtMain') === '1 year, 1 month, 2 weeks, 1 day');
    DateCalc.set({ dtTo: '2025-03-15' });
    check('same dates', dt('dtMain') === 'Same dates', dt('dtMain'));
    DateCalc.set({ dtFrom: '2025-03-01', dtTo: '2025-03-04' });
    check('short difference in days only', dt('dtMain') === '3 days' && dt('dtSub') === '' && DateCalc.current()?.value === '3', `${dt('dtMain')} / ${dt('dtSub')}`);
    DateCalc.set({ dtFrom: '' }); // review 2026-12-02 #14: the old answer must not stay storable
    check('a cleared date shows no answer and leaves nothing for memory', DateCalc.current() === null && dt('dtMain') === '', `${JSON.stringify(DateCalc.current())} [${dt('dtMain')}]`);
    DateCalc.set({ dtFrom: '2025-03-01' });
    const iso = () => $('dtMain').dataset.iso;
    DateCalc.set({ dtKind: 'add', dtStart: '2024-01-31', op: 'add', dtYears: '0', dtMonths: '1', dtDays: '0' });
    check('add a month clamps to the month end (leap year)', iso() === '2024-02-29' && /2024/.test(dt('dtMain')), `${iso()} ${dt('dtMain')}`);
    DateCalc.set({ dtStart: '2024-02-29', op: 'sub', dtYears: '1', dtMonths: '0' });
    check('subtract a year from 29 Feb', iso() === '2023-02-28', iso());
    DateCalc.set({ dtStart: '2024-12-25', op: 'add', dtYears: '0', dtDays: '10' });
    check('add days across a year', iso() === '2025-01-04', iso());
    DateCalc.set({ dtStart: '0050-03-01', op: 'sub', dtDays: '1' });
    check('years before 100 stay put', iso() === '0050-02-28', iso());
    check('date calculation persisted', (await tiny.store.get('dateKind')) === 'add');
    DateCalc.set({ dtKind: 'diff' });

    const dir = window.TEST_CFG.exportDir;
    const md = await Export.run('md', dir + '/history.md');
    const mdFile = await tiny.api.call('readExport', { path: md });
    check('Markdown export', mdFile.text.startsWith(`# ${BRAND.product} — history`) && mdFile.text.includes('## Memory') && mdFile.text.includes('## Variables')
      && mdFile.text.includes(`| ${Panel.history[0].result.replace(/\|/g, '\\|')} |`), mdFile.text.slice(0, 200));
    check('Markdown escapes pipes', Export.markdown({ title: 't', exported: 'x', sheets: [{ name: 'S', header: ['a'], rows: [['x|y']] }] }).includes('| x\\|y |'));
    const xl = await tiny.api.call('readExport', { path: await Export.run('xlsx', dir + '/history.xlsx') });
    check('Excel export (.xlsx zip)', xl.head.startsWith('PK') && xl.size > 1500, JSON.stringify({ size: xl.size, head: xl.head }));
    const pdf = await tiny.api.call('readExport', { path: await Export.run('pdf', dir + '/history.pdf') });
    check('PDF export', pdf.head.startsWith('%PDF') && pdf.size > 2000 && !$('report').children.length, JSON.stringify({ size: pdf.size, head: pdf.head }));
    check('export adds the extension', (await Export.run('md', dir + '/noext')).endsWith('noext.md'));

    Shell.setMode('scientific');
    check('Keep on top only offered in Standard', $('miniToggle').hidden);
    key('ArrowUp', { altKey: true });
    const winState = () => tiny.win.getState();
    // Always on top needs a desktop window manager: WSLg has none (desktop null) and ignores it.
    const noWM = tiny.system.isLinux() && !(await tiny.system.info()).desktop;
    check('Alt+Up: mini mode, Standard, always on top, compact', await until(async () => {
      const s = await winState();
      return Shell.mini && Shell.mode === 'standard' && (s.alwaysOnTop || noWM) && s.width === 340 && s.height === 540;
    }, 4000), JSON.stringify(await winState()) + (noWM ? ' (always on top not checked: no desktop window manager)' : ''));
    check('mini hides navigation and the side panel', getComputedStyle($('sidepanel')).display === 'none' && getComputedStyle($('navToggle')).display === 'none'
      && !$('miniToggle').hidden);
    key('3', { altKey: true, code: 'Digit3' });
    check('mode keys do nothing in mini', Shell.mode === 'standard');
    Standard.mi.setText('6 × 7'); await Standard.equals();
    check('calculates in mini', Standard.section.querySelector('.cm-result').textContent === '42');
    key('ArrowDown', { altKey: true });
    check('Alt+Down: back to the full window', await until(async () => {
      const s = await winState();
      return !Shell.mini && !s.alwaysOnTop && s.width === 1280 && s.height === 720;
    }, 4000), JSON.stringify(await winState()));
    check('full view shows the panel again', getComputedStyle($('sidepanel')).display !== 'none');
    $('miniToggle').click();
    check('button enters mini', await until(() => Shell.mini));
    $('miniToggle').click();
    check('button leaves mini', await until(async () => !Shell.mini && (await winState()).width === 1280));
    $('miniToggle').click(); $('miniToggle').click(); // double click: on, then off, in order
    await Shell.setMini(false); await sleep(200);
    const afterDouble = await winState();
    check('quick double toggle ends in the full window', !Shell.mini && !afterDouble.alwaysOnTop && afterDouble.width === 1280 && afterDouble.height === 720,
      JSON.stringify(afterDouble));

    // ── User manual: its own window (user request 2026-10-20) — F1 / Help → User manual; Try it fills this window ──
    Shell.setMode('scientific');
    const manualInfo = () => tiny.api.call('manualInfo');
    const manualOpen = async () => (await tiny.win.windows()).includes('manual');
    key('F1');
    check('F1 opens the user manual in its own window (the calculator stays as it was)', await until(manualOpen, 8000) && Shell.mode === 'scientific', Shell.mode);
    check('… and the window draws the contents, with its resizable column', await until(async () => (await manualInfo()).sections >= 20 && (await manualInfo()).splitter, 8000), JSON.stringify(await manualInfo()));
    const view = Manual.mount(h('div')); // the same view, drawn here so its contents can be inspected
    const tocTitles = [...view.querySelectorAll('.mn-toc button')].map((b) => b.textContent);
    check('manual contents cover every mode', ['Standard', 'Scientific', 'Graphing', 'Programmer', 'Date calculation', 'Symbolic solver', 'Physics', 'Constants', 'Conversion']
      .every((t) => tocTitles.includes(t)), tocTitles.join(', '));
    check('manual has the equation editor and keyboard shortcuts pages', !!view.querySelector('[data-target="graph-editor"]') && !!view.querySelector('[data-target="shortcuts"]'));
    const manualText = view.textContent;
    check('manual describes the palette as it is (no Vectors group, no Ω in every field)', !/Ω → Vectors|Vectors group|Every equation field has|Ω opens Greek letters/.test(manualText),
      (/Ω → Vectors|Vectors group|Every equation field has|Ω opens Greek letters/.exec(manualText) ?? [''])[0]);
    check('manual is not a mode: not in the hamburger, the last mode is kept', !$('nav').querySelector('[data-mode="manual"]') && (await tiny.store.get('mode')) === 'scientific');
    await Shell.openManual('sy-transforms');
    check('opening at a section scrolls the open manual window there', await until(async () => (await manualInfo()).shown === 'sy-transforms', 5000), JSON.stringify(await manualInfo()));
    const before = Symbolic.last;
    await tiny.api.call('manualTry', { index: Manual.EXAMPLES.findIndex((e) => e.title === 'Damped sine') }); // what the window's Try it sends
    check('Try it in the manual window fills the Symbolic solver here (action, variable, input) without running', await until(() => Shell.mode === 'symbolic'
      && Symbolic.action === 'laplace' && $('sy-var').value === 't' && Symbolic.mi.text() === 'sin(3t) e^(-2t)', 4000) && Symbolic.last === before, `${Symbolic.action} ${Symbolic.mi.text()}`);
    await tiny.win.close('manual');
    check('the manual window closes on its own', await until(async () => !(await manualOpen()), 4000));
    await Shell.setMini(true);
    key('F1');
    check('F1 in mini mode opens the manual window and keeps the mini calculator', await until(manualOpen, 8000) && Shell.mini);
    await Shell.setMini(false);
    await tiny.win.close('manual');
    for (const [id, v] of [['angle', 'rad'], ['notation', 'normal'], ['bits', '64'], ['complexForm', 'rect']]) await choose(id, v);
    MathInput.setView('text');
    const wrong = [];
    for (const ex of Manual.EXAMPLES) {
      await Manual.apply(ex);
      let got;
      if (ex.mode === 'standard' || ex.mode === 'scientific') {
        const m = ex.mode === 'standard' ? Standard : Scientific;
        await m.equals(); got = m.section.querySelector('.cm-result').textContent;
      } else if (ex.mode === 'symbolic') {
        await Symbolic.run(); got = Symbolic.section.querySelector('.sy-card.error')?.textContent ?? Symbolic.last?.result_text;
      } else if (ex.mode === 'graphing') {
        await settle(); got = G.last.items.map((i) => (i.kind === 'error' ? 'error: ' + i.error : i.kind)).join();
      } else if (ex.mode === 'programmer') {
        Programmer.equals(); got = Programmer.section.querySelector('.cm-result').textContent;
      } else if (ex.mode === 'conversion') {
        await idle();
        got = ex.opts?.category ? $('cvResult').textContent : Conversion.section.querySelector('.cv-typed strong')?.textContent ?? Conversion.section.querySelector('.cv-typed').textContent;
      }
      if (got !== ex.expect) wrong.push(`${ex.mode}/${ex.title}: got "${got}", manual says "${ex.expect}"`);
    }
    check(`all ${Manual.EXAMPLES.length} manual examples give the stated result`, !wrong.length && Manual.EXAMPLES.length >= 40, wrong.join(' | '));
    G.setMode('2d'); G.setCoords('rect'); Symbolic.setAction('auto');

    // ── Modes, hamburger, Alt+N ───────────────────────────────────────────
    $('navToggle').click();
    check('hamburger opens nav', $('nav').matches(':popover-open'));
    check('nav lists only modes', [...$('nav').querySelectorAll('button')].every((b) => b.dataset.mode), $('nav').textContent);
    $('nav').querySelector('button[data-mode="date"]').click();
    const visible = () => [...document.querySelectorAll('.mode')].filter((s) => !s.hidden);
    check('nav switches mode', Shell.mode === 'date' && !$('nav').matches(':popover-open') && $('modeTitle').textContent === 'Date calculation'
      && visible().length === 1 && visible()[0] === DateCalc.section, visible()[0]?.textContent);
    key('1', { altKey: true, code: 'Digit1' });
    check('Alt+1 Standard', Shell.mode === 'standard');
    check('mode persisted', (await tiny.store.get('mode')) === 'standard');
    key('3', { altKey: true, code: 'Digit3' });
    check('Alt+3 Graphing', Shell.mode === 'graphing' && !document.querySelector('[data-mode="graphing"]').hidden);
    $('navToggle').click(); key('Escape');
    check('Escape closes nav', !$('nav').matches(':popover-open'));

    // ── Side panel: docked when wide, flyout when narrow ──────────────────
    const panelVisible = () => getComputedStyle($('sidepanel')).visibility === 'visible';
    const toggleShown = () => getComputedStyle($('panelToggle')).display !== 'none';
    check('panel docked at 1280, toggle icon always shown', panelVisible() && toggleShown() && $('panelToggle').getAttribute('aria-expanded') === 'true');
    const contentW = () => $('content').getBoundingClientRect().width;
    const wDocked = contentW();
    $('panelToggle').click();
    check('toggle hides the docked panel and widens the content', getComputedStyle($('sidepanel')).display === 'none' && contentW() > wDocked + 200
      && $('panelToggle').getAttribute('aria-expanded') === 'false', `${wDocked} -> ${contentW()}`);
    check('hidden panel persisted', (await tiny.store.get('panelDocked')) === false);
    key('h', { ctrlKey: true });
    check('Ctrl+H shows it again on History', panelVisible() && $('tab-history').getAttribute('aria-selected') === 'true');
    key('h', { ctrlKey: true });
    check('Ctrl+H on History hides it', getComputedStyle($('sidepanel')).display === 'none');
    $('panelToggle').click();
    check('toggle shows it again', panelVisible() && (await tiny.store.get('panelDocked')) === true);
    await tiny.win.setSize(800, 600);
    await until(() => matchMedia('(max-width: 999px)').matches);
    await sleep(100);
    check('panel collapses when narrow', !panelVisible() && getComputedStyle($('panelToggle')).display !== 'none');
    $('panelToggle').click();
    check('toggle opens flyout', await until(panelVisible));
    key('h', { ctrlKey: true });
    check('Ctrl+H toggles flyout', await until(() => !panelVisible()));
    await tiny.win.setSize(1280, 720);
    await until(() => !matchMedia('(max-width: 999px)').matches);

    // ── Settings, skins, worker, About (Phase 0) ─────────────────────────
    showSettings();
    const byMenu = $('settings').open; $('settings').close();
    key(',', { ctrlKey: true });
    const byKey = $('settings').open; $('settings').close();
    const inside = ['skin', 'theme', 'bits', 'notation', 'complexForm', 'angle'].every((id) => $('settings').contains($(id)));
    check('settings dialog', byMenu && byKey && inside, `menu=${byMenu} ctrl+,=${byKey} controls inside=${inside}`);
    // Menus (user request 2026-10-20): Tools lists every hamburger mode, View has Settings
    const menuBar = await tiny.api.call('menuItems');
    const labels = (title) => menuBar.find((m) => m.title === title)?.items.filter((i) => !i.separator).map((i) => i.label) ?? [];
    const navModes = [...$('nav').querySelectorAll('button[data-mode]')].map((b) => `${b.firstChild.textContent} (${b.lastChild.textContent})`);
    check('Tools menu lists every mode with its shortcut', JSON.stringify(labels('Tools')) === JSON.stringify(navModes), labels('Tools').join(', '));
    check('Settings moved to the View menu', labels('View').includes('Settings…') && !labels('Tools').includes('Settings…'), labels('View').join(', '));
    window.__emit({ event: 'menu', data: { id: 'mode-physics' } });
    check('Tools → Physics switches mode', Shell.mode === 'physics', Shell.mode);
    window.__emit({ event: 'menu', data: { id: 'settings' } });
    check('View → Settings opens the dialog', $('settings').open);
    $('settings').close();
    // User report (2026-10-20): the splash sometimes stuck at "Restoring your settings…" — Conversion, Constants and
    // Physics waited for Python before the calculator showed. Their lists now load in the background (pythonData).
    let pyFail = true;
    const pySec = h('section');
    const pyLoad = pythonData(pySec, () => (pyFail ? Promise.reject(new Error('Python worker stopped')) : Promise.resolve()));
    check('a mode waiting for Python says it is loading', /Loading/.test(pySec.textContent), pySec.textContent);
    await pyLoad().catch(() => {});
    check("a mode whose Python data failed says why and that it'll retry", /Python worker stopped/.test(pySec.textContent) && /retr/i.test(pySec.textContent), pySec.textContent);
    pyFail = false;
    await pyLoad();
    check('… and loads when it is opened again', !pySec.querySelector('.py-loading'), pySec.textContent);
    check('Python that never gets ready gives up with a clear error (no endless wait)',
      (await tiny.api.call('startTimeoutCheck')) === "The math engine (Python) didn't start in time; the next calculation tries again");
    check('the splash waits only for the page, not for Python data', !window.SPLASH_WAITS_FOR.some((m) => ['Conversion', 'Constants', 'Physics'].includes(m)), window.SPLASH_WAITS_FOR.join());
    // Loading splash (user request 2026-10-20): the icon spins with a progress bar until the calculator is ready
    const splashSteps = window.splashLog ?? [];
    check('loading splash steps up to 100% without waiting for Python', splashSteps.at(-1)?.pct === 100 && splashSteps.every((s, i) => !i || s.pct >= splashSteps[i - 1].pct)
      && !splashSteps.some((s) => /math engine/i.test(s.text)), JSON.stringify(splashSteps));
    await tiny.api.call('workerReady');
    check('the top bar notes "Starting the math engine…" only until Python is ready', $('engineStatus')?.textContent === 'Starting the math engine…'
      && await until(() => $('engineStatus').hidden, 3000), `${$('engineStatus')?.textContent} hidden=${$('engineStatus')?.hidden}`);
    check('… and is gone once the calculator is ready', await until(() => !$('splash'), 5000));
    const firstPaint = performance.getEntriesByType('paint').find((p) => p.name === 'first-paint')?.startTime ?? window.splashFrameAt;
    check('the splash paints before the big scripts have run', firstPaint != null && firstPaint < window.plotlyLoadedAt, `${Math.round(firstPaint)} vs ${Math.round(window.plotlyLoadedAt)} ms`);
    // Where startup time goes (dev output / last-run.log): ms from the page's start, plus the backend → page gap
    const nav = performance.getEntriesByType('navigation')[0];
    tiny.log('startup timings ' + JSON.stringify({ pageStartAfterBackend: Math.round(performance.timeOrigin - TEST_CFG.bootAt),
      firstPaint: Math.round(firstPaint), domContentLoaded: Math.round(nav?.domContentLoadedEventEnd ?? NaN),
      splash: splashSteps.map((s) => `${s.pct}% ${s.t}`).join(', '), engineReady: Math.round(window.engineReadyAt ?? NaN), modulesReady: window.readyAt }));
    // 2026-11-09 audit: state bugs that reached the user
    Shell.setMode('scientific'); Scientific.mi.setText('4700'); await Scientific.equals();
    const hBefore = Panel.history.length, ansBefore = Panel.ans;
    await choose('notation', 'si'); await choose('notation', 'normal');
    check('changing the number format re-shows the result without a new history entry', Panel.history.length === hBefore && Panel.ans === ansBefore, `${hBefore} -> ${Panel.history.length}`);
    await Panel.saveVariable('auditx', '5'); Panel.editVariable('auditx');
    await Panel.saveVariable('audity', '7'); // as Constants' "+ Variable" does, while auditx is open for editing
    check('adding a variable while another is being edited keeps both', ['auditx', 'audity'].every((n) => Panel.variables().some((v) => v.name === n)), JSON.stringify(Panel.variables()));
    await Panel.deleteVariable('auditx'); await Panel.deleteVariable('audity');
    Shell.setMode('graphing'); G.clearSliders(); G.setRows(['a x']); await settle();
    const sval = () => document.querySelector('.gr-slider[data-name="a"] .gr-sval');
    if (sval()) { sval().value = '3'; sval().dispatchEvent(new Event('change')); }
    await settle();
    check('a typed slider value stays in its box', sval()?.value === '3' && G.state.sliders.a?.value === 3, `${sval()?.value} ${G.state.sliders.a?.value}`);
    G.clearSliders();
    Shell.setMode('symbolic'); Symbolic.setAction('expand');
    const hSym = Panel.history.length;
    Symbolic.mi.setText('(x+1)^2'); const firstRun = Symbolic.run();
    Symbolic.mi.setText('(x+2)^2'); await Symbolic.run(); await firstRun; // the second waits its turn
    check('a Symbolic run started during another waits and both finish', Panel.history.length === hSym + 2 && Symbolic.last?.result_text === 'x^2 + 4*x + 4' && Symbolic.section.querySelector('.sy-stop').hidden,
      `${Panel.history.length - hSym} ${Symbolic.last?.result_text}`);
    const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim().toUpperCase();
    const bad = [];
    Shell.setMode('graphing'); G.setRows(['x']); await settle();
    for (const [id, skin] of Object.entries(BRAND.skins)) {
      await choose('skin', id);
      for (const mode of ['dark', 'light']) {
        await choose('theme', mode);
        const t = skin[mode];
        if (css('--accent') !== t.accent || css('--bg') !== t.bg) bad.push(`${id}/${mode} tokens`);
        if (gd.data?.[0]?.line.color !== t.series[0]) bad.push(`${id}/${mode} plot`);
      }
      if (!(await tiny.api.call('skinIcon', { skin: id }).catch(() => false))) bad.push(`${id} taskbar icon`);
    }
    check('all skins x themes apply', !bad.length, bad.join(', ') || `${Object.keys(BRAND.skins).length} skins x 2 themes`);
    check('skin persisted', (await tiny.store.get('skin')) === 'pcb' && (await tiny.store.get('theme')) === 'light');
    check('brand defaults', BRAND.product === 'Tenuvah Axiom' && BRAND.defaultSkin === 'aurora' && document.title === BRAND.product, document.title);
    check('rejects bad skin id', await tiny.api.call('skinIcon', { skin: '../x' }).then(() => false, () => true));
    await choose('skin', BRAND.defaultSkin); await choose('theme', 'system');
    await tiny.api.call('killWorker');
    await step('worker restarts after crash', '6*7', (t) => t === '42');
    // A calculation that kills the worker leaves a crash log: the request it died on + the steps before it
    const crash = await tiny.api.call('killWorker', { during: { op: 'evaluate', expr: 'integrate(exp(-x^2) cos(x)^9 sin(x)^7, x)' } });
    const log = crash.log ?? '', after = (head, text) => log.indexOf(text, log.indexOf(head)) > log.indexOf(head);
    check('a crashing calculation writes a crash log with the steps', crash.error?.endsWith('A crash log was saved (Help → Crash logs).')
      && after('Crashed on', '"expr":"integrate(exp(-x^2) cos(x)^9 sin(x)^7, x)"') && after('Steps before it', '"expr":"6*7"') && /Versions: .*Python/.test(log),
      `${crash.error} || ${(crash.log ?? '').slice(0, 300)}`);
    await step('… and the next calculation restarts the worker', '6*7', (t) => t === '42');
    await showAbout();
    const rows = Object.fromEntries([...$('aboutVersions').rows].map((r) => [r.cells[0].textContent, r.cells[1]?.textContent]));
    const aboutGap = $('aboutFeedback').getBoundingClientRect().top - $('about').querySelector('.about-author').getBoundingClientRect().bottom;
    $('about').close();
    check('About: room between the author line and the buttons (user: too close)', aboutGap >= 14, `${Math.round(aboutGap)} px`);
    const engine = tiny.system.isWindows() ? 'WebView2' : 'WebKitGTK';
    const libs = [BRAND.product, 'TinyJS', 'txiki.js', 'QuickJS', 'libuv', 'Python', 'NumPy', 'SciPy', 'SymPy', 'mpmath', 'Pint', engine, 'Plotly.js', 'MathLive'];
    check('about lists versions', libs.every((k) => /\d/.test(rows[k] ?? '')) && !/\.0\.0\.0$/.test(rows[engine]), JSON.stringify(rows));
    check('about names the author with a link', /Tenuvah Designs © 2026/.test($('about').textContent) && $('aboutSite').href === 'https://www.tenuvahdesigns.com/',
      $('about').textContent);
    const mail = await feedbackUrl();
    check('About → Send feedback starts an email to the author', !!$('aboutFeedback')
      && new RegExp(`^mailto:mike@tenuvahdesigns\\.com\\?subject=Tenuvah%20Axiom%20${rows[BRAND.product]}%20Feedback$`).test(mail), mail);
    // Help → Buy me a coffee: in the menu, and a click opens the support page (shell.open stubbed: no browser in a test run)
    const helpItems = (await tiny.api.call('menuItems')).find((m) => m.title === 'Help').items.map((i) => i.label ?? '-');
    const realOpen = tiny.app.shell.open, opened = [];
    try { tiny.app.shell.open = async (url) => { opened.push(url); }; } catch { /* frozen: checked below */ }
    if (tiny.app.shell.open !== realOpen) { // never click it unstubbed: that would open the real browser
      try { window.__emit({ event: 'menu', data: { id: 'help-coffee' } }); await sleep(50); } finally { tiny.app.shell.open = realOpen; }
    }
    check('Help → Buy me a coffee (before About) opens buymeacoffee.com/tenuvahdesigns',
      helpItems.join('|') === 'User manual (F1)|Crash logs|-|Buy me a coffee ☕|About' && opened.join() === 'https://buymeacoffee.com/tenuvahdesigns',
      `${helpItems.join('|')} → ${opened.join()}`);
    // … and the small yellow top-bar button does the same, and steps aside in mini mode
    opened.length = 0;
    try { tiny.app.shell.open = async (url) => { opened.push(url); }; } catch { /* frozen: checked below */ }
    if (tiny.app.shell.open !== realOpen) { try { $('coffeeBtn').click(); await sleep(50); } finally { tiny.app.shell.open = realOpen; } }
    const coffeeShown = getComputedStyle($('coffeeBtn')).display !== 'none' && $('coffeeBtn').getBoundingClientRect().width > 0;
    $('app').classList.add('mini'); const coffeeInMini = getComputedStyle($('coffeeBtn')).display; $('app').classList.remove('mini');
    // review 2026-12-02 #15: a damaged data file is kept before the list starts empty; one that can't be read is never overwritten
    const damaged = await tiny.api.call('dataProbe', { kind: 'damaged' });
    check('a damaged memory file is kept as a copy before the list starts empty', /damaged/.test(damaged.problem ?? '')
      && damaged.keptText === '[{"value": "1", "disp' && damaged.loaded.length === 0 && !damaged.refused, JSON.stringify(damaged));
    const unreadable = await tiny.api.call('dataProbe', { kind: 'unreadable' });
    check("a memory file that can't be read is never overwritten (saving refused, explained)", /couldn't be read/.test(unreadable.problem ?? '') && unreadable.refused,
      JSON.stringify(unreadable));
    check('top-bar Buy me a coffee button opens the same page (hidden in mini mode)',
      coffeeShown && coffeeInMini === 'none' && opened.join() === 'https://buymeacoffee.com/tenuvahdesigns', `shown=${coffeeShown} mini=${coffeeInMini} → ${opened.join()}`);
  } catch (e) {
    check('test script crashed', false, e?.stack || e);
  } finally {
    await report();
  }

  async function gallery() {
    // Screenshots of the page taken by the backend (window snapshot) into dev/screenshots/skins/.
    const shot = async (name) => {
      const ok = await tiny.api.call('galleryShot', { name }).then(() => true, (e) => String(e));
      check(name, ok === true, ok === true ? '' : ok);
    };
    Shell.setPanelOpen(true); // hidden by default; the shots show it
    // Some content in every panel tab so the shots show the real UI.
    for (const [n, v] of [['R', '4.7k'], ['k', '1000'], ['f', '1/(2 pi R C)']]) {
      $('varName').value = n; $('varValue').value = v; $('varForm').requestSubmit(); await sleep(150);
    }
    const G = Graphing;
    await step('history 1', 'R * k', () => true);
    await step('history 2', 'sqrt(2)', () => true);
    await step('demo evaluate', 'ln(e^3) + log(100)', () => true);
    await step('demo units', '5 V / 4.7 kΩ to mA', () => true);
    await step('demo fraction', 'sqrt(2)/2 + 1/3', () => true);
    MathInput.setView('text'); Shell.setMode('scientific');
    const sciIn = Scientific.section.querySelector('.mi-text');
    sciIn.value = '2 m + 3 s'; sciIn.dispatchEvent(new Event('input')); await sleep(600);
    await shot('unit-warning');
    sciIn.value = ''; sciIn.dispatchEvent(new Event('input'));
    Shell.setMode('graphing');
    G.setMode('2d'); G.setCoords('rect'); G.setRowView('text'); // known start, whatever the last run left
    $('grEqual').checked = false; $('grEqual').dispatchEvent(new Event('change'));
    await choose('xscale', 'log'); await choose('yscale', 'db20');
    G.setRows(['1/sqrt(1 + x^2)']); G.setView({ xmin: 0.01, xmax: 100, ymin: -45, ymax: 5 }); await settle();
    await shot('scale-db-logx');
    await choose('yscale', 'log');
    G.setRows(['x^2 + 10']); G.setView({ xmin: 1, xmax: 1000, ymin: 1, ymax: 2e6 }); await settle();
    await shot('scale-loglog');
    await choose('xscale', 'linear'); await choose('yscale', 'linear');
    $('grEqual').checked = true; $('grEqual').dispatchEvent(new Event('change'));
    G.setPoi(true);
    G.setRows(['a sin(x)', 'x^2/4 - 2', 'r = 2 + cos(5θ)', 'x^2/9 + y^2/4 = 1']); G.resetView(); await settle();
    const sa = $('grSliders').querySelector('[data-name="a"] input[type="range"]'); sa.value = 3; sa.dispatchEvent(new Event('input')); await settle();
    await shot('graph-2d');
    G.setRows(['325 V sin(2π 50 Hz t)', '230 V', '2 A']); await settle();
    G.setView({ xmin: 0, xmax: 0.04, ymin: -400, ymax: 400 }); await settle(); await sleep(300);
    await shot('graph-units');
    G.setRows(['w = (z^2 - 1)/(z^2 + 1)']); G.setView({ xmin: -3, xmax: 3, ymin: -2, ymax: 2 }); await settle();
    await shot('graph-complex');
    G.setRows(['z = sin(x) cos(y)', '(2cos(t), 2sin(t), t/3)']); await settle(); await settle(); await sleep(500);
    await shot('graph-3d');
    // Coordinate systems: polar graph paper, cylindrical + spherical surfaces, the settings dialog
    G.setCoords('cyl'); G.setRows(['r^2/3 - 2', 'r = 2 + sin(3θ)/3']); await settle(); await settle(); await sleep(500);
    await shot('graph-cylindrical');
    G.setCoords('sph'); G.setRows(['1 + sin(θ)^2 cos(4φ)/3']); await settle(); await settle(); await sleep(500);
    await shot('graph-spherical');
    G.openSettings(); await sleep(300); await shot('graph-settings-3d'); $('grSettings').close();
    G.setCoords('rect'); G.setMode('2d'); G.setCoords('polar');
    G.setRows(['cos(2θ)', '1 + cos(θ)', 'r = 2']); await settle(); await sleep(300);
    await shot('graph-polar');
    G.setRowView('math'); G.setRows(['sin(3θ)/2', '1 + cos(θ)', 'r = sqrt(abs(cos(2θ)))']); await settle(); await sleep(400);
    await shot('graph-math-rows');
    G.openEditor(G.state.rows[0]); await sleep(500); await shot('graph-editor');
    $('grEditorCancel').click(); G.setRowView('text'); await settle();
    G.openSettings(); await sleep(300); await shot('graph-settings'); $('grSettings').close();
    G.setCoords('rect');
    Shell.setMode('graphing');
    G.setMode('2d'); G.setRows(['sin(x) x']); G.resetView(); await settle();
    // Phase 2 screens: Standard (text) and Scientific (equation view with templates, symbols palette)
    MathInput.setView('text');
    Shell.setMode('standard');
    Standard.mi.setText('2 + 3 × 4'); await Standard.equals(); Standard.mi.clear(); Standard.mi.insert('1/3 + 1/6');
    await sleep(400); await shot('standard-text');
    MathInput.setView('equation');
    Shell.setMode('scientific');
    Scientific.mi.setText('sqrt(16)/2 + log(8, 2) + sum(n^2, n, 1, 10)'); await Scientific.equals();
    await sleep(400); await shot('scientific-equation');
    Scientific.mi.el.querySelector('.mi-sym').click(); await sleep(300); await shot('symbols-palette');
    Scientific.mi.el.querySelector('.mi-sym').click();
    MathInput.setView('text');
    // Phase 3 screens: Programmer keypad (HEX), bits view, IEEE 754 view
    Shell.setMode('programmer');
    Programmer.setView('keypad'); Programmer.setBase('HEX'); Programmer.setWord('QWORD');
    Programmer.section.querySelector('.pg-input').value = 'DEAD BEEF AND FFFF0000'.replace(/ (?=[0-9A-F]{4}\b)/g, '');
    Programmer.equals(); await sleep(300); await shot('programmer-keypad');
    Programmer.setView('bits'); await sleep(300); await shot('programmer-bits');
    Programmer.setView('ieee'); Programmer.ieeeFromText('0.1'); await sleep(300); await shot('programmer-ieee');
    Programmer.setView('keypad'); Programmer.setBase('DEC');
    // Phase 5 screens: Symbolic solver with steps
    Shell.setMode('symbolic');
    Symbolic.setAction('solve'); Symbolic.mi.setText('2x^2 - 3x - 2 = 0'); await Symbolic.run(); await sleep(300);
    await shot('symbolic-solve');
    MathInput.setView('equation');
    Symbolic.setAction('derivative'); Symbolic.mi.setText('x^2 sin(x)'); await Symbolic.run(); await sleep(300);
    await shot('symbolic-derivative');
    MathInput.setView('text');
    Symbolic.setAction('odenum'); $('sy-ics').value = "y(0) = 1, y'(0) = 0"; $('sy-t0').value = '0'; $('sy-t1').value = '20';
    Symbolic.mi.setText("y'' = -0.2 y' - y"); await Symbolic.run(); await sleep(600);
    await shot('symbolic-ode');
    Symbolic.setAction('auto');
    // Phase 6 screens: Conversion, Constants, Physics (solve with steps; filter with Bode plot)
    Shell.setMode('conversion');
    await Conversion.set('speed', 'mile/hour', 'km/hour', '60'); $('cvText').value = '3 ft + 4 in to cm'; await Conversion.convertTyped();
    await sleep(300); await shot('conversion');
    Shell.setMode('constants'); Constants.search(''); Constants.setShow('common'); await sleep(300); await shot('constants');
    Shell.setMode('physics');
    Physics.open('projectile-motion-range-on-level-ground', { unknown: 'theta', values: { R: '40 m', v: '25 m/s' } }); await Physics.solve();
    await sleep(300); await shot('physics-solve');
    Physics.open('filters-and-amplifiers-series-rlc-band-pass-output-across-r', { unknown: 'Q_f', values: { L: '10 mH', C: '100n', R: '20' } });
    await Physics.solve(); await sleep(600); await shot('physics-bode');
    // Phase 7 screens: Date calculation (both kinds), mini mode, and the exported PDF (kept for a look)
    Shell.setMode('date');
    DateCalc.set({ dtKind: 'diff', dtFrom: '2024-01-31', dtTo: '2025-03-15' }); await sleep(200); await shot('date-diff');
    DateCalc.set({ dtKind: 'add', dtStart: '2024-01-31', op: 'add', dtYears: '1', dtMonths: '1', dtDays: '10' }); await sleep(200); await shot('date-add');
    DateCalc.set({ dtKind: 'diff' });
    Shell.setMode('standard'); Standard.mi.setText('12.5 × 8'); await Standard.equals();
    await Shell.setMini(true); await sleep(600); await shot('mini-mode'); await Shell.setMini(false); await sleep(400);
    await Export.run('pdf', window.TEST_CFG.exportDir + '/gallery.pdf');
    Shell.setMode('graphing');
    for (const id of Object.keys(BRAND.skins)) for (const mode of ['dark', 'light']) {
      await choose('skin', id); await choose('theme', mode);
      await sleep(300);
      await shot(`${id}-${mode}`);
    }
    await choose('skin', BRAND.defaultSkin); await choose('theme', 'dark');
    Panel.selectTab('variables'); await sleep(200); await shot('panel-variables');
    Panel.selectTab('history');
    Shell.openNav(); await sleep(300); await shot('nav-open'); Shell.closeNav();
    showSettings(); await sleep(300); await shot('settings-dialog'); $('settings').close();
    await tiny.win.setSize(800, 600); await sleep(400);
    Shell.setPanelOpen(true); await sleep(300); await shot('narrow-flyout'); Shell.setPanelOpen(false);
    await tiny.win.setSize(1280, 720);
    await choose('theme', 'system');
  }
})();
