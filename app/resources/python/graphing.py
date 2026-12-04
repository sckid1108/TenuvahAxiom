"""Graph op: classify each expression row, sample it for Plotly, find points of interest.

Row syntax (Desmos-like):
  y = f(x) | f(x)            function            x = g(y)           function of y
  r = f(θ)                   polar               (x(t), y(t))       parametric   (a, b) point
  z = f(x, y)                surface (3D)        (x(t), y(t), z(t)) 3D curve
  w = f(z)                   complex (domain colouring)
  F(x, y) = G(x, y)          implicit curve
The coordinate system (request `coords`) decides how a bare expression and r = / z = read:
  rect     f(x) -> y = f(x); f(x, y) -> z = f(x, y) (3D)
  polar    f(θ) -> r = f(θ)              complex  f(z) -> domain colouring
  cyl      f(r, θ) and z = f(r, θ) -> height over the polar plane; r = f(θ, z) -> radius around the z-axis
  sph      f(θ, φ) and r = f(θ, φ) -> ISO/physics angles: θ polar from +z, φ azimuth
Angles (θ, φ) are sampled in the angle unit (as trig in the row expects) and converted to radians to place points.
Unknown letters become sliders: reported in `params`, sampled with the value given in `sliders`
(default 1, optionally with a unit). User variables substitute as everywhere else.
Units: each axis has a unit (Graph settings, or inferred from the first row with units). Input variables
(x or t of y = f(x), …) carry their axis' unit and outputs are converted to theirs, so rows sample as plain
numbers in axis units; a row whose unit doesn't fit an axis is a row error. Rows without units are plain numbers.
"""
import base64
import struct
import time
import zlib

import numpy as np
import sympy as sp

import quantity
from mathparse import ANGLE, CalcError, context, names_of

X, Y, T, R, Z, TH, PH = (sp.Symbol(n) for n in ("x", "y", "t", "r", "z", "θ", "φ"))
GRAPH_SYMBOLS = {"x", "y", "t", "r", "z", "w", "θ"}  # φ joins them in spherical coordinates (else it may be a slider)
COORDS = ("rect", "polar", "complex", "cyl", "sph")
N_2D, N_PARAM, N_IMPLICIT, N_SURFACE, N_COMPLEX = 800, 1000, 160, 60, 300
MAX_POI = 40
WITH_Z = ("param3", "implicit", "surface", "cylz", "cylr", "sph")  # rows sampled with z (the rest: x, y; complex: an image)


def split_top(s, sep=","):
    """Split at top-level separators (outside brackets)."""
    parts, depth, cur = [], 0, ""
    for c in s:
        depth += c in "([{"
        depth -= c in ")]}"
        if c == sep and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += c
    return parts + [cur]


def classify(text):
    """-> (kind, pieces) without parsing the math."""
    s = text.strip()
    if s.startswith("(") and s.endswith(")") and depth_ok(s[1:-1]):
        parts = [p.strip() for p in split_top(s[1:-1])]
        if len(parts) in (2, 3) and all(parts):
            return ("tuple", parts)
    sides = split_top(s, "=")
    if len(sides) == 2:
        lhs, rhs = sides[0].strip(), sides[1].strip()
        if lhs in ("y", "x", "r", "z", "w") and rhs:
            return ({"y": "function", "x": "xofy", "r": "polar", "z": "surface", "w": "complex"}[lhs], [rhs])
        if rhs in ("y", "x", "r", "z") and lhs:  # "f(x) = y" written the other way round
            return ({"y": "function", "x": "xofy", "r": "polar", "z": "surface"}[rhs], [lhs])
        if lhs and rhs:
            return ("implicit", [f"({lhs}) - ({rhs})"])
    if len(sides) > 2:
        raise CalcError("Use one = per row")
    return ("bare", [s])


def depth_ok(s):
    """Brackets ( ) and [ ] never close more than they opened, and all close."""
    d = 0
    for c in s:
        d += c in "(["
        d -= c in ")]"
        if d < 0:
            return False
    return d == 0


class Row:
    def __init__(self, ctx, text, sliders, coords="rect"):
        """sliders: {name: value (sympy, may carry a unit)}; slider names stay unsubstituted so they report as params."""
        self.kind, pieces = classify(text)
        symbols = GRAPH_SYMBOLS | ({"φ"} if coords == "sph" else set())
        self.exprs = [ctx.expr(p, keep=symbols | sliders.keys()) for p in pieces]
        names = set().union(*(names_of(e) for e in self.exprs))
        if self.kind == "bare":  # decide by the variables used, then by the coordinate system
            self.kind = ("surface" if {"x", "y"} <= names else "function" if "x" in names
                         else "polar" if coords == "polar" else "cylz" if coords == "cyl" else "sph" if coords == "sph"
                         else "complex" if coords == "complex" or "z" in names else "function")
        elif self.kind == "polar" and coords in ("cyl", "sph"):  # r = … is a surface in 3D coordinates
            self.kind = "cylr" if coords == "cyl" else "sph"
        elif self.kind == "surface" and coords == "cyl" and not names & {"x", "y"}:
            self.kind = "cylz"
        if self.kind == "tuple":
            self.kind = ("point" if not names & {"t"} and len(self.exprs) == 2 else
                         "param2" if len(self.exprs) == 2 else "param3")
        self.h = T if self.kind == "function" and "t" in names and "x" not in names else X  # y = f(t) plots over t
        allowed = {"function": {self.h.name}, "xofy": {"y"}, "polar": {"θ", "t"}, "surface": {"x", "y"}, "complex": {"z"},
                   "implicit": {"x", "y"}, "param2": {"t"}, "param3": {"t"}, "point": set(),
                   "cylz": {"r", "θ"}, "cylr": {"θ", "z"}, "sph": {"θ", "φ"}}[self.kind]
        stray = names & symbols - allowed
        if stray:
            raise CalcError(f"{', '.join(sorted(stray))} can't be used in a {LABEL[self.kind]} row")
        self.params = sorted(names - symbols)
        values = {sp.Symbol(p): sliders.get(p, sp.Integer(1)) for p in self.params}
        self.exprs = [e.subs(values) for e in self.exprs]

    def fn(self, *syms):
        """The row as a function of arrays, compiled once per row and variables (sampling and analysis share it)."""
        key = (syms, tuple(self.exprs))  # exprs change once, in apply_units, before anything samples
        cache = self.__dict__.setdefault("_fns", {})
        if key not in cache:
            fs = [sampler(syms, e) for e in self.exprs]
            cache[key] = lambda *a: [np.broadcast_to(np.asarray(f(*a)), np.broadcast(*a).shape) for f in fs]
        return cache[key]


