# Equation palette and larger Graphing editor — design

Date: 2026-10-15 · Status: for review · Path: architectural (shared component across modes)

## Intent

The user finds the Graphing equation editor too small, with too few buttons and too little guidance on how to use it.
Goal: entering any graph row (and any Scientific/Symbolic expression) is possible by mouse alone, every button explains
itself with an example, and the editor tells you what you are building while you build it.

Success looks like:
- The Graphing editor is a large, resizable popup with the graph still visible and updating live behind it.
- One tabbed palette (with a "123" on-screen keypad) is used by every equation field: Graphing editor, Scientific, Symbolic.
- Graphing adds row templates per coordinate system, a live status line, and a foldable how-to panel with examples.
- Every palette button's example is checked by the self-test, like the manual examples.

## Decisions (interview, 2026-10-15)

| Topic | Decision |
|---|---|
| Editor size/placement | Large popup, about 70% of the window, placed low enough that the top of the graph shows; resizable from the corner; size remembered |
| Button groups | 123, Basics, Functions, Calculus, Conditions, Greek, Constants, Units (+ Templates in Graphing) |
| Guidance | Row templates, live status line, how-to panel with examples, tooltips with examples on every button |
| Scope | Shared palette everywhere (Graphing editor, Scientific, Symbolic) plus an on-screen keypad |
| Approach | B: our own data-driven palette; the keypad is its "123" tab (not MathLive's virtual keyboard) |
| Standard | Unchanged: text-only, no Ω (earlier decision) |

Rejected: MathLive's virtual keyboard as the keypad or as the whole palette (equation view only, MathLive styling, two
different button surfaces); a side drawer or a full-window editor for Graphing.

## Components

### `app/src/frontend/palette.js` (new)

One module, loaded after `mathinput.js` and before `calcmode.js`.

- `PALETTE`: data only. Tabs → buttons. A button is
  `{ label, title, text, latex, example?: { expr, expect } }` (text/latex use `#?` empty slots, as today) or an action
  `{ label, title, act: 'left' | 'right' | 'back' | 'clear' | 'enter' }` (123 tab only).
- `Palette.create(host, mi, { tabs, extraTabs, onEnter })`: builds a tab strip and a button grid in `host`, inserting
  into the MathInput instance `mi` via `mi.insert(text, latex)` (already handles Text and Equation views, carets and
  `#?`). Buttons `preventDefault` on pointerdown so focus and caret stay in the field (as the keypads do).
- `extraTabs`: a Graphing-only Templates tab, supplied by graphing.js (its content depends on the coordinate system).
- Last used tab stored per host in `tiny.store` key `paletteTab` (`{graphing, scientific, symbolic}`).
- Keypad actions: `left`/`right` move the caret (text view: selection; equation view: MathLive `moveToPreviousChar` /
  `moveToNextChar`), `back` deletes backward, `clear` empties the field, `enter` calls the host's `onEnter` (Graphing:
  Done; Scientific: =; Symbolic: Run).

### Graphing editor (`index.html` #grEditor, `graphing.js`, `style.css`)

- Size: `width: min(70vw, 1100px)`, `height: min(70vh, 720px)`, CSS `resize: both` on the dialog with `overflow: auto`,
  min 560×420. Positioned with its top at about 20% of the window so the top of the graph stays visible. The last size is
  stored in `tiny.store` key `editorSize` and applied on open.
- Layout (grid): title; equation field (larger font); variable chips (kept); left column = palette (tabs incl. Templates);
  right column = how-to panel (foldable, state stored as `editorHelp: true|false`); status line; Cancel / Done.
- Existing behaviour kept: live update of the row and graph while editing, Done keeps, Cancel/Esc restores, half-typed
  input (empty boxes) doesn't update the row.

### Scientific and Symbolic

- The Ω button opens the same palette docked below the field (a panel in the layout, not a floating popup); clicking Ω
  again or Esc closes it. Today's floating Ω popup (mathinput.js `SYMBOLS`) is removed; its contents move into
  `PALETTE` (Greek, operators, calculus, relations, vectors).
- Keypads and structures rows are unchanged.

## Content

### Tabs

