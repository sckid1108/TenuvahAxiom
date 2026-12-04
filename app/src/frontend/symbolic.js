// Symbolic solver (Symbolab-style): pick an action, enter the problem in text or equation view, get the
// result rendered as math plus step-by-step explanations (app/resources/python/symbolic.py). Matrices and ODEs included.
const Symbolic = (() => {
  // [label, id, tooltip]: every action explains itself and shows an example input.
  const ACTIONS = [
    ['Auto', 'auto', 'Detect from the input: an equation is solved, y′ means an ODE, grad(…)/div(…)/curl(…)/laplacian(…) run that operation with steps, anything else is simplified'],
    ['Solve', 'solve', 'Solve equations, inequalities and systems (separate equations with commas).\nExamples: x^2 - 5x + 6 = 0 · x + y = 3, x - y = 1 · x^2 < 4'],
    ['Simplify', 'simplify', 'Simplify to the shortest form.\nExample: sin(x)^2 + cos(x)^2 → 1'],
    ['Expand', 'expand', 'Multiply out products and powers.\nExample: (x + 1)^3 → x³ + 3x² + 3x + 1'],
    ['Factor', 'factor', 'Write as a product of factors.\nExample: x^2 - 5x + 6 → (x − 2)(x − 3)'],
    ['Partial fractions', 'apart', 'Split a rational function into partial fractions (for integrals and inverse Laplace).\nExample: 1/(x^2 - 1) → 1/(2(x − 1)) − 1/(2(x + 1))'],
    ['d/dx', 'derivative', 'Derivative with steps (sum, product, quotient, chain rules). Set the variable below if it isn\'t x.\nExample: x^2 sin(x)'],
    ['∫', 'integral', 'Integral with steps (substitution, by parts). Fill From/To for a definite integral.\nExample: x e^x, or x^2 from 0 to 3'],
    ['Limit', 'limit', 'Limit as the variable approaches a point (inf for ∞), from one or both sides; L\'Hôpital steps.\nExample: sin(x)/x at 0'],
    ['Series', 'series', 'Taylor series around a point up to an order.\nExample: e^x at 0, order 6'],
    ['Laplace', 'laplace', 'Laplace transform F(s) = ∫₀^∞ f(t) e^(−st) dt (variable t → s).\nExample: t^2 e^(-3t) → 2/(s + 3)³'],
    ['Inverse Laplace', 'ilaplace', 'Inverse Laplace transform F(s) → f(t) (variable s → t). Partial fractions help.\nExample: 1/(s^2 + 4) → sin(2t)/2'],
    ['Fourier', 'fourier', 'Fourier transform F(k) = ∫ f(x) e^(−2πikx) dx (variable x → k).\nExample: e^(-x^2) → √π·e^(−π²k²)'],
    ['Z', 'ztransform', 'Z-transform X(z) = Σₙ x[n] z^(−n) for n ≥ 0 (variable n → z), for sampled signals.\nExample: 0.5^n → z/(z − 0.5)'],
    ['Det', 'det', 'Determinant of a square matrix, with cofactor steps.\nExample: [[1, 2], [3, 4]] → −2'],
    ['Inverse', 'inverse', 'Matrix inverse (Gauss–Jordan steps); explains why a singular matrix has none.\nExample: [[1, 2], [3, 4]]'],
    ['Transpose', 'transpose', 'Swap rows and columns.\nExample: [[1, 2, 3], [4, 5, 6]]'],
    ['Rank', 'rank', 'Number of linearly independent rows.\nExample: [[1, 2], [2, 4]] → 1'],
    ['RREF', 'rref', 'Reduced row echelon form, with each row operation shown.\nExample: [[1, 2, 3], [4, 5, 6]]'],
    ['Eigen', 'eigen', 'Eigenvalues and eigenvectors of a square matrix.\nExample: [[2, 1], [1, 2]] → λ = 1, 3'],
    ['Graph view', 'graphview', 'Draw a square matrix as a graph (row = from, column = to; a non-zero entry is an edge with that weight) and as a coloured grid, up to 16 × 16. Each card\'s Apply to result ▾ chains a transform.\nExample: [[0, 1, 0], [0, 0, 1], [1, 0, 0]] → a 3-cycle'],
    ['Aᵏ', 'power', 'Matrix power: entry (i, j) of Aᵏ counts the walks of length k from i to j. Set k below.\nExample: [[0, 1], [1, 0]] with k = 2 → [[1, 0], [0, 1]]'],
    ['Graph Laplacian', 'glaplacian', 'L = D − A: the degrees (row sums) on the diagonal minus the adjacency matrix.\nExample: [[0, 1], [1, 0]] → [[1, -1], [-1, 1]]'],
    ['Normalized Laplacian', 'nlaplacian', 'I − D^(−½)·A·D^(−½), the Laplacian scaled by the degrees (spectral clustering).\nExample: [[0, 1], [1, 0]] → [[1, -1], [-1, 1]]'],
    ['Transition', 'transition', 'Random-walk matrix P = D⁻¹A: each row divided by its sum (a zero row stays zero).\nExample: [[0, 1, 1], [1, 0, 0], [1, 0, 0]] → [[0, 1/2, 1/2], [1, 0, 0], [1, 0, 0]]'],
    ['T·A', 'tmul', 'Multiply by your own matrix T (enter it below): T·A.\nExample: A = [[0, 1], [1, 0]], T = [[1, 1], [0, 1]] → [[1, 1], [1, 0]]'],
    ['T·A·T⁻¹', 'tsim', 'Change of basis with your own invertible T (enter it below): T·A·T⁻¹.\nExample: A = [[0, 1], [1, 0]], T = [[1, 1], [0, 1]] → [[1, 0], [1, -1]]'],
    ['ODE', 'ode','Solve an ordinary differential equation exactly; primes mark derivatives. Initial conditions go below or after the equation.\nExample: y\'\' + y = 0, y(0) = 0, y\'(0) = 1 → sin(x)'],
    ['∇f', 'grad', 'Gradient: the vector of partial derivatives of a function (x, y, z by default).\nExample: x^2 y z → [2xyz, x²z, x²y]'],
    ['∇·F', 'div', 'Divergence of a vector field [P, Q, R]: ∂P/∂x + ∂Q/∂y + ∂R/∂z, with each derivative shown.\nExample: [x^2 y, y z, x z] → 2xy + x + z'],
    ['∇×F', 'curl', 'Curl of a 3D vector field [P, Q, R] by the i j k determinant, component by component.\nExample: [x^2 y, y z, x z] → [−y, −z, −x²]'],
    ['∇²f', 'laplacian', 'Laplacian: the sum of the second partial derivatives.\nExample: x^2 + y^2 + z^2 → 6'],
    ['ODE numeric', 'odenum', 'Solve numerically (RK45) and plot: any order and systems. Needs every initial value.\nExample: y\'\' = -0.2 y\' - y with y(0) = 1, y\'(0) = 0 from t = 0 to 20'],
  ];
  // Which option fields each action shows
  const OPTS = { derivative: ['var'], integral: ['var', 'a', 'b'], limit: ['var', 'point', 'dir'], series: ['var', 'point', 'order'],
    solve: ['var'], apart: ['var'], ode: ['ics'], power: ['k'], tmul: ['T'], tsim: ['T'], grad: ['coords'], div: ['coords'], curl: ['coords'], laplacian: ['coords'], odenum: ['ics', 't0', 't1'], laplace: ['var'], ilaplace: ['var'], fourier: ['var'], ztransform: ['var'] };
  let action = 'auto', current = null, last = null;

  const section = h('section', { className: 'mode symbolic', hidden: true });
  section.dataset.mode = 'symbolic';
  $('content').append(section);
  const actionsEl = h('div', { className: 'sy-actions', role: 'toolbar', 'aria-label': 'Action' });
  const display = h('div', { className: 'sy-input' });
  const structs = h('div', { className: 'cm-structures' });
  const optsEl = h('div', { className: 'sy-opts' });
  const runBtn = h('button', { className: 'accent sy-run', textContent: 'Solve', title: 'Run the selected action (Enter)', onclick: () => run() });
  const stopBtn = h('button', { className: 'sy-stop', textContent: 'Stop', hidden: true, title: 'Stop this calculation (Esc). The solver restarts on the next one.',
    onclick: () => { stops++; tiny.api.call('stopCompute').catch(() => {}); } });
  const stepsToggle = h('label', { className: 'gr-check', title: 'Show the step-by-step working under the answer' },
    h('input', { type: 'checkbox', checked: true, id: 'syShowSteps' }), ' Show steps');
  const resultEl = h('div', { className: 'sy-result', 'aria-live': 'polite' });
  section.append(actionsEl, display, structs, optsEl, h('div', { className: 'sy-runrow' }, runBtn, stopBtn, stepsToggle), resultEl);
  section.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !stopBtn.hidden) { e.preventDefault(); stopBtn.click(); } }, true);
  const mi = MathInput.create(display, { placeholder: 'x^2 - 5x + 6 = 0', onEnter: () => run(), name: 'symbolic' });

  const field = (id, label, placeholder = '', width = '', title = '') => {
    const inp = h('input', { id: 'sy-' + id, placeholder, spellcheck: false, autocomplete: 'off', title });
    if (width) inp.style.width = width;
    return h('label', { className: 'sy-field', title }, label, inp);
  };
  const FIELDS = {
    var: field('var', 'Variable', 'auto', '70px', 'The variable to work in (x, t, s, n…). Blank: picked from the expression (x first)'),
    coords: field('coords', 'Variables', 'x, y, z', '110px', 'The coordinates to differentiate by, separated by commas. Blank: x, y, z (x, y for a function without z). User variables with these names are ignored here'),
    a: field('a', 'From', 'a', '80px', 'Lower limit of a definite integral (inf and -inf allowed). Leave both limits blank for an indefinite integral'),
    b: field('b', 'To', 'b', '80px', 'Upper limit of a definite integral'),
    point: field('point', 'At', '0', '80px', 'The point to approach (limit) or expand around (series); inf for ∞. Default 0'),
    order: field('order', 'Order', '6', '60px', 'Number of series terms (the error is O(xⁿ)). Default 6'),
    ics: field('ics', 'Initial conditions', "y(0) = 1, y'(0) = 0", '240px',
      "Comma-separated, primes for derivatives: y(0) = 1, y'(0) = 0. They can also follow the equation in the input"),
    k: field('k', 'k', '2', '50px', 'The power k for Aᵏ: a whole number from 1 to 20. Default 2'),
    T: field('T', 'T', '[[1, 1], [0, 1]]', '220px', 'Your matrix T, the same size as A (for T·A it may be singular; T·A·T⁻¹ needs it invertible)'),
    t0: field('t0', 'From t =', '0', '70px', 'Start time. Blank: the point of the initial conditions (else 0)'),
    t1: field('t1', 'to', '10', '70px', 'End time of the numeric solution. Default: start + 10'),
    dir: (() => {
      const s = h('select', { id: 'sy-dir', title: 'Approach from both sides, or one-sided (needed at a jump such as 1/x at 0)' },
        new Option('both sides', ''), new Option('from the right (+)', '+'), new Option('from the left (−)', '-'));
      return h('label', { className: 'sy-field' }, 'Direction', s);
    })(),
  };
  for (const [k, el] of Object.entries(FIELDS)) { el.dataset.opt = k; optsEl.append(el); }
  const val = (k) => $('sy-' + k).value.trim();

  function renderActions() {
    actionsEl.replaceChildren(...ACTIONS.map(([label, id, title]) => {
      const b = h('button', { textContent: label, title: title ?? '', className: id === action ? 'on' : '', onclick: () => setAction(id) });
      b.dataset.action = id;
      return keep(b);
    }));
    for (const el of optsEl.children) el.hidden = !(OPTS[action] ?? []).includes(el.dataset.opt);
    runBtn.textContent = action === 'auto' || action === 'solve' ? 'Solve' : 'Go';
  }
  function setAction(id) { action = id; renderActions(); tiny.store.set('symbolicAction', id); mi.focus(); }

  // The palette's buttons, plus Symbolic's own (y′ and the matrices)
  const STRUCTS = [...Palette.pick('a/b', 'xⁿ', '√', 'ⁿ√', '|x|', '{ ⋮', 'Σ', 'Π', '∞', '∫ₐᵇ'),
    { label: 'y′', title: 'Derivative of y (ODE)', text: "'", latex: '^{\\prime}' },
    { label: '[2×2]', title: '2×2 matrix', text: '[[#?, ], [, ]]', latex: '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}' },
    { label: '[3×3]', title: '3×3 matrix', text: '[[#?, , ], [, , ], [, , ]]', latex: '\\begin{pmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{pmatrix}' },
    ...Palette.pick('[P,Q,R]', '≤', '≥')];
  structs.replaceChildren(...STRUCTS.map(({ label, title, text, latex }) => keep(h('button', { textContent: label, title, onclick: () => mi.insert(text, latex) }))));

  // ── Rendering ─────────────────────────────────────────────────────────────
  function render(r) {
    const head = h('div', { className: 'sy-head' }, h('span', { textContent: r.title }));
    const copy = h('button', { className: 'icon', title: 'Copy the result as text', textContent: '⧉',
      onclick: () => navigator.clipboard?.writeText(r.result_text).catch(() => {}) });
    const g = r.graph ?? { rows: [], hint: '' };
    // Python picks the rows (symbolic.py graph_rows); the hint says what is sent, or why nothing can be.
    const graph = h('button', { className: 'sy-graph', textContent: 'Graph', disabled: !g.rows.length,
      title: `${g.hint}\n\nGraphs y = f(x), f(t), z = f(x, y) surfaces, equations (both sides) and systems in x and y.`,
      onclick: () => {
        Shell.setMode('graphing');
        if (Graphing.state.mode !== g.dim) Graphing.setMode(g.dim);
        if (Graphing.coords !== 'rect') Graphing.setCoords('rect');
        for (const row of g.rows) Graphing.addRow(row);
      } });
    const tools = h('div', { className: 'sy-tools' }, r.result_text ? h('code', { textContent: r.result_text }) : '', h('span', { className: 'spacer' }),
      r.result_text ? copy : '', graph);
    const card = h('div', { className: 'sy-card' }, head, h('div', { className: 'sy-answer' }, mathSpan(r.result_latex)), tools,
      r.graph_note ? h('div', { className: 'sy-graphnote', textContent: r.graph_note }) : g.hint ? h('div', { className: 'sy-graphhint', textContent: g.hint }) : '');
    if (r.plot) card.append(plotOde(r.plot));
    resultEl.replaceChildren(r.matrix ? stagesEl : card, $('syShowSteps').checked && r.steps?.length ? stepsList(r.steps) : '');
  }

  // ── Adjacency-matrix graphs: a chain of stages (matrix, diagram, grid), drawn by matrixgraph.js ──────────
  // One order (grid rows/columns and places on the circle) for the whole chain; arrows once any stage isn't symmetric.
  // A stage's short name, built from the name of the matrix it was applied to (a power of L is L², not A²).
  const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const wrap = (b) => ([...b].length === 1 ? b : `(${b})`);
  const short = (act, k, base = 'A') => ({
    graphview: 'A', glaplacian: 'L', nlaplacian: '𝓛', transition: 'P', rref: `rref(${base})`,
    power: +k > 1 ? wrap(base) + String(+k).replace(/\d/g, (d) => SUP[d]) : base,
    transpose: wrap(base) + 'ᵀ', inverse: wrap(base) + '⁻¹', tmul: `T·${wrap(base)}`, tsim: `T·${wrap(base)}·T⁻¹`,
  })[act];
  const APPLY = [['power', 'Aᵏ'], ['transpose', 'Transpose'], ['glaplacian', 'Graph Laplacian'], ['nlaplacian', 'Normalized Laplacian'],
    ['transition', 'Transition'], ['tmul', 'T·A'], ['tsim', 'T·A·T⁻¹'], ['inverse', 'Inverse'], ['rref', 'RREF']];
  let chain = { stages: [], order: [], directed: false, orderName: 'original' };
  const stagesEl = h('div', { className: 'mg-stages' });
  const stageOf = (view, act, short, latex, text, k) => ({ view, action: act, short, latex, text, k, label: '' });

  // A direct run: Stage 1 = the typed matrix, Stage 2 = the result (Graph view alone: Stage 1 only).
  function startChain(r, params) {
    const result = stageOf(r.matrix, r.action, r.input ? short(r.action, params.k ?? 2) : 'A', r.result_latex, r.result_text, params.k ?? 2);
    chain = { stages: r.input ? [stageOf(r.input, 'graphview', 'A', r.input_latex, r.input_text), result] : [result],
      order: [...Array(r.matrix.n).keys()], directed: false, orderName: 'original' };
    drawChain();
  }
  function drawChain() {
    chain.directed = chain.stages.some((s) => !s.view.symmetric);
    chain.stages.forEach((s, i) => { s.label = `Stage ${i + 1} · ${s.short}`; });
    stagesEl.replaceChildren(...chain.stages.map((s, i) => stageCard(s, i)));
  }
  function stageCard(s, i) {
    const apply = h('select', { className: 'mg-apply', title: 'Run a transform on this stage\'s matrix; the result becomes the next stage (later stages are replaced)' },
      new Option('Apply to result ▾', ''), ...APPLY.map(([id, label]) => new Option(label, id)));
    const order = h('select', { className: 'mg-order', title: 'Order of the grid\'s rows and columns and of the vertices around the circle, for every stage. Clusters pulls connected groups together; you can also drag a grid header' },
      new Option('Original order', 'original'), new Option('By connections', 'connections'), new Option('Clusters', 'clusters'), new Option('Your order (dragged)', 'custom'));
    order.lastChild.hidden = chain.orderName !== 'custom';
    order.value = chain.orderName;
    order.onchange = () => { if (order.value !== 'custom') setOrder(order.value, s.view); };
    const extra = h('span', { className: 'mg-extra' });
    apply.onchange = () => {
      const act = apply.value;
      apply.value = '';
      if (!act) return;
      if (act !== 'power' && act !== 'tmul' && act !== 'tsim') return applyTo(i, act);
      const key = act === 'power' ? 'k' : 'T';
      const inp = h('input', { className: 'mg-param', placeholder: key === 'k' ? '2' : '[[1, 1], [0, 1]]', title: key === 'k' ? 'The power k (1 to 20)' : 'The matrix T, same size as A', spellcheck: false });
      const go = h('button', { textContent: 'OK', title: 'Apply', onclick: () => applyTo(i, act, { [key]: inp.value.trim() || (key === 'k' ? '2' : '') }) });
      inp.onkeydown = (e) => { if (e.key === 'Enter') go.click(); };
      extra.replaceChildren(h('label', { className: 'sy-field', title: inp.title }, key, inp), go);
      inp.focus();
    };
    const copy = h('button', { className: 'icon', title: 'Copy this matrix as text', textContent: '⧉', onclick: () => navigator.clipboard?.writeText(s.text).catch(() => {}) });
    const prev = i > 0 ? chain.stages[i - 1].view : null;
    const box = MatrixGraph.stage(s.view, { order: chain.order, directed: chain.directed, prev, tokens });
    let playing = false;
    const scrub = prev ? h('input', { type: 'range', className: 'mg-scrub', min: 0, max: 100, value: 100,
      title: 'Scrub between the previous stage (left) and this one (right)', oninput: () => MatrixGraph.setT(box, scrub.value / 100) }) : '';
    const playBtn = prev ? h('button', { className: 'mg-play', textContent: '▶ Play', title: 'Animate the change from the previous stage: gone edges fade, new ones grow in',
      onclick: () => { if (!playing) { playing = true; MatrixGraph.play(box, 1000, (t) => { scrub.value = Math.round(t * 100); if (t === 1) playing = false; }); } } }) : '';
    return h('div', { className: 'sy-card mg-card' },
      h('div', { className: 'sy-head mg-cardhead' }, h('span', { textContent: s.label }), h('span', { className: 'spacer' }), playBtn, scrub, order, apply, copy),
      extra, h('div', { className: 'mg-row' }, h('div', { className: 'sy-answer mg-matrix' }, mathSpan(s.latex)), box),
      h('div', { className: 'mg-note' }));
  }
  // Click a grid cell: what made that entry (MatrixGraph.explain), with the factors' rows/columns and the walks highlighted.
  stagesEl.addEventListener('click', (e) => {
    const cell = e.target.closest?.('.mg-stage .mg-cell');
    if (!cell) return;
    const card = cell.closest('.mg-card'), idx = [...stagesEl.children].indexOf(card), s = chain.stages[idx];
    const i = +cell.dataset.i, j = +cell.dataset.j, ex = MatrixGraph.explain(s, idx > 0 ? chain.stages[idx - 1].view : null, i, j);
    for (const old of stagesEl.querySelectorAll('.mg-explain')) old.remove();
    for (const el of stagesEl.querySelectorAll('.mg-hl')) el.classList.remove('mg-hl');
    for (const svg of stagesEl.querySelectorAll('.mg-diagram.mg-dim')) svg.classList.remove('mg-dim');
    cell.classList.add('mg-hl');
    const diagram = card.querySelector('.mg-diagram');
    const hlEdges = ex.edges.length && (idx > 0 && s.view.factors ? stagesEl.children[idx - 1]?.querySelector('.mg-diagram') ?? diagram : diagram);
    if (hlEdges) {
      hlEdges.classList.add('mg-dim');
      for (const [a, b] of ex.edges) hlEdges.querySelector(`.mg-edge[data-i="${chain.directed ? a : Math.min(a, b)}"][data-j="${chain.directed ? b : Math.max(a, b)}"]`)?.classList.add('mg-hl');
    }
    const minis = s.view.factors ? h('div', { className: 'mg-factors' }, ...s.view.factors.map((f, fi) => {
      const g = MatrixGraph.grid(f, { order: [...Array(f.n).keys()], prev: null });
      for (const [which, a, b] of ex.cells) if (which === fi) g.querySelector(`.mg-cell[data-i="${a}"][data-j="${b}"]`)?.classList.add('mg-hl');
      return h('figure', {}, g, h('figcaption', { textContent: f.label }));
    })) : '';
    card.append(h('div', { className: 'mg-explain', 'aria-live': 'polite' }, ...ex.lines.map((t) => h('p', { textContent: t })), minis));
  });
  function setOrder(name, view) {
    chain.orderName = name;
    chain.order = name === 'original' ? [...Array(view.n).keys()] : [...view.orders[name]];
    drawChain();
  }
  // One calculation at a time (run or a stage transform), in the order asked: a second one started by Enter, a
  // history recall or a k/T "OK" while the first was still working lost the Stop button and could append to a chain
  // that had changed. It waits its turn instead.
  let queue = Promise.resolve(), waiting = 0, stops = 0;
  function inTurn(fn) { // (with nothing running it starts at once: "Working…" shows in the same tick)
    const asked = stops, later = () => (asked === stops ? fn() : undefined); // Stop also drops what was waiting
    const p = waiting++ ? queue.then(later, later) : fn();
    return (queue = Promise.resolve(p).finally(() => { waiting--; }));
  }
  function applyTo(i, act, opts = {}) { return inTurn(() => applyNow(i, act, opts)); }
  async function applyNow(i, act, opts) {
    const from = chain.stages[i], card = stagesEl.children[i];
    if (!from) return; // the chain was replaced while this waited
    const menus = [...stagesEl.querySelectorAll('.mg-apply')], busy = h('div', { className: 'sy-busy mg-busy', textContent: 'Working…' });
    try {
      if (from.text.length > 8000) throw new Error('This matrix is too long to transform further (its exact form is over 8000 characters)');
      card?.append(busy);
      for (const m of menus) m.disabled = true;
      stopBtn.hidden = false;
      const r = await compute({ op: 'symbolic', action: act, expr: from.text, ...opts });
      if (!r.matrix) throw new Error(r.graph_note || 'This result has no graph');
      chain.stages = [...chain.stages.slice(0, i + 1), stageOf(r.matrix, act, short(act, opts.k ?? 2, from.short), r.result_latex, r.result_text, opts.k ?? 2)];
      last = { ...r, expr: from.text };
      current = { value: r.result_text, display: r.result_text };
      Panel.addHistory(historyEntry(r, from.text, act, r.result_text, opts));
      drawChain();
    } catch (e) {
      const m = e.message || String(e), note = card?.querySelector('.mg-note');
      if (note) note.textContent = stopped(m);
    } finally {
      busy.remove();
      for (const m of menus) m.disabled = false;
      stopBtn.hidden = true;
    }
  }
  // Drag a grid header onto another one: that vertex moves to the other's place (pointer events; SVG text can't use HTML drag).
  let dragV = null;
  stagesEl.addEventListener('pointerdown', (e) => { const t = e.target.closest?.('.mg-head'); if (t) { dragV = +t.dataset.v; e.preventDefault(); } });
  stagesEl.addEventListener('pointerup', (e) => {
    const t = e.target.closest?.('.mg-head');
    if (t && dragV != null && +t.dataset.v !== dragV) {
      const o = chain.order.filter((v) => v !== dragV);
      o.splice(chain.order.indexOf(+t.dataset.v), 0, dragV);
      chain.order = o;
      chain.orderName = 'custom';
      drawChain();
    }
    dragV = null;
  });
  // A drag released anywhere else is dropped (the stages' own pointerup runs first, so a real drop still moves).
  for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => { dragV = null; });
  function plotOde(p) {
    const div = h('div', { className: 'sy-plot' });
    requestAnimationFrame(() => Plotly.react(div, p.series.map((s, i) => ({ x: p.x, y: s.y, name: s.name, mode: 'lines', line: { color: tokens.series[i % tokens.series.length], width: 2.5 } })), {
      ...plotTheme(), margin: { t: 10, r: 10, b: 36, l: 48 }, height: 280,
      xaxis: { title: { text: p.xlabel }, ...plotAxis() }, yaxis: plotAxis(), legend: { orientation: 'h' },
    }, { displaylogo: false, responsive: true }));
    return div;
  }

  const stopped = (m) => (/(^|: )Stopped$/.test(m) ? 'Stopped. The solver restarts on the next calculation.' : m);
  // Enter pressed again and again during a slow run: one run waits (it reads the field when its turn comes), not one per press
  let nextRun = null;
  function run() {
    if (nextRun) return nextRun;
    const p = inTurn(() => { nextRun = null; return runNow(); });
    if (waiting > 1) { nextRun = p; p.finally(() => { if (nextRun === p) nextRun = null; }); }
    return p;
  }
  async function runNow() {
    let text;
    try { text = mi.text(); } catch (e) { return showError(e.message); }
    if (!text) return showError('Enter a problem');
    const params = { op: 'symbolic', action, expr: text };
    for (const k of OPTS[action] ?? []) { const v = k === 'dir' ? $('sy-dir').value : val(k); if (v !== '') params[k] = v; }
    resultEl.replaceChildren(h('div', { className: 'sy-busy', textContent: 'Working…' }));
    shown = false;
    runBtn.disabled = true;
    stopBtn.hidden = false;
    try {
      const r = await compute(params);
      last = { ...r, expr: text };
      if (r.matrix) startChain(r, params);
      render(r);
      shown = true;
      if (r.result_text) current = { value: r.result_text.replace(/\s*\+\s*C$/, ''), display: r.result_text };
      const opts = Object.fromEntries((OPTS[params.action] ?? []).filter((k) => params[k] != null).map((k) => [k, params[k]])); // (the action it ran with)
      Panel.addHistory(historyEntry(r, text, params.action, current?.value ?? null, opts));
    } catch (e) {
      const m = e.message || String(e);
      showError(stopped(m));
    } finally {
      runBtn.disabled = false;
      stopBtn.hidden = true;
    }
  }
  // A long result (a chained 16 × 16 power runs to tens of KB) is stored shortened and without a reusable value:
  // history.json has a 2 MB cap and Excel export a 10 000-character cell limit.
  const HISTORY_TEXT = 2000;
  // opts: the action's fields (k, T, limits…), so recall runs the same problem again.
  function historyEntry(r, expr, act, value, opts = {}) {
    const result = r.result_text || r.title, long = result.length > HISTORY_TEXT;
    return { mode: 'symbolic', op: r.action, expr, result: long ? result.slice(0, HISTORY_TEXT) + '…' : result, value: long ? null : value, action: act, opts };
  }
  let shown = false; // is `last` what the result area shows (not an error or "Working…")?
  const showError = (m) => { shown = false; resultEl.replaceChildren(h('div', { className: 'sy-card error', textContent: m })); };
  document.addEventListener('skinchange', () => { if (shown && last?.plot) render(last); });

  const ready = tiny.store.get('symbolicAction').then((a) => { if (ACTIONS.some(([, id]) => id === a)) action = a; renderActions(); });

  return {
    section, mi, run, setAction, ready,
    get action() { return action; }, get last() { return last; }, get chain() { return chain; },
    apply: (i, act, opts) => applyTo(i, act, opts),
    current: () => current,
    insert: (text) => mi.insert(/^[\w.]+$/.test(text) ? text : `(${text})`),
    recall(entry) {
      if (entry.action) setAction(entry.action);
      // Entries since 2026-10-18 carry the fields they ran with; older ones leave the fields as they are.
      if (entry.opts) for (const k of OPTS[entry.action] ?? []) { if (k === 'dir') $('sy-dir').value = entry.opts.dir ?? ''; else $('sy-' + k).value = entry.opts[k] ?? ''; }
      mi.setText(entry.expr);
      run();
    },
    onShow: () => mi.focus(),
  };
})();
