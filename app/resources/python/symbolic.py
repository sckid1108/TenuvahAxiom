"""Symbolic solver op with step-by-step explanations.

Request: {action, expr, var?, a?, b?, point?, order?, dir?, ics?, t0?, t1?, coords?, k?, T?, + common fields}
Result:  {action, title, result_latex, result_text, steps: [{text, latex?}], plot?, graph: {rows, dim?, hint},
          matrix?, input?, input_latex?, input_text?, graph_note?}

Actions: auto, solve (equations, systems, inequalities), simplify, expand, factor, apart, derivative,
integral, limit, series, laplace, ilaplace, fourier, ztransform, det, inverse, transpose, rank, rref, eigen,
ode (dsolve, optional initial conditions), odenum (numeric IVP, SciPy solve_ivp, systems and higher order),
grad, div, curl, laplacian (vector calculus in coords, default x, y, z), and the adjacency-graph actions graphview,
power (Aᵏ, k), glaplacian, nlaplacian, transition, tmul (T·A), tsim (T·A·T⁻¹).
graph: the Graph button's rows (graph_rows); matrix/input: a square matrix result drawn as a graph (graph_views),
graph_note: why it can't be. SymPy gives steps only for integrals (manualintegrate); the other step generators are ours.
"""
import dataclasses
import re

import numpy as np
import sympy as sp
from sympy.integrals import manualintegrate as mi

import graphmatrix
import quantity
from graphing import Row, depth_ok, split_top
from mathparse import (NAME, CalcError, Context, components, context, coordinates, inverse, latex, names_of, scalar, scalar_dims, show,
                       two_sided_limit, with_units)

L = latex


def S(text, latex=None):
    return {"text": text, "latex": latex}


def d_(f, x):
    return rf"\frac{{d}}{{d{L(x)}}}\left({L(f)}\right)"


# ── Derivative steps ─────────────────────────────────────────────────────────
def derivative_steps(f, x, steps):
    if not f.has(x):
        steps.append(S("The derivative of a constant is 0", rf"{d_(f, x)} = 0"))
        return sp.Integer(0)
    if f == x:
        return sp.Integer(1)
    if f.is_Add:
        steps.append(S("Sum rule: differentiate each term", rf"{d_(f, x)} = " + " + ".join(d_(t, x) for t in f.args)))
        return sp.Add(*[derivative_steps(t, x, steps) for t in f.args])
    if f.is_Mul:
        c, rest = f.as_independent(x)
        if c != 1:
            steps.append(S("Constant multiple rule", rf"{d_(f, x)} = {L(c)} \cdot {d_(rest, x)}"))
            return c * derivative_steps(rest, x, steps)
        num, den = sp.fraction(f)
        if den != 1 and den.has(x):
            steps.append(S("Quotient rule: (u/v)′ = (u′v − uv′) / v²",
                           rf"{d_(f, x)} = \frac{{{d_(num, x)} \cdot {L(den)} - {L(num)} \cdot {d_(den, x)}}}{{\left({L(den)}\right)^2}}"))
            du, dv = derivative_steps(num, x, steps), derivative_steps(den, x, steps)
            return (du * den - num * dv) / den ** 2
        u, v = f.args[0], sp.Mul(*f.args[1:])
        steps.append(S("Product rule: (uv)′ = u′v + uv′", rf"{d_(f, x)} = {d_(u, x)} \cdot {L(v)} + {L(u)} \cdot {d_(v, x)}"))
        du, dv = derivative_steps(u, x, steps), derivative_steps(v, x, steps)
        return du * v + u * dv
    if f.is_Pow:
        b, e = f.args
        if not e.has(x):
            if b == x:
                r = e * x ** (e - 1)
                steps.append(S("Power rule: d/dx xⁿ = n·xⁿ⁻¹", rf"{d_(f, x)} = {L(r)}"))
                return r
            steps.append(S("Power rule with the chain rule", rf"{d_(f, x)} = {L(e)} \left({L(b)}\right)^{{{L(e - 1)}}} \cdot {d_(b, x)}"))
            return e * b ** (e - 1) * derivative_steps(b, x, steps)
        if not b.has(x):
            steps.append(S("Exponential rule: d/dx aᵘ = aᵘ·ln(a)·u′", rf"{d_(f, x)} = {L(f)} \ln\left({L(b)}\right) \cdot {d_(e, x)}"))
            return f * sp.log(b) * derivative_steps(e, x, steps)
    if isinstance(f, sp.Function) and len(f.args) == 1:
        u = f.args[0]
        U = sp.Dummy("u", real=True) if x.is_real else sp.Dummy("u")  # real for |u| (a complex u gives re/im derivatives)
        outer = sp.diff(f.func(U), U).subs(U, u)
        if u == x:
            steps.append(S(f"Derivative of {f.func.__name__}", rf"{d_(f, x)} = {L(outer)}"))
            return outer
        steps.append(S("Chain rule: d/dx f(u) = f′(u)·u′", rf"{d_(f, x)} = {L(outer)} \cdot {d_(u, x)}"))
        return outer * derivative_steps(u, x, steps)
    r = sp.diff(f, x)
    steps.append(S("Differentiate", rf"{d_(f, x)} = {L(r)}"))
    return r


# ── Integral steps (SymPy's manualintegrate rule tree) ───────────────────────
RULE_TEXT = {
    "AddRule": "Sum rule: integrate each term", "ConstantRule": "Integral of a constant",
    "ConstantTimesRule": "Take the constant out", "PowerRule": "Power rule: ∫xⁿ dx = xⁿ⁺¹/(n+1)",
    "ReciprocalRule": "∫ 1/x dx = ln|x|", "ExpRule": "Exponential rule", "URule": "Substitution",
    "PartsRule": "Integration by parts: ∫u dv = uv − ∫v du", "CyclicPartsRule": "Integration by parts (cyclic)",
    "RewriteRule": "Rewrite the integrand", "ArctanRule": "Arctangent rule", "SinRule": "∫ sin = −cos",
    "CosRule": "∫ cos = sin", "SecTanRule": "∫ sec·tan = sec", "CscCotRule": "∫ csc·cot = −csc",
    "Sec2Rule": "∫ sec² = tan", "Csc2Rule": "∫ csc² = −cot", "TrigSubstitutionRule": "Trigonometric substitution",
    "CompleteSquareRule": "Complete the square", "PiecewiseRule": "Integrate each piece",
}


def integral_steps(f, x, steps):
    rule = mi.integral_steps(f, x)
    found_all = [True]

    def walk(r):
        name = type(r).__name__
        if name == "AlternativeRule":
            return walk(r.alternatives[0])
        if name == "DontKnowRule":
            found_all[0] = False
            return
        u = sp.Symbol("u")
        tidy = lambda e: e.subs({s: u for s in e.free_symbols if isinstance(s, sp.Dummy)})  # SymPy's _u -> u
        var = r.variable if not isinstance(r.variable, sp.Dummy) else u
        text = RULE_TEXT.get(name, re.sub(r"(?<!^)(?=[A-Z])", " ", name.replace("Rule", "")).strip() or "Integrate")
        if name == "URule":
            text = f"Substitute u = {show(r.u_func)}, du = {show(sp.diff(r.u_func, r.variable))} d{r.variable}"
        elif name == "PartsRule":
            text = f"Integration by parts with u = {show(tidy(r.u))}, dv = {show(tidy(r.dv))} d{var}"
        elif name == "RewriteRule":
            text = f"Rewrite as {show(tidy(r.rewritten))}"
        try:
            value = tidy(r.eval())
            steps.append(S(text, rf"\int {L(tidy(r.integrand))} \, d{L(var)} = {L(value)}"))
        except Exception:
            steps.append(S(text))
        for fld in dataclasses.fields(r):
            v = getattr(r, fld.name)
            for c in v if isinstance(v, list) else [v]:
                if isinstance(c, mi.Rule):
                    walk(c)

    walk(rule)
    if not found_all[0]:
        steps.append(S("No elementary steps found for every part; SymPy's integrate finishes it"))
        return sp.integrate(f, x)
    return rule.eval()  # same form as the steps show


# ── Equation solving steps ───────────────────────────────────────────────────
def solve_steps(lhs, rhs, x, steps, depth=0):
    f = sp.expand(lhs - rhs) if depth == 0 else lhs
    if depth == 0:
        steps.append(S("Move everything to one side", rf"{L(f)} = 0"))
    num, den = sp.fraction(sp.together(f))
    excluded = []
    if den.has(x):
        excluded = sp.solve(den, x)
        steps.append(S("Multiply both sides by the denominator (its zeros are excluded)", rf"{L(sp.expand(num))} = 0"))
        f = sp.expand(num)
    try:
        p = sp.Poly(f, x)
    except sp.PolynomialError:
        p = None
    if p is not None and p.degree() == 1:
        a, b = p.all_coeffs()
        steps.append(S("Linear equation a·x + b = 0", rf"{L(a)} {L(x)} + {L(b)} = 0"))
        if b != 0:
            steps.append(S(f"Subtract {show(b)} from both sides", rf"{L(a)} {L(x)} = {L(-b)}"))
        sol = sp.simplify(-b / a)
        if a != 1:
            steps.append(S(f"Divide both sides by {show(a)}", rf"{L(x)} = {L(sol)}"))
        sols = [sol]
    elif p is not None and p.degree() == 2:
        a, b, c = p.all_coeffs()
        disc = sp.simplify(b ** 2 - 4 * a * c)
        par = lambda v: rf"\left({L(v)}\right)" if v.could_extract_minus_sign() else L(v)  # (−3)² not −3²
        steps.append(S(f"Quadratic equation: a = {show(a)}, b = {show(b)}, c = {show(c)}", rf"{L(p.as_expr())} = 0"))
        steps.append(S("Discriminant Δ = b² − 4ac", rf"\Delta = {par(b)}^2 - 4 \cdot {par(a)} \cdot {par(c)} = {L(disc)}"))
        sols = [sp.simplify((-b + sp.sqrt(disc)) / (2 * a)), sp.simplify((-b - sp.sqrt(disc)) / (2 * a))]
        sols = list(dict.fromkeys(sols))
        steps.append(S("Quadratic formula x = (−b ± √Δ) / 2a" + (" (Δ < 0: complex roots)" if disc.is_negative else " (Δ = 0: one double root)" if disc == 0 else ""),
                       rf"{L(x)} = \frac{{-\left({L(b)}\right) \pm \sqrt{{{L(disc)}}}}}{{2 \cdot {L(a)}}} \Rightarrow " + ",\\ ".join(rf"{L(x)} = {L(s)}" for s in sols)))
    elif p is not None and p.degree() > 2:
        factored = sp.factor(f)
        if factored.is_Mul or factored.is_Pow:
            steps.append(S("Factor", rf"{L(factored)} = 0"))
            steps.append(S("Set each factor to zero"))
            sols = []
            for fac, _ in sp.factor_list(f)[1]:
                if fac.has(x):
                    steps.append(S(f"Solve {show(fac)} = 0"))
                    sols += solve_steps(fac, sp.Integer(0), x, steps, depth + 1)
        else:
            sols = sp.solve(f, x)
            steps.append(S("No rational factorisation; solve the polynomial directly", ",\\ ".join(rf"{L(x)} = {L(s)}" for s in sols)))
    else:
        sols = sp.solve(sp.Eq(f, 0), x)
        steps.append(S("Solve", ",\\ ".join(rf"{L(x)} = {L(s)}" for s in sols) if sols else r"\text{no solution}"))
    kept = [s for s in sols if all(sp.simplify(s - e) != 0 for e in excluded)]
    if len(kept) < len(sols):  # (x² − 1)/(x − 1) = 2: the only candidate, x = 1, is a zero of the denominator
        dropped = [s for s in sols if s not in kept]
        steps.append(S(", ".join(f"{show(x)} = {show(s)}" for s in dropped) + (" makes" if len(dropped) == 1 else " make")
                       + " the denominator zero, so " + ("it is" if len(dropped) == 1 else "they are") + " excluded", r",\ ".join(rf"{L(x)} \ne {L(s)}" for s in dropped)))
    return kept