def sampler(syms, e):
    """e as a function of arrays: NumPy/SciPy (scipy.special: gamma, erf, x!, binomial); what they can't evaluate —
    an integral or an infinite sum without a closed form, Si(x), a sum only defined for part of the range — is
    worked out point by point with mpmath.
    ponytail: the slow path stops after SLOW_SECONDS and leaves the rest of the row blank (mpmath can't be
    interrupted mid-point); a row like that is drawn coarsely rather than not at all."""
    fast, slow = sp.lambdify(syms, e, ["scipy", "numpy"]), []

    def f(*a):
        if not slow:
            try:
                with np.errstate(all="ignore"):
                    return fast(*a)
            except Exception:
                slow.append(pointwise(syms, e))
        return slow[0](*a)
    return f


SLOW_SECONDS = 4.0


def pointwise(syms, e):
    g = sp.lambdify(syms, e, "mpmath")
    spent = [0.0]

    def one(*v):
        if spent[0] > SLOW_SECONDS:
            return np.nan
        start = time.monotonic()
        try:
            r = complex(g(*[float(x) for x in v]))
        except Exception:
            r = np.nan
        spent[0] += time.monotonic() - start
        return r
    return np.vectorize(one, otypes=[complex])


# Units: which axis each input variable carries, and which axes the outputs land on (implicit/complex: any unit)
IN_AXIS = {"function": {"x": "x", "t": "x"}, "xofy": {"y": "y"}, "implicit": {"x": "x", "y": "y"},
           "surface": {"x": "x", "y": "y"}, "cylz": {"r": "x"}, "cylr": {"z": "z"}, "complex": {"z": "x"}}
OUT_AXIS = {"function": "y", "xofy": "x", "polar": "x", "param2": "xy", "param3": "xyz", "point": "xy",
            "surface": "z", "cylz": "z", "cylr": "x", "sph": "x"}
SPANS = {"polar": "xy", "cylz": "xy", "cylr": "xy", "sph": "xyz"}  # radius rows: these axes share one unit
SI_ONE = {s: 1 for s in quantity.BASE_SYMBOLS.values()}


class Axis:
    """One axis' unit: set in Graph settings, or inferred from the first row with units ('' = plain numbers)."""
    def __init__(self, name, unit=""):
        self.name, self.unit, self.f = name, "", None
        if unit:
            self.set(unit)

    def set(self, unit):
        self.unit, self.f = unit, quantity.unit_factor_compound(unit)

    def value(self, e):
        """Quantity -> plain number in this axis' unit; a row error when the units don't fit."""
        d = quantity.dims(e)
        if self.f is None and d:
            self.set(quantity.describe(d))
        if self.f is None:
            return e
        if quantity.dims(self.f) != d:
            what = f"in {quantity.describe(d)}" if d else "a plain number"
            raise CalcError(f"This row is {what}; the {self.name}-axis is in {self.unit}")
        return e.subs(SI_ONE) / self.f.subs(SI_ONE)

    def info(self):
        named = quantity.named_units().get(frozenset(quantity.dims(self.f).items()))
        return {"unit": self.unit, "si": bool(named and named[0] == self.unit and named[1])}  # si: ticks take prefixes


def infer_input(row, axes):
    """A row with units whose input variables' axes have no unit yet: pick the unit that makes the row consistent
    (t tries s first; then a plain number, then each named SI unit)."""
    e = row.exprs[0]
    used = [(v, a) for v, a in IN_AXIS.get(row.kind, {}).items() if sp.Symbol(v) in e.free_symbols]
    free = [(v, a) for v, a in used if axes[a].f is None]
    if not free or not quantity.has_units(e):
        return
    e = e.subs({sp.Symbol(v): sp.Symbol(v) * axes[a].f for v, a in used if axes[a].f is not None})
    # ponytail: free inputs all try the same unit (x² + y² = 4 m²); mixed units need Graph settings
    for unit in (["s"] if free[0][0] == "t" else []) + [None] + [n for n, _, _ in quantity.named_units().values()]:
        try:
            quantity.dims(e.subs({sp.Symbol(v): sp.Symbol(v) * quantity.unit_factor_compound(unit) for v, _ in free}) if unit else e)
        except CalcError:
            continue
        for _, a in free if unit else ():
            axes[a].set(unit)
        return


