"""Cross-read the linear result and quantify finite-shutter convergence."""

import hashlib
import itertools
import json

import numpy as np
import OpenEXR
from lens import base, display, from_png, root


def errors(d):
    x = np.abs(d)
    return {
        "mae": float(x.mean()),
        "rmse": float(np.sqrt(np.mean(d * d))),
        "maximum": float(x.max()),
        "p99": float(np.quantile(x, 0.99)),
        "bias": float(d.mean()),
    }


box = [1052, 374, 1506, 647]
x0, y0, x1, y1 = box
files = ["t1024.png", "t1024.exr"]
ref = from_png(files[0])
with OpenEXR.File(str(base / files[1])) as src:
    data = src.channels()["RGBA"].pixels
    assert (
        data.shape == (1080, 1920, 4)
        and data.dtype == np.float32
        and np.isfinite(data).all()
    )
    assert np.all(data[:, :, 3] == 1)
    pixels = errors(display(data[:, :, :3].astype(float)) - ref)
rows = []
for n in [64, 128, 256, 512]:
    name = f"t{n}.png"
    files.append(name)
    d = from_png(name) - ref
    rows.append(
        {
            "n": n,
            "frame": errors(d),
            "rotor": errors(d[y0:y1, x0:x1]),
            "body": errors(d[329:480, 806:985]),
        }
    )


def bias_16(n):
    name = f"s125-{n}.png"
    files.append(name)
    return errors(from_png(name) - from_png(f"t{n}.png"))


report = {
    "scene": "uav",
    "tick": 438,
    "hz": 480,
    "frame": 0.9125,
    "seconds": 0.008,
    "aperture": 5.6,
    "ev": 0,
    "box": box,
    "reference": 1024,
    "readback": pixels,
    "rows": rows,
    "old_vs_new": {
        n: bias_16(n) for n in [64, 256] if (base / f"s125-{n}.png").exists()
    },
}
report["files"] = {
    f: hashlib.sha256((base / f).read_bytes()).hexdigest() for f in files
}
print(pixels)
for row in rows:
    print(
        row["n"],
        [round(row[k]["rmse"], 5) for k in ["frame", "rotor", "body"]],
        row["rotor"]["maximum"],
    )
print(report["old_vs_new"])
(root / "reports" / "shutter.json").write_text(
    json.dumps(report, indent=2) + "\n", encoding="utf-8"
)
assert pixels["mae"] < 0.05 and pixels["maximum"] <= 1
for key in ["frame", "rotor"]:
    assert all(a[key]["rmse"] > b[key]["rmse"] for a, b in itertools.pairwise(rows))
