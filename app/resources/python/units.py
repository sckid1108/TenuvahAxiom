"""Units (Pint) and constants (SciPy CODATA 2022): the 'convert' and 'constants' ops.

convert: action catalog  -> {categories: [{id, name, units: [[pint, label]]}]}
         action category -> {category, value, from} -> {values: [[pint, label, formatted, calc]]}
         action text     -> {expr: "60 mph to km/h"} -> {input, result, also?, calc} (any Pint unit; no target -> SI base + compact)
constants: [{name, value, unit, uncertainty, calc, calc_note?, symbol?, var?}], CODATA 2022 as shipped in SciPy.
calc (everywhere): the value with its unit as the calculator reads it back ("96.56064 km/h", "299792458 m*s^-1"; an
SI form when the unit has no calculator spelling), checked by evaluating it; null when no checked spelling exists
(constants then say why in calc_note). formatted/result stay the display text.
Conversions run in float64 and show 15 significant digits (Pint's float math leaves noise such as 211.99999999999991 °F).
"""
import functools
import math
import re

import pint
import scipy
import sympy as sp

import quantity
from scipy import constants as sc

import numfmt
from mathparse import CalcError, context

CATEGORIES = [
    ("length", "Length", "nanometer Nanometres; micrometer Micrometres; millimeter Millimetres; centimeter Centimetres; meter Metres; "
     "kilometer Kilometres; inch Inches; foot Feet; yard Yards; mile Miles; nautical_mile Nautical miles; thou Mils (thou); "
     "angstrom Ångströms; astronomical_unit Astronomical units; light_year Light-years; parsec Parsecs"),
    ("area", "Area", "mm^2 Square millimetres; cm^2 Square centimetres; m^2 Square metres; hectare Hectares; km^2 Square kilometres; "
     "in^2 Square inches; ft^2 Square feet; yd^2 Square yards; acre Acres; mile^2 Square miles"),
    ("volume", "Volume", "milliliter Millilitres; liter Litres; m^3 Cubic metres; cm^3 Cubic centimetres; in^3 Cubic inches; "
     "ft^3 Cubic feet; yd^3 Cubic yards; teaspoon Teaspoons (US); tablespoon Tablespoons (US); fluid_ounce Fluid ounces (US); "
     "cup Cups (US); pint Pints (US); quart Quarts (US); gallon Gallons (US); imperial_fluid_ounce Fluid ounces (UK); "
     "imperial_pint Pints (UK); imperial_gallon Gallons (UK)"),
    ("mass", "Weight and mass", "milligram Milligrams; gram Grams; kilogram Kilograms; metric_ton Metric tonnes; carat Carats; "
     "grain Grains; ounce Ounces; pound Pounds; stone Stone; short_ton Short tons (US); long_ton Long tons (UK)"),
    ("temperature", "Temperature", "degree_Celsius Celsius; degree_Fahrenheit Fahrenheit; kelvin Kelvin; degree_Rankine Rankine"),
    ("energy", "Energy", "electron_volt Electron volts; joule Joules; kilojoule Kilojoules; calorie Thermal calories; "
     "kilocalorie Food calories; watt_hour Watt-hours; kilowatt_hour Kilowatt-hours; foot_pound Foot-pounds; "
     "british_thermal_unit British thermal units; therm Therms; erg Ergs"),
    ("power", "Power", "watt Watts; kilowatt Kilowatts; megawatt Megawatts; horsepower Horsepower (mechanical); "
     "metric_horsepower Horsepower (metric); Btu/hour BTUs per hour; foot_pound/second Foot-pounds per second; erg/second Ergs per second"),
    ("speed", "Speed", "m/s Metres per second; km/hour Kilometres per hour; mile/hour Miles per hour; ft/s Feet per second; "
     "knot Knots; speed_of_light Speed of light"),
    ("time", "Time", "nanosecond Nanoseconds; microsecond Microseconds; millisecond Milliseconds; second Seconds; minute Minutes; "
     "hour Hours; day Days; week Weeks; year Years (365.25 days)"),
    ("pressure", "Pressure", "pascal Pascals; kilopascal Kilopascals; megapascal Megapascals; millibar Millibars; bar Bars; "
     "atmosphere Atmospheres; psi Pounds per square inch; mmHg Millimetres of mercury; inHg Inches of mercury; torr Torr"),
    ("angle", "Angle", "degree Degrees; radian Radians; gradian Gradians; arcminute Arcminutes; arcsecond Arcseconds; turn Turns"),
    ("data", "Data", "bit Bits; byte Bytes; kilobyte Kilobytes; megabyte Megabytes; gigabyte Gigabytes; terabyte Terabytes; "
     "kibibyte Kibibytes; mebibyte Mebibytes; gibibyte Gibibytes; tebibyte Tebibytes; kilobit Kilobits; megabit Megabits; gigabit Gigabits"),
    ("force", "Force", "newton Newtons; kilonewton Kilonewtons; dyne Dynes; pound_force Pounds-force; kilogram_force Kilograms-force"),
    ("torque", "Torque", "N*m Newton-metres; kN*m Kilonewton-metres; lbf*ft Pound-feet; lbf*in Pound-inches; kgf*m Kilogram-force metres"),
    ("frequency", "Frequency", "hertz Hertz; kilohertz Kilohertz; megahertz Megahertz; gigahertz Gigahertz; 1/minute Cycles per minute"),
    # ponytail: rpm lives here, not under Frequency: Pint's revolution is 2π rad, so rpm -> Hz would give 2π/60.
    ("angular_speed", "Angular speed", "rad/s Radians per second; deg/s Degrees per second; revolution/minute Revolutions per minute; "
     "revolution/second Revolutions per second"),
    ("charge", "Electric charge", "coulomb Coulombs; milliampere_hour Milliamp-hours; ampere_hour Amp-hours; elementary_charge Elementary charges"),
    ("magnetic", "Magnetic flux density", "tesla Tesla; millitesla Millitesla; microtesla Microtesla; nanotesla Nanotesla; gauss_si Gauss"),
]
CATALOG = [{"id": cid, "name": name, "units": [u.split(" ", 1) for u in spec.split("; ")]} for cid, name, spec in CATEGORIES]
BY_CATEGORY = {c["id"]: c for c in CATALOG}
NAMED_SI = ("joule", "watt", "newton", "pascal", "coulomb", "volt", "ohm", "farad", "henry", "tesla", "weber", "siemens", "hertz")
TARGET = re.compile(r"^(.*\S)\s+(?:to|in|->|→)\s+(\S.*)$", re.S)


