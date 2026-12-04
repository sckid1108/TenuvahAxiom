# Adjacency-matrix graphs in the Symbolic solver — design

Date: 2026-10-18. Status: draft for the user's approval.

## Intent

The user wants to see a square matrix as a network: treat it as an adjacency matrix, draw it as a vertex–edge diagram and as a coloured grid, and watch both change as transforms are applied one after another. It is a teaching tool first: the user asked "what shows the operations of the transforms in the most explicit manner? which is the best teaching tool for visualization?" The answer, agreed with the user, is that every result entry can be explained in terms of the inputs and of the graph.

The user's reasons for wanting the grid view as well as the diagram: clusters and communities show up as dense blocks when rows and columns are reordered; a grid stays readable when a diagram turns into a hairball; symmetry, bipartite structure, hubs and isolated vertices are easy to spot; colour can carry edge strength or type.

## Goals

1. **Graph view of any square numeric matrix in Symbolic**, up to 16 × 16 (user's limit), typed in as now (text `[[…]]` or the equation view's matrix).
2. **Transforms that show their result as a matrix, a graph and a grid**, both chosen from a list and with a user-typed matrix T (user: "both").
3. **Chaining**: every result can be the input of the next transform; the stages stay on screen to compare (user picked mockup A, "inside the Symbolic solver", over a new mode or a filmstrip).
4. **Teaching aids** (user: "yes" to all three):
   - change colours between stages (new, gone, changed edges),
   - explain an entry (click a result cell),
   - ▶ Play animation of the change.
5. **Grid reordering**: automatic orders and dragging (user: "yes" to both).
6. **A User manual page of common transforms** with, for each: a definition, a plain-English explanation, what it is used for, and a couple of examples (user's list, below). Rotation, scaling, shear and the like are **stand-alone examples** in the manual (user's choice), not operations on the adjacency matrix or its drawing.

## Non-goals

- **Loading a matrix from a file**: a future feature (user).
- Matrices larger than 16 × 16.
- Graph drawing outside Symbolic (Graphing mode is not involved; the Graph button from 2026-10-18 stays as it is and keeps refusing matrices).
- Force-directed / spring layouts. Vertices sit on a circle (see Layout); revisit only if the user asks.
- Graph algorithms beyond what the listed transforms need (shortest paths, colouring, flows…).

## Anti-goals (would make it a failure even if it works)

- **Vertices that move between stages.** The change colours and the explanation only work if a vertex stays where it was. Positions change only when the user reorders, and then for every stage at once.
- **Ugly diagram details** the user already corrected in the prototype: self-loops too small or too big, arrowheads that look bent or whose point is hidden under the vertex. See Drawing.
- **A new runtime dependency** for drawing. The app has no network and the user chose plain SVG over Plotly and Mermaid.
- Examples in the manual that don't run, or whose stated result is wrong (the self-test runs every manual example against its `expect`).

## Constraints

- Everything in CLAUDE.md applies: TinyJS 0.56.0, Windows only, no ports or network at runtime, all dev files under `dev/`, never `tinyjs update`, no ZIP rebuild unless the user asks, don't edit `app/` during a self-test run, tests must restore the user's data.
- Python worker (SymPy, NumPy, SciPy) does the maths; the frontend draws. Results print in calculator syntax (`CalcPrinter`) and render as math (`CalcLatex`), as every Symbolic result does today.
- Every Symbolic action, field and button has a tooltip (a self-test check enforces it); actions carry an example in the tooltip.
- Units: matrices with units keep working as they do; a matrix whose entries carry units shows its graph from the numbers in SI (builder may instead say "needs plain numbers"; see Left to the builder).

## What the user sees

### Where

