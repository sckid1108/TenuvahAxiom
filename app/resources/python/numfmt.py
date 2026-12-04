"""Number display: notation (normal/scientific/engineering/SI prefix) and complex forms.

Values are first rounded to the precision setting (float32/float64 shortest round-trip digits,
or 34 significant digits for 128-bit), then laid out from those digits, so no float noise
reaches the screen.
"""
from decimal import Context, Decimal

import numpy as np
import sympy as sp

DIGITS = {32: 7, 64: 16, 128: 34}
DTYPE = {32: np.float32, 64: np.float64}
NOTATIONS = ("normal", "scientific", "engineering", "si")
COMPLEX_FORMS = ("rect", "polar", "exp")
SI = {-30: "q", -27: "r", -24: "y", -21: "z", -18: "a", -15: "f", -12: "p", -9: "n", -6: "µ", -3: "m",
      0: "", 3: "k", 6: "M", 9: "G", 12: "T", 15: "P", 18: "E", 21: "Z", 24: "Y", 27: "R", 30: "Q"}
ANGLE_SUFFIX = {"deg": "°", "rad": "", "grad": " grad"}
ANGLE_PER_RAD = {"deg": 180 / sp.pi, "rad": sp.Integer(1), "grad": 200 / sp.pi}


def rounded(value, bits):
    """Decimal holding exactly the digits the precision setting can represent."""
    if bits == 128:
        # sp.Float, not sp.N: N() routes a raw mpmath value through float and loses digits.
        return Decimal(str(sp.Float(value, DIGITS[128])))
    try:
        with np.errstate(over="ignore"):
            f = DTYPE[bits](float(value))
    except OverflowError:
        f = np.inf
    if not np.isfinite(f) or (f == 0 and value != 0):
        # Beyond the float type's range (171!, 10^400, 10^-400): the digits the setting keeps, from the exact value,
        # instead of "Invalid input" or a nonzero number shown as 0
        return Decimal(str(sp.Float(value, DIGITS[bits])))
    return Decimal(str(f))  # numpy str = shortest round-trip for that dtype


def layout(d, notation):
    if d.is_nan() or d.is_infinite():
        raise ValueError("non-finite")
    if d == 0:
        return "0"
    d = d.normalize(Context(prec=60))  # the default context (28 digits) would round 128-bit values
    sign, digits, _ = d.as_tuple()
    s = "-" if sign else ""
    digits = "".join(map(str, digits))
    E = d.adjusted()  # exponent of the leading digit

    def mant(shift):  # digits with the point after shift+1 digits
        whole = digits[:shift + 1].ljust(shift + 1, "0")
        frac = digits[shift + 1:]
        return whole + ("." + frac if frac else "")

    if notation == "normal":
        if -7 <= E < 21:
            if E >= 0:
                return s + mant(E)
            return s + "0." + "0" * (-E - 1) + digits
        notation = "scientific"
    if notation == "scientific":
        return f"{s}{mant(0)}e{E:+d}"
    e3 = E - E % 3
    m = s + mant(E - e3)
    if notation == "si" and e3 in SI:
        return m + SI[e3]
    return m if e3 == 0 else f"{m}e{e3:+d}"


def fmt_real(value, bits, notation="normal"):
    return layout(rounded(value, bits), notation)


def fmt_number(value, bits=64, notation="normal", form="rect", angle="rad"):
    """value: a SymPy number (real or complex)."""
    if notation not in NOTATIONS or form not in COMPLEX_FORMS:
        raise ValueError("Unknown number format")
    v = sp.N(value, 40)
    re_, im_ = sp.re(v), sp.im(v)
    tiny = sp.Float("1e-30") * sp.Abs(v)  # looks like rounding residue of an exact cancellation (… + 1.4e-45i)
    parts = []  # the exact (real, imaginary) parts, worked out only when a component looks tiny

    def residue(i):
        """Is the tiny-looking component i (0 real, 1 imaginary) really zero? The exact value decides when it can:
        proved zero -> drop it, proved nonzero (√2 + 1e-31i) -> show it; unproved -> drop it only if it is still
        that small at 120 digits. A value with floats has no exact form: its tiny part is its own rounding."""
        if not isinstance(value, sp.Basic) or value.has(sp.Float):
            return True
        try:
            if not parts:
                parts.extend(value.as_real_imag())
            zero = parts[i].is_zero
            return zero if zero is not None else bool(abs(sp.N(parts[i], 120)) < sp.Float("1e-100") * sp.Abs(v))
        except Exception:  # when unsure, show it
            return False
    if im_ != 0 and abs(im_) < tiny and residue(1):
        v, im_ = re_, sp.Integer(0)
    elif re_ != 0 and abs(re_) < tiny and residue(0):
        v, re_ = im_ * sp.I, sp.Integer(0)
    if im_ == 0:
        return fmt_real(re_, bits, notation)
    if form == "rect":
        r = "" if re_ == 0 else fmt_real(re_, bits, notation)
        i = fmt_real(abs(im_), bits, notation)
        i = "" if i == "1" else i
        if not r:
            return ("-" if im_ < 0 else "") + i + "i"
        return f"{r} {'-' if im_ < 0 else '+'} {i}i"
    mag = fmt_real(sp.Abs(v), bits, notation)
    if form == "polar":
        theta = sp.N(sp.arg(v) * ANGLE_PER_RAD[angle], 40)
        return f"{mag} ∠ {fmt_real(theta, bits, notation)}{ANGLE_SUFFIX[angle]}"
    return f"{mag}·e^({fmt_real(sp.N(sp.arg(v), 40), bits, notation)}i)"  # exponential form: radians


