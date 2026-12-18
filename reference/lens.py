"""Numerical cross-reader for the Q-470 inspection camera.

Use the lens panel at 1920 x 1080 with the default viewport, theme and
initial state. See LENS.md for the fixed controls and ROIs. No image edits.
"""

import hashlib
import json
from importlib.metadata import version
from pathlib import Path

import numpy as np
import OpenEXR
from PIL import Image
from scipy.ndimage import sobel

root = Path(__file__).resolve().parents[1]
base = root / "reports" / "runs" / "lens"
files = ["center.png", "center.exr", "motor.png", "center28.png", "motor28.png"]


def from_png(name, directory=base):
    with Image.open(directory / name) as src:
        data = np.asarray(src)
    assert data.dtype == np.uint8 and data.shape == (1080, 1920, 4)
    assert np.all(data[:, :, 3] == 255)
    return data[:, :, :3].astype(float)


def display(a):
    # RRT+ODT fit as specified by the Three r187 display transform. Compare
    # with the mathematical sRGB exponent on CPU, including 8-bit rounding.
    c = np.array(
        [
            [0.59719, 0.35458, 0.04823],
            [0.07600, 0.90834, 0.01566],
            [0.02840, 0.13383, 0.83777],
        ]
    )
    d = np.array(
        [
            [1.60475, -0.53108, -0.07367],
            [-0.10208, 1.10813, -0.00605],
            [-0.00327, -0.07276, 1.07602],
        ]
    )
    x = (a * (1.04 / 0.6)) @ c.T
    s = (x * x + 0.0245786 * x - 0.000090537) / (
        0.983729 * x * x + 0.432951 * x + 0.238081
    )
    y = np.clip(s @ d.T, 0, 1)
    return np.rint(
        255 * np.where(y <= 0.0031308, 12.92 * y, 1.055 * y ** (1 / 2.4) - 0.055)
    )


def energy(data, x0, y0, x1, y1):
    y = data[y0:y1, x0:x1] @ np.array([0.2126, 0.7152, 0.0722])
    return float(np.mean(sobel(y, axis=1) ** 2 + sobel(y, axis=0) ** 2))


def main():
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--legacy", action="store_true", help="original 16-bit accumulator trial"
    )
    args = parser.parse_args()
    samples = base if args.legacy else base / "float32"
    png = from_png("center.png", samples)
    motor = from_png("motor.png", samples)
    with OpenEXR.File(str(samples / "center.exr")) as src:
        img = src.channels()["RGBA"].pixels
        assert (
            img.shape == (1080, 1920, 4)
            and img.dtype == (np.float16 if args.legacy else np.float32)
            and np.isfinite(img).all()
        )
        assert np.all(img[:, :, 3] == 1.0)
        linear = img[:, :, :3].astype(float)
    cpu = display(linear)
    e = np.abs(png - cpu)
    wide = from_png("center28.png", samples)
    near = from_png("motor28.png", samples)
    rois = {}
    for key, bounds in (
        ("motor", [658, 598, 741, 698]),
        ("body", [806, 329, 985, 480]),
    ):
        x = energy(png, *bounds)
        y = energy(motor, *bounds)
        u = energy(wide, *bounds)
        v = energy(near, *bounds)
        rois[key] = {
            "roi": bounds,
            "center": x,
            "focused": y,
            "ratio": y / x,
            "center28": u,
            "focused28": v,
            "ratio28": v / u,
        }
    d = {
        "scene": "uav",
        "tick": 0,
        "width": 1920,
        "height": 1080,
        "focus_mm": [1069.0, 864.2],
        "samples": 64,
        "dtype": str(img.dtype),
        "aperture": 5.6,
        "exposure_ev": 0,
        "occlusion": 1,
        "package": {k: version(k) for k in ("numpy", "scipy", "pillow", "OpenEXR")},
        "files": {
            f: hashlib.sha256((samples / f).read_bytes()).hexdigest() for f in files
        },
        "minimum": float(linear.min()),
        "maximum": float(linear.max()),
        "over_white": int((linear > 1.0).sum()),
        "channels": e.size,
        "mae": float(e.mean()),
        "rmse": float(np.sqrt(np.mean(e * e))),
        "max_abs": float(e.max()),
        "inverted_mae": float(np.abs(png - cpu[::-1]).mean()),
        "regions": rois,
        "pilot_f56": rois["motor"]["ratio"] > 1.2 and rois["body"]["ratio"] < 0.8,
        "new_f28": rois["motor"]["ratio28"] > 1.2 and rois["body"]["ratio28"] < 0.8,
        "stronger": rois["motor"]["ratio28"] > rois["motor"]["ratio"] > 1.0
        and rois["body"]["ratio28"] < rois["body"]["ratio"] < 1.0,
    }
    print(json.dumps(d, indent=2))
    assert (
        d["over_white"] > 0
        and d["mae"] < 0.05
        and d["max_abs"] <= 1
        and d["inverted_mae"] > 5
    )
    (root / "reports" / ("lens.json" if args.legacy else "lens32.json")).write_text(
        json.dumps(d, indent=2) + "\n", encoding="utf-8"
    )
    if not d["pilot_f56"]:
        print("F5.6 pilot missed the 20% contrast gate (see report).")
    assert d["new_f28"] and d["stronger"]


if __name__ == "__main__":
    main()
