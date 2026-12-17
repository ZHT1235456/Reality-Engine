"""Prepare the noncommercial EuRoC research tables locally for estimator V&V.
The nonlinear batch solution is not used for calibration or evaluation."""

import json
import re
from pathlib import Path

import numpy as np
from euroc import tables
from scipy.integrate import cumulative_trapezoid
from scipy.optimize import least_squares, minimize_scalar
from scipy.spatial.transform import Rotation as Rot
from scipy.spatial.transform import Slerp

root = Path(__file__).resolve().parents[1] / ".local/euroc"


def seqdata(seq):
    path = root / seq / "mav0"

    def table(name):
        f = path / name / "data.csv"
        times = np.loadtxt(f, delimiter=",", usecols=0, dtype=np.int64)
        a = np.loadtxt(f, delimiter=",")[:, 1:]
        good = np.r_[True, np.diff(times) > 0]
        if not np.all(good):
            raise ValueError("nonmonotone")
        return times, a

    imu_t, imu = table("imu0")
    pose_t, pose = table("vicon0")
    start = imu_t[0]
    i = (imu_t - start) * 1e-9
    v = (pose_t - start) * 1e-9
    m = path / "vicon0" / "sensor.yaml"
    M = np.fromstring(
        re.search(r"data: *\[([^\]]+)\]", m.read_text()).group(1), sep=","
    ).reshape((4, 4))
    u, _, r = np.linalg.svd(M[:3, :3])
    ext = Rot.from_matrix(u @ r)
    R = Rot.from_quat(pose[:, [4, 5, 6, 3]]) * ext.inv()
    p = pose[:, :3] - R.apply(M[:3, 3])
    return i, imu, v, p, R, M, pose[:, :3]


def fit(seq):
    i, imu, v, p, R, _, _ = seqdata(seq)
    Rb = Slerp(v, R)
    t = np.arange(1, i[-1] - 1, 0.03)
    w = 0.035
    delta = lambda d, t=t: (Rb(t + d - w).inv() * Rb(t + d + w)).as_rotvec() / (2 * w)
    I = cumulative_trapezoid(imu[:, :3], i, axis=0, initial=0)
    angle = lambda x: np.array([np.interp(x, i, a) for a in I.T]).T
    mean = (angle(t + w) - angle(t - w)) / (2 * w)

    def cost(d):
        e = mean - delta(d)
        return np.mean(
            np.minimum(np.sum((e - np.median(e, axis=0)) ** 2, axis=1), 0.2**2)
        )

    test = np.arange(-0.2, 0.201, 0.005)
    tau = test[np.argmin([cost(x) for x in test])]
    dt = minimize_scalar(cost, bracket=(tau - 0.005, tau, tau + 0.005)).x
    bg = np.median(mean - delta(dt), axis=0)
    mask = (i > 1) & (i < i[-1] - 1)
    Rwi = Rb(i[mask] + dt).as_matrix()
    a = imu[mask, 3:]
    # Estimate the constant accelerometer bias from low frequency velocities.
    # Integrate specific force over smooth triangular temporal kernels. The
    # integrated reference acceleration becomes a second difference of position.
    h = 0.25
    t = i[mask]

    def pos(x):
        return np.stack([np.interp(x, v - dt, p[:, k]) for k in range(3)], axis=1)

    g = np.array([0.0, 0.0, -9.80665])

    def smooth(a):
        # each rolling average drops 50 values
        for _ in range(2):
            S = np.cumsum(a, axis=0)
            a = (S[50:] - S[:-50]) / 50
        return a

    Aref = (pos(t[51:-49] - h) - 2 * pos(t[51:-49]) + pos(t[51:-49] + h)) / (h * h)
    J = smooth(Rwi)
    y = smooth(np.einsum("nij,nj->ni", Rwi, a)) + g - Aref
    opt = least_squares(
        lambda b: (y - J @ b).ravel(), np.zeros(3), loss="soft_l1", f_scale=0.05
    )
    return {
        "sequence": seq,
        "offset": dt,
        "bg": bg.tolist(),
        "ba": opt.x.tolist(),
        "angularBefore": float(np.sqrt(cost(0))),
        "angularAfter": float(np.sqrt(cost(dt))),
        "accelRms": np.sqrt(np.mean((y - J @ opt.x) ** 2, axis=0)).tolist(),
    }