@functools.cache
def ureg():
    u = pint.UnitRegistry(autoconvert_offset_to_baseunit=True)
    u.define("gauss_si = 1e-4 * tesla")  # Pint's own gauss is the Gaussian-system unit; it doesn't convert to tesla
    u.define("mil = 1e-3 * inch")  # Pint's own mil is an angle (π/32000 rad); in engineering it is a thousandth of an inch
    u._build_cache()  # Pint cached mil as dimensionless while loading; define() doesn't refresh that (selftest covers it)
    return u


def pretty(units):
    s = f"{units:~P}"
    s = re.sub(r"(?<![A-Za-z])([mµ]?)l(?![A-Za-z])", r"\1L", s)  # litre: L, mL (Pint's "l" reads as 1)
    return {"deg": "°", "degC": "°C", "degF": "°F", "degR": "°R"}.get(s, s)


def fmt15(v, req, digits=15):
    """A float64 result in 15 significant digits (hides float noise), laid out by the notation setting."""
    return numfmt.fmt_real(float(f"{float(v):.{digits}g}"), min(req.get("bits", 64), 64), req.get("notation", "normal"))


OFFSET_UNITS = ("degree_Celsius", "degree_Fahrenheit")  # their +273.15 / +459.67 cancels digits: 13 hide 22.9999999999999 °F
ANGULAR = re.compile(r"revolution|radian|degree(?!_)|turn|rpm|rps|arc")


def digits_of(q):
    return 13 if str(q.units) in OFFSET_UNITS else 15


def qtext(q, req):
    """A Pint quantity as text: '96.56064 km/h' (15 digits, the notation setting)."""
    return f"{fmt15(q.magnitude, req, digits_of(q))} {pretty(q.units)}".strip()


OFFSET_WORD = re.compile(r"(?<![A-Za-z_])(" + "|".join(quantity.OFFSET) + r")(?![A-Za-z_])")


