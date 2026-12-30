// Equation view (MathLive LaTeX) -> calculator syntax that mathparse.py reads.
// Covers what the keypads, structure buttons and free typing in MathLive produce:
// \frac \sqrt[n] ^ _ \left…\right |x| ⌊x⌋ ⌈x⌉ functions (incl. \log_b, \sin^{-1}, \sin^2)
// Σ Π ∫ (with dx) lim d/dx, Greek letters, \cdot \times \div, \% and !.
// Throws Error(message) with a user-facing message for things that can't be calculated yet.
(function () {
  const GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
    vartheta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', rho: 'ρ', varrho: 'ρ',
    sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  };
  // LaTeX function commands -> calculator names
  const FN = {
    sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc', sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
    coth: 'coth', arcsin: 'asin', arccos: 'acos', arctan: 'atan', exp: 'exp', ln: 'ln', log: 'log', min: 'min', max: 'max', gcd: 'gcd', det: 'det',
  };
  // Graph-matrix functions (graphmatrix.py); without them here the equation view spells them out letter by letter
  const GRAPH_FNS = ['glaplacian', 'nlaplacian', 'transition', 'incidence', 'dft', 'hadamard', 'jacobian'];
  // Names usable via \operatorname{…} / \mathrm{…} that the parser knows as functions
  const NAMED = new Set(['asin', 'acos', 'atan', 'acot', 'asec', 'acsc', 'asinh', 'acosh', 'atanh', 'sech', 'csch', 'log2', 'log10',
    'abs', 'sign', 'floor', 'ceil', 'mod', 'lcm', 're', 'im', 'arg', 'conj', 'erf', 'erfc', 'gamma', 'binomial', 'root', 'cbrt',
    'factorial', 'sqrt', 'inv', 'transpose', 'rank', 'trace', 'rref', 'grad', 'div', 'curl', 'laplacian', 'dot', 'cross',
    ...GRAPH_FNS, ...Object.values(FN)]);
  const SPACE = new Set(['\\,', '\\;', '\\:', '\\!', '\\ ', '\\quad', '\\qquad', '\\displaystyle', '\\limits', '\\nolimits']);
  const SIMPLE = { '\\wedge': ' and ', '\\land': ' and ', '\\vee': ' or ', '\\lor': ' or ', '\\cdot': '*', '\\times': '*', '\\ast': '*', '\\div': '/', '\\pi': 'pi', '\\infty': 'inf', '\\exponentialE': 'e',
    '\\imaginaryI': 'i', '\\%': '%', '\\le': '<=', '\\leq': '<=', '\\ge': '>=', '\\geq': '>=', '\\ne': '!=', '\\neq': '!=',
    '\\lt': '<', '\\gt': '>', '\\to': '->', '\\rightarrow': '->', '\\{': '(', '\\}': ')',
    '\\prime': "'", '\\doubleprime': "''", '\\tripleprime': "'''", '\\lbrack': '[', '\\rbrack': ']' };
  const MATRIX_ENVS = new Set(['pmatrix', 'bmatrix', 'matrix', 'Bmatrix', 'vmatrix', 'smallmatrix']);
  const WORD = /[\p{L}_)!]$/u;           // ends a name/group (digits never get a space after them: 12, 2x, 2(3))
  const STARTS = /^[\p{L}\p{N}(]/u;      // starts an operand
  // Every function the parser knows (NAMED + the structures), so none is spelled out letter by letter (g·r·a·d·(f))
  const CALL_NAMES = [...new Set(['sum', 'prod', 'integrate', 'limit', 'diff', 'piecewise', 'atan2', ...NAMED])].sort((a, b) => b.length - a.length);
  const SCI = /(?<![\p{L}_\d.])(\d+\.?\d*|\.\d+)[eE]$/u; // "6.02e" + "23": scientific notation, not 6.02·e·23
  const SCRIPT = /[\^_][\p{L}\p{N}]+$/u;                  // "x^2" + "3": the 3 is a factor, not part of the exponent

  function latexToCalc(latex) {
    const toks = String(latex).match(/\\[a-zA-Z]+|\\[^a-zA-Z]|[^\s]/g) ?? [];
    let i = 0;
    const peek = (k = 0) => toks[i + k];
    const fail = (m = 'Invalid input') => { throw new Error(m); };
    const expect = (t) => { if (toks[i] !== t) fail(); i++; };

    // Join pieces: a space marks implicit multiplication where gluing would merge names ("pi r", "x 2").
    function join(out, p) {
      if (!p) return out;
      if (/^\d/.test(p) && SCI.test(out)) return out + p;
      if (/^[\p{N}.]/u.test(p) && SCRIPT.test(out)) return out + ' ' + p;
      return WORD.test(out) && STARTS.test(p) ? out + ' ' + p : out + p;
    }
    // MathLive shows names it doesn't know (root, log2, sum…) as separate letters; rejoin "r o o t (" as root(…).
    function callByLetters() {
      for (const name of CALL_NAMES) {
        const n = name.length;
        if (toks.slice(i, i + n).join('') === name && (toks[i + n] === '(' || (toks[i + n] === '\\left' && toks[i + n + 1] === '('))) {
          i += n;
          return name + piece([]);
        }
      }
      return null;
    }
    function seq(stops, termOnly = false) {
      let out = '';
      while (i < toks.length && !stops.includes(peek())) {
        if (termOnly && out && (peek() === '+' || peek() === '-' || peek() === '=')) break;
        out = join(out, (/^[a-z]$/.test(peek()) && callByLetters()) || piece(stops));
      }
      return out;
    }
    function group() { // {…} or a single piece
      if (peek() === '{') { i++; const s = seq(['}']); expect('}'); return s; }
      if (i >= toks.length) fail('Fill in the empty boxes');
      return piece([]);
    }
    const strip = (s) => (/^\(.*\)$/.test(s) && balanced(s.slice(1, -1)) ? s.slice(1, -1) : s);
    function balanced(s) { let d = 0; for (const c of s) { d += c === '(' ? 1 : c === ')' ? -1 : 0; if (d < 0) return false; } return d === 0; }
    function limits() { // _{…} and ^{…} in either order
      const b = {};
      for (let k = 0; k < 2; k++) {
        if (peek() === '_') { i++; b.lo = group(); } else if (peek() === '^') { i++; b.hi = group(); }
      }
      return b;
    }
    function funcArg() { // (…) / \left(…\right), else the following operand run ("sin 2x")
      if (peek() === '(' || peek() === '\\left' || peek() === '\\begin') return strip(piece([])); // \nabla\cdot (matrix)
      if (['\\frac', '\\dfrac', '\\tfrac', '\\sqrt'].includes(peek())) return strip(piece([])); // sin of a fraction or a root
      let out = '';
      // the run continues over letters, digits, π and Greek letters only: \right, \le, \end… end it ("sin t" inside (…), a relation, a case)
      while (i < toks.length && (/^[\p{L}\p{N}.]$/u.test(peek()) || ['\\pi', '\\vec', '\\mathbf', '\\boldsymbol'].includes(peek()) || !!GREEK[peek()?.slice(1)])) {
        out = join(out, piece([]));
        if (peek() === '^' || peek() === '_') out += piece([]);
      }
      return out || fail('Fill in the empty boxes');
    }
    function func(name) {
      let inverse = false, power = null, base = null;
      if (peek() === '^' && peek(1) === '{' && peek(2) === '-' && peek(3) === '1' && peek(4) === '}') { i += 5; inverse = true; }
      else if (peek() === '^') { i++; power = group(); }
      if (name === 'log' && peek() === '_') { i++; base = group(); }
      const a = funcArg();
      let out = base != null ? `log(${a}, ${base})` : `${inverse ? 'a' + name : name}(${a})`;
      return power != null ? `(${out})^(${power})` : out;
    }
    const callForm = () => peek() === '(' || (peek() === '\\left' && peek(1) === '('); // \sum(f, n, a, b) written as a call
    function bigOp(name) { // \sum / \prod with n=a below and b above; body = rest of the term
      if (callForm()) return name + piece([]);
      const { lo, hi } = limits();
      const m = /^(.+?)=(.+)$/.exec(lo ?? '');
      if (!m || hi == null) fail(`Add limits to ${name === 'sum' ? 'Σ' : 'Π'}, like n=1 to 10`);
      const body = seq([']', ')', '}', '\\right'], true) || fail('Fill in the empty boxes');
      return `${name}(${body}, ${m[1]}, ${m[2]}, ${hi})`;
    }
    function isDifferential() {
      if (peek() === '\\differentialD') return true;
      if (peek() === 'd' && /^[\p{L}]$/u.test(peek(1) ?? '')) return true;
      return peek() === '\\mathrm' && peek(1) === '{' && peek(2) === 'd' && peek(3) === '}';
    }
    // \int(f, x) written as a call has a comma between its brackets; \int (x) dx is an integrand in brackets
    function callWithArgs() {
      if (!callForm()) return false;
      for (let k = i + (peek() === '\\left' ? 2 : 1), d = 0; k < toks.length; k++) {
        if (['(', '{', '\\left', '['].includes(toks[k])) d++;
        else if ([')', '}', '\\right', ']'].includes(toks[k])) { if (d-- === 0) return false; }
        else if (toks[k] === ',' && d === 0) return true;
      }
      return false;
    }
    function integral() {
      if (callWithArgs()) return 'integrate' + piece([]);
      const { lo, hi } = limits();
      let body = '';
      while (i < toks.length && !isDifferential()) {
        if ([']', ')', '}', '\\right'].includes(peek())) break;
        body = join(body, (/^[a-z]$/.test(peek()) && callByLetters()) || piece([]));
      }
      if (!isDifferential()) fail('Add dx after the integrand');
      if (peek() === '\\mathrm') i += 4; else i++;
      const v = piece([]);
      if (!body) fail('Fill in the empty boxes');
      if ((lo == null) !== (hi == null)) fail('Give both limits of the integral');
      return lo == null ? `integrate(${body}, ${v})` : `integrate(${body}, ${v}, ${lo}, ${hi})`;
    }
    function limit() {
      if (peek() !== '_') fail('Add the approach, like x→0');
      i++;
      const m = /^(.+?)->(.+)$/.exec(group());
      if (!m) fail('Add the approach, like x→0');
      const body = seq([']', ')', '}', '\\right'], true) || fail('Fill in the empty boxes');
      return `limit(${body}, ${m[1]}, ${m[2]})`;
    }
    const CLOSE = { '(': ')', '[': ']', '\\lbrack': '\\rbrack', '|': '|', '\\vert': '\\vert', '\\lvert': '\\rvert', '\\lfloor': '\\rfloor', '\\lceil': '\\rceil', '\\{': '\\}', '\\lbrace': '\\rbrace', '.': null };
    function wrap(open, s) {
      if (open === '[' || open === '\\lbrack') return `[${s}]`; // square brackets are matrices / vectors here
      if (open === '|' || open === '\\vert' || open === '\\lvert') return `abs(${s})`;
      if (open === '\\lfloor') return `floor(${s})`;
      if (open === '\\lceil') return `ceil(${s})`;
      return `(${s})`;
    }

    function readEnv() { // {pmatrix} arrives as separate letter tokens
      expect('{');
      let name = '';
      while (i < toks.length && peek() !== '}') name += toks[i++];
      expect('}');
      return name;
    }
    // Rows "value, & condition" (if/for/when words dropped); a row without a condition, or "otherwise", is the last value.
    function cases() {
      const parts = [];
      while (i < toks.length && peek() !== '\\end') {
        const value = seq(['&', '\\\\', '\\end']).trim().replace(/,$/, '').trim();
        let cond = '';
        if (peek() === '&') { i++; cond = seq(['\\\\', '\\end']).trim(); }
        if (peek() === '\\\\') i++;
        if (!value && !cond) continue;
        if (!value) fail('Fill in the empty boxes');
        cond = cond.replace(/^,/, '').replace(/^\s*(if|for|when)\b\s*/, '').trim();
        if (parts.length && parts.at(-1).length === 1) fail('Only the last piece can be "otherwise"');
        parts.push(/^(otherwise|else|)$/.test(cond) ? [value] : [value, logic(cond)]);
      }
      expect('\\end'); readEnv();
      if (!parts.some((p) => p.length === 2)) fail('Give each piece a condition, like x < 0');
      return 'piecewise(' + parts.flat().join(', ') + ')';
    }
    const logic = (c) => { // "a and b" / "a or b" -> And(a, b) / Or(a, b)
      for (const [word, fn] of [['or', 'Or'], ['and', 'And']]) {
        const bits = c.split(new RegExp('\\s+' + word + '\\s+'));
        if (bits.length > 1) return fn + '(' + bits.map(logic).join(', ') + ')';
      }
      return c;
    };
    function piece(stops) {
      const t = toks[i++];
      if (t === '{') { const s = seq(['}']); expect('}'); return s.length > 1 ? `(${s})` : s; }
      if (t === '^') {
        const s = group();
        if (/^'+$/.test(s)) return s; // y^{\prime\prime} -> y''
        return /^[\p{L}\p{N}]$/u.test(s) ? '^' + s : `^(${s})`;
      }
      if (t === '\\begin') { // matrices: \begin{pmatrix} a & b \\ c & d \end{pmatrix} -> [[a, b], [c, d]]
        const env = readEnv();
        if (env === 'cases') return cases();
        if (!MATRIX_ENVS.has(env)) fail('This structure isn\'t supported in a calculation');
        const rows = [[]];
        while (i < toks.length && peek() !== '\\end') {
          const cell = seq(['&', '\\\\', '\\end']);
          rows[rows.length - 1].push(cell.trim() || fail('Fill in the empty boxes'));
          if (peek() === '&') i++;
          else if (peek() === '\\\\') { i++; rows.push([]); }
        }
        expect('\\end'); readEnv();
        const body = rows.filter((r) => r.length).map((r) => `[${r.join(', ')}]`).join(', ');
        return env === 'vmatrix' ? `det([${body}])` : `[${body}]`;
      }
      if (t === '_') {
        const s = group();
        if (!/^[\p{L}\p{N}]+$/u.test(s)) fail('Subscripts must be simple names, like x_1');
        return '_' + s;
      }
      if (t === '\\left') {
        const open = toks[i++];
        if (!(open in CLOSE)) fail();
        const s = seq(['\\right']); expect('\\right'); i++; // closing delimiter
        return open === '.' ? s : wrap(open, s);
      }
      if (t === '(' || t === '[') { const s = seq([CLOSE[t]]); expect(CLOSE[t]); return `(${s})`; }
      if (t === '|' || t === '\\vert' || t === '\\lvert' || t === '\\lfloor' || t === '\\lceil') {
        const s = seq([CLOSE[t]]); expect(CLOSE[t]); return wrap(t, s);
      }
      if (t === '\\frac' || t === '\\dfrac' || t === '\\tfrac') {
        const a = group(), b = group();
        if (/^d\s?\p{L}$/u.test(a) && /^d\s?\p{L}$/u.test(b)) fail("Write dy/dx as y' (or d/dx of an expression)"); // not (d·y)/(d·x)
        const dv = a === 'd' && /^d\s?(\p{L})$/u.exec(b);
        const order = /^d\^\(?(\d+)\)?$/.exec(a); // d^2/dx^2: the n-th derivative
        const dn = order && new RegExp('^d\\s?(\\p{L})\\^\\(?' + order[1] + '\\)?$', 'u').exec(b);
        if (dv || dn) {
          const body = seq(stops.length ? stops : [']', ')', '}', '\\right'], true) || fail('Fill in the empty boxes');
          return dv ? `diff(${body}, ${dv[1]})` : `diff(${body}, ${dn[1]}, ${order[1]})`;
        }
        return `((${a})/(${b}))`;
      }
      if (t === '\\sqrt') {
        if (peek() === '[') { i++; const n = seq([']']); expect(']'); return `root(${group()}, ${n})`; }
        return `sqrt(${group()})`;
      }
      if (t === '\\sum') return bigOp('sum');
      if (t === '\\prod') return bigOp('prod');
      if (t === '\\int') return integral();
      if (t === '\\lim') return limit();
      if (t === '\\operatorname' || t === '\\mathrm' || t === '\\mathit' || t === '\\text' || t === '\\textrm') {
        const name = group().replace(/\s+/g, '').replace(/\^\(+(-?\d+)\)+/g, '^$1'); // units: s^{-1} -> s^-1
        if (name === 'to') return ' to '; // unit conversion: … to mA
        if (/^(and|or|if|for|when|otherwise|else)$/.test(name)) return ' ' + name + ' '; // piecewise conditions: kept as words
        if (NAMED.has(name) && (name !== 'min' || callForm() || peek() === '^')) return func(name); // 5 min: the unit
        if (/^[\p{L}][\p{L}\p{N}_]*$/u.test(name)) return name;
        if (/^[\p{L}][\p{L}*/^\-\d]*$/u.test(name)) return name; // a compound unit: m/s^2, N*m
        fail();
      }
      if (t === '\\nabla') {
        if (peek() === '\\cdot') { i++; return func('div'); }
        if (peek() === '\\times') { i++; return func('curl'); }
        if (peek() === '^') { i++; if (group() !== '2') fail(); return func('laplacian'); }
        return func('grad');
      }
      if (t === '\\vec' || t === '\\mathbf' || t === '\\boldsymbol') return group();
      if (t === '\\placeholder') { if (peek() === '[') { while (toks[i++] !== ']'); } if (peek() === '{') { i++; while (toks[i++] !== '}'); } fail('Fill in the empty boxes'); }
      if (t === '\\pm' || t === '\\mp') fail('± isn\'t supported in a calculation yet');
      if (t === '\\right') fail();
      if (SPACE.has(t)) return '';
      if (t in SIMPLE) return SIMPLE[t];
      if (t.startsWith('\\')) {
        const name = t.slice(1);
        if (FN[name]) return func(FN[name]);
        if (GREEK[name]) return GREEK[name];
        fail();
      }
      if (/^[\p{L}\p{N}.+\-*/,!=<>%']$/u.test(t)) return t;
      if (t === '×' || t === '·') return '*';
      if (t === '÷') return '/';
      if (t === '−') return '-';
      if (t === 'π') return 'pi';
      fail();
    }

    const out = seq([]);
    if (i < toks.length) fail();
    return out.trim();
  }

  // Calculator text -> ASCIIMath that MathLive's parser accepts (for switching text -> equation view).
  // Flat calls get their 2D form (root -> radical, sum -> Σ, …); nested ones stay calls, which round-trip too.
  const ARG = String.raw`([^(),]+)`;
  const CALL = (name, n) => new RegExp(String.raw`\b${name}\(` + Array(n).fill(String.raw`\s*` + ARG + String.raw`\s*`).join(',') + String.raw`\)`, 'g');
  // MathLive's ASCIIMath parser misreads a call next to "/": sin(4x)/3 -> sin(4x/3), 1/sqrt(2) -> 1/s·qrt(2).
  // Bracketing the call fixes both: (sin(4x))/3 and 1/(sqrt(2)) become proper fractions. Nested calls too.
  function bracketCallsAtSlash(s) {
    let out = '';
    for (let i = 0; i < s.length;) {
      const m = /^[A-Za-z_Ͱ-Ͽ][\wͰ-Ͽ]*\(/.exec(s.slice(i));
      if (!m || (i > 0 && /[\wͰ-Ͽ]/.test(s[i - 1]))) { out += s[i++]; continue; }
      let depth = 0, j = i + m[0].length - 1;
      for (; j < s.length; j++) { if (s[j] === '(') depth++; else if (s[j] === ')' && --depth === 0) break; }
      if (j >= s.length) { out += s.slice(i); break; } // unbalanced: leave it for the parser to report
      const call = m[0] + bracketCallsAtSlash(s.slice(i + m[0].length, j)) + ')';
      const slash = /\/\s*$/.test(out) || /^\s*\//.test(s.slice(j + 1));
      out += slash ? `(${call})` : call;
      i = j + 1;
    }
    return out;
  }
  // Units after a number or ")" (5 V, 1kHz, 4.7 kΩ, m/s^2) and the 'to' keyword become ASCIIMath text, so MathLive
  // doesn't split kHz into k·H·z or turn 'to' into an arrow. The rule mirrors quantity.py; a word wrongly marked as a
  // unit only changes how it's drawn (upright), not the text that comes back.
  const SI_LETTERS = new Set('msgAVWJNCFHTKLSΩ');
  const NOT_UNIT = new Set(['pi', 'inf', 'oo', 'e', 'i', 'x', 'y', 'z', 't', 'r', 'w', 'to', 'E', 'I', 'θ', 'φ',
    ...Object.keys(FN), ...NAMED, ...Object.values(GREEK).filter((g) => g !== 'Ω')]); // Ω is the ohm
  NOT_UNIT.delete('min'); // minutes; min( never matches UNIT_AFTER
  const unitWord = (w) => !NOT_UNIT.has(w) && (w.length > 1 || SI_LETTERS.has(w));
  // MathLive's ASCIIMath parser applies ^, ! and _ to a whole fraction (3/2^2 -> (3/2)^2) and drops a negative exponent
  // that isn't a number (e^-x -> e^{} - x). Bracket both first: 3/(2^2), e^(-x). Quoted units are left alone.
  // A number in scientific notation (2e-3, 6.02e23) is one atom: its exponent sign isn't a minus, and MathLive's
  // parser splits it at "/" or "^" (2e-3/4 -> 2e - 3/4), so it's bracketed there (review 2026-12-02 #02).
  const SCI_NUMBER = /^(?:\d+\.?\d*|\.\d+)[eE][+-]?\d+(?![\wͰ-Ͽ.])/u;
  function groupPowers(s) {
    const sciAt = (k) => (k > 0 && /[\wͰ-Ͽ.]/.test(s[k - 1]) ? null : SCI_NUMBER.exec(s.slice(k))?.[0] ?? null);
    const operand = (k) => { // end of the number, name, call or (…) group that starts at k; -1 if none
      if (s[k] === '(') { for (let d = 0; k < s.length; k++) { if (s[k] === '(') d++; else if (s[k] === ')' && --d === 0) return k + 1; } return -1; }
      const sci = sciAt(k);
      if (sci) return k + sci.length;
      const m = /^[\wͰ-Ͽ.]+/.exec(s.slice(k));
      if (!m) return -1;
      return s[k + m[0].length] === '(' && /[A-Za-z_Ͱ-Ͽ]/.test(m[0][0]) ? operand(k + m[0].length) : k + m[0].length;
    };
    const chain = (k) => { // …followed by ^x, ^-x, _n or ! any number of times
      for (;;) {
        if (s[k] === '!') { k++; continue; }
        if (s[k] !== '^' && s[k] !== '_') return k;
        let j = k + 1; while (s[j] === ' ') j++;
        j = operand(s[j] === '-' ? j + 1 : j);
        if (j < 0) return k;
        k = j;
      }
    };
    let out = '';
    const starts = [0]; // where the current term starts in `out`, one entry per open bracket
    for (let i = 0; i < s.length;) {
      const c = s[i];
      if (c === '"') { const e = s.indexOf('"', i + 1), j = e < 0 ? s.length : e + 1; out += s.slice(i, j); i = j; continue; }
      const sci = sciAt(i);
      if (sci) { // 2e-3: one atom, bracketed where MathLive would split it
        let k = i + sci.length; while (s[k] === ' ') k++;
        const prev = out.trimEnd().at(-1);
        out += (s[k] && '/^!'.includes(s[k])) || prev === '/' || prev === '^' ? `(${sci})` : sci;
        i += sci.length; continue;
      }
      let j = i + 1; while (s[j] === ' ') j++;
      if (c === '/') {
        // A signed denominator keeps its sign with its powers: 3/-2^2 = 3/(-(2^2)), not (3/-2)^2
        const sign = s[j] === '-' || s[j] === '+' ? 1 : 0;
        let o = j + sign; while (sign && s[o] === ' ') o++;
        const a = operand(o);
        if (a > 0) {
          let b = chain(a), k = b; while (s[k] === ' ') k++;
          const unit = s[k] === '"' && s.indexOf('"', k + 1) > 0; // 5 V / 4.7 kΩ: the unit belongs to the number it follows
          if (unit) b = s.indexOf('"', k + 1) + 1;
          const den = groupPowers(s.slice(j, b));
          out += '/' + (b > a || sign || sciAt(o) ? `(${den})` : den);
          i = b;
          k = i; while (s[k] === ' ') k++;
          // The term goes on (8/2/2, 1/x^2 y, a/b*c): close this fraction first, or the parser puts the rest under the bar
          if (k < s.length && !'+-,)=<>'.includes(s[k])) { const t = starts.at(-1); out = out.slice(0, t) + '(' + out.slice(t) + ')'; }
          continue;
        }
      } else if (c === '^' && s[j] === '-' && !/[\d.]/.test(s[j + 1] ?? '')) {
        const a = operand(j + 1);
        if (a > 0) { out += '^(-' + groupPowers(s.slice(j + 1, a)) + ')'; i = a; continue; }
      }
      out += c; i++;
      if (c === '(') starts.push(out.length);
      else if (c === ')') { if (starts.length > 1) starts.pop(); }
      else if ('+-,=<>'.includes(c)) starts[starts.length - 1] = out.length;
    }
    return out;
  }
  const UNIT_AFTER = /(\d|\))(\s*)([A-Za-zΩµμ]+(?:\^-?\d+|[*/][A-Za-zΩµμ]+)*)(?![\w(])/gu;
  function quoteUnits(s) {
    return s.replace(UNIT_AFTER, (all, before, _sp, unit) => (unit.split(/[*/^\-\d]+/).filter(Boolean).every(unitWord) ? `${before} "${unit}"` : all))
      .replace(/\s+to\s+(\S+)\s*$/u, ' "to" "$1"')
      .replace(/"[^"]*"|\bdeg[CF]\b/g, (m) => (m[0] === '"' ? m : `"${m}"`)); // J/(kg*degC): degC is never a variable
  }
  // Function names MathLive's ASCIIMath parser takes for something else (gamma( -> the letter γ times a bracket,
  // floor( / ceil( / cbrt( / mod( -> empty templates, arg( unreadable): sent through as a placeholder word and put
  // back as \operatorname{name}, which reads back as the call.
  const MANGLED = { gamma: 'zqg', floor: 'zqf', ceil: 'zqc', cbrt: 'zqb', mod: 'zqm', arg: 'zqr' };
  const UNMANGLE = Object.fromEntries(Object.entries(MANGLED).map(([name, code]) => [code, name]));
  function calcToAscii(text) {
    return groupPowers(quoteUnits(bracketCallsAtSlash(String(text))))
      .replace(/(?<![\wͰ-Ͽ])(gamma|floor|ceil|cbrt|mod|arg)\(/g, (_, name) => MANGLED[name] + '(')
      .replace(/×|·/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\binf\b/g, 'oo')
      .replace(/(\d)\s+(?=[\d.])/g, '$1*')  // "4.7 1000" is a product; LaTeX would glue the digits
      .replace(/\blog2\(/g, 'log_2(').replace(/\blog10\(/g, 'log_10(')
      .replace(CALL('log', 2), 'log_($2)($1)')
      .replace(CALL('sum', 4), 'sum_($2=$3)^($4)($1)')
      .replace(CALL('prod', 4), 'prod_($2=$3)^($4)($1)')
      .replace(CALL('integrate', 4), 'int_($3)^($4)($1) d$2')
      .replace(CALL('integrate', 2), 'int ($1) d$2')
      .replace(CALL('limit', 3), 'lim_($2->$3)($1)')
      .replace(CALL('diff', 3), '(d^($3))/(d$2^($3))($1)') // d²/dx² drawn as a fraction
      .replace(CALL('diff', 2), '(d)/(d$2)($1)');
  }
  // [[1,2],[3,4]] arrives from its ASCIIMath parser as nested \left\lbrack groups: make them real matrices.
  const MATRIX_LATEX = /\\left\\lbrack\\left\\lbrack((?:(?!\\left\\lbrack\\left)[^])*?)\\right\\rbrack\\right\\rbrack/g;
  const VECTOR_LATEX = /\\left\\lbrack((?:(?!\\left\\lbrack|\\right\\rbrack)[^])*)\\right\\rbrack/g;
  // Calculator text -> LaTeX for the equation view. asciiToLatex = MathLive's convertAsciiMathToLatex.
  // Greek letters as LaTeX commands (θ -> \theta): MathLive draws those as math letters, raw characters as text.
  const GREEK_LATEX = Object.fromEntries(Object.entries(GREEK).filter(([n]) => !n.startsWith('var')).map(([n, c]) => [c, `\\${n} `]));
  // div(F) -> \nabla\cdot\left(F\right) (also curl ×, laplacian ², grad); with a variable list, or dot/cross: \operatorname.
  const NABLA = { div: '\\nabla\\cdot', curl: '\\nabla\\times', laplacian: '\\nabla^2', grad: '\\nabla' };
  function oneArgument(l, from) { // is there no top-level comma between this \left( and its \right)?
    for (let d = 0, k = from; k < l.length; k++) {
      if (l.startsWith('\\left', k) || l[k] === '{') d++;
      else if (l.startsWith('\\right', k) || l[k] === '}') { if (d-- === 0) return true; }
      else if (l[k] === ',' && d === 0) return false;
    }
    return true;
  }
  const vectorOps = (l) => l.replace(/(?<![A-Za-z\\])(?:\\nabla ?|(grad|div|curl|laplacian|dot|cross))\\left\(/g, (m, name = 'grad', at) =>
    (NABLA[name] && oneArgument(l, at + m.length) ? NABLA[name] : '\\operatorname{' + name + '}') + '\\left(');
  function piecewiseCases(l) {
    for (let at; (at = l.indexOf('piecewise\\left(')) >= 0;) {
      const from = at + 'piecewise\\left('.length, args = [];
      let d = 0, k = from, start = from;
      for (; k < l.length; k++) {
        if (l.startsWith('\\left', k) || l[k] === '{') d++;
        else if (l.startsWith('\\right', k) || l[k] === '}') { if (d-- === 0) break; }
        else if (l[k] === ',' && d === 0) { args.push(l.slice(start, k)); start = k + 1; }
      }
      args.push(l.slice(start, k));
      const rows = [];
      for (let j = 0; j < args.length; j += 2) rows.push(args[j] + ',&' + (j + 1 < args.length ? args[j + 1] : '\\text{otherwise}'));
      l = l.slice(0, at) + '\\begin{cases}' + rows.join('\\\\') + '\\end{cases}' + l.slice(k + '\\right)'.length);
    }
    return l;
  }
  function calcToLatex(text, asciiToLatex) { return piecewiseCases(calcLatex(text, asciiToLatex)); }
  function calcLatex(text, asciiToLatex) {
    text = String(text).replace(/(?:([\d.)])\s*)?°\s*([CF]\b)?/g, (_, n, u) => `${n ? n + ' ' : ''}deg${u ?? ''}`); // its ASCIIMath parser loses ° (25 °C didn't read back)
    return vectorOps(asciiToLatex(calcToAscii(text)))
      .replace(/zq([gfcbmr])\s*(?=\\left\()/g, (_, c) => `\\operatorname{${UNMANGLE['zq' + c]}}`)
      .replace(/\\lim_\{#\?\\to#\?\}\s*_\{/g, '\\lim_{') // its lim comes with an empty template in front of ours
      // d/dx: ASCIIMath writes the dx below the bar as \differentialD x, which doesn't read back; plain d x does
      .replace(/\\frac\{d(\^\{\d+\})?\}\{\\differentialD\s*([A-Za-z])\s*(\^\{\d+\})?\}/g, '\\frac{d$1}{d$2$3}')
      .replace(/\\text\{([^}]*)\}/g, (m, u, at, s) => (u === 'to' ? '\\;\\text{to}\\;' // units drawn upright: 5\,\mathrm{k\Omega}
        : `\\,\\mathrm{${u.replace(/\^(-?\d+)/g, '^{$1}').replace(/\*/g, '\\cdot ').replace(/[µμ]/g, '\\mu ')}}`
          + (/^\s*([A-Za-z]|\\(?!right|cdot|times|div|;|text{to}))/.test(s.slice(at + m.length)) ? '\\,' : ''))) // 50 Hz t: a gap before the variable
      .replace(/[Ͱ-Ͽ]/g, (c) => GREEK_LATEX[c] ?? c)
      .replace(/root\\left\(([^(),]+),([^(),]+)\\right\)/g, '\\sqrt[$2]{$1}') // its ASCIIMath parser has no root(n)(x)
      .replace(/(?:\\operatorname\{)?(And|Or)\}?\\left\(([^,]*),([^,]*)\\right\)/g, (_, op, a, b) => a + '\\text{ ' + op.toLowerCase() + ' }' + b) // And(a, b) in a condition
      .replace(MATRIX_LATEX, (_, rows) => `\\begin{pmatrix}${rows.split('\\right\\rbrack,\\left\\lbrack').map((r) => r.split(',').join('&')).join('\\\\')}\\end{pmatrix}`)
      .replace(VECTOR_LATEX, (_, cells) => `\\begin{pmatrix}${cells.split(',').join('\\\\')}\\end{pmatrix}`);
  }

  globalThis.latexToCalc = latexToCalc;
  globalThis.calcToLatex = calcToLatex;
})();
