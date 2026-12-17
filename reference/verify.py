"""Independent assembly by quadrature, affine shape gradients and adaptive ODE integration."""
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
import scipy as sp
from scipy.integrate import solve_ivp
from scipy.linalg import eigh
from numpy.polynomial import Polynomial
from numpy.polynomial.legendre import leggauss

ROOT = Path(__file__).resolve().parents[1]
out = ROOT / "reports"
subprocess.run(["node", "scripts/reference.ts"], check=True, cwd=ROOT)
data = json.loads((out / "runs/ref-input.json").read_text(encoding="utf-8"))
checks, details = [], {}


def test(label, value, limit):
    checks.append(dict(name=label, value=float(value), limit=limit, passed=bool(0 <= value <= limit)))


def rel(x, exact):
    return abs(x / exact - 1)


def beam_result(row):
    n = row["n"]
    h = row["L"] / n
    xi = Polynomial([0, 1])
    N = [1 - 3 * xi**2 + 2 * xi**3, h * xi * (1 - xi)**2, 3 * xi**2 - 2 * xi**3, h * xi**2 * (xi - 1)]
    xi_q, weights = leggauss(5)
    size = 2 * (n + 1)
    b = row["w"]
    t = row["t"]

    def build(diff):
        B = np.array([a.deriv(diff)((xi_q + 1) / 2) / h**diff for a in N])
        local = h * 0.5 * (B * weights) @ B.T
        system = np.zeros((size, size))
        for i in range(0, size - 2, 2):
            system[i:i + 4, i:i + 4] += local
        return system[2:, 2:]

    K = build(2) * row["E"] * b * t**3 / 12
    M = build(0) * row["rho"] * b * t
    M[-2, -2] += row["tip"]
    f = np.zeros(n * 2)
    f[-2] = -12
    hz = np.sqrt(eigh(K, M, eigvals_only=True)[:4]) / (2 * np.pi)
    pcr = eigh(K, build(1), eigvals_only=True)[0]
    tip = np.linalg.solve(K, f)[-2]
    test(f"{n} 单元前四阶频率最大相对差", max(rel(hz, row["eigenHz"])), 2e-7)
    test(f"{n} 单元临界载荷相对差", rel(pcr, row["pcr"]), 1e-8)
    test(f"{n} 单元挠度相对差", rel(tip, row["static"]), 1e-9)
    return dict(n=n, f=hz.tolist(), pcr=float(pcr), tip=float(tip))


def solid(row):
    xyz = np.array(row["mesh"]["nodes"])
    K = np.zeros((xyz.size, xyz.size))
    e, nu = row["E"], row["nu"]
    # Voigt with engineering shear strains. Shape functions are affine on each cell.
    D = np.diag([1 - 2 * nu] * 3 + [(1 - 2 * nu) / 2] * 3)
    D[:3, :3] += nu
    D *= e / ((1 + nu) * (1 - 2 * nu))
    for tet in row["mesh"]["cells"]:
        X = np.column_stack((np.ones(4), xyz[tet]))
        volume = abs(np.linalg.det(X)) / 6
        gradients = np.linalg.inv(X)[1:, :].T
        B = np.zeros((6, 12))
        for i, (x, y, z) in enumerate(gradients):
            B[:, 3*i:3*i+3] = [[x, 0, 0], [0, y, 0], [0, 0, z], [y, x, 0], [0, z, y], [z, 0, x]]
        ids = (3 * np.asarray(tet)[:, None] + np.arange(3)).ravel()
        K[np.ix_(ids, ids)] += volume * B.T @ D @ B
    f = np.asarray(row["f"])
    u = np.zeros_like(f)
    fixed = dict(row["fixed"])
    free = sorted(set(range(len(f))) - set(fixed))
    u[list(fixed)] = list(fixed.values())
    u[free] = np.linalg.solve(K[np.ix_(free, free)], (f - K @ u)[free])
    r = K @ u - f
    test("实体位移场相对 2 范数", np.linalg.norm(u-row["u"])/np.linalg.norm(u), 1e-9)
    test("实体反力相对 2 范数", np.linalg.norm(r-row["reaction"])/np.linalg.norm(r), 1e-8)
    return dict(nodes=len(xyz), cells=len(row["mesh"]["cells"]), max_u=max(np.linalg.norm(u.reshape(-1,3), axis=1)))


