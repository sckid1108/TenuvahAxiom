"""Units in calculations: '5 V / 4.7 kΩ' -> 1.06383 mA, in every mode that does math (not Programmer or Date).

The rule (user decision 2026-10-15): a unit word written right after a number or a closing bracket is a unit
(5 V, 1kHz, 4.7 kΩ, 9.81 m/s^2, (x + 3) m). Single-letter units are only the SI symbols in SI_LETTERS; any other
single letter stays a variable (2a = 2·a, 3k = 3·k). A word on its own is always a variable or slider; write 2*m to
multiply a number by a variable named like a unit. Graph variables, e, i, π and anything followed by '(' are never units.

Pint reads the unit; SymPy carries it as a product of SI base-unit symbols (UnitSymbol), so algebra, calculus and
solving work with units for free. Angles (deg, rad, grad…) become plain numbers in the app's angle unit.
Results show the named SI unit with the best prefix (mA, kΩ), or 'expr to unit' converts.
"""
import functools
import math
import re

import sympy as sp

from numfmt import SI


class UnitSymbol(sp.Symbol):
    """An SI base unit inside an expression: a positive constant that prints as its name."""

    def _latex(self, printer):
        return r"\mathrm{%s}" % self.name

    def _sympystr(self, printer):
        return self.name


BASE = {"[length]": "m", "[mass]": "kg", "[time]": "s", "[current]": "A", "[temperature]": "K",
        "[substance]": "mol", "[luminosity]": "cd", "[information]": "bit"}
BASE_SYMBOLS = {n: UnitSymbol(n, positive=True) for n in BASE.values()}
SI_LETTERS = set("msgAVWJNCFHTKLS") | {"Ω"}
NEVER = {"x", "y", "z", "t", "r", "w", "θ", "φ", "e", "i", "pi", "inf", "to", "E", "I"}  # graph variables, constants
ANGLE_UNITS = {"deg", "degree", "degrees", "rad", "radian", "radians", "grad", "gradian", "gradians", "gon", "arcmin",
               "arcminute", "arcminutes", "arcsec", "arcsecond", "arcseconds", "turn", "turns", "rev", "revolution", "revolutions"}
ANGLE_RAD = {"arcmin": sp.pi / 10800, "arcsec": sp.pi / 648000, "deg": sp.pi / 180, "grad": sp.pi / 200, "gon": sp.pi / 200,
             "rad": sp.Integer(1), "turn": 2 * sp.pi, "rev": 2 * sp.pi}
WORD = re.compile(r"[A-Za-zΩμµ°][A-Za-zΩμµ]*")
NUMBER_END = re.compile(r"(?:(?<![A-Za-z_Ͱ-Ͽ\d.])(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|\))\s*$")
OFFSET = {"degC": "degC", "degree_Celsius": "degC", "celsius": "degC", "degF": "degF", "degree_Fahrenheit": "degF",
          "fahrenheit": "degF"}


# Temperatures convert exactly: kelvin = a·value + b (Pint's float offsets showed 22.9999999999999 degF)
TEMPERATURE = {"degC": (sp.Integer(1), sp.Rational(27315, 100)), "degF": (sp.Rational(5, 9), sp.Rational(45967, 100) * 5 / 9),
               "K": (sp.Integer(1), sp.Integer(0)), "kelvin": (sp.Integer(1), sp.Integer(0)), "degR": (sp.Rational(5, 9), sp.Integer(0))}
# J/(kg*degC), W/(m^2 degC): a bracketed denominator of units that holds °C or °F
STEP_GROUP = re.compile(r"/\s*\(((?:\s*\*?\s*[A-Za-zΩμµ]+(?:\^-?\d+(?:\.\d+)?)?)+)\s*\)(?:\^(-?\d+(?:\.\d+)?))?")


def flat_steps(text):
    """J/(kg*degC) -> J/kg/degC, and mV/ degC -> mV/degC: °C and °F are never variables, so the scanner may join them."""
    def flat(m):
        words, p = re.split(r"[*\s]+", m.group(1).strip()), sp.Rational(m.group(2) or 1)
        if not any(w.split("^")[0] in OFFSET for w in words):
            return m.group(0)
        powers = [(w.split("^")[0], sp.Rational((w.split("^") + ["1"])[1]) * p) for w in words]
        return "/" + "/".join(w if n == 1 else f"{w}^{format(float(n), 'g')}" for w, n in powers)
    return re.sub(r"([*/])\s+(?=deg[CF]\b)", r"\1", STEP_GROUP.sub(flat, text))


# Power levels are logarithmic: watts = reference·10^(level/10). Like temperatures they are no factor (Pint's
# 1 dBm = 1.26 mW made 30 dBm 37.8 mW): extract turns a level into watts, display turns watts back into a level.
LOGPOWER = {"dBm": sp.Rational(1, 1000), "dBW": sp.Integer(1),
            "dBµW": sp.Rational(1, 10**6), "dBμW": sp.Rational(1, 10**6), "dBuW": sp.Rational(1, 10**6)}