def apply_units(row, axes):
    """Rewrite a row with units into plain numbers in axis units (no-op for rows without units)."""
    if not any(quantity.has_units(e) for e in row.exprs):
        return
    ins = {sp.Symbol(v): sp.Symbol(v) * axes[a].f for v, a in IN_AXIS.get(row.kind, {}).items() if axes[a].f is not None}
    exprs = [e.subs(ins) for e in row.exprs]
    outs = OUT_AXIS.get(row.kind)
    if outs:
        row.exprs = [axes[a].value(e) for a, e in zip(outs, exprs)]
    else:
        for e in exprs:
            quantity.dims(e)  # consistent units, any unit: the zero set / colouring doesn't depend on it
        row.exprs = [e.subs(SI_ONE) for e in exprs]
    for a in SPANS.get(row.kind, "")[1:]:  # r measures along x and y (and z): those axes share its unit
        if axes[a].f is None and axes["x"].f is not None:
            axes[a].set(axes["x"].unit)
        elif axes[a].unit != axes["x"].unit:
            raise CalcError(f"This row needs one unit on the x- and {a}-axes (now {axes['x'].unit or 'none'} and {axes[a].unit or 'none'})")

LABEL = {"function": "y = f(x)", "xofy": "x = f(y)", "polar": "polar r = f(θ)", "surface": "surface z = f(x, y)",
         "complex": "complex w = f(z)", "implicit": "implicit curve", "param2": "parametric (x(t), y(t))",
         "param3": "3D curve (x(t), y(t), z(t))", "point": "point",
         "cylz": "cylindrical z = f(r, θ)", "cylr": "cylindrical r = f(θ, z)", "sph": "spherical r = f(θ, φ)"}


def real(a):
    a = np.asarray(a)
    if np.iscomplexobj(a):
        a = np.where(np.abs(a.imag) < 1e-9 * (1 + np.abs(a.real)), a.real, np.nan)
    return a.astype(float)


def clean(a):
    return [None if not np.isfinite(v) else float(v) for v in np.asarray(a, dtype=float)]


def break_jumps(ys, span):
    """Gap the line at asymptotes: a jump larger than the visible span with a sign flip or blow-up."""
    ys = ys.copy()
    d = np.abs(np.diff(ys))
    jump = np.where((d > span) & ((np.sign(ys[:-1]) != np.sign(ys[1:])) | (d > 50 * span)))[0]
    ys[jump] = np.nan
    return ys


def break_pieces(e, h, xs, ys, span):
    """Piecewise rows: a gap where the piece changes and the value jumps (a step isn't joined by a vertical line).
    ponytail: a jump is > 1% of the visible span between neighbouring samples; a very steep continuous join could gap."""
    pws = list(e.atoms(sp.Piecewise)) if isinstance(e, sp.Basic) else []
    if not pws:
        return xs, ys
    ids = np.zeros(len(xs))
    for pw in pws:  # which piece each sample is in, for every piecewise in the row
        idx = sp.Piecewise(*[(i, c) for i, (_, c) in enumerate(pw.args)], (-1, True))
        ids = ids * 97 + np.broadcast_to(np.asarray(sp.lambdify(h, idx, "numpy")(xs), dtype=float), xs.shape)
    at = np.where((ids[:-1] != ids[1:]) & ~(np.abs(np.diff(ys)) <= 0.01 * span))[0] + 1
    return np.insert(xs, at, (xs[at - 1] + xs[at]) / 2), np.insert(ys, at, np.nan)


def sample_x(view, n, scale):
    lo, hi = view["xmin"], view["xmax"]
    if scale == "log":
        if hi <= 0:
            raise CalcError("Log x-axis needs xmax > 0")
        return np.geomspace(max(lo, hi * 1e-12) if lo <= 0 else lo, hi, n)
    return np.linspace(lo, hi, n)


def png_rgb(rgb):
    """Minimal PNG encoder (8-bit RGB) -> data URI; avoids a Pillow dependency."""
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[i].astype(np.uint8).tobytes() for i in range(h))
    chunk = lambda tag, data: struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(png).decode()


def domain_colour(w):
    """Hue = arg(w); brightness rings at powers of 2 of |w|; zeros dark, poles bright."""
    mag = np.abs(w)
    hue = (np.angle(w) / (2 * np.pi)) % 1.0
    with np.errstate(all="ignore"):
        ring = np.log2(np.where(mag > 0, mag, 1e-300)) % 1.0
        val = np.where(np.isfinite(mag), 0.55 + 0.45 * ring, 1.0) * (1 - 1 / (1 + mag ** 0.5))
    val = np.clip(np.nan_to_num(val, nan=1.0), 0, 1)
    sat = np.full_like(hue, 0.85)
    i = np.floor(hue * 6).astype(int) % 6
    f = hue * 6 - np.floor(hue * 6)
    p, q, t = val * (1 - sat), val * (1 - sat * f), val * (1 - sat * (1 - f))
    r = np.choose(i, [val, q, p, p, t, val]); g = np.choose(i, [t, val, val, q, p, p]); b = np.choose(i, [p, p, t, val, val, q])
    return (np.stack([r, g, b], -1) * 255).round()


