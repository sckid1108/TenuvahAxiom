// User manual (Help → User manual, F1): its own window (manual.html, user request 2026-10-20) with a contents list
// that mirrors the modes and example cards with Copy and Try it. Try it fills the calculator window's mode (action,
// expression, options) through the backend (manualTry) and never runs it.
// Every example carries its expected result; the self-test runs them all, so the manual can't drift from the app.
// Example: { title, mode, expr (string; Graphing: array of rows), action? (Symbolic), opts?, expect, note? }
//   opts — Symbolic: field values {var, a, b, point, order, dir, ics, t0, t1}; Graphing: {dim, coords, xscale, yscale};
//          Programmer: {base, word, signed}; Conversion: {category, from, to} (else expr is a typed conversion).
//   expect — Standard/Scientific/Programmer: the result line; Symbolic: the result text; Graphing: the row kinds;
//            Conversion: the converted value (category) or the result (typed).
const Manual = (() => {
  const code = (s) => `<code>${s}</code>`;
  const SECTIONS = [
    { id: 'start', title: 'Getting started', html: `
      <p>Tenuvah Axiom is a numeric, symbolic and graphing calculator. Pick a mode from the ☰ menu, the <b>Tools</b> menu or Alt+1…9:
      Standard, Scientific, Graphing, Programmer, Date calculation, Symbolic solver, Physics, Constants and Conversion.</p>
      <p>The panel on the right holds <b>History</b>, <b>Memory</b> and <b>Variables</b> (Ctrl+H shows or hides it). Click a history
      entry to reuse it. Variables you define there (${code('R = 4.7k')}, ${code('f = 1/(2 pi R C)')}) work in every mode.</p>
      <p><b>Settings</b> (View → Settings…, Ctrl+,): skin and theme, precision (32/64/128-bit), number format (normal, scientific,
      engineering, SI prefixes), complex form and angle unit. <b>File</b> exports your history as PDF, Markdown or Excel.
      <b>View → Keep on top</b> (Alt+↑ in Standard) shrinks the window to an always-on-top mini calculator; Alt+↓ goes back.</p>
      <p>In Scientific and Symbolic, <b>Ω</b> opens the equation palette under the field: tabs (123 keypad, functions, calculus, conditions,
      Greek letters, constants, units) that insert at the cursor, in the Text or the Equation view. The Graphing equation editor (✎) shows the
      same palette, plus row templates. See Keyboard shortcuts for the keys.</p>
      <p>This manual has its own window, so it can stay open beside the calculator. <b>Try it</b> fills an example into the
      calculator's mode without running it (the calculator comes to the front); press Enter (or the mode's button) to run.
      <b>Copy</b> puts the expression on the clipboard. Esc closes this window; F1 brings it back.</p>` },
    { id: 'syntax', title: 'Input syntax', html: `
      <table class="mn-table">
        <tr><td>${code('log(x)')} ${code('ln(x)')} ${code('log2(x)')} ${code('log(x, b)')}</td><td>base 10, natural, base 2, base b</td></tr>
        <tr><td>${code('i')} ${code('e')} ${code('pi')} or π ${code('inf')}</td><td>imaginary unit, Euler's number, π, infinity</td></tr>
        <tr><td>${code('2x')} ${code('3 sin x')} ${code('(a+b)(a-b)')}</td><td>implicit multiplication</td></tr>
        <tr><td>${code('x^2')} ${code('×')} ${code('÷')} ${code('√16')} ${code('5!')}</td><td>power, ×, ÷, root (binds to the next number), factorial</td></tr>
        <tr><td>${code('50 + 10%')} ${code('12.5%')}</td><td>calculator percent: 55; otherwise x% = x/100</td></tr>
        <tr><td>${code('[[1, 2], [3, 4]]')} ${code('[1, 2, 3]')}</td><td>matrices (rows) and column vectors; square brackets always mean matrices</td></tr>
        <tr><td>${code('alpha')} or α, ${code('theta')} or θ</td><td>Greek letters are names (${code('gamma(5)')} is still the function)</td></tr>
        <tr><td>${code('ans')}, your variables</td><td>the last result; variables from the side panel</td></tr>
        <tr><td>${code('piecewise(-x, x < 0, x, x >= 0)')} ${code('abs(x)')}</td><td>piecewise functions and |x| (see Functions)</td></tr>
        <tr><td>${code('sum(f, n, a, b)')} ${code('prod(f, k, a, b)')} ${code('integrate(f, x, a, b)')} ${code('limit(f, x, a)')} ${code('diff(f, x)')}</td><td>Σ, Π, ∫, lim, d/dx inside any expression (see Functions for every function)</td></tr>
      </table>
      <p>Decimals are exact (0.1 + 0.2 = 3/10); rounding happens only on display. Errors use Windows Calculator wording
      ("Cannot divide by zero", "Invalid input"). Ctrl+E switches Scientific and Symbolic between the <b>Text</b> and
      <b>Equation</b> views (fractions, roots and matrices drawn in 2D); Ω opens the equation palette (Greek letters, symbols, functions, a keypad).</p>` },
    { id: 'functions', title: 'Functions', mode: 'scientific', html: `
      <p>Everything below works in any expression field — Standard, Scientific, Symbolic, Graphing rows, variables and
      Conversion values — typed as text. Most also have a button (Scientific's structures row and Function menu, Symbolic's
      structures row, the Graphing ✎ editor, or Ω) that inserts the 2D form in the Equation view.</p>
      <h3>Sums and products (Σ, Π)</h3>
      <table class="mn-table">
        <tr><td>${code('sum(f, n, a, b)')}</td><td>Σ of f for n = a … b. Button <b>Σ</b>. Limits may be symbols or ${code('inf')}: ${code('sum(1/n^2, n, 1, inf)')} = π²/6.</td></tr>
        <tr><td>${code('prod(f, k, a, b)')}</td><td>Π of f for k = a … b. Button <b>Π</b>. ${code('prod(k, k, 1, 5)')} = 120.</td></tr>
        <tr><td>${code('inf')} or ∞</td><td>Infinity (button <b>∞</b>) — for Σ/Π limits, ∫ limits and limits at ∞.</td></tr>
        <tr><td>${code('A_k')} inside Σ/Π</td><td>When the subscript is the index, it is the k-th term of a sequence: ${code('prod(A_k, k, 1, n)')} stays ∏ A<sub>k</sub>;
          ${code('prod(A_k, k, 1, 3)')} = A₁·A₂·A₃. Only a plain index (A_k, not A_(k+1)).</td></tr>
        <tr><td>no closed form</td><td>Kept as typed, with a numeric value: ${code('prod(1 + 1/k^2, k, 1, inf)')} ≈ 3.676 (sinh π / π).</td></tr>
        <tr><td>divergent</td><td>An infinite Σ/Π that doesn't converge says so: "This sum diverges", "This product doesn't converge".</td></tr>
      </table>
      <h3>Piecewise functions and absolute value</h3>
      <table class="mn-table">
        <tr><td>${code('piecewise(v1, c1, v2, c2, …)')}</td><td>v1 where c1 holds, else v2 where c2 holds, … Button <b>{ ⋮</b> (drawn as a brace with
          "value, condition" rows). A last value on its own means <i>otherwise</i>: ${code('piecewise(x^2, x < 1, 2 - x)')}.
          Also ${code('piecewise((-x, x < 0), (x, x >= 0))')}.</td></tr>
        <tr><td>conditions</td><td>${code('<')} ${code('>')} ${code('<=')} ${code('>=')} (or ≤ ≥), intervals ${code('0 <= x < 1')},
          ${code('And(x > 0, y > 0)')}, ${code('Or(x < 0, x > 2)')}. In the Equation view "if", "for", "otherwise", ∧ and ∨ are understood too.</td></tr>
        <tr><td>${code('abs(x)')} or |x|</td><td>Absolute value (modulus for complex numbers). Button <b>|x|</b>.</td></tr>
        <tr><td>calculus</td><td>With |x|, sign or a piecewise, calculus and solving treat the variable as real: d/dx |x| = sign(x),
          ∫ from −1 to 2 of |x| = 5/2, |x − 1| = 2 gives x = −1, 3. Limits look from both sides (lim |x|/x at 0 doesn't exist).
          Graphing draws each piece and leaves a gap where the function jumps.</td></tr>
      </table>
      <h3>Calculus structures</h3>
      <table class="mn-table">
        <tr><td>${code('integrate(f, x)')} ${code('integrate(f, x, a, b)')}</td><td>∫ indefinite or definite (button <b>∫</b>). For steps and + C use Symbolic's ∫ action.</td></tr>
        <tr><td>${code('diff(f, x)')} ${code('diff(f, x, n)')}</td><td>d/dx, n-th derivative (button <b>d/dx</b>).</td></tr>
        <tr><td>${code('limit(f, x, a)')}</td><td>Limit from both sides (button <b>lim</b>); one-sided limits: Symbolic's Limit action, Direction.</td></tr>
      </table>
      <h3>Vectors and matrices</h3>
      <table class="mn-table">
        <tr><td>${code('grad(f)')} ${code('div(F)')} ${code('curl(F)')} ${code('laplacian(f)')}</td><td>∇f, ∇·F, ∇×F, ∇²f in x, y, z; F = ${code('[P, Q, R]')}; other variables:
          ${code('div(F, [u, v])')}. Ω → Calculus; steps in Symbolic (∇ actions).</td></tr>
        <tr><td>${code('dot(a, b)')} ${code('cross(a, b)')}</td><td>Dot and cross product (units per component).</td></tr>
        <tr><td>${code('det')} ${code('inv')} ${code('transpose')} ${code('rank')} ${code('trace')} ${code('rref')}</td><td>Matrix functions; also ${code('A^-1')}, ${code('A*B')}, ${code('2A')}.</td></tr>
        <tr><td>${code('glaplacian(A)')} ${code('nlaplacian(A)')} ${code('transition(A)')}</td><td>A square matrix read as a graph: Laplacian D − A, normalized
          Laplacian I − D^(−½)AD^(−½), random-walk matrix D⁻¹A (D = row sums). ${code('transition([[0, 1, 1], [1, 0, 0], [1, 0, 0]])')} = [[0, 1/2, 1/2], [1, 0, 0], [1, 0, 0]].
          Symbolic draws them (Graph view and the graph actions).</td></tr>
        <tr><td>${code('incidence(A)')}</td><td>Vertices × edges: 1 at both ends of an undirected edge, −1 → +1 along a directed one.</td></tr>
        <tr><td>${code('dft(n)')} ${code('hadamard(n)')}</td><td>The n × n Fourier matrix (entries e^(−2πi·jk/n)) and Hadamard matrix (n = 1, 2, 4, 8, 16). ${code('dft(2) * [1, 2]')} = [[3], [−1]].</td></tr>
        <tr><td>${code('jacobian([f, g], [x, y])')}</td><td>All first partial derivatives: ${code('jacobian([x^2 y, sin(x)], [x, y])')} = [[2xy, x²], [cos x, 0]].</td></tr>
      </table>
      <h3>Other functions</h3>
      <table class="mn-table">
        <tr><td>${code('sin cos tan cot sec csc')}, ${code('asin acos atan acot asec acsc')}, ${code('atan2(y, x)')}</td><td>Trigonometry in the angle unit (Settings, or DEG/RAD/GRAD).</td></tr>
        <tr><td>${code('sinh cosh tanh coth sech csch')}, ${code('asinh acosh atanh')}</td><td>Hyperbolic functions.</td></tr>
        <tr><td>${code('exp')} ${code('ln')} ${code('log')} ${code('log2')} ${code('log10')} ${code('log(x, b)')}</td><td>Exponential and logarithms (log is base 10).</td></tr>
        <tr><td>${code('sqrt')} ${code('cbrt')} ${code('root(x, n)')}</td><td>Square, cube and n-th root.</td></tr>
        <tr><td>${code('sign')} ${code('floor')} ${code('ceil')} ${code('min')} ${code('max')}</td><td>Sign, rounding down/up, smallest/largest.</td></tr>
        <tr><td>${code('factorial')} or ${code('n!')}, ${code('binomial(n, k)')}, ${code('gamma')}</td><td>Factorial, binomial coefficient, Γ.</td></tr>
        <tr><td>${code('gcd')} ${code('lcm')} ${code('mod(a, b)')}</td><td>Greatest common divisor, least common multiple, remainder.</td></tr>
        <tr><td>${code('re')} ${code('im')} ${code('arg')} ${code('conj')}</td><td>Complex parts, argument (angle unit), conjugate.</td></tr>
        <tr><td>${code('erf')} ${code('erfc')}</td><td>Error function and its complement.</td></tr>
      </table>`,
      examples: [
        { title: 'Σ to infinity', expr: 'sum(1/n^2, n, 1, inf)', expect: '1.6449340668482264', note: 'π²/6' },
        { title: 'Alternating harmonic series', expr: 'sum((-1)^(n+1)/n, n, 1, inf)', expect: '0.6931471805599453', note: 'ln 2' },
        { title: 'Π of a sequence A_k', expr: 'prod(A_k, k, 1, 3)', expect: 'A_1*A_2*A_3' },
        { title: 'Wallis product', expr: 'prod(1 - 1/(4k^2), k, 1, inf)', expect: '0.6366197723675814', note: '2/π' },
        { title: 'A divergent sum', expr: 'sum(1/n, n, 1, inf)', expect: 'This sum diverges' },
        { title: 'Integral of a piecewise function', expr: 'integrate(piecewise(-x, x < 0, x, x >= 0), x, -1, 2)', expect: '2.5', note: 'that piecewise is |x|' },
        { title: 'Absolute value and modulus', expr: 'abs(-7) + abs(3 - 4i)', expect: '12' },
        { title: 'A limit that differs by side', expr: 'limit(abs(x)/x, x, 0)', expect: "The limit doesn't exist: from the left -1, from the right 1" },
        { title: 'Number theory', expr: 'binomial(5, 2) + gcd(12, 18) + lcm(4, 6) + mod(17, 5)', expect: '30', note: '10 + 6 + 12 + 2' },
      ] },
    { id: 'shortcuts', title: 'Keyboard shortcuts', html: `
      <table class="mn-table">
        <tr><td>Alt+1 … Alt+9</td><td>switch mode (in the order of the ☰ menu)</td></tr>
        <tr><td>Ctrl+H</td><td>show History in the side panel, or hide the panel</td></tr>
        <tr><td>Ctrl+M · Ctrl+P · Ctrl+Q · Ctrl+R · Ctrl+L</td><td>memory store · add · subtract · recall · clear</td></tr>
        <tr><td>Ctrl+Shift+D</td><td>clear the history</td></tr>
        <tr><td>Ctrl+E</td><td>switch Scientific and Symbolic between the Text and Equation views</td></tr>
        <tr><td>Ctrl+,</td><td>Settings</td></tr>
        <tr><td>F1 · Esc</td><td>open this manual (its own window) · close a menu or clear the expression (in the manual window: close it)</td></tr>
        <tr><td>Enter · Esc</td><td>keypad modes: = · clear; equation editor: Done · Cancel</td></tr>
        <tr><td>F9 · @</td><td>keypad modes: ± (negate) · square root</td></tr>
        <tr><td>Ctrl+Delete</td><td>keypad modes: clear the entry</td></tr>
        <tr><td>Alt+↑ · Alt+↓</td><td>keep on top (mini) · back to the full window</td></tr>
        <tr><td>Arrow keys on a resize bar</td><td>change the left column's width (double-click: default)</td></tr>
      </table>` },
    { id: 'units', title: 'Units', mode: 'conversion', html: `
      <p>Every mode except Programmer and Date calculates with units. <b>A unit is a word right after a number or a closing
      bracket:</b> ${code('5 V')}, ${code('1kHz')}, ${code('4.7 kΩ')}, ${code('9.81 m/s^2')}, ${code('(x + 3) m')}. Single letters are
      units only for SI symbols (m s g A V W J N C F H T K L S Ω); any other letter stays a variable (${code('2a')} is 2·a). A word on
      its own, or after ${code('*')}, is a variable: ${code('2*m')} multiplies by a variable named m, ${code('3m')} is 3 metres.
      x, y, z, t, r, θ, φ, w, e, i and π are never units.</p>
      <p><b>Results</b> come in the SI unit with the best prefix (${code('5 V / 4.7 kΩ')} → 1.0638 mA). End with
      ${code('to')} and a unit for another one: ${code('… to µA')}. Adding different kinds of unit is an error ("Can't add a length (m) and a time (s)"),
      and so is a unit inside sin, ln and friends. Memory, history, ans and variables keep the unit (${code('R = 4.7 kΩ')}).</p>
      <p><b>Scientific:</b> the Units ▾ menu inserts common units and ${code('to')}. <b>Symbolic:</b> units are factors — solve
      ${code('5 V = I*4.7 kΩ to mA')} gives I = 50/47 mA; derivatives and integrals carry them. <b>Graphing:</b> x (or t) carries
      the x-axis unit and each row is converted to the y-axis unit; ⚙ Graph settings shows the inferred units and lets you set
      them (ranges accept ${code('20 ms')}); ticks get SI prefixes, a row in another unit shows an error, a slider can have a unit,
      and a dB axis is relative to the y unit (dBV).</p>
      <p><b>Any unit (Conversion):</b> write a quantity, do arithmetic with it, and say what you want it in with ${code('to')},
      ${code('in')} or ${code('→')}. Units multiply, divide and take powers like numbers: ${code('km/h')}, ${code('N*m')},
      ${code('m/s^2')}, ${code('kg*m^2')}. Prefixes work on every unit (${code('mA')}, ${code('kΩ')} or ${code('kohm')},
      ${code('µF')} or ${code('uF')}, ${code('GHz')}), and so do named constants such as ${code('c')} (speed of light) and
      ${code('planck_constant')}. Units that don't match say so ("Can't convert m to s"). Without a target the answer is in SI,
      plus a version with a prefix (${code('1 kWh')} → 3600000 J, 3.6 MJ).</p>
      <p><b>Temperatures:</b> ${code('100 degC to degF')} converts a temperature; a temperature <i>difference</i> is
      ${code('delta_degC')} in Conversion (10 °C warmer is 18 °F warmer). Inside a compound unit °C and °F are always differences:
      ${code('5 W * 62 °C/W')} is a rise of 310 K, and ${code('10 mV/°C')} equals 10 mV/K.</p>
      <p><b>Mils:</b> ${code('mil')} is a thousandth of an inch (0.0254 mm), the same as ${code('thou')}; it is not the angle.</p>
      <p><b>Physics:</b> type each known value with its unit (${code('36 km/h')}, ${code('2 mA')}, ${code('25 degC')}); a bare
      number uses the unit shown beside the field, and ${code('4.7k')} means 4.7 k of that unit. "Answer in" picks the unit of the
      result (${code('kΩ')}, ${code('mph')}, ${code('L')}). Values are converted to SI before solving, so mixed units are fine.</p>
      <p><b>Constants</b> Use and + Variable keep the unit (G = 6.6743e-11 m^3*kg^-1*s^-2), and Physics fields accept such variables.</p>`,
      examples: [
        { title: 'Distance from speed and time', expr: '60 mph * 2 hour to km', expect: '193.12128 km' },
        { title: 'Average power', expr: '1 kWh / (3 hour) to W', expect: '333.333333333333 W' },
        { title: 'Power in a resistor', expr: '(5 V)^2 / (50 ohm) to mW', expect: '500 mW' },
        { title: 'Free fall for 2 s', expr: '9.81 m/s^2 * 2 s to km/h', expect: '70.632 km/h' },
        { title: 'Wavelength of 2.4 GHz', expr: 'c / (2.4 GHz) to cm', expect: '12.4913524166667 cm' },
        { title: 'LC resonance', expr: '1 / (2 * pi * (10 mH * 100 nF)^0.5) to kHz', expect: '5.0329212104487 kHz' },
        { title: 'Temperature difference', expr: '10 delta_degC to delta_degF', expect: '18 Δ°F' },
        { title: 'Temperature rise from thermal resistance', expr: '5 W * 62 °C/W', expect: '310 K' },
        { title: 'Copper trace width', expr: '10 mil to mm', expect: '0.254 mm' },
        { title: "Ohm's law in Scientific", mode: 'scientific', expr: '5 V / 4.7 kΩ to mA', expect: '1.0638297872340425 mA' },
        { title: 'Energy in a capacitor', mode: 'scientific', expr: '0.5 * 100 µF * (12 V)^2', expect: '7.2 mJ' },
        { title: 'Kinetic energy', mode: 'scientific', expr: '0.5 * 1200 kg * (100 km/hour)^2 to kJ', expect: '462.962962962963 kJ' },
        { title: 'Solve for a current', mode: 'symbolic', action: 'solve', expr: '5 V = I*4.7 kΩ to mA', expect: 'I = (50/47) mA' },
        { title: 'Charge from a constant current', mode: 'symbolic', action: 'integral', expr: '2 mA', opts: { var: 't' }, expect: '(2*t) mA + C' },
        { title: 'Mains voltage over time', mode: 'graphing', expr: ['325 V sin(2π 50 Hz t)'], opts: { view: { xmin: 0, xmax: 0.04, ymin: -400, ymax: 400 } },
          expect: 'function', note: 't in seconds, ticks in ms and V' },
        { title: 'Current sweep with a resistor slider', mode: 'graphing', expr: ['R x'], opts: { units: { x: 'mA' }, sliders: { R: 'kΩ' },
          view: { xmin: 0, xmax: 10, ymin: 0, ymax: 12 } }, expect: 'function', note: 'R has the unit kΩ: y = R·x in V' },
      ] },
    { id: 'standard', title: 'Standard', mode: 'standard', html: `
      <p>A Windows-style keypad calculator with normal operator precedence (2 + 3 × 4 = 14). Type or click; Enter or = evaluates,
      the live preview shows the result as you type. MS, M+, M−, MR, MC (Ctrl+M/P/Q/R/L) work with the Memory list.</p>`,
      examples: [
        { title: 'Operator precedence', expr: '2 + 3 × 4', expect: '14' },
        { title: 'Percent, as on Windows', expr: '200 - 25%', expect: '150', note: '200 minus 25 % of 200' },
        { title: 'Roots and squares', expr: '√16 + 3²', expect: '13' },
      ] },
    { id: 'scientific', title: 'Scientific', mode: 'scientific', html: `
      <p>Functions (all listed under Functions), structures (fraction, power, |x|, piecewise { ⋮, Σ, Π, ∞, ∫, lim, d/dx…), the Trigonometry and Function menus, 2nd/hyp, and DEG/RAD/GRAD
      and F-E buttons for the angle unit and scientific notation. Results are exact where possible and shown to the chosen precision.
      <b>Ω</b> docks the equation palette under the field (123 keypad, functions, calculus, conditions, Greek, constants, units).</p>`,
      examples: [
        { title: 'Logarithms', expr: 'log(1000) + ln(e^2) + log2(8)', expect: '8' },
        { title: 'Complex numbers', expr: '(2 + 3i)(1 - i)', expect: '5 + i' },
        { title: 'Sum of squares', expr: 'sum(n^2, n, 1, 10)', expect: '385' },
        { title: 'Infinite product (no closed form)', expr: 'prod(1 + 1/k^2, k, 1, inf)', expect: '3.676077910374978', note: 'sinh(π)/π' },
        { title: 'Conditionally convergent sum', expr: 'sum(sin(n)/n, n, 1, inf)', expect: '1.0707963267948966', note: '(π − 1)/2' },
        { title: 'Definite integral', expr: 'integrate(x^2, x, 0, 3)', expect: '9' },
        { title: 'Limit', expr: 'limit(sin(x)/x, x, 0)', expect: '1' },
        { title: 'Matrix inverse', expr: '[[1, 2], [3, 4]]^-1', expect: '[[-2, 1], [3/2, -1/2]]' },
        { title: 'Factorial and gamma', expr: '5! + gamma(5)', expect: '144' },
      ] },
    { id: 'graphing', title: 'Graphing', mode: 'graphing', html: `
      <p>Desmos-style rows: type ${code('y = f(x)')}, ${code('x = f(y)')}, ${code('r = f(θ)')}, ${code('(x(t), y(t))')}, a point
      ${code('(a, b)')}, an implicit curve ${code('F(x, y) = G(x, y)')}, ${code('z = f(x, y)')} or ${code('w = f(z)')}. Unknown letters
      become sliders (▶ animates). Points shows roots, minima, maxima and intersections. Drag to pan, scroll to zoom, ⌂ resets.</p>
      <p><b>⚙ Graph settings</b> chooses 2D or 3D and the coordinate system — 2D: rectangular, polar, complex plane; 3D: rectangular,
      cylindrical, spherical — with that system's ranges (each field's tooltip names its default) and, in rectangular 2D,
      log and dB axes. A bare expression reads by the system: polar ${code('f(θ)')} is r = f(θ); cylindrical ${code('f(r, θ)')} is
      z = f(r, θ); spherical ${code('f(θ, φ)')} is r = f(θ, φ) (θ from +z, φ around it).</p>
      <p><b>Entering θ, φ and friends:</b> the chips above the rows hold the current coordinate system's variables
      (polar: θ, t; cylindrical: r, θ, z; spherical: θ, φ …) plus π, √, ^, |x| and brackets, and insert at the cursor. You can also
      type the words: ${code('3theta')} is 3θ, ${code('phi')} is φ. <b>✎</b> opens a row in the equation editor (fractions, roots, powers,
      Greek letters drawn in 2D); the graph follows as you edit, Done keeps it and Cancel or Esc puts it back. <b>Text / Math</b> in the
      toolbar switches the rows between text you type into and math drawn in 2D (click a row to edit it).</p>`,
      examples: [
        { title: 'Roots, minimum and intersections', expr: ['x^2 - 4', 'x'], expect: 'function,function', note: 'Points marks them' },
        { title: 'Sliders', expr: ['a sin(b x)'], expect: 'function', note: 'a and b become sliders' },
        { title: 'Implicit ellipse', expr: ['x^2/9 + y^2/4 = 1'], expect: 'implicit' },
        { title: 'Piecewise step', expr: ['piecewise(1, 0 <= x < 1, 0)', 'piecewise(-x, x < 0, x, x >= 0)'], expect: 'function,function',
          note: 'a gap where the step jumps; |x| as two pieces is one line' },
        { title: 'Lissajous curve', expr: ['(cos(3t), sin(2t))'], expect: 'param2' },
        { title: 'Bode-style magnitude', expr: ['1/sqrt(1 + x^2)'], opts: { xscale: 'log', yscale: 'db20' }, expect: 'function',
          note: 'log x-axis, 20·log₁₀|y| in dB: −3 dB at x = 1' },
        { title: 'Polar rose', expr: ['sin(4θ)'], opts: { coords: 'polar' }, expect: 'polar' },
        { title: 'Domain colouring', expr: ['(z^2 - 1)/(z^2 + 1)'], opts: { coords: 'complex' }, expect: 'complex', note: 'zeros at ±1, poles at ±i' },
        { title: 'Saddle surface', expr: ['x^2 - y^2'], opts: { dim: '3d' }, expect: 'surface' },
        { title: 'Helix', expr: ['(cos(t), sin(t), t/4)'], opts: { dim: '3d' }, expect: 'param3' },
        { title: 'Paraboloid in a cylinder', expr: ['r^2/3 - 2', 'r = 2'], opts: { dim: '3d', coords: 'cyl' }, expect: 'cylz,cylr' },
        { title: 'Spherical lobes', expr: ['1 + cos(θ)^2'], opts: { dim: '3d', coords: 'sph' }, expect: 'sph' },
      ] },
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
    { id: 'programmer', title: 'Programmer', mode: 'programmer', html: `
      <p>Integers in BIN, OCT, DEC and HEX at BYTE, WORD, DWORD or QWORD size, signed or unsigned, with C operator precedence.
      Bitwise ${code('AND OR XOR NOT NAND NOR XNOR')}, shifts ${code('&lt;&lt; &gt;&gt;')} (arithmetic, logical or rotate) and ${code('ROL ROR')}.
      The bits view toggles single bits; the IEEE 754 view shows how a float is stored.</p>`,
      examples: [
        { title: 'Mask the high word', expr: 'DEADBEEF AND FFFF0000', opts: { base: 'HEX' }, expect: 'DEAD 0000' },
        { title: 'XOR in binary', expr: '1010 XOR 0110', opts: { base: 'BIN' }, expect: '1100' },
        { title: 'Signed overflow wraps', expr: '127 + 1', opts: { word: 'BYTE' }, expect: '-128' },
        { title: 'Rotate left', expr: '0x81 ROL 1', opts: { word: 'BYTE', signed: false }, expect: '3' },
      ] },
    { id: 'date', title: 'Date calculation', html: `
      <p>As in Windows Calculator: the <b>difference between dates</b> in years, months, weeks and days plus the total days, or
      <b>add or subtract</b> years, months and days. Adding a month to 31 January gives the last day of February.</p>` },
    { id: 'symbolic', title: 'Symbolic solver', mode: 'symbolic', html: `
      <p>Pick an action (or Auto), type the problem in text or equation view, and Solve. Answers are drawn as math with
      step-by-step working; Copy copies the text form. <b>Graph</b> adds the problem and its answer to Graphing, in 2D or 3D:
      a function and its derivative or integral, both sides of an equation (the solutions are where they cross), each equation of
      an x, y system, a function of x and y as a surface, an ODE solution (its constants become sliders). The line under the
      answer says what it will send, or why it can't graph (a matrix, or no x, y or t). <b>Stop</b> (or Esc) ends a calculation
      that takes too long. Hover an action for what it does.
      The structures row has |x|, piecewise { ⋮, Σ, Π and ∞, and Ω docks the full equation palette under the field; every function from the Functions section works in the input.</p>` },
    { id: 'sy-solve', title: 'Solve', sub: true, mode: 'symbolic', examples: [
      { title: 'Quadratic', action: 'solve', expr: 'x^2 - 5x + 6 = 0', expect: 'x = 3, x = 2' },
      { title: 'System of equations', action: 'solve', expr: 'x + y = 3, x - y = 1', expect: 'x = 2, y = 1' },
      { title: 'Inequality', action: 'solve', expr: 'x^2 < 4', expect: '-2 < x < 2' },
      { title: 'Absolute value equation', action: 'solve', expr: 'abs(x - 1) = 2', expect: 'x = -1, x = 3' },
      { title: 'Piecewise equation', action: 'solve', expr: 'piecewise(-x, x < 0, x^2, x >= 0) = 4', expect: 'x = -4, x = 2' },
    ] },
    { id: 'sy-algebra', title: 'Simplify, expand, factor', sub: true, mode: 'symbolic', examples: [
      { title: 'Simplify', action: 'simplify', expr: 'sin(x)^2 + cos(x)^2', expect: '1' },
      { title: 'Expand', action: 'expand', expr: '(x + 1)^3', expect: 'x^3 + 3*x^2 + 3*x + 1' },
      { title: 'Factor', action: 'factor', expr: 'x^2 - 5x + 6', expect: '(x - 3)*(x - 2)' },
      { title: 'Partial fractions', action: 'apart', expr: '1/(x^2 - 1)', expect: '-1/(2*(x + 1)) + 1/(2*(x - 1))' },
      { title: 'Product of a sequence', action: 'simplify', expr: 'prod(A_k, k, 1, n)', expect: 'prod(A_k, k, 1, n)', note: 'A_k is the k-th term' },
    ] },
    { id: 'sy-calculus', title: 'Derivative, integral, limit, series', sub: true, mode: 'symbolic', examples: [
      { title: 'Derivative (product rule)', action: 'derivative', expr: 'x^2 sin(x)', expect: 'x*(x*cos(x) + 2*sin(x))' },
      { title: 'Integral by parts', action: 'integral', expr: 'x e^x', expect: 'x*exp(x) - exp(x) + C' },
      { title: 'Definite integral', action: 'integral', expr: 'x^2', opts: { a: '0', b: '3' }, expect: '9' },
      { title: 'Integral of a piecewise function', action: 'integral', expr: 'piecewise(-x, x < 0, x, x >= 0)', opts: { a: '-1', b: '2' }, expect: '5/2' },
      { title: 'Derivative of |x|', action: 'derivative', expr: 'abs(x)', expect: 'sign(x)' },
      { title: 'Limit (L\'Hôpital)', action: 'limit', expr: 'sin(x)/x', opts: { point: '0' }, expect: '1' },
      { title: 'Taylor series', action: 'series', expr: 'e^x', opts: { point: '0', order: '4' }, expect: 'x^3/6 + x^2/2 + x + 1' },
    ] },
    { id: 'sy-transforms', title: 'Laplace, Fourier, Z', sub: true, mode: 'symbolic', examples: [
      { title: 'Laplace transform', action: 'laplace', expr: 't^2 e^(-3t)', opts: { var: 't' }, expect: '2/(s + 3)^3' },
      { title: 'Damped sine', action: 'laplace', expr: 'sin(3t) e^(-2t)', opts: { var: 't' }, expect: '3/((s + 2)^2 + 9)' },
      { title: 'Inverse Laplace', action: 'ilaplace', expr: '1/(s^2 + 4)', opts: { var: 's' }, expect: 'sin(2*t)/2' },
      { title: 'Fourier transform', action: 'fourier', expr: 'e^(-x^2)', opts: { var: 'x' }, expect: 'sqrt(pi)*exp(-pi^2*k^2)' },
      { title: 'Z-transform', action: 'ztransform', expr: '(1/2)^n', opts: { var: 'n' }, expect: '2*z/(2*z - 1)' },
    ] },
    { id: 'sy-matrices', title: 'Matrices', sub: true, mode: 'symbolic', examples: [
      { title: 'Determinant', action: 'det', expr: '[[1, 2], [3, 4]]', expect: '-2' },
      { title: 'Inverse', action: 'inverse', expr: '[[1, 2], [3, 4]]', expect: '[[-2, 1], [3/2, -1/2]]' },
      { title: 'Reduced row echelon form', action: 'rref', expr: '[[1, 2, 3], [4, 5, 6]]', expect: '[[1, 0, -1], [0, 1, 2]]' },
      { title: 'Eigenvalues', action: 'eigen', expr: '[[2, 1], [1, 2]]', expect: 'λ = 3; λ = 1' },
    ] },
    { id: 'sy-graph', title: 'Graph a matrix', sub: true, mode: 'symbolic', html: `
      <p>Any square matrix of numbers, up to 16 × 16, can be read as a network: <b>row i, column j</b> not zero means an edge from
      vertex i <b>to</b> vertex j, with that number as its weight. Pick <b>Graph view</b> (or one of the graph transforms next to it) and
      each result card shows three views of the same matrix: the matrix, the <b>diagram</b> (vertices 1…n on a circle) and the
      coloured <b>grid</b>.</p>
      <ul>
        <li><b>Diagram</b>: arrows for one-way edges, two curved arrows when both directions exist, plain lines when every stage is
        symmetric (an undirected graph), a small loop for a diagonal entry. Weights other than 1 are written on the edge; negative ones
        are dashed. Hover a vertex to see only its edges.</li>
        <li><b>Grid</b>: darker means a larger value, the second colour means negative. <b>Order ▾</b> sorts the rows and columns
        (and the vertices around the circle) <b>By connections</b> or into <b>Clusters</b>, so groups show up as blocks along the
        diagonal; or drag a row header onto another to move that vertex. One order applies to every stage.</li>
        <li><b>Apply to result ▾</b> runs the next transform on that card's matrix and adds a stage below it (a transform on an
        earlier card replaces the stages after it). A transform run with Go shows the typed matrix as Stage 1 and the result as Stage 2.</li>
        <li><b>What changed</b>: from the second stage on, new edges are green, edges that are gone are red and dashed, changed weights
        amber. <b>▶ Play</b> animates the change; the slider next to it scrubs back and forth.</li>
        <li><b>Click a grid cell</b> to see where that entry came from: for a product the row and column it multiplies, written out
        (and for Aᵏ the walks it counts, lit up in the diagram); for a Laplacian or transition matrix the rule that made it.</li>
      </ul>
      <p>A matrix with letters in it still gets its answer, with "The graph needs numbers" instead of a drawing; units too ("The graph
      needs plain numbers"). The transforms are explained in <b>Matrix transforms</b>, next.</p>` },
    { id: 'sy-mtransforms', title: 'Matrix transforms', sub: true, mode: 'symbolic', html: `
      <p>Common matrix transforms: a definition, what it means in plain English, what it's used for, and two examples to try. The
      graph ones (Aᵏ, Laplacians, transition, change of basis) are also Symbolic actions that draw their result as a graph; the
      geometry ones (rotation, scaling, shear, homography) act on points and stand on their own. The functions ${code('glaplacian')},
      ${code('nlaplacian')}, ${code('transition')}, ${code('incidence')}, ${code('dft')}, ${code('hadamard')} and ${code('jacobian')}
      work in every mode.</p>
      <h4>Matrix exponentiation</h4>
      <p><b>Definition:</b> <span data-math="A^k = A\\cdot A\\cdots A\\ (k\\text{ times}),\\quad e^A = \\sum_{n=0}^{\\infty} \\frac{A^n}{n!}"></span></p>
      <p><b>In plain English:</b> multiply the matrix by itself k times. For a graph, entry (i, j) of Aᵏ counts the walks of exactly k steps from i to j.
      The matrix exponential e^A adds up all the powers, the way eˣ does for numbers.</p>
      <p><b>Used for:</b> counting paths, Markov chains after k steps, solving linear differential equations (e^(At)).</p>
      <div data-examples="mexp"></div>
      <h4>Transpose</h4>
      <p><b>Definition:</b> <span data-math="(A^{\\mathsf T})_{ij} = a_{ji}"></span></p>
      <p><b>In plain English:</b> rows become columns. In a graph every arrow turns around.</p>
      <p><b>Used for:</b> "who points at me" instead of "who do I point at", symmetric matrices (Aᵀ = A), least squares (AᵀA).</p>
      <div data-examples="transpose"></div>
      <h4>Graph Laplacian</h4>
      <p><b>Definition:</b> <span data-math="L = D - A,\\quad D = \\operatorname{diag}(\\text{row sums of }A)"></span></p>
      <p><b>In plain English:</b> each vertex's degree on the diagonal, and −1 (minus the weight) for every edge. Its rows add up to zero.</p>
      <p><b>Used for:</b> how well a network is connected (the number of zero eigenvalues is the number of separate pieces), diffusion and
      heat flow on a network, electrical circuits (Kirchhoff), spectral clustering.</p>
      <div data-examples="laplacian"></div>
      <h4>Rotation matrix</h4>
      <p><b>Definition:</b> <span data-math="R(\\theta) = \\begin{pmatrix}\\cos\\theta & -\\sin\\theta\\\\ \\sin\\theta & \\cos\\theta\\end{pmatrix}"></span></p>
      <p><b>In plain English:</b> turns every point around the origin by the angle θ, counter-clockwise, without changing distances.</p>
      <p><b>Used for:</b> computer graphics, robotics, rotating coordinates in physics.</p>
      <div data-examples="rotation"></div>
      <h4>Scaling matrix</h4>
      <p><b>Definition:</b> <span data-math="S = \\begin{pmatrix}s_x & 0\\\\ 0 & s_y\\end{pmatrix}"></span></p>
      <p><b>In plain English:</b> stretches x by sₓ and y by s_y. Areas grow by sₓ·s_y, its determinant.</p>
      <p><b>Used for:</b> resizing shapes, changing units on each axis, zooming.</p>
      <div data-examples="scaling"></div>
      <h4>Shear matrix</h4>
      <p><b>Definition:</b> <span data-math="H = \\begin{pmatrix}1 & k\\\\ 0 & 1\\end{pmatrix}"></span></p>
      <p><b>In plain English:</b> slides each point sideways by k times its height, like pushing the top of a deck of cards. Areas don't change (determinant 1).</p>
      <p><b>Used for:</b> italic text, slanted shapes in graphics, row operations in elimination.</p>
      <div data-examples="shear"></div>
      <h4>Discrete Fourier Transform matrix</h4>
      <p><b>Definition:</b> <span data-math="F_{jk} = \\omega^{jk},\\quad \\omega = e^{-2\\pi i/n}"></span> (${code('dft(n)')}, unnormalized)</p>
      <p><b>In plain English:</b> multiplying a list of n samples by F gives how much of each frequency is in it.</p>
      <p><b>Used for:</b> signal and audio processing, spectra, filtering, fast multiplication (FFT).</p>
      <div data-examples="dft"></div>
      <h4>Hadamard transform</h4>
      <p><b>Definition:</b> <span data-math="H_1 = (1),\\quad H_{2n} = \\begin{pmatrix}H_n & H_n\\\\ H_n & -H_n\\end{pmatrix}"></span> (${code('hadamard(n)')}, n = 1, 2, 4, 8, 16)</p>
      <p><b>In plain English:</b> a square of +1 and −1 whose rows are all at right angles to each other: sums and differences of the inputs.</p>
      <p><b>Used for:</b> error-correcting codes, quantum computing (the Hadamard gate), fast transforms in image compression.</p>
      <div data-examples="hadamard"></div>
      <h4>Change of basis</h4>
      <p><b>Definition:</b> <span data-math="A' = T\\,A\\,T^{-1}"></span> (T invertible)</p>
      <p><b>In plain English:</b> the same linear map, described in different coordinates. A and T·A·T⁻¹ have the same eigenvalues, determinant and trace.</p>
      <p><b>Used for:</b> diagonalizing a matrix (choosing T from eigenvectors), switching between coordinate systems, relabelling a graph's vertices (T a permutation).</p>
      <div data-examples="basis"></div>
      <h4>Normalized Laplacian</h4>
      <p><b>Definition:</b> <span data-math="\\mathcal L = I - D^{-1/2} A\\, D^{-1/2}"></span></p>
      <p><b>In plain English:</b> the Laplacian scaled so that busy vertices don't dominate: each edge counts −a_ij/√(dᵢ·dⱼ). Its eigenvalues lie between 0 and 2.</p>
      <p><b>Used for:</b> spectral clustering, comparing networks of different sizes, random walks.</p>
      <div data-examples="nlaplacian"></div>
      <h4>Incidence matrix</h4>
      <p><b>Definition:</b> one row per vertex, one column per edge; an undirected edge has 1 at both ends, a directed edge −1 at its tail and +1 at its head (${code('incidence(A)')}).</p>
      <p><b>In plain English:</b> lists which vertices each edge touches. For an undirected graph, B·Bᵀ = D + A; for a directed one, B·Bᵀ is the Laplacian of the graph with each arrow taken as a line (a pair i → j, j → i counts twice).</p>
      <p><b>Used for:</b> circuits and flow networks (Kirchhoff's current law is B·i = 0), graph algorithms, finite elements.</p>
      <div data-examples="incidence"></div>
      <h4>Transition matrix</h4>
      <p><b>Definition:</b> <span data-math="P = D^{-1} A"></span> (each row divided by its sum)</p>
      <p><b>In plain English:</b> the chance of moving from i to j in one random step. Each row adds up to 1 (a vertex with no way out keeps a row of zeros).</p>
      <p><b>Used for:</b> Markov chains, PageRank, random walks; Pᵏ gives the chances after k steps.</p>
      <div data-examples="transition"></div>
      <h4>Jacobian matrix</h4>
      <p><b>Definition:</b> <span data-math="J_{ij} = \\frac{\\partial f_i}{\\partial x_j}"></span> (${code('jacobian([f, g], [x, y])')})</p>
      <p><b>In plain English:</b> all the first partial derivatives of several functions at once: the best linear approximation of a map near a point.</p>
      <p><b>Used for:</b> changing variables in integrals (its determinant), Newton's method for systems, robot arm kinematics, stability of equilibria.</p>
      <div data-examples="jacobian"></div>
      <h4>Homography / projective transform</h4>
      <p><b>Definition:</b> a 3×3 matrix H acting on [x, y, 1]: <span data-math="(x', y') = \\left(\\frac{u}{w}, \\frac{v}{w}\\right),\\quad \\begin{pmatrix}u\\\\v\\\\w\\end{pmatrix} = H \\begin{pmatrix}x\\\\y\\\\1\\end{pmatrix}"></span></p>
      <p><b>In plain English:</b> moves, turns, stretches and also tilts the plane in perspective; divide by the last number w to get the point back.
      With a bottom row [0, 0, 1] it is an ordinary move/rotate/scale (an affine map).</p>
      <p><b>Used for:</b> stitching photos into panoramas, straightening a photographed page, augmented reality, camera calibration.</p>
      <div data-examples="homography"></div>`, examples: [
      { group: 'mexp', title: 'Walks of length 2 in a 2-cycle', action: 'power', expr: '[[0, 1], [1, 0]]', opts: { k: '2' }, expect: '[[1, 0], [0, 1]]', note: 'back home in two steps' },
      { group: 'mexp', title: 'Matrix exponential of a nilpotent matrix', action: 'simplify', expr: 'exp([[0, 1], [0, 0]])', expect: '[[1, 1], [0, 1]]', note: 'I + A, since A² = 0' },
      { group: 'transpose', title: 'Reverse every edge', action: 'transpose', expr: '[[0, 1, 1], [0, 0, 1], [0, 0, 0]]', expect: '[[0, 0, 0], [1, 0, 0], [1, 1, 0]]' },
      { group: 'transpose', title: 'Rows become columns', action: 'transpose', expr: '[[1, 2, 3], [4, 5, 6]]', expect: '[[1, 4], [2, 5], [3, 6]]' },
      { group: 'laplacian', title: 'Path 1 – 2 – 3', action: 'glaplacian', expr: '[[0, 1, 0], [1, 0, 1], [0, 1, 0]]', expect: '[[1, -1, 0], [-1, 2, -1], [0, -1, 1]]' },
      { group: 'laplacian', title: 'Triangle', action: 'glaplacian', expr: '[[0, 1, 1], [1, 0, 1], [1, 1, 0]]', expect: '[[2, -1, -1], [-1, 2, -1], [-1, -1, 2]]' },
      { group: 'rotation', title: 'Rotate (1, 0) by 90°', action: 'simplify', expr: '[[cos(pi/2), -sin(pi/2)], [sin(pi/2), cos(pi/2)]] * [1, 0]', expect: '[[0], [1]]' },
      { group: 'rotation', title: 'Rotate (2, 0) by 60°', action: 'simplify', expr: '[[cos(pi/3), -sin(pi/3)], [sin(pi/3), cos(pi/3)]] * [2, 0]', expect: '[[1], [sqrt(3)]]' },
      { group: 'scaling', title: 'Stretch x by 2 and y by 3', action: 'simplify', expr: '[[2, 0], [0, 3]] * [1, 1]', expect: '[[2], [3]]' },
      { group: 'scaling', title: 'Area grows by the determinant', action: 'det', expr: '[[2, 0], [0, 3]]', expect: '6' },
      { group: 'shear', title: 'Shear (1, 1) by k = 2', action: 'simplify', expr: '[[1, 2], [0, 1]] * [1, 1]', expect: '[[3], [1]]' },
      { group: 'shear', title: 'A shear keeps areas', action: 'det', expr: '[[1, 2], [0, 1]]', expect: '1' },
      { group: 'dft', title: 'Two samples: sum and difference', action: 'simplify', expr: 'dft(2) * [1, 2]', expect: '[[3], [-1]]' },
      { group: 'dft', title: 'A single spike has every frequency', action: 'simplify', expr: 'dft(4) * [1, 0, 0, 0]', expect: '[[1], [1], [1], [1]]' },
      { group: 'hadamard', title: 'Sum and difference', action: 'simplify', expr: 'hadamard(2) * [3, 1]', expect: '[[4], [2]]' },
      { group: 'hadamard', title: 'Rows at right angles: H·Hᵀ = n·I', action: 'simplify', expr: 'hadamard(4) * transpose(hadamard(4))', expect: '[[4, 0, 0, 0], [0, 4, 0, 0], [0, 0, 4, 0], [0, 0, 0, 4]]' },
      { group: 'basis', title: 'A 2-cycle in another basis', action: 'tsim', expr: '[[0, 1], [1, 0]]', opts: { T: '[[1, 1], [0, 1]]' }, expect: '[[1, 0], [1, -1]]' },
      { group: 'basis', title: 'Swap the axes', action: 'tsim', expr: '[[2, 0], [0, 3]]', opts: { T: '[[0, 1], [1, 0]]' }, expect: '[[3, 0], [0, 2]]' },
      { group: 'nlaplacian', title: 'A single edge', action: 'nlaplacian', expr: '[[0, 1], [1, 0]]', expect: '[[1, -1], [-1, 1]]' },
      { group: 'nlaplacian', title: 'Path 1 – 2 – 3', action: 'nlaplacian', expr: '[[0, 1, 0], [1, 0, 1], [0, 1, 0]]', expect: '[[1, -sqrt(2)/2, 0], [-sqrt(2)/2, 1, -sqrt(2)/2], [0, -sqrt(2)/2, 1]]' },
      { group: 'incidence', title: 'Path 1 – 2 – 3 (two edges)', action: 'simplify', expr: 'incidence([[0, 1, 0], [1, 0, 1], [0, 1, 0]])', expect: '[[1, 0], [1, 1], [0, 1]]' },
      { group: 'incidence', title: 'One arrow 1 → 2', action: 'simplify', expr: 'incidence([[0, 1], [0, 0]])', expect: '[[-1], [1]]' },
      { group: 'transition', title: 'Random walk from a hub', action: 'transition', expr: '[[0, 1, 1], [1, 0, 0], [1, 0, 0]]', expect: '[[0, 1/2, 1/2], [1, 0, 0], [1, 0, 0]]' },
      { group: 'transition', title: 'Path 1 – 2 – 3', action: 'transition', expr: '[[0, 1, 0], [1, 0, 1], [0, 1, 0]]', expect: '[[0, 1, 0], [1/2, 0, 1/2], [0, 1, 0]]' },
      { group: 'jacobian', title: 'Two functions of x and y', action: 'simplify', expr: 'jacobian([x^2 y, sin(x)], [x, y])', expect: '[[2*x*y, x^2], [cos(x), 0]]' },
      { group: 'jacobian', title: 'Polar coordinates', action: 'simplify', expr: 'jacobian([ρ cos(θ), ρ sin(θ)], [ρ, θ])', expect: '[[cos(θ), -ρ*sin(θ)], [sin(θ), ρ*cos(θ)]]', note: 'its determinant ρ is the ρ in ρ dρ dθ' },
      { group: 'homography', title: 'Move (1, 1) by (2, 3)', action: 'simplify', expr: '[[1, 0, 2], [0, 1, 3], [0, 0, 1]] * [1, 1, 1]', expect: '[[3], [4], [1]]', note: 'w = 1: the point (3, 4)' },
      { group: 'homography', title: 'A perspective tilt', action: 'simplify', expr: '[[1, 0, 0], [0, 1, 0], [1, 0, 1]] * [1, 2, 1]', expect: '[[1], [2], [2]]', note: 'divide by w = 2: the point (0.5, 1)' },
    ] },
    { id: 'sy-vector', title: 'Vector calculus (∇)', sub: true, mode: 'symbolic', html: `
      <p>A vector field is a column ${code('[P, Q, R]')} (the [P,Q,R] button, or Ω → Calculus). The actions <b>∇f</b> (gradient),
      <b>∇·F</b> (divergence), <b>∇×F</b> (curl) and <b>∇²f</b> (Laplacian) show every partial derivative; Auto runs them when you type
      ${code('div(F)')}, ${code('curl(F)')}, ${code('grad(f)')} or ${code('laplacian(f)')} — in the equation view ∇·, ∇×, ∇ and ∇². The variables are
      x, y, z (x and y for a function without z); name others in the Variables box (${code('u, v')}) or as a list: ${code('div(F, [u, v])')}.
      A variable F = [x^2 y, y z, x z] works as the field; variables named x, y or z are ignored inside these, since they are the coordinates.
      ${code('dot(a, b)')} and ${code('cross(a, b)')} work on plain vectors, here and in Scientific, units included.</p>`, examples: [
      { title: 'Divergence', action: 'div', expr: '[x^2 y, y z, x z]', expect: '2*x*y + x + z' },
      { title: 'Curl', action: 'curl', expr: '[x^2 y, y z, x z]', expect: '[[-y], [-z], [-x^2]]' },
      { title: 'Gradient', action: 'grad', expr: 'x^2 y z', expect: '[[2*x*y*z], [x^2*z], [x^2*y]]' },
      { title: 'Laplacian', action: 'laplacian', expr: 'x^2 + y^2 + z^2', expect: '6' },
      { title: 'Curl of a gradient is zero', action: 'auto', expr: 'curl(grad(x y z))', expect: '[[0], [0], [0]]' },
      { title: 'Other variables', action: 'div', expr: '[u^2, u v]', opts: { coords: 'u, v' }, expect: '3*u' },
      { title: 'Cross product (Scientific)', mode: 'scientific', expr: 'cross([1, 2, 3], [4, 5, 6])', expect: '[[-3], [6], [-3]]' },
      { title: 'Torque r × F with units', mode: 'scientific', expr: 'cross([0.5 m, 0, 0], [0, 20 N, 0])', expect: '[[0], [0], [10 J]]',
        note: 'N·m and J are the same unit' },
    ] },
    { id: 'sy-ode', title: 'Differential equations', sub: true, mode: 'symbolic', html: `
      <p>Primes mark derivatives (${code("y'")}, ${code("y''")}). Initial conditions go in their box or after the equation:
      ${code("y' + y = 4, y(0) = 2")}. ODE numeric needs every initial value and plots the solution; systems are separated by commas.</p>`,
      examples: [
        { title: 'Harmonic oscillator', action: 'ode', expr: "y'' + y = 0, y(0) = 0, y'(0) = 1", expect: 'sin(x)' },
        { title: 'First order with a condition', action: 'auto', expr: "y + y' = 4, y(0) = 2", expect: '4 - 2*exp(-x)' },
        { title: 'Damped oscillator (numeric)', action: 'odenum', expr: "y'' = -0.2 y' - y", opts: { ics: "y(0) = 1, y'(0) = 0", t0: '0', t1: '20' },
          expect: 'y(20) ≈ 0.079116' },
      ] },
    { id: 'physics', title: 'Physics', html: `
      <p>About 200 formulas in 26 topics (mechanics, fluids, heat, waves, optics, electromagnetism, circuits, filters, RF, decibels).
      Search or pick one, choose the quantity to solve for with its radio button, and enter the others <b>with units</b>:
      ${code('36 km/h')}, ${code('2 mA')}, ${code('25 degC')}, or a bare number in the unit shown. ${code('4.7k')} means 4.7 k of the
      field's unit. "Answer in" converts the result (${code('kΩ')}, ${code('mph')}). Steps show the rearranged formula; filter formulas
      draw a Bode plot. Maxwell's equations and Kirchhoff's laws are reference pages.</p>` },
    { id: 'constants', title: 'Constants', html: `
      <p>All CODATA 2022 constants with units and uncertainty; the common ones first, with their symbols. Search by name, symbol or
      unit. <b>Copy</b> copies the value, <b>Use</b> inserts it into Scientific and <b>+ Variable</b> saves it as a variable
      (for example G = 6.6743e-11) in SI units.</p>` },
    { id: 'conversion', title: 'Conversion', mode: 'conversion', html: `
      <p>Pick a category and two units (⇅ swaps them); every unit of the category is listed below. The <b>Any unit</b> line converts
      between anything Pint knows: prefixes, compound units and temperatures.</p>`,
      examples: [
        { title: 'Miles per hour', expr: '60', opts: { category: 'speed', from: 'mile/hour', to: 'km/hour' }, expect: '96.56064' },
        { title: 'Boiling point', expr: '100', opts: { category: 'temperature', from: 'degree_Celsius', to: 'degree_Fahrenheit' }, expect: '212' },
        { title: 'Feet and inches', expr: '3 ft + 4 in to cm', expect: '101.6 cm' },
        { title: 'Ohm\'s law in units', expr: '4.7 kohm * 2 mA to V', expect: '9.4 V' },
      ] },
  ];
  const EXAMPLES = SECTIONS.flatMap((s) => (s.examples ?? []).map((e) => ({ ...e, mode: e.mode ?? s.mode, section: s.id })));

  // ── Applying an example to its mode (Try it) ───────────────────────────────
  const SY_FIELDS = ['var', 'coords', 'a', 'b', 'point', 'order', 'ics', 't0', 't1', 'k', 'T'];
  async function apply(ex) {
    Shell.setMode(ex.mode);
    const o = ex.opts ?? {};
    if (ex.mode === 'standard' || ex.mode === 'scientific') {
      const m = ex.mode === 'standard' ? Standard : Scientific;
      m.mi.setText(ex.expr); m.mi.focus();
    } else if (ex.mode === 'symbolic') {
      Symbolic.setAction(ex.action ?? 'auto');
      for (const k of SY_FIELDS) $('sy-' + k).value = o[k] ?? '';
      $('sy-dir').value = o.dir ?? '';
      Symbolic.mi.setText(ex.expr); Symbolic.mi.focus();
    } else if (ex.mode === 'graphing') {
      for (const id of ['xscale', 'yscale']) {
        const v = o[id] ?? 'linear';
        if ($(id).value !== v) { $(id).value = v; tiny.store.set(id, v); }
      }
      Graphing.setMode(o.dim ?? '2d'); Graphing.setCoords(o.coords ?? 'rect');
      Graphing.state.units = { x: '', y: '', z: '', ...(o.units ?? {}) };
      for (const [name, unit] of Object.entries(o.sliders ?? {})) Graphing.setSlider(name, { unit });
      Graphing.setRows(ex.expr); Graphing.resetView();
      if (o.view) { await Graphing.settled(); Graphing.setView(o.view); } // after the rows' units are known (equal axes)
    } else if (ex.mode === 'programmer') {
      Programmer.setView('keypad'); Programmer.setWord(o.word ?? 'QWORD'); Programmer.setSigned(o.signed ?? true);
      Programmer.setBase(o.base ?? 'DEC'); Programmer.clear();
      const input = Programmer.section.querySelector('.pg-input');
      input.value = ex.expr; input.focus();
    } else if (ex.mode === 'conversion') {
      if (o.category) return Conversion.set(o.category, o.from, o.to, ex.expr);
      $('cvText').value = ex.expr; $('cvText').focus();
      return Conversion.convertTyped();
    }
  }

  // The calculator window applies a Try it sent from the manual window (backend manualTry relays the index).
  const IN_WINDOW = !!window.MANUAL_WINDOW;
  if (!IN_WINDOW) tiny.api.on('manual-try', ({ index }) => { if (EXAMPLES[index]) apply(EXAMPLES[index]); });
  const tryIt = (ex) => (IN_WINDOW ? tiny.api.call('manualTry', { index: EXAMPLES.indexOf(ex) }) : apply(ex));

  // ── The view: mount(host) draws it (the manual window; the self-test draws one to inspect it) ─────────────
  const exprText = (ex) => (Array.isArray(ex.expr) ? ex.expr.join('\n') : ex.expr);
  const OPT_LABEL = { var: 'Variable', a: 'From', b: 'To', point: 'At', order: 'Order', dir: 'Direction', ics: 'Initial conditions',
    t0: 'From t', t1: 'to', dim: 'Graph', coords: 'Coordinates', xscale: 'X axis', yscale: 'Y axis', base: 'Base', word: 'Word',
    signed: 'Signed', category: 'Category', from: 'From', to: 'To' };
  const actionName = (id) => ({ auto: 'Auto', solve: 'Solve', simplify: 'Simplify', expand: 'Expand', factor: 'Factor', apart: 'Partial fractions',
    derivative: 'd/dx', integral: '∫', limit: 'Limit', series: 'Series', laplace: 'Laplace', ilaplace: 'Inverse Laplace', fourier: 'Fourier',
    ztransform: 'Z', det: 'Det', inverse: 'Inverse', rref: 'RREF', eigen: 'Eigen', ode: 'ODE', odenum: 'ODE numeric', transpose: 'Transpose',
    graphview: 'Graph view', power: 'Aᵏ', glaplacian: 'Graph Laplacian', nlaplacian: 'Normalized Laplacian', transition: 'Transition',
    tmul: 'T·A', tsim: 'T·A·T⁻¹', rank: 'Rank', grad: '∇f', div: '∇·F', curl: '∇×F', laplacian: '∇²f' }[id] ?? id);
  function card(ex) {
    const opts = Object.entries(ex.opts ?? {}).map(([k, v]) => `${OPT_LABEL[k] ?? k}: ${v === false ? 'unsigned' : v}`);
    if (ex.action) opts.unshift('Action: ' + actionName(ex.action));
    const copy = h('button', { textContent: 'Copy', title: 'Copy the expression',
      onclick: () => navigator.clipboard?.writeText(exprText(ex)).catch(() => {}) });
    const tryBtn = h('button', { className: 'accent', textContent: 'Try it', title: 'Fill this example into the calculator (it doesn\'t run until you do)',
      onclick: () => tryIt(ex) });
    const el = h('div', { className: 'mn-card' },
      h('div', { className: 'mn-card-head' }, h('span', { className: 'mn-card-title', textContent: ex.title }), h('span', { className: 'spacer' }), copy, tryBtn),
      h('pre', { className: 'mn-expr', textContent: exprText(ex) }),
      opts.length ? h('div', { className: 'mn-opts', textContent: opts.join(' · ') }) : '',
      h('div', { className: 'mn-expect', textContent: (ex.mode === 'graphing' ? 'Draws: ' : '→ ') + (ex.mode === 'graphing' ? kindsText(ex.expect) : ex.expect)
        + (ex.note ? ` (${ex.note})` : '') }));
    el.dataset.example = EXAMPLES.indexOf(ex);
    return el;
  }
  const KIND_TEXT = { function: 'y = f(x)', implicit: 'implicit curve', param2: 'parametric curve', param3: '3D curve', polar: 'polar r = f(θ)',
    complex: 'domain colouring', surface: 'surface z = f(x, y)', cylz: 'cylindrical z = f(r, θ)', cylr: 'cylindrical r = f(θ, z)', sph: 'spherical r = f(θ, φ)' };
  const kindsText = (k) => k.split(',').map((x) => KIND_TEXT[x] ?? x).join(' + ');
  // Returns the view's <section> with .show(id): scroll to a section and mark it in the contents.
  function mount(host) {
    const toc = h('nav', { className: 'mn-toc', 'aria-label': 'Manual contents' });
    const doc = h('article', { className: 'mn-doc' });
    const section = h('section', { className: 'manual' }, toc, doc);
    host.append(section);
    const show = (id) => {
      const target = section.querySelector('#mn-' + id);
      if (target) doc.scrollTo({ top: target.offsetTop - doc.offsetTop - 8 });
      for (const b of toc.children) b.classList.toggle('on', b.dataset.target === id);
    };
    toc.replaceChildren(...SECTIONS.map((s) => {
      const b = h('button', { className: s.sub ? 'sub' : '', textContent: s.title, onclick: () => show(s.id) });
      b.dataset.target = s.id;
      return b;
    }));
    doc.replaceChildren(...SECTIONS.map((s) => {
      const el = h('section', { className: 'mn-section' + (s.sub ? ' sub' : ''), id: 'mn-' + s.id }, h(s.sub ? 'h3' : 'h2', { textContent: s.title }));
      if (s.html) el.insertAdjacentHTML('beforeend', s.html);
      for (const m of el.querySelectorAll('[data-math]')) m.replaceWith(mathSpan(m.dataset.math)); // formulas drawn as math
      // An example with a group goes into its <div data-examples="group"> slot (one per transform), else at the end.
      for (const ex of EXAMPLES.filter((e) => e.section === s.id)) (ex.group && el.querySelector(`[data-examples="${ex.group}"]`) || el).append(card(ex));
      return el;
    }));
    return Object.assign(section, { show });
  }
  return { SECTIONS, EXAMPLES, apply, mount };
})();