def logarithmic(word):
    """Pint's other logarithmic units (dB, Np, dBu, octave, decade): never a factor, refused with logarithmic_error."""
    try:
        u = ureg()
        return bool(getattr(u._units[u.get_name(word)].converter, "is_logarithmic", False))
    except Exception:
        return False


def logarithmic_error(word):
    if word == "dBu":  # Pint's dBu is dBµW; in audio it is a voltage (0 dBu = 0.775 V)
        return unit_error("dBu is ambiguous: write dBµW for a power level (dBu as a voltage isn't supported)")
    if word in ("octave", "decade"):
        return unit_error(f"An {word} is a frequency ratio, not a unit: multiply by {2 if word == 'octave' else 10} instead")
    return unit_error(f"{word} is a ratio that can mean power (10·log) or amplitude (20·log): write the ratio, like "
                      "10^(20/10) = 100 for 20 dB of power, or use dBm or dBW for a power level")


def ureg():
    import units  # lazy: units imports mathparse, which imports this module
    return units.ureg()


angle_k = sp.Integer(1)  # the current request's angle unit in radians (set by mathparse.Context), for 'to deg/rad/turn'


class AngleMark(sp.Symbol):
    """Marks 'an angle unit was written here' inside an expression while it is parsed (value 1, no dimension).
    Angles carry no dimension, so an angular speed and a frequency both come out as 1/s; the mark tells them apart
    per operand: trig consumes its argument's mark (sin(90 deg) is a plain 1), sums normalise their frequency terms
    (60 rpm + 1 Hz = 2 Hz: a full turn per cycle), and mathparse.Context removes every mark before returning
    (`finish`), keeping only the result's kind in `kinds` for display: 1/s with the mark = rad/s (deg/s in degree
    mode), without = Hz. 60 rpm = 6.283 rad/s = 1 Hz."""


ANG = AngleMark("_angle", positive=True)
FREQ = {BASE_SYMBOLS["s"]: -1}  # the dimension of a frequency and of an angular speed
# Context.expr/value result -> its angle-mark power (1 = angular speed, 0 = frequency), for 1/s results only.
# Reset per Context (one request at a time).
kinds = {}
# Units that may be written right against a number even when their letters are also variables (5mm, 1kHz, 3ft):
# an SI prefix on an SI symbol, and a few everyday two-letter ones. Any other two letters glued to a number are a
# product of variables (4ac, 2ab), never acres or abamperes.
STANDARD = re.compile(r"^(?:(?:[qryzafpnµμumcdhkMGTPEZYRQ]|da)?(?:m|s|g|A|V|W|J|N|C|F|H|T|K|L|S|Ω|Hz|Pa|Wb|mol|cd|eV|bit|B|Wh|Ah|VA)|ft|in|yd|mi|lb|oz|hr|ha|dB)$")


@functools.cache
def unit_factor(word, inner=False):
    """Unit word -> (SymPy factor in SI base symbols, is_angle) or None if it isn't a unit we accept.
    inner: after * or / in a compound unit, where h (hour) is a unit too (km/h); alone, 3h is 3·h."""
    if word in NEVER or (len(word) == 1 and word not in SI_LETTERS and not (inner and word == "h")):
        return None
    if word in OFFSET:  # in a compound unit (°C/W) a step in kelvin; Pint's 1 degC is the temperature 274.15 K
        return TEMPERATURE[OFFSET[word]][0] * BASE_SYMBOLS["K"], False
    if word in LOGPOWER or logarithmic(word):  # not factors: extract handles power levels, refuses the rest
        return None
    if word in ("rpm", "rps"):  # an angle per time, exactly, in the app's angle unit like every other angle
        return 2 * sp.pi / (60 if word == "rpm" else 1) / BASE_SYMBOLS["s"], True
    try:
        q = ureg().Quantity(1, word).to_base_units()
    except Exception:  # undefined, logarithmic (dB) or otherwise unusable
        return None
    mag = sp.Rational(f"{float(q.magnitude):.15g}")  # 15 digits: prefix math in Pint leaves noise (MeV = 1.6021766339999998e-13 J)
    if word in ANGLE_UNITS:  # exact radians per unit (Pint's float would make 30 deg ≠ π/6); the caller converts
        return next((v for k, v in ANGLE_RAD.items() if word.startswith(k)), mag), True
    f = mag
    for dim, exp in q.dimensionality.items():
        if dim not in BASE:
            return None
        f *= BASE_SYMBOLS[BASE[dim]] ** sp.Rational(exp)
    return f, False