def roots_of(f, xs, ys, small, exact_zeros=True, **brentq):
    """Roots where the samples ys = f(xs) change sign, refined with brentq; a crossing where |f| isn't below
    small(ya, yb) is an asymptote, not a root. exact_zeros: a sample that is exactly 0 counts as a root.
    Also Physics' fallback solver (its own log grid and tolerances)."""
    from scipy import optimize  # on first use, not at start-up (calc_helper.startup_is_light)
    out = []
    sign = np.sign(ys[:-1]) * np.sign(ys[1:])
    for i in np.where(np.isfinite(ys[:-1]) & np.isfinite(ys[1:]) & ((sign <= 0) if exact_zeros else (sign < 0)))[0]:
        a, b, ya, yb = xs[i], xs[i + 1], ys[i], ys[i + 1]
        if ya == 0:
            if yb != 0 and not (i > 0 and ys[i - 1] == 0):  # a single zero sample; a flat stretch at 0 (floor(x)) has no roots to mark
                out.append(a)
            continue
        if yb == 0:
            continue
        try:
            x0 = optimize.brentq(f, a, b, **brentq)
        except (ValueError, RuntimeError):
            continue
        if abs(f(x0)) < small(ya, yb):
            out.append(x0)
    if exact_zeros and len(ys) > 1 and ys[-1] == 0 and ys[-2] != 0 and np.isfinite(ys[-2]):
        out.append(xs[-1])  # a root exactly on the last sample (x^2 - 4 on [-2, 2])
    return out


def analyse(funcs, view, scale):
    """Roots, extrema, y-intercepts of y = f(x) rows; intersections between them."""
    """Coordinates never depend on the y-view (zooming y must not move a root): every tolerance is local to the
    function's own samples or to the x sampling, never to the visible y span (only the final 'near the view' filter)."""
    from scipy import optimize  # on first use, not at start-up (calc_helper.startup_is_light)
    xs = sample_x(view, 2000, scale)
    span = view["ymax"] - view["ymin"]
    gaps = np.diff(xs)
    fine = 1e-12 * float(gaps.min())  # x resolution: far below a sample step (log x: the smallest step)
    step = lambda x: float(gaps[min(max(int(np.searchsorted(xs, x)) - 1, 0), len(gaps) - 1)])  # local sample spacing
    # A sign change is a root when brentq lands where |f| is far below the neighbouring samples; at a pole |f| blows up.
    small = lambda ya, yb: 1e-3 * max(abs(ya), abs(yb))
    pts, sampled, scale_of = [], [], {}
    for rid, f in funcs:
        def scalar(v, f=f):
            with np.errstate(all="ignore"):
                return float(real(f(np.asarray(v, dtype=float)))[()])
        with np.errstate(all="ignore"):
            ys = real(f(xs))
        sampled.append((rid, scalar, ys))
        finite = np.abs(ys[np.isfinite(ys)])
        scale_of[rid] = float(np.median(finite)) if finite.size else 0.0  # the row's typical size (poles don't sway a median)
        for x0 in roots_of(scalar, xs, ys, small, xtol=min(1e-14, fine)):
            pts.append({"x": x0, "y": 0.0, "kind": "root", "ids": [rid]})
        d = np.sign(np.diff(ys))
        # slope turns (a flat step counts: symmetric sampling can give an exact 0 at the vertex)
        turn = np.isfinite(d[:-1]) & np.isfinite(d[1:]) & (((d[:-1] < 0) & (d[1:] >= 0)) | ((d[:-1] > 0) & (d[1:] <= 0)))
        for i in np.where(turn)[0]:
            sgn = 1 if d[i] < 0 else -1  # min where slope goes - to +
            res = optimize.minimize_scalar(lambda v: sgn * scalar(v), bounds=(xs[i], xs[i + 2]), method="bounded",
                                           options={"xatol": min(1e-12, fine)})
            # A smooth extremum overshoots its best sample by less than the samples' own spread (a parabola: under ¼ of
            # it); a turn at a pole (tan, 1/x², 1/(x-1)) runs off far beyond it: not an extremum.
            near = ys[i:i + 3]
            overshoot = sgn * (near.min() if sgn == 1 else near.max()) - res.fun  # how far past the best sample
            if res.success and np.isfinite(res.fun) and overshoot <= 10 * float(np.ptp(near)):
                pts.append({"x": float(res.x), "y": sgn * float(res.fun), "kind": "min" if sgn == 1 else "max", "ids": [rid]})
        if view["xmin"] <= 0 <= view["xmax"] and scale != "log":
            y0 = scalar(0.0)
            if np.isfinite(y0):
                pts.append({"x": 0.0, "y": y0, "kind": "y-intercept", "ids": [rid]})
    for i in range(len(sampled)):
        for j in range(i + 1, len(sampled)):
            (ia, fa, ya), (ib, fb, yb) = sampled[i], sampled[j]
            for x0 in roots_of(lambda v: fa(v) - fb(v), xs, ya - yb, small, xtol=min(1e-14, fine)):
                pts.append({"x": x0, "y": fa(x0), "kind": "intersection", "ids": [ia, ib]})
    out = []
    for p in pts:
        # -0.0 -> 0.0; float noise around 0 (1e-17) -> 0: x below a billionth of a sample step, y below 1e-12 of the row's size
        tol = {"x": 1e-9 * step(p["x"]), "y": 1e-12 * max(scale_of[r] for r in p["ids"])}
        for k in ("x", "y"):
            p[k] = 0.0 if abs(p[k]) <= tol[k] else float(p[k])
        # the same point found twice (flat steps, a turn seen from two brackets): closer than a quarter sample step
        if not any(q["kind"] == p["kind"] and q["ids"] == p["ids"] and abs(q["x"] - p["x"]) < 0.25 * step(p["x"]) for q in out):
            out.append(p)
    return [p for p in out if view["ymin"] - span <= p["y"] <= view["ymax"] + span][:MAX_POI]


def message(e):
    return str(e) if isinstance(e, CalcError) else "Invalid input"


