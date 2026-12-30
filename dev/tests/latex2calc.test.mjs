// Equation view <-> calculator text, checked end to end against the real Python helper.
//   node dev\tests\latex2calc.test.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { convertAsciiMathToLatex } from '../dl/mathlive/package/mathlive-ssr.min.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
await import('../../app/src/frontend/latex2calc.js');
const { latexToCalc, calcToLatex } = globalThis;
let failed = 0;
const ok = (name, pass, detail = '') => { if (!pass) failed++; console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${pass ? '' : '  ' + detail}`); };

// 1. LaTeX (as MathLive / keypads / structures produce it) -> expected calculator text
const R = String.raw;
const cases = [
  [R`\frac{1}{2}+\sqrt{3}`, '((1)/(2))+sqrt(3)'],
  [R`\sqrt[3]{8}`, 'root(8, 3)'],
  ['x^{2}+2x', 'x^2+2x'],
  ['x^{10}', 'x^(10)'],
  ['x_{1}+\\mu_0', 'x_1+μ_0'],
  [R`\alpha+\beta`, 'α+β'],
  [R`\pi r^2`, 'pi r^2'],
  [R`2\pi f`, '2pi f'],
  [R`\sin\left(30\right)`, 'sin(30)'],
  [R`\sin x`, 'sin(x)'],
  [R`\sin 2x`, 'sin(2x)'],
  [R`\sin^{-1}\left(1\right)`, 'asin(1)'],
  [R`\sin^2x+\cos^2x`, '(sin(x))^(2)+(cos(x))^(2)'],
  [R`\ln\left(e^{3}\right)`, 'ln(e^3)'],
  [R`\log_{2}\left(8\right)`, 'log(8, 2)'],
  [R`\log\left(100\right)`, 'log(100)'],
  [R`\left|x-3\right|`, 'abs(x-3)'],
  ['|x|', 'abs(x)'],
  [R`\lfloor 2.7\rfloor`, 'floor(2.7)'],
  ['5!', '5!'],
  [R`2\times3\div4`, '2*3/4'],
  [R`3\cdot4`, '3*4'],
  [R`\sum_{n=1}^{10}n^2`, 'sum(n^2, n, 1, 10)'],
  [R`\sum_{n=1}^{10}n^2+1`, 'sum(n^2, n, 1, 10)+1'],
  [R`\prod_{k=1}^{5}k`, 'prod(k, k, 1, 5)'],
  [R`\int_{0}^{3}x^2\,dx`, 'integrate(x^2, x, 0, 3)'],
  [R`\int_{0}^{\pi}\sin\left(x\right)\mathrm{d}x`, 'integrate(sin(x), x, 0, pi)'],
  [R`\int t\,dt`, 'integrate(t, t)'],
  [R`\lim_{x\to0}\frac{\sin x}{x}`, 'limit(((sin(x))/(x)), x, 0)'],
  [R`\frac{d}{dx}x^3`, 'diff(x^3, x)'],
  [R`\infty`, 'inf'],
  [R`e^{i\pi}`, 'e^(i pi)'],
  [R`10\%`, '10%'],
  [R`2\left(3+4\right)`, '2(3+4)'],
  ['12', '12'],
  ['x2', 'x 2'],
  ['x^{2}3', 'x^2 3'], ['2^{3}4', '2^3 4'], ['x_{1}2', 'x_1 2'], ['1e5', '1e5'], ['6.02e23', '6.02e23'], // 2026-11-09 audit: not x^23, not 1·e·5
  [R`\sin\frac{\pi}{2}`, 'sin((pi)/(2))'], [R`\int_0^1 abs(x) dx`, 'integrate(abs(x), x, 0, 1)'], ['grad(f)', 'grad(f)'],
  [R`\operatorname{mod}\left(7,3\right)`, 'mod(7,3)'],
  [R`\frac{1}{2\pi RC}`, '((1)/(2pi R C))'],
  // Phase 5: matrices, primes, relations
  [R`\begin{pmatrix}1&2\\3&4\end{pmatrix}`, '[[1, 2], [3, 4]]'],
  [R`\begin{bmatrix}a&b\end{bmatrix}`, '[[a, b]]'],
  [R`\begin{vmatrix}1&2\\3&4\end{vmatrix}`, 'det([[1, 2], [3, 4]])'],
  [R`\det\left(\begin{pmatrix}1&2\\3&4\end{pmatrix}\right)`, 'det([[1, 2], [3, 4]])'],
  [R`\begin{pmatrix}1\\2\\3\end{pmatrix}`, '[[1], [2], [3]]'],
  [R`y^{\prime\prime}+y=0`, "y''+y=0"],
  [R`y^{\doubleprime}+y=0`, "y''+y=0"],
  ["y'=2y", "y'=2y"],
  [R`x^2-4<0`, 'x^2-4<0'],
  [R`x\le3`, 'x<=3'],
  // vector calculus: ∇ forms
  [R`\nabla\cdot\vec{F}`, 'div(F)'], [R`\nabla\times F`, 'curl(F)'], [R`\nabla^2 f`, 'laplacian(f)'], [R`\nabla f`, 'grad(f)'],
  [R`\nabla\cdot\begin{pmatrix}x\\y\\z\end{pmatrix}`, 'div([[x], [y], [z]])'], [R`\nabla\left(x^{2}y\right)`, 'grad(x^2y)'],
  [R`\operatorname{cross}\left(a,b\right)`, 'cross(a,b)'],
  // Σ/Π of a sequence term A_k (the user's ∏ A_k picture)
  [R`\prod_{k=1}^{n}A_{k}`, 'prod(A_k, k, 1, n)'],
  // piecewise (the user's f(x) = {-x if x < 0; x if x >= 0}): cases rows, if/otherwise words, and/or
  [R`\begin{cases}-x, & x<0\\ x, & x\ge0\end{cases}`, 'piecewise(-x, x<0, x, x>=0)'],
  [R`\begin{cases}-x & \text{if } x<0\\ x & \text{otherwise}\end{cases}`, 'piecewise(-x, x<0, x)'],
  [R`\begin{cases}1, & 0\le x<1\\0, & \text{otherwise}\end{cases}`, 'piecewise(1, 0<=x<1, 0)'],
  [R`\begin{cases}1 & x>0 \wedge x<2\\ 0\end{cases}`, 'piecewise(1, And(x>0, x<2), 0)'],
  [R`\begin{cases}1, & x<0\text{ or }x>2\\0, & \text{otherwise}\end{cases}`, 'piecewise(1, Or(x<0, x>2), 0)'], [R`\sum_{n=1}^{N}a_{n}`, 'sum(a_n, n, 1, N)'],
  [R`\prod_{k=1}^{\infty}\left(1+\frac{1}{k^2}\right)`, 'prod((1+((1)/(k^2))), k, 1, inf)'],
  // higher derivatives (palette dⁿ/dxⁿ)
  [R`\frac{d^{2}}{dx^{2}}x^3`, 'diff(x^3, x, 2)'], [R`\frac{d^2}{dx^2}\left(x^3\right)`, 'diff((x^3), x, 2)'],
  // a function without brackets ("sin t") stops at the closing bracket, a relation or the end of a case (review fix)
  [R`\left(\cos t,\sin t\right)`, '(cos(t),sin(t))'], [R`\left(\sin\theta\right)`, '(sin(θ))'], [R`\left|\sin x\right|`, 'abs(sin(x))'],
  [R`\sin\theta\le\frac{1}{2}`, 'sin(θ)<=((1)/(2))'], [R`\begin{cases}1, & x<0\\ \sin x\end{cases}`, 'piecewise(1, x<0, sin(x))'],
  [R`\sin\pi x`, 'sin(pi x)'], [R`\cos\alpha\beta`, 'cos(α β)'],
];
for (const [latex, want] of cases) {
  let got;
  try { got = latexToCalc(latex); } catch (e) { got = 'ERROR ' + e.message; }
  ok(`latex ${latex}`, got === want, `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
}

