# Adjacency-matrix graphs — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the Symbolic solver, show any square numeric matrix (≤ 16 × 16) as a matrix, a vertex–edge diagram and a coloured grid. Chain graph transforms, with change colours, explain-an-entry and ▶ Play. Add a "Matrix transforms" manual page.

**Architecture:**
- **Python:** a new module `graphmatrix.py` holds the graph-matrix functions (also registered as calculator functions) and builds a `view` payload for a matrix: display text, numbers, symmetry, two vertex orders, and the factors needed to explain products. `symbolic.py` gets the new actions and attaches `matrix`/`input` views for matrix-group results.
- **Frontend:** a new module `matrixgraph.js` draws one stage (diagram + grid) as plain SVG from a view. `symbolic.js` keeps the chain of stages, the Order menu, Apply to result, Explain and Play.

**Tech Stack:**
- Frontend: TinyJS 0.56.0, plain browser JS (globals, no bundler), SVG.
- Python: SymPy, NumPy, SciPy (`scipy.sparse.csgraph.reverse_cuthill_mckee`).
- Tests:
  - Python selftests (`calc_helper.py --selftest` runs every module's `selftest()`).
  - In-window UI self-test (`app/src/frontend/selftest.js`).

**Spec:** `dev/specs/2026-10-18-adjacency-graph-design.md` (read it first). The drawing reference is the prototype `dev/.superpowers/brainstorm/15225-1792348459/content/diagram-style.html`. Its geometry (curves, loops, arrowheads) is the user-approved look: port it, don't redesign it.

## Global Constraints

**Project and tools:**
- All dev-only files go under `dev/`. Never run `tinyjs update`, and never rebuild the ZIP (`dev\build.ps1`).
- Not a git repo: there are no commits. Each task ends with its tests passing, recorded in a ledger `dev/specs/adjacency-graph-ledger.md`, kept like `equation-palette-ledger.md`.
- Frontend files use CRLF. Edit with the Edit tool; never pass code containing backslashes through Git Bash heredocs or `-c`/`-e` strings. Write scripts with the Write tool and run the file.
- Don't edit `app/` while `dev\run.ps1 -SelfTest` runs: dev mode hot-reloads and aborts the run.

**Look and copy:**
- Half-pixel font sizes (13.5px, 15.5px…).
- Every Symbolic button and field has a tooltip; actions carry an example (an existing self-test enforces this).
- Sentence case and plain words. Microsoft-style errors are passed through `CalcError` messages.
- Colours come only from skin tokens (`tokens.fg/muted/accent/onAccent/bg/series`, or the CSS variables), and the drawing redraws on `skinchange`.

**Limits and names:**
- Limits: n ≤ 16 ("Graphs go up to 16 × 16"). Non-numeric entries: "The graph needs numbers: θ has no value", naming the first free symbol. Matrices with units: "The graph needs plain numbers (no units)" (the builder's call in the spec; decided here).
- Action ids, labels and titles:

| id | label | title |
|---|---|---|
| `graphview` | Graph view | Graph view |
| `power` | Aᵏ | Matrix power Aᵏ |
| `glaplacian` | Graph Laplacian | Graph Laplacian L = D − A |
| `nlaplacian` | Normalized Laplacian | Normalized Laplacian |
| `transition` | Transition | Transition matrix P = D⁻¹A |
| `tmul` | T·A | Transform T·A |
| `tsim` | T·A·T⁻¹ | Change of basis T·A·T⁻¹ |

- New option fields: `k` (label "k", default 2, for `power`) and `T` (label "T", a matrix, for `tmul` and `tsim`).
- New calculator functions: `glaplacian(A)`, `nlaplacian(A)`, `transition(A)`, `incidence(A)`, `dft(n)`, `hadamard(n)`, `jacobian(F, vars)`. Keep `laplacian` meaning the vector ∇².

**Deliberate deviation from the spec:** the By-connections and Clusters orders are computed in Python **with every view** (field `orders`), not by a separate request. Same SciPy call, no new op.

## Commands

```
dev\venv\Scripts\python.exe -X utf8 app\resources\python\calc_helper.py --selftest
dev\venv\Scripts\python.exe -X utf8 app\resources\python\graphmatrix.py        # its own selftest (__main__)
pwsh -File dev\run.ps1 -SelfTest        # then dev\ui-test-results.json (results[].pass/name/shown) and dev\last-run.log
```

List UI failures with a script written by the Write tool (e.g. `dev\scratch\fails.py`) that reads `dev/ui-test-results.json` and prints `name | shown` for each `pass == false`, plus the totals.

## Review Focus

1. **A 16 × 16 matrix typed or chained** is longer than the backend's 500-character `expr` limit (`main.js` `api.compute`), so it would fail as "Invalid input". Raise the limit for `op: 'symbolic'` `expr` and `T` to 8000. Pinned in Task 2 by a 16 × 16 run through the UI (Task 4).
2. **Chaining a symmetric start into a non-symmetric result** (Graph view → Transition on a path) must switch *every* stage to arrows, with no stage left undirected. Pinned in Task 4.
3. **A zero row** (isolated vertex, or a sink) in Transition / Normalized Laplacian must not divide by zero; the row stays 0. Pinned in Task 1.
4. **A singular T in T·A·T⁻¹** must give "The matrix is singular (determinant 0), so it has no inverse" (the existing wording), not a crash. Pinned in Task 2.
5. **Explain on a large power** (A⁸ of a dense 16 × 16) must not hang the page enumerating walks. Walk listing stops after 10 walks or 20 000 search steps, then shows only the count (the entry's value). Pinned in Task 5.

---

### Task 1: `graphmatrix.py` — graph-matrix functions

**Files:**
- Create: `app/resources/python/graphmatrix.py`
- Modify: `app/resources/python/mathparse.py` (`FUNCTIONS`, around line 65)
- Modify: `app/resources/python/calc_helper.py` (`selftest()` calls `graphmatrix.selftest()`)

**Interfaces:**
- Produces:
  - `glaplacian(A) -> Matrix`, `nlaplacian(A) -> Matrix`, `transition(A) -> Matrix`, `incidence(A) -> Matrix`, `dft(n) -> Matrix`, `hadamard(n) -> Matrix`, `jacobian(F, vars) -> Matrix`. All are SymPy matrices; errors are `mathparse.CalcError`.
  - `degrees(A) -> list` (row sums, used by Task 5's rule text via the view).
  - `selftest()`.
- `graphmatrix` imports `CalcError` from `mathparse`. `mathparse` must not import `graphmatrix` at module top, to avoid a cycle: register the functions with lambdas that import inside (`lambda m: __import__("graphmatrix").glaplacian(m)`).

- [ ] **Step 1: Write the failing selftest** in `graphmatrix.py` `selftest()`, using `mathparse.context({}).expr(...)` so the registered names are exercised:

```python
P = "[[0,1,0],[1,0,1],[0,1,0]]"  # path 1-2-3
assert show(ex(f"glaplacian({P})")) == "[[1, -1, 0], [-1, 2, -1], [0, -1, 1]]"
assert show(ex(f"nlaplacian({P})")) == "[[1, -sqrt(2)/2, 0], [-sqrt(2)/2, 1, -sqrt(2)/2], [0, -sqrt(2)/2, 1]]"
assert show(ex(f"transition({P})")) == "[[0, 1, 0], [1/2, 0, 1/2], [0, 1, 0]]"
assert show(ex("transition([[0,1],[0,0]])")) == "[[0, 1], [0, 0]]"          # sink row stays 0 (Review Focus 3)
assert show(ex("nlaplacian([[0,0],[0,0]])")) == "[[0, 0], [0, 0]]"          # isolated vertices: rows stay 0
assert show(ex(f"incidence({P})")) == "[[1, 0], [1, 1], [0, 1]]"             # undirected: edges (1,2), (2,3)
assert show(ex("incidence([[0,1],[0,0]])")) == "[[-1], [1]]"                # directed: −1 at the tail, +1 at the head
assert show(ex("dft(4)")) == "[[1, 1, 1, 1], [1, -i, -1, i], [1, -1, 1, -1], [1, i, -1, -i]]"
assert show(ex("hadamard(2)")) == "[[1, 1], [1, -1]]"
assert show(ex("jacobian([x^2 y, sin(x)], [x, y])")) == "[[2*x*y, x^2], [cos(x), 0]]"
for bad, msg in [("hadamard(3)", "hadamard(n) needs n = 1, 2, 4, 8, 16"),
                 ("glaplacian([[1,2,3]])", "Enter a square matrix, like [[0, 1], [1, 0]]"),
                 ("incidence([[1,0],[0,0]])", "incidence() doesn't take self-loops (diagonal entries)")]:
    try: ex(bad); raise AssertionError(bad)
    except CalcError as e: assert str(e) == msg, (bad, str(e))
```

Here `show` is `mathparse.show` (CalcPrinter text) and `ex = context({}).expr`.

- [ ] **Step 2: Run it** with `python graphmatrix.py`. Expected: FAIL (module or names missing).

- [ ] **Step 3: Implement** the functions:
  - D = diagonal of row sums.
  - `nlaplacian` = I − D^(−½) A D^(−½), with a zero degree leaving that row and column 0.
  - `incidence`: if A is symmetric, one column per i < j with a_ij ≠ 0 (1 at i and at j); otherwise one column per i ≠ j with a_ij ≠ 0 (−1 at i, +1 at j). Columns are in row-major order.
  - `dft(n)`: entries ω^(jk) with ω = e^(−2πi/n), simplified, unnormalised.
  - `hadamard(n)`: Sylvester construction.
  - `jacobian`: `sp.Matrix(F).jacobian(vars)`.

  Register the names in `FUNCTIONS`, which also makes them reserved.

- [ ] **Step 4: Run** `python graphmatrix.py`, then `calc_helper.py --selftest`. Expected: `graphmatrix selftest ok`, then `selftest ok`.

- [ ] **Step 5: Ledger line** "Task 1 complete (tests: …)".

---

### Task 2: Symbolic actions and the `view` payload

**Files:**
- Modify: `app/resources/python/symbolic.py`:
  - `TITLES`
  - the matrix branch (`if action in ("det", "inverse", …)`, about line 758)
  - `op_symbolic` (attach views)
  - `done()` keeps the result object in `out["_result"]`
- Modify: `app/resources/python/graphmatrix.py` (add `view`)
- Modify: `app/src/backend/main.js` (`api.compute`: `expr` and `T` limit 8000 for `op === 'symbolic'`; `k` ≤ 8 chars)

**Interfaces:**
- Consumes: Task 1 functions.
- Produces `graphmatrix.view(M, factors=None, rule=None) -> dict` or raises `CalcError` with the spec's reasons:

```
{ n, text: [[str]], re: [[float]], im: [[float]] | None, symmetric: bool, degrees: [str],
  orders: {connections: [int], clusters: [int]},             # 0-based vertex indices, a permutation
  factors: [{label: str, view-without-factors}] | None,       # products: [left, right]
  rule: "glaplacian" | "nlaplacian" | "transition" | "transpose" | None }
```

- The symbolic response, for actions in `MATRIX_GRAPH = ("graphview", "power", "glaplacian", "nlaplacian", "transition", "tmul", "tsim", "transpose", "inverse", "rref")` when the result is a square matrix:
  - `matrix`: the result's view.
  - `input`: the typed matrix's view. Present for every action except `graphview`, so the page can draw Stage 1 on a direct run.
  - When a view can't be made, `graph_note` carries the reason string instead.
- Requests: `power` reads `k` (integer 1…20, else "k must be a whole number from 1 to 20"). `tmul` and `tsim` read `T` (a matrix the same size as A, else "T must be a square matrix the same size as A").
- Factors (labels exact):
  - power: `[{label: "A^(k−1)"…}, {label: "A"}]`, with the label built from k (`"A²"`, `"A"`; k = 1 has no factors).
  - tmul: `["T", "A"]`.
  - tsim: `["T·A", "T⁻¹"]`.

- [ ] **Step 1: Failing tests** in `symbolic.py` `selftest()`:

```python
C = "[[0,1,0,0],[0,0,1,0],[0,0,0,1],[1,0,1,0]]"   # 1→2, 2→3, 3→4, 4→1, 4→3
a2 = r(action="power", expr=C, k="2")
assert a2["result_text"] == "[[0, 0, 1, 0], [0, 0, 0, 1], [1, 0, 1, 0], [0, 1, 0, 1]]"
assert a2["matrix"]["n"] == 4 and not a2["matrix"]["symmetric"] and [f["label"] for f in a2["matrix"]["factors"]] == ["A", "A"]
assert a2["input"]["text"][3] == ["1", "0", "1", "0"]
a3 = r(action="power", expr=C, k="3")
assert a3["matrix"]["text"][3][2] == "2" and [f["label"] for f in a3["matrix"]["factors"]] == ["A²", "A"]
g = r(action="graphview", expr="[[0,1,0],[1,0,1],[0,1,0]]")
assert g["result_text"] == "[[0, 1, 0], [1, 0, 1], [0, 1, 0]]" and g["matrix"]["symmetric"] and "input" not in g
assert g["matrix"]["degrees"] == ["1", "2", "1"]
assert r(action="glaplacian", expr="[[0,1,0],[1,0,1],[0,1,0]]")["matrix"]["rule"] == "glaplacian"
assert r(action="tmul", expr="[[0,1],[1,0]]", T="[[1,1],[0,1]]")["result_text"] == "[[1, 1], [1, 0]]"
ts = r(action="tsim", expr="[[0,1],[1,0]]", T="[[1,1],[0,1]]")
assert ts["result_text"] == "[[1, 0], [1, -1]]" and [f["label"] for f in ts["matrix"]["factors"]] == ["T·A", "T⁻¹"]
blocks = r(action="graphview", expr="[[0,0,1,0],[0,0,0,1],[1,0,0,0],[0,1,0,0]]")["matrix"]["orders"]["clusters"]
assert abs(blocks.index(0) - blocks.index(2)) == 1 and abs(blocks.index(1) - blocks.index(3)) == 1
assert r(action="graphview", expr="[[0, θ], [1, 0]]")["graph_note"] == "The graph needs numbers: θ has no value"
assert r(action="graphview", expr=str([[0] * 17] * 17))["graph_note"] == "Graphs go up to 16 × 16"
assert r(action="graphview", expr="[[0, 2 m], [1 m, 0]]")["graph_note"] == "The graph needs plain numbers (no units)"
assert "matrix" not in r(action="simplify", expr="[[0,1],[1,0]]")                     # only matrix-group actions
dft = r(action="graphview", expr="dft(4)")["matrix"]
assert dft["im"][1][1] == -1.0 and dft["text"][1][1] == "-i"                          # complex: numbers kept
for kw, msg in [(dict(action="tsim", expr="[[0,1],[1,0]]", T="[[1,1],[1,1]]"), "The matrix is singular (determinant 0), so it has no inverse"),
                (dict(action="power", expr=C, k="0"), "k must be a whole number from 1 to 20"),
                (dict(action="tmul", expr=C, T="[[1,0],[0,1]]"), "T must be a square matrix the same size as A")]:
    try: r(**kw); raise AssertionError(kw)
    except CalcError as e: assert str(e) == msg, (kw, str(e))
```

- [ ] **Step 2: Run.** Expected: FAIL (unknown action).

- [ ] **Step 3: Implement.**
  - Each action adds one step explaining it ("Aᵏ = A·A·…", "L = D − A with D = diag(1, 2, 1)", …), using `L()` LaTeX like the other matrix steps.
  - `view()` uses `mathparse.show` for `text`.
  - Orders: `connections` sorts vertices by the sum of in-degree and out-degree, descending, with ties kept in index order. `clusters` uses `reverse_cuthill_mckee(csr_matrix(pattern | patternᵀ), symmetric_mode=True)`.
  - Raise the backend limit: `expr` and `T` ≤ 8000 when `op === 'symbolic'`, else 500 as now; add `T` to the validated keys.

- [ ] **Step 4: Run** `calc_helper.py --selftest`. Expected: `selftest ok`.

- [ ] **Step 5: Ledger line.**

---

### Task 3: `matrixgraph.js` — draw a stage

**Files:**
- Create: `app/src/frontend/matrixgraph.js`. It loads after `symbolic.js`'s dependencies and before `symbolic.js`: `… programmer.js → matrixgraph.js → symbolic.js …` in `index.html`.
- Modify: `app/src/frontend/style.css` (a `.mg-*` block next to the `.sy-*` rules)
- Test: `app/src/frontend/selftest.js` (Symbolic block)

**Interfaces:**
- Consumes the view from Task 2.
- Produces a global `MatrixGraph` with:
  - `MatrixGraph.stage(view, { order, directed, prev, tokens }) -> HTMLElement`. The result is a `.mg-stage` containing `svg.mg-diagram` and `svg.mg-grid`.
    - `order`: a permutation of 0…n−1 giving circle and grid positions.
    - `directed`: a boolean.
    - `prev`: the previous stage's view or null, for change colours.
  - `MatrixGraph.positions(n, order) -> [[x, y]]`: vertex `order[p]` sits at angle −90° + p·360°/n, radius 100, centre (160, 140).
  - DOM conventions the tests read:
    - Edges: `path.mg-edge[data-i][data-j][data-kind="base|new|gone|changed"]`.
    - Vertices: `g.mg-v[data-v]` with a `circle`.
    - Grid cells: `rect.mg-cell[data-i][data-j]`.
    - Grid headers: `text.mg-head[data-v]`, draggable.
    - Arrowheads via `marker-end`. Undirected edges have no `marker-end`.

- [ ] **Step 1: Failing UI tests**, built straight from views returned by `compute({op: 'symbolic', action: 'power', expr: C, k: '2'})`:

```js
const v2 = await compute({ op: 'symbolic', action: 'power', expr: C, k: '2' });
const st = MatrixGraph.stage(v2.matrix, { order: [0, 1, 2, 3], directed: true, prev: v2.input, tokens });
document.body.append(st);
const kinds = (k) => st.querySelectorAll(`.mg-edge[data-kind="${k}"]`).length;
check('stage draws the result diagram and grid', st.querySelectorAll('.mg-v').length === 4 && st.querySelectorAll('.mg-cell').length === 16);
check('change colours: A → A² has 6 new, 5 gone, 0 changed edges', kinds('new') === 6 && kinds('gone') === 5 && kinds('changed') === 0,
  `${kinds('new')}/${kinds('gone')}/${kinds('changed')}`);
check('loops for diagonal entries with a smaller arrowhead', st.querySelectorAll('.mg-edge[data-i="2"][data-j="2"]').length === 1
  && /loop/.test(st.querySelector('.mg-edge[data-i="2"][data-j="2"]').getAttribute('marker-end')));
const sym = MatrixGraph.stage((await compute({ op: 'symbolic', action: 'graphview', expr: '[[0,1,0],[1,0,1],[0,1,0]]' })).matrix, { order: [0, 1, 2], directed: false, prev: null, tokens });
check('undirected: one line per pair, no arrowheads', sym.querySelectorAll('.mg-edge').length === 2 && ![...sym.querySelectorAll('.mg-edge')].some((p) => p.hasAttribute('marker-end')));
check('positions follow the order', JSON.stringify(MatrixGraph.positions(4, [2, 0, 1, 3])[2].map(Math.round)) === JSON.stringify([160, 40]));
st.remove();
```

`positions(n, order)` returns positions indexed by vertex, so vertex 2, first in the order, is at the top (160, 40).

- [ ] **Step 2: Run the UI self-test.** Expected: FAIL (`MatrixGraph` undefined).

- [ ] **Step 3: Implement**, porting the prototype's geometry exactly:
  - vertex radius 14
  - a bend of 18 when both a_ij and a_ji are non-zero
  - edge arrowheads end at r + 2 (marker size 7)
  - loops: arc radius 15, crossings at rv = r + 3, centre at rv + 0.75·15, the arc stopping 10/15 rad short and finished with a straight piece, marker size 5.5 with id suffix `loop`
  - labels with a halo for values ≠ 1, dashed for negatives

  Further rules:
  - Kinds compare ordered entries of `prev` and the current view, per the spec.
  - Grid shading: alpha = |value| / max |value|, the accent colour for positive, `series[1]` for negative, complex by magnitude. A cell's outline uses the change colour. Each cell has a `title` with its `text`.
  - Hovering a vertex dims the edges not touching it (CSS class `mg-dim` on the svg plus `mg-hl` on the edges).

- [ ] **Step 4: Run the UI self-test.** Expected: the new checks pass and nothing else regresses.

- [ ] **Step 5: Ledger line.**

---

### Task 4: Stages in Symbolic — actions, chain, Apply to result, Order

**Files:**
- Modify: `app/src/frontend/symbolic.js`:
  - `ACTIONS`: the seven new entries after `eigen`, with titles that include an example.
  - `OPTS`: `power: ['k']`, `tmul: ['T']`, `tsim: ['T']`.
  - `FIELDS`: `k` and `T`.
  - `render`, `run`.
- Modify: `app/src/frontend/style.css`
- Test: `app/src/frontend/selftest.js`

**Interfaces:**
- Consumes Task 3 (`MatrixGraph.stage`, `positions`) and Task 2 (`matrix`, `input`, `graph_note`).
- Produces the Symbolic state, exposed for tests as `Symbolic.chain`, a getter returning `{ stages: [{ view, label, action }], order: [int], directed: bool }`.
- Produces `Symbolic.apply(stageIndex, action, opts) -> Promise`, which runs `action` on that stage's matrix text, replaces the later stages and appends the result.
- Stage labels: "Stage 1 · A", then "Stage N · " + the short name: A², A³ (from k), Transpose → Aᵀ, Inverse → A⁻¹, RREF → rref(A), glaplacian → L, nlaplacian → 𝓛, transition → P, tmul → T·A, tsim → T·A·T⁻¹.

- [ ] **Step 1: Failing UI tests** (in the Symbolic block, using `solve(action, expr, opts)`):

```js
await solve('graphview', C);
check('Graph view makes one stage with a diagram and a grid', SY.chain.stages.length === 1 && sys.querySelectorAll('.mg-stage').length === 1);
await solve('power', C, { k: '2' });
check('a transform run directly makes two stages (input + result)', SY.chain.stages.map((s) => s.label).join(' | ') === 'Stage 1 · A | Stage 2 · A²');
const pos = () => [...sys.querySelectorAll('.mg-stage')].map((s) => [...s.querySelectorAll('.mg-v circle')].map((c) => c.getAttribute('cx') + ',' + c.getAttribute('cy')).join(' '));
await SY.apply(1, 'glaplacian');
check('Apply to result chains a third stage; vertices stay put', SY.chain.stages.length === 3 && new Set(pos()).size === 1, pos().join(' / '));
await SY.apply(0, 'transpose');
check('applying to an earlier stage replaces the later ones', SY.chain.stages.map((s) => s.label).join(' | ') === 'Stage 1 · A | Stage 2 · Aᵀ');
await solve('graphview', '[[0,1,0],[1,0,1],[0,1,0]]');
check('symmetric chain draws lines', !SY.chain.directed);
await SY.apply(0, 'transition');
check('a non-symmetric stage turns the whole chain into arrows', SY.chain.directed
  && [...sys.querySelectorAll('.mg-stage')].every((s) => [...s.querySelectorAll('.mg-edge')].every((p) => p.hasAttribute('marker-end'))));
await solve('graphview', '[[0,0,1,0],[0,0,0,1],[1,0,0,0],[0,1,0,0]]');
sys.querySelector('.mg-order').value = 'clusters'; sys.querySelector('.mg-order').dispatchEvent(new Event('change'));
const o = SY.chain.order;
check('Order: Clusters puts each block side by side', Math.abs(o.indexOf(0) - o.indexOf(2)) === 1 && Math.abs(o.indexOf(1) - o.indexOf(3)) === 1, o.join());
check('tmul with a typed T', (await solve('tmul', '[[0,1],[1,0]]', { T: '[[1,1],[0,1]]' })) === '[[1, 1], [1, 0]]');
check('letters: the card says the graph needs numbers', (await solve('graphview', '[[0, θ], [1, 0]]')) && /needs numbers: θ/.test(sys.querySelector('.sy-graphnote')?.textContent));
const big = JSON.stringify([...Array(16)].map((_, i) => [...Array(16)].map((_, j) => +((i + 1) % 16 === j))));
await solve('graphview', big);
check('a 16 × 16 matrix draws (long input accepted)', sys.querySelectorAll('.mg-stage .mg-v').length === 16, sys.querySelector('.sy-card.error')?.textContent);
```

Also add a drag test. Dispatch `dragstart`/`drop` on `text.mg-head[data-v="3"]` onto the header at position 0, then check `SY.chain.order[0] === 3` and that every stage's vertex 3 sits at the top.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **Card:** for a response with `matrix`, the card shows the stages, each with the matrix (`mathSpan`), the stage element and a header with **Apply to result ▾**. The menu is a `<select>` of Aᵏ, Transpose, Graph Laplacian, Normalized Laplacian, Transition, T·A, T·A·T⁻¹, Inverse, RREF. Aᵏ asks for k and T·A / T·A·T⁻¹ ask for T, in an inline field on the card with an OK button.
  - **Directed flag:** `directed = stages.some((s) => !s.view.symmetric)`, recomputed on every change; redraw all stages when it flips.
  - **Order:** the `<select class="mg-order">` (Original / By connections / Clusters) takes its order from the stage whose card it's on and applies it to the chain. Header drag-and-drop uses HTML5 drag events on the grid headers.
  - **Redraw** on `skinchange`. A response with `graph_note` shows `.sy-graphnote` (muted, like `.sy-graphhint`).
  - **History** records each run as today.
  - **Tooltips:** every new control gets a `title`.

- [ ] **Step 4: Run.** Expected: all pass, including the existing "every Symbolic button and field has a tooltip".

- [ ] **Step 5: Ledger line.**

---

### Task 5: Explain an entry and ▶ Play

**Files:**
- Modify: `app/src/frontend/matrixgraph.js`: `explain(view, prevView, i, j) -> {html, walks: [[int]], cells: [[r, c]]}` and `walks(A, i, j, k, {max = 10, budget = 20000}) -> {list, complete}`.
- Modify: `app/src/frontend/symbolic.js`: a click on `.mg-cell` or on a matrix cell opens `.mg-explain` under that card. Add a `▶ Play` button and an `input[type=range].mg-scrub` on stages after the first.
- Test: `app/src/frontend/selftest.js`

**Interfaces:**
- Consumes `view.factors`, `view.rule`, `view.degrees` (Task 2) and `MatrixGraph.stage` (Task 3).
- Explain texts (exact formats; the tests pin them):
  - Product: `"(A³)₄₃ = row 4 · column 3 = 0·0 + 1·1 + 0·0 + 1·1 = 2"` (row 4 of the left factor A², column 3 of the right factor A). Subscripts use Unicode digits ₀–₉ (two-digit indices as two subscript digits). The product name comes from the stage label.
  - Walks line: `"Walks of length 3 from 4 to 3: 4 → 1 → 2 → 3, 4 → 3 → 4 → 3"`. When the search is cut short: `"…, and more (2 in all)"`, using the entry's value as the total.
  - glaplacian: diagonal `"L₂₂ = degree of vertex 2 = 2"`; off-diagonal with an edge `"L₂₃ = −1 because there is an edge 2 → 3"`; otherwise `"L₁₃ = 0: no edge 1 → 3"`.
  - transition: `"P₂₁ = a₂₁ / row sum = 1/2"`.
  - transpose: `"(Aᵀ)₃₁ = a₁₃ = 1"`.
  - nlaplacian: `"𝓛₁₂ = −a₁₂ / √(d₁·d₂) = −√2/2"`.
  - Other actions: `"(rref(A))₁₂ = 0 (no per-entry explanation for RREF)"`.
- Play: clicking ▶ animates from the previous stage over 1000 ms using CSS transitions on `opacity`, `stroke-dashoffset` and the label text. The slider drives the same state from 0 to 1. At the end, `data-played="1"` is set on the stage.

- [ ] **Step 1: Failing UI tests:**

```js
await solve('power', C, { k: '3' });
sys.querySelectorAll('.mg-stage')[1].querySelector('.mg-cell[data-i="3"][data-j="2"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
const ex = sys.querySelector('.mg-explain')?.textContent ?? '';
check('explain a product entry: the sum written out', ex.includes('(A³)₄₃ = row 4 · column 3'), ex);
check('… and the walks it counts', ex.includes('Walks of length 3 from 4 to 3: 4 → 1 → 2 → 3, 4 → 3 → 4 → 3'), ex);
check('… highlighted in the diagram', sys.querySelectorAll('.mg-stage .mg-edge.mg-hl').length > 0);
await solve('glaplacian', '[[0,1,0],[1,0,1],[0,1,0]]');
sys.querySelectorAll('.mg-stage')[1].querySelector('.mg-cell[data-i="1"][data-j="1"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
check('explain a Laplacian entry by its rule', sys.querySelector('.mg-explain')?.textContent.includes('L₂₂ = degree of vertex 2 = 2'), sys.querySelector('.mg-explain')?.textContent);
const dense = JSON.stringify([...Array(16)].map(() => Array(16).fill(1)));
const t0 = performance.now(), wk = MatrixGraph.walks(JSON.parse(dense), 0, 1, 8, {});
check('walk listing stops early on a huge count', !wk.complete && wk.list.length === 10 && performance.now() - t0 < 500, `${wk.list.length} ${performance.now() - t0}`);
const s2 = sys.querySelectorAll('.mg-stage')[1];
s2.querySelector('.mg-play').click();
check('▶ Play animates to the final state', await until(() => s2.dataset.played === '1', 3000));
```

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement** `walks` as a depth-first search over non-zero entries, counting steps against `budget`. `explain` picks the product text when `view.factors` is set, the rule text when `view.rule` is set, else the "no per-entry explanation" text. Cells involved are highlighted in the panel's factor mini-grids, which are drawn with `MatrixGraph.stage`'s grid code, factors from `view.factors`.

- [ ] **Step 4: Run.** Expected: all pass.

- [ ] **Step 5: Ledger line.**

---

### Task 6: User manual, docs, final run

**Files:**
- Modify: `app/src/frontend/manual.js`: two new Symbolic sub-entries after `sy-matrices`, `sy-graph` ("Graph a matrix") and `sy-mtransforms` ("Matrix transforms"). Example cards gain `opts: { k }` / `opts: { T }` where needed; the existing Try-it fills `sy-<opt>` fields.
- Modify: `CLAUDE.md`:
  - Symbolic bullet: the new actions and the Graph view.
  - Layout: `graphmatrix.py` and `matrixgraph.js`, plus the script order.
  - Architecture: a paragraph on the views, chain, explain and Play.
  - Testing: the check count.
- Test: the existing "all N manual examples give the stated result" check covers the examples.

**Interfaces:** consumes everything above.

- [ ] **Step 1: Write the entries.**
  - `sy-graph` is prose: the three views; row = from, column = to; arrows vs lines; loops; weights, dashed negatives; change colours; Order and drag; click to explain; ▶ Play; the 16 × 16 limit; the "needs numbers" note.
  - `sy-mtransforms`: one `<h3>` per transform in the user's order: Matrix exponentiation, Transpose, Graph Laplacian, Rotation matrix, Scaling matrix, Shear matrix, Discrete Fourier Transform matrix, Hadamard transform, Change of basis, Normalized Laplacian, Incidence matrix, Transition matrix, Jacobian matrix, Homography / projective transform.
  - Each entry has **Definition** (formula as math), **In plain English**, **Used for**, then **two example cards** with an `expect` that the real helper returns. Run each one through `r()` in Python, or through Symbolic, before writing its `expect`.
  - Rotation, scaling, shear, homography and change of basis are stand-alone (e.g. `[[cos(pi/2), -sin(pi/2)], [sin(pi/2), cos(pi/2)]] * [1, 0]` with action `simplify`, expect `[[0], [1]]`). Graph ones use the new actions or functions.
  - e^A is a manual example via an existing route, if SymPy's `exp` of a matrix works through the parser (check it); otherwise leave e^A out of the examples and mention it in prose only.
  - The manual already has a `examples` + `html` pattern per entry; follow `sy-matrices`/`sy-vector`.

- [ ] **Step 2: Run the UI self-test.** Expected: every manual example gives its stated result. Fix any `expect` that disagrees **by checking the maths**, not by copying the output blindly.

- [ ] **Step 3: Full verification:**
  - `calc_helper.py --selftest`
  - `node dev\tests\latex2calc.test.mjs`
  - `node dev\tests\programmer.test.mjs`
  - `pwsh -File dev\run.ps1 -SelfTest`

  Expected: all pass, and `dev\last-run.log` has no `[web] ERROR`. If the user's app is closed, run `-Gallery`, or take one screenshot of a chain with `dev\snap.ps1`, and look at it. Loops and arrowheads must match the prototype.

- [ ] **Step 4: Update CLAUDE.md and the ledger** with the final counts.
