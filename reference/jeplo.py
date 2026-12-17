"""Integrity-checked ROS 2 raw samples and separately scored body trajectory.
Only the frozen LowStateStamped CDR schema is supported. No ROS runtime needed.
"""

import numpy as np
from scipy.spatial.transform import Rotation as R
from scipy.ndimage import gaussian_filter1d
from scipy.signal import savgol_filter
import sqlite3, struct, sys, json
from jeplo_download import download, root

# p_L = R_LR p_R + t_LR, both use the dataset's right-handed convention.
translation = [-0.275263, 0.000458, 0.148998]
extrinsic = R.from_rotvec([np.pi, 0.0, 0.0])
clock = -0.002


def tum(p):
    m = np.loadtxt(p)
    if m.shape[1] != 8 or np.any(np.diff(m[:, 0]) <= 0) or not np.isfinite(m).all():
        raise ValueError("Invalid ground truth")
    rl = R.from_quat(m[:, 4:])
    return m[:, 0], m[:, 1:4] + rl.apply(translation), rl * extrinsic


def messages(p, topic, kind):
    db = sqlite3.connect(p.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        row = db.execute(
            "select id from topics where name=? and type=? and serialization_format=?",
            (topic, kind, "cdr"),
        ).fetchone()
        if row is None:
            raise ValueError("Unexpected topic schema")
        for (d,) in db.execute(
            "select data from messages where topic_id=? order by timestamp", row
        ):
            if d[:4] != b"\0\1\0\0":
                raise ValueError("Expected little-endian CDR")
            sec, nanos, size = struct.unpack_from("<III", d, 4)
            if nanos >= 1000000000 or size > 256 or d[15 + size] != 0:
                raise ValueError("Invalid header")
            yield sec + nanos * 1e-9, d[16 : 15 + size].decode(), d
    finally:
        db.close()


def lowstate(p):
    for t, frame, d in messages(
        p, "/lowstate_stamped", "unitree_msgs/msg/LowStateStamped"
    ):
        if frame != "base_link" or len(d) != 1204:
            raise ValueError("Unrecognized LowStateStamped")
        imu = np.frombuffer(d, dtype="<f4", count=10, offset=52)
        # wxyz + omega + acceleration, q,dq,ddq,tau_est, then raw contact ADC channels
        joints = np.ndarray((12, 4), dtype="<f4", buffer=d, offset=108, strides=(48, 4))
        force = np.frombuffer(d, dtype="<i2", count=4, offset=1108)
        yield (t, *imu, *joints[:, 0], *joints[:, 1], *force)


def xyz(v):
    return v[:, [0, 2, 1]] * [1, 1, -1]


def interp(t, s, a):
    return np.stack([np.interp(t, s, r) for r in a.T], axis=1)


def prepare(key):
    gt, p = download(key)
    raw = np.array(list(lowstate(p)), dtype=np.float64)
    dif = np.diff(raw[:, 0])
    # Stable chronological order and keep last duplicate.
    raw = raw[np.argsort(raw[:, 0], kind="stable")]
    raw = raw[np.r_[np.diff(raw[:, 0]) > 0, True]]
    if (
        not np.isfinite(raw).all()
        or np.max(abs(np.linalg.norm(raw[:, 1:5], axis=1) - 1)) > 0.01
    ):
        raise ValueError("Invalid body IMU")
    epoch = raw[0, 0]
    raw[:, 0] -= epoch
    for j in [2, 5, 8]:
        raw[:, j : j + 3] = xyz(raw[:, j : j + 3])
    raw = raw[:, [0, 2, 3, 4, 1, *range(5, 39)]]
    raw.astype("<f8").tofile(root / (key + "-obs.f64"))
    t, a, q = tum(gt)
    t = t - epoch + clock
    r = xyz(q.as_quat()[:, :3])
    # 70ms local cubic least squares on regularized motion capture at 100 Hz.
    # No interpolation across long gaps or derivatives on segment margins.
    velocity = np.zeros_like(a)
    valid = np.zeros(len(t))
    for idx in np.split(np.arange(len(t)), np.flatnonzero(np.diff(t) > 0.024) + 1):
        if len(idx) < 12:
            continue
        ti = t[idx]
        x = np.arange(ti[0], ti[-1], 0.01)
        if len(x) < 9:
            continue
        v = savgol_filter(interp(x, ti, a[idx]), 7, 3, delta=0.01, deriv=1, axis=0)
        velocity[idx] = interp(ti, x, v)
        valid[idx] = (ti >= x[3]) & (ti <= x[-4])
    truth = np.c_[t, xyz(a), r, q.as_quat()[:, 3], xyz(velocity), valid]
    truth.astype("<f8").tofile(root / (key + "-ref.f64"))
    # Timing diagnostics exclusively. Do not shift individual evaluation sets.
    w = xyz((q[:-1].inv() * q[1:]).as_rotvec() / np.diff(t)[:, None])
    mid = t[:-1] + 0.5 * np.diff(t)
    select = (np.diff(t) < 0.024) & (mid > raw[0, 0] + 0.03) & (mid < raw[-1, 0] - 0.03)
    gf = gaussian_filter1d

    def mismatch(offset):
        u = interp(mid + offset - clock, raw[:, 0], gf(raw[:, 5:8], 7, axis=0))
        return float(
            np.sqrt(np.mean(np.sum((u - gf(w, 1.4, axis=0))[select] ** 2, axis=1)))
        )

    shifts = (
        {str(j): mismatch(j * 0.001) for j in range(-10, 11)}
        if key == "Mask2"
        else {"0": mismatch(0), "-2": mismatch(clock)}
    )
    meta = dict(
        key=key,
        sensors=len(raw),
        maxDt=float(np.max(np.diff(raw[:, 0]))),
        unordered=int(sum(dif <= 0)),
        mocap=len(t),
        gaps=int(sum(np.diff(t) > 0.024)),
        maxGap=float(np.max(np.diff(t))),
        velocity=int(valid.sum()),
        clock=clock,
        gyro=shifts,
    )
    print(meta)
    (root / (key + "-meta.json")).write_text(json.dumps(meta, indent=2))


if __name__ == "__main__":
    for key in sys.argv[1:] or ["Mask2"]:
        prepare(key)