def op_graph(req):
    view = req.get("view") or {"xmin": -10, "xmax": 10, "ymin": -6, "ymax": 6}
    v3 = req.get("view3d") or {"xmin": -5, "xmax": 5, "ymin": -5, "ymax": 5}
    if not (view["xmin"] < view["xmax"] and view["ymin"] < view["ymax"]):
        raise CalcError("Invalid view")
    k = ANGLE[req.get("angle", "rad")]
    trange = req.get("trange") or [0, float(2 * sp.pi / k)]  # parameter t: one full turn in the angle unit
    prange = req.get("polar") or [0, float(2 * sp.pi / k)]  # one full turn in the angle unit
    xscale, yscale = req.get("xscale", "linear"), req.get("yscale", "linear")
    if xscale not in ("linear", "log") or yscale not in ("linear", "log", "db20", "db10"):
        raise CalcError("Unknown axis scale")
    coords = req.get("coords") or "rect"
    if coords not in COORDS:
        raise CalcError("Unknown coordinate system")
    ranges = surface_ranges(req.get("ranges") or {}, k)
    ctx = context(req)
    sliders = {}
    for sl in req.get("sliders") or []:
        unit = (sl.get("unit") or "").strip()
        sliders[sl["name"]] = sp.nsimplify(float(sl["value"])) * (quantity.unit_factor_compound(unit) if unit else 1)
    sliders = {n: v for n, v in sliders.items() if n not in ctx.defs}  # a user variable wins over a stale slider
    axes = {a: Axis(a, (req.get("units") or {}).get(a, "").strip()) for a in "xyz"}
    span = view["ymax"] - view["ymin"]
    items, rows = [], []
    for it in req.get("items") or []:
        out = {"id": it.get("id")}
        items.append(out)
        text = it.get("text") or ""
        if not text.strip():
            out["kind"] = "empty"
            continue
        try:
            row = Row(ctx, text, sliders, coords)
            out.update(kind=row.kind, label=LABEL[row.kind], params=row.params)
            rows.append((it, out, row))
        except Exception as e:  # parse/eval failures surface per row, never break the whole graph
            out.update(kind="error", error=message(e))
    for _, _, row in rows:
        infer_input(row, axes)
    funcs, analysis = [], bool(req.get("analysis"))
    for it, out, row in rows:
        try:
            apply_units(row, axes)  # hidden rows too: unit errors and axis units as before
            if it.get("hidden"):  # not drawn: kind, label, params, errors, but no samples (showing it asks again)
                out.update({a: [] for a in ("xyz" if row.kind in WITH_Z else "xy")} if row.kind != "complex" else
                           dict(x0=view["xmin"], x1=view["xmax"], y0=view["ymin"], y1=view["ymax"]))
                continue
            with np.errstate(all="ignore"):
                sample(row, out, view, v3, k, trange, prange, xscale, yscale, span, ranges)
            if analysis and row.kind == "function" and yscale == "linear":
                funcs.append((out["id"], row.fn(row.h)))  # the sampler sample() compiled
        except Exception as e:
            out.clear()
            out.update(id=it.get("id"), kind="error", error=message(e), params=row.params)
    result = {"items": items}
    units = {a: ax.info() for a, ax in axes.items() if ax.f is not None}
    if units:
        result["units"] = units
    if funcs:
        result["poi"] = analyse([(i, (lambda f: lambda x: f(x)[0])(f)) for i, f in funcs], view, xscale)
    return result


def surface_ranges(given, k):
    """Ranges for cylindrical/spherical surfaces; angles in the angle unit. None/missing -> default."""
    full = float(2 * sp.pi / k)
    defaults = {"cylR": [0, 5], "cylTh": [0, full], "cylZ": [-5, 5], "sphTh": [0, full / 2], "sphPh": [0, full]}
    names = {"cylR": "r", "cylTh": "θ", "cylZ": "z", "sphTh": "θ", "sphPh": "φ"}
    out = {}
    for key, d in defaults.items():
        v = given.get(key)
        lo, hi = (d if v is None else v)
        if not (np.isfinite(lo) and np.isfinite(hi) and lo < hi):
            raise CalcError(f"The {names[key]} range needs from < to")
        out[key] = (float(lo), float(hi))
    return out