def steps(text):
    """°C and °F in a compound unit (62 degC/W, 10 mV/degC, W/(m^2*degC)) are temperature steps: Pint's delta units.
    Right after a number or a bracket, with no unit joined on, they stay a temperature (25 degC, 25*degC)."""
    def one(m):
        before = text[:m.start()].rstrip().removesuffix("*").rstrip()
        n = quantity.NUMBER_END.search(before)
        exponent = n and re.search(r"(\^|\*\*)\s*-?$", before[:n.start()])  # m^2 degC: the 2 isn't its number
        alone = (not before or n and not exponent) and not re.match(r"\s*(\^|\*\*|[*/]\s*\(?\s*[A-Za-z])", text[m.end():])
        return m.group(0) if alone else "delta_" + quantity.OFFSET[m.group(1)]
    return OFFSET_WORD.sub(one, text)


def parse_quantity(text):
    """Pint expression (its own tokenizer, no eval). Guards exponent towers like 10^10^10 that would hang."""
    if not isinstance(text, str) or not text.strip() or len(text) > 500:
        raise CalcError("Invalid input")
    # An exponent is one number of up to 3 digits, bare or in brackets: 9^(99*99*99*99) got past the old guard
    if re.search(r"(\^|\*\*)(?!\s*-?\d{1,3}(\.\d+)?(?![\d.(^]|\s*\*\*)|\s*\(\s*-?\d{1,3}(\.\d+)?\s*\)(?!\s*(\^|\*\*)))", text):
        raise CalcError("Exponent too large")
    try:
        q = ureg().parse_expression(steps(text.replace("−", "-").replace("µ", "u").replace("μ", "u").replace("°", "deg")))
    except pint.UndefinedUnitError as e:
        raise CalcError(f"Unknown unit: {e.unit_names if isinstance(e.unit_names, str) else ', '.join(e.unit_names)}")
    except (pint.PintError, SyntaxError, TypeError, ValueError, AttributeError, ZeroDivisionError):
        raise CalcError("Invalid input")
    return q if isinstance(q, ureg().Quantity) else ureg().Quantity(q, "")


def to_units(q, unit_text):
    try:
        r = q.to(unit_text)
        # Pint counts a cycle as 1, so 60 rpm came out as 6.283 Hz: between an angular speed and a frequency there is a full turn
        if dict(r.dimensionality) == {"[time]": -1} and bool(ANGULAR.search(str(q.units))) != bool(ANGULAR.search(str(r.units))):
            r = r / (2 * math.pi) if ANGULAR.search(str(q.units)) else r * (2 * math.pi)
        return r
    except pint.DimensionalityError:
        target = parse_quantity(unit_text)
        raise CalcError(f"Can't convert {pretty(q.units) or 'a number'} to {pretty(target.units) or 'a number'}")
    except pint.UndefinedUnitError as e:
        raise CalcError(f"Unknown unit: {e.unit_names if isinstance(e.unit_names, str) else ', '.join(e.unit_names)}")


# ── calc: a value the calculator reads back with its unit ─────────────────────────
CALC_SPELLING = (("Δ°", "°"), ("°C", "degC"), ("°F", "degF"), ("°R", "degR"), ("°", "deg"), ("Ω", "Ω"))


def si_of(q):
    """Pint quantity -> (SI magnitude, {UnitSymbol: power}, angular?), or None if a dimension has no SI base symbol."""
    base = q.to_base_units()
    d = {}
    for dim, p in base.dimensionality.items():
        if dim not in quantity.BASE:
            return None
        d[quantity.BASE_SYMBOLS[quantity.BASE[dim]]] = sp.Rational(str(p))
    return float(base.magnitude), d, bool(ANGULAR.search(str(q.units)))


def reads_back(text, want, rel=1e-12):
    """The calculator (radians) evaluates text to the quantity want = (SI magnitude, dims, angular?)."""
    try:
        e = context({"angle": "rad"}).expr(text)
        value, d = quantity.separate(e)
        v = complex(sp.N(value, 20))
    except Exception:
        return False
    mag, dims, angular = want
    if d != dims or (d == quantity.FREQ and (quantity.kinds.get(e, 0) == 1) != angular) or abs(v.imag) > 0:
        return False
    return math.isclose(v.real, mag, rel_tol=rel, abs_tol=0 if mag else 1e-300)