def extract(text, angle_k, names=(), track=False):
    """Replace every 'number unit' with 'number*_qN' (a placeholder bound to the unit's SI factor).
    Returns (text, {placeholder: factor}). '25 degC' (an offset unit) becomes a kelvin value; in a compound unit
    (62 degC/W, 10 mV/degC, 0.004 /degC) it is a temperature step.
    names: the user's variable names. A word that is one of them is a variable. A word written right against the
    number that isn't a STANDARD unit is a product of variables when it has two letters (4ac, 2ab: ac = acre,
    ab = abampere… made b^2 - 4ac a unit error) or is made only of one-letter variables. 5mm, 1kHz and anything
    after a space (5 mA) stay units.
    track: write '((number + _zN)*_qN)' instead (the caller binds _zN to a plain symbol), so a zero quantity or a
    cancellation (0 V, 1 V - 1 V) keeps its unit for a dimension check (mathparse.Context.dimensioned_zero).
    Angle units carry the AngleMark ANG (see AngleMark)."""
    names = set(names)
    letters = {n for n in names if len(n) == 1}

    def variable(word, glued=False):
        if len(word) < 2:
            return False
        return word in names or (glued and not STANDARD.match(word) and (len(word) == 2 or all(c in letters for c in word)))

    def joined(j):  # does the unit go on at j: *unit, /unit?
        w = WORD.match(text, j + 1) if text[j:j + 1] in ("*", "/") else None
        return bool(w and not variable(w.group(0)) and unit_factor(w.group(0), True) and text[w.end():w.end() + 1] != "(")
    text = flat_steps(text)
    out, found, i = "", {}, 0
    while i < len(text):
        m = WORD.match(text, i)
        if m and m.group(0) in OFFSET and m.group(0) not in names and out.rstrip().endswith("/"):  # 0.004 /degC: per kelvin
            name = f"_q{len(found)}"
            out += f"(1*{name})"
            found[name] = unit_factor(m.group(0))[0]
            i = m.end()
            continue
        if not m or (i > 0 and re.match(r"[A-Za-z_Ͱ-Ͽ]", text[i - 1])) or not NUMBER_END.search(text[:i]):
            out += text[i]
            i += 1
            continue
        j, parts = i, []
        while True:  # a compound unit without spaces: m/s^2, N*m, kg*m^2*s^-3
            w = WORD.match(text, j)
            if not w or (text[w.end():w.end() + 1] == "("):
                break
            word = w.group(0)
            if variable(word, not parts and not text[i - 1:i].isspace()):
                break
            if word in OFFSET and not parts and text[w.end():w.end() + 1] != "^" and not joined(w.end()):
                parts.append(("offset", OFFSET[word]))
                j = w.end()
                break
            if word in LOGPOWER and not parts:
                parts.append(("level", word))
                j = w.end()
                break
            if not parts and logarithmic(word):
                raise logarithmic_error(word)
            info = unit_factor(word, bool(parts))
            if not info:
                break
            j = w.end()
            power = re.match(r"\^(-?\d+(?:\.\d+)?)", text[j:])  # m^2, s^-1, m^0.5
            if power:
                j += power.end()
            parts.append((info, sp.Rational(power.group(1)) if power else 1))
            if joined(j):
                parts.append(("op", text[j]))
                j += 1
                continue
            break
        if not parts:
            out += text[i]
            i += 1
            continue
        name = f"_q{len(found)}"
        start = operand_start(out)
        if parts[0][0] in ("offset", "level"):  # 25 degC -> kelvin, 30 dBm -> watts: a value, not a factor
            level = parts[0][0] == "level"
            try:
                float(out[start:].strip())
                value = sp.Rational(out[start:].strip())
            except (ValueError, TypeError):
                raise unit_error("Write a power level as a number, like 30 dBm" if level
                                 else "Write a temperature as a number, like 25 degC") from None
            # -5 degC, -10 dBm: a leading minus belongs to the value (negating the kelvin value gave -960 degF)
            head = out[:start].rstrip()
            if head.endswith("-") and (len(head) == 1 or head[:-1].rstrip()[-1:] in "(,*/+-^=<>"):
                value, start = -value, len(head) - 1
            if level:
                si, unit = LOGPOWER[parts[0][1]] * sp.Integer(10) ** (value / 10), unit_factor("W")[0]
            else:
                a, b = TEMPERATURE[parts[0][1]]
                si, unit = a * value + b, BASE_SYMBOLS["K"]
            out = out[:start] + (f"((({si})+_z{len(found)})*{name})" if track else f"(({si})*{name})")
            found[name] = unit
            i = j
            continue
        factor, divide = sp.Integer(1), False
        for part in parts:
            if part[0] == "op":
                divide = part[1] == "/"
                continue
            (f, is_angle), p = part
            if is_angle:
                f = f / angle_k * ANG  # this unit in the app's angle unit (deg in rad mode -> π/180), marked as an angle
            factor = factor / f ** p if divide else factor * f ** p
        operand = out[start:].rstrip()
        # one group: 5 V / 4.7 kΩ divides by the quantity
        out = out[:start] + (f"(({operand}+_z{len(found)})*{name})" if track else f"({operand}*{name})")
        found[name] = factor
        i = j
    return out, found