// 1b. Text drawn in the equation view: derivatives as d/dx fractions (not the word diff)
for (const [text, re] of [['diff(x^3, x)', /\\frac\{d\}\{d\s?x\}/], ['diff(x^3, x, 2)', /\\frac\{d\^\{?2\}?\}\{d\s?x\^\{?2\}?\}/]]) {
  let l = '';
  try { l = calcToLatex(text, convertAsciiMathToLatex); } catch (e) { l = 'ERROR ' + e.message; }
  ok(`draws ${text} as a derivative`, re.test(l), l);
}

// 1c. Every equation-palette button (app/src/frontend/palette.js) inserts LaTeX the converter reads back:
// empty boxes filled with 2, an operator between 2 and 3, a unit after 2 ("to" between two units).
{
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  const ctx = vm.createContext({ tiny: { store: { get: async () => ({}), set() {} } }, h: () => ({}), MathInput: { toLatex: (s) => s } });
  // dom.js's unitLatex (the rest of dom.js needs a page)
  vm.runInContext(readFileSync(root + 'app/src/frontend/dom.js', 'utf8').match(/^const unitLatex = .*$/m)[0], ctx);
  vm.runInContext(readFileSync(root + 'app/src/frontend/palette.js', 'utf8') + '\nthis.Palette = Palette;', ctx);
  const bad = [];
  for (const tab of ctx.Palette.TABS) {
    const buttons = typeof tab.buttons === 'function' ? tab.buttons() : tab.buttons;
    for (const b of buttons.filter((x) => !x.act)) {
      let l = b.latex.replace(/#\?/g, '2');
      if (b.label === 'to') l = R`2\,\mathrm{V}` + l + R`\,\mathrm{mV}`;
      else if (b.label === '(' || b.label === ')') l = '(2+3)'; // the two bracket keys are used as a pair
      else if (/^\\,\\mathrm/.test(l)) l = '2' + l;
      else if (/^\s*(\\(times|div|le|ge)\b|[-+=<>^_!%*/.])/.test(l)) l = '2' + l + '3';
      try { latexToCalc(l); } catch (e) { bad.push(`${tab.id}/${b.label}: ${l} → ${e.message}`); }
    }
  }
  ok(`every palette button's LaTeX converts back (${ctx.Palette.TABS.length} tabs)`, !bad.length, bad.join(' | '));
}

// 2. User-facing errors
for (const [latex, msg] of [[R`\frac{\placeholder{}}{2}`, 'Fill in the empty boxes'], [R`\int x^2`, 'Add dx after the integrand'],
  [R`\sum n`, 'Add limits to Σ, like n=1 to 10'], [R`\begin{array}{c}1\end{array}`, "This structure isn't supported in a calculation"],
  [R`\begin{cases}1\end{cases}`, 'Give each piece a condition, like x < 0'], [R`\begin{cases}1\\2, & x>0\end{cases}`, 'Only the last piece can be "otherwise"'],
  [R`\begin{pmatrix}1&\placeholder{}\\3&4\end{pmatrix}`, 'Fill in the empty boxes'],
  [R`x_{n+1}`, 'Subscripts must be simple names, like x_1']]) {
  let got = '';
  try { latexToCalc(latex); } catch (e) { got = e.message; }
  ok(`error ${latex}`, got === msg, `got ${JSON.stringify(got)}`);
}

// 3. Same value through Python: LaTeX cases vs hand-written text, and text -> equation view -> text round trips.
const py = spawn(root + 'dev/venv/Scripts/python.exe', ['-X', 'utf8', '-u', root + 'app/resources/python/calc_helper.py', '--serve']);
const lines = createInterface({ input: py.stdout })[Symbol.asyncIterator]();
await lines.next(); // ready line
let seq = 0;
const ask = async (req) => { py.stdin.write(JSON.stringify({ id: ++seq, ...req }) + '\n'); return JSON.parse((await lines.next()).value); };
// text -> equation view -> text, or the conversion's error
const back = (text) => { try { return latexToCalc(calcToLatex(text, convertAsciiMathToLatex)); } catch (e) { return 'ERROR ' + e.message; } };
async function value(expr) {
  const r = await ask({ op: 'evaluate', expr });
  return r.ok ? (r.result.numeric ?? r.result.exact) : 'ERROR ' + r.error;
}
const same = [[R`\frac{1}{2}+\sqrt{3}`, '1/2 + sqrt(3)'], [R`\sqrt[3]{8}`, '2'], [R`\log_{2}\left(8\right)`, '3'], [R`\sum_{n=1}^{10}n^2`, '385'],
  [R`\int_{0}^{\pi}\sin\left(x\right)\mathrm{d}x`, '2'], [R`\lim_{x\to0}\frac{\sin x}{x}`, '1'], [R`\sin^2x+\cos^2x`, '1'],
  [R`e^{i\pi}`, '-1'], [R`2\times3\div4`, '1.5'], [R`\left|-7\right|`, '7']];
for (const [latex, text] of same) {
  const [a, b] = [await value(latexToCalc(latex)), await value(text)];
  ok(`value ${latex} = ${text}`, a === b && !a.startsWith('ERROR'), `${a} vs ${b}`);
}
const roundTrip = ['gamma(5)', '2 gamma(4) + 1', 'floor(2.7)', 'ceil(2.2)', 'cbrt(8)', 'mod(7, 3)', 'arg(1 + i)', 'limit(x, x, 0)', 'integrate(x, x)', 'integrate(cos(t), t)', // names MathLive mangles
  '8/2/2/2', '8/2^2/2/2', 'a/b^2/c', '1/x^2 y', '3/4^2 x', '1/2^2 pi', 'a/b*c', '2 - a/b c + 1', '5/2 m', '5 V / 4.7 kΩ * 2', // chained and continued fractions
  '6/2^2 + 1', '3/2^2', '2/x^2', '1/sin(x)^2', '1/x!', '6.02e23', '2e3 + 1', 'e^-x', 'e^-(x^2)', 'a^-b c', 'grad(x^2 y)', 'atan2(1, 2)', '5 min to s', '9.81 m/s^2 * 2 s', // 2026-11-09 audit
  'det([[1,2],[3,4]])', '[[1,2],[3,4]]*[[0,1],[1,0]]', 'sqrt(16)*2/4', '1/(2 pi 4.7 1000)', 'log(1000)', 'log(8, 2)', 'ln(e^2) + log2(8)', '(2+3i)(1-i)', '5!',
  'abs(-3) + 2^10', 'root(27, 3)', 'α + 2', 'sin(pi/6)', '3 ÷ 4 × 2', 'e^(i pi)', '50 + 10%', 'sum(n, n, 1, 4)',
  // a call next to "/" (MathLive's parser swallowed the fraction into the call, or broke sqrt after "/")
  'sin(pi/2)/2', '1/sqrt(4)', '2/sqrt(16) + abs(-6)/3', 'sqrt(sin(pi/2)/4)', 'ln(e^4)/2/2',
  // units (drawn upright in the equation view, same value back)
  '5 W * 62 °C/W', '62 degC/W to K/W', '2 mV/°C * 10 K', '4186 J/(kg*°C) * 2 kg * 1 K', '1 K/W to °C/W', '10 mil to mm', '25 °C to °F', 'sin(30°)', '30° + 1',
  '5 V / 4.7 kΩ', '9.81 m/s^2 * 2 s', '2 A * 50 Ω to mV', '(50/47) mA', '1kHz + 500 Hz', '2.2 µF', '60 mph * 2 hour to km', '3m + 2 m', 'sqrt(4) m', '2x + 3 sin(x) + 5', 'a b + 2a', '299792458 m*s^-1', '6.6743e-11 m^3*kg^-1*s^-2 * 5 kg',
  // vector calculus (∇·, ∇×, ∇, ∇² in the equation view)
  'div([x^2 y, y z, x z])', 'curl([x^2 y, y z, x z])', 'grad(x^2 y z)', 'laplacian(x^2 + y^2 + z^2)', 'dot([1,2,3],[4,5,6])',
  'cross([1,2,3],[4,5,6])', 'div([u^2, u v], [u, v])', 'div([x, y, z]) + 2',
  // Σ/Π: sequence terms and sums without a closed form (value from mpmath)
  'prod(A_k, k, 1, n)', 'sum(a_n x^n, n, 0, 3)',
  // piecewise and |x| (values through Python: a variable-free piecewise evaluates)
  'piecewise(-3, -3 < 0, 3)', 'piecewise(1, 0 <= 0.5 < 1, 0)', 'abs(-7) + piecewise(2, 1 > 2, 5)', 'integrate(piecewise(-x, x < 0, x, x >= 0), x, -1, 2)', 'integrate(abs(x), x, -1, 2)', 'prod(1 + 1/k^2, k, 1, inf)', 'sum(sin(n)/n, n, 1, inf)',
  'diff(x^3, x)', 'diff(x^3, x, 2)', 'diff(sin(x), x, 3)',
  // graph-matrix functions (final review: the equation view split them into letters, d f t (2) = 2·d·f·t)
  'transition([[0,1],[1,0]])', 'glaplacian([[0,1],[1,0]])', 'nlaplacian([[0,1],[1,0]])', 'incidence([[0,1],[1,0]])',
  'dft(2)*[1, 2]', 'hadamard(2)*[3, 1]', 'jacobian([x^2 y, sin(x)], [x, y])',
  // review 2026-12-02 #02: a signed divisor keeps its power; scientific notation stays one number
  '3/-2^2', '3/(-2)^2', '3/2^-2', '2e-3/4', '2e+3/4', '6.02e23/2', '4/2e-3', '2e-3^2', '3/+2'];
for (const text of roundTrip) {
  const t = back(text);
  const [a, b] = [await value(text), t.startsWith('ERROR') ? t : await value(t)];
  ok(`round trip ${text}  ->  ${t}`, a === b && (text.includes('α') || !a.startsWith('ERROR')), `${a} vs ${b}`); // α has no value
}
// 4. Graph rows through the equation editor popup: text -> equation -> text must draw the same thing
//    (same row kind, same samples) in its coordinate system.
async function graph(text, coords) {
  const r = await ask({ op: 'graph', coords, items: [{ id: 1, text }] });
  if (!r.ok) return { kind: 'ERROR ' + r.error };
  const it = r.result.items[0];
  const pick = (a) => JSON.stringify((Array.isArray(a?.[0]) ? a.flat() : a ?? []).filter((_, i) => i % 97 === 0));
  return { kind: it.kind === 'error' ? 'error: ' + it.error : it.kind, sig: pick(it.x) + pick(it.y) + pick(it.z) + (it.image ?? '').length };
}
const rows = [['sin(3θ)', 'polar'], ['r = 1 + cos(θ)', 'rect'], ['(cos(t), sin(t))', 'rect'], ['(cos(3t), sin(2t))', 'rect'],
  ['(cos(t), sin(t), t/4)', 'rect'], ['x^2/9 + y^2/4 = 1', 'rect'], ['y = 1/(1 + x^2)', 'rect'], ['x = y^2', 'rect'], ['(1, 2)', 'rect'],
  ['w = (z^2 - 1)/(z^2 + 1)', 'complex'], ['1 + sin(θ)^2 cos(4φ)/3', 'sph'], ['r^2/3 - 2', 'cyl'], ['r = 2 + sin(3θ)/3', 'cyl'],
  ['a sin(b x)', 'rect'], ['sqrt(x) + abs(x - 2)', 'rect'], ['x^2 - y^2', 'rect'], ['e^(-x^2/2)', 'rect'], ['1/sqrt(1 + x^2)', 'rect'],
  ['5 V sin(2π 50 Hz t)', 'rect'], ['piecewise(-x, x < 0, x, x >= 0)', 'rect'], ['piecewise(1, 0 <= x < 1, 0)', 'rect'], ['piecewise(1, Or(x < 0, x > 2), 0)', 'rect'], ['y = 3 m/s * t', 'rect'], ['(2 ms, 3 V)', 'rect'], ['4.7 kΩ x', 'rect']];
for (const [text, coords] of rows) {
  const t = back(text);
  const [a, b] = [await graph(text, coords), t.startsWith('ERROR') ? { kind: t } : await graph(t, coords)];
  ok(`graph row ${text} (${coords})  ->  ${t}`, a.kind === b.kind && a.sig === b.sig && !a.kind.startsWith('error') && !a.kind.startsWith('ERROR'),
    `${a.kind} vs ${b.kind}${a.sig === b.sig ? '' : ' (samples differ)'}`);
}
py.stdin.end();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
