"""Calculator input syntax -> SymPy, with angle units and user variables.

Syntax rules (product decisions):
  log(x) = base 10, log(x, b) = base b, ln(x) = natural, log2(x) = base 2
  i = imaginary unit, e = Euler's number, pi/π, implicit multiplication (2y, 3 sin x)
  ×·÷−√π²³ accepted; n! factorial; ^ = power
  Greek letters are names (α or alpha); µ (micro sign) = μ
  % : "A + B%" / "A - B%" = A·(1 ± B/100) (calculator convention); otherwise x% = x/100
  sum(f, n, a, b), prod(f, n, a, b), integrate(f, x[, a, b]), limit(f, x, a), diff(f, x)
  Matrices: [[1, 2], [3, 4]] (rows), [1, 2, 3] (column); det inv transpose rank trace rref; A*B, A^-1, 2A
  Vectors: grad(f), div(F), curl(F), laplacian(f) in x, y, z (or div(F, [u, v, w])); dot(a, b), cross(a, b)
  Relations < > <= >= ≤ ≥ (inequalities, for the Symbolic solver); chained 0 <= x < 1
  piecewise(-x, x < 0, x, x >= 0[, otherwise]) (also piecewise((-x, x < 0), (x, x >= 0)))
Trig functions follow the angle unit (deg/rad/grad); inverse trig returns that unit.
"""
import math
import re

import sympy as sp
from sympy.printing.latex import LatexPrinter
from sympy.printing.str import StrPrinter

import quantity
from sympy.parsing.sympy_parser import (
    convert_xor, implicit_multiplication_application, parse_expr, rationalize, standard_transformations)

# rationalize: decimals are exact (4.7 -> 47/10), like a calculator; rounding happens only at display.
TRANSFORMS = standard_transformations + (implicit_multiplication_application, convert_xor, rationalize)
# ponytail: whitelist chars + curated namespace + no builtins. parse_expr still evals Python;
# swap for a real expression-tree parser before accepting untrusted (non-local) input.
ALLOWED = re.compile(r"^[0-9A-Za-z\u0370-\u03FF_+\-*/^().,=!<>\[\]\s]{1,8000}$")  # 8000: a 16 \u00D7 16 matrix with fractions (the backend caps other ops at 500)
UNICODE = {"×": "*", "·": "*", "÷": "/", "−": "-", "π": " pi ", "√": " sqrt ", "²": "^2", "³": "^3", "µ": "μ",
           "≤": "<=", "≥": ">=", "°C": " degC", "°F": " degF", "°": " deg"}
# Calculator convention: √ binds to the next number or name (√16×2 = 8), not to the whole product.
ROOT_ARG = re.compile(r"√\s*(\d+(?:\.\d*)?|[^\W\d]\w*)")
# Greek letter names typed as words become letters (not before "(": gamma(x) stays the function).
GREEK = {"alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε", "zeta": "ζ", "eta": "η", "theta": "θ",
         "iota": "ι", "kappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ", "rho": "ρ", "sigma": "σ", "tau": "τ",
         "upsilon": "υ", "phi": "φ", "chi": "χ", "psi": "ψ", "omega": "ω", "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ",
         "Lambda": "Λ", "Xi": "Ξ", "Pi": "Π", "Sigma": "Σ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω"}
# Not after a letter (keeps "eta" in "theta", "psi" in "epsilon"), but after a digit: 3theta = 3θ.
GREEK_WORD = re.compile(r"(?<![A-Za-z_Ͱ-Ͽ])(" + "|".join(GREEK) + r")\b(?!\s*\()")
# (not the sign of an exponent: 1e-5% is 1e-5/100, it was read as (1e)*(1 - 5/100) = 2.58)
PERCENT_OF = re.compile(r"^(.*\S)\s*(?<![\d.][eE])([+\-])\s*(\d+(?:\.\d*)?|\.\d+)\s*%\s*$", re.S)
NAME = re.compile(r"^[A-Za-z\u0370-\u03FF][A-Za-z0-9_\u0370-\u03FF]{0,31}$")  # Latin or Greek letter first
ANGLE = {"rad": sp.Integer(1), "deg": sp.pi / 180, "grad": sp.pi / 200}