@functools.lru_cache(maxsize=512)
def spelling(units_text):
    """Pint units -> (calculator spelling, in_base) checked at two values, or None. in_base: the spelling is the SI
    unit (the magnitude must be converted to base units first): 1 c -> 299792458 m/s, 1 nmi stays 1 nmi."""
    unit = ureg().Unit(units_text)
    if str(unit) in ("", "dimensionless"):
        return "", False
    compact = f"{unit:~C}".replace("**", "^")
    for a, b in CALC_SPELLING:
        compact = compact.replace(a, b)
    # the symbol (km/h), the name (byte: B alone is no unit to the calculator); °C/°F are temperatures, not factors
    candidates = [(compact, False)] if compact in quantity.OFFSET else []
    candidates += [(quantity.calc_unit(compact), False), (quantity.calc_unit(str(unit)), False)]
    one = si_of(ureg().Quantity(1, unit))
    if one:
        named = quantity.named_units().get(frozenset(one[1].items()))
        base = "rad/s" if one[1] == quantity.FREQ and one[2] else             named[0] if named and named[2] == 1 else quantity.unit_text(one[1]) if one[1] else ""
        candidates.append((base, True))
    for spell, in_base in candidates:
        if spell is None:
            continue
        ok = True
        for v in (1, 37):
            q = ureg().Quantity(v, unit)
            want = si_of(q)
            mag = want[0] if in_base else v
            ok = ok and want is not None and reads_back(f"{mag!r} {spell}".strip(), want)
        if ok:
            return spell, in_base
    return None


def calc_value(q, digits=15):
    """A Pint quantity as calculator text with its unit ('96.56064 km/h', digits as shown), checked by evaluating
    it back; None if it can't be written so the calculator reads the same quantity."""
    mag = q.magnitude
    if not isinstance(mag, (int, float)) or not math.isfinite(mag):
        return None
    found = spelling(str(q.units))
    if found is None:
        return None
    spell, in_base = found
    si = si_of(q)
    if in_base:
        if si is None:
            return None
        mag = si[0]
    num = float(f"{mag:.{digits}g}")
    text = f"{repr(num).removesuffix('.0')} {spell}".strip()
    want = (num, si[1], si[2]) if in_base else si_of(ureg().Quantity(num, q.units))
    return text if want is not None and reads_back(text, want) else None


def number(text, req):
    """The value box accepts calculator expressions (and the user's variables): 1/3, 2pi, 5e3, ans."""
    v = context(req).expr(text)
    if not (v.is_number and v.is_real):
        raise CalcError("Enter a number")
    return float(v)


def op_convert(req):
    action = req.get("action")
    if action == "catalog":
        return {"categories": CATALOG}
    if action == "category":
        cat = BY_CATEGORY.get(req.get("category"))
        units = {u for u, _ in cat["units"]} if cat else set()
        if req.get("from") not in units:
            raise CalcError("Unknown unit")
        q = ureg().Quantity(number(req["expr"], req), req["from"])
        digits = 13 if cat["id"] == "temperature" else 15
        return {"values": [[u, label, fmt15(q.to(u).magnitude, req, digits), calc_value(q.to(u), digits)] for u, label in cat["units"]]}
    if action == "text":
        m = TARGET.match(req["expr"].strip())
        if m:  # "5 in in cm": the last ' in ' splits, so the first one stays a unit
            q = parse_quantity(m.group(1))
            r = to_units(q, m.group(2))
            return {"input": qtext(q, req), "result": qtext(r, req), "calc": calc_value(r, digits_of(r))}
        q = parse_quantity(req["expr"])
        base = q.to_base_units()
        # Prefer a named SI unit (J, not kg·m²/s²) so the compact prefix lands on it (MJ, not Gg·m²/s²).
        named = next((n for n in NAMED_SI if ureg().Unit(n).dimensionality == base.dimensionality), None)
        if named == "hertz" and ANGULAR.search(str(q.units)):
            base = q.to("rad/s")  # 60 rpm is 6.28 rad/s (or 1 rev/s), not 6.28 Hz
        elif named:
            base = q.to(named)
        compact = base.to_compact()
        out, alt = qtext(base, req), qtext(compact, req)
        return {"input": qtext(q, req), "result": out, "also": alt if alt != out else None, "calc": calc_value(base, digits_of(base))}
    raise CalcError("Unknown conversion")