# ── Where the equation is defined (x/x = 1 is not true at x = 0) ────────────
ENTIRE = (sp.sin, sp.cos, sp.exp, sp.sinh, sp.cosh, sp.Abs, sp.sign, sp.re, sp.im, sp.conjugate, sp.Heaviside)
STRUCTURES = re.compile(r"(?<![A-Za-z_])(sum|prod|integrate|limit|diff|grad|div|curl|laplacian)\s*\(")


def raw_sides(ctx, texts, keep):
    """The sides as typed, before SymPy cancels anything (x/x stays x·x⁻¹, which evaluating would turn into 1), or
    None when they can't be read that way (structures are evaluated while parsing). A fresh Context: its variable
    cache must not keep unevaluated values for the real parse."""
    if any(STRUCTURES.search(t) for t in texts):
        return None
    # A new Context resets quantity's per-request module state (the request's own parse already set it): keep it
    state = {k: getattr(quantity, k) for k in ("angle_k", "kinds") if hasattr(quantity, k)}
    try:
        with sp.evaluate(False):
            return [Context(*ctx.args).expr(t, keep=keep) for t in texts]
    except Exception:  # RecursionError too: then the domain is unknown and the answer says so
        return None
    finally:
        for k, v in state.items():
            setattr(quantity, k, v)


def domain_of(raws, x):
    """(excluded points, complete): the zeros of every denominator in the sides as typed. complete is False when other
    restrictions may exist (log, tan, √, a denominator with infinitely many zeros, x^a) or the sides couldn't be read
    unevaluated; the answer then says "where both sides are defined"."""
    if raws is None:
        return [], False
    xs, dom = sp.Symbol(x.name), (sp.S.Reals if x.is_real else sp.S.Complexes)
    points, complete = [], True
    try:
        for node in (n for r in raws for n in sp.preorder_traversal(r)):
            if not isinstance(node, sp.Basic) or not node.has(xs):
                continue
            if isinstance(node, sp.Pow):
                ex = node.exp.doit()
                if not (ex.is_number and ex.is_integer):
                    complete = False
                if ex.is_number and ex.is_negative:
                    zeros = sp.solveset(node.base.doit().xreplace({xs: x}), x, dom)
                    if isinstance(zeros, sp.FiniteSet):
                        points += list(zeros)
                    else:
                        complete = False
            elif isinstance(node, sp.Function) and not isinstance(node, ENTIRE):
                complete = False
    except Exception:
        return list(dict.fromkeys(points)), False
    return list(dict.fromkeys(points)), complete


def undefined_at(raws, x, s):
    """True when a side as typed has no value at x = s (division by zero, log 0, tan(π/2))."""
    xs = sp.Symbol(x.name)
    for r in raws:
        try:
            v = sp.sympify(r).xreplace({xs: s, x: s}).doit()
        except Exception:
            continue
        if isinstance(v, sp.Basic) and v.has(sp.zoo, sp.nan, sp.oo, -sp.oo):
            return True
    return False


def set_text(s, x):
    """Solution set as calculator text (Copy, History): '-2 < x < 2', 'x < -1 or x > 1', 'all real x'."""
    if s == sp.S.Reals:
        return f"all real {x}"
    if s is sp.S.EmptySet:
        return "No solution"
    if isinstance(s, sp.Union):
        return " or ".join(set_text(a, x) for a in s.args)
    if isinstance(s, sp.FiniteSet):
        return " or ".join(f"{x} = {show(v)}" for v in s)
    if isinstance(s, sp.Interval):
        lt = lambda open_: "<" if open_ else "≤"
        if s.start == -sp.oo:
            return f"{x} {lt(s.right_open)} {show(s.end)}"
        if s.end == sp.oo:
            return f"{x} {'>' if s.left_open else '≥'} {show(s.start)}"
        return f"{show(s.start)} {lt(s.left_open)} {x} {lt(s.right_open)} {show(s.end)}"
    return f"{x} in {s}"


def inequality_steps(rel, x, steps):
    f = sp.simplify(rel.lhs - rel.rhs)
    steps.append(S("Move everything to one side", rf"{L(f)} {rel.rel_op.replace('<=', r'\le').replace('>=', r'\ge')} 0"))
    num, den = sp.fraction(sp.together(f))
    crit = sorted({c for c in sp.solve(num, x) + sp.solve(den, x) if c.is_real}, key=float)
    if crit:
        steps.append(S("Critical points (zeros of the numerator and denominator)", ",\\ ".join(f"{L(x)} = {L(c)}" for c in crit)))
        bounds = [-sp.oo] + crit + [sp.oo]
        rows = []
        for lo, hi in zip(bounds, bounds[1:]):
            t = (lo + hi) / 2 if lo.is_finite and hi.is_finite else (hi - 1 if lo == -sp.oo else lo + 1)
            if lo == -sp.oo and hi == sp.oo:
                t = sp.Integer(0)
            v = f.subs(x, t)
            rows.append(rf"\left({L(lo)}, {L(hi)}\right): {L(f)} \text{{ is }} {'+' if v > 0 else '-'}")
        steps.append(S("Test the sign on each interval", r" \\ ".join(rows)))
    return sp.solve_univariate_inequality(rel, x, relational=False)


# ── Matrices ─────────────────────────────────────────────────────────────────
def rref_steps(M, steps, augmented=None):
    """Gauss–Jordan elimination, one step per row operation."""
    M = sp.Matrix(M)
    rows, cols = M.shape
    lim = cols - 1 if augmented else cols
    r = 0
    mat = lambda: (L(M) if not augmented else L(M).replace(r"\begin{matrix}", r"\begin{array}{" + "c" * (cols - 1) + "|c}").replace(r"\end{matrix}", r"\end{array}"))
    steps.append(S("Start" if not augmented else "Augmented matrix [A | b]", mat()))
    for c in range(lim):
        piv = next((i for i in range(r, rows) if M[i, c] != 0), None)
        if piv is None:
            continue
        if piv != r:
            M.row_swap(piv, r)
            steps.append(S(f"Swap R{r + 1} and R{piv + 1}", mat()))
        if M[r, c] != 1:
            k = M[r, c]
            M[r, :] = M[r, :] / k
            steps.append(S(f"R{r + 1} ← R{r + 1} ÷ {show(k)}", mat()))
        for i in range(rows):
            if i != r and M[i, c] != 0:
                k = M[i, c]
                M[i, :] = M[i, :] - k * M[r, :]
                steps.append(S(f"R{i + 1} ← R{i + 1} − {show(k)}·R{r + 1}", mat()))
        r += 1
        if r == rows:
            break
    return M.applyfunc(sp.simplify)


def det_steps(M, steps):
    n = M.rows
    if n == 2:
        a, b, c, d = M
        steps.append(S("2×2 determinant: ad − bc", rf"{L(a)} \cdot {L(d)} - {L(b)} \cdot {L(c)}"))
    elif n == 3:
        terms = [rf"{'+' if j % 2 == 0 else '-'} {L(M[0, j])} \det{L(M.minor_submatrix(0, j))}" for j in range(3)]
        steps.append(S("Cofactor expansion along the first row", " ".join(terms)))
        steps.append(S("2×2 minors", ",\\ ".join(rf"\det{L(M.minor_submatrix(0, j))} = {L(M.minor(0, j))}" for j in range(3))))
    else:
        steps.append(S("Row-reduce to triangular form; the determinant is the product of the pivots (adjusted for swaps)"))
    return sp.simplify(M.det())


def as_matrix(e):
    if isinstance(e, sp.MatrixBase):
        return sp.Matrix(e)
    raise CalcError("Enter a matrix, like [[1, 2], [3, 4]]")


# ── ODEs ─────────────────────────────────────────────────────────────────────
PRIME = re.compile(r"(?<![A-Za-z_])([A-Za-z])('+)")  # not \b: "3y'" has no word boundary between 3 and y


def ode_text(text, indep):
    """y'' -> diff(y(t), t, 2); bare y -> y(t) for the functions that appear with primes."""
    funcs = {m[0] for m in PRIME.findall(text)}
    if not funcs:
        raise CalcError("Write the derivative with primes, like y' = y or y'' + y = 0")
    out = PRIME.sub(lambda m: f"diff({m.group(1)}({indep}), {indep}, {len(m.group(2))})", text)
    for fn in funcs:
        out = re.sub(rf"(?<![A-Za-z_]){fn}(?![A-Za-z0-9_]|\s*\()", f"{fn}({indep})", out)  # also "2y"
    return out, sorted(funcs)


INLINE_IC = re.compile(r"\s*[A-Za-z]'*\s*\(\s*([^()]*?)\s*\)\s*=.+")


def split_inline_ics(text):
    """'y + y' = 4, y(0) = 2' -> ("y + y' = 4", "y(0) = 2"): conditions typed after the equation (Symbolab style).
    A condition is a function at a point; y(x) = … / y(t) = … (at the variable itself) stays an equation."""
    eqs, ics = [], []
    for part in split_top(text, ","):
        m = INLINE_IC.fullmatch(part)
        (ics if m and not re.fullmatch(r"[A-Za-z]", m.group(1)) else eqs).append(part.strip())
    return ", ".join(p for p in eqs if p), ", ".join(ics)


def ic_points(ctx, text):
    """The points the conditions are given at (y(2) = 1 -> 2.0)."""
    return {float(sp.N(ctx.expr(m.group(1)))) for p in split_top(text or "", ",") if (m := INLINE_IC.fullmatch(p))}


IC = re.compile(r"([A-Za-z])('*)\s*\(\s*(.+?)\s*\)\s*=\s*(.+)")  # y'(0) = 1 -> y, ', 0, 1


def parse_ics(ctx, text, indep):
    """'y(0) = 1, y'(0) = 0' -> {y(0): 1, Derivative(y(t), t).subs(t, 0): 0}"""
    ics, seen = {}, {}
    for part in split_top(text or "", ","):
        part = part.strip()
        if not part:
            continue
        m = IC.fullmatch(part)
        if not m:
            raise CalcError(f"Initial conditions look like y(0) = 1, y'(0) = 0 (got '{part}')")
        fn, primes, at, val = m.groups()
        f, t0 = sp.Function(fn)(sp.Symbol(indep)), ctx.expr(at)
        key = f.subs(sp.Symbol(indep), t0) if not primes else sp.diff(f, sp.Symbol(indep), len(primes)).subs(sp.Symbol(indep), t0)
        v = ctx.expr(val)
        if key in ics and sp.simplify(ics[key] - v) != 0:  # y(0) = 1, y(0) = 2: the second silently won
            raise CalcError(f"Two different initial values for {fn}{primes}({at}): '{seen[key]}' and '{part}'")
        ics[key], seen[key] = v, part
    return ics