def sample(row, out, view, v3, k, trange, prange, xscale, yscale, span, ranges):
    db = {"db20": 20, "db10": 10}.get(yscale)
    if row.kind == "function":
        xs = sample_x(view, N_2D, xscale)
        ys = real(row.fn(row.h)(xs)[0])
        if db:
            ys = db * np.log10(np.abs(ys))
        xs, ys = break_pieces(row.exprs[0], row.h, xs, break_jumps(ys, span) if yscale == "linear" else ys, span)
        out.update(x=clean(xs), y=clean(ys))
    elif row.kind == "xofy":
        ys = np.linspace(view["ymin"], view["ymax"], N_2D)
        xs = real(row.fn(Y)(ys)[0])
        out.update(x=clean(break_jumps(xs, view["xmax"] - view["xmin"])), y=clean(ys))
    elif row.kind == "polar":
        th = np.linspace(prange[0], prange[1], N_PARAM)
        sym = TH if TH in row.exprs[0].free_symbols or T not in row.exprs[0].free_symbols else T
        r = real(row.fn(sym)(th)[0])
        out.update(x=clean(r * np.cos(th * float(k))), y=clean(r * np.sin(th * float(k))))
    elif row.kind in ("param2", "param3"):
        ts = np.linspace(trange[0], trange[1], N_PARAM)
        coords = [real(c) for c in row.fn(T)(ts)]
        out.update(**{a: clean(c) for a, c in zip("xyz", coords)})
    elif row.kind == "point":
        out.update(x=[float(sp.N(row.exprs[0]))], y=[float(sp.N(row.exprs[1]))])
    elif row.kind in ("implicit", "surface"):  # a grid over the 2D view (zero set) or the 3D view (heights)
        v, n = (view, N_IMPLICIT) if row.kind == "implicit" else (v3, N_SURFACE)
        xs, ys = np.linspace(v["xmin"], v["xmax"], n), np.linspace(v["ymin"], v["ymax"], n)
        gx, gy = np.meshgrid(xs, ys)
        out.update(x=clean(xs), y=clean(ys), z=[clean(r) for r in real(row.fn(X, Y)(gx, gy)[0])])
    elif row.kind in ("cylz", "cylr", "sph"):  # parametric surfaces: x, y, z are N×N grids
        kr = float(k)  # angle unit -> radians, to place the points
        lin = lambda key: np.linspace(*ranges[key], N_SURFACE)
        if row.kind == "cylz":
            gr, gt = np.meshgrid(lin("cylR"), lin("cylTh"))
            z = real(row.fn(R, TH)(gr, gt)[0])
            x, y = gr * np.cos(gt * kr), gr * np.sin(gt * kr)
        elif row.kind == "cylr":
            gt, z = np.meshgrid(lin("cylTh"), lin("cylZ"))
            r = real(row.fn(TH, Z)(gt, z)[0])
            x, y = r * np.cos(gt * kr), r * np.sin(gt * kr)
        else:
            gt, gp = np.meshgrid(lin("sphTh"), lin("sphPh"))
            r = real(row.fn(TH, PH)(gt, gp)[0])
            x, y, z = r * np.sin(gt * kr) * np.cos(gp * kr), r * np.sin(gt * kr) * np.sin(gp * kr), r * np.cos(gt * kr)
        out.update(x=[clean(a) for a in x], y=[clean(a) for a in y], z=[clean(a) for a in z])
    elif row.kind == "complex":
        re_, im_ = np.linspace(view["xmin"], view["xmax"], N_COMPLEX), np.linspace(view["ymax"], view["ymin"], N_COMPLEX)
        gz = re_[None, :] + 1j * im_[:, None]
        w = np.asarray(row.fn(Z)(gz)[0], dtype=complex)
        out.update(image=png_rgb(domain_colour(w)), x0=view["xmin"], x1=view["xmax"], y0=view["ymin"], y1=view["ymax"])