# ── Constants ────────────────────────────────────────────────────────────────
# Common constants first, with a symbol and a variable name for "Add as variable" (names follow mathparse rules;
# 'e' is Euler's number there, so the elementary charge is q_e).
COMMON = [
    ("c", "c", "speed of light in vacuum"), ("h", "h", "Planck constant"), ("ħ", "hbar", "reduced Planck constant"),
    ("e", "q_e", "elementary charge"), ("k_B", "k_B", "Boltzmann constant"), ("N_A", "N_A", "Avogadro constant"),
    ("R", "R_gas", "molar gas constant"), ("G", "G", "Newtonian constant of gravitation"),
    ("g_n", "g_n", "standard acceleration of gravity"), ("ε₀", "ε_0", "vacuum electric permittivity"),
    ("μ₀", "μ_0", "vacuum mag. permeability"), ("Z₀", "Z_0", "characteristic impedance of vacuum"),
    ("m_e", "m_e", "electron mass"), ("m_p", "m_p", "proton mass"), ("m_n", "m_n", "neutron mass"),
    ("m_u", "m_u", "atomic mass constant"), ("α", "α_fs", "fine-structure constant"), ("R_∞", "R_inf", "Rydberg constant"),
    ("a₀", "a_0", "Bohr radius"), ("σ", "σ_SB", "Stefan-Boltzmann constant"), ("F", "F_c", "Faraday constant"),
    ("μ_B", "μ_B", "Bohr magneton"), ("Φ₀", "Φ_0", "mag. flux quantum"), ("K_J", "K_J", "Josephson constant"),
    ("R_K", "R_K", "von Klitzing constant"), ("b", "b_W", "Wien wavelength displacement law constant"),
    ("eV", "eV", "electron volt"), ("atm", "atm", "standard atmosphere"),
]
SUPER = str.maketrans("-0123456789", "⁻⁰¹²³⁴⁵⁶⁷⁸⁹")


def pretty_codata_unit(u):
    """SciPy's 'm^3 kg^-1 s^-2' -> 'm³·kg⁻¹·s⁻²'."""
    return "·".join(re.sub(r"\^(-?\d+)", lambda m: m.group(1).translate(SUPER), t) for t in u.split()).replace("ohm", "Ω")


# CODATA units the calculator has no word for, written with the CODATA values that define them (each read back in
# the selftest): the atomic mass unit, the hartree, the 1990 conventional coulomb, c in MeV/c and GeV/c².
P = sc.physical_constants
SPECIAL_UNITS = {
    "u": lambda v: f"{v}*{P['atomic mass constant'][0]!r} kg",
    "E_h": lambda v: f"{v}*{P['Hartree energy'][0]!r} J",
    "C_90 mol^-1": lambda v: f"{v}*{P['conventional value of coulomb-90'][0]!r} C/mol",
    "MeV/c": lambda v: f"{v} MeV/(299792458 m/s)",
    "(GeV/c^2)^-2": lambda v: f"{v}/(1 GeV/(299792458 m/s)^2)^2",
}
PINT_SPELLING = {"C_90 mol^-1": "coulomb/mol"}  # (only for the check: Pint has no C_90; 1 C_90 = 1.0000000889 C)


def constant_want(value, unit):
    """What a constant's calc must evaluate to, from Pint's own reading of the CODATA unit: (SI value, dims, angular)."""
    text = PINT_SPELLING.get(unit, unit)
    q = ureg().Quantity(float(value), text) if text else ureg().Quantity(float(value))
    if unit == "C_90 mol^-1":
        q = q * P["conventional value of coulomb-90"][0]
    return si_of(q)


def constant_calc(value, unit):
    """(calc, None) or (None, why): the CODATA value with its unit, checked by evaluating it back."""
    if not unit:
        return value, None
    cu = quantity.calc_unit(unit)
    text = f"{value} {cu}" if cu else SPECIAL_UNITS[unit](value) if unit in SPECIAL_UNITS else None
    if text is None:
        return None, f"The calculator has no spelling for the unit {pretty_codata_unit(unit)}"
    try:
        want = constant_want(value, unit)
    except Exception:
        want = None
    if want is None or not reads_back(text, want):
        return None, f"{text} didn't read back as the same quantity"
    return text, None