IDENT_END = re.compile(r"[A-Za-z_Ͱ-Ͽ][\wͰ-Ͽ]*$")


def operand_start(s):
    """Where the operand before a unit starts in s: a number, or a bracket group with its function name (sqrt(2) m);
    a power is taken whole (2^3 m = 8 m, not 2^(3 m))."""
    t = s.rstrip()
    if t.endswith(")"):
        depth, k = 0, len(t) - 1
        for k in range(len(t) - 1, -1, -1):
            depth += (t[k] == ")") - (t[k] == "(")
            if depth == 0:
                break
        while k > 0 and re.match(r"[\wͰ-Ͽ]", t[k - 1]):
            k -= 1
    else:
        k = NUMBER_END.search(t).start()
    head = t[:k].rstrip()
    if head.endswith("^"):  # the operand is an exponent: take the whole power
        base = head[:-1].rstrip()
        m = IDENT_END.search(base)
        return m.start() if m and not base.endswith(")") else operand_start(base)
    return k


def unit_error(msg):
    from mathparse import CalcError  # lazy: mathparse imports this module
    return CalcError(msg)


def has_units(e):
    return hasattr(e, "atoms") and bool(e.atoms(UnitSymbol))


def dims(e):
    """Unit exponents {UnitSymbol: power} of an expression; raises on adding mismatched units.
    Symbols other than units (x, I…) are treated as plain numbers."""
    if isinstance(e, UnitSymbol):
        return {e: sp.Integer(1)}
    if isinstance(e, sp.Add):
        terms = [dims(a) for a in e.args]
        if any(t != terms[0] for t in terms):
            raise unit_error("Can't add " + " and ".join(dict.fromkeys(explain(t) for t in terms)))
        return terms[0]
    if isinstance(e, sp.Mul):
        out = {}
        for a in e.args:
            for s, p in dims(a).items():
                out[s] = out.get(s, 0) + p
        return {s: p for s, p in out.items() if p != 0}
    if isinstance(e, sp.Pow):
        d = dims(e.base)
        if d and not e.exp.is_number:
            raise unit_error("A unit can't be raised to a variable power")
        return {s: p * e.exp for s, p in d.items()}
    if isinstance(e, (sp.Abs, sp.re, sp.im, sp.conjugate, sp.floor, sp.ceiling, sp.Min, sp.Max)):
        return dims(e.args[0])
    if isinstance(e, sp.Function) or isinstance(e, sp.Derivative):
        for a in e.args:
            if dims(a):
                raise unit_error(f"{type(e).__name__}() needs a plain number, not {explain(dims(a))}")
        return {}
    return {}


def describe(d):
    """For messages: the named unit (V, Ω) if there is one, else the SI base form; 'a number' if none."""
    if not d:
        return "a number"
    named = named_units().get(frozenset(d.items()))
    return named[0] if named else unit_text(d)


KINDS = {"m": "length", "g": "mass", "s": "time", "A": "current", "K": "temperature", "mol": "amount of substance",
         "cd": "luminous intensity", "Hz": "frequency", "N": "force", "Pa": "pressure", "J": "energy", "W": "power",
         "C": "charge", "V": "voltage", "F": "capacitance", "Ω": "resistance", "S": "conductance", "Wb": "magnetic flux",
         "T": "magnetic flux density", "H": "inductance", "bit": "information", "m/s": "speed", "m/s^2": "acceleration",
         "m^2": "area", "m^3": "volume", "kg/m^3": "density", "V/m": "electric field", "A/m": "magnetic field strength",
         "W/m^2": "intensity", "J/K": "entropy", "Ω*m": "resistivity", "S/m": "conductivity"}


def explain(d):
    """For plain-language messages: 'a length (m)', 'an energy (J)'; 'a plain number' without units."""
    if not d:
        return "a plain number"
    u = describe(d)
    k = KINDS.get(u)
    return f"{'an' if k[0] in 'aeiou' else 'a'} {k} ({u})" if k else u


def unit_text(d):
    """{m: 1, s: -2} -> 'm*s^-2' (re-typeable: the unit rule reads it back)."""
    order = list(BASE_SYMBOLS.values())
    items = sorted(d.items(), key=lambda kv: (bool(kv[1] < 0), order.index(kv[0])))
    return "*".join(s.name + ("" if p == 1 else f"^{p if p.is_Integer else format(float(p), 'g')}") for s, p in items)  # m^0.5 reads back; m^1/2 doesn't


@functools.cache
def named_units():
    """Named SI units by dimension (first wins), with whether they take a prefix (single names, but not K, cd, bit)."""
    table = {}
    for name in KINDS:
        f = unit_factor_compound(name)
        key = frozenset(dims(f).items())
        table.setdefault(key, (name, name.isalpha() and name not in ("K", "cd", "bit"), f / sp.Mul(*[s ** p for s, p in dims(f).items()])))
    return table