def selftest():
    def g(*texts, **kw):
        return op_graph(dict({"items": [{"id": i, "text": t} for i, t in enumerate(texts)]}, **kw))["items"]
    f = g("x^2")[0]
    assert f["kind"] == "function" and len(f["x"]) == N_2D and abs(f["y"][N_2D // 2]) < 0.1
    assert g("y = sin(x)")[0]["kind"] == "function"
    assert g("x = y^2")[0]["kind"] == "xofy"
    p = g("r = 2")[0]
    assert p["kind"] == "polar" and abs(p["x"][0] - 2) < 1e-9 and abs(p["y"][250] - 2) < 1e-2
    c = g("(cos(t), sin(t))")[0]
    assert c["kind"] == "param2" and abs(c["x"][0] - 1) < 1e-12
    assert g("(1, 2)")[0] == {"id": 0, "kind": "point", "label": "point", "params": [], "x": [1.0], "y": [2.0]}
    i = g("x^2 + y^2 = 4")[0]
    assert i["kind"] == "implicit" and len(i["z"]) == N_IMPLICIT
    s = g("z = x^2 - y^2")[0]
    assert s["kind"] == "surface" and len(s["z"]) == N_SURFACE
    assert g("(cos(t), sin(t), t)")[0]["kind"] == "param3"
    w = g("w = z^2")[0]
    assert w["kind"] == "complex" and w["image"].startswith("data:image/png;base64,iVBORw0KGgo")
    sl = g("a x^2 + b")[0]
    assert sl["params"] == ["a", "b"] and abs(sl["y"][0] - 101) < 1e-9          # a = b = 1 by default
    sl = op_graph({"items": [{"id": 0, "text": "a x^2 + b"}], "sliders": [{"name": "a", "value": 2}, {"name": "b", "value": -1}]})["items"][0]
    assert abs(sl["y"][0] - 199) < 1e-9
    gap = g("1/x")[0]["y"]
    assert None in gap[395:405]                                                   # asymptote is broken
    assert g("y = 1/")[0] == {"id": 0, "kind": "error", "error": "Invalid input"}
    assert g("y = x + t")[0]["error"] == "t can't be used in a y = f(x) row"
    assert g("")[0]["kind"] == "empty"
    r = op_graph({"items": [{"id": "a", "text": "x^2 - 4"}, {"id": "b", "text": "x"}], "analysis": True})
    kinds = sorted((p["kind"], round(p["x"], 6), round(p["y"], 6)) for p in r["poi"])
    assert ("root", -2.0, 0.0) in kinds and ("root", 2.0, 0.0) in kinds and ("min", 0.0, -4.0) in kinds
    assert ("y-intercept", 0.0, -4.0) in kinds and ("intersection", round((1 - 17 ** 0.5) / 2, 6), round((1 - 17 ** 0.5) / 2, 6)) in kinds
    assert not [p for p in op_graph({"items": [{"id": 0, "text": "1/x"}], "analysis": True})["poi"] if p["kind"] == "root"]  # no fake root at the pole
    lg = g("x^2", view={"xmin": 1, "xmax": 1000, "ymin": 1, "ymax": 1e6}, xscale="log")[0]
    assert abs(lg["x"][0] - 1) < 1e-12 and abs(lg["x"][-1] - 1000) < 1e-9
    db = g("1/x", view={"xmin": 1, "xmax": 1000, "ymin": -80, "ymax": 10}, xscale="log", yscale="db20")[0]
    assert abs(db["y"][0]) < 1e-9 and abs(db["y"][-1] + 60) < 1e-9
    deg = g("r = 1", angle="deg")[0]                                              # full turn = 360°
    assert abs(deg["x"][-1] - 1) < 1e-9 and abs(deg["y"][N_PARAM // 4]) > 0.99
    # Coordinate systems: how a bare row reads, and the surfaces they draw
    assert g("sin(3θ)", coords="polar")[0]["kind"] == "polar" and g("2", coords="polar")[0]["kind"] == "polar"
    assert g("x^2", coords="polar")[0]["kind"] == "function"                     # x still means y = f(x)
    assert g("z^2 + 1", coords="complex")[0]["kind"] == "complex"
    pz = g("r^2", coords="cyl")[0]                                                # paraboloid z = r²
    assert pz["kind"] == "cylz" and len(pz["z"]) == N_SURFACE and len(pz["z"][0]) == N_SURFACE
    xs, ys, zs = (np.array(pz[a], dtype=float) for a in "xyz")
    assert np.allclose(zs, xs ** 2 + ys ** 2)
    assert g("z = r^2", coords="cyl")[0]["kind"] == "cylz"
    cy = g("r = 2", coords="cyl")[0]                                              # cylinder of radius 2
    assert cy["kind"] == "cylr" and np.allclose(np.hypot(np.array(cy["x"], dtype=float), np.array(cy["y"], dtype=float)), 2)
    sph = g("1", coords="sph")[0]                                                 # unit sphere
    sx, sy, sz = (np.array(sph[a], dtype=float) for a in "xyz")
    assert sph["kind"] == "sph" and np.allclose(sx ** 2 + sy ** 2 + sz ** 2, 1)
    assert abs(sz.max() - 1) < 1e-9 and abs(sz.min() + 1) < 1e-9                  # θ from the +z axis (ISO)
    cone = g("r = θ", coords="sph", angle="deg")[0]                               # angles sampled in degrees
    assert cone["kind"] == "sph" and abs(np.array(cone["z"], dtype=float).min() + 180) < 1e-6
    assert g("sin(φ)", coords="sph")[0]["params"] == []                           # φ is a coordinate, not a slider
    assert g("sin(φ) x")[0]["params"] == ["φ"]                                    # …but a slider elsewhere
    assert g("z", coords="cyl")[0]["error"] == "z can't be used in a cylindrical z = f(r, θ) row"
    assert g("z = x y", coords="cyl")[0]["kind"] == "surface"                     # x, y still Cartesian
    half = g("1", coords="sph", ranges={"sphTh": [0, np.pi / 2]})[0]              # upper hemisphere
    assert np.array(half["z"], dtype=float).min() > -1e-9
    try:
        op_graph({"items": [], "coords": "cyl", "ranges": {"cylR": [5, 0]}})
        raise AssertionError("bad range accepted")
    except CalcError as e:
        assert str(e) == "The r range needs from < to"
    # Units: x/t carries the x-axis unit, rows convert to the y-axis unit
    sl = op_graph({"items": [{"id": 0, "text": "a x^2"}], "sliders": [{"name": "a", "value": 2}]})["items"][0]
    assert sl["params"] == ["a"] and abs(sl["y"][0] - 200) < 1e-9                  # an existing slider stays a param
    u = op_graph({"items": [{"id": 0, "text": "5 V sin(2π 50 Hz t)"}, {"id": 1, "text": "2 V"}],
                  "view": {"xmin": 0, "xmax": 0.02, "ymin": -6, "ymax": 6}})
    w, c = u["items"]
    assert w["kind"] == "function" and u["units"] == {"x": {"unit": "s", "si": True}, "y": {"unit": "V", "si": True}}
    assert abs(w["y"][N_2D // 4] - 5) < 0.01 and c["y"][0] == 2                     # 5 ms is the peak
    mv = op_graph({"items": [{"id": 0, "text": "500 mV"}], "units": {"y": "mV"}})
    assert mv["items"][0]["y"][0] == 500 and mv["units"]["y"] == {"unit": "mV", "si": False}
    pos = op_graph({"items": [{"id": 0, "text": "y = 3 m/s * t"}], "view": {"xmin": 0, "xmax": 10, "ymin": 0, "ymax": 30}})
    assert pos["units"]["x"]["unit"] == "s" and pos["units"]["y"]["unit"] == "m" and abs(pos["items"][0]["y"][-1] - 30) < 1e-9
    mix = op_graph({"items": [{"id": 0, "text": "5 V"}, {"id": 1, "text": "2 A"}, {"id": 2, "text": "x^2"}]})["items"]
    assert mix[1]["error"] == "This row is in A; the y-axis is in V" and mix[2]["kind"] == "function"
    r = op_graph({"items": [{"id": 0, "text": "R x"}], "sliders": [{"name": "R", "value": 4.7, "unit": "kΩ"}],
                  "units": {"x": "mA"}})                                              # Ohm's law over a current sweep
    assert r["units"]["y"]["unit"] == "V" and abs(r["items"][0]["y"][-1] - 47) < 1e-9 and r["items"][0]["params"] == ["R"]
    pt = op_graph({"items": [{"id": 0, "text": "(2 ms, 3 V)"}]})
    assert pt["items"][0]["x"] == [0.002] and pt["units"]["x"]["unit"] == "s"
    poi = op_graph({"items": [{"id": 0, "text": "x^2 m - 4 m"}], "analysis": True})["poi"]
    assert ("root", 2.0) in [(p["kind"], round(p["x"], 9)) for p in poi]
    def units(text, **kw):
        r = op_graph(dict({"items": [{"id": 0, "text": text}]}, **kw))
        it = r["items"][0]
        return it.get("error") or "".join(f"{a}:{u['unit']} " for a, u in r.get("units", {}).items()).strip()
    assert units("r = 2 m") == units("2 m", coords="polar") == "x:m y:m"                 # a radius spans x and y
    assert units("(cos(t) m, sin(t) m)") == "x:m y:m"
    assert units("x^2 + y^2 = 4 m^2") == "x:m y:m"                                       # both inputs infer one unit
    assert units("r = 2 m", coords="cyl") == "x:m y:m" and units("1 m", coords="sph") == "x:m y:m z:m"
    assert units("r^2 m", coords="cyl") == "z:m" and units("z = 3 V + x", units={"x": "V"}) == "x:V z:V"
    assert units("r = 2 m", units={"y": "s"}) == "This row needs one unit on the x- and y-axes (now m and s)"
    assert units("w = z^2 * 1 V", coords="complex") == ""                                 # colouring: any unit
    # Piecewise rows: drawn piece by piece, a gap at a jump, none where the pieces meet (|x| written as two pieces)
    st = g("piecewise(1, 0 <= x < 1, 0)", view={"xmin": -2, "xmax": 2, "ymin": -1, "ymax": 2})[0]
    assert st["kind"] == "function" and st["y"].count(None) == 2 and len(st["x"]) == N_2D + 2      # two jumps, two gaps
    ab = g("piecewise(-x, x < 0, x, x >= 0)")[0]
    assert None not in ab["y"] and abs(ab["y"][0] - 10) < 1e-9 and len(ab["x"]) == N_2D                # continuous: no gap
    # Points of interest don't move when only the y-view changes (y in ±1e12 once reported (0, 0) twice)
    def poi(text, ylim, xlim=2):
        r = op_graph({"items": [{"id": 0, "text": text}], "analysis": True, "view": {"xmin": -xlim, "xmax": xlim, "ymin": -ylim, "ymax": ylim}})
        return sorted((p["kind"], p["x"], p["y"]) for p in r["poi"])
    for ylim in (1, 6, 1e6, 1e12):
        assert poi("y=x-1", ylim) == [("root", 1.0, 0.0), ("y-intercept", 0.0, -1.0)], (ylim, poi("y=x-1", ylim))
    assert poi("y=x-1", 1e-3) == [("root", 1.0, 0.0)]                          # (0, -1) is far off this view: left out, not moved
    assert poi("(x-1)^2", 1e12) == [("min", 1.0, 0.0), ("y-intercept", 0.0, 1.0)]
    assert poi("1e-20 (x-1)", 1e12) == [("root", 1.0, 0.0), ("y-intercept", 0.0, -1e-20)]           # a tiny value is a value
    assert poi("x^2-4", 6, 10)[0] == ("min", 0.0, -4.0)                                             # 1e-8 noise tidied
    for text in ("1/x", "tan(x)", "1/(x-1)", "1/x^2"):  # poles: no root, min or max marker there, at any y-zoom
        for ylim in (6, 1e12):
            assert not [p for p in poi(text, ylim) if p[0] != "y-intercept" and not (p[0] == "root" and p[1] == 0.0 and text == "tan(x)")], (text, ylim, poi(text, ylim))
    assert poi("piecewise(-1, x < 0, 1)", 1e12)[0][0] != "root"                                     # a jump isn't a root
    # Hidden rows: classified (kind, label, params, errors) but not sampled; analysis only when asked, on visible rows
    hid = op_graph({"items": [{"id": 0, "text": "z = sin(x) cos(y)", "hidden": True}, {"id": 1, "text": "w = z^2", "hidden": True},
                              {"id": 2, "text": "a x^2", "hidden": True}, {"id": 3, "text": "(cos(t), sin(t), t)", "hidden": True},
                              {"id": 4, "text": "y = x + t", "hidden": True}, {"id": 5, "text": "x - 1"}], "analysis": True})
    s, c, f, p3, bad, vis = hid["items"]
    assert s == {"id": 0, "kind": "surface", "label": LABEL["surface"], "params": [], "x": [], "y": [], "z": []}
    assert c["kind"] == "complex" and "image" not in c and c["x0"] == -10 and c["y1"] == 6
    assert f == {"id": 2, "kind": "function", "label": LABEL["function"], "params": ["a"], "x": [], "y": []}
    assert p3["z"] == [] and bad["kind"] == "error" and len(vis["x"]) == N_2D
    assert [(p["kind"], p["ids"]) for p in hid["poi"]] == [("root", [5]), ("y-intercept", [5])]     # hidden rows: no points
    assert op_graph({"items": [{"id": 0, "text": "2 V", "hidden": True}, {"id": 1, "text": "3 A"}]})["items"][1]["error"] == \
        "This row is in A; the y-axis is in V"                                                      # hidden rows still set axis units
    assert "poi" not in op_graph({"items": [{"id": 0, "text": "x - 1"}]})
    seen = []
    real_sampler = globals()["sampler"]
    globals()["sampler"] = lambda syms, e: seen.append(e) or real_sampler(syms, e)
    try:
        op_graph({"items": [{"id": 0, "text": "x - 1"}]})
        assert len(seen) == 1                                                                       # no analysis: compiled once
        op_graph({"items": [{"id": 0, "text": "x - 1"}], "analysis": True})
        assert len(seen) == 2                                                                       # analysis reuses the sampler
    finally:
        globals()["sampler"] = real_sampler
    print("graphing selftest ok")
