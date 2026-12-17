"""Discretize the continuous-time lateral dynamics separately in SciPy."""
from pathlib import Path
from itertools import product
import json
import numpy as np
import scipy
from scipy.linalg import expm, solve_discrete_are

def solve(speed, dt, fraction, rate=12, L=.62):
    rows = [[0, -speed, -fraction*speed, 0], [0, 0, speed/L, 0],
            [0, 0, -rate, rate], [0, 0, 0, 0]]
    block = expm(np.array(rows) * dt)
    a, b = block[:3, :3], block[:3, 3:]
    q, r = np.diag([3, 3, .23]), np.eye(1)
    p = solve_discrete_are(a, b, q, r)
    k = np.linalg.solve(r + b.T @ p @ b, b.T @ p @ a)
    rho = np.max(np.abs(np.linalg.eigvals(a-b@k)))
    return dict(speed=speed,dt=dt,fraction=fraction, matrix=block[:3, :].ravel().tolist(),
                gain=k.ravel().tolist(), P=p.ravel().tolist(), spectralRadius=rho)

rows = [solve(*args) for args in product([.5, 1, 2.5, 4, 8], [1/30, 1/60, 1/90], [.5,.54])]
out = dict(scipy=scipy.__version__,cases=rows)
path = Path(__file__).resolve().parents[1] / 'data' / 'bicycle.json'
path.write_text(json.dumps(out,indent=2)+'\n', encoding='utf-8')