def raw_compound(text, k=sp.Integer(1)):
    """unit_factor_compound with its angle mark kept (rad/s carries ANG, Hz doesn't): display tells the kinds apart."""
    if text.strip() in OFFSET:  # degC as a graph axis unit: kelvin-sized steps
        return BASE_SYMBOLS["K"]
    if text.strip() in LOGPOWER or logarithmic(text.strip()):  # a level has no fixed size: no axis unit, no factor
        raise unit_error(f"{text.strip()} is logarithmic, so it can't be used here: use W or mW")
    rest, found = extract("1 " + text, k)
    if len(found) != 1 or rest.replace(" ", "") != "(1*_q0)":
        raise unit_error(f"Unknown unit: {text}")
    return next(iter(found.values()))


def unit_factor_compound(text, k=sp.Integer(1)):
    """'m/s^2' -> SI factor, through the same scanner as typed input (k: the angle unit, for angle targets).
    The whole text must be one unit: '5 m to cm/2' is an error, not 500 cm/2."""
    return strip(raw_compound(text, k))


def strip(e):
    """e without angle marks (an angle is a plain number in the app's angle unit)."""
    return e.xreplace({ANG: 1}) if hasattr(e, "xreplace") and e.has(ANG) else e


def ang_power(e):
    """The angle-mark power of a product (rad/s -> 1, Hz -> 0); for a sum, its terms' common power, else None.
    Marks inside function arguments don't count (sqrt(x deg) isn't an angle)."""
    if isinstance(e, sp.Add):
        powers = {ang_power(a) for a in e.args}
        return powers.pop() if len(powers) == 1 else None
    return sp.sympify(e.as_powers_dict().get(ANG, 0)) if isinstance(e, sp.Expr) else sp.Integer(0)


def frequency(e):
    try:
        return dims(e) == FREQ
    except Exception:  # (a unit error shows later, where the value is used)
        return False


def normalise(e):
    """Sums that mix frequencies and angular speeds (60 rpm + 1 Hz): each Hz term becomes a full turn per cycle,
    so the sum is one angular speed (2 Hz). Mixed powers other than 0 and 1 have no meaning here: an error."""
    if not e.has(ANG):
        return e
    if isinstance(e, sp.MatrixBase):
        return e.applyfunc(normalise)
    if not isinstance(e, sp.Basic) or not e.args:
        return e
    args = [normalise(a) for a in e.args]
    if isinstance(e, sp.Add) and all(frequency(a) for a in args):
        powers = {ang_power(a) for a in args}
        if len(powers) > 1:
            if powers != {0, 1}:
                raise unit_error("Can't tell a frequency (Hz) from an angular speed (rad/s) in this sum")
            turn = 2 * sp.pi / angle_k * ANG
            args = [a if ang_power(a) == 1 else a * turn for a in args]
        return sp.Add(*args)
    return e.func(*args) if args != list(e.args) else e


def finish(e):
    """A parsed result ready to leave mathparse: frequency sums normalised, the kind of a 1/s result remembered in
    `kinds`, every angle mark removed."""
    if not hasattr(e, "has") or not e.has(ANG):
        if isinstance(e, sp.Expr) and e.has(BASE_SYMBOLS["s"]) and frequency(e):
            kinds[e] = sp.Integer(0)
        return e
    summed = normalise(e)
    if isinstance(summed, sp.Expr) and summed.is_number and summed.is_zero and frequency(strip(e)):
        summed = sp.Mul(sp.Integer(0), BASE_SYMBOLS["s"] ** -1, evaluate=False)  # 60 rpm - 1 Hz = 0 Hz, not a plain 0
    e = summed
    power = ang_power(e) if isinstance(e, sp.Expr) and frequency(e) else None
    e = strip(e)
    if power is not None:
        kinds[e] = power
    return e


def calc_unit(unit):
    """A unit as the calculator reads it ('m s^-1' -> 'm*s^-1'), or None if the unit rule can't read all of it."""
    text = "*".join(unit.split()).replace("ohm", "Ω")
    if text in LOGPOWER:  # '30 dBm' reads back as 1 W (extract's level path)
        return text
    try:
        rest, found = extract("1 " + text, sp.Integer(1))
    except Exception:
        return None
    return text if len(found) == 1 and rest == "(1*_q0)" else None


def matrix_parts(m, entry):
    """Matrix -> (LaTeX, text) with each entry shown by entry(e) -> (latex, text), so units stay per entry: [[0], [2 J]]."""
    rows = [[entry(m[i, j]) for j in range(m.cols)] for i in range(m.rows)]
    lx = r"\left[\begin{matrix}" + r" \\ ".join(" & ".join(l for l, _ in r) for r in rows) + r"\end{matrix}\right]"
    return lx, "[" + ", ".join("[" + ", ".join(t for _, t in r) + "]" for r in rows) + "]"


