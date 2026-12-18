"""Compute worker. Lives from app start to shutdown.

Usage: python calc_helper.py --serve      # JSON-lines: one request per stdin line -> one response line
       python calc_helper.py --selftest
Protocol: first stdout line is {"ready": true, "versions": {...}}; then {"id", "ok", "result"|"error"}
per request. Exits on stdin EOF (the app closed). Nothing else may print to stdout.

Common request fields: bits (32|64|128), notation, complexForm, angle, vars [{name, value}], ans.
Results print in calculator syntax (i, e, ln, ^) so they can be typed back in (ans, memory).
"""
import importlib
import json
import os
import platform
import re
import sys

sys.set_int_max_str_digits(20000)  # 2000! and 10^5000 print (Python's default limit is 4300 digits)

# The bundled runtime (portable ZIP) is isolated by its ._pth file, which leaves the script's folder off sys.path.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import mpmath
import numpy as np
import scipy
import sympy as sp
from importlib.metadata import version

import graphing
import graphmatrix
import symbolic
import numfmt
import quantity
import xlsx
from mathparse import GREEK, CalcError, bigop_value, bracket, check_name, context, exactify, latex, show, with_units


def bits_of(req):
    bits = req.get("bits", 64)
    if bits not in numfmt.DIGITS:
        raise CalcError("Precision must be 32, 64 or 128 bits")
    return bits


def fmt(req, value):
    return numfmt.fmt_number(value, bits_of(req), req.get("notation", "normal"),
                             req.get("complexForm", "rect"), req.get("angle", "rad"))


def check_defined(expr, text):
    """Map SymPy's infinities/NaN to Microsoft Calculator messages."""
    if expr.has(sp.zoo):
        # ponytail: zoo also comes from log(0), tan(pi/2)...; '/' in the input is the divide-by-zero tell.
        raise CalcError("Cannot divide by zero" if "/" in text or "÷" in text else "Invalid input")
    if expr.has(sp.nan):
        raise CalcError("Result is undefined")
    if expr.has(sp.oo, -sp.oo) and not re.search(r"(?<![A-Za-z_])inf(?![A-Za-z_])", text):
        raise CalcError("The result is infinite" if expr in (sp.oo, -sp.oo) else "Overflow")  # (lim 1/x² isn't an overflow)


def unit_result(req, expr, text, target=None):
    """A value with units: exact '(50/47) mA' (re-typeable), numeric '1.06383 mA', LaTeX. target = 'to' unit or None."""
    num = {}

    def seen(value, unit):  # the value in the display unit, before it is simplified
        check_defined(value, text)
        if value.is_number:  # SI notation would double the prefix (4.7k kΩ): units carry the prefix instead
            r = dict(req, notation="normal") if unit and req.get("notation") == "si" else req
            num["numeric"] = bracket(fmt(r, value), unit)
    lx, tx = with_units(expr, target, seen)
    return {"exact": tx, "latex": lx, **num}


def op_evaluate(req):
    text, target = quantity.split_to(req["expr"])
    expr = context(req).expr(text)
    if not isinstance(expr, sp.MatrixBase) and (target or quantity.has_units(expr)):
        return unit_result(req, expr, text, target)
    if isinstance(expr, sp.MatrixBase):  # matrices: exact entries (with units: each its own, 0 stays 0), no numeric value
        m = expr.applyfunc(sp.simplify)
        check_defined(m, text)
        lx, tx = with_units(m, target)
        return {"exact": tx, "latex": lx}
    check_defined(expr, text)
    if expr.has(sp.Sum, sp.Product):  # Σ/Π without a closed form: shown as typed; value from mpmath (bigop_value)
        out = {"exact": show(expr), "latex": latex(expr)}
        if expr.is_number:
            out["numeric"] = fmt(req, bigop_value(expr, 40 if bits_of(req) == 128 else 20))
        return out
    exact = exactify(expr)
    check_defined(exact, text)
    out = {"exact": show(exact), "latex": latex(exact)}
    if exact.is_number:  # format the original when it's already numeric (full precision); else the simplified form
        out["numeric"] = fmt(req, expr if expr.is_number else exact)
    return out