def contact(rows):
    row = rows[-1]
    k = row["modulus"] * row["area"] / (2 * row["r"])

    def force(x, v):
        return k * np.maximum(0, x) * np.maximum(0, 1 + row["eta"] * v)

    def rhs(t, u):
        return [u[1], -force(*u) / row["m"]]

    def release(t, u):
        return u[0]

    release.terminal = True
    release.direction = -1
    result = solve_ivp(rhs, [0, .02], [0, -row["v"]], events=release,
                       rtol=2e-12, atol=1e-14, dense_output=True, method="DOP853")
    assert result.status == 1
    t_final = result.t_events[0][0]
    x, v = result.sol(np.linspace(0, t_final, 40001))
    peak = max(force(x, v))
    exact = dict(peak=peak, maximum=max(x), rebound=-v[-1])
    test("脚垫峰值相对差 · 38400 Hz", rel(row["peak"], peak), 0.001)
    test("脚垫最大压缩相对差 · 38400 Hz", rel(row["maximum"], max(x)), 0.001)
    test("脚垫回弹速度相对差 · 38400 Hz", rel(row["rebound"], -v[-1]), 0.001)
    return dict(exact=exact, cycles=[dict(hz=r["hz"], **{k:rel(r[k], val) for k,val in exact.items()}) for r in rows])


details["beams"] = [beam_result(r) for r in data["beams"]]
details["tet"] = solid(data["tet"])
details["pad"] = contact(data["pad"])
details["environment"] = dict(python=sys.version.split()[0], numpy=np.__version__, scipy=sp.__version__)
details["checks"] = checks
(out / "reference.json").write_text(json.dumps(details, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
lines = [
    "# 独立数值复算", "",
    f"Python {sys.version.split()[0]}，NumPy {np.__version__}，SciPy {sp.__version__}。使用同一几何、材料与边界条件，独立构造离散方程或常微分方程。此处核验数值实现，未评估实物误差。", "",
    "悬臂梁带 43 g 端质量，采用 5 点 Gauss–Legendre 积分组装刚度、一致质量和几何刚度。广义谱由 SciPy 对称特征值法求解。四面体采用独立的齐次坐标逆矩阵取得形函数梯度，组装工程剪切应变形式的 BᵀDB，输入含非零支座位移。脚垫在首次接触点开始积分，DOP853 自适应步长，分离事件截断，稠密输出上采样峰值。", "",
    "| 检查 | 误差 | 上限 | 结果 |", "|---|---:|---:|---|"]
for c in checks:
    lines.append(f"| {c['name']} | {c['value']:.6g} | {c['limit']:.2g} | {'通过' if c['passed'] else '失败'} |")
lines.extend(["", "## 独立脚垫参考与步长收敛", "",
              "| 内部频率 Hz | 力峰值差 % | 最大压缩差 % | 回弹速度差 % |", "|---:|---:|---:|---:|"])
for c in details["pad"]["cycles"]:
    lines.append(f"| {c['hz']} | {c['peak']*100:.6g} | {c['maximum']*100:.6g} | {c['rebound']*100:.6g} |")
(out / "reference.md").write_text("\n".join(lines)+"\n", encoding="utf-8")
for c in checks:
    if not c["passed"]:
        print(c)
print(sum(c["passed"] for c in checks), "/", len(checks), "independent numerical comparisons passed")
sys.exit(0 if all(c["passed"] for c in checks) else 1)
