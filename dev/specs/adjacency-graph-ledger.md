# SDD ledger — plan: dev/specs/2026-10-18-adjacency-graph-plan.md

Spec: dev/specs/2026-10-18-adjacency-graph-design.md

Setup: Ruling: no git repository (as for the equation palette) — no worktree, commits or sdd scripts; this ledger is kept by hand and each task's "commit" is its passing test run — cost if wrong: no per-task rollback point.

Pre-flight:
- Task 1 → Task 2: graphmatrix functions + CalcError → view() and actions consume them. Clean.
- Task 2 → Task 3: view {n, text, re, im, symmetric, degrees, orders, factors, rule} → MatrixGraph.stage reads text/re/im/symmetric. Clean.
- Task 2 → Task 4: response matrix / input / graph_note → stage cards. Clean.
- Task 3 → Task 4: MatrixGraph.stage(view, {order, directed, prev, tokens}), positions(n, order). Clean.
- Task 2/3 → Task 5: factors labels ("A²","A" / "T","A" / "T·A","T⁻¹"), rule, degrees → explain(). Clean.
Task 1: complete (tests: graphmatrix.py → graphmatrix selftest ok, RED AssertionError first; calc_helper.py --selftest → selftest ok)
Task 2: Ruling: the plan's test said A² of the example is not symmetric; it is (1↔3, 2↔4, loops at 3 and 4) — test now asserts A² symmetric and the input not — cost if wrong: none (maths checked).
Task 2: Ruling: mathparse's ALLOWED whitelist capped any input at 500 chars (a 14 × 14 matrix fails) — raised to 8000 in Python as well as the backend (other ops stay 500 in the backend) — cost if wrong: a longer expression reaches parse_expr in other modes only through Symbolic.
Task 2: complete (tests: symbolic selftest → ok, RED "Unknown action" first; calc_helper.py --selftest → selftest ok)
Task 3: Ruling: change colours use CSS variables (--ok added next to --err/--warn, light + dark) instead of fixed hex — follows every skin/theme with no redraw — cost if wrong: none.
Task 3: note: one run had 2 unrelated Graphing-editor size checks fail (700x500); the rerun passed 399/399 — flaky window timing, not this change.
Task 3: complete (tests: dev\run.ps1 -SelfTest → 399/399, RED "MatrixGraph is not defined" first)
Task 4: Ruling: header drag uses pointerdown/pointerup instead of HTML5 dragstart/drop (SVG text can't be draggable) — test dispatches pointer events — cost if wrong: none for mouse; touch drag untested.
Task 4: Ruling: symbolic responses with a stage input also carry input_latex/input_text (Stage 1's matrix as math and as text for chaining) — a small addition to Task 2's payload — cost if wrong: none.
Task 4: Ruling: a matrix-group result renders as stage cards only (each with its matrix, diagram, grid, Order, Apply ▾, Copy); the separate answer card and the Graph-to-Graphing button are not shown for them (that button always refuses matrices) — cost if wrong: one place less to Copy from (each stage has Copy).
Task 4: Ruling: a dragged order shows as "Your order (dragged)" in the Order menu — cost if wrong: none.
Task 4: complete (tests: dev\run.ps1 -SelfTest → 410/410, RED "reading 'stages'" first)
Task 5: complete (tests: dev\run.ps1 -SelfTest → 416/416, RED 4 explain checks + "walks is not a function" first)
Task 6: Ruling: the manual renders formulas as math via <span data-math> placeholders (mathSpan) and puts each transform's two examples under its heading via example `group` slots — small renderer additions the plan didn't name — cost if wrong: none.
Task 6: Ruling: the polar Jacobian example uses ρ, not r — user variables substitute into results (same as diff), and the self-test session has r = 1000 — cost if wrong: none.
Task 6: Ruling: diagram viewBox gets a margin above/below (0 -22 320 320): the top vertex's loop was clipped (seen in a visual preview built from the real code) — cost if wrong: none.
Task 6: Ruling: fixed a pre-existing self-test isolation flake (2 Graphing-editor checks failed in 2 of 6 runs when a mid-run page restart left editorSize/editorHelp in the store) by resetting them at the start of that block — test-only change — cost if wrong: none.
Task 6: complete (tests: calc_helper --selftest ok; latex2calc all passed; programmer all passed; dev\run.ps1 -SelfTest → 416/416 twice incl. all 120 manual examples; last-run.log 0 ERROR; visual preview of chains checked)
Final review: fresh reviewer (subagent, Opus): "With fixes" — 1 Critical, 6 Important, 12 Minor.
Final: Ruling: re-graded Minor "Functions manual page doesn't list the seven new functions" to Important — CLAUDE.md requires that page to stay complete — cost if wrong: one doc table.
Final: Ruling: re-graded Minor "inline opacity after Play overrides hover dim / explain highlights" to Important — a teaching aid stops working after Play — cost if wrong: none.
Final: Ruling: re-graded Minor "[[10^400,0],[0,1]] under Transpose/Inverse/RREF fails 'Unencodable result'" to Important — a regression of existing actions — cost if wrong: none.
Final: Ruling: re-graded Minor "complex edge labels drop the imaginary part (dft(8) shows 0.707)" to Important — the label states a wrong number — cost if wrong: none.
Final: fixed equation view spelling the new functions letter by letter — latex2calc round trips (7) RED→GREEN, node all passed
Final: fixed explain "No walk" when walks exist (reachability pruning) — "walk search prunes dead ends" RED→GREEN
Final: fixed "and more (21/125 in all)" for weighted factors — "weighted walks: no in-all count" RED→GREEN ("0/1 walks still give the total" characterization)
Final: fixed Laplacian diagonal with a loop and transition zero-row texts — 2 checks RED→GREEN
Final: fixed chaining past 8000 characters saying only "Invalid input" — "chaining a matrix too long to send says why" RED→GREEN
Final: fixed huge results bloating history.json / breaking Excel export — Symbolic history stores results over 2000 chars shortened, value null — "a long result is stored short in history" RED→GREEN
Final: fixed the Functions page — "lists the graph-matrix functions" RED→GREEN
Final: fixed Play/scrub leaving inline opacity — "after Play no inline opacity is left" RED→GREEN
Final: fixed non-finite entries — graph_note "The graph needs numbers that fit in 64 bits" — symbolic selftest RED→GREEN
Final: fixed complex labels — "complex edge labels keep the imaginary part" RED→GREEN
Final: suites after the fix pass: UI 426/426, Python selftest ok, latex2calc all passed (180), programmer all passed, last-run.log 0 ERROR.
Final: Ruling: not fixed — reserved names: a saved variable named dft/transition/incidence/jacobian/… now fails every calculation with "'dft' is a reserved name" — the same happens whenever any function is added; such a variable is unlikely and can be deleted in the Variables tab — cost if wrong: an upgraded user with such a variable must rename it.
Final: Ruling: ▶ Play fades edges in/out and dims changed ones rather than "growing" new edges and counting weights up (spec) — same information, simpler; noted for the user — cost if wrong: a less vivid animation.
Final: Ruling: clicking a cell of the rendered matrix (MathLive static markup, no per-cell elements) doesn't explain; the grid cell does — cost if wrong: one click target fewer.
Final: Declined-to-judge rulings: spring layouts (spec non-goal — stands); 30 s timeout on symbolic A²⁰ (existing class, Stop exists — stands); keyboard access to grid cells/drag (app has no such pattern for SVG — stands, deferred); touch drag (ledger ruling — stands); nlaplacian with negative row sums (meaningless graph — stands); geometry vs prototype (checked visually in a preview built from the real code — fine); UI cost of huge results (Apply has the 8000-char guard; history now capped — stands); graph_note under Inverse/Transpose/RREF of letter matrices (spec asks — stands).
Final: minor (deferred): Apply to result shows no Working…/Stop and doesn't disable the menu during a run
Final: minor (deferred): history recall of T·A/T·A·T⁻¹/Aᵏ loses T and k (entries don't store options)
Final: minor (deferred): two-digit subscripts are ambiguous ((A⁸)₁₁₆ — use a comma for n ≥ 10)
Final: minor (deferred): stage labels assume A (a power chained onto L reads "A²")
Final: minor (deferred): drag state isn't cleared when the pointer is released outside the stages
Final: minor (deferred): dft(2.5) silently becomes dft(2)
Final: minor (deferred): manual incidence note "directed B·Bᵀ is the Laplacian" double-counts reciprocal pairs
Deferred minors done (user: "Do this task here: Adjacency graphs: deferred minor fixes"):
- fixed Apply to result: Working… on the card, Stop (and Esc) offered, Apply menus locked while it runs — "Apply shows Working…" RED→GREEN
- fixed history recall losing T and k: Symbolic history entries now store the action's fields (opts) and recall restores them (older entries unchanged) — 2 checks RED→GREEN
- fixed ambiguous two-digit subscripts: a comma between indices from 10 vertices on — "(A²)₁,₁₁" RED→GREEN
- fixed stage labels assuming A: names build on the input stage (L², (L²)ᵀ, T·(A²)…) — RED→GREEN
- fixed a drag released outside the cards leaving a pending move — window pointerup/pointercancel clears it — RED→GREEN
- fixed dft(2.5) silently becoming dft(2): "dft(n) needs a whole number n from 1 to 16" — graphmatrix selftest RED→GREEN
- fixed the manual's directed incidence note (a reciprocal pair counts twice) — RED→GREEN
Suites: UI 434/434, Python selftest ok, latex2calc all passed, programmer all passed, last-run.log 0 ERROR.