def numeric_ics(ctx, text, order):
    """The numeric solver's conditions {(y, k): value}: every nonempty part must be y(t0) = number or y'(t0) = …
    for a function with an equation and k below its order; a different second value for the same one is an error
    (they used to be skipped or overwritten silently)."""
    ics, seen = {}, {}
    for part in split_top(text or "", ","):
        part = part.strip()
        if not part:
            continue
        m = IC.fullmatch(part)
        if not m:
            raise CalcError(f"Initial conditions look like y(0) = 1, y'(0) = 0 (got '{part}')")
        fn, primes, _, val = m.groups()
        if fn not in order:
            raise CalcError(f"There is no equation for {fn} (got '{part}')")
        if len(primes) >= order[fn]:
            need = ", ".join(f"{fn}{chr(39) * k}" for k in range(order[fn]))
            raise CalcError(f"{fn} has an order-{order[fn]} equation, so it takes initial values for {need} only (got '{part}')")
        try:
            v = complex(sp.N(ctx.expr(val)))
        except (CalcError, TypeError, ValueError):
            raise CalcError(f"The initial value must be a number (got '{part}')")
        if v.imag or not np.isfinite(v.real):
            raise CalcError(f"The initial value must be a real number (got '{part}')")
        key = (fn, len(primes))
        if key in ics and abs(ics[key] - v.real) > 1e-12 * max(1.0, abs(v.real)):
            raise CalcError(f"Two different initial values for {fn}{primes}: '{seen[key]}' and '{part}'")
        ics[key], seen[key] = v.real, part
    return ics


ODE_HINTS = {
    "separable": "Separable: move all y terms to one side and integrate both sides",
    "1st_linear": "First-order linear: multiply by the integrating factor e^(∫P dx)",
    "Bernoulli": "Bernoulli equation: substitute v = y^(1−n) to make it linear",
    "1st_exact": "Exact equation: find the potential function",
    "nth_linear_constant_coeff_homogeneous": "Linear with constant coefficients: solve the characteristic equation",
    "nth_linear_constant_coeff_undetermined_coefficients": "Constant coefficients, non-homogeneous: undetermined coefficients",
    "nth_linear_constant_coeff_variation_of_parameters": "Constant coefficients, non-homogeneous: variation of parameters",
    "1st_homogeneous_coeff_best": "Homogeneous coefficients: substitute y = v·x",
    "Riccati_special_minus2": "Special Riccati equation",
    "Liouville": "Liouville equation", "nth_algebraic": "Solve algebraically for the derivative",
}


def ode_setup(text, ics_text):
    """(independent variable, equations): t if the equations or the conditions use t, else x."""
    indep = "t" if re.search(r"\bt\b", text) or re.search(r"\(\s*t\s*\)", ics_text or "") else "x"
    return indep, [p for p in split_top(text, ",") if p.strip()]


def ode_steps(ctx, text, ics_text, steps):
    indep, eqs = ode_setup(text, ics_text)
    t = sp.Symbol(indep)
    conv = [ode_text(e, indep) for e in eqs]
    funcs = sorted({f for _, fs in conv for f in fs})
    for fn in funcs:  # y(t) must parse as a function call, not y·t
        ctx.symbols[fn] = sp.Function(fn)
    parsed = []
    for (et, _), raw in zip(conv, eqs):
        lhs, _, rhs = et.partition("=")
        parsed.append(sp.Eq(ctx.expr(lhs, keep=(indep, *funcs)), ctx.expr(rhs or "0", keep=(indep, *funcs))))
    ics = parse_ics(ctx, ics_text, indep)
    fs = [sp.Function(f)(t) for f in funcs]
    if len(parsed) == 1:
        eq, f = parsed[0], fs[0]
        hints = sp.classify_ode(eq, f)
        hint = next((h for h in hints if h in ODE_HINTS), hints[0] if hints else None)
        steps.append(S(f"Order {sp.ode_order(eq, f)} ODE" + (f" — {ODE_HINTS[hint]}" if hint in ODE_HINTS else ""), L(eq)))
        if hint == "nth_linear_constant_coeff_homogeneous":
            r = sp.Symbol("r")
            expr = (eq.lhs - eq.rhs).expand()
            n = sp.ode_order(eq, f)
            char = sum(expr.coeff(sp.diff(f, t, k)) * r ** k for k in range(n + 1))
            steps.append(S("Characteristic equation", rf"{L(sp.expand(char))} = 0"))
            steps.append(S("Roots", ",\\ ".join(rf"r = {L(v)}" for v in sp.roots(sp.Poly(char, r)))))
        general = sp.dsolve(eq, f)
        steps.append(S("General solution", L(general)))
        sol = sp.dsolve(eq, f, ics=ics) if ics else general
        if ics:
            steps.append(S("Apply the initial conditions " + ", ".join(f"{show(k)} = {show(v)}" for k, v in ics.items()), L(sol)))
        return sol
    sol = sp.dsolve(parsed, fs, ics=ics or None)
    steps.append(S("Linear system of ODEs", r" \\ ".join(L(e) for e in parsed)))
    return sol


def ode_numeric(ctx, text, ics_text, t0, t1):
    """Numeric IVP: any order and systems, reduced to first order. Returns plot series."""
    from scipy.integrate import solve_ivp  # on first use, not at start-up (calc_helper.startup_is_light)
    indep, eqs = ode_setup(text, ics_text)
    t = sp.Symbol(indep)
    order, rhs_text, eq_text = {}, {}, {}
    for e in eqs:
        m = re.fullmatch(r"\s*([A-Za-z])('+)\s*=\s*(.+)", e)
        if not m:
            raise CalcError(f"For the numeric solver write each equation as y'' = …, like y'' = -y or x' = y, y' = -x (got '{e.strip()}')")
        f, n, rt = m.group(1), len(m.group(2)), m.group(3).strip()
        if f in order:  # y' = 1, y' = 2: the second used to replace the first
            if n == order[f] and re.sub(r"\s+", "", rt) == re.sub(r"\s+", "", rhs_text[f]):
                continue  # the same equation twice
            raise CalcError(f"Give one equation per function: {f} has '{eq_text[f]}' and '{e.strip()}'")
        order[f], rhs_text[f], eq_text[f] = n, rt, e.strip()
    # State: y, y', …, y^(n-1) for each function, as plain symbols y_0, y_1, …
    state = [(f, k) for f in sorted(order) for k in range(order[f])]
    sym = {(f, k): sp.Symbol(f"{f}_{k}") for f, k in state}

    def to_state(rt):
        rt = PRIME.sub(lambda m: f"{m.group(1)}_{len(m.group(2))}", rt)
        return re.sub(r"(?<![A-Za-z_])([A-Za-z])(?![A-Za-z0-9_]|\s*\()", lambda m: f"{m.group(1)}_0" if m.group(1) in order else m.group(1), rt)

    keep = (indep, *[s.name for s in sym.values()])
    derivs = []
    for f, k in state:
        derivs.append(sym[(f, k + 1)] if k + 1 < order[f] else ctx.expr(to_state(rhs_text[f]), keep=keep))
    known = {t, *sym.values()}
    for (f, k), d in zip(state, derivs):  # y' = y'' or y' = k with no k saved: name it instead of failing inside SciPy
        if unknown := sorted(s.name for s in plain_symbols(d) - known):
            n = unknown[0]
            sm = re.fullmatch(r"([A-Za-z])_(\d+)", n)
            n = sm.group(1) + "'" * int(sm.group(2)) if sm else n
            raise CalcError(f"'{n}' in '{eq_text[f]}' has no value: give it an equation, a lower derivative or a saved variable")
    fn = sp.lambdify([t, list(sym.values())], derivs, "numpy")
    ics = numeric_ics(ctx, ics_text, order)  # every condition checked before SciPy runs
    missing = [f"{f}{chr(39) * k}({t0})" for f, k in state if (f, k) not in ics]
    if missing:
        raise CalcError("Give initial values for " + ", ".join(missing))
    y0 = [ics[s] for s in state]
    calls = [0]

    def rhs(tt, yy):  # a stiff equation or a huge time span would run until the worker is killed: stop with a reason
        calls[0] += 1
        if calls[0] > 300000:
            raise CalcError("This needs too many steps (a stiff equation or a very long time span): shorten the time range")
        return np.array(fn(tt, yy), dtype=float)
    sol = solve_ivp(rhs, (t0, t1), y0, dense_output=True, rtol=1e-8, atol=1e-10)
    if not sol.success:
        raise CalcError("The numeric solver stopped: " + sol.message)
    ts = np.linspace(t0, t1, 400)
    ys = sol.sol(ts)
    series = [{"name": f + "′" * k if k else f, "y": [float(v) for v in ys[i]]} for i, (f, k) in enumerate(state) if k == 0]
    return {"x": [float(v) for v in ts], "xlabel": indep, "series": series}


# ── Vector calculus (∇f, ∇·F, ∇×F, ∇²f) ─────────────────────────────────────
VECTOR = ("grad", "div", "curl", "laplacian")
VEC_CALL = re.compile(r"^(grad|div|curl|laplacian)\s*\((.*)\)$", re.S)
PD = lambda v: rf"\frac{{\partial}}{{\partial {L(v)}}}"


def vector_call(text):
    """'div([P, Q, R], [u, v, w])' -> ('div', '[P, Q, R]', 'u, v, w'); None if text isn't one such call."""
    m = VEC_CALL.match(text.strip())
    if not m or not depth_ok(m.group(2)):
        return None
    args = [a.strip() for a in split_top(m.group(2), ",")]
    if len(args) > 2 or not args[0]:
        return None
    return m.group(1), args[0], args[1].strip("[] ") if len(args) == 2 else ""


def coord_symbols(text):
    """'x, y, z' or '[u, v, w]' -> Symbols; '' -> None (the functions default to x, y, z)."""
    names = [n.strip() for n in (text or "").strip("[] ").split(",") if n.strip()]
    if not names:
        return None
    if not all(NAME.match(n) for n in names):
        raise CalcError("Variables: names separated by commas, like x, y, z")
    return [sp.Symbol(n) for n in names]


