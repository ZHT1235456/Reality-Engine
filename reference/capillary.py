"""Cross-check a vertical section with an independent collocation BVP.
Read the case inputs, solve on a different grid, then examine the TS profile.
No use of the FE solution for initializing, constraining or adapting the BVP.
"""

import json
from math import cos, pi, radians, sqrt
from pathlib import Path

import numpy as np
import scipy
from scipy.integrate import quad, solve_bvp

root = Path(__file__).resolve().parents[1]
reports = root / "reports"
cases = json.loads((reports / "meniscus.json").read_text(encoding="utf-8"))
fluid = cases["plate"]["fluid"]
scale = sqrt(fluid["sigma"] / (fluid["delta"] * fluid["g"]))


def solve(width, left, right):
    r = width / scale
    start, end = radians(left) - pi / 2, pi / 2 - radians(right)

    def equations(s, u):
        h, a = u
        return np.vstack((r * np.tan(a), r * h / np.cos(a)))

    x0 = np.linspace(0, 1, 41)
    y0 = np.zeros((2, x0.size))
    for f in np.linspace(0.125, 1, 8):

        def boundary(u, v, f=f):
            return [u[1] - f * start, v[1] - f * end]

        sol = solve_bvp(equations, boundary, x0, y0, tol=1e-8, max_nodes=20000)
        if not sol.success:
            raise ArithmeticError(sol.message)
        y0 = sol.sol(x0)
    return sol


def compare(case):
    width = case["L"]
    sol = solve(width, case["left"], case["right"])
    avg = quad(
        lambda s: float(sol.sol(s)[0]) * scale,
        0,
        1,
        epsabs=2e-15,
        epsrel=1e-11,
        limit=200,
    )[0]
    exact = (
        (cos(radians(case["left"])) + cos(radians(case["right"]))) * scale**2 / width
    )
    p = np.asarray(case["x"]) / width
    h = np.asarray(case["h"])
    y = sol.sol(p)[0] * scale
    err = (h - y) * 1e6
    # Use Gauss-Legendre in each TS interval to include interpolation error.
    q, w = np.polynomial.legendre.leggauss(8)
    xp = p[:-1, None] + 0.5 * np.diff(p)[:, None] * (q + 1)
    yh = h[:-1, None] + 0.5 * np.diff(h)[:, None] * (q + 1)
    residual = (yh - sol.sol(xp.ravel())[0].reshape(xp.shape) * scale) * 1e6
    rms = np.sqrt(np.sum(residual**2 * w * 0.5 * np.diff(p)[:, None]))
    return {
        "gap_mm": width * 1e3,
        "angles": [case["left"], case["right"]],
        "collocation_nodes": sol.x.size,
        "relative_residual": float(np.max(sol.rms_residuals)),
        "mean_difference_um": 1e6 * (avg - exact),
        "ts_mean_difference_um": 1e6 * (case["mean"] - exact),
        "left_um": err[0],
        "right_um": err[-1],
        "max_node_um": float(np.max(abs(err))),
        "profile_rms_um": rms,
        "gauss_max_um": float(np.max(abs(residual))),
        "h_ref": y.tolist(),
    }


def main():
    rows = [compare(case) for case in cases["profiles"]]
    doc = [
        "# 平行板间完整液面与独立边值解",
        "",
        f"SciPy {scipy.__version__}，solve_bvp 残差控制配点。与 TypeScript 共用 27 °C 的密度差和表面张力，独立求平衡曲线。无体积约束，水浴外部水平面为高度零点。给定宽度和接触角后，对 41 个均匀种子点从中性壁逐级施加角度边值。8 次延续，容差 10⁻⁸。配点求解没有读取有限元高度作为初值。",
        "",
        "令毛细长度为 ℓ，s = x/L，u = h/ℓ，φ = atan(dh/dx)，则 du/ds = (L/ℓ)tanφ，dφ/ds = (L/ℓ)u/cosφ，边界角为 θ左 − π/2 与 π/2 − θ右。有限元用 180 个非均匀区间。全域 RMS 用每区间 8 个高斯点积分，含区间内线性插值误差。峰值分别在节点和这些高斯点取样。",
        "",
        "| 宽 mm | 左 / 右 ° | 自适应点 | 左误差 μm | 右误差 μm | 节点峰值 μm | 全域 RMS μm | 高斯点峰值 μm |",
        "|---:|---|---:|---:|---:|---:|---:|---:|",
    ]
    for r in rows:
        a, b = r["angles"]
        doc.append(
            f"| {r['gap_mm']:.6g} | {a} / {b} | {r['collocation_nodes']} | {r['left_um']:.6f} | {r['right_um']:.6f} | {r['max_node_um']:.6f} | {r['profile_rms_um']:.6f} | {r['gauss_max_um']:.6f} |"
        )
    maximum = max(abs(r["mean_difference_um"]) for r in rows)
    doc += [
        "",
        f"配点高度积分与竖直合力的平均高度最大差 {maximum:.4g} μm。对照仅针对中性前后壁和均匀端壁的柱形液面，不能证明四壁角隅或动力学对实验的符合程度。见[参考高度](meniscus-reference.json)和[有限元数据](meniscus.json)。",
    ]
    print("\n".join(doc[8:]))
    (reports / "meniscus-reference.md").write_text(
        "\n".join(doc) + "\n", encoding="utf-8"
    )
    obj = {"scipy": scipy.__version__, "scale": scale, "rows": rows}
    (reports / "meniscus-reference.json").write_text(
        json.dumps(obj, indent=2) + "\n", encoding="utf-8"
    )
    if maximum >= 0.0001 or any(
        r["max_node_um"] > 5 or r["profile_rms_um"] > 1 for r in rows
    ):
        raise ArithmeticError("Review profile deviations")


if __name__ == "__main__":
    main()
