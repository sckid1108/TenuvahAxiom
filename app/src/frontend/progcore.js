// Programmer mode core (no DOM; also loaded by dev/tests/programmer.test.mjs).
// Integers are BigInt, wrapped to the word size after every operation (C-style fixed width).
// IEEE 754 binary32/binary64: value <-> bits, field breakdown, class, exact stored decimal.
(function () {
  const WIDTH = { QWORD: 64, DWORD: 32, WORD: 16, BYTE: 8 };
  const RADIX = { HEX: 16, DEC: 10, OCT: 8, BIN: 2 };
  const DIGIT_RE = { HEX: /[0-9a-f]/i, DEC: /[0-9]/, OCT: /[0-7]/, BIN: /[01]/ };
  const fail = (m = 'Invalid input') => { throw new Error(m); };
  const wrap = (x, bits, signed) => (signed ? BigInt.asIntN(bits, x) : BigInt.asUintN(bits, x));
  const raw = (x, bits) => BigInt.asUintN(bits, x);

  // ── Formatting ──────────────────────────────────────────────────────────
  function toBase(x, base, bits, signed) {
    if (base === 'DEC') return wrap(x, bits, signed).toString();
    return raw(x, bits).toString(RADIX[base]).toUpperCase(); // HEX/OCT/BIN show the bit pattern
  }
  function group(s, base) { // 1111 0000, FF 00 → "FF00"? hex in 4s like Windows; dec thousands with commas
    const size = base === 'OCT' || base === 'DEC' ? 3 : 4, sep = base === 'DEC' ? ',' : ' ';
    const neg = s.startsWith('-'), d = neg ? s.slice(1) : s;
    const out = d.replace(new RegExp(`\\B(?=(.{${size}})+$)`, 'g'), sep);
    return (neg ? '-' : '') + out;
  }

  // ── Tokenizer / evaluator ───────────────────────────────────────────────
  // Operators: + - * / %(mod) & | ^ ~ << >> and words AND OR XOR XNOR NAND NOR NOT MOD ROL ROR LSH RSH.
  // Numbers are in the current base; 0x / 0b / 0o / 0d prefixes override it.
  const WORDS = ['xnor', 'nand', 'nor', 'xor', 'and', 'not', 'mod', 'rol', 'ror', 'lsh', 'rsh', 'or'];
  const SYMBOL = { '×': '*', '÷': '/', '−': '-', '&': 'and', '|': 'or', '^': 'xor', '~': 'not', '%': 'mod', '<<': 'lsh', '>>': 'rsh' };
  function tokenize(text, base) {
    const toks = [];
    let i = 0;
    const s = String(text);
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      const rest = s.slice(i);
      let m;
      // (in HEX, B and D are digits: 0B10 as the keypad types it is the number B10; a lowercase 0b / 0d is still the prefix)
      if ((m = /^0([xbod])([0-9a-z]+)/i.exec(rest)) && !(base === 'HEX' && /[BD]/.test(m[1]))) {
        const b = { x: 'HEX', b: 'BIN', o: 'OCT', d: 'DEC' }[m[1].toLowerCase()];
        if (![...m[2]].every((d) => DIGIT_RE[b].test(d))) fail(`"${m[0]}" isn't a valid ${b} number`);
        toks.push({ t: 'num', v: BigInt((b === 'DEC' ? '' : '0' + m[1].toLowerCase()) + m[2]), start: i, end: i + m[0].length, prefixed: true });
        i += m[0].length; continue;
      }
      if ((m = new RegExp(`^(${WORDS.join('|')})\\b`, 'i').exec(rest))) {
        toks.push({ t: 'op', v: m[1].toLowerCase(), start: i, end: i + m[0].length }); i += m[0].length; continue;
      }
      if ((m = /^(<<|>>)/.exec(rest)) || (m = /^[+\-*/%&|^~×÷−()]/.exec(rest))) {
        const v = SYMBOL[m[0]] ?? m[0];
        toks.push({ t: v === '(' || v === ')' ? v : 'op', v, start: i, end: i + m[0].length }); i += m[0].length; continue;
      }
      if ((m = /^[0-9a-z]+/i.exec(rest))) {
        if (![...m[0]].every((d) => DIGIT_RE[base].test(d))) fail(`"${m[0]}" isn't a ${base} number`);
        const prefix = { HEX: '0x', OCT: '0o', BIN: '0b', DEC: '' }[base];
        toks.push({ t: 'num', v: BigInt(prefix + m[0]), start: i, end: i + m[0].length }); i += m[0].length; continue;
      }
      if (c === '.') fail('Programmer mode works with whole numbers');
      fail();
    }
    return toks;
  }

  // Binding powers (C order): | NOR < ^ XNOR < & NAND < shifts < + - < * / mod < unary
  const BINARY = { or: 1, nor: 1, xor: 2, xnor: 2, and: 3, nand: 3, lsh: 4, rsh: 4, rol: 4, ror: 4, '+': 5, '-': 5, '*': 6, '/': 6, mod: 6 };
  function evaluate(text, { base = 'DEC', word = 'QWORD', signed = true, shift = 'arithmetic' } = {}) {
    const bits = WIDTH[word];
    const W = (x) => wrap(x, bits, signed);
    const toks = tokenize(text, base);
    if (!toks.length) fail('Enter a number');
    let i = 0;
    const rot = (a, n, left) => {
      const k = ((n % BigInt(bits)) + BigInt(bits)) % BigInt(bits);
      const r = raw(a, bits), B = BigInt(bits);
      return W(left ? (r << k) | (r >> ((B - k) % B)) : (r >> k) | (r << ((B - k) % B)));
    };
    function apply(op, a, b) {
      switch (op) {
        case '+': return W(a + b);
        case '-': return W(a - b);
        case '*': return W(a * b);
        case '/': if (b === 0n) fail('Cannot divide by zero'); return W(a / b);
        case 'mod': if (b === 0n) fail('Cannot divide by zero'); return W(a % b);
        case 'and': return W(a & b);
        case 'or': return W(a | b);
        case 'xor': return W(a ^ b);
        case 'nand': return W(~(a & b));
        case 'nor': return W(~(a | b));
        case 'xnor': return W(~(a ^ b));
        case 'rol': return rot(a, b, true);
        case 'ror': return rot(a, b, false);
        case 'lsh':
          if (b < 0n) fail('Shift amount must be 0 or more');
          if (shift === 'rotate') return rot(a, b, true);
          return b >= BigInt(bits) ? 0n : W(a << b); // (1 << 2000000000 would build the whole number first)
        case 'rsh':
          if (b < 0n) fail('Shift amount must be 0 or more');
          if (shift === 'rotate') return rot(a, b, false);
          if (b >= BigInt(bits)) return shift === 'logical' || BigInt.asIntN(bits, a) >= 0n ? 0n : W(-1n);
          return shift === 'logical' ? W(raw(a, bits) >> b) : W(BigInt.asIntN(bits, a) >> b); // arithmetic keeps the sign bit
        default: fail();
      }
    }
    function expr(minBp) {
      let left = prefix();
      for (;;) {
        const t = toks[i];
        if (!t || t.t !== 'op' || !(t.v in BINARY) || BINARY[t.v] <= minBp) return left;
        i++;
        left = apply(t.v, left, expr(BINARY[t.v]));
      }
    }
    function prefix() {
      const t = toks[i++];
      if (!t) fail('Finish the expression');
      if (t.t === 'num') return W(t.v);
      if (t.t === '(') { const v = expr(0); if (toks[i++]?.t !== ')') fail('Close the bracket'); return v; }
      if (t.t === 'op' && t.v === '-') return W(-prefix());
      if (t.t === 'op' && t.v === '+') return prefix();
      if (t.t === 'op' && t.v === 'not') return W(~prefix());
      fail();
    }
    const v = expr(0);
    if (i < toks.length) fail(toks[i].t === ')' ? 'Extra closing bracket' : 'Invalid input');
    return v;
  }

  // Rewrite the numbers of an expression into another base (when the user switches HEX/DEC/OCT/BIN).
  function convertExpr(text, from, to, word = 'QWORD', signed = true) {
    const toks = tokenize(text, from);
    let out = '', last = 0;
    for (const t of toks) {
      out += text.slice(last, t.start);
      out += t.t === 'num' && !t.prefixed ? toBase(t.v, to, WIDTH[word], signed && to === 'DEC') : text.slice(t.start, t.end);
      last = t.end;
    }
    return out + text.slice(last);
  }

  // ── IEEE 754 ────────────────────────────────────────────────────────────
  const FMT = { 32: { e: 8, m: 23, bias: 127 }, 64: { e: 11, m: 52, bias: 1023 } };
  // ponytail: binary32 rounds via binary64 (Math.fround(Number(s))); double rounding can be off by
  // one ulp for decimals sitting exactly between two floats. Exact path: round the decimal rational directly.
  function parseFloatText(s) {
    const t = String(s).trim().toLowerCase().replace(/\s+/g, '');
    if (/^[+-]?nan$/.test(t)) return NaN;
    if (/^[+-]?(inf|infinity|∞)$/.test(t)) return t.startsWith('-') ? -Infinity : Infinity;
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t)) fail('Enter a decimal number, Infinity or NaN');
    return Number(t);
  }
  function floatToBits(x, fmt) {
    const dv = new DataView(new ArrayBuffer(8));
    if (fmt === 32) { dv.setFloat32(0, x); return BigInt(dv.getUint32(0)); }
    dv.setFloat64(0, x); return dv.getBigUint64(0);
  }
  function bitsToFloat(b, fmt) {
    const dv = new DataView(new ArrayBuffer(8));
    if (fmt === 32) { dv.setUint32(0, Number(BigInt.asUintN(32, b))); return dv.getFloat32(0); }
    dv.setBigUint64(0, BigInt.asUintN(64, b)); return dv.getFloat64(0);
  }
  function fields(b, fmt) {
    const { e, m, bias } = FMT[fmt];
    const sign = Number((b >> BigInt(e + m)) & 1n);
    const exponent = Number((b >> BigInt(m)) & ((1n << BigInt(e)) - 1n));
    const mantissa = b & ((1n << BigInt(m)) - 1n);
    const maxExp = (1 << e) - 1;
    let kind;
    if (exponent === maxExp) kind = mantissa === 0n ? (sign ? '−Infinity' : '+Infinity') : (mantissa >> BigInt(m - 1)) & 1n ? 'NaN (quiet)' : 'NaN (signaling)';
    else if (exponent === 0) kind = mantissa === 0n ? (sign ? '−0' : '+0') : 'Subnormal';
    else kind = 'Normal';
    const unbiased = exponent === 0 ? 1 - bias : exponent - bias;
    return { sign, exponent, mantissa, unbiased, kind, expBits: e, manBits: m, bias };
  }
  // Exact decimal value of the stored float (every binary float has a finite decimal expansion).
  function exactDecimal(b, fmt) {
    const f = fields(b, fmt);
    if (f.kind.startsWith('NaN')) return 'NaN';
    if (f.kind.endsWith('Infinity')) return f.sign ? '-Infinity' : 'Infinity';
    const sig = f.exponent === 0 ? f.mantissa : (1n << BigInt(f.manBits)) | f.mantissa;
    const e2 = f.unbiased - f.manBits; // value = sig × 2^e2
    const neg = f.sign ? '-' : '';
    if (sig === 0n) return neg + '0';
    if (e2 >= 0) return neg + (sig << BigInt(e2)).toString();
    const k = -e2;
    const digits = (sig * 5n ** BigInt(k)).toString().padStart(k + 1, '0');
    const whole = digits.slice(0, digits.length - k), frac = digits.slice(digits.length - k).replace(/0+$/, '');
    return neg + whole + (frac ? '.' + frac : '');
  }
  // a − b for exact decimal strings, shown with 6 significant digits ("0" when equal).
  function decimalDiff(a, b) {
    const parse = (s) => {
      const m = /^(-?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(s);
      if (!m) return null;
      const exp = Number(m[4] ?? 0) - m[3].length;
      if (Math.abs(exp) > 5000) return null; // 1e-999999999: far outside any float, and 10^|exp| would freeze the page
      let n = BigInt((m[2] + m[3]) || '0'); if (m[1]) n = -n;
      return exp >= 0 ? [n * 10n ** BigInt(exp), 1n] : [n, 10n ** BigInt(-exp)];
    };
    const p = parse(a), q = parse(b);
    if (!p || !q) return null;
    const num = p[0] * q[1] - q[0] * p[1], den = p[1] * q[1];
    if (num === 0n) return '0';
    const neg = num < 0n, n = neg ? -num : num;
    let e = n.toString().length - den.toString().length; // 10^e ≈ n/den
    let scaled = (n * 10n ** BigInt(Math.max(0, 5 - e))) / (den * 10n ** BigInt(Math.max(0, e - 5)));
    if (scaled < 100000n) { e -= 1; scaled = (n * 10n ** BigInt(Math.max(0, 5 - e))) / (den * 10n ** BigInt(Math.max(0, e - 5))); }
    const d = scaled.toString().slice(0, 6).replace(/0+$/, '');
    return `${neg ? '-' : ''}${d[0]}${d.length > 1 ? '.' + d.slice(1) : ''}e${e >= 0 ? '+' : ''}${e}`;
  }

  globalThis.Prog = { WIDTH, RADIX, wrap, raw, toBase, group, evaluate, convertExpr,
    FMT, parseFloatText, floatToBits, bitsToFloat, fields, exactDecimal, decimalDiff };
})();