def vector_steps(action, e, vs, steps):
    """Result of grad/div/curl/laplacian with each partial derivative as a step."""
    if action in ("grad", "laplacian"):
        f = scalar(e, action)
        xs = coordinates(vs, scalar_dims(f, vs), action)
        if action == "grad":
            steps.append(S("The gradient is the vector of partial derivatives",
                           r"\nabla f = \left(" + ",\\ ".join(rf"\frac{{\partial f}}{{\partial {L(v)}}}" for v in xs) + r"\right)"))
            parts = []
            for v in xs:
                d = sp.diff(f, v)
                parts.append(d)
                steps.append(S(f"∂f/∂{v}", rf"{PD(v)}\left({L(f)}\right) = {L(d)}"))
            return sp.Matrix(parts)
        steps.append(S("The Laplacian adds the second partial derivatives",
                       r"\nabla^2 f = " + " + ".join(rf"\frac{{\partial^2 f}}{{\partial {L(v)}^2}}" for v in xs)))
        parts = []
        for v in xs:
            d = sp.diff(f, v, 2)
            parts.append(d)
            steps.append(S(f"∂²f/∂{v}²", rf"\frac{{\partial^2}}{{\partial {L(v)}^2}}\left({L(f)}\right) = {L(d)}"))
        r = sp.simplify(sp.Add(*parts))
        steps.append(S("Add them", rf"{' + '.join(L(p) for p in parts)} = {L(r)}"))
        return r
    if action == "div":
        c = components(e, "div")
        xs = coordinates(vs, len(c), "div")
        steps.append(S("The divergence adds the derivative of each component by its own variable",
                       r"\nabla\cdot\vec F = " + " + ".join(rf"\frac{{\partial F_{{{L(v)}}}}}{{\partial {L(v)}}}" for v in xs)))
        parts = []
        for p, v in zip(c, xs):
            d = sp.diff(p, v)
            parts.append(d)
            steps.append(S(f"∂F{v}/∂{v}", rf"{PD(v)}\left({L(p)}\right) = {L(d)}"))
        r = sp.simplify(sp.Add(*parts))
        steps.append(S("Add them", rf"{' + '.join(L(p) for p in parts)} = {L(r)}"))
        return r
    (P, Q, R), (x, y, z) = components(e, "curl", 3), coordinates(vs, 3, "curl")
    steps.append(S("The curl is the determinant with the unit vectors, the derivatives and the components",
                   r"\nabla\times\vec F = \begin{vmatrix}\hat\imath & \hat\jmath & \hat k \\ " + " & ".join(PD(v) for v in (x, y, z))
                   + rf" \\ {L(P)} & {L(Q)} & {L(R)}\end{{vmatrix}}"))
    out = []
    for name, (na, a, va), (nb, b, vb) in (("x", ("R", R, y), ("Q", Q, z)), ("y", ("P", P, z), ("R", R, x)),
                                           ("z", ("Q", Q, x), ("P", P, y))):
        da, db = sp.diff(a, va), sp.diff(b, vb)
        out.append(sp.simplify(da - db))
        steps.append(S(f"{name}-component: ∂{na}/∂{va} − ∂{nb}/∂{vb}",
                       rf"{PD(va)}\left({L(a)}\right) - {PD(vb)}\left({L(b)}\right) = {L(da)} - \left({L(db)}\right) = {L(out[-1])}"))
    return sp.Matrix(out)


# ── Dispatcher ───────────────────────────────────────────────────────────────
TITLES = {"solve": "Solve", "simplify": "Simplify", "expand": "Expand", "factor": "Factor", "apart": "Partial fractions",
          "derivative": "Derivative", "integral": "Integral", "limit": "Limit", "series": "Taylor series",
          "laplace": "Laplace transform", "ilaplace": "Inverse Laplace transform", "fourier": "Fourier transform",
          "ztransform": "Z-transform", "det": "Determinant", "inverse": "Inverse", "transpose": "Transpose", "rank": "Rank",
          "rref": "Reduced row echelon form", "eigen": "Eigenvalues and eigenvectors", "ode": "Differential equation",
          "odenum": "Numeric ODE solution", "grad": "Gradient ∇f", "div": "Divergence ∇·F", "curl": "Curl ∇×F",
          "laplacian": "Laplacian ∇²f", "graphview": "Graph view", "power": "Matrix power Aᵏ",
          "glaplacian": "Graph Laplacian L = D − A", "nlaplacian": "Normalized Laplacian", "transition": "Transition matrix P = D⁻¹A",
          "tmul": "Transform T·A", "tsim": "Change of basis T·A·T⁻¹"}


def plain_symbols(e):
    """Free symbols that can be variables: units (m, s, A as UnitSymbol) are constants here."""
    return {s for s in e.free_symbols if not isinstance(s, quantity.UnitSymbol)}


def pick_var(exprs, want=None, prefer=("x", "t", "s", "n", "z", "y")):
    if want:
        return sp.Symbol(want)
    free = set().union(*(plain_symbols(e) for e in exprs if hasattr(e, "free_symbols")))
    names = {s.name: s for s in free}
    for p in prefer:
        if p in names:
            return names[p]
    if names:
        return names[sorted(names)[0]]
    return sp.Symbol("x")


WORKING = ("solve", "derivative", "integral", "limit", "series", "apart", "laplace", "ilaplace", "fourier", "ztransform")


def working_names(ctx, texts, var, system=False, solving=False, count=0, prefer=("x", "t", "s", "n", "z", "y")):
    """The variable(s) an action works in, which a saved variable of the same name must not replace (with x = 5
    saved, solving x^2 = 4 said "No solution" and d/dx x^2 was 0). The Variable box if filled; else the usual
    letter (x, t, s, n, z, y) if the problem uses one, else a name that isn't a saved variable. A system keeps all."""
    if var:
        return {var}
    names = set().union(*({s.name for s in plain_symbols(ctx.expr(t, keep=set(ctx.defs)))} for t in texts if t.strip()))
    free = names - set(ctx.defs)  # letters with no saved value: the unknowns

    def number(n):  # a saved variable that is just a number (x = 5) can be shadowed; y = x^2 is a named expression: expand it
        try:
            return not names_of(ctx.value(n))
        except CalcError:
            return False
    numbers = sorted(n for n in names - free if number(n))
    first = lambda ns: [p for p in prefer if p in ns][:1] or sorted(ns)[:1]
    if system:  # enough unknowns for the equations: saved values are values; else every name is an unknown
        return free if len(free) >= count else free | set(numbers)
    if solving:  # an unknown letter is what's solved for (a x > 6 with x = 5: a > 6/5); none: the saved letter itself (x^2 = 4)
        return set(first(free) or first(numbers))
    usual = [p for p in prefer if p in free or p in numbers]  # calculus and transforms: their own letter, saved or not
    return set(usual[:1])


def flat(text):
    """text with bracketed parts blanked, so only top-level =, <, > count (piecewise(…, x >= 0) = 4 is an equation)."""
    out, d = [], 0
    for c in text:
        d += c in "(["
        out.append(c if d == 0 else " ")
        d -= c in ")]"
    return "".join(out)


def split_eq(text):
    """(lhs, rhs) at the top-level '=' that isn't part of <=, >=, ==, !=; None without one."""
    f = flat(text)
    for i, c in enumerate(f):
        if c == "=" and (i == 0 or f[i - 1] not in "<>=!") and f[i + 1:i + 2] != "=":
            return text[:i], text[i + 1:]
    return None


def real_var(exprs, x):
    """|x|, sign and piecewise need x real for calculus and solving (SymPy's symbols are complex: d/dx |x| came out in
    re/im, solve |x| = 3 refused). Only then, so x^2 + 1 = 0 keeps its complex roots."""
    if x.is_real or not any(isinstance(e, sp.Basic) and e.has(sp.Abs, sp.sign, sp.Piecewise, sp.Heaviside) for e in exprs):
        return exprs, x
    xr = sp.Symbol(x.name, real=True)
    return [e.subs(x, xr) for e in exprs], xr


def auto_action(text):
    if "'" in text and "=" in text:
        return "ode"
    if re.search(r"<|>|≤|≥", flat(text)) or split_eq(text):
        return "solve"
    return "simplify"


MATRIX_ACTIONS = ("det", "inverse", "transpose", "rank", "rref", "eigen")
GRAPH_ANY = "Graphs y = f(x), f(t), z = f(x, y) surfaces, equations (both sides) and systems in x and y"


def graph_rows(text, out, ctx):
    """What the Graph button sends: {rows, dim, hint}. The problem and/or the result as Graphing rows, kept only when
    Graphing's own Row accepts them and they use x, y or t (a row in s, k or n alone isn't drawable); hint says what
    is sent, or why nothing can be."""
    action, res = out["action"], re.sub(r"\s*\+\s*C$", "", out.get("result_text") or "")
    if action in MATRIX_ACTIONS or action in VECTOR or res.startswith("["):
        return {"rows": [], "hint": "A matrix or vector can't be graphed: graph a function of x, of x and y (3D), or of t"}
    if action == "odenum":
        return {"rows": [], "hint": "The numeric solution is plotted above. " + GRAPH_ANY}
    solve = action == "solve"
    if solve:
        eqs = [p.strip() for p in split_top(text, ",") if p.strip()]
        m = re.search(r"<=|>=|≤|≥|<|>", flat(text))
        pair = (text[:m.start()], text[m.end():]) if m else split_eq(text)
        both = [f"y = {pair[0].strip()}", f"y = {pair[1].strip()}"] if pair and len(eqs) == 1 else []
        options = [both, eqs] if both else [eqs]   # f(x) = g(x) as two curves; with x and y in it, the equation itself
    elif action == "ode":
        options = [[re.sub(r"\bC(\d+)\b", r"C_\1", res)]]  # dsolve's C1 doesn't parse back (letter + digit); C_1 does
    else:
        options = [[r for r in (text, res) if r]]
    error = None
    for cands in options:
        rows, seen, used, params, dim = [], [], False, set(), "2d"
        for c in cands:
            try:
                row = Row(ctx, c, {}, "rect")
            except Exception as e:  # noqa: BLE001 - any row Graphing can't draw is simply not sent
                error = error or (str(e) if isinstance(e, CalcError) else None)
                continue
            has_var = bool(set().union(*(names_of(e) for e in row.exprs)) & {"x", "y", "t"})
            if (not has_var and not solve) or row.exprs in seen:  # simplify x^2 → x^2: one row
                continue
            seen.append(row.exprs)
            used |= has_var
            params |= set(row.params)
            dim = "3d" if row.kind in ("surface", "param3") else dim
            rows.append(c)
        if rows and used and (not solve or len(rows) == len(cands)):
            cross = (": the boundary is where they cross" if m else ": the solutions are where they cross") if solve and len(rows) > 1 else ""
            hint = f"Sends {' and '.join(rows)}" + cross + \
                (" as a 3D surface" if dim == "3d" else "") + \
                (f". {', '.join(sorted(params))} {'become sliders' if len(params) > 1 else 'becomes a slider'}" if params else "")
            return {"rows": rows, "dim": dim, "hint": hint}
    return {"rows": [], "hint": (error + ". " if error else "Graph needs a variable. ") + GRAPH_ANY}


GRAPH_TRANSFORMS = ("graphview", "power", "glaplacian", "nlaplacian", "transition", "tmul", "tsim")
MATRIX_GRAPH = (*GRAPH_TRANSFORMS, "transpose", "inverse", "rref")
SUPER = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")


def graph_transform(action, M, req, ctx, steps, g):
    """The adjacency-graph actions. g collects what the view needs: factors of the last multiplication, the rule."""
    A =graphmatrix.square(M)
    if action == "graphview":
        steps.append(S("Read the matrix as a graph: row i, column j ≠ 0 is an edge i → j with that weight", L(A)))
        return A
    if action == "power":
        try:
            k = int(str(req.get("k") or "2").strip())
        except ValueError:
            k = 0
        if not 1 <= k <= 20:
            raise CalcError("k must be a whole number from 1 to 20")
        R = A ** k
        if k > 1:
            g["factors"] = [("A" if k == 2 else "A" + str(k - 1).translate(SUPER), A ** (k - 1)), ("A", A)]
            steps.append(S(f"A{str(k).translate(SUPER)} = A{str(k - 1).translate(SUPER) if k > 2 else ''}·A: entry (i, j) counts the walks of length {k} from i to j (weighted: sums their products)",
                           rf"{L(A)}^{{{k}}} = {L(R)}"))
        return R
    if action in ("glaplacian", "nlaplacian", "transition"):
        g["rule"] = action
        d = graphmatrix.degrees(A)
        D = rf"D = \operatorname{{diag}}({', '.join(L(v) for v in d)})"
        R = getattr(graphmatrix, action)(A)
        text = {"glaplacian": "L = D − A, D = the degrees (row sums) on the diagonal",
                "nlaplacian": "𝓛 = I − D^(−½)·A·D^(−½) (a vertex of degree 0 keeps a zero row)",
                "transition": "P = D⁻¹·A: each row divided by its sum (a zero row stays zero)"}[action]
        steps.append(S(text, rf"{D}, \quad {L(R)}"))
        return R
    T = as_matrix(ctx.expr(req.get("T") or ""))  # tmul, tsim
    if not T.is_square or T.rows != A.rows:
        raise CalcError("T must be a square matrix the same size as A")
    if action == "tmul":
        g["factors"] = [("T", T), ("A", A)]
        R = T * A
        steps.append(S("Multiply: (T·A)ᵢⱼ = row i of T · column j of A", rf"{L(T)} {L(A)} = {L(R)}"))
        return R
    Ti = inverse(T)
    g["factors"] = [("T·A", T * A), ("T⁻¹", Ti)]
    R = (T * A * Ti).applyfunc(sp.simplify)
    steps.append(S("T⁻¹", L(Ti)))
    steps.append(S("T·A·T⁻¹ (the same graph map in the basis T)", rf"{L(T * A)} {L(Ti)} = {L(R)}"))
    return R


