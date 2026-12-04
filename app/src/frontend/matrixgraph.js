// A square matrix drawn as a graph (vertex–edge diagram) and as a coloured grid, in plain SVG.
// Row i, column j ≠ 0 is an edge i → j with that weight. Geometry ported from the prototype the user approved
// (dev/.superpowers/brainstorm/…/diagram-style.html): curved pairs, arc loops, arrowheads just outside the vertex.
// Colours are CSS variables (skin tokens + --ok/--warn/--err), so a skin change needs no redraw.
const MatrixGraph = (() => {
  const NS = 'http://www.w3.org/2000/svg', R = 100, CX = 160, CY = 140, r = 14, BEND = 18;
  let uid = 0;
  const el = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    parent?.append(e);
    return e;
  };

  // positions[v] = [x, y]: vertex order[p] sits at angle −90° + p·360°/n (vertex first in the order at the top).
  function positions(n, order) {
    const pos = Array(n);
    order.forEach((v, p) => {
      const a = -Math.PI / 2 + (p * 2 * Math.PI) / n;
      pos[v] = [CX + R * Math.cos(a), CY + R * Math.sin(a)];
    });
    return pos;
  }

  // A long exact value as 3 significant digits, keeping the imaginary part (e^(−iπ/4) → 0.707-0.707i).
  const sig = (x) => String(+x.toPrecision(3));
  function shortNum(re, im) {
    const r = Math.abs(re) < 1e-12 ? 0 : re, m = Math.abs(im) < 1e-12 ? 0 : im; // float noise from e^(iπ/2) etc.
    return m ? `${r ? sig(r) : ''}${m < 0 ? '-' : r ? '+' : ''}${sig(Math.abs(m))}i` : sig(r);
  }
  const nz = (view, i, j) => !!view && (view.re[i][j] !== 0 || (view.im?.[i][j] ?? 0) !== 0);
  const mag = (view, i, j) => Math.hypot(view.re[i][j], view.im?.[i][j] ?? 0);
  // Ordered entry (i, j) of prev → view: base | new | gone | changed (the spec's change colours).
  function kind(prev, view, i, j) {
    if (!prev) return 'base';
    const a = nz(prev, i, j), b = nz(view, i, j);
    return a && !b ? 'gone' : !a && b ? 'new' : a && b && prev.text[i][j] !== view.text[i][j] ? 'changed' : 'base';
  }

  function diagram(view, { order, directed, prev }) {
    const n = view.n, pos = positions(n, order), id = 'mg' + ++uid;
    // Margin above and below the circle: a loop and its label reach ~55 units beyond a vertex's centre (top vertex at y = 40).
    const svg = el('svg', { class: 'mg-diagram', viewBox: '0 -22 320 320', role: 'img', 'aria-label': `Graph with ${n} vertices` });
    const defs = el('defs', {}, svg);
    for (const k of ['base', 'new', 'gone', 'changed']) for (const [suffix, size] of [['', 7], ['loop', 5.5]]) {
      const m = el('marker', { id: `${id}-${k}${suffix}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: size, markerHeight: size, orient: 'auto-start-reverse' }, defs);
      el('path', { d: 'M0,0 L10,5 L0,10 z', class: 'mg-m k-' + k }, m);
    }
    const edges = el('g', {}, svg), labels = el('g', {}, svg), verts = el('g', {}, svg);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = kind(prev, view, i, j);
      if (!nz(view, i, j) && k !== 'gone') continue;
      if (!directed && j < i) continue; // undirected: one line per pair
      const shown = k === 'gone' ? prev : view;
      const neg = shown.re[i][j] < 0 && !(shown.im?.[i][j]);
      const attrs = { class: `mg-edge k-${k}${neg || k === 'gone' ? ' mg-dashed' : ''}`, 'data-i': i, 'data-j': j, 'data-kind': k };
      let lx, ly;
      if (i === j) {
        // Arc of radius rl centred just outside the vertex, crossing a circle 3 px outside it (so the arrow's point
        // shows); the arc stops one arrowhead short and a straight piece finishes it, centring the head on the line.
        const [x, y] = pos[i], ux = (x - CX) / R, uy = (y - CY) / R, rl = 15, rv = r + 3, d = rv + rl * 0.75;
        const a = (rv * rv - rl * rl + d * d) / (2 * d), hh = Math.sqrt(rv * rv - a * a);
        const p1 = [x + a * ux + hh * uy, y + a * uy - hh * ux], p2 = [x + a * ux - hh * uy, y + a * uy + hh * ux];
        const lc = [x + d * ux, y + d * uy], phi = Math.atan2(p2[1] - lc[1], p2[0] - lc[0]) - 10 / rl;
        const q = [lc[0] + rl * Math.cos(phi), lc[1] + rl * Math.sin(phi)];
        el('path', { ...attrs, d: `M${p1} A${rl},${rl} 0 1 1 ${q} L${p2}`, ...(directed ? { 'marker-end': `url(#${id}-${k}loop)` } : {}) }, edges);
        lx = x + (d + rl + 9) * ux; ly = y + (d + rl + 9) * uy;
      } else {
        const [x1, y1] = pos[i], [x2, y2] = pos[j], dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
        const bend = directed && (nz(view, j, i) || nz(prev, j, i)) ? BEND : 0; // both directions: two curves
        const mx = (x1 + x2) / 2 + nx * bend, my = (y1 + y2) / 2 + ny * bend;
        const a1 = Math.atan2(my - y1, mx - x1), a2 = Math.atan2(my - y2, mx - x2), end = directed ? r + 2 : r;
        const s = [x1 + r * Math.cos(a1), y1 + r * Math.sin(a1)], e = [x2 + end * Math.cos(a2), y2 + end * Math.sin(a2)];
        el('path', { ...attrs, d: `M${s} Q${mx},${my} ${e}`, ...(directed ? { 'marker-end': `url(#${id}-${k})` } : {}) }, edges);
        lx = (s[0] + 2 * mx + e[0]) / 4 + nx * 9; ly = (s[1] + 2 * my + e[1]) / 4 + ny * 9;
      }
      const t = shown.text[i][j];
      if (t !== '1') {
        const label = el('text', { class: `mg-label k-${k}`, x: lx, y: ly + 4, 'text-anchor': 'middle' }, labels);
        label.textContent = t.length > 7 ? shortNum(shown.re[i][j], shown.im?.[i][j] ?? 0) : t;
        el('title', {}, label).textContent = t;
      }
    }
    pos.forEach(([x, y], v) => {
      const g = el('g', { class: 'mg-v', 'data-v': v }, verts);
      el('circle', { cx: x, cy: y, r }, g);
      el('text', { x, y: y + 4.5, 'text-anchor': 'middle' }, g).textContent = v + 1;
      el('title', {}, g).textContent = `Vertex ${v + 1}: out-degree ${view.degrees[v]}`;
      g.addEventListener('mouseenter', () => {
        svg.classList.add('mg-dim');
        for (const p of edges.children) p.classList.toggle('mg-hl', +p.dataset.i === v || +p.dataset.j === v);
      });
      g.addEventListener('mouseleave', () => { svg.classList.remove('mg-dim'); for (const p of edges.children) p.classList.remove('mg-hl'); });
    });
    for (const p of edges.children) {
      el('title', {}, p).textContent = `${+p.dataset.i + 1} → ${+p.dataset.j + 1}: ${(p.dataset.kind === 'gone' ? prev : view).text[p.dataset.i][p.dataset.j]}`;
    }
    return svg;
  }

  // The grid: cell (i, j) at row position of i, column position of j in the order; shade = |value| / max |value|.
  function grid(view, { order, prev }) {
    const n = view.n, c = Math.min(26, 208 / n), off = 18, size = off + n * c;
    const svg = el('svg', { class: 'mg-grid', viewBox: `0 0 ${size + 2} ${size + 2}`, role: 'img', 'aria-label': `${n} × ${n} grid` });
    let max = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) max = Math.max(max, mag(view, i, j));
    order.forEach((v, p) => {
      for (const [x, y, axis] of [[off + p * c + c / 2, off - 5, 'col'], [off - 5, off + p * c + c / 2 + 4, 'row']]) {
        const t = el('text', { class: 'mg-head', x, y, 'text-anchor': axis === 'col' ? 'middle' : 'end', 'data-v': v, 'data-axis': axis }, svg);
        t.textContent = v + 1;
        el('title', {}, t).textContent = `Vertex ${v + 1}: drag onto another vertex to move it there`;
      }
    });
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = kind(prev, view, i, j), m = mag(view, i, j);
      const rect = el('rect', { class: `mg-cell${view.re[i][j] < 0 && !view.im?.[i][j] ? ' mg-neg' : ''}${k !== 'base' ? ' k-' + k : ''}`, 'data-i': i, 'data-j': j,
        x: off + order.indexOf(j) * c, y: off + order.indexOf(i) * c, width: c, height: c, 'fill-opacity': max ? (0.12 + 0.88 * m / max) * (m > 0) : 0 }, svg);
      el('title', {}, rect).textContent = `Row ${i + 1}, column ${j + 1}: ${view.text[i][j]} (click to explain)`;
    }
    el('rect', { class: 'mg-frame', x: off, y: off, width: n * c, height: n * c }, svg);
    return svg;
  }

  function stage(view, opts) {
    const box = h('div', { className: 'mg-stage' }, diagram(view, opts), grid(view, opts));
    if (opts.prev) box.append(h('div', { className: 'mg-legend',
      innerHTML: '<span class="k-new">━ new edge</span><span class="k-gone">┄ edge gone</span><span class="k-changed">━ weight changed</span>' }));
    return box;
  }

  // Walks of length k from i to j over non-zero entries (depth first). Stops after max walks or budget steps:
  // complete = false then (a dense A⁸ has millions; listing them would hang the page).
  // Pruned: reach[s][v] says j can be reached from v in exactly s steps, so every branch taken ends in a walk
  // (without it the budget ran out in dead ends and explain said "no walk" when there were some).
  function walks(A, i, j, k, { max = 10, budget = 20000 } = {}) {
    const n = A.length, list = [], path = [i];
    const reach = [Array.from({ length: n }, (_, v) => v === j)];
    for (let s = 1; s <= k; s++) reach.push(Array.from({ length: n }, (_, v) => A[v].some((a, w) => a !== 0 && reach[s - 1][w])));
    let steps = 0, complete = true;
    if (!reach[k][i]) return { list, complete };
    (function go(v, left) {
      if (!complete) return;
      if (++steps > budget) { complete = false; return; }
      if (left === 0) {
        if (list.length === max) complete = false; else list.push([...path]);
        return;
      }
      for (let w = 0; w < n && complete; w++) if (A[v][w] !== 0 && reach[left - 1][w]) { path.push(w); go(w, left - 1); path.pop(); }
    })(i, k);
    return { list, complete };
  }

  const SUB = '₀₁₂₃₄₅₆₇₈₉';
  const sub = (n) => String(n).replace(/\d/g, (d) => SUB[d]);
  const minus = (t) => t.replace(/^-/, '−');
  const NAMES = { rref: 'RREF', inverse: 'the inverse' };

  // What made entry (i, j) of a stage: the written-out product, or the rule; plus what to highlight.
  // stage = {view, action, short, k}; prev = the previous stage's view (the transform's input).
  function explain(stage, prev, i, j) {
    // Indices as subscripts; from 10 vertices on with a comma, so (A⁸)₁,₁₆ can't be read as row 11, column 6.
    const v = stage.view, val = v.text[i][j], sep = v.n >= 10 ? ',' : '';
    const I = sub(i + 1), J = sub(j + 1), IJ = I + sep + J, JI = J + sep + I, II = I + sep + I;
    const lines = [], edges = [], cells = [];
    if (v.factors) {
      const [L, R] = v.factors;
      const terms = L.text[i].map((a, m) => `${a}·${R.text[m][j]}`);
      lines.push(`(${stage.short})${IJ} = row ${i + 1} · column ${j + 1} = ${terms.join(' + ')} = ${val}`);
      cells.push(...L.text[i].map((_, m) => [0, i, m]), ...R.text.map((_, m) => [1, m, j]));
      if (stage.action === 'power' && +stage.k > 1) {
        const wk = walks(R.re.map((row, a) => row.map((v, b) => v || (R.im?.[a][b] ?? 0))), i, j, +stage.k);
        const binary = !R.im && R.re.every((row) => row.every((a) => a === 0 || a === 1)); // only then is the entry a count
        if (wk.list.length) {
          lines.push(`Walks of length ${stage.k} from ${i + 1} to ${j + 1}: ${wk.list.map((w) => w.map((x) => x + 1).join(' → ')).join(', ')}${wk.complete ? '' : binary ? `, and more (${val} in all)` : ', and more'}`);
          if (!binary) lines.push('Each walk adds the product of its edge weights; the entry is their sum');
          for (const w of wk.list) for (let s = 0; s + 1 < w.length; s++) edges.push([w[s], w[s + 1]]);
        } else lines.push(`No walk of length ${stage.k} goes from ${i + 1} to ${j + 1}`);
      }
    } else if (v.rule === 'glaplacian') {
      if (i === j) { // L = D − A: a loop's weight comes off the degree
        lines.push(nz(prev, i, i) ? `L${IJ} = degree of vertex ${i + 1} − loop a${II} = ${prev.degrees[i]} − ${prev.text[i][i]} = ${val}`
          : `L${IJ} = degree of vertex ${i + 1} = ${prev.degrees[i]}`);
        for (let w = 0; w < v.n; w++) if (nz(prev, i, w)) edges.push([i, w]);
      }
      else if (nz(prev, i, j)) { lines.push(`L${IJ} = ${minus(val)} because there is an edge ${i + 1} → ${j + 1}`); edges.push([i, j]); }
      else lines.push(`L${IJ} = 0: no edge ${i + 1} → ${j + 1}`);
    } else if (v.rule === 'transition') {
      lines.push(prev.degrees[i] === '0' ? `P${IJ} = 0: vertex ${i + 1} has no edges out, so its row stays 0`
        : `P${IJ} = a${IJ} / row sum = ${prev.text[i][j]} / ${prev.degrees[i]} = ${val}`);
      if (nz(prev, i, j)) edges.push([i, j]);
    } else if (v.rule === 'nlaplacian') {
      lines.push(i === j ? `𝓛${IJ} = ${val} (${prev.degrees[i] === '0' ? 'vertex ' + (i + 1) + ' has no edges' : '1 on the diagonal, minus a loop if any'})`
        : `𝓛${IJ} = −a${IJ} / √(d${I}·d${J}) = ${minus(val)}`);
      if (nz(prev, i, j)) edges.push([i, j]);
    } else if (v.rule === 'transpose') {
      lines.push(`(${stage.short})${IJ} = a${JI} = ${val}`);
      if (v.re[i][j]) edges.push([i, j]);
    } else if (!prev) {
      lines.push(v.re[i][j] || v.im?.[i][j] ? `a${IJ} = ${val}: an edge ${i + 1} → ${j + 1} with weight ${val}` : `a${IJ} = 0: no edge ${i + 1} → ${j + 1}`);
      if (v.re[i][j]) edges.push([i, j]);
    } else lines.push(`(${stage.short})${IJ} = ${val} (no per-entry explanation for ${NAMES[stage.action] ?? stage.short})`);
    return { lines, edges, cells };
  }

  // ▶ Play: t = 0 shows the previous stage's edges, t = 1 this stage's (new edges grow in, gone ones fade).
  // At t = 1 the inline opacities go, so the stylesheet's hover dim and explain highlights apply again.
  function setT(box, t) {
    const set = (sel, f) => { for (const e of box.querySelectorAll(sel)) e.style.opacity = t >= 1 ? '' : f(t); };
    set('.mg-diagram .k-new', (x) => x);
    set('.mg-diagram .k-gone', (x) => 1 - 0.5 * x);
    set('.mg-diagram .k-changed', (x) => 0.4 + 0.6 * x);
  }
  function play(box, ms = 1000, onFrame) {
    box.dataset.played = '0';
    const t0 = performance.now();
    const frame = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      setT(box, t);
      onFrame?.(t);
      if (t < 1) requestAnimationFrame(frame);
      else box.dataset.played = '1';
    };
    requestAnimationFrame(frame);
  }

  return { stage, positions, walks, explain, grid, play, setT };
})();
