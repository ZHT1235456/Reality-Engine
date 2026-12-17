"""Independent integration for three-coefficient anisotropic manoeuvring cases.

Read only the fitted parameter vectors. All time histories use artificial
test forces, not field data or prescribed trajectories.
"""

import json
from itertools import product
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp
import scipy

ROOT = Path(__file__).resolve().parents[1]
cases = []
for fleet, setting, phase in product(
    ["a1", "a2", "yellow"], ["baseline", "full"], range(3)
):
    model = json.loads(
        (ROOT / "data" / "maneuver" / (fleet + ".json")).read_text(encoding="utf-8")
    )[setting]["model"]
    H = np.diag(np.asarray(model["inertia"], dtype=np.float64))
    H[1, 2] = H[2, 1] = model["swayYaw"]
    assert H[1, 2] == model["swayYaw"]
    M = np.linalg.inv(H)
    g, k = model["circulation"]
    linear = np.array(model["damping"])
    quadratic = np.array(model["quadratic"])
    alpha = np.array(model["resistance"])
    state = np.array(
        [
            0.0,
            0.0,
            -phase * 0.37,
            0.75 - phase * 0.5,
            0.21 - phase * 0.33,
            0.41 + phase * 0.25,
            0.0,
            0.0,
        ]
    )
    y = state.copy()
    forces = []
    for i in range(8):
        q = 0.57 * i + phase
        load = np.array(
            [25 * np.cos(q), 18 * np.sin(2 * q + 0.3), 13 * np.sin(1.5 * q - 0.5)]
        )
        forces.append(load.tolist())

        def func(_, y):
            theta = y[2]
            v = y[3:6]
            p = H @ v
            R = np.array(
                [[np.cos(theta), -np.sin(theta)], [np.sin(theta), np.cos(theta)]]
            )
            # Coadjoint action in planar body axes.
            W = np.array([[0.0, -v[2]], [v[2], 0.0]])
            A = np.zeros((3, 3))
            A[:2, :2] = W
            A[:2, 2] = [v[1], -v[0]]
            Q = np.array(
                [
                    [0.0, 0.0, g * v[1]],
                    [0.0, 0.0, -k * v[0]],
                    [-g * v[1], k * v[0], 0.0],
                ]
            )
            drag = v * (
                linear
                + quadratic * np.abs(v)
                + alpha * np.array([v[0] ** 2, abs(v[0]), abs(v[0])])
            )
            for x, coeff in zip([0.39, -0.39], model.get("keel", [])):
                b = np.array([0.0, 1.0, x])
                drag += coeff * abs(b @ v) * (b @ v) * b
            dv = M @ (load + A.T @ p + Q @ v - drag)
            return np.r_[R @ v[:2], v[2], dv, load @ v, drag @ v]

        sol = solve_ivp(
            func, [0, 0.25], y, rtol=2e-12, atol=1e-13, method="DOP853", max_step=0.0075
        )
        assert sol.success
        y = sol.y[:, -1]
    cases.append(
        dict(
            fleet=fleet,
            setting=setting,
            state=state[:6].tolist(),
            model=model,
            forces=forces,
            expected=y.tolist(),
        )
    )
(ROOT / "data" / "maneuver" / "reference.json").write_text(
    json.dumps(dict(scipy=scipy.__version__, cases=cases), indent=2) + "\n",
    encoding="utf-8",
)