def graph_views(out):
    """matrix (and input) views for matrix-group results; graph_note says why when it can't be drawn."""
    res, g = out.pop("_result", None), out.pop("_graph", None)
    if out["action"] not in MATRIX_GRAPH or g is None:
        return
    if not (isinstance(res, sp.MatrixBase) and res.is_square):
        if out["action"] in GRAPH_TRANSFORMS:
            out["graph_note"] = "Graph view needs a square matrix"
        return
    try:
        out["matrix"] = graphmatrix.view(res, g.get("factors"), g.get("rule"))
        if out["action"] != "graphview":
            out["input"] = graphmatrix.view(g["input"])
            out["input_latex"], out["input_text"] = L(g["input"]), show(g["input"])  # Stage 1 of a direct run
    except CalcError as e:
        out.pop("matrix", None)
        out["graph_note"] = str(e)


def op_symbolic(req):
    out = solve_problem(req)
    out["graph"] = graph_rows(out.pop("_input"), out, context(req))
    graph_views(out)
    return out


def solve_problem(req):
    text = (req.get("expr") or "").strip()
    if not text:
        raise CalcError("Enter an expression")
    action = req.get("action") or "auto"
    coords = req.get("coords") or ""
    if action in ("auto", *VECTOR) and (call := vector_call(text)) and action in ("auto", call[0]):  # "div(F)" typed in full: the action and its input
        action, text, coords = call[0], call[1], call[2] or coords
    if action == "auto":
        action = auto_action(text)
    if action not in TITLES:
        raise CalcError("Unknown action")
    ctx = context(req)
    steps, out = [], {"action": action, "title": TITLES[action]}
    var = req.get("var") or None
    text, target = quantity.split_to(text)  # "… to mA" converts the result
    out["_input"] = text  # the problem as typed, for graph_rows

    def done(result, text_result=None):
        if isinstance(result, str):
            out.update(result_latex=result, result_text=text_result if text_result is not None else "", steps=steps)
        else:
            lx, tx = with_units(result, target)
            out.update(result_latex=lx, result_text=text_result if text_result is not None else tx, steps=steps)
            out["_result"] = result  # for the graph view (op_symbolic)
        return out
    q = lambda v: with_units(v, target)  # one solution with its unit

    if action in ("ode", "odenum"):
        text, inline = split_inline_ics(text)  # "y' + y = 4, y(0) = 2": the condition joins the ics box
        if not text:
            raise CalcError("Enter the differential equation, like y' + y = 4")
        ics_text = ", ".join(p for p in ((req.get("ics") or "").strip(), inline) if p)
    if action == "ode":
        sol = ode_steps(ctx, text, ics_text, steps)
        return done(sol, show(sol.rhs) if isinstance(sol, sp.Eq) else str(sol))
    if action == "odenum":
        points = given = ic_points(ctx, ics_text)
        points = set(points)
        if len(points) > 1:
            raise CalcError("Give every initial condition at the same point, like y(0) = 1, y'(0) = 0")
        # Start where the conditions are given; an explicit From that disagrees is an error, not a silent restart.
        t0 = float(req["t0"]) if req.get("t0") not in (None, "") else (points.pop() if points else 0.0)
        if points and abs(points.pop() - t0) > 1e-12:
            raise CalcError(f"The initial conditions are at {next(iter(given)):g}, but From t = {t0:g}")
        t1 = float(req.get("t1", t0 + 10))
        if not t1 > t0:
            raise CalcError("The end time must be after the start time")
        plot = out["plot"] = ode_numeric(ctx, text, ics_text, t0, t1)
        steps.append(S(f"Solved numerically with an adaptive Runge–Kutta method (RK45) from {t0:g} to {t1:g}"))
        ends = [(s["name"], s["y"][-1]) for s in plot["series"]]
        return done(r",\ ".join(rf"{n}({t1:g}) \approx {v:.6g}" for n, v in ends), ", ".join(f"{n}({t1:g}) ≈ {v:.6g}" for n, v in ends))

    eqs = [p.strip() for p in split_top(text, ",") if p.strip()]
    if action == "solve" and len(eqs) > 1 and all(split_eq(e) for e in eqs):  # system
        pairs = [split_eq(e) for e in eqs]
        keep = working_names(ctx, [s for p in pairs for s in p], None, system=True, count=len(pairs))
        ctx_expr, ctx.expr = ctx.expr, lambda t, keep=keep: ctx_expr(t, keep=keep)  # the unknowns stay unknowns
        exprs = [ctx.expr(a) - ctx.expr(b) for a, b in pairs]
        vs = sorted(set().union(*(plain_symbols(e) for e in exprs)), key=lambda s: s.name)
        steps.append(S("System of equations", r" \\ ".join(rf"{L(ctx.expr(a))} = {L(ctx.expr(b))}" for a, b in pairs)))
        try:
            A, b = sp.linear_eq_to_matrix(exprs, vs)
            linear = True
        except (sp.PolynomialError, ValueError, TypeError):
            linear = False
        if linear:
            rref_steps(A.row_join(b), steps, augmented=True)
            sol = sp.solve(exprs, vs, dict=True)
            if not sol:
                steps.append(S("A row 0 = c (c ≠ 0) appears: the system is inconsistent"))
                return done(r"\text{no solution}", "No solution")
            steps.append(S("Read off the solution", r",\ ".join(rf"{L(k)} = {L(v)}" for k, v in sol[0].items())))
        else:
            sol = sp.solve(exprs, vs, dict=True)
            steps.append(S("Non-linear system: solve by substitution/elimination (SymPy)"))
        res = r" \;\text{or}\; ".join(r",\ ".join(rf"{L(k)} = {q(v)[0]}" for k, v in s.items()) for s in sol) or r"\text{no solution}"
        return done(res, "; ".join(", ".join(f"{k} = {q(v)[1]}" for k, v in s.items()) for s in sol) or "No solution")

    if action == "solve":
        if re.search(r"<|>", flat(text).replace("≤", "<").replace("≥", ">")):
            keep = working_names(ctx, re.split(r"<=|>=|<|>|≤|≥", text), var, solving=True)
            rel = ctx.expr(text, keep=keep)
            rels = list(rel.args) if isinstance(rel, sp.And) else [rel]  # 0 < x < 5: both must hold
            if not all(isinstance(r, sp.core.relational.Relational) for r in rels):
                raise CalcError("Invalid inequality")
            rels, x = real_var(rels, pick_var(rels, var or next(iter(keep), None)))
            sset = sp.Intersection(*[inequality_steps(r, x, steps) for r in rels]) if len(rels) > 1 else inequality_steps(rels[0], x, steps)
            return done(rf"{L(x)} \in " + (L(sset) if sset != sp.S.EmptySet else r"\varnothing"), set_text(sset, x))
        lhs_t, rhs_t = split_eq(text) or (text, "0")
        keep = working_names(ctx, [lhs_t, rhs_t], var, solving=True)
        lhs, rhs = ctx.expr(lhs_t, keep=keep), ctx.expr(rhs_t, keep=keep)
        (lhs, rhs), x = real_var([lhs, rhs], pick_var([lhs, rhs], var or next(iter(keep), None)))
        raws = raw_sides(ctx, [lhs_t, rhs_t], keep)  # before cancelling: x/x = 1 excludes x = 0
        if sp.simplify(lhs - rhs) == 0:  # 2x = 2x: SymPy's solve returns [] for an identity, which read as "No solution"
            holes, complete = domain_of(raws, x)
            if not holes and complete:
                steps.append(S("Both sides are the same expression, so the equation holds for every value", rf"{L(lhs)} = {L(rhs)}"))
                return done(rf"\text{{true for every }} {L(x)}", f"True for every {x}")
            steps.append(S("Both sides simplify to the same expression", rf"{L(lhs)} = {L(rhs)}"))
            if holes:
                steps.append(S(", ".join(f"{x} = {show(h)}" for h in holes) + (" makes" if len(holes) == 1 else " make")
                               + " a denominator of the original equation zero, so " + ("it is" if len(holes) == 1 else "they are") + " excluded", r",\ ".join(rf"{L(x)} \ne {L(h)}" for h in holes)))
            if not complete:
                steps.append(S("The equation holds wherever both of its sides are defined"))
            but = " except " + ", ".join(f"{x} = {show(h)}" for h in holes) if holes else ""
            but_l = r"\text{ except }" + r",\ ".join(rf"{L(x)} = {L(h)}" for h in holes) if holes else ""
            where, where_l = ("", "") if complete else (" where both sides are defined", r"\text{ where both sides are defined}")
            sep, sep_l = ("," if but and where else ""), (r"\text{,}" if but and where else "")
            return done(rf"\text{{true for every }} {L(x)}{but_l}{sep_l}{where_l}", f"True for every {x}{but}{sep}{where}")
        sols = solve_steps(lhs, rhs, x, steps)
        holes, _ = domain_of(raws, x)
        bad = [s for s in sols if any(sp.simplify(s - h) == 0 for h in holes) or undefined_at(raws or [lhs, rhs], x, s)]
        if bad:  # a candidate where the equation as typed has no value (a cancelled denominator, log 0) is not a solution
            steps.append(S(", ".join(f"{x} = {show(s)}" for s in bad) + (" is" if len(bad) == 1 else " are")
                           + " not in the domain of the original equation, so " + ("it is" if len(bad) == 1 else "they are") + " excluded", r",\ ".join(rf"{L(x)} \ne {L(s)}" for s in bad)))
            sols = [s for s in sols if not any(s is b for b in bad)]
        if not sols:
            return done(r"\text{no solution}", "No solution")
        if (lhs - rhs).has(sp.sin, sp.cos, sp.tan, sp.cot, sp.sec, sp.csc):
            steps.append(S("Trigonometric equations repeat: these are the solutions SymPy lists for one period"))
        return done(r",\ ".join(rf"{L(x)} = {q(s)[0]}" for s in sols), ", ".join(f"{x} = {q(s)[1]}" for s in sols))

    if action in VECTOR:
        vs = coord_symbols(coords)
        names = {v.name for v in vs or sp.symbols("x y z")}  # coordinates are never substituted by user variables
        ctx = context(dict(req, vars=[v for v in req.get("vars") or [] if v.get("name") not in names]))
        e = ctx.expr(text, keep=names)  # the coordinates stay variables
        return done(vector_steps(action, e, vs, steps))
    prefer = {"laplace": ("t", "x"), "ilaplace": ("s",), "fourier": ("x", "t"), "ztransform": ("n", "k")}.get(action, ("x", "t", "s", "n", "z", "y"))
    keep = working_names(ctx, [text], var, prefer=prefer) if action in WORKING else set()
    e = ctx.expr(text, keep=keep)
    var = var or next(iter(keep), None)
    if action in GRAPH_TRANSFORMS:
        M = as_matrix(e)
        out["_graph"] = {"input": M}
        return done(graph_transform(action, M, req, ctx, steps, out["_graph"]))
    if action in MATRIX_ACTIONS:
        M = as_matrix(e)
        out["_graph"] = {"input": M, "rule": "transpose" if action == "transpose" else None}
        if action == "det":
            if not M.is_square:
                raise CalcError("Only square matrices have a determinant")
            return done(det_steps(M, steps))
        if action == "inverse":
            if not M.is_square:
                raise CalcError("Only square matrices have an inverse")
            d = det_steps(M, steps)
            if d == 0:
                raise CalcError("The matrix is singular (determinant 0), so it has no inverse")
            if M.rows == 2:
                a, b, c, dd = M
                steps.append(S("2×2 inverse: (1/det)·[[d, −b], [−c, a]]", rf"\frac{{1}}{{{L(d)}}} {L(sp.Matrix([[dd, -b], [-c, a]]))}"))
                return done(M.inv())
            R = rref_steps(M.row_join(sp.eye(M.rows)), steps)
            steps.append(S("The right half is the inverse"))
            return done(R[:, M.cols:])
        if action == "transpose":
            steps.append(S("Swap rows and columns"))
            return done(M.T)
        if action == "rank":
            rref_steps(M, steps)
            r = M.rank()
            steps.append(S(f"Count the non-zero rows: rank = {r}"))
            return done(sp.Integer(r))
        if action == "rref":
            return done(rref_steps(M, steps))
        if not M.is_square:
            raise CalcError("Only square matrices have eigenvalues")
        lam = sp.Symbol("λ")
        cp = (M - lam * sp.eye(M.rows)).det()
        steps.append(S("Characteristic polynomial det(A − λI)", rf"{L(sp.factor(cp))} = 0"))
        vals = solve_steps(cp, sp.Integer(0), lam, steps, depth=1)
        parts = []
        for val, mult, vecs in M.eigenvects():
            vs = ", ".join(L(sp.simplify(v) if sp.count_ops(v) < 200 else v) for v in vecs)  # (quartic roots: simplify never returns)
            steps.append(S(f"Eigenvectors for λ = {show(val)}: solve (A − λI)v = 0", vs))
            parts.append(rf"\lambda = {L(val)}: {vs}")
        return done(r" \\ ".join(parts), "; ".join(f"λ = {show(v)}" for v in vals))

    x = pick_var([e], var)
    if action in ("derivative", "integral", "limit", "series"):
        (e,), x = real_var([e], x)
    if action == "simplify":
        r = sp.simplify(e) if not isinstance(e, sp.MatrixBase) else e.applyfunc(sp.simplify)
        steps.append(S("Simplify", rf"{L(e)} = {L(r)}"))
        return done(r)
    if action == "expand":
        r = sp.expand(e)
        steps.append(S("Multiply out every product and power", rf"{L(e)} = {L(r)}"))
        return done(r)
    if action == "factor":
        r = sp.factor(e)
        steps.append(S("Factor over the rationals", rf"{L(e)} = {L(r)}"))
        return done(r)
    if action == "apart":
        r = sp.apart(sp.together(e), x)
        steps.append(S("Factor the denominator", L(sp.factor(sp.fraction(sp.together(e))[1]))))
        steps.append(S("Split into partial fractions", rf"{L(e)} = {L(r)}"))
        return done(r)
    if action == "derivative":
        raw = derivative_steps(e, x, steps)
        r = raw.doit() if raw.has(sp.sign) else sp.simplify(raw)  # simplify turns sign(x) into a piecewise with Eq(x, 0)
        if sp.simplify(raw - r) == 0 and raw != r:
            steps.append(S("Simplify", rf"{L(raw)} = {L(r)}"))
        return done(r)
    if action == "integral":
        F = integral_steps(e, x, steps)
        a, b = req.get("a"), req.get("b")
        if a not in (None, "") and b not in (None, ""):
            A, B = ctx.expr(str(a)), ctx.expr(str(b))
            try:  # F(b) − F(a) is only right when f has no pole between the limits (∫ 1/x² over [−1, 1] gave −2)
                poles = A.is_real and B.is_real and sp.singularities(e, x, sp.Interval(sp.Min(A, B), sp.Max(A, B)))
            except (NotImplementedError, ValueError, TypeError):
                poles = None
            if not isinstance(poles, sp.FiniteSet):  # none, or a set SymPy can't list (a ConditionSet): the plain route
                poles = None
            val = sp.simplify(F.subs(x, B) - F.subs(x, A)) if F.is_finite is not False and not poles else sp.integrate(e, (x, A, B))
            if val.has(sp.nan) or val.has(sp.zoo):
                val = sp.integrate(e, (x, A, B))
            if poles and (val.has(sp.nan, sp.zoo, sp.I) or isinstance(val, sp.Integral)):
                raise CalcError(f"This integral doesn't converge: the function has a pole at {x} = {show(sorted(poles, key=sp.default_sort_key)[0])}")
            if poles and val in (sp.oo, -sp.oo):
                steps.append(S(f"The function has a pole between the limits (at {x} = {show(sorted(poles, key=sp.default_sort_key)[0])}): the integral diverges"))
                return done(val)
            steps.append(S("Evaluate between the limits: F(b) − F(a)", rf"\left[{L(F)}\right]_{{{L(A)}}}^{{{L(B)}}} = {L(val)}"))
            return done(val)
        lx, tx = q(F)
        return done(rf"{lx} + C", tx + " + C")
    if action == "limit":
        a = ctx.expr(str(req.get("point", "0")))
        d = {"+": "+", "-": "-"}.get(req.get("dir"), "+-")
        v = e.subs(x, a)
        if v.is_finite and not v.has(sp.nan, sp.zoo) and a.is_finite:
            steps.append(S("The function is continuous here: substitute directly", rf"{L(e)}\Big|_{{{L(x)} = {L(a)}}} = {L(sp.simplify(v))}"))
        else:
            num, den = sp.fraction(sp.together(e))
            f = e
            for _ in range(3):
                n0, d0 = sp.limit(num, x, a), sp.limit(den, x, a)
                if (n0 == 0 and d0 == 0) or (abs(n0) == sp.oo and abs(d0) == sp.oo):
                    form = "0/0" if n0 == 0 else "∞/∞"
                    num, den = sp.diff(num, x), sp.diff(den, x)
                    steps.append(S(f"Indeterminate form {form}: L'Hôpital's rule (differentiate top and bottom)",
                                   rf"\lim_{{{L(x)} \to {L(a)}}} \frac{{{L(num)}}}{{{L(den)}}}"))
                else:
                    break
        r = sp.limit(e, x, a, dir=d) if d != "+-" or a.is_infinite else two_sided_limit(e, x, a)  # (SymPy's default: right only)
        if r.has(sp.zoo, sp.nan):
            raise CalcError("The limit doesn't exist")
        return done(r)
    if action == "series":
        a = ctx.expr(str(req.get("point", "0")))
        n = int(req.get("order", 6))
        if not 1 <= n <= 20:
            raise CalcError("Order must be 1 to 20")
        rows = []
        for k in range(n):
            dk = sp.diff(e, x, k).subs(x, a)
            rows.append(rf"f^{{({k})}}({L(a)}) = {L(sp.simplify(dk))}")
        steps.append(S("Taylor series: Σ f⁽ᵏ⁾(a)/k! · (x − a)ᵏ — derivatives at the point", r" \\ ".join(rows)))
        r = sp.series(e, x, a, n).removeO()
        return done(rf"{L(r)} + O\left(({L(x - a)})^{{{n}}}\right)" if a != 0 else rf"{L(r)} + O\left({L(x)}^{{{n}}}\right)", show(r))
    if action in ("laplace", "ilaplace", "fourier", "ztransform"):
        if action == "laplace":
            t = pick_var([e], var, prefer=("t", "x"))
            s = sp.Symbol("s")
            steps.append(S("Definition", rf"\mathcal{{L}}\{{f\}}(s) = \int_0^\infty f({L(t)}) e^{{-s{L(t)}}} d{L(t)}"))
            r = sp.laplace_transform(e, t, s, noconds=True)
        elif action == "ilaplace":
            s = pick_var([e], var, prefer=("s",))
            t = sp.Symbol("t", positive=True)
            steps.append(S("Partial fractions first, then table inverses", L(sp.apart(e, s)) if e.is_rational_function(s) else None))
            r = sp.inverse_laplace_transform(e, s, t)
        elif action == "fourier":
            x = pick_var([e], var, prefer=("x", "t"))
            k = sp.Symbol("k")
            steps.append(S("Definition (SymPy convention)", rf"\hat f(k) = \int_{{-\infty}}^{{\infty}} f({L(x)}) e^{{-2\pi i k {L(x)}}} d{L(x)}"))
            r = sp.fourier_transform(e, x, k)
        else:
            n = pick_var([e], var, prefer=("n", "k"))
            z = sp.Symbol("z")
            steps.append(S("Definition", rf"Z\{{f\}}(z) = \sum_{{{L(n)}=0}}^{{\infty}} f({L(n)}) z^{{-{L(n)}}}"))
            r = sp.simplify(sp.summation(e * z ** (-n), (n, 0, sp.oo)))
            if isinstance(r, sp.Piecewise):
                r = r.args[0][0]  # convergent branch (|z| large enough)
        if r.has(sp.LaplaceTransform, sp.InverseLaplaceTransform, sp.FourierTransform, sp.Sum):
            raise CalcError("No closed form found for this transform")
        steps.append(S("Result", L(r)))
        return done(r)
    raise CalcError("Unknown action")