def var_result(req, v, text):
    if quantity.has_units(v):  # R = 4.7 kΩ keeps its unit
        return unit_result(req, v, text)
    out = {"exact": show(v)}
    if v.is_number:
        check_defined(v, text)
        out["numeric"] = fmt(req, v)
    return out


canon = lambda name: GREEK.get(name, name)  # "alpha" and "α" are one name (Context stores α)


def op_check_var(req):
    """Validate one variable definition against the others: name rules, parse, cycles."""
    check_name(req.get("name"))
    name = canon(req["name"])
    others = [v for v in (req.get("vars") or []) if canon(v.get("name")) != name]
    ctx = context(dict(req, vars=others + [{"name": req["name"], "value": req["value"]}]))
    return var_result(req, ctx.value(name), req["value"])


def op_check_vars(req):
    """Every variable's preview from one snapshot: one Context, each name resolved once (review 2026-12-02 #18: the
    page sent the whole table once per variable). Errors are per variable, worded as a single request's would be."""
    ctx = context(req)
    out = []
    for v in req.get("vars") or []:
        try:
            out.append({"name": v["name"], **var_result(req, ctx.value(canon(v["name"])), v["value"])})
        except Exception as e:  # noqa: BLE001 — one bad definition mustn't hide the others' previews
            out.append({"name": v["name"], "error": error_message(e, req.get("id"))})
    return {"previews": out}


def later(module, op):
    """units and physics load Pint and SciPy's CODATA table, ~40% of the start-up: imported on their first request."""
    return lambda req: getattr(importlib.import_module(module), op)(req)


OPS = {"evaluate": op_evaluate, "checkVar": op_check_var, "checkVars": op_check_vars, "graph": graphing.op_graph, "symbolic": symbolic.op_symbolic,
       "convert": later("units", "op_convert"), "constants": later("units", "op_constants"), "physics": later("physics", "op_physics"),
       "xlsx": xlsx.op_xlsx}
if os.environ.get("TENUVAH_SELFTEST") in ("1", "gallery"):  # a calculation that takes a while, for the Stop button test
    import time
    OPS["sleep"] = lambda req: time.sleep(min(float(req.get("seconds", 1)), 30)) or {"slept": True}


def error_message(e, rid=None):
    """Microsoft-style wording for any failure (the detail of an unexpected one goes to stderr)."""
    if isinstance(e, CalcError):
        return str(e)
    if isinstance(e, ZeroDivisionError):
        return "Cannot divide by zero"
    if isinstance(e, OverflowError):
        return "Overflow"
    print(f"[{rid}] {type(e).__name__}: {e}", file=sys.stderr, flush=True)
    if isinstance(e, ValueError) and "integer string conversion" in str(e):  # an integer beyond the digit limit set above
        return "Overflow"
    return "Invalid input"


def handle(req):
    rid = req.get("id")
    try:
        if req.get("op") not in OPS:
            raise CalcError("Unknown operation")
        return {"id": rid, "ok": True, "result": OPS[req["op"]](req)}
    except Exception as e:  # report, never crash: the backend expects exactly one JSON line
        return {"id": rid, "ok": False, "error": error_message(e, rid)}


HEAVY = ("scipy.optimize", "scipy.signal", "scipy.stats", "scipy.integrate", "scipy.sparse.csgraph", "scipy.constants", "pint", "units", "physics")


def startup_is_light():
    """The worker must start without SciPy's big packages (they load on first use): importing them cost ~10 s on a
    cold start and kept the calculator waiting. Checked in a fresh interpreter, since the selftest itself uses them."""
    import subprocess
    code = f"import sys; sys.path.insert(0, {os.path.dirname(os.path.abspath(__file__))!r}); import calc_helper; " \
           f"print(','.join(m for m in {HEAVY!r} if m in sys.modules))"
    loaded = subprocess.run([sys.executable, "-X", "utf8", "-c", code], capture_output=True, text=True, check=True).stdout.strip()
    assert not loaded, f"imported at start-up: {loaded}"