In the **Symbolic solver** (user's choice A). New actions join the matrix group next to Det, Inverse, Transpose, Rank, RREF, Eigen:

| Action (button) | What it does | Extra field |
|---|---|---|
| **Graph view** | draws the typed matrix (Stage 1), no change to it | — |
| **Aᵏ** | matrix power | k (default 2) |
| **Graph Laplacian** | L = D − A (D = diagonal of out-degrees; for a weighted matrix, row sums) | — |
| **Normalized Laplacian** | I − D^(−½) A D^(−½) (isolated vertices: that row/column stays 0) | — |
| **Transition** | P = D⁻¹A (each row divided by its sum; zero rows stay zero), the random-walk matrix | — |
| **T·A** | left-multiply by a typed matrix T | T (matrix) |
| **T·A·T⁻¹** | change of basis / similarity with a typed T | T (matrix) |

The action is called **Graph view**, not "Graph", because every result card already has a Graph button that sends functions to Graphing (my call).

**Which results get the three views:** only the matrix-group actions: Graph view, the new transforms, and the existing Transpose, Inverse and RREF when the result is a square numeric matrix. Auto, Simplify, Expand and the rest show matrix results as today, so the manual's stand-alone rotation/scaling examples never draw adjacency graphs (my call). Det, Rank and Eigen show as today and end a chain.

**A transform run from the action bar** (e.g. Aᵏ with Go) creates **two stages**: Stage 1 = the typed matrix, Stage 2 = the result, so the change colours, Explain and Play work on a direct run too (and after Try it + Go). Graph view alone creates Stage 1 only (my call).

The new graph-specific operations are also **functions** usable in every mode and in typed input, so the manual's examples and Try it work: `glaplacian(A)`, `nlaplacian(A)`, `transition(A)`, `incidence(A)`, `dft(n)`, `hadamard(n)`, `jacobian([f, g], [x, y])`. Names are my call; `laplacian` is taken by the vector ∇² and must not change meaning.

### The result card

Each card is one **stage** and shows, side by side (stacking on narrow windows):

1. the **matrix** (rendered math, as today),
2. the **vertex–edge diagram**,
3. the **coloured grid**.

Header: "Stage 2 · A²" (the transform's short name, with its parameter: "A³", "T·A"). Steps (when Show steps is on) work as for other actions.

**Apply to result ▾** on each card opens the list of transforms (the actions above, plus Transpose, Inverse, RREF); the chosen one runs on **that card's matrix** and adds a new card **below the last card**. If the card isn't the last one, the stages after it are replaced (a chain is a straight line, not a tree; my call). Pressing Go with a new matrix starts over at Stage 1. T·A and T·A·T⁻¹ from the menu ask for T in a small inline field on the card.

Stages live only on screen: history records each run as it does today, and recalling a history entry runs that one action on its input (no stage chain is restored; my call).

### Drawing (vertex–edge diagram)

Plain SVG drawn by our own code (user's choice; the prototype is `dev/.superpowers/brainstorm/15225-1792348459/content/diagram-style.html` — its geometry is the reference).

- **Vertices**: numbered 1…n, filled with the skin's accent colour, number in `onAccent`, a ring in the background colour so edges seem to pass under them. Placed **on a circle**, vertex 1 at the top, clockwise. Fixed for every stage of a chain.
- **Edges**: an entry a_ij ≠ 0 is an edge i → j (row = from, column = to; the manual says so). If both a_ij and a_ji are non-zero, the two directions are **two gently curved arrows** (bend 18 units at r = 100 in the prototype). **Undirected style** (plain lines, no arrowheads, one per pair) is used only when **every stage of the chain** is symmetric; as soon as one stage isn't, the whole chain is drawn directed, so the style never flips between stages (my call). A new non-symmetric stage redraws the earlier ones directed.
- **Change colours compare ordered entries** (i, j): same value = normal, different = changed (amber), 0 → non-zero = new, non-zero → 0 = gone. In directed style each arrow is one entry; in undirected style a line is the pair.
- **Arrowheads** end 2–3 px outside the vertex disc so the point is visible.
- **Self-loops** (diagonal entries): a circular arc outside the vertex, pointing away from the circle's centre, with the radius and arrowhead size the user settled on: arc radius 15 at vertex radius 14, the crossings taken 3 px outside the vertex (rv = r + 3, centre at rv + 0.75·rl), a smaller arrowhead (marker 5.5 vs 7), and the arc stopping one arrowhead short with a straight piece to the end so the head is centred on the line. Undirected (symmetric) loops have no arrowhead.
- **Weights**: entries other than 1 are labelled near the edge's middle (bold, with a halo in the background colour). Negative entries are drawn **dashed**. Fractions show as fractions (`1/2`), long values shortened (3 significant digits) with the exact value in the tooltip. Complex entries (DFT) show the number; edge thickness and grid shade use |a_ij|.
- **Colours** come from the skin tokens (`fg`, `muted`, `accent`, `onAccent`, `bg`, `series`), so all six skins × dark/light work, and redraw on a skin change.
- Hovering a vertex highlights its edges and dims the rest; hovering an edge shows "i → j: weight".

### Grid

An n × n SVG grid beside the diagram, row and column headers 1…n (in the current order).

- **Shading**: zero = empty; positive = the accent colour, darker for larger |value| (scaled to the largest |value| in that stage); negative = a second colour (`series[1]` or similar); complex by |value|. Each cell's tooltip gives the exact value.
- **Order ▾** menu: *Original*, *By connections* (total degree, most-connected first), *Clusters* (SciPy `reverse_cuthill_mckee` on the symmetrised pattern, which pulls connected groups into blocks along the diagonal).
- **Drag** a row or column header to move that vertex by hand.
- **One order for the whole chain**: changing the order (menu or drag) applies to every stage's grid and **also re-places the vertices around the circle in that order**, so clusters sit together in the diagram too. It is the only thing that moves vertices. Vertex numbers never change (vertex 3 is still "3", just elsewhere).

### Teaching aids

1. **Change colours** (every stage after the first, compared with the stage above): new edge = green, edge gone = red dashed and faded (still drawn, so you see what disappeared), weight changed = amber. A small legend under the diagram. Grid cells use the same three colours as an outline.
2. **Explain an entry**: clicking a cell of a result's grid (or of its matrix) shows a short panel under the card:
   - **Products** (Aᵏ, T·A, T·A·T⁻¹): the explain panel itself shows **the two factors** as small grids (for Aᵏ: A^(k−1) and A; for T·A: T and A; for T·A·T⁻¹: (T·A) and T⁻¹, i.e. the last multiplication, with a line "where T·A = …" — no 256-term double sums; my call), with the row of the left factor and the column of the right factor highlighted, the sum is written out ("(A²)₁₃ = 0·0 + 1·1 + 0·0 + 0·1 = 1") and, for powers of an adjacency matrix, **the walks it counts** light up in the diagram one after another ("1 → 2 → 3"; list up to 10 walks, then "and 4 more").
   - **Rules** (Graph Laplacian, Normalized Laplacian, Transition, Transpose): the rule that made the entry, with the numbers ("L₂₂ = degree of vertex 2 = 3", "L₂₄ = −1 because there is an edge 2 → 4", "P₁₃ = a₁₃ / row sum = 1/2", "(Aᵀ)₃₁ = a₁₃"), and the vertices/edges involved highlighted.
   - Other actions (RREF, Inverse): the entry's value only ("explanation not available for RREF"), since their entries have no short per-entry story.
3. **▶ Play** on every stage after the first: animates from the previous stage to this one in about a second (gone edges fade out, new ones grow in, changed weights count up), with a slider to scrub. CSS/SVG transitions; no library.

### User manual: "Matrix transforms"

A new sub-entry of the Symbolic solver section, "Matrix transforms" (plus a short "Graph a matrix" entry explaining the views, the row = from rule, Order, explain and Play). One entry per transform, in the user's list and order:

Matrix exponentiation (Aᵏ, and e^A), Transpose, Graph Laplacian, Rotation matrix, Scaling matrix, Shear matrix, Discrete Fourier Transform matrix, Hadamard transform, Change of basis, Normalized Laplacian, Incidence matrix, Transition matrix, Jacobian matrix, Homography / projective transform.

Each entry has: **Definition** (one line, with the formula as math), **In plain English**, **Used for**, and **two examples** as example cards (Copy, Try it — fills the Symbolic action and input, never runs; every example has an `expect` that the self-test checks). Examples for the graph transforms use small adjacency matrices; rotation, scaling, shear, homography and change of basis are stand-alone (e.g. rotate [1, 0] by 90°: `[[cos(pi/2), -sin(pi/2)], [sin(pi/2), cos(pi/2)]] * [1, 0]` = `[[0], [1]]`). Wording is the builder's, in the manual's existing tone (short, plain, Microsoft-Calculator-style).

## Data between Python and the page

The symbolic response for a matrix result gains a `matrix` field when the result is a square matrix of numbers, n ≤ 16:

```
matrix: { n, values: [[number | {re, im} | {num, den}]…], text: [["1/2"…]…], symmetric: bool,
          op: {action, k?, T?}, inputs: [[[…]] …] }   // inputs = the factor matrices, numeric, for "explain"
```

Exact shape is the builder's call; what matters: the page gets exact display strings and numbers for drawing, knows the operation, and has the input matrices it needs to explain a product without another round trip. Non-numeric or too-large results omit `matrix` and the card says why under the answer ("The graph needs numbers: θ has no value", "Graphs go up to 16 × 16"), in the same muted style as the Graph hint.

Reordering (Clusters) is computed in Python (SciPy) via a small request; the page keeps the chain's order.

## Testing (what has to be proven)

Python selftests: each new action and function on small matrices (values exact), `matrix` present only for square numeric ≤ 16 results, the "needs numbers" and "16 × 16" reasons, Clusters order on a matrix with two obvious blocks.

UI self-test:
- Graph action draws n vertices and the right number of edges/loops/arrowheads; symmetric → no arrowheads.
- Chain: Graph → A² → Laplacian gives three stages, vertices at the same coordinates in each.
- Change colours: an edge that appears is green, one that disappears is red dashed.
- Explain: clicking (A²)₁₃ shows the written-out sum and highlights the walk.
- Order ▾ Clusters reorders the grid and moves the vertices for every stage; drag moves one vertex.
- Play exists and ends in the final state.
- T·A with a typed T.
- Non-numeric matrix shows the "needs numbers" note; 17 × 17 shows the size note.
- Every new button and field has a tooltip; every manual example gives its stated result.

## Left to the builder

- Code structure (a `matrixgraph.js` module or inside `symbolic.js`), SVG details beyond those fixed above, CSS.
- Exact `matrix` payload shape and the reorder request's shape.
- Units in matrices: draw from SI numbers or refuse with a note.
- Manual wording and the exact examples (two per entry, all true).
- How the inline T field on a card looks.
- Whether e^A (matrix exponential) is an action or only a manual example via an existing function.

## Calls I made (not discussed with the user)

- The action is "Graph view" (the results' existing Graph button keeps its name).
- Only matrix-group actions get the three views; Auto/Simplify on matrices don't.
- A transform run directly makes two stages (input + result).
- Undirected drawing only while every stage is symmetric; change colours compare ordered entries.
- Explain shows the last multiplication's two factors inside the panel (T·A·T⁻¹ as (T·A)·T⁻¹).
- Vertices on a circle only; no spring layout.
- Row = from, column = to.
- Symmetric matrix = undirected drawing (lines, no arrowheads).
- A chain is a straight line: applying a transform to an earlier card replaces the later stages.
- History records single runs; it doesn't restore chains.
- Function names: `glaplacian`, `nlaplacian`, `transition`, `incidence`, `dft`, `hadamard`, `jacobian`.
- Matrices with letters get their normal result plus a "needs numbers" note instead of a graph.
- Complex entries labelled with the number, shaded by magnitude.
- Explain covers products and rule-based transforms; RREF and Inverse show the value only.