def audit_checks():
    """2026-11-09 audit: saved variables vs the working variable, poles, identities, chained inequalities, eigen."""
    from calc_helper import handle
    xs = [{"name": "x", "value": "5"}, {"name": "a", "value": "3"}]
    t = lambda action, expr, **kw: (lambda h: h["result"]["result_text"] if h["ok"] else h["error"])(handle(dict(op="symbolic", action=action, expr=expr, **kw)))
    assert t("solve", "x^2 = 4", vars=xs) == "x = 2, x = -2" and t("derivative", "x^2", vars=xs) == "2*x"
    assert t("integral", "a x^2", vars=xs) == "x^3 + C" and t("solve", "a k = 6", vars=xs) == "k = 2"
    assert t("solve", "a x > 6", vars=[{"name": "x", "value": "5"}]) == "a > 6/5" and t("solve", "k^2 = 16", vars=[{"name": "k", "value": "4"}]) == "k = 4, k = -4"
    ys = [{"name": "y", "value": "x^2"}]
    assert t("derivative", "y", vars=ys) == "2*x" and t("solve", "y = 4", vars=ys) == "x = 2, x = -2"
    assert t("solve", "a + b = 3, a - b = 1", vars=[{"name": "a", "value": "7"}]) == "a = 2, b = 1"
    assert t("ilaplace", "x/(s + 1)") == "x*exp(-t)" and t("laplace", "x t") == "x/s^2" and t("ztransform", "x^n") == "-z/(x - z)"
    assert t("solve", "x + y = 3, x - y = 1", vars=xs) == "x = 2, y = 1" and t("simplify", "x^2 + x", vars=xs) == "30"
    assert t("integral", "1/x^2", a="-1", b="1") == "inf" and t("integral", "1/x^2", a="1", b="2") == "1/2"
    assert t("integral", "1/x", a="-1", b="1").startswith("This integral doesn't converge")
    assert t("solve", "2x = 2x") == "True for every x" and t("solve", "0 < x < 5") == "0 < x < 5"
    assert t("limit", "1/x", point="0") .startswith("The limit doesn't exist") and t("eigen", "[[1,2,3],[4,5,6]]") == "Only square matrices have eigenvalues"
    assert "λ" in t("eigen", "[[1,2,3,4],[2,3,4,5],[3,4,5,7],[4,5,7,9]]")