def prefix_clock(seq, protocol):
    i, imu, v, _, R, _, _ = seqdata(seq)
    width = protocol["delaySearchMax"]
    # Restrict BOTH clocks before constructing interpolators. Calibration and
    # fusion are separated by a guard interval larger than the search width.
    begin = max(i[0], v[0])
    end = begin + protocol["priorWindow"]
    keep = i <= end
    i, imu = i[keep], imu[keep]
    keep = v <= end
    v, R = v[keep], R[keep]
    w = 0.045
    t = np.arange(begin + width + 0.06, end - width - 0.06, 0.02)
    r = Slerp(v, R)
    omega = (r(t - w).inv() * r(t + w)).as_rotvec() / (2 * w)
    I = cumulative_trapezoid(imu[:, :3], i, axis=0, initial=0)

    def angle(x):
        return np.array([np.interp(x, i, a) for a in I.T]).T

    def cost(d):
        e = (angle(t - d + w) - angle(t - d - w)) / (2 * w) - omega
        return np.mean(np.sum((e - e.mean(axis=0)) ** 2, axis=1))

    test = np.arange(-width, width + 0.00001, 0.005)
    tau = test[np.argmin([cost(x) for x in test])]
    best = minimize_scalar(
        cost,
        bounds=(max(-width, tau - 0.005), min(width, tau + 0.005)),
        method="bounded",
    )
    return {
        "offset": float(best.x),
        "fit": float(np.sqrt(best.fun)),
        "zero": float(np.sqrt(cost(0))),
        "excitation": float(np.linalg.norm(np.std(omega, axis=0))),
    }


def prepare(seq, offset, tag="original", exclude=0):
    i, imu, v, p, R, M, marker = seqdata(seq)
    # IMU axes B and tracker axes S. The filter consumes marker coordinates,
    # without orientation, at 1 in 20 Vicon frames. Holdout rows are not fixes.
    if exclude:
        j0 = np.searchsorted(v, max(v[0], i[0]) + exclude)
        j1 = np.searchsorted(v, i[-1] - 0.45, side="right")
        v = v - offset
    else:
        v = v - offset
        j0 = np.searchsorted(v, max(v[0], i[0]) + 1)
        j1 = np.searchsorted(v, i[-1], side="right")
    lever = M[:3, 3]
    out = root / seq / tag
    out.mkdir(exist_ok=True)
    k0 = np.searchsorted(i, v[j0], side="right") - 1
    np.column_stack((i[k0:], imu[k0:])).astype("<f8").tofile(out / "input.f64")
    # Least-squares linear velocity on only the preceding 100 ms.
    window = (v >= v[j0] - 0.1) & (v <= v[j0])
    initv = np.polyfit(v[window] - v[j0], p[window], 1)[0]
    q = R.as_quat()
    V = slice(j0, j1)
    np.column_stack((v[V], marker[V], p[V], q[V])).astype("<f8").tofile(
        out / "check.f64"
    )
    return {
        "name": seq,
        "tag": tag,
        "offset": offset,
        "initialV": initv.tolist(),
        "lever": lever.tolist(),
        "samples": int(j1 - j0),
        "imu": int(len(i) - k0),
        "files": tables(seq),
    }


if __name__ == "__main__":
    import sys

    settings = json.loads((root.parents[1] / "data/imu-protocol.json").read_text())
    test = settings["retest"]
    selected = [settings["training"]] + settings["validation"]
    if "--extra" in sys.argv:
        selected.append(test["extra"])
    if "--develop" in sys.argv:
        selected = selected[:1]
    for seq in selected:
        tables(seq)
    calib = fit(selected[0])
    records = [prepare(s, calib["offset"]) for s in selected]
    study = []
    for name in selected:
        c = prefix_clock(name, test)
        fixed = prepare(name, calib["offset"], "control", test["exclude"])
        aligned = prepare(name, c["offset"], "aligned", test["exclude"])
        assert fixed["samples"] == aligned["samples"]
        study.append({"sequence": name, "clock": c, "fixed": fixed, "aligned": aligned})
    (root / "prepared.json").write_text(
        json.dumps({"calibration": calib, "runs": records, "study": study}, indent=2),
        encoding="utf-8",
    )
    print(calib)
    print([(q["name"], q["samples"]) for q in records])