TRIG = {"sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "cot": sp.cot, "sec": sp.sec, "csc": sp.csc}
ITRIG = {"asin": sp.asin, "acos": sp.acos, "atan": sp.atan, "acot": sp.acot, "asec": sp.asec, "acsc": sp.acsc}
CONSTANTS = {"pi": sp.pi, "e": sp.E, "i": sp.I, "inf": sp.oo}
MACHINERY = {k: getattr(sp, k) for k in ("Symbol", "Integer", "Float", "Rational", "Function", "Matrix", "And", "Or", "Eq")}
# 0 <= x < 1 -> And(0 <= x, x < 1) (Python would chain with "and", which SymPy relations can't do).
# ponytail: operands without brackets or commas; write And(a <= f(x), f(x) < b) for anything fancier.
CHAINED = re.compile(r"(?:^|(?<=[(,]))([^,()<>=]+)(<=|>=|<|>)([^,()<>=]+)(<=|>=|<|>)([^,()<>=]+)(?=$|[),])")


# No attribute access (x.subs(…), Matrix.zeros(10^5), (2).real): a dot must end or start a number. "2.x" and "2. pi"
# are the number 2. times a name; a dot after a name, a bracket or a space, followed by a name, is an attribute.
ATTRIBUTE = re.compile(r"(?:[A-Za-z_Ͱ-Ͽ)\]][0-9]*|\s)\.\s*[A-Za-z_Ͱ-Ͽ(]|[A-Za-z_Ͱ-Ͽ)\]]\s*\.(?!\d)")


class CalcError(Exception):
    """A user-facing message, shown as-is (Microsoft Calculator wording)."""


# Sizes SymPy would work on until the worker's 30 s limit kills it. Each gets an answer at once instead.
# ponytail: the common explosions only (huge integer powers, factorials, binomials, sums written out term by term,
# big polynomial powers); a determined input can still run long, and Stop or the timeout ends it.
MAX_DIGITS = 1_000_000


def guard_powers():
    """7^(10^8): an integer power with over a million digits is an Overflow, not a 30-second wait."""
    for cls in (sp.Rational, sp.Integer):
        inner = cls.__pow__

        def power(self, other, mod=None, inner=inner):
            if mod is None and isinstance(other, sp.Integer) and abs(other.p) > 1000 and max(abs(self.p), self.q) > 1 \
                    and abs(other.p) * math.log10(max(abs(self.p), self.q)) > MAX_DIGITS:
                if self.q == 1 or abs(self.p) == 1:
                    raise OverflowError
                return sp.Float(self, 50) ** other  # 1.0001^1000000 (compound growth): 50 digits, not a 4-million-digit fraction
            return inner(self, other) if mod is None else inner(self, other, mod)
        cls.__pow__ = power


guard_powers()


def big(n, limit):
    return isinstance(n, sp.Basic) and n.is_number and n.is_real and abs(n) > limit


def factorial(n):
    if big(n, 200000):  # 200000! has a million digits
        raise OverflowError
    return sp.factorial(n)


def binomial(n, k):
    if big(n, 100000) and big(k, 20000) and big(n - k, 20000):
        raise OverflowError
    return sp.binomial(n, k)


def exactify(v):
    """The exact form shown for a result and reused by ans/memory/history: nsimplify tidies numbers (2*(-1)^(1/3) ->
    1 + sqrt(3)*i) but rounds at 15 digits, which turned 6.62607015e-34 and 2^-200 into 0: a rational stays as it
    is, and nsimplify's answer is kept only when it equals the value to 30 digits."""
    if not v.is_number:
        # (x+1)^5000: simplify would multiply it out
        return v if any(p.exp.is_Integer and abs(p.exp) > 300 for p in v.atoms(sp.Pow)) else sp.simplify(v)
    if v.is_Rational:
        return v
    r = sp.nsimplify(v)
    if v.has(sp.Float):
        return r
    try:
        same = abs(sp.N(r - v, 50)) <= sp.Float("1e-30") * abs(sp.N(v, 50))
    except TypeError:  # not comparable (infinities…): calc_helper's check_defined reports those
        same = True
    return r if same else sp.simplify(v)


# "2 sin x cos x": a function name, a space, one number or name -> a call. SymPy's own rule takes everything to the
# end as the argument (2*sin(x*cos(x))). Left to SymPy as before: sin x^2, sin x!, sin 30 deg, sin x y.
APPLIED = ("asinh", "acosh", "atanh", "sinh", "cosh", "tanh", "coth", "sech", "csch", "asin", "acos", "atan", "acot",
           "asec", "acsc", "sin", "cos", "tan", "cot", "sec", "csc", "exp", "ln", "log10", "log2", "log", "sqrt", "cbrt",
           "abs", "floor", "ceil", "sign", "gamma", "erfc", "erf")
APPLY = re.compile(r"(?<![A-Za-z_\u0370-\u03FF])(" + "|".join(APPLIED) + r")[ \t]+(\d+\.?\d*[A-Za-z\u0370-\u03FF]?|\.\d+|[A-Za-z\u0370-\u03FF]\w*)(?![\w.])")


def apply_functions(text):
    def call(m):
        rest, word = m.string[m.end():], re.match(r"\s+([A-Za-z\u0370-\u03FF]\w*)", m.string[m.end():])
        if m[2] in APPLIED or re.match(r"\s*[\^!(]|\s+[\d.]", rest) or (word and word[1] not in APPLIED) \
                or (re.fullmatch(r"[\d.]+[eE]", m[2]) and re.match(r"[-+\d]", rest)):  # sin 1e-3: a number in scientific notation
            return m[0]
        return f"{m[1]}({m[2]})"
    return APPLY.sub(call, text)


def indexed(f, n):
    """In sum/prod, A_k with k the bound index is the k-th term of a sequence A, not a constant named A_k.
    ponytail: a plain index only (A_k); A_(k+1) would need subscript expressions in the parser."""
    if not isinstance(n, sp.Symbol) or not isinstance(f, sp.Basic):
        return f
    tail = "_" + n.name
    subs = {v: sp.IndexedBase(v.name[: -len(tail)])[n] for v in f.free_symbols
            if isinstance(v, sp.Symbol) and v.name.endswith(tail) and len(v.name) > len(tail)}
    return f.subs(subs) if subs else f


def on_real(fn, f, x):
    """Calculus with x real (SymPy symbols are complex, so d/dx |x| came out in re/im and ∫|x| didn't evaluate)."""
    if not isinstance(x, sp.Symbol) or x.is_real or not isinstance(f, sp.Basic) \
            or not f.has(sp.Abs, sp.sign, sp.Piecewise, sp.Heaviside):  # only where it matters (keeps complex results)
        return fn(f, x)
    xr = sp.Symbol(x.name, real=True)
    return fn(f.subs(x, xr), xr).subs(xr, x)


def two_sided_limit(f, x, a):
    """lim at a finite point from both sides (SymPy's default looks from the right only: lim |x|/x at 0 gave 1)."""
    if not getattr(a, "is_finite", True):
        return sp.limit(f, x, a)
    try:
        r = sp.limit(f, x, a, dir="+-")
    except ValueError:  # SymPy: the left and right limits differ
        r = sp.zoo
    if r is sp.zoo:  # (1/x at 0 comes back as zoo, not as an error)
        left, right = sp.limit(f, x, a, dir="-"), sp.limit(f, x, a, dir="+")
        raise CalcError(f"The limit doesn't exist: from the left {show(left)}, from the right {show(right)}")
    return r


def piecewise(*args):
    """piecewise(v1, c1, v2, c2, …[, otherwise]) or piecewise((v1, c1), (v2, c2), …) -> SymPy Piecewise."""
    flat = []
    for a in args:
        flat.extend(a if isinstance(a, (tuple, sp.Tuple)) else [a])
    pairs = [(flat[i], flat[i + 1]) for i in range(0, len(flat) - 1, 2)]
    if not pairs or not all(isinstance(c, (sp.core.relational.Relational, sp.logic.boolalg.Boolean)) for _, c in pairs):
        raise CalcError("Each piece needs a value and a condition: piecewise(-x, x < 0, x, x >= 0)")
    if len(flat) % 2:
        pairs.append((flat[-1], True))  # the last value alone: otherwise
    return sp.Piecewise(*pairs)


def bigop(kind, f, n, a, b):
    """Σ / Π evaluated by SymPy; an infinite one that diverges is an error, not a number."""
    f = indexed(f, n)
    op = sp.summation if kind == "sum" else sp.product
    if big(b - a, 100000):  # a million terms: only through a closed form in the upper limit (Σ n), never term by term (Σ 1/n ran for minutes)
        top = sp.Dummy("N", integer=True, positive=True)
        closed = sp.simplify(op(f, (n, a, top)))
        if closed.has(sp.harmonic, sp.Sum, sp.Product, sp.polygamma, sp.Piecewise, sp.gamma, sp.factorial, sp.RisingFactorial, sp.FallingFactorial):
            raise CalcError(f"This {kind} has too many terms to work out exactly (over 100000)")
        return closed.subs(top, b)
    try:
        r = op(f, (n, a, b))
    except ValueError:  # SymPy: "Sum diverges like n^0"
        raise CalcError(f"This {kind} diverges")
    infinite = sp.oo in (b, -a)
    if infinite and not r.has(sp.Sum, sp.Product) and r.has(sp.oo, -sp.oo, sp.zoo):  # (an unevaluated one keeps ∞ as its limit)
        raise CalcError(f"This {kind} diverges")
    if infinite and r.has(sp.Sum, sp.Product) and not (r.free_symbols - {n}) and not converges(kind, f, n, a):
        raise CalcError(f"This {kind} doesn't converge")
    return r


def converges(kind, f, n, a):
    """No closed form for an infinite Σ/Π: the terms must tend to 0 (Σ) or 1 (Π); then SymPy's test when it says yes,
    else partial sums/products at 2^10, 2^14, 2^18 terms must settle (SymPy wrongly says no for Σ sin(n)/n).
    ponytail: a numeric heuristic; very slowly converging series (Σ 1/n^1.01) can be called divergent."""
    if not a.is_finite:
        return True  # ponytail: from -inf: no check
    try:
        lim = sp.limit(f, n, sp.oo)
        if lim.is_number and lim != (0 if kind == "sum" else 1):
            return False
    except Exception:
        pass
    try:
        if (sp.Sum if kind == "sum" else sp.Product)(f, (n, a, sp.oo)).is_convergent() is sp.true:
            return True
    except Exception:
        pass
    try:
        import numpy as np
        ns = np.arange(int(a), int(a) + 2 ** 18, dtype=float)
        with np.errstate(all="ignore"):
            terms = np.broadcast_to(np.asarray(sp.lambdify(n, f, "numpy")(ns), dtype=complex), ns.shape)
            run = np.cumsum(terms) if kind == "sum" else np.cumprod(terms)
        s10, s14, s18 = run[2 ** 10 - 1], run[2 ** 14 - 1], run[2 ** 18 - 1]
        d1, d2 = abs(s14 - s10), abs(s18 - s14)
        return bool(np.isfinite(s18) and d2 <= max(1e-12 * max(1.0, abs(s18)), d1 / 4))
    except Exception:
        return True  # can't sample it numerically: leave the value to mpmath


def bigop_value(e, digits):
    """Numeric value of an expression with unevaluated Σ/Π (no closed form): mpmath nsum/nprod at the precision.
    SymPy's own evalf is slow and gets conditionally convergent sums wrong (Σ sin(n)/n gave −8)."""
    import mpmath
    reps = {}
    for t in e.atoms(sp.Sum, sp.Product):
        if t.free_symbols or len(t.limits) != 1:
            return e
        v, lo, hi = t.limits[0]
        g = sp.lambdify(v, t.function, "mpmath")
        with mpmath.workdps(digits + 5):
            bound = [mpmath.mpf(lo) if lo.is_finite else -mpmath.inf, mpmath.mpf(hi) if hi.is_finite else mpmath.inf]
            # r+s+e: Richardson, Shanks and Euler–Maclaurin, mpmath keeps the one that converges (r+s alone missed Σ ln(n)/n²)
            reps[t] = sp.Float((mpmath.nsum if isinstance(t, sp.Sum) else mpmath.nprod)(g, bound, method="r+s+e"), digits + 5)
    return e.xreplace(reps)


def inverse(m):
    m = sp.Matrix(m)
    if not m.is_square:
        raise CalcError("Only square matrices have an inverse")
    if m.det() == 0:
        raise CalcError("The matrix is singular (determinant 0), so it has no inverse")
    return m.inv()


XYZ = sp.symbols("x y z")
COORDS = {"x", "y", "z"}
VECTOR_CALL = re.compile(r"\b(grad|div|curl|laplacian)\s*\(")


def components(v, what, n=None):
    """A vector written [P, Q, R] (column) or as a row -> its components; a clear error for anything else."""
    if isinstance(v, (list, tuple)):
        v = sp.Matrix(v)
    if not isinstance(v, sp.MatrixBase) or min(v.shape) != 1 or (n and len(v) != n):
        raise CalcError(f"{what} needs a {f'{n}-component ' if n else ''}vector, like [P, Q, R]")
    return list(v)


def coordinates(vs, n, what):
    """The variables to differentiate by: given as [u, v, w], else the first n of x, y, z."""
    if vs is None:
        if n > 3:
            raise CalcError(f"Name the {n} variables: {what}(F, [x1, x2, …])")
        return list(XYZ[:n])
    vs = components(vs, what + "'s variable list")
    if not all(isinstance(v, sp.Symbol) for v in vs) or len(set(vs)) != len(vs):
        raise CalcError(f"{what}'s variables must be distinct names, like [x, y, z]")
    if len(vs) != n:
        raise CalcError(f"{what} has {n} components but {len(vs)} variables")
    return vs


def scalar(f, what):
    if isinstance(f, sp.MatrixBase):
        raise CalcError(f"{what} needs a scalar function (div and curl take a vector)")
    return f


def scalar_dims(f, vs):
    """grad/laplacian without a variable list: x, y and z if z appears, else x and y."""
    return 3 if vs is None and XYZ[2] in f.free_symbols else len(components(vs, "the variable list")) if vs is not None else 2


def grad(f, vs=None):
    f = scalar(f, "grad")
    return sp.Matrix([sp.diff(f, v) for v in coordinates(vs, scalar_dims(f, vs), "grad")])


def div(F, vs=None):
    c = components(F, "div")
    return sp.Add(*[sp.diff(p, v) for p, v in zip(c, coordinates(vs, len(c), "div"))])


def curl(F, vs=None):
    (P, Q, R), (x, y, z) = components(F, "curl", 3), coordinates(vs, 3, "curl")
    return sp.Matrix([sp.diff(R, y) - sp.diff(Q, z), sp.diff(P, z) - sp.diff(R, x), sp.diff(Q, x) - sp.diff(P, y)])


def laplacian(f, vs=None):
    f = scalar(f, "laplacian")
    return sp.Add(*[sp.diff(f, v, 2) for v in coordinates(vs, scalar_dims(f, vs), "laplacian")])


def dot(a, b):
    a, b = components(a, "dot"), components(b, "dot")
    if len(a) != len(b):
        raise CalcError("dot needs two vectors of the same length")
    return sp.Add(*[p * q for p, q in zip(a, b)])


def cross(a, b):
    (a1, a2, a3), (b1, b2, b3) = components(a, "cross", 3), components(b, "cross", 3)
    return sp.Matrix([a2 * b3 - a3 * b2, a3 * b1 - a1 * b3, a1 * b2 - a2 * b1])


# Names the parser understands; parsing machinery (Symbol, Integer, ...) is required by parse_expr.
FUNCTIONS = {
    "sinh": sp.sinh, "cosh": sp.cosh, "tanh": sp.tanh, "coth": sp.coth, "sech": sp.sech, "csch": sp.csch,
    "asinh": sp.asinh, "acosh": sp.acosh, "atanh": sp.atanh,
    "exp": sp.exp, "ln": sp.log, "log2": lambda a: sp.log(a, 2), "log10": lambda a: sp.log(a, 10),
    "log": lambda a, b=10: sp.log(a, b),
    "sqrt": sp.sqrt, "cbrt": sp.cbrt, "root": sp.root, "abs": sp.Abs, "sign": sp.sign,
    "floor": sp.floor, "ceil": sp.ceiling, "factorial": factorial, "binomial": binomial,
    "gamma": sp.gamma, "erf": sp.erf, "erfc": sp.erfc, "min": sp.Min, "max": sp.Max,
    "gcd": sp.gcd, "lcm": sp.lcm, "mod": sp.Mod, "re": sp.re, "im": sp.im, "arg": sp.arg,
    "conj": sp.conjugate,
    # Structures (Σ Π ∫ lim d/dx); bound variables are bound at parse time, before user variables substitute.
    "sum": lambda f, n, a, b: bigop("sum", f, n, a, b),
    "prod": lambda f, n, a, b: bigop("product", f, n, a, b),
    "integrate": lambda f, x, a=None, b=None: on_real(lambda f, x: sp.integrate(f, x) if a is None else sp.integrate(f, (x, a, b)), f, x),
    "limit": lambda f, x, a: on_real(lambda f, x: two_sided_limit(f, x, a), f, x),
    "diff": lambda f, x, n=1: on_real(lambda f, x: sp.diff(f, x, n), f, x),
    "piecewise": piecewise,
    # Linear algebra
    "det": lambda m: sp.Matrix(m).det(), "inv": inverse, "transpose": lambda m: sp.Matrix(m).T,
    "rank": lambda m: sp.Integer(sp.Matrix(m).rank()), "trace": lambda m: sp.Matrix(m).trace(), "rref": lambda m: sp.Matrix(m).rref()[0],
    # Graph matrices (graphmatrix.py imports CalcError from here, so it's imported on first use, not at the top)
    **{name: (lambda name: lambda *a: getattr(__import__("graphmatrix"), name)(*a))(name)
       for name in ("glaplacian", "nlaplacian", "transition", "incidence", "dft", "hadamard", "jacobian")},
    # Vector calculus (Context wraps the differential ones so user variables substitute before differentiating)
    "grad": grad, "div": div, "curl": curl, "laplacian": laplacian, "dot": dot, "cross": cross,
}
RESERVED = set(FUNCTIONS) | set(TRIG) | set(ITRIG) | {"atan2"} | set(CONSTANTS) | {"ans"}


def wrap_matrices(text):
    """[[1, 2], [3, 4]] -> Matrix([[1, 2], [3, 4]]): outermost [ ] become a SymPy Matrix (a bare list can't be multiplied)."""
    out, depth = [], 0
    for c in text:
        if c == "[":
            if depth == 0:
                out.append(" Matrix(")
            depth += 1
        out.append(c)
        if c == "]":
            depth -= 1
            if depth < 0:
                raise CalcError("Invalid input")
            if depth == 0:
                out.append(")")
    if depth:
        raise CalcError("Close the bracket")
    return "".join(out)


WORDS = re.compile(r"[A-Za-z\u0370-\u03FF][A-Za-z0-9_\u0370-\u03FF]*")


def check_name(name):
    if not isinstance(name, str) or not NAME.match(name):
        raise CalcError("Variable names start with a letter and use letters, digits or _")
    if name in RESERVED:
        raise CalcError(f"'{name}' is a reserved name")


class Context:
    """Per-request parser: angle unit + variables (name -> expression text, may reference each other)."""

    def __init__(self, angle="rad", variables=(), ans=None):
        if angle not in ANGLE:
            raise CalcError("Unknown angle unit")
        k = self.k = quantity.angle_k = ANGLE[angle]  # (quantity: 'to deg' targets; one request at a time)
        quantity.kinds = {}  # (frequency vs angular speed of this request's results; a new dict, so a caller can save and restore it)
        self.args = (angle, variables, ans)  # to rebuild without the coordinates (vector calculus)
        ns = dict(MACHINERY, **FUNCTIONS, **CONSTANTS)
        # trig consumes its angle: sin(90 deg) is a plain 1, so 1 Hz*sin(90 deg) stays a frequency
        ns.update({n: (lambda f: lambda a: f(quantity.strip(a) * k))(f) for n, f in TRIG.items()})
        ns.update({n: (lambda f: lambda a: f(quantity.strip(a)) / k)(f) for n, f in ITRIG.items()})
        ns["atan2"] = lambda y, x: sp.atan2(quantity.strip(y), quantity.strip(x)) / k
        for name in ("grad", "div", "curl", "laplacian"):  # f may be a user variable: substitute it first (not x, y, z)
            ns[name] = (lambda fn: lambda f, vs=None: fn(self.substituted(f, vs), vs))(FUNCTIONS[name])
        ns["__builtins__"] = {}
        self.ns = ns
        self.defs = {}
        for v in variables:
            v = dict(v, name=GREEK.get(v.get("name"), v.get("name")))  # "alpha" and "α" are the same name
            check_name(v["name"])
            if not isinstance(v.get("value"), str):
                raise CalcError(f"Variable '{v.get('name')}' has no value")
            self.defs[v["name"]] = v["value"]
        if ans is not None:
            self.defs["ans"] = ans
        # Variable names parse as whole symbols (no implicit splitting of "rate" into r*a*t*e).
        self.symbols = {n: sp.Symbol(n) for n in self.defs}
        self.resolved = {}
        # Matrix-valued variables are injected as objects (substituting a Matrix into A*B is wrong in SymPy).
        self.matrices = {}

    def parse(self, text, track=False):
        """Text -> SymPy, angle units still marked (quantity.AngleMark): only expr/value return finished results.
        track: unit placeholders also get a plain symbol added to their number (see dimensioned_zero)."""
        if not isinstance(text, str):
            raise CalcError("Invalid input")
        text = ROOT_ARG.sub(r" sqrt(\1)", text)
        for u, a in UNICODE.items():
            text = text.replace(u, a)
        text = GREEK_WORD.sub(lambda m: GREEK[m.group(1)], text)
        text = apply_functions(text)
        text = PERCENT_OF.sub(r"(\1)*(1\2(\3)/100)", text).replace("%", "/100")
        if not ALLOWED.match(text) or "__" in text or ATTRIBUTE.search(text):
            raise CalcError("Invalid input")
        if "[" in text:
            text = wrap_matrices(text)
        text = CHAINED.sub(lambda m: f"And(({m[1]}){m[2]}({m[3]}), ({m[3]}){m[4]}({m[5]}))", text)
        text, quantities = quantity.extract(text, self.k, self.defs.keys() - {"ans"}, track)  # 5 V, 1kHz, 4.7 kΩ -> number * SI unit factor
        self.quantities = len(quantities)
        if track:
            quantities.update({f"_z{n}": sp.Symbol(f"_z{n}") for n in range(len(quantities))})
        return parse_expr(text, local_dict={**self.symbols, **self.matrices, **quantities}, global_dict=dict(self.ns),
                          transformations=TRANSFORMS)

    def substituted(self, e, vs):
        """User variables replaced in e (they'd differentiate as constants otherwise), except the coordinates."""
        keep = {v.name for v in (components(vs, "the variable list") if vs is not None else XYZ) if isinstance(v, sp.Symbol)}
        names = names_of(e) & (self.defs.keys() - keep)
        return e.subs({self.symbols[n]: self.raw(n) for n in names}) if names else e

    def need_matrices(self, text, chain=(), keep=()):
        """Resolve the variables text uses first, so matrix values reach parse() as objects (A = k·B is a matrix too)."""
        for n in (set(WORDS.findall(text)) & self.defs.keys()) - set(keep):
            if n not in self.resolved:
                self.raw(n, chain)

    def dimensioned_zero(self, e, text, found, keep=()):
        """0 V, 1 V - 1 V: SymPy multiplies the unit away (0·V = 0), so 'to mV' saw a plain number. A zero result of
        text that has units is parsed again with a plain symbol added to every number that carries a unit, which
        keeps the units; with a dimension, the zero comes back as an unevaluated 0·V that display reads as 0 V."""
        if not (found and isinstance(e, sp.Expr) and e.is_number and e.is_zero):
            return e
        try:
            tracked = self.parse(text, track=True)
            names = names_of(tracked) & (self.defs.keys() - set(keep))
            tracked = tracked.subs({self.symbols[n]: self.raw(n) for n in names})
            d = quantity.dims(quantity.strip(tracked))
        except Exception:  # (any unit conflict shows in the normal result)
            return e
        return sp.Mul(sp.Integer(0), *[s ** p for s, p in d.items()], evaluate=False) if d else e

    def raw(self, name, chain=()):
        """Fully substituted value of a variable, angle units still marked; detects circular definitions."""
        if name in self.resolved:
            return self.resolved[name]
        if name in chain:
            raise CalcError("Circular variable definition: " + " → ".join(chain + (name,)))
        self.need_matrices(self.defs[name], chain + (name,))
        expr = self.parse(self.defs[name])
        expr = self.dimensioned_zero(expr, self.defs[name], self.quantities)
        deps = names_of(expr) & self.defs.keys()
        expr = expr.subs({self.symbols[d]: self.raw(d, chain + (name,)) for d in deps})
        self.resolved[name] = expr
        if isinstance(expr, sp.MatrixBase):
            self.matrices[name] = expr
        return expr

    def value(self, name, chain=()):
        """Fully substituted value of a variable (a finished result: see quantity.finish)."""
        return quantity.finish(self.raw(name, chain))

    def expr(self, text, keep=()):
        """Parse text and substitute variables, except names in keep (e.g. the plot's x)."""
        if VECTOR_CALL.search(text) and self.defs.keys() & COORDS:
            # ponytail: in grad/div/curl/laplacian x, y, z are coordinates, so variables named x, y, z sit out the
            # whole expression (a variable F = [x^2 y, …] must keep its x); custom [u, v, w] lists aren't excluded.
            angle, variables, ans = self.args
            return Context(angle, [v for v in variables if v.get("name") not in COORDS], ans).expr(text, keep)
        self.need_matrices(text, keep=keep)
        e = self.parse(text)
        found = self.quantities
        names = names_of(e) & (self.defs.keys() - set(keep))
        e = e.subs({self.symbols[n]: self.raw(n) for n in names})
        return quantity.finish(self.dimensioned_zero(e, text, found, keep))


def names_of(e):
    """Names of the plain symbols in e (unit symbols such as m or s are not variables, nor angle marks)."""
    return {s.name for s in e.free_symbols if not isinstance(s, (quantity.UnitSymbol, quantity.AngleMark))}


def context(req):
    return Context(req.get("angle", "rad"), req.get("vars") or (), req.get("ans"))


def interval(e):
    """And(x >= a, x < b) -> (x >= a, x < b), the lower and upper bound on one expression; None if e isn't one."""
    if len(e.args) == 2 and all(isinstance(a, sp.core.relational.Relational) for a in e.args):
        lo = [a for a in e.args if a.rel_op in (">", ">=")]
        hi = [a for a in e.args if a.rel_op in ("<", "<=")]
        if len(lo) == 1 and len(hi) == 1 and lo[0].lhs == hi[0].lhs:
            return lo[0], hi[0]
    return None


class CalcPrinter(StrPrinter):
    """SymPy -> calculator syntax that mathparse reads back unchanged."""
    def _print_ImaginaryUnit(self, e): return "i"
    def _print_Exp1(self, e): return "e"
    def _print_Infinity(self, e): return "inf"
    def _print_NegativeInfinity(self, e): return "-inf"
    def _print_MatrixBase(self, e):
        return "[" + ", ".join("[" + ", ".join(self._print(v) for v in e.row(r)) + "]" for r in range(e.rows)) + "]"

    def _print_Abs(self, e):
        return "abs(" + self._print(e.args[0]) + ")"

    def _print_Piecewise(self, e):
        out = []
        for v, c in e.args:
            out += [self._print(v)] if c is sp.true else [self._print(v), self._print(c)]
        return "piecewise(" + ", ".join(out) + ")"

    def _print_And(self, e):  # x >= 0 & x < 1 -> 0 <= x < 1 when it is an interval, else And(…)
        if iv := interval(e):
            lo, hi = iv
            flip = {">": "<", ">=": "<="}[lo.rel_op]
            return f"{self._print(lo.rhs)} {flip} {self._print(lo.lhs)} {hi.rel_op} {self._print(hi.rhs)}"
        return "And(" + ", ".join(self._print(a) for a in e.args) + ")"

    def _print_Or(self, e):
        return "Or(" + ", ".join(self._print(a) for a in e.args) + ")"

    def _print_log(self, e):
        return "ln(" + self._print(e.args[0]) + ")" if len(e.args) == 1 else super()._print_log(e)

    # Σ/Π without a closed form stay as calls the parser reads back; A[k] prints as A_k
    def _print(self, e, **kw):
        return self._print_Indexed(e) if isinstance(e, sp.Indexed) else super()._print(e, **kw)  # Indexed has its own _sympystr

    def _print_Indexed(self, e):
        return self._print(e.base.label) + "_" + "_".join(self._print(i) for i in e.indices)

    def _print_Sum(self, e):
        return self._big("sum", e)

    def _print_Product(self, e):
        return self._big("prod", e)

    def _big(self, name, e):
        out = self._print(e.function)
        for v, a, b in e.limits:
            out = f"{name}({out}, {self._print(v)}, {self._print(a)}, {self._print(b)})"
        return out


class CalcLatex(LatexPrinter):
    """LaTeX for results: cases drawn as 'value, condition' rows with 'otherwise', intervals as 0 ≤ x < 1."""
    def _print_Piecewise(self, e):
        rows = [self._print(v) + ", & " + (r"\text{otherwise}" if c is sp.true else self._print(c)) for v, c in e.args]
        return r"\begin{cases} " + r" \\ ".join(rows) + r" \end{cases}"

    def _print_And(self, e):
        if iv := interval(e):  # a <= x < b
            lo, hi = iv
            op = {"<": "<", "<=": r"\le", ">": "<", ">=": r"\le"}
            return f"{self._print(lo.rhs)} {op[lo.rel_op]} {self._print(lo.lhs)} {op[hi.rel_op]} {self._print(hi.rhs)}"
        return r" \text{ and } ".join(self._print(a) for a in e.args)

    def _print_Or(self, e):
        return r" \text{ or } ".join(self._print(a) for a in e.args)


def latex(e):
    return CalcLatex().doprint(e)


def show(e):
    return CalcPrinter().doprint(e).replace("**", "^")


def bracket(s, unit):
    """'50/47', 'mA' -> '(50/47) mA': anything that isn't one number is grouped so it reads back as one quantity."""
    if not unit:
        return s
    return f"({s}) {unit}" if re.search(r"[\s/*^]", s.strip("-")) else f"{s} {unit}"


def with_units(e, target=None, seen=None):
    """(LaTeX, text) for a result: a quantity shows its named unit with the best prefix (or the 'to' unit).
    seen(value, unit), if given, gets the value in that unit before it is simplified (calc_helper: errors, numeric)."""
    if isinstance(e, sp.MatrixBase) and (target or quantity.has_units(e)):  # per entry: [[0], [2 J]]
        return quantity.matrix_parts(e, lambda v: ("0", "0") if v == 0 else with_units(v, target))
    if not isinstance(e, sp.Basic) or isinstance(e, sp.MatrixBase) or not (target or quantity.has_units(e)):
        return latex(e), show(e)
    value, unit, unit_latex = quantity.display(e, target)
    if seen:
        seen(value, unit)
    if value.is_Rational and value.q > 10 ** 9:  # a unit factor rounded to 15 digits (7 km/h = 1.9444… m/s): 35/18, if that is it
        tidy = value.limit_denominator(10 ** 6)
        if abs(tidy - value) <= abs(value) / 10 ** 13:
            value = tidy
    value = exactify(value)
    lx = latex(value)
    if not unit:
        return lx, show(value)
    if isinstance(value, sp.Add):
        lx = rf"\left({lx}\right)"
    return rf"{lx}\,{unit_latex}", bracket(show(value), unit)