def selftest():
    r = lambda **kw: handle(kw)["result"]
    err = lambda **kw: handle(kw)["error"]
    startup_is_light()
    # Core ops, calculator output syntax
    assert r(op="evaluate", expr="2^10")["numeric"] == "1024"
    assert r(op="evaluate", expr="sqrt(2)", bits=32)["numeric"] == "1.4142135"
    assert r(op="evaluate", expr="sqrt(2)", bits=128)["numeric"] == "1.414213562373095048801688724209698"
    # Syntax rules
    assert r(op="evaluate", expr="log(1000)")["numeric"] == "3"
    assert r(op="evaluate", expr="log(8, 2)")["numeric"] == "3"
    assert r(op="evaluate", expr="log2(1024)")["numeric"] == "10"
    assert r(op="evaluate", expr="ln(e^3)")["numeric"] == "3"
    assert r(op="evaluate", expr="i^2")["numeric"] == "-1"
    assert r(op="evaluate", expr="(2+3i)(1-i)")["exact"] == "5 + i"
    assert r(op="evaluate", expr="5!")["numeric"] == "120"
    assert r(op="evaluate", expr="√16 × 2 ÷ 4 − π + pi")["numeric"] == "2"
    assert r(op="evaluate", expr="2y + 3y")["exact"] == "5*y"
    assert r(op="evaluate", expr="0.1 + 0.2")["exact"] == "3/10"                  # exact decimals
    # Greek, percent, structures (Phase 2)
    assert r(op="evaluate", expr="2α + alpha", vars=[{"name": "α", "value": "5"}])["numeric"] == "15"
    assert r(op="evaluate", expr="θ", vars=[{"name": "theta", "value": "2"}])["numeric"] == "2"
    assert r(op="evaluate", expr="µ_0 + 1", vars=[{"name": "μ_0", "value": "1"}])["numeric"] == "2"
    assert r(op="evaluate", expr="gamma(5)")["numeric"] == "24"                   # gamma( is the function
    assert r(op="evaluate", expr="3theta - 3θ + 2phi", vars=[{"name": "φ", "value": "1"}])["numeric"] == "2"  # word after a digit
    assert r(op="evaluate", expr="epsilon + upsilon", vars=[{"name": "ε", "value": "1"}, {"name": "υ", "value": "2"}])["numeric"] == "3"
    assert r(op="evaluate", expr="50 + 10%")["numeric"] == "55"
    assert r(op="evaluate", expr="200 - 25%")["numeric"] == "150"
    assert r(op="evaluate", expr="50 * 10%")["numeric"] == "5"
    assert r(op="evaluate", expr="12.5%")["exact"] == "1/8"
    assert r(op="evaluate", expr="sum(n^2, n, 1, 10)")["numeric"] == "385"
    assert r(op="evaluate", expr="sum(1/n^2, n, 1, inf)")["exact"] == "pi^2/6"
    assert r(op="evaluate", expr="prod(k, k, 1, 5)")["numeric"] == "120"
    assert r(op="evaluate", expr="integrate(x^2, x, 0, 3)")["numeric"] == "9"
    assert r(op="evaluate", expr="integrate(cos(t), t)")["exact"] == "sin(t)"
    assert r(op="evaluate", expr="limit(sin(x)/x, x, 0)")["numeric"] == "1"
    assert r(op="evaluate", expr="diff(x^3, x)")["exact"] == "3*x^2"
    assert r(op="evaluate", expr="sin(x)^2 + cos(x)^2")["numeric"] == "1"         # simplifies to a number
    assert r(op="evaluate", expr="sum(n, n, 1, 4)", vars=[{"name": "n", "value": "100"}])["numeric"] == "10"  # bound n
    assert err(op="checkVar", name="sum", value="1") == "'sum' is a reserved name"
    assert r(op="evaluate", expr="1/(2 pi 4.7*C)")["exact"] == "5/(47*pi*C)"      # 4.7 C would be coulombs
    # Units (2026-10-15): a unit word after a number; results in the named SI unit with the best prefix
    u = lambda e, **kw: (lambda x: (x["exact"], x.get("numeric")))(r(op="evaluate", expr=e, **kw))
    assert u("5 V / 4.7 kΩ") == ("(50/47) mA", "1.0638297872340425 mA")
    assert u("2 A * 50 Ω to mV") == ("100000 mV", "100000 mV")
    assert u("4700 Ω", notation="si") == ("(47/10) kΩ", "4.7 kΩ")                          # prefix on the unit, not the number
    assert u("(3 + 4i) Ω") == ("(3 + 4*i) Ω", "(3 + 4i) Ω")
    assert r(op="evaluate", expr="ans * 2", ans="(50/47) mA")["exact"] == "(100/47) mA"     # results type back in
    assert r(op="evaluate", expr="R / 2", vars=[{"name": "R", "value": "4.7 kΩ"}])["numeric"] == "2.35 kΩ"
    assert r(op="checkVar", name="R", value="4.7 kΩ")["numeric"] == "4.7 kΩ"
    assert r(op="evaluate", expr="(x + 3) m")["exact"] == "(x + 3) m"
    assert err(op="evaluate", expr="2 m + 3 s") == "Can't add a length (m) and a time (s)"
    assert err(op="evaluate", expr="5 V to A") == "Can't convert a voltage (V) to A"
    # Angle units
    assert r(op="evaluate", expr="sin(30)", angle="deg")["numeric"] == "0.5"
    assert r(op="evaluate", expr="cos(100)", angle="grad")["numeric"] == "0"
    assert r(op="evaluate", expr="asin(1)", angle="deg")["numeric"] == "90"
    assert r(op="evaluate", expr="sin(pi/6)")["numeric"] == "0.5"
    # Number display
    assert r(op="evaluate", expr="4700", notation="si")["numeric"] == "4.7k"
    assert r(op="evaluate", expr="3+4i", complexForm="polar", angle="deg")["numeric"] == "5 ∠ 53.13010235415598°"
    # Variables and ans
    vs = [{"name": "a", "value": "5"}, {"name": "rate", "value": "2a"}, {"name": "N", "value": "rate + 1"}]
    assert r(op="evaluate", expr="N * rate", vars=vs)["numeric"] == "110"
    assert r(op="evaluate", expr="ans/2", ans="3^2")["numeric"] == "4.5"
    g = r(op="graph", items=[{"id": 0, "text": "x + a"}], vars=vs + [{"name": "x", "value": "100"}])["items"][0]
    assert g["y"][0] == -5                                                        # a variable x never replaces the graph's x
    assert err(op="evaluate", expr="p", vars=[{"name": "p", "value": "q"}, {"name": "q", "value": "p+1"}]).startswith("Circular")
    assert err(op="checkVar", name="sin", value="1") == "'sin' is a reserved name"
    assert err(op="checkVar", name="2x", value="1").startswith("Variable names")
    assert r(op="checkVar", name="b", value="a+1", vars=vs)["numeric"] == "6"
    # review 2026-12-02 #18: every preview from one snapshot, errors per variable; alpha and α are one name
    pv = r(op="checkVars", vars=[{"name": "a", "value": "5"}, {"name": "b", "value": "a+1"}, {"name": "p", "value": "q"},
                                 {"name": "q", "value": "p+1"}, {"name": "d", "value": "1/0"}, {"name": "R", "value": "4.7 kΩ"}])["previews"]
    assert [(p["name"], p.get("numeric") or p.get("error", "")[:8]) for p in pv] == \
        [("a", "5"), ("b", "6"), ("p", "Circular"), ("q", "Circular"), ("d", "Cannot d"), ("R", "4.7 kΩ")], pv
    assert r(op="checkVar", name="alpha", value="2")["numeric"] == "2"
    assert r(op="checkVar", name="alpha", value="3", vars=[{"name": "α", "value": "2"}])["numeric"] == "3"
    assert r(op="checkVars", vars=[{"name": "alpha", "value": "2"}, {"name": "b", "value": "α+1"}])["previews"][1]["numeric"] == "3"
    # Microsoft Calculator error wording
    assert err(op="evaluate", expr="1/0") == "Cannot divide by zero"
    assert err(op="evaluate", expr="0/0") == "Result is undefined"
    assert err(op="evaluate", expr="x +* (") == "Invalid input"
    assert err(op="evaluate", expr="__import__('os')") == "Invalid input"
    assert err(op="evaluate", expr="open('x')") == "Invalid input"                # no builtins
    assert err(op="evaluate", expr="1", bits=16).startswith("Precision")
    assert err(op="nope") == "Unknown operation"
    assert err(op="plot", expr="x") == "Unknown operation"                         # retired: Graphing uses 'graph'
    numfmt.selftest()
    graphing.selftest()
    symbolic.selftest()
    graphmatrix.selftest()
    # Σ/Π: A_k with the bound index k is a sequence term; no closed form stays as typed (reads back) with an mpmath value;
    # divergent infinite ones are errors (SymPy says Σ sin(n)/n diverges and its evalf gave −8: the partial-sum check decides)
    ev = lambda t, **kw: r(op="evaluate", expr=t, **kw)
    assert ev("prod(A_k, k, 1, n)")["exact"] == "prod(A_k, k, 1, n)" and ev("prod(A_k, k, 1, n)")["latex"] == r"\prod_{k=1}^{n} {A}_{k}"
    assert ev("sum(a_n x^n, n, 0, 2)")["exact"] == "x^2*a_2 + x*a_1 + a_0" and ev("A_k")["exact"] == "A_k"   # outside Σ: a name
    ip = ev("prod(1 + 1/k^2, k, 1, inf)")
    assert ip["exact"] == "prod(1 + k^(-2), k, 1, inf)" and ip["numeric"] == "3.676077910374978"         # sinh(π)/π
    assert ev(ip["exact"])["numeric"] == ip["numeric"]                                                     # round trip
    assert ev("sum(sin(n)/n, n, 1, inf)")["numeric"] == "1.0707963267948966"                               # (π − 1)/2
    assert ev("sum(ln(n)/n^2, n, 1, inf)", bits=128)["numeric"].startswith("0.93754825431584375370")       # −ζ′(2)
    assert ev("sum(1/n^2, n, 1, inf)")["exact"] == "pi^2/6"
    for bad, msg in [("sum(1/n, n, 1, inf)", "This sum diverges"), ("sum((-1)^n, n, 0, inf)", "This sum doesn't converge"),
                     ("prod(k, k, 1, inf)", "This product doesn't converge"), ("sum(1/sqrt(n), n, 1, inf)", "This sum doesn't converge")]:
        assert err(op="evaluate", expr=bad) == msg, (bad, err(op="evaluate", expr=bad))
    # Piecewise and |x|: syntax both ways, chained conditions, printed back as typed, calculus with x real
    pw = ev("piecewise(-x, x < 0, x, x >= 0)")
    assert pw["exact"] == "piecewise(-x, x < 0, x)" and pw["latex"] == r"\begin{cases} - x, & x < 0 \\ x, & \text{otherwise} \end{cases}"
    assert ev("piecewise((-x, x < 0), (x, x >= 0))")["exact"] == pw["exact"] and ev(pw["exact"])["exact"] == pw["exact"]
    assert ev("piecewise(-a, a < 0, a)", vars=[{"name": "a", "value": "-3"}])["numeric"] == "3"
    assert ev("piecewise(1, 0 <= x < 1, 0)")["exact"] == "piecewise(1, 0 <= x < 1, 0)"
    assert ev("abs(x)")["exact"] == "abs(x)" and ev("diff(abs(x), x)")["exact"] == "sign(x)"
    assert ev("integrate(abs(x), x, -1, 2)")["exact"] == "5/2" and ev("integrate(piecewise(-x, x < 0, x), x, -1, 2)")["exact"] == "5/2"
    assert ev("integrate(exp(i x), x)")["exact"] == "-i*exp(i*x)"                                 # complex stays complex
    for bad, msg in [("piecewise(x, 3)", "Each piece needs a value and a condition: piecewise(-x, x < 0, x, x >= 0)"),
                     ("limit(abs(x)/x, x, 0)", "The limit doesn't exist: from the left -1, from the right 1")]:
        assert err(op="evaluate", expr=bad) == msg, (bad, err(op="evaluate", expr=bad))
    # Vector calculus: grad/div/curl/laplacian in x, y, z (user variables substitute first), dot/cross, clear errors
    vv = [{"name": "F", "value": "[x^2 y, y z, x z]"}, {"name": "f", "value": "x^2 + y^2 + z^2"}]
    ve = lambda t: r(op="evaluate", expr=t, vars=vv)["exact"]
    assert ve("div(F)") == "2*x*y + x + z" and ve("curl(F)") == "[[-y], [-z], [-x^2]]"
    assert ve("grad(f)") == "[[2*x], [2*y], [2*z]]" and ve("laplacian(f)") == "6" and ve("grad(x^2 y)") == "[[2*x*y], [x^2]]"
    assert ve("div([u^2, u v], [u, v])") == "3*u" and ve("dot([1, 2, 3], [4, 5, 6])") == "32"
    assert ve("cross([1, 2, 3], [4, 5, 6])") == "[[-3], [6], [-3]]" and ve("curl(grad(x y z))") == "[[0], [0], [0]]"
    assert ve("cross([1 m, 0, 0], [0, 2 N, 0])") == "[[0], [0], [2 J]]"                      # per-entry units
    for bad, msg in [("curl([1, 2])", "curl needs a 3-component vector, like [P, Q, R]"),
                     ("dot([1, 2], [1, 2, 3])", "dot needs two vectors of the same length"),
                     ("grad([1, 2, 3])", "grad needs a scalar function (div and curl take a vector)"),
                     ("div(F, [x, y])", "div has 3 components but 2 variables")]:
        assert err(op="evaluate", expr=bad, vars=vv) == msg, (bad, err(op="evaluate", expr=bad, vars=vv))
    # 2026-11-09 audit: the exact value keeps small numbers; exponent signs aren't percent signs; "sin x cos x"
    assert ev("6.62607015e-34")["exact"] == "132521403/200000000000000000000000000000000000000000"
    assert ev("ans*2", ans=ev("2^-200")["exact"])["numeric"] == "1.2446030555722283e-60"
    assert ev("(-8)^(1/3)")["exact"] == "1 + sqrt(3)*i" and ev("1e-5%")["numeric"] == "0.0000001" and ev("50 + 10%")["numeric"] == "55"
    assert ev("2 sin x cos x")["exact"] == "sin(2*x)" and ev("sin x^2")["exact"] == "sin(x^2)" and ev("ln e")["numeric"] == "1"
    assert ev("171!")["numeric"] == "1.241018070217668e+309" and len(ev("2000!")["exact"]) == 5736
    assert err(op="evaluate", expr="limit(1/x^2, x, 0)") == "The result is infinite" and err(op="evaluate", expr="9^9^9") == "Overflow"
    assert err(op="evaluate", expr="pi.evalf(50)") == "Invalid input" and ev("2.5x + .5x")["exact"] == "3*x"   # no attribute access
    assert ev("sin 30 deg", angle="deg")["numeric"] == "0.5" and ev("sqrt 16")["numeric"] == "4"
    quantity.selftest()
    import physics
    import units
    units.selftest()
    physics.selftest()
    xlsx.selftest()
    assert r(op="convert", action="text", expr="60 mph to km/h")["result"] == "96.56064 km/h"
    assert r(op="physics", action="solve", expr="dc-circuits-ohm-s-law", unknown="V", values={"I": "2 mA", "R": "4.7k"})["results"][0]["text"] == "9.4 V"
    print("selftest ok")


def versions():
    return {"Python": platform.python_version(), "NumPy": np.__version__, "SciPy": scipy.__version__,
            "SymPy": sp.__version__, "mpmath": mpmath.__version__, "Pint": version("pint")}  # not pint.__version__: Pint loads on first use


def serve():
    print(json.dumps({"ready": True, "versions": versions()}), flush=True)
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            req = json.loads(line)
        except ValueError as e:
            req, resp = {}, {"id": None, "ok": False, "error": f"Bad request JSON: {e}"}
        else:
            resp = handle(req) if isinstance(req, dict) else {"id": None, "ok": False, "error": "Request must be an object"}
        try:
            out = json.dumps(resp, allow_nan=False)
        except ValueError as e:
            out = json.dumps({"id": resp.get("id"), "ok": False, "error": f"Unencodable result: {e}"})
        print(out, flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["--selftest"]:
        selftest()
    elif sys.argv[1:] == ["--serve"]:
        serve()
    else:
        sys.exit(__doc__)