def split_to(text):
    """'expr to unit' -> (expr, unit); 'expr' -> (expr, None). Also → (normalised to ' to ' by the parser)."""
    m = re.match(r"^(.*\S)\s+(?:to|→)\s+(\S.*)$", text.replace("→", " to "), re.S)  # µ (micro sign) and μ both work
    if not m:
        return text, None
    # the target gets the same ° spellings as the expression (… to °F was read as degrees of angle)
    return m.group(1), m.group(2).strip().replace("°C", "degC").replace("°F", "degF").replace("°", "deg")


def separate(e):
    """Quantity -> (value in SI, unit exponents). Raises ValueError on mismatched units."""
    d = dims(e)
    mono = sp.Mul(*[s ** p for s, p in d.items()])
    value = sp.simplify(e / mono)
    if has_units(value):  # units left inside functions etc.: give up on splitting
        raise unit_error("Couldn't separate the units")
    return value, d


def display(e, target=None):
    """Quantity -> (value in the display unit, unit text, unit LaTeX). target: unit text or None (best prefix)."""
    value, d = separate(e)
    turn = 2 * sp.pi / angle_k
    power = kinds.get(e, 0) if d == FREQ else 0  # 1 = an angular speed (rad/s, rpm), 0 = a frequency (Hz)
    if power not in (0, 1):
        raise unit_error("Can't tell whether this is a frequency (Hz) or an angular speed (rad/s)")
    angular = power == 1
    if target:
        if target in OFFSET or target in ("K", "kelvin", "degR"):
            if d != {BASE_SYMBOLS["K"]: 1}:
                raise unit_error(f"Can't convert {explain(d)} to {target}")
            unit = OFFSET.get(target, target)
            a, b = TEMPERATURE[unit]
            return (value - b) / a, unit, latex_unit(unit)
        if target in LOGPOWER:  # watts -> level = 10·log10(P / reference)
            if d != dims(unit_factor("W")[0]):
                raise unit_error(f"Can't convert {explain(d)} to {target}")
            if not (value.is_number and value.is_positive):
                raise unit_error(f"Only a positive power has a level in {target}")
            level = sp.simplify(sp.expand_log(10 * sp.log(value / LOGPOWER[target], 10), force=True))  # 7 dBm: 7, not 10·ln(10^0.7)/ln 10
            return level, target, latex_unit(target)
        if logarithmic(target):
            raise logarithmic_error(target)
        raw = raw_compound(target, angle_k)  # an angle target is in the app's angle unit, like the value
        f = strip(raw)
        if dims(f) != d:
            raise unit_error(f"Can't convert {explain(d)} to {target}")
        to_angular = ang_power(raw) == 1
        if d == FREQ and angular != to_angular:  # rpm or rad/s <-> Hz: a full turn per cycle
            value = value * turn if to_angular else value / turn
        return value / (f / sp.Mul(*[s ** p for s, p in d.items()])), target, latex_unit(target)
    if not d:
        return value, "", ""
    named = named_units().get(frozenset(d.items()))
    if not named:
        return value, unit_text(d), latex_unit(unit_text(d))
    name, prefixable, factor = named
    if name == "Hz" and angular:
        unit = {sp.Integer(1): "rad/s", sp.pi / 180: "deg/s", sp.pi / 200: "grad/s"}[angle_k]
        return value, unit, latex_unit(unit)
    v = value / factor
    c = v if v.is_number else v.as_coeff_Mul()[0]  # an expression (t/500 A): the prefix follows its coefficient -> (2*t) mA
    size = abs(float(sp.N(c))) if prefixable and c.is_number and c.is_real else 0
    if size and math.isfinite(size):  # (a value beyond the float range keeps the plain unit)
        e3 = int(math.floor(math.log10(size) / 3)) * 3
        e3 = max(-30, min(30, e3))
        if name == "s":
            e3 = min(e3, 0)  # 3600 s, not 3.6 ks
        if e3 and SI.get(e3):
            return v / sp.Integer(10) ** e3, SI[e3] + name, latex_unit(SI[e3] + name)
    return v, name, latex_unit(name)


def latex_unit(u):
    u = u.replace("Ω", r"\Omega ").replace("µ", r"\mu ").replace("μ", r"\mu ")
    u = re.sub(r"\^(-?\d+(?:[./]\d+)?)", r"^{\1}", u).replace("*", r"\,")
    return r"\mathrm{%s}" % u