def selftest():
    f = fmt_number
    assert f(sp.Integer(1024)) == "1024"
    assert f(sp.sqrt(2), 32) == "1.4142135"
    assert f(sp.sqrt(2), 64) == "1.4142135623730951"
    assert f(sp.sqrt(2), 128) == "1.414213562373095048801688724209698"
    assert f(sp.Rational(1, 10) + sp.Rational(2, 10)) == "0.3"
    assert f(sp.Float(0.1) + sp.Float(0.2)) == "0.30000000000000004"   # honest float64 sum
    assert f(sp.Integer(10) ** 25) == "1e+25"
    assert f(sp.Rational(1, 10**9)) == "1e-9"
    assert f(sp.Rational(-123456, 1)) == "-123456"
    assert f(sp.Rational(123456, 1), notation="scientific") == "1.23456e+5"
    assert f(sp.Rational(123456, 1), notation="engineering") == "123.456e+3"
    assert f(sp.Rational(47, 10**10), notation="engineering") == "4.7e-9"
    assert f(sp.Rational(4700), notation="si") == "4.7k"
    assert f(sp.Rational(22, 10**8), notation="si") == "220n"
    assert f(sp.Rational(1, 2), notation="si") == "500m"
    assert f(sp.Integer(5), notation="engineering") == "5"
    assert f(sp.Integer(10) ** 33, notation="si") == "1e+33"           # beyond Q -> engineering
    assert f(3 + 4 * sp.I) == "3 + 4i"
    assert f(3 - sp.I) == "3 - i"
    assert f(-2 * sp.I) == "-2i"
    assert f(3 + 4 * sp.I, form="polar", angle="deg") == "5 ∠ 53.13010235415598°"
    assert f(sp.I, form="polar", angle="grad") == "1 ∠ 100 grad"
    assert f(-1 + 0 * sp.I) == "-1"
    assert f(sp.I, form="exp") == "1·e^(1.5707963267948966i)"
    # beyond the float range: digits from the exact value; a cancellation residue isn't an imaginary part
    assert f(sp.factorial(171)) == "1.241018070217668e+309" and f(sp.Integer(10) ** -400) == "1e-400" and f(sp.Integer(10) ** 39, 32) == "1e+39"
    assert f((1 + sp.I * sp.sqrt(3)) ** sp.Rational(1, 3) + (1 - sp.I * sp.sqrt(3)) ** sp.Rational(1, 3)) == "2.367877026718093"
    # A tiny component the exact value proves nonzero stays, whatever the other part is (√2 + 1e-31i lost its i);
    # an exact cancellation's residue still goes, in every form. Components and phase compared, not the whole number.
    small, cancel = sp.sqrt(2) + sp.I / 10 ** 31, (1 + sp.I * sp.sqrt(3)) ** sp.Rational(1, 3) + (1 - sp.I * sp.sqrt(3)) ** sp.Rational(1, 3)
    re_, im_ = f(small).split(" + ")
    assert re_ == "1.4142135623730951" and im_ == "1e-31i" and f(1 + sp.I / 10 ** 31) == "1 + 1e-31i"
    mag, phase = f(small, form="polar").split(" ∠ ")
    assert mag == "1.4142135623730951" and float(phase) == float(sp.atan(sp.Rational(1, 10 ** 31) / sp.sqrt(2)))   # 7.07e-32 rad
    assert f(small, form="polar", angle="deg").endswith("°") and float(f(small, form="polar", angle="deg").split(" ∠ ")[1][:-1]) > 0
    mag, phase = f(small, form="exp").split("·e^(")
    assert mag == "1.4142135623730951" and phase.endswith("i)") and float(phase[:-2]) == float(sp.atan(sp.Rational(1, 10 ** 31) / sp.sqrt(2)))
    assert f(sp.I * sp.sqrt(2) + sp.Rational(1, 10 ** 31)) == "1e-31 + 1.4142135623730951i"        # a tiny real part too
    for form in COMPLEX_FORMS:
        assert f(cancel, form=form) == "2.367877026718093"                                           # no ∠ / e^ of a residue
        assert f(sp.sqrt(2) + sp.I * (sp.sin(1) ** 2 + sp.cos(1) ** 2 - 1), form=form) == "1.4142135623730951"   # unproved 0
    print("numfmt selftest ok")


if __name__ == "__main__":
    selftest()
