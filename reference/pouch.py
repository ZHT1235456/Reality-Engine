"""Fit a capacity-normalized surface heat model without accessing 3C data.

See data/pouch-model.json and reports/pouch.md. The experimental cell's
thickness, thermal mass, geometry outside the field of view and external
heat flow are not directly measured. Never transfer this fit to the aircraft.
"""

import argparse
import hashlib
import json
import urllib.request
from pathlib import Path

import h5py
import numpy as np
from scipy.linalg import eigh_tridiagonal
from scipy.optimize import least_squares

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".local/pouch"
DATA = ROOT / "data/pouch-model.json"
SOURCE = "https://zenodo.org/api/records/17938718/files/surface_temperature_pouchcell_data_allC.h5/content"
SHA256 = "d4b2b8a53982ce6f211be0b89f5d62faceed4dc9c69ef6ca5038379cc0cd29a1"
TRAIN = ["1C_charge", "1C_discharge", "2C_charge", "2C_discharge"]
TEST = ["3C_charge", "3C_discharge"]
NOMINAL = 75.0
# The nominal capacity is exceeded in all four calibration cycles. Freeze
# one charge scale for both directions and all polarization levels.
CAPACITY = 1.055 * NOMINAL
KNOTS = np.array([0, 0.025, 0.06, 0.12, 0.22, 0.36, 0.50, 0.64, 0.80, 0.92, 1.0])
N = len(KNOTS)
NX, NY = 16, 17
HMAX = 9.0


def source():
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / "zenodo.h5"
    if not f.exists():
        req = urllib.request.Request(
            SOURCE, headers={"User-Agent": "RealityEngine/0.1 scientific verification"}
        )
        with urllib.request.urlopen(req, timeout=180) as response:
            b = response.read()
        if hashlib.sha256(b).hexdigest() != SHA256:
            raise ValueError("Unexpected Zenodo response")
        f.write_bytes(b)
    if hashlib.sha256(f.read_bytes()).hexdigest() != SHA256:
        raise ValueError("Pouch cell source hash mismatch")
    return f


def weights(n, m):
    # Piecewise-constant, area-conserving averaging from n pixels to m cells.
    a = np.arange(n) / n
    b = (np.arange(m) / m)[:, None]
    return n * np.maximum(0, np.minimum(a + 1 / n, b + 1 / m) - np.maximum(a, b))


class Run:
    def __init__(self, g, name):
        self.name = name
        self.time = g["time"][0]
        self.current = g["current"][0]
        self.voltage = g["voltage"][0]
        self.x = g["x"][0] * 0.001
        self.y = g["y"][0] * 0.001
        self.width = np.ptp(self.x) + np.mean(np.diff(self.x))
        self.height = np.ptp(self.y) + np.mean(np.diff(self.y))
        # HDF5 axes are reversed by MATLAB storage. Match lengths to x,y.
        T = g["temperature"][...].astype(np.float64).transpose(2, 1, 0)
        if T.shape != (len(self.time), len(self.y), len(self.x)):
            raise ValueError("Coordinates must correspond to temperature axes")
        if not np.all(np.diff(self.time) > 0):
            raise ValueError("Time must increase")
        self.initial = np.nanmean(T[0])
        self.mean = np.nanmean(T, axis=(1, 2))
        self.raw = T
        wx = weights(len(self.x), NX)
        wy = weights(len(self.y), NY)
        self.T = (
            wy @ np.nan_to_num(T) @ wx.T / (wy @ np.isfinite(T).astype(float) @ wx.T)
        )
        if not np.all(np.isfinite(self.T)):
            raise ValueError("Empty bins")
        self.u = []
        self.steps = []
        self.indices = []
        s = 1.0 if self.current[0] > 0 else 0.0
        for i, dt in enumerate(np.diff(self.time)):
            n = int(np.ceil(dt / HMAX))
            h = dt / n
            for j in range(n):
                I = (
                    self.current[i]
                    + (self.current[i + 1] - self.current[i]) * (j + 0.5) / n
                )
                ds = -I * h / 3600 / CAPACITY
                self.steps.append([h, I / NOMINAL, np.clip(s + ds / 2, 0, 1)])
                self.u.append(
                    self.voltage[i]
                    + (self.voltage[i + 1] - self.voltage[i]) * (j + 0.5) / n
                )
                s += ds
            self.indices.append(len(self.steps) - 1)
        self.steps = np.array(self.steps)
        self.u = np.array(self.u)
        self.indices = np.array(self.indices)
        self.s = s
        h, c, z = self.steps.T
        G = np.stack([np.interp(z, KNOTS, k) for k in np.eye(N)], axis=1)
        self.G = G
        self.a = G * ((c * c) * 0.001)[:, None]
        self.b = G * (c * 0.001)[:, None]

    def save(self):
        attrs = {
            "time": self.time.tolist(),
            "current": self.current.tolist(),
            "voltage": self.voltage.tolist(),
            "x": self.x.tolist(),
            "y": self.y.tolist(),
            "width": self.width,
            "height": self.height,
            "initial": self.initial,
            "name": self.name,
        }
        (CACHE / (self.name + ".json")).write_text(json.dumps(attrs), "utf8")
        self.raw.astype("<f4").tofile(CACHE / (self.name + ".f32"))