@functools.cache
def constants_table():
    common = {name: (sym, var) for sym, var, name in COMMON}
    rows = []
    for name, (value, unit, unc) in sc.physical_constants.items():
        row = {"name": name, "value": re.sub(r"\.0$", "", repr(value)), "unit": pretty_codata_unit(unit), "uncertainty": repr(unc) if unc else "exact"}
        row["calc"], note = constant_calc(row["value"], unit)  # what Use / + Variable put in: the value with its unit
        if note:
            row["calc_note"] = note
        if name in common:
            row["symbol"], row["var"] = common[name]
        rows.append(row)
    order = [name for _, _, name in COMMON]
    rows.sort(key=lambda r: (order.index(r["name"]) if r["name"] in common else len(order), r["name"].lower()))
    return rows


def op_constants(req):
    return {"constants": constants_table(), "source": "CODATA 2022 (SciPy " + scipy.__version__ + ")"}


def selftest():
    req = {"bits": 64, "notation": "normal"}
    for c in CATALOG:  # every catalog unit exists and converts to the category's first unit
        for u, _ in c["units"]:
            ureg().Quantity(1, u).to(c["units"][0][0])
    vals = lambda cat, frm, v="1": {u: s for u, _, s, _ in op_convert(dict(req, action="category", category=cat, expr=v, **{"from": frm}))["values"]}
    assert vals("temperature", "degree_Celsius", "100")["degree_Fahrenheit"] == "212"
    assert vals("temperature", "degree_Fahrenheit", "-40")["degree_Celsius"] == "-40"
    assert vals("temperature", "degree_Celsius", "-5")["degree_Fahrenheit"] == "23"                   # no 22.9999999999999
    text = lambda t: op_convert({"action": "text", "expr": t})["result"]
    assert text("60 rpm to Hz") == "1 Hz" and text("1 Hz to rpm") == "60 rpm" and text("60 rpm to rad/s").startswith("6.28318530717959")
    assert text("-5 degC to degF") == "23 °F" and text("60 rpm").endswith("rad/s") and text("10^6 Hz") == "1000000 Hz"
    for bad in ("9^(99*99*99*99) m", "10^10^10 m", "2^9999 m"):
        try:
            text(bad)
            raise AssertionError(bad)
        except CalcError as err:
            assert str(err) == "Exponent too large", (bad, str(err))
    assert vals("length", "mile")["kilometer"] == "1.609344"
    assert vals("data", "kibibyte")["byte"] == "1024"
    assert vals("magnetic", "gauss_si")["millitesla"] == "0.1"
    assert vals("angular_speed", "revolution/minute", "60")["revolution/second"] == "1"
    assert vals("length", "inch", "1/3 + 2/3")["centimeter"] == "2.54"   # calculator expression in the value box
    t = lambda e: op_convert(dict(req, action="text", expr=e))
    assert t("60 mph to km/h")["result"] == "96.56064 km/h"
    assert t("5 in in cm")["result"] == "12.7 cm"
    assert t("3 ft + 4 in to m")["result"] == "1.016 m"
    assert t("100 °C → °F")["result"] == "212 °F"
    # °C in a compound unit is a step (62 °C/W was 335.15 K/W, 10 mV/°C 0.036 mV/K); a lone 25 °C stays a temperature
    for expr, want in [("5 W * 62 °C/W", "310 K"), ("62 degC/W to K/W", "62 K/W"), ("10 mV/degC to mV/K", "10 mV/K"),
                       ("100 W/(m^2*degC) to W/(m^2*K)", "100 W/K/m²"), ("4186 J/(kg °C) to J/kg/K", "4186 J/K/kg"),
                       ("1.8 °F/W to K/W", "1 K/W"), ("0.004 /°C to 1/K", "0.004 1/K"), ("3 celsius/W to K/W", "3 K/W"),
                       ("25*degC to K", "298.15 K"), ("25 degC to K", "298.15 K"), ("-5 °C to °F", "23 °F"),
                       ("10 mil to mm", "0.254 mm"), ("1 inch to mil", "1000 mil"), ("5 mils to thou", "5 th")]:
        assert t(expr)["result"] == want, (expr, t(expr)["result"], want)
    assert t("62 K/W to °C/W")["calc"] == "62 degC/W" and t("10 delta_degC to delta_degF")["calc"] == "10 K"
    assert t("1 kWh")["result"] == "3600000 J" and t("1 kWh")["also"] == "3.6 MJ"
    assert t("2 µF to nF")["result"] == "2000 nF"
    for bad, msg in [("3 m to s", "Can't convert m to s"), ("3 blorp", "Unknown unit: blorp"), ("10^10^10 m", "Exponent too large")]:
        try:
            t(bad)
            raise AssertionError(bad)
        except CalcError as e:
            assert str(e) == msg, (bad, str(e))
    rows = constants_table()
    assert len(rows) > 300 and all(any(r["name"] == n for r in rows) for _, _, n in COMMON)
    c = rows[0]
    assert c["symbol"] == "c" and c["value"] == "299792458" and c["unit"] == "m·s⁻¹" and c["uncertainty"] == "exact"
    assert c["calc"] == "299792458 m*s^-1" and next(r for r in rows if r["name"] == "fine-structure constant")["calc"].count(" ") == 0
    # 2026-12-02 review 09: every reusable value carries its unit (calc), checked by evaluating it back
    from mathparse import with_units
    back = lambda text, angle="rad": with_units(context({"angle": angle}).expr(quantity.split_to(text)[0]), quantity.split_to(text)[1])[1]
    assert t("60 mph to km/h")["calc"] == "96.56064 km/h" and back("96.56064 km/h to mph") == "60 mph"
    assert t("1 kWh")["calc"] == "3600000 J" and t("100 °C → °F")["calc"] == "212 degF" and back("212 degF to degC") == "100 degC"
    assert t("-40 degF to degC")["calc"] == "-40 degC" and t("1 c to m/s")["calc"] == "299792458 m/s"
    for angle in ("rad", "deg", "grad"):   # an angular speed stays one: 60 rpm -> 6.283 rad/s -> 60 rpm, 1 Hz
        rpm = lambda calc: float(quantity.display(context({"angle": angle}).expr(calc), "rpm")[0])
        assert math.isclose(rpm(t("60 rpm")["calc"]), 60, rel_tol=1e-13) and back(t("60 rpm to Hz")["calc"] + " to rpm", angle) == "60 rpm"
    for c in CATALOG:   # every catalog unit gets a calc that reads back (calc_value checks it), at two values
        for v in ("1", "-37.5" if c["id"] == "temperature" else "37.5"):
            rows_ = op_convert(dict(req, action="category", category=c["id"], expr=v, **{"from": c["units"][0][0]}))["values"]
            missing = [u for u, _, _, cv in rows_ if cv is None]
            assert not missing, (c["id"], missing)
    assert vals("speed", "mile/hour", "60")["km/hour"] == "96.56064"
    rows_ = op_convert(dict(req, action="category", category="speed", expr="60", **{"from": "mile/hour"}))["values"]
    assert [r for r in rows_ if r[0] == "km/hour"][0][3] == "96.56064 km/h"
    # all ~445 CODATA rows: a dimensioned calc reads back as Pint's reading of the CODATA unit (value and dimension),
    # a dimensionless one is the plain number, and a row without a checked spelling has calc None and a reason
    assert len(rows) == len(sc.physical_constants)
    for r in rows:
        raw_value, raw_unit, _ = sc.physical_constants[r["name"]]
        if r["calc"] is None:
            assert r.get("calc_note"), r["name"]
        elif not raw_unit:
            assert r["calc"] == r["value"] and "calc_note" not in r, r["name"]
        else:
            assert reads_back(r["calc"], constant_want(r["value"], raw_unit)) and "calc_note" not in r, r["name"]
    by = {r["name"]: r for r in rows}
    assert by["electron mass in u"]["calc"] == "0.0005485799090441*1.66053906892e-27 kg"
    me = quantity.separate(context({}).expr(by["electron mass in u"]["calc"]))
    assert me[1] == {quantity.BASE_SYMBOLS["kg"]: 1} and math.isclose(float(me[0]), float(by["electron mass"]["value"]), rel_tol=1e-9)
    print("units selftest ok")


if __name__ == "__main__":
    selftest()
