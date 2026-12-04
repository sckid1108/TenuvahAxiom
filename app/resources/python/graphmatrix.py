"""Matrices of graphs: Laplacians, transition and incidence matrices, plus DFT/Hadamard/Jacobian for the manual.

A square matrix is read as an adjacency matrix: row = from, column = to, a_ij ≠ 0 is an edge i → j with weight a_ij.
Registered as calculator functions in mathparse (lazily, to avoid an import cycle); symbolic.py uses view().
"""
import cmath

import sympy as sp

from mathparse import CalcError

MAX_N = 16


def square(A):
    if not isinstance(A, sp.MatrixBase) or not A.is_square:
        raise CalcError("Enter a square matrix, like [[0, 1], [1, 0]]")
    return sp.Matrix(A)


def degrees(A):
    """Row sums (out-degrees; weighted: the total weight leaving each vertex)."""
    A = square(A)
    return [sp.simplify(sum(A.row(i))) for i in range(A.rows)]


def glaplacian(A):
    """L = D − A."""
    A = square(A)
    return sp.diag(*degrees(A)) - A


def nlaplacian(A):
    """I − D^(−½) A D^(−½); a vertex of degree 0 keeps a zero row and column."""
    A = square(A)
    s = [1 / sp.sqrt(d) if d != 0 else 0 for d in degrees(A)]
    return sp.Matrix(A.rows, A.cols, lambda i, j: (1 if i == j and s[i] != 0 else 0) - s[i] * A[i, j] * s[j]).applyfunc(sp.simplify)


def transition(A):
    """P = D⁻¹A: each row divided by its sum (the random-walk matrix); a zero row stays zero."""
    A = square(A)
    d = degrees(A)
    return sp.Matrix(A.rows, A.cols, lambda i, j: A[i, j] / d[i] if d[i] != 0 else 0)


def incidence(A):
    """Vertices × edges. Symmetric A: one column per pair i < j (1 at both ends); otherwise one column per
    edge i → j (−1 at the tail, +1 at the head). Columns in row-major order."""
    A = square(A)
    n = A.rows
    if any(A[i, i] != 0 for i in range(n)):
        raise CalcError("incidence() doesn't take self-loops (diagonal entries)")
    sym = A == A.T
    cols = []
    for i in range(n):
        for j in range(n):
            if A[i, j] != 0 and (j > i if sym else i != j):
                col = [0] * n
                col[i], col[j] = (1, 1) if sym else (-1, 1)
                cols.append(col)
    if not cols:
        raise CalcError("The graph has no edges")
    return sp.Matrix(cols).T


def dft(n):
    """Discrete Fourier transform matrix: entries ω^(jk), ω = e^(−2πi/n), unnormalised."""
    n = sp.sympify(n)  # 2.5 arrives as 5/2 (decimals are exact): refuse it rather than truncate
    if not (n.is_integer and 1 <= n <= MAX_N):
        raise CalcError(f"dft(n) needs a whole number n from 1 to {MAX_N}")
    n = int(n)
    w = sp.exp(-2 * sp.pi * sp.I / n)
    return sp.Matrix(n, n, lambda j, k: sp.simplify(w ** (j * k)))


def hadamard(n):
    """Sylvester's Hadamard matrix (entries ±1)."""
    if n not in (1, 2, 4, 8, 16):
        raise CalcError("hadamard(n) needs n = 1, 2, 4, 8, 16")
    from scipy.linalg import hadamard  # on first use, not at start-up (calc_helper.startup_is_light)
    return sp.Matrix(hadamard(int(n)))


def jacobian(F, vs):
    F = sp.Matrix(F)
    return F.jacobian(list(sp.Matrix(vs)))


def orders(M):
    """Two vertex orders (0-based permutations) for the grid and the circle: most-connected first, and clusters
    (reverse Cuthill–McKee on the symmetrised pattern pulls connected groups into blocks along the diagonal)."""
    import numpy as np
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import reverse_cuthill_mckee
    n = M.rows
    pat = np.array([[1 if M[i, j] != 0 else 0 for j in range(n)] for i in range(n)])
    total = pat.sum(axis=0) + pat.sum(axis=1)
    connections = sorted(range(n), key=lambda v: -total[v])  # stable: ties keep index order
    clusters = [int(v) for v in reverse_cuthill_mckee(csr_matrix(pat | pat.T), symmetric_mode=True)]
    return {"connections": connections, "clusters": clusters}