def review_checks():
    """2026-12-02 review: findings 06 (identities and candidates keep the domain of the equation as typed) and 07
    (the numeric ODE solver rejects duplicate, conflicting, unknown and unreadable input before SciPy runs)."""
    from calc_helper import handle
    h = lambda action, expr, **kw: handle(dict(op="symbolic", action=action, expr=expr, **kw))
    t = lambda *a, **kw: (lambda o: o["result"]["result_text"] if o["ok"] else o["error"])(h(*a, **kw))
    steps = lambda *a, **kw: " | ".join(s["text"] for s in h(*a, **kw)["result"]["steps"])
    # 06: x/x is 1 only where x ≠ 0 (SymPy cancels it while parsing; the sides are re-read unevaluated)
    assert t("solve", "x/x = 1") == "True for every x except x = 0", t("solve", "x/x = 1")
    assert t("solve", "(x^2 - 1)/(x - 1) = x + 1") == "True for every x except x = 1"
    assert t("solve", "x/(x(x - 2)) = 1/(x - 2)") == "True for every x except x = 0, x = 2"
    assert "every value" not in steps("solve", "x/x = 1") and "x = 0 makes a denominator" in steps("solve", "x/x = 1")
    assert t("solve", "2x = 2x") == "True for every x" and "every value" in steps("solve", "2x = 2x")
    assert t("solve", "x + y = y + x") == "True for every x"
    assert t("solve", "sin(x)/sin(x) = 1") == "True for every x where both sides are defined"  # zeros at every kπ
    assert t("solve", "log(x) = log(x)") == "True for every x where both sides are defined"
    nos = h("solve", "(x^2 - 1)/(x - 1) = 2")["result"]  # the only candidate, x = 1, is the excluded point
    assert nos["result_text"] == "No solution" and any("x = 1" in s["text"] and "excluded" in s["text"] for s in nos["steps"])
    assert t("solve", "x^2/x = 0") == "No solution"  # cancelled to x = 0 by SymPy, but 0/0 isn't 0
    assert t("solve", "x^2/x = 2") == "x = 2" and t("solve", "1/x = 2") == "x = 1/2" and t("solve", "x^2 = 4") == "x = 2, x = -2"
    assert t("solve", "a/a = 1", var="a") == "True for every a except a = 0"
    # 07: each of these used to give an answer that ignored part of the input
    num = lambda expr, ics: t("odenum", expr, ics=ics, t0=0, t1=1)
    assert num("y' = 1, y' = 2", "y(0) = 0") == "Give one equation per function: y has 'y' = 1' and 'y' = 2'"
    assert num("y' = 1", "y(0) = 1, y(0) = 2") == "Two different initial values for y: 'y(0) = 1' and 'y(0) = 2'"
    assert num("y' = 1", "y(0) = 0, broken") == "Initial conditions look like y(0) = 1, y'(0) = 0 (got 'broken')"
    assert num("y' = 1", "y(0) = 0, z(0) = 100") == "There is no equation for z (got 'z(0) = 100')"
    assert num("y' = 1", "y(0) = 0, y'(0) = 3").startswith("y has an order-1 equation") and "'y'(0) = 3'" in num("y' = 1", "y(0) = 0, y'(0) = 3")
    assert num("y' = 1", "y(0) = i") == "The initial value must be a real number (got 'y(0) = i')"
    assert num("y' = k y", "y(0) = 1").startswith("'k' in 'y' = k y' has no value")
    assert num("y' = 1, y' = 1", "y(0) = 0, y(0) = 0") == "y(1) ≈ 1"  # the same equation or value twice is no conflict
    assert t("odenum", "y' = 1, y(0) = 0, broken", t0=0, t1=1).endswith("(got 'broken')")  # inline junk too
    assert t("ode", "y' = y", ics="y(0) = 1, y(0) = 2") == "Two different initial values for y(0): 'y(0) = 1' and 'y(0) = 2'"
    o = h("odenum", "y'' = -y", ics="y(0) = 0, y'(0) = 1", t0=0, t1=1)["result"]  # y = sin t: an independent endpoint
    assert abs(o["plot"]["series"][0]["y"][-1] - np.sin(1.0)) < 1e-6 and o["result_text"] == "y(1) ≈ 0.841471"