def mean_forward(run, p):
    # Backward Euler for linear leakage. The temperature in the source is
    # lagged one sub-step. Columns of J are exact sensitivities of this map.
    a, b = run.a @ p[:N], run.b @ p[N : 2 * N]
    lam, beta = p[-2] * 0.001, p[-1] * 0.01
    T0 = T = run.initial
    y = np.zeros(len(p))
    vals = np.empty(len(run.steps))
    J = np.zeros((len(run.steps), len(p)))
    for i, h in enumerate(run.steps[:, 0]):
        eta = np.exp(-beta * (T - 23.0))
        rev = (T + 273.15) / 296.15
        H = a[i] * eta
        gain = 1 / (1 + h * lam)
        y *= gain * (1 + h * (-beta * H + b[i] / 296.15))
        y[:N] += gain * h * eta * run.a[i]
        y[N : 2 * N] += gain * h * rev * run.b[i]
        y[-1] -= gain * h * H * (T - 23.0) * 0.01
        T += h * gain * (H + b[i] * rev - lam * (T - T0))
        y[-2] -= gain * h * (T - T0) * 0.001
        vals[i] = T
        J[i] = y
    return vals[run.indices], J[run.indices]


def fit_mean(runs):
    p0 = np.r_[np.full(N, 2.5), np.zeros(N), 0.18, 2.6]
    # Mild quadratic regularization of the heat-vs-charge functions. The
    # Jacobian of these terms is constant. No fitted time trajectories.
    W = np.zeros((2 * (N - 2) + 3, len(p0)))
    smooth = np.diff(np.eye(N), n=2, axis=0) * 0.038
    smooth[0] *= 0.2
    for i in range(2):
        W[i * (N - 2) : (i + 1) * (N - 2), i * N : (i + 1) * N] = smooth
    W[-3, 0] = 0.007
    W[-2, N] = 0.007
    W[-1, -1] = 0.17

    def evaluate(p):
        e = []
        J = []
        for run in runs:
            T, D = mean_forward(run, p)
            w = np.sqrt(50 / len(T))
            e.append((T - run.mean[1:]) * w)
            J.append(D * w)
        return np.concatenate([*e, W @ (p - p0)]), np.vstack([*J, W])

    out = least_squares(
        lambda p: evaluate(p)[0],
        p0,
        jac=lambda p: evaluate(p)[1],
        bounds=(
            np.r_[np.zeros(N), np.full(N, -40), 0.001, 0],
            np.r_[np.full(N, 65), np.full(N, 40), 2.0, 12.0],
        ),
        max_nfev=100,
    )
    if not out.success:
        raise RuntimeError(out.message)
    print("Fit (mK/s)", np.round(out.x, 4), "cost", out.cost)
    for run in runs:
        e = mean_forward(run, out.x)[0] - run.mean[1:]
        print(
            run.name, "mean RMS and max K", np.sqrt((e * e).mean()), np.max(np.abs(e))
        )
    return out.x


def read(names):
    with h5py.File(source(), "r") as f:
        return [Run(f[name], name) for name in names]