def selftest():
    from mathparse import Context, CalcError, show

    def q(text, angle="rad", vars_=()):
        ctx = Context(angle, vars_)
        expr_text, target = split_to(text)
        v, u, _ = display(ctx.expr(expr_text), target)
        return f"{show(v)} {u}".strip()
    assert q("5 V / 4.7 kΩ") == "50/47 mA"
    assert q("9.81 m/s^2 * 2 s") == "981/50 m/s"
    assert q("60 mph * 2 hour to km") == "603504/3125 km"                                 # 193.12128 km, exact
    assert q("2 A * 50 Ω to mV") == "100000 mV"
    assert q("1 kWh / (3 hour) to W") == "1000/3 W"
    assert q("3m") == "3 m" and q("2a", vars_=[{"name": "a", "value": "5"}]) == "10"   # SI letter vs variable
    assert q("2*m", vars_=[{"name": "m", "value": "4"}]) == "8"                          # explicit product: variable
    assert q("(1 + 2) m") == "3 m"                                                        # unit after a bracket
    assert q("1kHz") == "1 kHz" and q("2.2 µF") == "11/5 µF" and q("4.7 kohm") == "47/10 kΩ"
    assert q("100 degC to degF").startswith("212")
    assert q("30 deg", angle="deg") == "30" and q("30 deg") == "pi/6"                     # angles: the app's unit
    assert q("1 min(3, 4)") == "3"                                                         # min( is the function
    assert q("2 kg + 500 g") == "5/2 kg" and q("3 m^3*s^-2") == "3 m^3*s^-2"
    assert q("5 V / 4.7 kΩ to mA") == "50/47 mA"                                        # a quantity is one group
    assert q("2^3 m") == "8 m" and q("sqrt(4) m") == "2 m"                               # the whole power / call
    assert q("30 deg", angle="grad") == "100/3"
    # Power levels are logarithmic (they were read as factors: 30 dBm was 37.8 mW, 10 mW to dBm was 7.94)
    assert q("30 dBm to W") == "1 W" and q("0 dBm") == "1 mW" and q("-10 dBm") == "100 µW"
    assert q("10 mW to dBm") == "10 dBm" and q("10 mW to dBW") == "-20 dBW" and q("30 dBm to dBW") == "0 dBW"
    assert q("10 dBm + 10 dBm") == "20 mW" and q("20 dBµW") == "100 µW" and q("20 dBuW to µW") == "100 µW"
    assert q("P to mW", vars_=[{"name": "P", "value": "30 dBm"}]) == "1000 mW"
    assert q("7 dBm to dBm") == "7 dBm"                                                     # irrational watts round-trip
    assert calc_unit("dBm") == "dBm"                                                         # a level reads back (as watts)
    for bad, says in [("20 dB", "ratio"), ("1 Np", "ratio"), ("3 dBu", "ambiguous"), ("2 octave", "frequency ratio"),
                      ("1 W to dB", "ratio"), ("0 W to dBm", "positive"), ("1 m to dBm", "length"),
                      ("(30) dBm", "number")]:
        try:
            q(bad)
            raise AssertionError(f"{bad} gave a value")
        except CalcError as e:
            assert says in str(e), (bad, str(e))
    try:
        unit_factor_compound("dBm")                                                           # no graph axis in dBm
        raise AssertionError("dBm became a factor")
    except CalcError as e:
        assert "logarithmic" in str(e), str(e)
    # 2026-11-09 audit: negative offset temperatures, angle targets in the app's unit, variables that spell a unit,
    # decimal unit powers, rpm as a frequency, h after "/", nothing after the target unit
    assert q("-5 degC to degF") == "23 degF" and q("-40 degF to degC") == "-40 degC", (q("-5 degC to degF"), q("-40 degF to degC"))
    assert q("90 deg to rad", angle="deg") == "pi/2 rad" and q("2 rad to deg", angle="deg") == "360/pi deg"
    assert q("1 turn to deg", angle="grad") == "360 deg" and q("(pi) rad to deg") == "180 deg"
    abc = [{"name": "a", "value": "1"}, {"name": "b", "value": "5"}, {"name": "c", "value": "6"}]
    assert q("5 mA", vars_=[{"name": "m", "value": "2"}, {"name": "A", "value": "3"}]) == "5 mA"
    assert q("b^2 - 4ac", vars_=abc) == "1" and q("2ab", vars_=abc) == "10" and q("2 dt", vars_=[{"name": "dt", "value": "3"}]) == "6"
    assert q("4 m^0.5 * 1 m^0.5") == "4 m" and q("2 m^0.5") == "2 m^0.5" and q("60 mph to km/h") == "301752/3125 km/h"
    assert q("60 rpm") == "2*pi rad/s" and q("60 rpm to rad/s") == "2*pi rad/s" and q("-5 °C to °F") == "23 degF"
    assert q("60 rpm to Hz") == "1 Hz" and q("1 Hz to rpm") == "60 rpm" and q("60 rpm to deg/s") == "360 deg/s" and q("1 rad/s") == "1 rad/s"
    assert q("60 rpm", angle="deg") == "360 deg/s" and q("360 deg/s to Hz", angle="deg") == "1 Hz" and q("50 Hz") == "50 Hz"
    assert q("3000 rpm * 0.1 m to m/s") == "10*pi m/s" and q("2 Hz to rad/s") == "4*pi rad/s"
    mv = [{"name": "m", "value": "2"}, {"name": "s", "value": "3"}, {"name": "k", "value": "4"}]
    assert q("5mm", vars_=mv) == "5 mm" and q("1kHz", vars_=mv) == "1 kHz" and q("3ms", vars_=mv) == "3 ms" and q("2ab") == "2*a*b"
    assert unit_factor_compound("degC") == BASE_SYMBOLS["K"]
    # In a compound unit °C is a temperature step, not a temperature (5 W * 62 °C/W was 1675.75 K·kg… with a variable W)
    for text, want in [("5 W * 62 °C/W", "310 K"), ("62 degC/W * 5 W", "310 K"), ("62degC/W to K/W", "62 K/W"),
                       ("62 K/W to °C/W", "62 degC/W"), ("25 degC + 5 W * 62 °C/W to degC", "335 degC"),
                       ("2 mV/°C * 10 K", "20 mV"), ("10 mV/degC to mV/K", "10 mV/K"), ("9 mV/K to mV/°F", "5 mV/degF"),
                       ("1.8 °F/W * 5 W", "5 K"), ("100 W/(m^2*°C) * 2 m^2 * 3 K", "600 W"), ("4186 J/(kg °C) * 2 kg * 1 K", "2093/250 kJ"),
                       ("4186 J/kg/degC to J/(kg*°C)", "4186 J/(kg*degC)"), ("0.004 /°C * 50 K", "1/5"), ("1/degC * 3 K", "3"),
                       ("1 / °C * 3 K", "3"), ("3 degC^2 to K^2", "3 K^2"), ("20 °C/min * 2 min", "40 K"),
                       ("-5 °C/W * 2 W", "-10 K"), ("8 W/(m*degC)^2 to W/m^2/K^2", "8 W/m^2/K^2"), ("25 °C to K", "5963/20 K"), ("25 degC/2 to K", "5963/40 K"),
                       ("10 mil to mm", "127/500 mm"), ("1 in to mil", "1000 mil"), ("5 mils", "127 µm"), ("10mil * 5 mil to mil^2", "50 mil^2")]:
        assert q(text) == want, (text, q(text), want)
    # 2026-12-02 review 03: the angle kind belongs to each operand (trig consumes it; sums normalise Hz terms), and a
    # dimensioned zero keeps its unit (0 V, cancellation) while still failing a wrong target
    for angle in ("rad", "deg", "grad"):
        a = lambda text, angle=angle, vars_=(): q(text, angle=angle, vars_=vars_)
        assert a("1 Hz*sin(90 deg) to Hz") == "1 Hz" and a("1 Hz*sin(90 deg)") == "1 Hz" and a("cos(0 rad)*2 Hz") == "2 Hz"
        assert a("60 rpm + 1 Hz to Hz") == "2 Hz" and a("1 Hz + 60 rpm to rpm") == "120 rpm" and a("60 rpm - 1 Hz") == "0 Hz"
        assert a("60 rpm to Hz") == "1 Hz" and a("1 Hz to rad/s") == "2*pi rad/s" and a("2 rad / (1 s) to rad/s") == "2 rad/s"
        assert a("0 V to mV") == "0 mV" and a("1 V - 1 V to mV") == "0 mV" and a("0 V") == "0 V" and a("2*(0 V) to mV") == "0 mV"
        assert a("v to mV", vars_=[{"name": "v", "value": "0 V"}]) == "0 mV" and a("0 degC to degF") == "32 degF"
        assert a("-40 degF to degC") == "-40 degC" and a("90 deg to rad") == "pi/2 rad"
        assert not Context(angle).expr("60 rpm + 30 deg/s + sin(30 deg)").atoms(AngleMark)   # no mark leaves mathparse
        for bad, msg in [("0 V to s", "Can't convert a voltage (V) to s"), ("1 V - 1 V to s", "Can't convert a voltage (V) to s"),
                         ("(1 rad/s)^2/(1 Hz)", "Can't tell whether this is a frequency (Hz) or an angular speed (rad/s)")]:
            try:
                a(bad)
                raise AssertionError(bad)
            except CalcError as err:
                assert str(err) == msg, (bad, str(err))
    for bad, msg in [("5 m to cm/2", "Unknown unit: cm/2"),
                     ("2 m + 3 s", "Can't add a length (m) and a time (s)"),
                     ("5 V to A", "Can't convert a voltage (V) to A"), ("sin(2 m)", "sin() needs a plain number, not a length (m)"),
                     ("1 J + 2 kg*m", "Can't add m*kg and an energy (J)")]:
        try:
            q(bad)
            raise AssertionError(bad)
        except (ValueError, CalcError) as err:
            assert str(err) == msg, (bad, str(err))
    print("quantity selftest ok")
