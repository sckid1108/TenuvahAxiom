// Programmer core: integer evaluator (word sizes, signedness, bitwise, shifts) and IEEE 754.
//   node dev\tests\programmer.test.mjs
await import('../../app/src/frontend/progcore.js');
const P = globalThis.Prog;
let failed = 0;
const eq = (name, got, want) => {
  const pass = got === want;
  if (!pass) failed++;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${pass ? '' : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};
const ev = (text, o = {}) => { try { return P.evaluate(text, o).toString(); } catch (e) { return 'ERROR ' + e.message; } };
const hex = (text, o = {}) => { try { const v = P.evaluate(text, { base: 'HEX', ...o }); return P.toBase(v, 'HEX', P.WIDTH[o.word ?? 'QWORD'], o.signed ?? true); } catch (e) { return 'ERROR ' + e.message; } };

// Arithmetic with precedence and fixed width
eq('precedence', ev('2 + 3 * 4'), '14');
eq('brackets', ev('(2 + 3) * 4'), '20');
eq('integer division truncates toward zero', ev('-7 / 2'), '-3');
eq('mod follows the dividend sign', ev('-7 mod 3'), '-1');
eq('% is mod', ev('17 % 5'), '2');
eq('divide by zero', ev('1 / 0'), 'ERROR Cannot divide by zero');
eq('BYTE signed overflow wraps', ev('127 + 1', { word: 'BYTE' }), '-128');
eq('BYTE unsigned wraps', ev('255 + 1', { word: 'BYTE', signed: false }), '0');
eq('WORD signed', ev('0x8000', { word: 'WORD' }), '-32768');
eq('WORD unsigned', ev('0x8000', { word: 'WORD', signed: false }), '32768');
eq('QWORD max', ev('9223372036854775807 + 1'), '-9223372036854775808');
eq('QWORD unsigned max', ev('0 - 1', { signed: false }), '18446744073709551615');
eq('DWORD multiply wraps', ev('65536 * 65536', { word: 'DWORD' }), '0');

// Bases and prefixes
eq('hex input', ev('FF + 1', { base: 'HEX' }), '256');
eq('bin input', ev('1010 + 1', { base: 'BIN' }), '11');
eq('oct input', ev('17', { base: 'OCT' }), '15');
eq('prefix overrides base', ev('0xFF + 0b11 + 0o10 + 0d5', { base: 'BIN' }), '271');
eq('bad digit for base', ev('102', { base: 'BIN' }), 'ERROR "102" isn\'t a BIN number');
eq('decimal point rejected', ev('1.5'), 'ERROR Programmer mode works with whole numbers');
eq('hex digits are not operator words', ev('ADD', { base: 'HEX' }), '2781');
eq('toBase HEX of -1 BYTE', P.toBase(-1n, 'HEX', 8, true), 'FF');
eq('toBase BIN DWORD', P.toBase(5n, 'BIN', 32, true), '101');
eq('toBase DEC signed BYTE 0xFF', P.toBase(255n, 'DEC', 8, true), '-1');
eq('group hex', P.group('DEADBEEF', 'HEX'), 'DEAD BEEF');
eq('group bin', P.group('101101', 'BIN'), '10 1101');
eq('group dec', P.group('-1234567', 'DEC'), '-1,234,567');
eq('group oct', P.group('17777', 'OCT'), '17 777');

// Bitwise
eq('AND', hex('F0 AND 3C'), '30');
eq('OR', hex('F0 OR 0F'), 'FF');
eq('XOR', hex('FF XOR 0F'), 'F0');
eq('NOT BYTE', hex('NOT 0F', { word: 'BYTE' }), 'F0');
eq('NAND BYTE', hex('F0 NAND 3C', { word: 'BYTE' }), 'CF');
eq('NOR BYTE', hex('F0 NOR 0F', { word: 'BYTE' }), '0');
eq('XNOR BYTE', hex('FF XNOR 0F', { word: 'BYTE' }), 'F');
eq('symbols & | ^ ~', hex('(F0 & 3C) | (1 ^ 3) | ~FFFFFFFFFFFFFFFF'), '32');
eq('AND binds tighter than OR', ev('1 OR 2 AND 0'), '1');

// Shifts: arithmetic / logical / rotate
eq('<< arithmetic', ev('1 << 4'), '16');
eq('>> arithmetic keeps sign', ev('-16 >> 2'), '-4');
eq('>> logical on BYTE', hex('80 >> 1', { word: 'BYTE', shift: 'logical' }), '40');
eq('>> arithmetic on BYTE 0x80', hex('80 >> 1', { word: 'BYTE' }), 'C0');
eq('<< rotate mode = ROL', hex('81 << 1', { word: 'BYTE', shift: 'rotate' }), '3');
eq('>> rotate mode = ROR', hex('81 >> 1', { word: 'BYTE', shift: 'rotate' }), 'C0');
eq('ROL word', hex('8001 ROL 4', { word: 'WORD' }), '18');
eq('ROR word', hex('8001 ROR 4', { word: 'WORD' }), '1800');
eq('ROL by width = identity', hex('A5 ROL 8', { word: 'BYTE' }), 'A5');
eq('shift precedence below +', ev('1 << 1 + 1'), '4');
eq('negative shift', ev('1 << -1'), 'ERROR Shift amount must be 0 or more');
eq('shift past width', ev('1 << 70', { word: 'QWORD' }), '0');

// Errors and conversion between bases
eq('unclosed bracket', ev('(1 + 2'), 'ERROR Close the bracket');
eq('dangling operator', ev('1 +'), 'ERROR Finish the expression');
eq('convert DEC->HEX', P.convertExpr('255 AND (16 << 2)', 'DEC', 'HEX'), 'FF AND (10 << 2)');
eq('convert HEX->BIN keeps prefixes', P.convertExpr('F + 0d10', 'HEX', 'BIN'), '1111 + 0d10');
eq('convert BIN->DEC signed', P.convertExpr('11111111', 'BIN', 'DEC', 'BYTE', true), '-1');

// IEEE 754
const bits = (x, f) => P.floatToBits(x, f).toString(16).toUpperCase().padStart(f / 4, '0');
eq('0.1 binary32 bits', bits(0.1, 32), '3DCCCCCD');
eq('0.1 binary64 bits', bits(0.1, 64), '3FB999999999999A');
eq('-2 binary32', bits(-2, 32), 'C0000000');
eq('exact 0.1 in binary32', P.exactDecimal(0x3DCCCCCDn, 32), '0.100000001490116119384765625');
eq('exact 0.1 in binary64', P.exactDecimal(0x3FB999999999999An, 64), '0.1000000000000000055511151231257827021181583404541015625');
eq('exact 2^100', P.exactDecimal(P.floatToBits(2 ** 100, 64), 64), '1267650600228229401496703205376');
eq('smallest subnormal binary32', P.exactDecimal(1n, 32).slice(0, 12), '0.0000000000');
eq('class normal', P.fields(0x3DCCCCCDn, 32).kind, 'Normal');
eq('class subnormal', P.fields(1n, 32).kind, 'Subnormal');
eq('class +0', P.fields(0n, 64).kind, '+0');
eq('class -0', P.fields(P.floatToBits(-0, 64), 64).kind, '−0');
eq('class +inf', P.fields(P.floatToBits(Infinity, 32), 32).kind, '+Infinity');
eq('class -inf', P.fields(P.floatToBits(-Infinity, 64), 64).kind, '−Infinity');
eq('class quiet NaN', P.fields(0x7FC00000n, 32).kind, 'NaN (quiet)');
eq('class signaling NaN', P.fields(0x7F800001n, 32).kind, 'NaN (signaling)');
const f = P.fields(0x3DCCCCCDn, 32);
eq('fields of 0.1f', `${f.sign} ${f.exponent} ${f.unbiased} ${f.mantissa.toString(16)}`, '0 123 -4 4ccccd');
eq('bits -> float', P.bitsToFloat(0x40490FDBn, 32).toFixed(6), '3.141593');
eq('parse -0', Object.is(P.parseFloatText('-0'), -0), true);
eq('parse inf', P.parseFloatText('-Infinity'), -Infinity);
eq('parse rejects junk', (() => { try { P.parseFloatText('1..2'); return 'no error'; } catch (e) { return e.message; } })(), 'Enter a decimal number, Infinity or NaN');
eq('error of 0.1 in binary32', P.decimalDiff('0.100000001490116119384765625', '0.1'), '1.49011e-9');
eq('error of exact value', P.decimalDiff('0.5', '0.5'), '0');
eq('error of 0.1 in binary64', P.decimalDiff(P.exactDecimal(0x3FB999999999999An, 64), '0.1'), '5.55111e-18');

// 2026-11-09 audit: HEX numbers that look like 0b/0d prefixes, shifts past the word size, absurd exponents
eq('HEX 0B10 is the number B10', hex('0B10'), 'B10');
eq('HEX 0D12 is the number D12', hex('0D12'), 'D12');
eq('HEX A + 0B1', hex('A + 0B1'), 'BB');
eq('DEC 0b10 is still binary', ev('0b10'), '2');
eq('HEX 0x10 prefix still works', hex('0x10'), '10');
eq('shift left by a huge count is 0', ev('1 << 2000000000'), '0');
eq('shift left by the word size is 0', ev('1 << 64'), '0');
eq('arithmetic shift right past the word keeps the sign', ev('-8 >> 100'), '-1');
eq('logical shift right past the word is 0', ev('-8 >> 100', { shift: 'logical' }), '0');
eq('decimalDiff refuses a 10^999999999 scale', P.decimalDiff('1', '1e-999999999'), null);

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