def enthalpy(run, p):
    lam = p[N] * 1e-3
    inv_C = p[N + 1] * 1e-3
    tau = p[N + 2] * 60
    Vn = run.G @ p[:N]
    watts = (Vn - run.u) * (run.steps[:, 1] * NOMINAL)
    loads = watts * inv_C
    temp = surface = 0.0
    dy = np.zeros_like(p)
    ds = np.zeros_like(p)
    result = []
    sens = []
    for i, h in enumerate(run.steps[:, 0]):
        m = h / (1 + lam * h)
        temp += m * (loads[i] - lam * temp)
        dy *= 1 - m * lam
        dy[:N] += m * inv_C * run.steps[i, 1] * NOMINAL * run.G[i]
        dy[N] -= m * temp * 1e-3
        dy[N + 1] += m * watts[i] * 1e-3
        v = h / (h + tau)
        old = surface
        surface += v * (temp - surface)
        ds += v * (dy - ds)
        ds[N + 2] += (old - temp) * v * 60 / (h + tau)
        result.append(surface)
        sens.append(ds.copy())
    return np.array(result)[run.indices] + run.initial, np.array(sens)[run.indices]


def fit_enthalpy(runs):
    p0 = np.r_[3.25 + 0.84 * KNOTS, 0.24, 0.65, 0.8]
    W = np.zeros((N - 2, len(p0)))
    W[:, :N] = np.diff(np.eye(N), n=2, axis=0) * 1.0

    def evaluate(p):
        e = []
        J = []
        for run in runs:
            T, D = enthalpy(run, p)
            w = np.sqrt(50 / len(T))
            e.append((T - run.mean[1:]) * w)
            J.append(D * w)
        return np.concatenate([*e, W @ (p - p0)]), np.vstack([*J, W])

    out = least_squares(
        lambda p: evaluate(p)[0],
        p0,
        jac=lambda p: evaluate(p)[1],
        bounds=(
            np.r_[np.full(N, 2.5), 0.001, 0.1, 0.001],
            np.r_[np.full(N, 4.5), 2.0, 3.0, 5.0],
        ),
        max_nfev=100,
    )
    if not out.success:
        raise RuntimeError(out.message)
    print("Fit E and loss, C, lag", np.round(out.x, 5), "cost", out.cost)
    for run in runs:
        e = enthalpy(run, out.x)[0] - run.mean[1:]
        print(
            run.name, "mean RMS and max K", np.sqrt((e * e).mean()), np.max(np.abs(e))
        )
    return out.x


def transport(p, width, height):
    # Inverse length form of four side resistances and two flat-face losses.
    frac = np.exp(np.r_[p[2:6], 0])
    frac /= frac.sum()
    loss = p[6] * 0.001
    k = p[:2] * 1e-6
    edges = frac[:4] * loss * np.repeat([width, height], 2)
    back = loss * frac[-1]
    return k, edges, back


def axes(n, length, D, left, right):
    dx = length / n
    g = D / dx**2
    v = np.full(n, 2 * g)
    for i, b in [(0, left), (-1, right)]:
        v[i] = g + b / (1 + b * dx * 0.5 / D) / dx
    return eigh_tridiagonal(v, np.full(n - 1, -g))


def spectral(run, p, law):
    # Compute the exact solution of the discrete implicit linear step in the
    # separable eigenbasis, independent of the engine's 3D sparse PCG path.
    k, edge, back = transport(p, run.width, run.height)
    lx, Qx = axes(NX, run.width, k[0], edge[0], edge[1])
    ly, Qy = axes(NY, run.height, k[1], edge[2], edge[3])
    lam = ly[:, None] + lx[None, :] + back
    h, c, z = run.steps.T
    source = c * NOMINAL * (run.G @ law[:N] - run.u) * law[N + 1] * 0.001
    fx = (np.arange(NX) + 0.5) * 2 / NX - 1
    fy = (np.arange(NY) + 0.5) * 2 / NY - 1
    base = np.outer(Qy.sum(axis=0), Qx.sum(axis=0))
    slope_x = np.outer(Qy.sum(axis=0), fx @ Qx)
    slope_y = np.outer(fy @ Qy, Qx.sum(axis=0))
    weight_x = p[7] + p[8] * (2 * z - 1)
    weight_y = p[9] + p[10] * (2 * z - 1)
    tau = law[N + 2] * 60
    gain = 1 / (1 + h[:, None, None] * lam)
    power = (source * h)[:, None, None] * (
        base + weight_x[:, None, None] * slope_x + weight_y[:, None, None] * slope_y
    )
    state = 0.0
    surface = 0.0
    history = []
    for d, P, G in zip(h, power, gain):
        state = (state + P) * G
        surface = surface + (state - surface) * (d / (tau + d))
        history.append(surface)
    return Qy @ np.stack(history)[run.indices] @ Qx.T + run.initial


