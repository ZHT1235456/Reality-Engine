"""Independent full-coordinate mass and stiffness integration with SciPy.
No prefix of the TypeScript matrices is used. Both side arms are present.
"""

from itertools import product
from pathlib import Path
import json
import numpy as np
from scipy.linalg import eigh, solve
from scipy.special import roots_legendre
from numpy.polynomial import Polynomial as Poly

ROOT = Path(__file__).resolve().parents[1]
nodes, weights = roots_legendre(4)


def trial(n: int, spacing: float, weight: float, offset: float, k: float):
    dim = 2 * n * 3 + int(k > 0)
    M, K = np.zeros((dim, dim)), np.zeros((dim, dim))
    loads = np.zeros(dim)
    eye = np.eye(dim)
    zero = np.zeros(dim)

    def span(coordinates, L, b, h, m, r):
        nonlocal M, K, loads
        step = L / n
        # Hermite basis from the four end-value conditions by interpolation.
        # rows = w(0), w'(0), w(h), w'(h).
        C = np.array(
            [
                [1, 0, 0, 0],
                [0, 1, 0, 0],
                [1, step, step**2, step**3],
                [0, 1, 2 * step, 3 * step**2],
            ]
        )
        basis = [Poly(c) for c in np.linalg.inv(C).T]
        curvature = [p.deriv(2) for p in basis]

        def shape(element, x, functions=basis):
            return (
                np.array([p(x) for p in functions])
                @ coordinates[2 * element : 2 * element + 4]
            )

        def point(x):
            element = min(int(x / step), n - 1)
            return shape(element, x - element * step)

        for j in range(n):
            for a, beta in zip(nodes, weights):
                x = (1 + a) * step / 2
                w = beta * step / 2
                f = shape(j, x)
                s = shape(j, x, curvature)
                M += w * 7850 * b * h * np.outer(f, f)
                K += w * 210e9 * b * h**3 / 12 * np.outer(s, s)
                loads -= w * 7850 * b * h * 9.81 * f
        anchor = point(r)
        M += m * np.outer(anchor, anchor)
        loads -= 9.81 * m * anchor
        return point

    primary = span(
        np.vstack((zero, zero, eye[: 2 * n])), 0.380, 0.05, 0.005, 2.19, 0.380
    )
    link = primary(0.380 - offset)
    if k:
        slip = eye[-1] - link
        K += k * np.outer(slip, slip)
        link = eye[-1]
    for branch in (1, 2):
        start = 2 * branch * n
        span(
            np.vstack((link, zero, eye[start : start + 2 * n])),
            0.25,
            0.032,
            0.002,
            weight,
            spacing,
        )
    lam, shape = eigh(K, M, subset_by_index=(0, 3), driver="gvx")
    at_tip = primary(0.38)
    # The antisymmetric modes are orthogonal to symmetric hub loading.
    participation = np.abs(at_tip @ shape)
    visible = participation > np.max(participation) * 1e-5
    if visible.sum() < 2:
        raise ValueError("Incomplete modal basis")
    f = np.sqrt(lam[visible][:2]) / (2 * np.pi)
    y = solve(K, loads, assume_a="pos")
    w = 2 * np.pi * 8.0
    D = 0.0026 * (w * M + K / w)
    x = solve(K - w * w * M + 1j * w * D, at_tip)
    return dict(
        n=n,
        arm=spacing,
        mass=weight,
        inset=offset,
        stiffness=k,
        frequencies=f.tolist(),
        staticTip=float(at_tip @ y),
        real=float(at_tip @ x.real),
        imag=float(at_tip @ x.imag),
    )


cases = [
    trial(*values)
    for values in product([6, 12], [0.16, 0.25], [0.08, 0.34], [0, 0.137], [0, 20000])
]
(ROOT / "data/branch.json").write_text(json.dumps(cases, indent=2) + "\n")
print(len(cases), "cases")