def view(M, factors=None, rule=None):
    """What the page needs to draw a matrix as a graph, or CalcError with the reason it can't be drawn.
    factors: [(label, Matrix)] — the last multiplication's two factors, for "explain an entry"."""
    from mathparse import show
    from quantity import has_units
    M = square(M)
    n = M.rows
    if n > MAX_N:
        raise CalcError(f"Graphs go up to {MAX_N} × {MAX_N}")
    if has_units(M):
        raise CalcError("The graph needs plain numbers (no units)")
    syms = set().union(*(sp.sympify(e).free_symbols for e in M))
    if syms:
        raise CalcError(f"The graph needs numbers: {sorted(s.name for s in syms)[0]} has no value")
    z = [[complex(sp.N(M[i, j])) for j in range(n)] for i in range(n)]
    if not all(cmath.isfinite(v) for row in z for v in row):  # 10^400 overflows float: JSON can't carry inf
        raise CalcError("The graph needs numbers that fit in 64 bits")
    out = {"n": n, "text": [[show(M[i, j]) for j in range(n)] for i in range(n)],
           "re": [[v.real for v in row] for row in z],
           "im": [[v.imag for v in row] for row in z] if any(v.imag for row in z for v in row) else None,
           "symmetric": M == M.T, "degrees": [show(d) for d in degrees(M)], "orders": orders(M),
           "factors": None, "rule": rule}
    if factors:
        out["factors"] = [{"label": label, **view(F)} for label, F in factors]
    return out


def selftest():
    from mathparse import context, show
    ex = context({}).expr
    P = "[[0,1,0],[1,0,1],[0,1,0]]"  # path 1-2-3
    assert show(ex(f"glaplacian({P})")) == "[[1, -1, 0], [-1, 2, -1], [0, -1, 1]]"
    assert show(ex(f"nlaplacian({P})")) == "[[1, -sqrt(2)/2, 0], [-sqrt(2)/2, 1, -sqrt(2)/2], [0, -sqrt(2)/2, 1]]"
    assert show(ex(f"transition({P})")) == "[[0, 1, 0], [1/2, 0, 1/2], [0, 1, 0]]"
    assert show(ex("transition([[0,1],[0,0]])")) == "[[0, 1], [0, 0]]"          # sink row stays 0
    assert show(ex("nlaplacian([[0,0],[0,0]])")) == "[[0, 0], [0, 0]]"          # isolated vertices: rows stay 0
    assert show(ex(f"incidence({P})")) == "[[1, 0], [1, 1], [0, 1]]"             # undirected: edges (1,2), (2,3)
    assert show(ex("incidence([[0,1],[0,0]])")) == "[[-1], [1]]"                # directed: -1 at the tail, +1 at the head
    assert show(ex("dft(4)")) == "[[1, 1, 1, 1], [1, -i, -1, i], [1, -1, 1, -1], [1, i, -1, -i]]"
    assert show(ex("hadamard(2)")) == "[[1, 1], [1, -1]]"
    assert show(ex("jacobian([x^2 y, sin(x)], [x, y])")) == "[[2*x*y, x^2], [cos(x), 0]]"
    for bad, msg in [("hadamard(3)", "hadamard(n) needs n = 1, 2, 4, 8, 16"),
                     ("dft(2.5)", "dft(n) needs a whole number n from 1 to 16"),            # was silently dft(2)
                     ("dft(17)", "dft(n) needs a whole number n from 1 to 16"),
                     ("glaplacian([[1,2,3]])", "Enter a square matrix, like [[0, 1], [1, 0]]"),
                     ("incidence([[1,0],[0,0]])", "incidence() doesn't take self-loops (diagonal entries)")]:
        try:
            ex(bad)
            raise AssertionError(bad)
        except CalcError as e:
            assert str(e) == msg, (bad, str(e))
    print("graphmatrix selftest ok")


if __name__ == "__main__":
    selftest()