def fit_spatial(runs, law):
    p0 = np.array([10.0, 10.0, -1.0, -1.0, -1.0, -1.0, law[N], 0, 0, 0, 0])
    penalty = np.array([0.006, 0.006, 0.04, 0.04, 0.04, 0.04, 2.0, 0.4, 0.4, 0.4, 0.4])

    def evaluate(p):
        e = [penalty * (p - p0)]
        for r in runs:
            q = spectral(r, p, law) - r.T[1:]
            mean = q.mean(axis=(1, 2))
            gain = np.sqrt(50 / len(mean))
            e.append(mean * 0.55 * gain)
            e.append(((q - mean[:, None, None]) * gain / np.sqrt(NX * NY)).flatten())
        return np.concatenate(e)

    out = least_squares(
        evaluate,
        p0,
        bounds=(
            [1.0, 1.0, -6, -6, -6, -6, 0.01, -0.24, -0.24, -0.24, -0.24],
            [60.0, 60.0, 5, 5, 5, 5, 2.0, 0.24, 0.24, 0.24, 0.24],
        ),
        max_nfev=70,
    )
    if not out.success:
        raise RuntimeError(out.message)
    print("Fit thermal surface", np.round(out.x, 5), out.cost)
    return out.x


def fit():
    runs = read(TRAIN)
    basic = fit_mean(runs)
    p = fit_enthalpy(runs)
    transport = fit_spatial(runs, p)
    report = {}
    for r in runs:
        iso = mean_forward(r, basic)[0] - r.mean[1:]
        ent = enthalpy(r, p)[0] - r.mean[1:]
        predicted = spectral(r, transport, p)
        stats = predicted - r.T[1:]
        report[r.name] = {
            "meanBaseline": np.sqrt((iso**2).mean()),
            "meanEnthalpy": np.sqrt((ent**2).mean()),
            "binnedRMSE": np.sqrt(np.mean(stats**2)),
            "meanResidual": stats.mean(),
            "centeredRMSE": np.sqrt(
                np.mean((stats - stats.mean(axis=(1, 2), keepdims=True)) ** 2)
            ),
        }
        print(
            r.name,
            "cell and spatial K",
            report[r.name]["binnedRMSE"],
            report[r.name]["centeredRMSE"],
        )
    model = {
        "source": "https://doi.org/10.5281/zenodo.17938718",
        "sha256": SHA256,
        "calibration": TRAIN,
        "holdout": TEST,
        "nx": NX,
        "ny": NY,
        "maxStep": HMAX,
        "scaleAh": CAPACITY,
        "nominalAh": NOMINAL,
        "knots": KNOTS.tolist(),
        "baseline": basic.tolist(),
        "potential": p[:N].tolist(),
        "inverseCapacity": p[N + 1] * 0.001,
        "meanLoss": p[N] * 0.001,
        "lag": p[N + 2] * 60,
        "diffusivity": (transport[:2] * 1e-6).tolist(),
        "logits": np.r_[transport[2:6], 0].tolist(),
        "leakage": transport[6] * 0.001,
        "sourceGradient": transport[7:].tolist(),
        "train": report,
    }
    DATA.write_text(json.dumps(model, indent=2) + "\n", "utf8")


def prepare(holdout):
    model = json.loads(DATA.read_text("utf8"))
    p = np.r_[
        model["potential"],
        model["meanLoss"] * 1e3,
        model["inverseCapacity"] * 1e3,
        model["lag"] / 60,
    ]
    transport = np.r_[
        np.array(model["diffusivity"]) * 1e6,
        model["logits"][:4],
        model["leakage"] * 1e3,
        model["sourceGradient"],
    ]
    for r in read(TRAIN + (TEST if holdout else [])):
        r.save()
        spectral(r, transport, p).astype("<f8").tofile(
            CACHE / (r.name + "-spectral.f64")
        )
        mean_forward(r, np.array(model["baseline"]))[0].astype("<f8").tofile(
            CACHE / (r.name + "-baseline.f64")
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--refit", action="store_true", help="Fit only to the four calibration groups."
    )
    parser.add_argument(
        "--holdout",
        action="store_true",
        help="Read the two separate 3C groups using frozen parameters.",
    )
    args = parser.parse_args()
    if args.refit:
        fit()
    prepare(args.holdout)