- **123**: 7 8 9 / 4 5 6 / 1 2 3 / 0 . ; + − × ÷ ^ ( ) = ; ← → ⌫ Clear Enter.
- **Basics**: fraction, power, subscript, √, ⁿ√, |x|, ( ), ⌊x⌋, ⌈x⌉, x!, %.
- **Functions**: sin cos tan cot sec csc, asin acos atan, sinh cosh tanh, exp ln log logₙ log2, sign, min, max, gcd, lcm,
  mod, Γ, binomial, erf, re, im, arg, conj.
- **Calculus**: Σ, Π, ∫ (definite and indefinite), d/dx, dⁿ/dxⁿ, lim, ∞; ∇, ∇·, ∇×, ∇², dot, cross, [P,Q,R].
- **Conditions**: piecewise with 2 and 3 rows, < ≤ > ≥ =, interval a ≤ x < b, and, or.
- **Greek**: α…ω, Γ…Ω.
- **Constants**: π e i ∞; CODATA constants with units: c, g_n, h, ħ, e, k_B, N_A, ε₀, μ₀, G (values from the `constants`
  op, inserted as `value unit` like Constants → Use).
- **Units**: prefixes k M G m µ n p; units m s g A V W J N C F H Ω Hz Pa K mol rad °; `to`.
- **Templates** (Graphing only), by coordinate system:
  - 2D rectangular: y = f(x), x = f(y), point (a, b), parametric (x(t), y(t)), implicit F = G, piecewise y = { … },
    with units y = 5 V sin(2π 50 Hz t)
  - polar: r = f(θ); complex: w = f(z)
  - 3D rectangular: z = f(x, y), 3D curve (x(t), y(t), z(t))
  - cylindrical: z = f(r, θ), r = f(θ, z); spherical: r = f(θ, φ)

Every button's tooltip: what it does, plus a one-line example with its result (e.g. "Σ — sum(1/n^2, n, 1, inf) = π²/6").

### Live status line (Graphing)

Uses the result of the graph request that already runs on every edit (no new Python): the row's `label` (kind),
`params` (letters that become sliders), `units`, or `error` — unit conflicts in amber (`UNIT_ERROR`), others in red.
While the field has empty boxes: "Fill in the empty boxes".

### How-to panel (Graphing)

- Typing tips: `/` fraction, `^` power, `_` subscript, `sqrt` → √, `theta`/`pi` → θ/π, Tab next box, arrows move, Enter = Done,
  Esc = Cancel.
- Three to five worked examples for the current coordinate system with a Use button (fills the field).
- "More in the User manual" link → `Shell.openManual('graphing')` (the new editor sub-entry).

## Error handling

- Palette inserts never run anything; malformed input keeps today's messages (row status, `latexToCalc` messages).
- Constants tab: if the `constants` op fails, the tab shows "Constants unavailable" and the rest still works.
- Stored sizes/tabs that are invalid (old data, a smaller screen) are clamped or ignored.

## Testing

- UI self-test steps: editor opens large and restores its stored size; each tab inserts correctly in Text and Equation
  views (sample buttons per tab) in Graphing, Scientific and Symbolic; mouse-only entry of `2x^2 + 1` on the 123 tab;
  Templates per coordinate system produce the right row kind; status line shows kind, sliders and an error; a how-to
  example's Use fills the field; Ω docks under the field and toggles.
- Every palette button with an `example` is evaluated and compared with `expect` (like the manual examples).
- Node converter test: new inserts (3-row piecewise, dⁿ/dxⁿ, interval) round-trip.

## Documentation

- User manual: Graphing gets an "Equation editor" sub-entry (layout, tabs, templates, status line, tips); Getting started
  mentions the palette and the 123 keypad; Scientific and Symbolic mention Ω's docked palette.
- New manual page: Keyboard shortcuts (Alt+1…9, Ctrl+H/E/,/M/P/Q/R/L, Ctrl+Shift+D, F1, F9, Esc, Alt+↑/↓, editor keys).
- CLAUDE.md: palette architecture, store keys (`paletteTab`, `editorSize`, `editorHelp`), test counts.

## Out of scope (follow-ups chosen by the user, each its own task)

1. User-defined functions: `f(x) = x^2 + 1` in Variables, usable everywhere (f(3), graph f(x), d/dx f(x), piecewise).
2. Graph overlays: shaded inequalities, tangent line at a point, area under a curve, slope fields.
3. Graph export and data: export a graph as PNG/SVG; data table with curve fitting.

Not chosen now: Smith chart / Bode / Nyquist.
