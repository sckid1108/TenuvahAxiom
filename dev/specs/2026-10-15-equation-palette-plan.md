# Equation palette and larger Graphing editor — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tabbed equation palette (with a 123 on-screen keypad) shared by Scientific, Symbolic and a larger, resizable Graphing equation editor that adds row templates, a live status line and a how-to panel.

**Architecture:** A new data-driven module `palette.js` holds every button (label, tooltip, text form, Equation-view LaTeX, optional checked example) and builds a tab strip plus button grid that inserts into a `MathInput` field through its existing `insert`/`backspace`/`clear` API (plus a new `move`). `MathInput` hosts it in its Ω panel (now docked under the field); the Graphing editor hosts its own instance with an extra Templates tab and adds a status line and how-to panel. No Python changes.

**Tech Stack:** TinyJS 0.56.0 frontend (plain browser JS, globals, no modules/bundler), MathLive 0.111.1, the Python helper via `compute()`; tests: in-window UI self-test (`app/src/frontend/selftest.js`), Node converter test (`dev/tests/latex2calc.test.mjs`).

**Spec:** `dev/specs/2026-10-15-equation-palette-design.md` (read it first).

## Global Constraints

- All dev-only files (scratch, probes, screenshots) go under `dev/`; nothing dev-only under `app/`.
- Never run `tinyjs update`; never rebuild the ZIP (`dev\build.ps1`) — the user asks for that separately.
- This folder is not a git repo: there are no commits; each task ends with its tests passing instead.
- Frontend files use CRLF line endings. Edit with the Edit tool. Do not pass code containing backslashes through Git Bash heredocs or `node -e` / `python -c` strings (they mangle `\\`, `\b`, `\n`); if a script is needed, write it with the Write tool and run the file.
- Don't edit files under `app/` while `dev\run.ps1 -SelfTest` is running (dev mode hot-reloads and aborts the run). The user may have the app open: `-Gallery` screenshots then capture the user's window, so verify visually only when the user's app is closed.
- Font sizes: the stylesheet uses half-pixel sizes (every size was raised by 0.5 px by user request) — follow that (13.5px, 15.5px, 18.5px…).
- Standard mode stays text-only with no Ω (`fixed: 'text'`); don't add the palette there.
- Copy: sentence case, plain words, tooltips say what a button does plus an example with its result.
- Store keys added: `paletteTab` (object `{scientific, symbolic, graphing}`), `editorSize` (`{w, h}` px), `editorHelp` (boolean).
- Script order in `index.html` becomes: `… app.js → panel.js → palette.js → mathinput.js → calcmode.js …` (palette before mathinput, because MathInput builds the palette; the spec said after — this is the one deliberate deviation).
- Two more deviations from the spec, both required by the equation view: the Units tab offers prefixed units (mV, kΩ, µF…) instead of bare prefix buttons (a unit is one upright block in the equation view, so a separate prefix can't join it); the Γ button inserts `gamma(…)` (`\operatorname{gamma}`) because `\Gamma` is read as the Greek letter name.

## Commands

```
dev\venv\Scripts\python.exe -X utf8 app\resources\python\calc_helper.py --selftest
node dev\tests\latex2calc.test.mjs
node dev\tests\programmer.test.mjs
pwsh -File dev\run.ps1 -SelfTest        # then read dev\ui-test-results.json (results[].pass/name/shown) and dev\last-run.log
```

To list UI failures after a run:

```
dev\venv\Scripts\python.exe -X utf8 -c "import json; r=json.load(open('dev/ui-test-results.json',encoding='utf-8'))['results']; [print(c['name'], '|', c['shown'][:300]) for c in r if not c['pass']]; print(sum(c['pass'] for c in r), len(r))"
```

## Review Focus

1. A palette click must not steal focus or move the caret: after clicking a button, the next click/typing continues at the same place (buttons `preventDefault` on pointerdown). Pinned by the 123-tab mouse-only test (Task 2) and the √-then-digits test in the equation view.
2. A small window (the app's minimum is 640×480 content): the editor must stay fully on screen and usable. Pinned in Task 3 by resizing the window to 800×600 and checking the dialog's rect.
3. A stored `editorSize` larger than the current window (moved to a smaller screen) must be clamped, not open off-screen. Pinned in Task 3 via the `editorSize` test setter.
4. The Constants tab when the constants list hasn't loaded or failed: it must show "Constants unavailable", not throw. Pinned in Task 2 by `Palette.constantButtons([])`.
5. A template clicked while the field already has content replaces it (one row = one shape) and the row/graph follow; Cancel still restores the original row. Pinned in Task 3.

---

### Task 1: Converter — higher derivatives

The palette's dⁿ/dxⁿ button inserts `\frac{d^{2}}{dx^{2}}`, which `latexToCalc` reads today as the fraction `((d^2)/(d x^2))`. Text `diff(f, x)` is also not drawn as d/dx in the equation view.

**Files:**
- Modify: `app/src/frontend/latex2calc.js` (the `\frac` branch in `piece()`, and the `calcToAscii` replace chain near `CALL('limit', 3)`)
- Test: `dev/tests/latex2calc.test.mjs`

**Interfaces:**
- Produces: `latexToCalc('\\frac{d^{2}}{dx^{2}}x^3') === 'diff(x^3, x, 2)'`; `calcToLatex('diff(x^3, x, 2)', …)` draws `\frac{d^{2}}{dx^{2}}…` (exact LaTeX may differ; the round trip must give the same value).

- [ ] **Step 1: Write the failing tests.** In `dev/tests/latex2calc.test.mjs`, add to the `cases` array (before its closing `];`):

```js
  // higher derivatives (palette dⁿ/dxⁿ)
  [R`\frac{d^{2}}{dx^{2}}x^3`, 'diff(x^3, x, 2)'], [R`\frac{d^2}{dx^2}\left(x^3\right)`, 'diff((x^3), x, 2)'],
```

and to the `roundTrip` array (before its closing `];`):

```js
  'diff(x^3, x)', 'diff(x^3, x, 2)', 'diff(sin(x), x, 3)',
```

- [ ] **Step 2: Run to see them fail.** `node dev\tests\latex2calc.test.mjs` → FAIL on the two `latex` cases (got `((d^2)/(d x^2)) x^3`) and the round trips (ERROR or different value).

- [ ] **Step 3: Implement.** In `latex2calc.js`, in `piece()`, replace

```js
      if (t === '\\frac' || t === '\\dfrac' || t === '\\tfrac') {
        const a = group(), b = group();
        const dv = a === 'd' && /^d\s?(\p{L})$/u.exec(b);
        if (dv) { const body = seq(stops.length ? stops : [']', ')', '}', '\\right'], true) || fail('Fill in the empty boxes'); return `diff(${body}, ${dv[1]})`; }
        return `((${a})/(${b}))`;
      }
```

with

```js
      if (t === '\\frac' || t === '\\dfrac' || t === '\\tfrac') {
        const a = group(), b = group();
        const dv = a === 'd' && /^d\s?(\p{L})$/u.exec(b);
        const order = /^d\^\(?(\d+)\)?$/.exec(a); // d^2/dx^2: the n-th derivative
        const dn = order && new RegExp('^d\\s?(\\p{L})\\^\\(?' + order[1] + '\\)?$', 'u').exec(b);
        if (dv || dn) {
          const body = seq(stops.length ? stops : [']', ')', '}', '\\right'], true) || fail('Fill in the empty boxes');
          return dv ? `diff(${body}, ${dv[1]})` : `diff(${body}, ${dn[1]}, ${order[1]})`;
        }
        return `((${a})/(${b}))`;
      }
```

In the `calcToAscii` replace chain, after `.replace(CALL('limit', 3), 'lim_($2->$3)($1)')` (keep that line's `;` moving to the new last line), add:

```js
      .replace(CALL('diff', 3), '(d^($3))/(d$2^($3))($1)') // d²/dx² drawn as a fraction
      .replace(CALL('diff', 2), '(d)/(d$2)($1)')
```

- [ ] **Step 4: Run.** `node dev\tests\latex2calc.test.mjs` → `all passed`. If the `diff(x^3, x)` round trip fails because ASCIIMath glues `dx` differently, print `calcToLatex('diff(x^3, x)', convertAsciiMathToLatex)` from a Write-tool `.mjs` probe in `dev/probes/` and adjust the replacement so `latexToCalc` sees `\frac{d}{dx}`; delete the probe afterwards.

---

### Task 2: Shared palette, docked Ω in Scientific and Symbolic

**Files:**
- Create: `app/src/frontend/palette.js`
- Modify: `app/src/frontend/mathinput.js` (remove `SYMBOLS`, `recent`, `renderPalette`; add `move`, options `name`, `symbols`; Ω builds a `Palette`)
- Modify: `app/src/frontend/index.html` (script tag)
- Modify: `app/src/frontend/calcmode.js` (`name: id` in `MathInput.create`)
- Modify: `app/src/frontend/symbolic.js` (`name: 'symbolic'`)
- Modify: `app/src/frontend/style.css` (palette styles; `.mi-palette` docked)
- Test: `app/src/frontend/selftest.js` (replace the old Ω test, add palette tests and the example check)

**Interfaces:**
- Consumes: `MathInput` field API `insert(text, latex)`, `backspace()`, `clear()`, `focus()`, `setText()`; globals `h`, `tiny`, `Constants.rows` (rows with `var`, `symbol`, `name`, `calc`), `MathInput.toLatex(text)`.
- Produces:
  - `Palette.create(host, mi, { key, onEnter, extraTabs }) → { el, select(tabId), refresh(), get tab() }`. `key` is the store key in `paletteTab` (`'scientific' | 'symbolic' | 'graphing'`); `extraTabs` are tab objects `{ id, label, wide?, buttons: Button[] | () => Button[] }` shown first.
  - A Button is `{ label, title, text, latex, example?: { expr, expect }, replace?: boolean }` or an action `{ label, title, act: 'back' | 'clear' | 'left' | 'right' | 'enter' }`.
  - `Palette.TABS` (the built-in tabs), `Palette.examples()` → every Button with an `example`, `Palette.constantButtons(rows)` → Buttons for the Constants tab (empty array when `rows` is empty), `Palette.ready` (store loaded).
  - MathInput field API gains `move(dir)` (`-1` left, `1` right).
  - `MathInput.create(host, { …, name, symbols = true })`: `name` is the palette store key; `symbols: false` hides Ω (the Graphing editor hosts its own palette).

- [ ] **Step 1: Write the failing tests.** In `selftest.js`, replace these lines (the old Ω test, near "F-E toggles scientific notation"):

```js
    keyIn(Scientific, 'C');
    Scientific.mi.el.querySelector('.mi-sym').click();
    const alpha = [...Scientific.mi.el.querySelectorAll('.mi-palette button')].find((b) => b.textContent === 'α');
    alpha.click();
    check('Ω palette inserts α', Scientific.mi.text() === 'α' && !!Scientific.mi.el.querySelector('.mi-palette h4')?.textContent, Scientific.mi.text());
    Scientific.mi.el.querySelector('.mi-sym').click();
    keyIn(Scientific, 'C');
```

with

```js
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
    MathInput.setView('equation'); Scientific.mi.clear();
    palTab('Basics').click(); palBtn('√').click(); palTab('123').click(); palBtn('1').click(); palBtn('6').click();
    check('equation view: √ then digits fill its box', Scientific.mi.text() === 'sqrt(16)', Scientific.mi.text());
    palBtn('⌫').click();
    check('⌫ deletes backward', Scientific.mi.text() === 'sqrt(1)', Scientific.mi.text());
    MathInput.setView('text'); Scientific.mi.clear();
    palTab('Calculus').click(); palBtn('Σ').click();
    check('Calculus tab: Σ inserts sum( , n, 1, 10) with the caret in the first slot', Scientific.mi.text() === 'sum(, n, 1, 10)', Scientific.mi.text());
    check('every button explains itself', [...pal().querySelectorAll('.pa-grid button')].every((b) => b.title.length > 3));
    check('palette tab remembered per mode', await until(async () => (await tiny.store.get('paletteTab'))?.scientific === 'calculus', 3000));
    palTab('Constants').click();
    check('Constants tab: π e i ∞ and CODATA constants with units', !!palBtn('π') && !!palBtn('ħ') && /J\*s/.test(palBtn('ħ').title), palBtn('ħ')?.title);
    check('… no constants data gives no constant buttons (the tab then shows a note)', Palette.constantButtons([]).length === 0
      && typeof Palette.TABS.find((t) => t.id === 'constants').note === 'function');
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
```

In the Symbolic section, after the line `check('… in other variables (Variables box)', …);` add:

```js
    Symbolic.mi.el.querySelector('.mi-sym').click();
    const syPal = Symbolic.mi.el.querySelector('.mi-palette');
    check('Symbolic: Ω docks the same palette', !syPal.hidden && !!syPal.querySelector('.pa-tabs'));
    Symbolic.mi.el.querySelector('.mi-sym').click();
```

In the gallery function, the existing `symbols-palette` shot keeps working (it clicks `.mi-sym`).

- [ ] **Step 2: Run to see them fail.** `pwsh -File dev\run.ps1 -SelfTest`, list failures → the new checks fail (`Palette is not defined`, no `.pa-tabs`).

- [ ] **Step 3: Create `app/src/frontend/palette.js`** with exactly this content (write it with the Write tool; it contains backslashes):

```js
// Equation palette: one tabbed set of buttons shared by every equation field (Scientific, Symbolic, the Graphing
// editor). A button inserts calculator text in the Text view or LaTeX in the Equation view through the field's
// MathInput API ('#?' = empty box, caret goes there). Buttons with an example show it in their tooltip, and the
// self-test checks every example's result, so the hints can't drift from the calculator.
const Palette = (() => {
  const ins = (label, title, text, latex = text, example = null) => ({ label, title, text, latex, example });
  const ex = (expr, expect) => ({ expr, expect });
  const fn = (name, title, example) => ins(name, title, `${name}(#?)`, `\\${name}\\left(#?\\right)`, example); // \sin etc.
  const op = (label, name, title, example) => ins(label, title, `${name}(#?)`, `\\operatorname{${name}}\\left(#?\\right)`, example);
  const act = (label, title, action) => ({ label, title, act: action });
  const key = (k) => ins(k, k, k);
  const unit = (u) => ins(u, `Unit ${u} (after a number or ")")`, ' ' + u, `\\,\\mathrm{${u.replace('Ω', '\\Omega ').replace('µ', '\\mu ')}}`);
  const greek = (letters) => letters.split(' ').map((g) => ins(g, `Greek letter ${g} (a name, like a variable)`, g));
  const COMMON = ['c', 'g_n', 'h', 'hbar', 'q_e', 'k_B', 'N_A', 'ε_0', 'μ_0', 'G']; // Constants rows by var name

  const TABS = [
    { id: '123', label: '123', buttons: [
      key('7'), key('8'), key('9'), ins('÷', 'Divide', '/', '\\div'), act('⌫', 'Delete backward', 'back'),
      key('4'), key('5'), key('6'), ins('×', 'Multiply', '*', '\\times'), act('Clear', 'Clear the field', 'clear'),
      key('1'), key('2'), key('3'), ins('−', 'Subtract', '-'), act('←', 'Move left', 'left'),
      key('0'), ins('.', 'Decimal point', '.'), ins('^', 'Power', '^(#?)', '^{#?}', ex('2^10', '1024')), ins('+', 'Add', '+'),
      act('→', 'Move right (out of a box)', 'right'),
      ins('(', 'Open bracket', '('), ins(')', 'Close bracket', ')'), ins('=', 'Equals (equations, y = …)', '='),
      act('Enter', 'Run it (Graphing: Done)', 'enter')] },
    { id: 'basics', label: 'Basics', buttons: [
      ins('a/b', 'Fraction', '(#?)/()', '\\frac{#?}{#?}', ex('(1)/(3) + 1/6', '0.5')),
      ins('xⁿ', 'Power', '^(#?)', '^{#?}', ex('2^10', '1024')),
      ins('xₙ', 'Subscript, for names like x₁ or V_out', '_#?', '_{#?}'),
      ins('√', 'Square root', 'sqrt(#?)', '\\sqrt{#?}', ex('sqrt(16)', '4')),
      ins('ⁿ√', 'n-th root: root(x, n)', 'root(#?, )', '\\sqrt[#?]{#?}', ex('root(27, 3)', '3')),
      ins('|x|', 'Absolute value', 'abs(#?)', '\\left|#?\\right|', ex('abs(-7)', '7')),
      ins('( )', 'Brackets', '(#?)', '\\left(#?\\right)'),
      ins('⌊x⌋', 'Round down', 'floor(#?)', '\\lfloor#?\\rfloor', ex('floor(2.7)', '2')),
      ins('⌈x⌉', 'Round up', 'ceil(#?)', '\\lceil#?\\rceil', ex('ceil(2.1)', '3')),
      ins('x!', 'Factorial', '!', '!', ex('5!', '120')),
      ins('%', 'Percent, Windows style', '%', '\\%', ex('200 - 25%', '150')),
      ins('=', 'Equals (equations, y = …)', '=')] },
    { id: 'functions', label: 'Functions', buttons: [
      fn('sin', 'Sine (angle unit from Settings)', ex('sin(pi/6)', '0.5')), fn('cos', 'Cosine', ex('cos(0)', '1')),
      fn('tan', 'Tangent', ex('tan(pi/4)', '1')), fn('cot', 'Cotangent', ex('cot(pi/4)', '1')),
      fn('sec', 'Secant', ex('sec(0)', '1')), fn('csc', 'Cosecant', ex('csc(pi/2)', '1')),
      op('asin', 'asin', 'Inverse sine', ex('asin(1)', '1.5707963267948966')), op('acos', 'acos', 'Inverse cosine', ex('acos(1)', '0')),
      op('atan', 'atan', 'Inverse tangent', ex('atan(1)', '0.7853981633974483')),
      fn('sinh', 'Hyperbolic sine', ex('sinh(0)', '0')), fn('cosh', 'Hyperbolic cosine', ex('cosh(0)', '1')),
      fn('tanh', 'Hyperbolic tangent', ex('tanh(0)', '0')),
      fn('exp', 'Exponential eˣ', ex('exp(1)', '2.718281828459045')), fn('ln', 'Natural logarithm', ex('ln(e^2)', '2')),
      fn('log', 'Logarithm base 10', ex('log(1000)', '3')),
      ins('logₙ', 'Logarithm to any base: log(x, b)', 'log(#?, )', '\\log_{#?}\\left(#?\\right)', ex('log(8, 2)', '3')),
      op('log2', 'log2', 'Logarithm base 2', ex('log2(1024)', '10')), op('sign', 'sign', 'Sign: −1, 0 or 1', ex('sign(-3)', '-1')),
      ins('min', 'Smallest of the values', 'min(#?, )', '\\min\\left(#?,#?\\right)', ex('min(3, 1, 2)', '1')),
      ins('max', 'Largest of the values', 'max(#?, )', '\\max\\left(#?,#?\\right)', ex('max(4, 9)', '9')),
      ins('gcd', 'Greatest common divisor', 'gcd(#?, )', '\\gcd\\left(#?,#?\\right)', ex('gcd(12, 18)', '6')),
      ins('lcm', 'Least common multiple', 'lcm(#?, )', '\\operatorname{lcm}\\left(#?,#?\\right)', ex('lcm(4, 6)', '12')),
      ins('mod', 'Remainder: mod(a, b)', 'mod(#?, )', '\\operatorname{mod}\\left(#?,#?\\right)', ex('mod(17, 5)', '2')),
      op('Γ', 'gamma', 'Gamma function, Γ(n) = (n − 1)!', ex('gamma(5)', '24')),
      ins('binomial', 'Binomial coefficient: binomial(n, k)', 'binomial(#?, )', '\\operatorname{binomial}\\left(#?,#?\\right)', ex('binomial(5, 2)', '10')),
      op('erf', 'erf', 'Error function', ex('erf(0)', '0')),
      op('re', 're', 'Real part', ex('re(3 + 4i)', '3')), op('im', 'im', 'Imaginary part', ex('im(3 + 4i)', '4')),
      op('arg', 'arg', 'Argument (angle) of a complex number', ex('arg(i)', '1.5707963267948966')),
      op('conj', 'conj', 'Complex conjugate', ex('conj(2 + i)', '2 - i'))] },
    { id: 'calculus', label: 'Calculus', buttons: [
      ins('Σ', 'Sum: Σ f(n) for n = a…b', 'sum(#?, n, 1, 10)', '\\sum_{n=#?}^{#?}#?', ex('sum(1/n^2, n, 1, inf)', '1.6449340668482264')),
      ins('Π', 'Product: Π f(k) for k = a…b', 'prod(#?, k, 1, 10)', '\\prod_{k=#?}^{#?}#?', ex('prod(k, k, 1, 5)', '120')),
      ins('∫ₐᵇ', 'Definite integral', 'integrate(#?, x, 0, 1)', '\\int_{#?}^{#?}#?\\,dx', ex('integrate(x^2, x, 0, 3)', '9')),
      ins('∫', 'Indefinite integral (Symbolic adds the steps and + C)', 'integrate(#?, x)', '\\int #?\\,dx', ex('integrate(2x, x)', 'x^2')),
      ins('d/dx', 'Derivative', 'diff(#?, x)', '\\frac{d}{dx}#?', ex('diff(x^3, x)', '3*x^2')),
      ins('d²/dx²', 'Second (n-th) derivative: diff(f, x, n)', 'diff(#?, x, 2)', '\\frac{d^{2}}{dx^{2}}#?', ex('diff(x^3, x, 2)', '6*x')),
      ins('lim', 'Limit (from both sides)', 'limit(#?, x, 0)', '\\lim_{x\\to#?}#?', ex('limit(sin(x)/x, x, 0)', '1')),
      ins('∞', 'Infinity (inf)', 'inf', '\\infty'),
      ins('[P,Q,R]', 'Vector [P, Q, R]', '[#?, , ]', '\\begin{pmatrix}#?\\\\#?\\\\#?\\end{pmatrix}'),
      ins('∇', 'Gradient grad(f)', 'grad(#?)', '\\nabla #?', ex('grad(x^2 y)', '[[2*x*y], [x^2]]')),
      ins('∇·', 'Divergence div(F) of a vector [P, Q, R]', 'div(#?)', '\\nabla\\cdot #?', ex('div([x^2 y, y z, x z])', '2*x*y + x + z')),
      ins('∇×', 'Curl curl(F) of a vector [P, Q, R]', 'curl(#?)', '\\nabla\\times #?', ex('curl([x^2 y, y z, x z])', '[[-y], [-z], [-x^2]]')),
      ins('∇²', 'Laplacian laplacian(f)', 'laplacian(#?)', '\\nabla^2 #?', ex('laplacian(x^2 + y^2 + z^2)', '6')),
      ins('dot', 'Dot product dot(a, b)', 'dot(#?, )', '\\operatorname{dot}\\left(#?,#?\\right)', ex('dot([1, 2, 3], [4, 5, 6])', '32')),
      ins('cross', 'Cross product cross(a, b)', 'cross(#?, )', '\\operatorname{cross}\\left(#?,#?\\right)', ex('cross([1, 2, 3], [4, 5, 6])', '[[-3], [6], [-3]]'))] },
    { id: 'conditions', label: 'Conditions', buttons: [
      ins('{ ⋮', 'Piecewise, 2 rows: value, condition (a last value alone = otherwise)', 'piecewise(#?, x < 0, , x >= 0)',
        '\\begin{cases}#?, & #? \\\\ #?, & #?\\end{cases}', ex('integrate(piecewise(-x, x < 0, x, x >= 0), x, -1, 2)', '2.5')),
      ins('{ ⋮ 3', 'Piecewise, 3 rows', 'piecewise(#?, x < 0, , 0 <= x < 1, )',
        '\\begin{cases}#?, & #? \\\\ #?, & #? \\\\ #?, & \\text{otherwise}\\end{cases}'),
      ins('<', 'Less than', ' < ', '<'), ins('≤', 'Less than or equal', ' <= ', '\\le '), ins('>', 'Greater than', ' > ', '>'),
      ins('≥', 'Greater than or equal', ' >= ', '\\ge '), ins('=', 'Equals', ' = ', '='),
      ins('a ≤ x < b', 'Interval', '#? <= x < ', '#?\\le x<#?', ex('piecewise(1, 0 <= 0.5 < 1, 0)', '1')),
      ins('and', 'Both conditions: And(a, b)', 'And(#?, )', '\\operatorname{And}\\left(#?,#?\\right)', ex('piecewise(1, And(2 > 0, 3 > 0), 0)', '1')),
      ins('or', 'Either condition: Or(a, b)', 'Or(#?, )', '\\operatorname{Or}\\left(#?,#?\\right)')] },
    { id: 'greek', label: 'Greek', buttons: greek('α β γ δ ε ζ η θ ι κ λ μ ν ξ ρ σ τ υ φ χ ψ ω Γ Δ Θ Λ Ξ Π Σ Φ Ψ Ω') },
    { id: 'constants', label: 'Constants', wide: true, buttons: () => [
      ins('π', 'pi', 'pi', '\\pi'), ins('e', "Euler's number", 'e'), ins('i', 'Imaginary unit', 'i'), ins('∞', 'Infinity', 'inf', '\\infty'),
      ...constantButtons(constantRows())],
      note: () => (constantButtons(constantRows()).length ? '' : 'Physical constants unavailable right now (see the Constants mode)') },
    { id: 'units', label: 'Units', wide: true, buttons: [
      ...['V', 'mV', 'kV', 'A', 'mA', 'µA', 'Ω', 'kΩ', 'MΩ', 'W', 'mW', 'kW', 'Hz', 'kHz', 'MHz', 'GHz', 'F', 'µF', 'nF', 'pF', 'H', 'mH', 'µH',
        's', 'ms', 'µs', 'm', 'mm', 'km', 'g', 'kg', 'J', 'kJ', 'N', 'Pa', 'kPa', 'K', 'mol', 'rad', 'deg'].map(unit),
      ins('to', 'Convert the result: … to mA', ' to ', '\\;\\text{to}\\;', ex('5 V / 4.7 kΩ to mA', '1.0638297872340425 mA'))] },
  ];
  // CODATA constants with their units, from the Constants mode's table (inserted like Constants → Use)
  const constantRows = () => (typeof Constants === 'undefined' ? [] : Constants.rows ?? []);
  function constantButtons(rows) {
    return COMMON.map((v) => rows.find((r) => r.var === v)).filter(Boolean)
      .map((r) => ins(r.symbol, `${r.name}: ${r.calc}`, r.calc, MathInput.toLatex(r.calc)));
  }
  const tooltip = (b) => (b.example ? `${b.title}\nExample: ${b.example.expr} = ${b.example.expect}` : b.title);

  let saved = {};
  const ready = tiny.store.get('paletteTab').then((v) => { saved = v && typeof v === 'object' ? v : {}; });

  function create(host, mi, { key: storeKey = null, onEnter = () => {}, extraTabs = [] } = {}) {
    const tabs = [...extraTabs, ...TABS];
    const strip = h('div', { className: 'pa-tabs', role: 'tablist' });
    const grid = h('div', { className: 'pa-grid', role: 'tabpanel' });
    const el = h('div', { className: 'palette' }, strip, grid);
    host.append(el);
    let current = null;
    const keep = (b) => { b.addEventListener('pointerdown', (e) => e.preventDefault()); return b; }; // focus and caret stay in the field
    function press(b) {
      if (!b.act) {
        if (b.replace) mi.clear(); // templates: one row = one shape
        return mi.insert(b.text, b.latex);
      }
      if (b.act === 'back') return mi.backspace();
      if (b.act === 'clear') { mi.clear(); return mi.focus(); }
      if (b.act === 'left' || b.act === 'right') return mi.move(b.act === 'left' ? -1 : 1);
      return onEnter();
    }
    function select(id, remember = true) {
      const tab = tabs.find((t) => t.id === id) ?? tabs.find((t) => t.id === 'basics');
      current = tab.id;
      for (const b of strip.children) b.setAttribute('aria-selected', String(b.dataset.tab === tab.id));
      grid.className = 'pa-grid' + (tab.id === '123' ? ' pa-keypad' : tab.wide ? ' pa-wide' : '');
      const buttons = typeof tab.buttons === 'function' ? tab.buttons() : tab.buttons;
      grid.replaceChildren(...(buttons.length ? buttons.map((b) => {
        const el = keep(h('button', { type: 'button', textContent: b.label, title: tooltip(b), onclick: () => press(b) }));
        if (b.act === 'enter') el.classList.add('accent');
        return el;
      }) : []));
      const note = tab.note?.();
      if (note) grid.append(h('p', { className: 'pa-empty', textContent: note }));
      if (remember && storeKey) { saved = { ...saved, [storeKey]: tab.id }; tiny.store.set('paletteTab', saved); }
    }
    strip.replaceChildren(...tabs.map((t) => {
      const b = keep(h('button', { type: 'button', role: 'tab', textContent: t.label, onclick: () => select(t.id) }));
      b.dataset.tab = t.id;
      return b;
    }));
    const first = extraTabs[0]?.id ?? 'basics';
    select(first, false);
    ready.then(() => { if (storeKey && saved[storeKey]) select(saved[storeKey], false); });
    return { el, select, refresh: () => select(current, false), get tab() { return current; } };
  }

  const examples = () => TABS.flatMap((t) => (Array.isArray(t.buttons) ? t.buttons : [])).filter((b) => b.example);
  return { create, TABS, ready, examples, constantButtons };
})();
```

- [ ] **Step 4: Wire it into `MathInput`** (`app/src/frontend/mathinput.js`):

  1. Delete the `SYMBOLS` object (the whole `const SYMBOLS = { … };` block), `let recent = [];`, and the whole `function renderPalette(el, api) { … }`.
  2. Change the `create` signature to
     ```js
     function create(host, { placeholder = '', onEnter = () => {}, onInput = () => {}, fixed = null, name = null, symbols = true } = {}) {
     ```
  3. Change the Ω button line to
     ```js
         const symBtn = h('button', { type: 'button', className: 'mi-sym', textContent: 'Ω', hidden: !symbols,
           title: 'Equation palette: keypad, functions, calculus, conditions, Greek, constants, units' });
     ```
  4. In the `api` object, after `backspace() { … },` add
     ```js
           move(dir) { // the palette's ← →
             if (vw() === 'equation') mf.executeCommand(dir < 0 ? 'moveToPreviousChar' : 'moveToNextChar');
             else { const at = Math.max(0, Math.min(input.value.length, (input.selectionStart ?? 0) + dir)); input.setSelectionRange(at, at); }
             api.focus();
           },
     ```
  5. Replace the Ω click listener
     ```js
         symBtn.addEventListener('click', () => { palette.hidden = !palette.hidden; if (!palette.hidden) renderPalette(palette, api); });
     ```
     with
     ```js
         let pal = null; // built on first open
         symBtn.addEventListener('click', () => {
           palette.hidden = !palette.hidden;
           if (!palette.hidden && !pal) pal = Palette.create(palette, api, { key: name, onEnter });
           api.focus();
         });
     ```
  6. Update the module's header comment's last line to mention that Ω opens the shared palette (`palette.js`).

- [ ] **Step 5: Hosts and markup.**
  - `index.html`: add `<script src="palette.js"></script>` directly before `<script src="mathinput.js"></script>`.
  - `calcmode.js`: `MathInput.create(display, { placeholder: '0', onEnter: () => equals(), onInput: () => schedulePreview(), fixed, name: id })`.
  - `symbolic.js`: `MathInput.create(display, { placeholder: 'x^2 - 5x + 6 = 0', onEnter: () => run(), name: 'symbolic' })`.

- [ ] **Step 6: Styles** (`style.css`). Replace the `.mi-palette`, `.mi-palette h4`, `.mi-grid` and `.mi-grid button` rules with:

```css
.mi-palette { margin-top: 6px; padding: 8px 10px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; max-height: 280px; overflow-y: auto; }
/* Equation palette (palette.js): tabs + button grid; 123 is a 5-column keypad */
.palette { display: flex; flex-direction: column; gap: 6px; min-height: 0; }
.pa-tabs { display: flex; flex-wrap: wrap; gap: 2px; border-bottom: 1px solid var(--line); }
.pa-tabs button { background: transparent; color: var(--muted); padding: 5px 10px; font-size: 13.5px; border-radius: 4px 4px 0 0; border-bottom: 2px solid transparent; }
.pa-tabs button[aria-selected="true"] { color: var(--accent); border-bottom-color: var(--accent); }
.pa-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 4px; overflow-y: auto; align-content: start; }
.pa-grid button { padding: 6px 4px; min-height: 36px; font: 15.5px "Cambria Math", "Segoe UI", serif; white-space: nowrap; }
.pa-grid.pa-wide { grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); }
.pa-grid.pa-keypad { grid-template-columns: repeat(5, minmax(0, 1fr)); max-width: 440px; }
.pa-grid.pa-keypad button { min-height: 42px; font-size: 18.5px; }
.pa-grid.pa-keypad button:last-child { grid-column: span 2; }
.pa-empty { color: var(--muted); font-size: 13.5px; margin: 4px 0; }
```

- [ ] **Step 7: Run all suites.** Python selftest → `selftest ok`; `node dev\tests\latex2calc.test.mjs` → `all passed`; `pwsh -File dev\run.ps1 -SelfTest` → all checks pass (count was 334 before this plan; expect +14). If a palette example fails, the check's message names the button; fix the example (never the calculator) to the value the calculator gives, after confirming it is mathematically right.

---

### Task 3: Larger Graphing editor — palette, templates, status line, how-to panel

**Files:**
- Modify: `app/src/frontend/index.html` (`#grEditor` markup)
- Modify: `app/src/frontend/graphing.js` (editor section: `ED_STRUCTS` removed; templates, how-to, status, sizing; `chipButtons` gets a vars-only option; `request()` calls the status update; exports)
- Modify: `app/src/frontend/style.css` (`.gr-editor` rules)
- Test: `app/src/frontend/selftest.js`

**Interfaces:**
- Consumes: `Palette.create(host, mi, { key: 'graphing', onEnter, extraTabs })` and the Button shape `{ label, title, text, latex, replace }` (Task 2); `UNIT_ERROR` (app.js); `last` graph result `{ items: [{ id, kind, label, params, error }], units }`.
- Produces: `Graphing.openEditor(row)` (unchanged), `Graphing.edMi` (unchanged), new `Graphing.edPalette` (the editor's palette object), and a test setter `Graphing.editorSize = { w, h }` (sets the size the next open uses).

- [ ] **Step 1: Write the failing tests.** In `selftest.js`, directly after the check `'Done with empty boxes explains instead of closing'` and its `$('grEditorCancel').click();`, insert:

```js
    // Larger editor (user request): ~70% of the window, palette with Templates, live status line, how-to panel, remembered size
    G.setCoords('rect'); G.setRows(['x']); await settle();
    G.openEditor(G.state.rows[0]); await sleep(50);
    let edRect = ed.getBoundingClientRect();
    check('editor opens large and fully on screen', edRect.width >= 0.6 * innerWidth && edRect.height >= 0.6 * innerHeight
      && edRect.top >= 0 && edRect.bottom <= innerHeight && edRect.right <= innerWidth, `${Math.round(edRect.width)}x${Math.round(edRect.height)} at ${Math.round(edRect.top)}`);
    const edTab = (n) => [...$('grEditorPalette').querySelectorAll('.pa-tabs button')].find((b) => b.textContent === n);
    const edBtn = (l) => [...$('grEditorPalette').querySelectorAll('.pa-grid button')].find((b) => b.textContent === l);
    edTab('Templates').click();
    check('Templates follow the system (rectangular 2D)', !!edBtn('y = f(x)') && !!edBtn('(x(t), y(t))') && !!edBtn('F = G') && !edBtn('r = f(θ)'));
    edBtn('y = f(x)').click(); await settle();
    check('a template replaces the field with its shape', /placeholder/.test(edField().value) && $('grEditorStatus').textContent === 'Fill in the empty boxes', edField().value);
    G.edMi.insert('a x^2', 'ax^{2}'); await settle();
    check('status line: row type and sliders', $('grEditorStatus').textContent === 'This row: y = f(x) · a becomes a slider', $('grEditorStatus').textContent);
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
    await tiny.win.setSize(800, 600); await sleep(300);
    G.openEditor(G.state.rows[0]); edRect = ed.getBoundingClientRect(); $('grEditorCancel').click();
    check('editor fits a small (800×600) window', edRect.left >= 0 && edRect.top >= 0 && edRect.right <= innerWidth && edRect.bottom <= innerHeight, `${innerWidth}x${innerHeight}: ${edRect.width}x${edRect.height}`);
    await tiny.win.setSize(w0.width, w0.height); await sleep(300);
    G.setCoords('polar'); G.openEditor(G.state.rows[0]); edTab('Templates').click();
    check('polar templates: r = f(θ)', !!edBtn('r = f(θ)') && !edBtn('y = f(x)'));
    edBtn('r = f(θ)').click(); await settle(); $('grEditorCancel').click(); await settle();
    check('Cancel after a template still restores the row', G.state.rows[0].text === kept, G.state.rows[0].text);
    G.setCoords('rect');
```

(`tiny.win.getState()` returns the content `{ width, height, … }`; `tiny.win.setSize(width, height)` sets it — both already used by the mini-mode tests.)

- [ ] **Step 2: Run to see them fail.** `pwsh -File dev\run.ps1 -SelfTest` → the new checks fail (`#grEditorPalette` doesn't exist).

- [ ] **Step 3: Markup.** In `index.html`, replace the whole `<dialog id="grEditor" …> … </dialog>` with:

```html
<dialog id="grEditor" class="gr-dialog gr-editor" aria-labelledby="grEditorTitle">
  <h2 id="grEditorTitle">Edit expression</h2>
  <div id="grEditorField"></div>
  <div class="gr-chips" id="grEditorChips" role="toolbar" aria-label="Variables"></div>
  <div class="gr-ed-body">
    <div id="grEditorPalette"></div>
    <aside class="gr-ed-help">
      <button type="button" class="gr-ed-fold" id="grEditorFold" aria-expanded="true" title="Show or hide the tips and examples">How to use</button>
      <div id="grEditorHowBody"></div>
    </aside>
  </div>
  <div class="gr-ed-status" id="grEditorStatus" role="status"></div>
  <div class="mi-error" id="grEditorError" role="alert"></div>
  <div class="gr-dlg-buttons">
    <button type="button" id="grEditorCancel" title="Put the row back as it was (Esc)">Cancel</button>
    <span class="spacer"></span>
    <button type="button" class="accent" id="grEditorDone" title="Keep the expression (Enter)">Done</button>
  </div>
</dialog>
```

- [ ] **Step 4: `graphing.js` — chips.** Change `function chipButtons(insert) {` to `function chipButtons(insert, varsOnly = false) {` and its return line to
```js
    return [...vars, ...(varsOnly ? [] : [...SYMS, ...UNIT_CHIPS])].map(([label, text, latex, tip], k) => {
```
(the class logic below it stays: `k < vars.length` is still right).

- [ ] **Step 5: `graphing.js` — the editor.** Replace the block from `const edMi = MathInput.create($('grEditorField'), …` through the line `$('grEditor').addEventListener('cancel', …); // Esc = Cancel` with (write with the Edit tool; it contains backslashes):

```js
  const edMi = MathInput.create($('grEditorField'), { fixed: 'equation', symbols: false, onEnter: () => editorDone(), onInput: () => editorLive() });
  // Row templates per coordinate system ('#?' = empty box); a template replaces the field (one row = one shape)
  const T = (label, title, text, latex) => ({ label, title, text, latex, replace: true });
  const TEMPLATES = {
    '2drect': [T('y = f(x)', 'A function of x', 'y = #?', 'y=#?'), T('x = f(y)', 'A function of y', 'x = #?', 'x=#?'),
      T('(a, b)', 'A point', '(#?, )', '\\left(#?,#?\\right)'), T('(x(t), y(t))', 'A parametric curve in t', '(#?, )', '\\left(#?,#?\\right)'),
      T('F = G', 'An implicit curve in x and y', '#? = ', '#?=#?'),
      T('y = { ⋮', 'A piecewise function', 'y = piecewise(#?, x < 0, , x >= 0)', 'y=\\begin{cases}#?, & #? \\\\ #?, & #?\\end{cases}'),
      T('y with units', 'A row with units: t is in seconds', 'y = 5 V sin(2π 50 Hz t)', 'y=5\\,\\mathrm{V}\\sin\\left(2\\pi\\cdot 50\\,\\mathrm{Hz}\\,t\\right)')],
    '2dpolar': [T('r = f(θ)', 'A polar curve', 'r = #?', 'r=#?'), T('(x(t), y(t))', 'A parametric curve in t', '(#?, )', '\\left(#?,#?\\right)')],
    '2dcomplex': [T('w = f(z)', 'A complex function (domain colouring)', 'w = #?', 'w=#?')],
    '3drect': [T('z = f(x, y)', 'A surface', 'z = #?', 'z=#?'), T('(x(t), y(t), z(t))', 'A 3D curve', '(#?, , )', '\\left(#?,#?,#?\\right)')],
    '3dcyl': [T('z = f(r, θ)', 'Height over the polar plane', 'z = #?', 'z=#?'), T('r = f(θ, z)', 'A surface around the z-axis', 'r = #?', 'r=#?')],
    '3dsph': [T('r = f(θ, φ)', 'A spherical surface (θ from +z, φ around it)', 'r = #?', 'r=#?')],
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
      const b = h('button', { type: 'button', textContent: 'Use', title: `Put ${text} in the field`,
        onclick: () => { edMi.setText(text); editorLive(); edMi.focus(); } });
      b.dataset.example = name;
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      return h('li', {}, h('b', { textContent: name + ' ' }), h('code', { textContent: text }), ' ', b);
    };
    $('grEditorHowBody').replaceChildren(
      h('p', { className: 'gr-help', textContent: `${COORD_NAMES[coords()]} ${st.mode.toUpperCase()}: ${HELP[sys]}` }),
      h('ul', { className: 'gr-ed-tips' }, ...TIPS.map(([k, v]) => h('li', {}, h('code', { textContent: k }), ' ' + v))),
      h('h3', { textContent: 'Examples' }), h('ul', { className: 'gr-ed-examples' }, ...(HOW_EXAMPLES[sys] ?? []).map(use)),
      h('button', { type: 'button', className: 'gr-ed-more', textContent: 'More in the User manual', onclick: () => { editorCancel(); Shell.openManual('graph-editor'); } }));
  }
  let helpOpen = true;
  const showHelp = (open) => {
    helpOpen = open;
    $('grEditor').classList.toggle('help-closed', !open);
    $('grEditorFold').setAttribute('aria-expanded', String(open));
  };
  $('grEditorFold').addEventListener('click', () => { showHelp(!helpOpen); tiny.store.set('editorHelp', helpOpen); });
  tiny.store.get('editorHelp').then((v) => showHelp(v !== false));
  // Live status line: what the row is (from the graph request that already runs on each edit)
  function renderEditorStatus() {
    if (!editing) return;
    const s = $('grEditorStatus');
    const say = (text, cls = '') => { s.className = 'gr-ed-status' + (cls ? ' ' + cls : ''); s.textContent = text; };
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
    edOpened = { w, h: hgt };
  }
  let editing = null; // { row, before }
  function openEditor(row) {
    editing = { row, before: row.text };
    $('grEditorChips').replaceChildren(...chipButtons((text, latex) => edMi.insert(text, latex), true));
    $('grEditorError').textContent = '';
    renderHowTo();
    edPalette.refresh(); // templates follow the coordinate system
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
    if (text !== editing.row.text) { editing.row.text = text; renderRows(); schedule(); save(); }
    renderEditorStatus();
  }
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
```

Then:
- In `request()`, after the existing `renderStatus();` line, add `renderEditorStatus();`.
- In the returned API object, add `edPalette,` next to `edMi,` and add the test setter
  `set editorSize(v) { edSize = v; },`
- In `chipButtons` callers elsewhere (`renderChips`) nothing changes (default `varsOnly = false`).
- Remove the now-unused `HELP`-in-`#grEditorHelp` code if any remains (`$('grEditorHelp')` no longer exists — search the file for `grEditorHelp` and `grEditorStructs`; both must have no references left).

- [ ] **Step 6: Styles.** In `style.css`, replace the `.gr-editor` rules (`.gr-editor { margin: 72px … }`, `.gr-editor .mi-eq …`, `.gr-editor .cm-structures, .gr-editor .gr-chips …`) with:

```css
.gr-editor { margin: 20vh auto auto; padding: 14px 16px; resize: both; overflow: auto; max-width: calc(100vw - 32px); max-height: calc(100vh - 32px);
  min-width: min(560px, calc(100vw - 32px)); min-height: min(420px, calc(100vh - 32px)); }
.gr-editor[open] { display: grid; grid-template-rows: auto auto auto minmax(0, 1fr) auto auto auto; gap: 6px; }
.gr-editor h2 { margin: 0; }
.gr-editor .mi-eq { font-size: 26.5px; min-height: 60px; }
.gr-ed-body { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 12px; min-height: 0; }
.gr-ed-body > #grEditorPalette { min-height: 0; display: flex; flex-direction: column; }
.gr-ed-help { border-left: 1px solid var(--line); padding-left: 12px; overflow-y: auto; font-size: 13.5px; }
.gr-editor.help-closed .gr-ed-body { grid-template-columns: minmax(0, 1fr) auto; }
.gr-editor.help-closed #grEditorHowBody { display: none; }
.gr-ed-fold { background: transparent; color: var(--accent); padding: 2px 0; font-weight: 600; }
.gr-ed-tips, .gr-ed-examples { margin: 4px 0 8px; padding-left: 16px; }
.gr-ed-examples li { margin: 4px 0; }
.gr-ed-examples button, .gr-ed-more { padding: 1px 8px; font-size: 12.5px; }
.gr-ed-status { font-size: 13.5px; color: var(--muted); min-height: 1.3em; }
.gr-ed-status.ok { color: var(--fg); }
.gr-ed-status.error { color: var(--err); }
.gr-ed-status.warning { color: var(--warn); }
```

(The `[open]`-only `display: grid` keeps a closed dialog hidden: a plain `display` on `dialog` would override its hidden state.)

- [ ] **Step 7: Run all suites** (as in Task 2, Step 7). The existing editor tests (open with the row as math, chips θ/t, live update, Cancel, Esc, Done, empty boxes, Math rows) must still pass. Expected UI total: Task 2's count + 14.

---

### Task 4: Documentation

**Files:**
- Modify: `app/src/frontend/manual.js`
- Modify: `CLAUDE.md`
- Test: `app/src/frontend/selftest.js` (manual contents check)

**Interfaces:**
- Consumes: `Shell.openManual(id)` (opens a manual section by id) — Task 3's "More in the User manual" button uses the id `graph-editor`.
- Produces: manual sections `graph-editor` (sub-entry under Graphing) and `shortcuts`.

- [ ] **Step 1: Write the failing test.** In `selftest.js`, after the check `'manual contents cover every mode'`, add:

```js
    check('manual has the equation editor and keyboard shortcuts pages', !!Manual.section.querySelector('[data-target="graph-editor"]') && !!Manual.section.querySelector('[data-target="shortcuts"]'));
```

(If the contents buttons don't carry `data-target`, check how `'contents link scrolls to its section'` finds `.mn-toc button.on` → `dataset.target`, and use that attribute.)

- [ ] **Step 2: Run** the UI self-test → this check fails.

- [ ] **Step 3: Add the sections** in `manual.js` `SECTIONS`:

  1. Directly after the `{ id: 'graphing', … }` section object, insert:

```js
    { id: 'graph-editor', title: 'Equation editor', sub: true, html: `
      <p><b>✎</b> on a row (or a click on a row in Math view) opens the equation editor: a large window you can resize from its corner
      (the size is remembered). The graph keeps updating behind it; <b>Done</b> (Enter) keeps the row, <b>Cancel</b> (Esc) puts it back.</p>
      <p><b>Templates</b> start a row in the current coordinate system's shape: y = f(x), x = f(y), a point, a parametric curve, an implicit
      curve, a piecewise function, a row with units; polar r = f(θ); 3D z = f(x, y) and curves; cylindrical and spherical surfaces. A template
      replaces what is in the field.</p>
      <p>The <b>palette</b> tabs hold everything else: <b>123</b> (a keypad with ← → ⌫ and Enter — enough to enter a row by mouse),
      <b>Basics</b>, <b>Functions</b>, <b>Calculus</b>, <b>Conditions</b> (piecewise, <, ≤, intervals, and/or), <b>Greek</b>, <b>Constants</b>
      and <b>Units</b>. Hover a button for what it does and an example. The same palette opens from Ω in Scientific and Symbolic.</p>
      <p>The <b>status line</b> says what the row is ("This row: polar r = f(θ)"), which letters become sliders, the axis units, or what is
      wrong in plain words. <b>How to use</b> (fold it away if you like) has typing tips and examples to start from.</p>
      <p><b>Typing tips:</b> ${code('/')} makes a fraction, ${code('^')} a power, ${code('_')} a subscript; ${code('sqrt')}, ${code('pi')} and
      ${code('theta')} turn into √, π and θ; Tab or → moves to the next box.</p>` },
```

  2. Directly after the `{ id: 'functions', … }` section object, insert:

```js
    { id: 'shortcuts', title: 'Keyboard shortcuts', html: `
      <table class="mn-table">
        <tr><td>Alt+1 … Alt+9</td><td>switch mode (in the order of the ☰ menu)</td></tr>
        <tr><td>Ctrl+H</td><td>show History in the side panel, or hide the panel</td></tr>
        <tr><td>Ctrl+M · Ctrl+P · Ctrl+Q · Ctrl+R · Ctrl+L</td><td>memory store · add · subtract · recall · clear</td></tr>
        <tr><td>Ctrl+Shift+D</td><td>clear the history</td></tr>
        <tr><td>Ctrl+E</td><td>switch Scientific and Symbolic between the Text and Equation views</td></tr>
        <tr><td>Ctrl+,</td><td>Settings</td></tr>
        <tr><td>F1 · Esc</td><td>open this manual · go back (or close a menu, or clear the expression)</td></tr>
        <tr><td>Enter · Esc</td><td>keypad modes: = · clear; equation editor: Done · Cancel</td></tr>
        <tr><td>F9 · @</td><td>keypad modes: ± (negate) · square root</td></tr>
        <tr><td>Ctrl+Delete</td><td>keypad modes: clear the entry</td></tr>
        <tr><td>Alt+↑ · Alt+↓</td><td>keep on top (mini) · back to the full window</td></tr>
        <tr><td>Arrow keys on a resize bar</td><td>change the left column's width (double-click: default)</td></tr>
      </table>` },
```

  3. In the `start` section's html, after the sentence that ends `…Alt+↓ goes back.</p>`, add:

```js
      <p>Every equation field has <b>Ω</b>: a palette of tabs (123 keypad, functions, calculus, conditions, Greek letters, constants, units)
      that inserts at the cursor, in the Text or the Equation view. See Keyboard shortcuts for the keys.</p>
```

  4. In the `scientific` section's html, change `Functions (all listed under Functions), structures (…)` so the sentence continues with
     `; <b>Ω</b> docks the equation palette under the field (123 keypad, functions, calculus, conditions, Greek, constants, units)`. In the
     `symbolic` section's html, replace `The structures row has |x|, piecewise { ⋮, Σ, Π and ∞;` with
     `The structures row has |x|, piecewise { ⋮, Σ, Π and ∞, and Ω docks the full equation palette under the field;`.

  Before writing, check each shortcut against `shell.js` (keydown handler) and `calcmode.js` (keypad keydown handler); remove any line that isn't implemented exactly as written.

- [ ] **Step 4: CLAUDE.md.** In "Product decisions", after the Graphing bullet's editor sentence, add a bullet:

```
- **Equation palette (2026-10-15, user's design):** `palette.js` is one data-driven palette (tabs 123 keypad, Basics, Functions, Calculus, Conditions, Greek, Constants, Units; Graphing adds Templates) shared by Scientific, Symbolic (Ω docks it under the field) and the Graphing editor. Every button has a tooltip; those with an `example` are checked by the self-test (`Palette.examples()`), so keep examples true when changing the calculator. The Graphing editor is a resizable popup (~70% of the window, size in store `editorSize`, how-to fold state in `editorHelp`) with templates per coordinate system, a live status line (row type, sliders, units, errors from the graph request) and a how-to panel. Palette tab per mode in store `paletteTab`. Standard has no palette.
```

  Update the Layout block's script order line to include `palette.js` before `mathinput.js`, the settings store-key list to include `paletteTab`, `editorSize`, `editorHelp`, and the Testing section's check count to the final number from the last run.

- [ ] **Step 5: Run all suites** → all pass, including `all N manual examples give the stated result` (no new examples were added, so N is unchanged) and the new manual check.

---

### Task 5: Final verification

**Files:** none changed unless a check fails.

- [ ] **Step 1: Run everything:** Python selftest, `node dev\tests\latex2calc.test.mjs`, `node dev\tests\programmer.test.mjs`, `pwsh -File dev\run.ps1 -SelfTest`. All must pass; `dev\last-run.log` must have no `[web] ERROR` lines.
- [ ] **Step 2: Visual check (only if the user's own Tenuvah Axiom window is closed):** `pwsh -File dev\run.ps1 -Gallery`, then look at `dev\screenshots\skins\graph-editor.png` and `symbols-palette.png`: the editor is large with tabs, templates or the current tab's buttons, how-to panel on the right and the status line; the Scientific palette is docked under the field. If the user's window is open, say so instead of claiming a visual check.
- [ ] **Step 3: Report** to the user: what changed, the final test counts, the three deviations from the spec (script order, prefixed units, Γ as gamma()), and that the ZIP was not rebuilt.
