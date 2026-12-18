// Equation palette: one tabbed set of buttons shared by every equation field (Scientific, Symbolic, the Graphing
// editor). A button inserts calculator text in the Text view or LaTeX in the Equation view through the field's
// MathInput API ('#?' = empty box, caret goes there). Buttons with an example show it in their tooltip, and the
// self-test checks every example's result, so the hints can't drift from the calculator.
const Palette = (() => {
  const ins = (label, title, text, latex = text, example = null) => ({ label, title, text, latex, example });
  const ex = (expr, expect) => ({ expr, expect });
  const fn = (name, title, example) => ins(name, title, `${name}(#?)`, `\\${name}\\left(#?\\right)`, example); // \sin etc.
  const op = (name, title, example, label = name) => ins(label, title, `${name}(#?)`, `\\operatorname{${name}}\\left(#?\\right)`, example);
  const act = (label, title, action) => ({ label, title, act: action });
  const key = (k) => ins(k, `Digit ${k}`, k);
  const UNIT_EXAMPLE = { rad: ex('2 rad * 3', '6'), deg: ex('180 deg to rad', '3.141592653589793 rad') }; // angles are numbers in the angle unit
  const unit = (u) => ins(u, `Unit ${u} (after a number or ")")`, ' ' + u, unitLatex(u),
    UNIT_EXAMPLE[u] ?? ex(`2 ${u} * 3`, `6 ${u}`));
  const LABELS = { q_e: 'qₑ' }; // "e" is already Euler's number
  const greek = (letters) => letters.split(' ').map((g) => ins(g, `Greek letter ${g} (a name, like a variable)`, g));
  const COMMON = ['c', 'g_n', 'h', 'hbar', 'q_e', 'k_B', 'N_A', 'ε_0', 'μ_0', 'G']; // Constants rows by var name

  const TABS = [
    { id: '123', label: '123', buttons: [
      key('7'), key('8'), key('9'), ins('÷', 'Divide', '/', '\\div'), act('⌫', 'Delete backward', 'back'),
      key('4'), key('5'), key('6'), ins('×', 'Multiply', '*', '\\times'), act('Clear', 'Clear the field', 'clear'),
      key('1'), key('2'), key('3'), ins('−', 'Subtract', '-'), act('←', 'Move left', 'left'),
      key('0'), ins('.', 'Decimal point', '.'), ins('^', 'Power', '^(#?)', '^{#?}', ex('2^10', '1024')), ins('+', 'Add (plus)', '+'),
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
      op('asin', 'Inverse sine', ex('asin(1)', '1.5707963267948966')), op('acos', 'Inverse cosine', ex('acos(1)', '0')),
      op('atan', 'Inverse tangent', ex('atan(1)', '0.7853981633974483')),
      fn('sinh', 'Hyperbolic sine', ex('sinh(0)', '0')), fn('cosh', 'Hyperbolic cosine', ex('cosh(0)', '1')),
      fn('tanh', 'Hyperbolic tangent', ex('tanh(0)', '0')),
      fn('exp', 'Exponential eˣ', ex('exp(1)', '2.718281828459045')), fn('ln', 'Natural logarithm', ex('ln(e^2)', '2')),
      fn('log', 'Logarithm base 10', ex('log(1000)', '3')),
      ins('logₙ', 'Logarithm to any base: log(x, b)', 'log(#?, )', '\\log_{#?}\\left(#?\\right)', ex('log(8, 2)', '3')),
      op('log2', 'Logarithm base 2', ex('log2(1024)', '10')), op('sign', 'Sign: −1, 0 or 1', ex('sign(-3)', '-1')),
      ins('min', 'Smallest of the values', 'min(#?, )', '\\min\\left(#?,#?\\right)', ex('min(3, 1, 2)', '1')),
      ins('max', 'Largest of the values', 'max(#?, )', '\\max\\left(#?,#?\\right)', ex('max(4, 9)', '9')),
      ins('gcd', 'Greatest common divisor', 'gcd(#?, )', '\\gcd\\left(#?,#?\\right)', ex('gcd(12, 18)', '6')),
      ins('lcm', 'Least common multiple', 'lcm(#?, )', '\\operatorname{lcm}\\left(#?,#?\\right)', ex('lcm(4, 6)', '12')),
      ins('mod', 'Remainder: mod(a, b)', 'mod(#?, )', '\\operatorname{mod}\\left(#?,#?\\right)', ex('mod(17, 5)', '2')),
      op('gamma', 'Gamma function, Γ(n) = (n − 1)!', ex('gamma(5)', '24'), 'Γ'),
      ins('binomial', 'Binomial coefficient: binomial(n, k)', 'binomial(#?, )', '\\operatorname{binomial}\\left(#?,#?\\right)', ex('binomial(5, 2)', '10')),
      op('erf', 'Error function', ex('erf(0)', '0')),
      op('re', 'Real part', ex('re(3 + 4i)', '3')), op('im', 'Imaginary part', ex('im(3 + 4i)', '4')),
      op('arg', 'Argument (angle) of a complex number', ex('arg(i)', '1.5707963267948966')),
      op('conj', 'Complex conjugate', ex('conj(2 + i)', '2 - i'))] },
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
        '\\begin{cases}#?, & #? \\\\ #?, & #? \\\\ #?, & \\text{otherwise}\\end{cases}', ex('piecewise(5, 2 < 0, 7, 0 <= 2 < 1, 9)', '9')),
      ins('<', 'Less than', ' < ', '<', ex('piecewise(1, 2 < 3, 0)', '1')), ins('≤', 'Less than or equal', ' <= ', '\\le ', ex('piecewise(1, 3 <= 3, 0)', '1')),
      ins('>', 'Greater than', ' > ', '>', ex('piecewise(1, 2 > 3, 0)', '0')), ins('≥', 'Greater than or equal', ' >= ', '\\ge ', ex('piecewise(1, 3 >= 2, 0)', '1')),
      ins('a ≤ x < b', 'Interval', '#? <= x < ', '#?\\le x<#?', ex('piecewise(1, 0 <= 0.5 < 1, 0)', '1')),
      ins('and', 'Both conditions: And(a, b)', 'And(#?, )', '\\operatorname{And}\\left(#?,#?\\right)', ex('piecewise(1, And(2 > 0, 3 > 0), 0)', '1')),
      ins('or', 'Either condition: Or(a, b)', 'Or(#?, )', '\\operatorname{Or}\\left(#?,#?\\right)', ex('piecewise(1, Or(2 < 0, 3 > 0), 0)', '1'))] },
    { id: 'greek', label: 'Greek', buttons: greek('α β γ δ ε ζ η θ ι κ λ μ ν ξ ρ σ τ υ φ χ ψ ω Γ Δ Θ Λ Ξ Π Σ Φ Ψ Ω') },
    { id: 'constants', label: 'Constants', wide: true, buttons: () => [
      ins('π', 'Pi, 3.14159…', 'pi', '\\pi'), ins('e', "Euler's number", 'e'), ins('i', 'Imaginary unit', 'i'), ins('∞', 'Infinity', 'inf', '\\infty'),
      ...constantButtons(constantRows())],
      note: () => (constantButtons(constantRows()).length ? '' : 'Physical constants unavailable right now (see the Constants mode)'),
      load: () => (typeof Constants === 'undefined' ? null : Constants.ready) }, // the table loads on first use
    { id: 'units', label: 'Units', wide: true, buttons: [
      ...['V', 'mV', 'kV', 'A', 'mA', 'µA', 'Ω', 'kΩ', 'MΩ', 'W', 'mW', 'kW', 'Hz', 'kHz', 'MHz', 'GHz', 'F', 'µF', 'nF', 'pF', 'H', 'mH', 'µH',
        's', 'ms', 'µs', 'm', 'mm', 'km', 'g', 'kg', 'J', 'kJ', 'N', 'Pa', 'kPa', 'K', 'mol', 'rad', 'deg'].map(unit),
      ins('to', 'Convert the result: … to mA', ' to ', '\\;\\text{to}\\;', ex('5 V / 4.7 kΩ to mA', '1.0638297872340425 mA'))] },
  ];
  // CODATA constants with their units, from the Constants mode's table (inserted like Constants → Use)
  const constantRows = () => (typeof Constants === 'undefined' ? [] : Constants.rows);
  function constantButtons(rows) {
    return COMMON.map((v) => rows.find((r) => r.var === v)).filter((r) => r?.calc)
      .map((r) => ins(LABELS[r.var] ?? r.symbol, `${r.name}: ${r.calc}`, r.calc, MathInput.toLatex(r.calc)));
  }
  const tooltip = (b) => (b.example ? `${b.title}\nExample: ${b.example.expr} = ${b.example.expect}` : b.title);

  let saved = {};
  const ready = tiny.store.get('paletteTab').then((v) => { saved = v && typeof v === 'object' ? v : {}; });

  // hooks (a keypad mode): beforeInsert(button) runs before an insert (Scientific: after =, a digit starts over);
  // act(name) may handle 'clear'/'back' itself and return true (Scientific: Clear also clears the result line).
  function create(host, mi, { key: storeKey = null, onEnter = () => {}, extraTabs = [], hooks = {} } = {}) {
    const tabs = [...extraTabs, ...TABS];
    const strip = h('div', { className: 'pa-tabs', role: 'tablist' });
    const grid = h('div', { className: 'pa-grid', role: 'tabpanel' });
    const el = h('div', { className: 'palette' }, strip, grid);
    host.append(el);
    let current = null;
    function press(b) {
      if (!b.act) {
        if (b.replace) return mi.replaceWith(b.text, b.latex); // templates: one row = one shape
        hooks.beforeInsert?.(b);
        return mi.insert(b.text, b.latex);
      }
      if (hooks.act?.(b.act)) return;
      if (b.act === 'back') return mi.backspace();
      if (b.act === 'clear') { mi.clear(); return mi.focus(); }
      if (b.act === 'left' || b.act === 'right') return mi.move(b.act === 'left' ? -1 : 1);
      return onEnter();
    }
    function select(id, remember = true, loaded = false) {
      const tab = tabs.find((t) => t.id === id) ?? tabs.find((t) => t.id === 'basics');
      current = tab.id;
      for (const b of strip.children) b.setAttribute('aria-selected', String(b.dataset.tab === tab.id));
      grid.className = 'pa-grid' + (tab.id === '123' ? ' pa-keypad' : tab.wide ? ' pa-wide' : '');
      const buttons = typeof tab.buttons === 'function' ? tab.buttons() : tab.buttons;
      grid.replaceChildren(...buttons.map((b) => {
        const [base, sub] = b.label.length > 2 && b.label.includes('_') ? b.label.split('_') : [b.label]; // k_B: B drawn as a subscript
        const el = keep(h('button', { type: 'button', title: tooltip(b), onclick: () => press(b) }, base, ...(sub ? [h('sub', { textContent: sub })] : [])));
        if (b.act === 'enter') el.classList.add('accent');
        return el;
      }));
      const note = tab.note?.();
      if (note) grid.append(h('p', { className: 'pa-empty', textContent: note }));
      if (note && !loaded) tab.load?.()?.then(() => { if (current === tab.id) select(tab.id, false, true); }, () => {}); // once: no loop if still empty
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
    return { refresh: () => select(current, false) };
  }

  const fixed = () => TABS.flatMap((t) => (Array.isArray(t.buttons) ? t.buttons : []));
  const examples = () => fixed().filter((b) => b.example);
  // The buttons with these labels (first match), for the keypad modes' structure rows: one definition, no drift.
  const pick = (...labels) => labels.map((l) => fixed().find((b) => b.label === l) ?? fail(l));
  const fail = (l) => { throw new Error('No palette button ' + l); };
  return { create, TABS, examples, constantButtons, pick };
})();
