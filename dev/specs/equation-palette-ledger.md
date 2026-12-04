# SDD ledger — plan: dev/specs/2026-10-15-equation-palette-plan.md

Spec: dev/specs/2026-10-15-equation-palette-design.md

Setup: Ruling: no git repository (and none wanted) — no worktree, no commits, no task-start/task-done/review-package scripts; this ledger is kept by hand and each task's "commit" is its passing test run — cost if wrong: no per-task rollback point (files can still be compared against the plan).

Pre-flight:
- Task 2 → Task 3: Palette.create(host, mi, { key, onEnter, extraTabs }) / Button { label, title, text, latex, replace } — Task 3 consumes exactly these; press() honours `replace`. Clean.
- Task 2 → Task 3: MathInput.create option `symbols: false` — produced in Task 2 Step 4, consumed in Task 3 Step 5. Clean.
- Task 3 → Task 4: "More in the User manual" opens `graph-editor`, which Task 4 creates; between the two tasks the button would open the manual at its top. Clean (runtime only, not tested in Task 3).
Task 1: Ruling: the plan's round trips for diff() already passed before the change (diff stayed plain text in the equation view), so they could not be the RED test — added a "draws diff(...) as a derivative" check that failed first — cost if wrong: none (extra test).
Task 1: Ruling: ASCIIMath writes the denominator dx as \differentialD x, which latexToCalc can't read — calcLatex now rewrites \frac{d..}{\differentialD x..} to \frac{d..}{dx..} (plan didn't foresee it) — cost if wrong: an unusual d/dx rendering elsewhere (only fractions with d on top are touched).
Task 1: complete (tests: node dev/tests/latex2calc.test.mjs → all passed, RED 4 failures first)
Task 2: Ruling: added `grid-column: 1 / -1` to .pa-empty so the Constants note spans the grid (plan CSS omitted it) — cost if wrong: cosmetic.
Task 2: complete (tests: pwsh -File dev\run.ps1 -SelfTest → 347/347 (334 + 14 new − 1 replaced Ω check), RED: crash on missing .pa-tabs first; node latex2calc → all passed)
Task 3: complete (tests: pwsh -File dev\run.ps1 -SelfTest → 361/361 (347 + 14 new), RED: editor 520x410 + crash on missing #grEditorPalette first)
Task 4: Ruling: the plan said to splice the Ω sentence into the Scientific intro's list sentence; it reads better as its own sentence at the end of that paragraph — cost if wrong: wording only.
Task 4: complete (tests: pwsh -File dev\run.ps1 -SelfTest → 362/362 incl. all 92 manual examples, RED: missing graph-editor/shortcuts pages first)
Task 5: complete (Python selftest ok; node latex2calc all passed; node programmer all passed; UI 362/362; last-run.log 0 [web] ERROR; gallery 54/54 with the user's app closed — graph-editor.png and symbols-palette.png look as designed; noted: editor tabs wrap to a 2nd line at ~880 px editor width; history shows sum((n^2), n, 1, 10) as a ∑(…) call, pre-existing)
Final review: fresh reviewer (subagent, Opus): "With fixes" — 0 Critical, 3 Important, 8 Minor.
Final: Ruling: re-graded Minor #4 (manual pointed to a non-existent "Ω → Vectors" group, said every field has Ω) to Important — a user following the manual looks for something that isn't there — cost if wrong: one small doc fix done early.
Final: Ruling: re-graded Minor #5 ("More in the User manual" discarded the row being edited) to Important — losing work to a help link — cost if wrong: none (behaviour now keeps a complete row, cancels an incomplete one).
Final: fixed funcArg swallowing \right/\le/\end into an unbracketed function — latex2calc "a function without brackets…" cases RED→GREEN (5 failed first), node 172/172
Final: fixed 123 keypad not fitting at the default size (empty error rows hidden, tighter tabs/buttons, compact keypad, help column folds itself below 760 px) — "the 123 keypad fits at the default size" RED→GREEN (Enter 71 px below the grid first), UI 367/367
Final: fixed window resize with the editor open (re-clamp on resize; programmatic sizes not remembered) — "shrinking the window with the editor open…" + "…not remembered as a user resize" RED→GREEN, UI 367/367
Final: fixed stale manual/CLAUDE.md text (Ω → Calculus, Ω only in Scientific/Symbolic, palette.js line in Layout) — "manual describes the palette as it is" RED→GREEN, UI 367/367
Final: fixed "More in the User manual" losing the edit — "keeps the row being edited" RED→GREEN, UI 367/367
Final: minor (deferred): Scientific's 123 tab doesn't mirror the keypad's after-= behaviour (Clear leaves the result line; digits append after =)
Final: minor (deferred): Constants tab labels: two "e" buttons (Euler, elementary charge) and raw underscores (k_B, N_A, g_n)
Final: minor (deferred): tooltip coverage — digits have no explanation beyond the digit; or, 3-row piecewise, units and Greek have no examples
Final: minor (deferred): editor status line can show the previous row kind until the request returns, isn't redrawn on a failed request, and chips/templates/how-to stay 2D after an automatic switch to 3D while editing
Final: minor (deferred): test gaps — focus test uses synthetic click (no pointerdown), tabs sampled not exhaustive in all three hosts, only the y = f(x) template's row kind is asserted, no palette-wide LaTeX round-trip test in Node
Final: minor (deferred): a template press writes an empty row before Done/Cancel (lost only if the app closes mid-edit)
Final: Ruling: kept this ledger instead of deleting the workspace — there is no git history to carry the record — cost if wrong: one small file under dev/specs.
Final: Ruling: user note mid-run — "use scikit-rf for Bode and Smith chart" recorded in CLAUDE.md's future-feature bullet — cost if wrong: none.
Deferred minors done (user: "do the left for later minor updates"):
- fixed Scientific 123 tab after = (palette hooks beforeInsert/act from calcmode) — 3 checks RED→GREEN
- fixed constant labels (qₑ; k_B etc. drawn with <sub>) — "constant labels are unique…" RED→GREEN
- fixed tooltips: digits/+/π descriptive; examples on every Conditions and Units button ("=" left Conditions: it is in Basics and 123, and an equation can't be evaluated) — "every palette button explains itself…" RED→GREEN; all palette examples verified against the helper
- fixed status line: stale until the request returns, failed request shown, chips/templates/examples follow a coordinate change while open — 4 checks RED→GREEN
- fixed template press blanking the row (mi.replaceWith, one input event) — "a half-filled template doesn't blank the row" RED→GREEN
- closed test gaps: pointerdown prevented on every palette button (characterization, passed first), every tab inserts in Scientific/Symbolic (Text + Equation) and the Graphing editor, every template's sample draws its promised kind (RED: no TEMPLATES export), Node palette-wide LaTeX round trip (characterization; lone ( and ) are tested as a pair)
Ruling: removed "=" from the Conditions tab — it can't carry an evaluated example and is already in Basics and 123 — cost if wrong: one button fewer in Conditions.
Suites: UI 381/381, Node latex2calc all passed, programmer all passed, Python selftest ok.