def selftest():
    audit_checks()
    review_checks()

    def r(**kw):
        return op_symbolic(kw)
    assert r(action="solve", expr="2x + 3 = 7")["result_text"] == "x = 2"
    q = r(action="solve", expr="x^2 - 5x + 6 = 0")
    assert q["result_text"] == "x = 3, x = 2" and any("Discriminant" in s["text"] for s in q["steps"])
    c = r(action="solve", expr="x^3 - 6x^2 + 11x - 6 = 0")
    assert sorted(c["result_text"].split(", ")) == ["x = 1", "x = 2", "x = 3"] and any(s["text"] == "Factor" for s in c["steps"])
    assert r(action="solve", expr="x^2 + 1 = 0")["result_text"] == "x = i, x = -i"
    assert r(action="solve", expr="1/x = 2")["result_text"] == "x = 1/2"
    assert r(action="solve", expr="x + y = 3, x - y = 1")["result_text"] == "x = 2, y = 1"
    sysr = r(action="solve", expr="x + y = 3, x - y = 1")
    assert any(s["text"].startswith("R2 ←") for s in sysr["steps"])
    assert r(action="solve", expr="x + y = 1, x + y = 2")["result_text"] == "No solution"
    ineq = r(action="solve", expr="x^2 - 4 < 0")
    assert ineq["result_text"] == "-2 < x < 2" and any("Critical" in s["text"] for s in ineq["steps"])
    assert r(action="solve", expr="x^2 >= 1")["result_text"] == "x ≤ -1 or x ≥ 1"
    assert r(action="solve", expr="x^2 + 1 > 0")["result_text"] == "all real x"
    assert r(action="auto", expr="2x = 4")["action"] == "solve"
    d = r(action="derivative", expr="x^2 sin(x)")
    assert d["result_text"] == "x*(x*cos(x) + 2*sin(x))" and any("Product rule" in s["text"] for s in d["steps"])
    assert any("Chain rule" in s["text"] for s in r(action="derivative", expr="sin(x^2)")["steps"])
    assert any("Quotient rule" in s["text"] for s in r(action="derivative", expr="x/(x+1)")["steps"])
    i = r(action="integral", expr="x e^x")
    assert i["result_text"] == "x*exp(x) - exp(x) + C" and any("by parts" in s["text"] for s in i["steps"])
    assert r(action="integral", expr="x^2", a="0", b="3")["result_text"] == "9"
    assert any(s["text"].startswith("Substitute u") for s in r(action="integral", expr="2x cos(x^2)")["steps"])
    lim = r(action="limit", expr="sin(x)/x", point="0")
    assert lim["result_text"] == "1" and any("L'Hôpital" in s["text"] for s in lim["steps"])
    assert r(action="limit", expr="(1 + 1/n)^n", var="n", point="inf")["result_text"] == "e"
    assert r(action="series", expr="e^x", order=4)["result_text"] == "x^3/6 + x^2/2 + x + 1"
    assert r(action="factor", expr="x^2 - 1")["result_text"] == "(x - 1)*(x + 1)"
    assert r(action="expand", expr="(x+1)^2")["result_text"] == "x^2 + 2*x + 1"
    assert r(action="apart", expr="1/(x^2 - 1)")["result_text"] == "-1/(2*(x + 1)) + 1/(2*(x - 1))"
    assert r(action="laplace", expr="e^(-2t)")["result_text"] == "1/(s + 2)"
    assert r(action="ilaplace", expr="1/(s^2 + 1)")["result_text"] == "sin(t)"
    assert r(action="ztransform", expr="1")["result_text"] == "z/(z - 1)"
    assert r(action="det", expr="[[1,2],[3,4]]")["result_text"] == "-2"
    assert r(action="det", expr="[[2,0,1],[1,3,2],[1,1,1]]")["result_text"] == str(sp.Matrix([[2, 0, 1], [1, 3, 2], [1, 1, 1]]).det())
    assert r(action="inverse", expr="[[1,2],[3,4]]")["result_text"] == "[[-2, 1], [3/2, -1/2]]"
    assert r(action="inverse", expr="[[2,0,0],[0,4,0],[0,0,5]]")["result_text"] == "[[1/2, 0, 0], [0, 1/4, 0], [0, 0, 1/5]]"
    assert r(action="rref", expr="[[1,2,3],[4,5,6]]")["result_text"] == "[[1, 0, -1], [0, 1, 2]]"
    assert r(action="rank", expr="[[1,2],[2,4]]")["result_text"] == "1"
    ev = r(action="eigen", expr="[[2,0],[0,3]]")
    assert set(ev["result_text"].split("; ")) == {"λ = 2", "λ = 3"}
    o = r(action="ode", expr="y'' + y = 0", ics="y(0) = 0, y'(0) = 1")
    assert o["result_text"] == "sin(x)" and any("Characteristic" in s["text"] for s in o["steps"])
    assert r(action="ode", expr="y' = y")["result_text"] == "C1*exp(x)"
    assert r(action="auto", expr="y' = 2y")["action"] == "ode"
    # Units are factors (2026-10-15): solve, calculus and systems carry them; s (second) is never the variable
    assert r(action="solve", expr="5 V = I*4.7 kΩ")["result_text"] == "I = (50/47) mA"
    assert r(action="solve", expr="5 V = I*4.7 kΩ to µA")["result_text"] == "I = (50000/47) µA"
    assert r(action="derivative", expr="5 m/s * t", var="t")["result_text"] == "5 m/s"
    assert r(action="integral", expr="2 A", var="t")["result_text"] == "(2*t) A + C"
    assert r(action="simplify", expr="2 kg + 500 g")["result_text"] == "(5/2) kg"
    assert r(action="solve", expr="x + y = 3 m, x - y = 1 m")["result_text"] == "x = 2 m, y = 1 m"
    assert r(action="solve", expr="s^2 = 4")["result_text"] in ("s = 2, s = -2", "s = -2, s = 2")  # a plain s is a variable
    try:
        r(action="simplify", expr="2 m + 3 s")
        raise AssertionError("mismatched units accepted")
    except CalcError as e:
        assert str(e) == "Can't add a length (m) and a time (s)", str(e)
    # Initial conditions typed after the equation (user report: "y + y' = 4, y(0) = 2" said "write the derivative with primes")
    assert r(action="auto", expr="y + y' = 4, y(0) = 2")["result_text"] == "4 - 2*exp(-x)"
    assert r(action="ode", expr="y'' + y = 0, y(0) = 0", ics="y'(0) = 1")["result_text"] == "sin(x)"   # inline + box
    assert split_inline_ics("y(x) = y'(x) + 1") == ("y(x) = y'(x) + 1", "")                         # at the variable: an equation
    late = r(action="odenum", expr="y' = -y, y(1) = 1", t1=2)                                           # starts at the condition's point
    assert late["result_text"] == "y(2) ≈ 0.367879", late["result_text"]
    try:
        r(action="odenum", expr="y' = -y, y(1) = 1", t0=0, t1=2)
        raise AssertionError("mismatched start accepted")
    except CalcError as e:
        assert str(e) == "The initial conditions are at 1, but From t = 0", str(e)
    n = r(action="odenum", expr="y'' = -y", ics="y(0) = 1, y'(0) = 0", t0=0, t1=3.14159265)
    assert abs(n["plot"]["series"][0]["y"][-1] + 1) < 1e-5
    nsys = r(action="odenum", expr="x' = y, y' = -x", ics="x(0) = 0, y(0) = 1", t0=0, t1=1)
    assert [s["name"] for s in nsys["plot"]["series"]] == ["x", "y"] and abs(nsys["plot"]["series"][0]["y"][-1] - np.sin(1)) < 1e-6
    for bad, msg in [("[[1,2],[2,4]]", "singular"), ("x", "Enter a matrix")]:
        try:
            r(action="inverse", expr=bad)
            raise AssertionError("expected error")
        except CalcError as e:
            assert msg in str(e)
    # Vector calculus: ∇f, ∇·F, ∇×F, ∇²f with steps; "div(F)" typed in full picks the action; x, y, z stay coordinates
    vv = [{"name": "F", "value": "[x^2 y, y z, x z]"}, {"name": "x", "value": "2"}]
    dv = r(action="div", expr="[x^2 y, y z, x z]")
    assert dv["result_text"] == "2*x*y + x + z" and dv["title"] == "Divergence ∇·F" and len(dv["steps"]) == 5
    cu = r(action="auto", expr="curl(F)", vars=vv)
    assert cu["action"] == "curl" and cu["result_text"] == "[[-y], [-z], [-x^2]]" and r"\nabla\times" in cu["steps"][0]["latex"]
    assert r(action="auto", expr="div(F)", vars=vv)["result_text"] == "2*x*y + x + z"    # variable x = 2 sits out
    assert r(action="grad", expr="x^2 y z")["result_text"] == "[[2*x*y*z], [x^2*z], [x^2*y]]"
    assert r(action="laplacian", expr="x^2 + y^2")["result_text"] == "4"
    assert r(action="div", expr="[u^2, u v]", coords="u, v")["result_text"] == "3*u"
    assert r(action="auto", expr="div([u^2, u v], [u, v])")["result_text"] == "3*u"
    assert r(action="auto", expr="div(F) + 1", vars=vv)["action"] == "simplify"          # not a single call: simplify
    assert r(action="grad", expr="5 V * x / (2 m)")["result_text"] == "[[(5/2) V/m], [0]]"  # units per entry
    for kw, msg in [(dict(action="curl", expr="[1, 2]"), "curl needs a 3-component vector, like [P, Q, R]"),
                    (dict(action="grad", expr="[1, 2, 3]"), "grad needs a scalar function (div and curl take a vector)"),
                    (dict(action="div", expr="[x, y]", coords="x, 2"), "Variables: names separated by commas, like x, y, z")]:
        try:
            r(**kw)
            raise AssertionError(kw)
        except CalcError as e:
            assert str(e) == msg, (kw, str(e))
    # |x| and piecewise: x is real for calculus/solving (SymPy's complex x gave re/im and unevaluated integrals)
    assert r(action="derivative", expr="abs(x)")["result_text"] == "sign(x)"
    assert r(action="derivative", expr="abs(x^2 - 1)")["result_text"] == "2*x*sign(x^2 - 1)"
    assert r(action="integral", expr="abs(x)", a="-1", b="2")["result_text"] == "5/2"
    assert r(action="solve", expr="abs(x) = 3")["result_text"] == "x = -3, x = 3"
    assert r(action="solve", expr="piecewise(-x, x < 0, x^2, x >= 0) = 4")["result_text"] == "x = -4, x = 2"   # = inside >= ignored
    assert r(action="auto", expr="piecewise(-x, x < 0, x^2, x >= 0) = 4")["action"] == "solve"
    assert r(action="solve", expr="abs(x - 1) < 2")["result_text"] == "-1 < x < 3"
    assert r(action="solve", expr="x^2 + 1 = 0")["result_text"] == "x = i, x = -i"                    # complex roots kept
    assert r(action="derivative", expr="piecewise(-x, x < 0, x^2, x >= 0)")["result_text"] == "piecewise(-1, x < 0, 2*x)"
    try:
        r(action="limit", expr="abs(x)/x", point="0")
        raise AssertionError("two-sided limit of |x|/x")
    except CalcError as e:
        assert str(e) == "The limit doesn't exist: from the left -1, from the right 1"
    assert r(action="limit", expr="abs(x)/x", point="0", dir="-")["result_text"] == "-1"
    # A coefficient before a prime (user report 2026-10-18: "3y' + 4.5y + 20 = 43" said "write the derivative with primes")
    u = r(action="ode", expr="3y' + 4.5y + 20 = 43", ics="y(0) = 4")
    assert sp.simplify(sp.sympify(u["result_text"]) - (sp.Rational(46, 9) - sp.Rational(10, 9) * sp.exp(-3 * sp.Symbol("x") / 2))) == 0, u["result_text"]
    assert r(action="auto", expr="3y' + 4.5y + 20 = 43, y(0) = 4")["action"] == "ode"
    damped = r(action="odenum", expr="y'' = -2y' - y", ics="y(0) = 1, y'(0) = 0", t0=0, t1=1)
    assert abs(damped["plot"]["series"][0]["y"][-1] - 2 * np.exp(-1)) < 1e-5   # (1 + t)e^(-t)
    # Graph button: the problem and/or result as Graphing rows (graph_rows), or a hint why not
    g = lambda **kw: r(**kw)["graph"]
    assert g(action="derivative", expr="x^2 sin(x)") == {"rows": ["x^2 sin(x)", "x*(x*cos(x) + 2*sin(x))"], "dim": "2d",
                                                        "hint": "Sends x^2 sin(x) and x*(x*cos(x) + 2*sin(x))"}
    sv = g(action="solve", expr="2x + 3 = 7")
    assert sv["rows"] == ["y = 2x + 3", "y = 7"] and sv["hint"].endswith("the solutions are where they cross"), sv
    assert g(action="solve", expr="x + y = 3, x - y = 1")["rows"] == ["x + y = 3", "x - y = 1"]
    assert g(action="solve", expr="x^2 + y^2 = 4", var="x")["rows"] == ["x^2 + y^2 = 4"]          # x and y: the equation itself
    assert g(action="simplify", expr="x^2 + y^2")["dim"] == "3d"
    assert g(action="simplify", expr="a x^2 + b")["rows"] == ["a x^2 + b"]                       # same as the result: one row
    od = g(action="ode", expr="y'' + y = sin(t)")
    assert od["rows"] == ["C_2*sin(t) + (C_1 - t/2)*cos(t)"] and od["hint"].endswith("C_1, C_2 become sliders"), od
    assert g(action="laplace", expr="e^(-2t)")["rows"] == ["e^(-2t)"]                            # F(s) isn't drawable
    assert g(action="det", expr="[[1,2],[3,4]]") == {"rows": [], "hint": "A matrix or vector can't be graphed: graph a function of x, of x and y (3D), or of t"}
    assert g(action="simplify", expr="2 kg + 500 g")["hint"].startswith("Graph needs a variable")
    # Adjacency-matrix graphs (2026-10-18): matrix-group actions carry views of the result (and of the input)
    C = "[[0,1,0,0],[0,0,1,0],[0,0,0,1],[1,0,1,0]]"   # 1→2, 2→3, 3→4, 4→1, 4→3
    a2 = r(action="power", expr=C, k="2")
    assert a2["result_text"] == "[[0, 0, 1, 0], [0, 0, 0, 1], [1, 0, 1, 0], [0, 1, 0, 1]]"
    assert a2["matrix"]["n"] == 4 and a2["matrix"]["symmetric"] and not a2["input"]["symmetric"] and [f["label"] for f in a2["matrix"]["factors"]] == ["A", "A"]
    assert a2["input"]["text"][3] == ["1", "0", "1", "0"]
    a3 = r(action="power", expr=C, k="3")
    assert a3["matrix"]["text"][3][2] == "2" and [f["label"] for f in a3["matrix"]["factors"]] == ["A²", "A"]
    gv = r(action="graphview", expr="[[0,1,0],[1,0,1],[0,1,0]]")
    assert gv["result_text"] == "[[0, 1, 0], [1, 0, 1], [0, 1, 0]]" and gv["matrix"]["symmetric"] and "input" not in gv
    assert gv["matrix"]["degrees"] == ["1", "2", "1"]
    assert r(action="glaplacian", expr="[[0,1,0],[1,0,1],[0,1,0]]")["matrix"]["rule"] == "glaplacian"
    assert r(action="tmul", expr="[[0,1],[1,0]]", T="[[1,1],[0,1]]")["result_text"] == "[[1, 1], [1, 0]]"
    ts = r(action="tsim", expr="[[0,1],[1,0]]", T="[[1,1],[0,1]]")
    assert ts["result_text"] == "[[1, 0], [1, -1]]" and [f["label"] for f in ts["matrix"]["factors"]] == ["T·A", "T⁻¹"]
    blocks = r(action="graphview", expr="[[0,0,1,0],[0,0,0,1],[1,0,0,0],[0,1,0,0]]")["matrix"]["orders"]["clusters"]
    assert abs(blocks.index(0) - blocks.index(2)) == 1 and abs(blocks.index(1) - blocks.index(3)) == 1, blocks
    assert r(action="graphview", expr="[[0, θ], [1, 0]]")["graph_note"] == "The graph needs numbers: θ has no value"
    assert r(action="graphview", expr=str([[0] * 17] * 17))["graph_note"] == "Graphs go up to 16 × 16"
    assert r(action="graphview", expr="[[0, 2 m], [1 m, 0]]")["graph_note"] == "The graph needs plain numbers (no units)"
    assert "matrix" not in r(action="simplify", expr="[[0,1],[1,0]]")                     # only matrix-group actions
    huge = r(action="transpose", expr="[[10^400, 0], [0, 1]]")                            # final review: was "Unencodable result"
    assert huge["result_text"] == "[[" + "1" + "0" * 400 + ", 0], [0, 1]]" and huge["graph_note"] == "The graph needs numbers that fit in 64 bits", huge.get("graph_note")
    dv4 = r(action="graphview", expr="dft(4)")["matrix"]
    assert dv4["im"][1][1] == -1.0 and dv4["text"][1][1] == "-i"                          # complex: numbers kept
    for kw, msg in [(dict(action="tsim", expr="[[0,1],[1,0]]", T="[[1,1],[1,1]]"), "The matrix is singular (determinant 0), so it has no inverse"),
                    (dict(action="power", expr=C, k="0"), "k must be a whole number from 1 to 20"),
                    (dict(action="tmul", expr=C, T="[[1,0],[0,1]]"), "T must be a square matrix the same size as A")]:
        try:
            r(**kw)
            raise AssertionError(kw)
        except CalcError as e:
            assert str(e) == msg, (kw, str(e))
    print("symbolic selftest ok")
