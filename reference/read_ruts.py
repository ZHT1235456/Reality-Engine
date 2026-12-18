"""Independent check of a paired dry-sand JSON record and POLYDATA export."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np


def verify(record: Path, surface: Path, point=None) -> dict:
    doc = json.loads(record.read_text("utf-8"))
    grid = doc["tracks"]
    size, dx = grid["tileSide"], grid["dx_m"]
    text = surface.read_text("utf-8").split()
    time = float(text[text.index("ASCII") - 2])
    state = {}
    frame = None
    for f in doc["frames"]:
        state.update({a["id"]: a for a in f["trackUpdates"]})
        if abs(f["time"] - time) < 1e-10:
            frame = f
            break
    if frame is None:
        raise ValueError("VTK 时间不在本次 JSON 记录中")

    # The JSON stores the control ordinates, not the visible surface.
    data = {}
    for tile in state.values():
        i, j = tile["i"] * size, tile["j"] * size
        for k, depth in enumerate(tile["d"]):
            if depth > 0:
                data[i + k // size, j + k % size] = depth

    def stencil(u, v):
        # Independent tensor interpolation, centred quadratic B-splines.
        i, j = round(u), round(v)
        du, dv = u - i, v - j
        a = [0.5 * (0.5 - du) ** 2, 0.75 - du**2, 0.5 * (0.5 + du) ** 2]
        b = [0.5 * (0.5 - dv) ** 2, 0.75 - dv**2, 0.5 * (0.5 + dv) ** 2]
        return sum(
            p * q * data.get((i + x - 1, j + z - 1), 0.0)
            for x, p in enumerate(a)
            for z, q in enumerate(b)
        )

    start, end = text.index("POINTS"), text.index("POLYGONS")
    x, y, z = np.array(text[start + 3 : end], dtype=float).reshape(-1, 3).T
    cells = np.array(text[end + 3 : text.index("POINT_DATA")], dtype=int).reshape(-1, 5)
    assert (cells[:, 0] == 4).all()
    verts = cells[:, 1:]
    assert verts.min() >= 0 and verts.max() < len(x)

    def values(key):
        i = text.index(key) + 5
        return np.array(text[i : i + len(x)], dtype=float)

    rut, virgin, control = map(
        values, ("rut_m", "virgin_height_m", "control_sinkage_m")
    )
    i = np.rint(x / dx).astype(int)
    j = np.rint(z / dx).astype(int)
    assert np.allclose(i * dx, x) and np.allclose(j * dx, z)
    np.testing.assert_allclose(
        i[verts] - i[verts[:, :1]], np.tile([0, 0, 1, 1], (len(verts), 1))
    )
    np.testing.assert_allclose(
        j[verts] - j[verts[:, :1]], np.tile([0, 1, 1, 0], (len(verts), 1))
    )
    raw = np.array([data.get(u, 0.0) for u in zip(i.tolist(), j.tolist())])
    assert np.array_equal(raw, control)
    # Every cell belongs to the VTK surface once. Check all four
    # half-cell phases, including sub-cell maxima absent at VTK vertices.
    pairs = list(zip(i.tolist(), j.tolist()))
    phase_max = []
    error = 0.0
    for a, b in [(0, 0), (0.5, 0), (0, 0.5), (0.5, 0.5)]:
        d = np.array([stencil(u + a, v + b) for u, v in pairs])
        phase_max.append(float(d.max() * 1000))
        if a == b == 0:
            error = float(np.abs(d - rut).max())

    measured = frame["values"]
    integral = float(rut[verts].mean(axis=1).sum() * dx**2 * 1e3)
    result = {
        "tick": frame["tick"],
        "time_s": time,
        "frames": len(doc["frames"]),
        "dx_m": dx,
        "tiles": len(state),
        "points": len(x),
        "faces": len(verts),
        "phase_max_mm": phase_max,
        "logged_max_mm": measured["rut"],
        "max_error_mm": abs(max(phase_max) - measured["rut"]),
        "stencil_error_m": error,
        "y_error_m": float(np.abs(virgin - rut - y).max()),
        "control_L": sum(data.values()) * dx**2 * 1e3,
        "integrated_L": integral,
        "logged_L": measured["compaction"],
    }
    if point is not None:
        x0, z0 = point
        result["probe"] = {
            "x_m": x0,
            "z_m": z0,
            "depth_mm": 1000 * stencil(x0 / dx, z0 / dx),
        }
    assert error < 1e-12 and result["y_error_m"] < 1e-12
    assert abs(integral - result["control_L"]) < 1e-8
    assert abs(integral - measured["compaction"]) < 1e-6 * (integral + 1)
    assert result["max_error_mm"] < 1e-5
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("record", type=Path)
    parser.add_argument("surface", type=Path)
    parser.add_argument("--point", type=float, nargs=2)
    parser.add_argument("--out", type=Path)
    opts = parser.parse_args()
    result = json.dumps(verify(opts.record, opts.surface, opts.point), indent=2)
    if opts.out:
        opts.out.write_text(result + "\n", encoding="utf-8")
    print(result)
