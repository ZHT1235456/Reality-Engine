"""Read corresponding frame exports with independent PNG and OpenEXR libraries.

The Narkowicz fit, exposure, 1/4096 LUT sampling and sRGB encoding are
recomputed in double precision. This checks transport and presentation,
not physical correctness of the renderer.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import OpenEXR
from PIL import Image


def check_exr(item: Path) -> dict:
    cfg = json.loads(item.with_suffix(".json").read_text(encoding="utf8"))
    with OpenEXR.File(str(item)) as img:
        px = img.channels()["RGBA"].pixels
        rgb = px[:, :, :3]
    if (
        rgb.dtype != np.float32
        or not np.isfinite(rgb).all()
        or rgb.min() < 0
        or not (px[:, :, 3] == 1).all()
    ):
        raise ValueError(f"{item}: expected finite, linear nonnegative RGBA32F, A=1")
    frame = cfg["trace"][-1]
    stats = frame["stats"]
    q = cfg["quality"]
    with Image.open(item.with_suffix(".png")) as im:
        png = np.asarray(im.convert("RGB"))
    if rgb.shape != png.shape or rgb.shape != (q["height"], q["width"], 3):
        raise ValueError(f"{item}: inconsistent resolution")
    N = q["width"] * q["height"] * frame["n"]
    n = sum(
        frame["counts"][key]
        for key in [
            "escaped",
            "roulette",
            "rejected",
            "limit",
            "order",
            "open",
            "invalid",
            "bounceLimit",
        ]
    )
    if n != N or frame["k"] != 0:
        raise ValueError(f"{item}: inconsistent trace counts")
    linear = rgb.astype(np.float64)
    x = np.clip(np.floor(np.exp2(cfg["ev"]) * linear * 4096 + 0.5) / 4096, 0, 8)
    y = np.clip((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)
    srgb = np.where(y <= 0.0031308, 12.92 * y, 1.055 * y ** (1 / 2.4) - 0.055)
    mapped = np.floor(255 * srgb + 0.5)
    diff = np.abs(mapped - png)
    m = max(np.abs(linear.mean(axis=(0, 1)) - stats["rgb"]))
    rms = abs(np.sqrt(np.mean(linear**2)) - stats["rms"])
    result = dict(
        name=item.stem,
        w=q["width"],
        h=q["height"],
        samples=frame["n"],
        ev=cfg["ev"],
        paths=N,
        linearMax=float(rgb.max()),
        rgbMeanMaxError=float(m),
        linearRMSError=float(rms),
        displayMAE=float(diff.mean()),
        unequalComponents=int(np.count_nonzero(diff)),
        displayMaxError=float(diff.max()),
        verticalFlipMAE=float(np.abs(mapped - png[::-1]).mean()),
    )
    result["passed"] = bool(m < 1e-6 and rms < 1e-6 and diff.max() == 0)
    print(
        item.name,
        "mean difference",
        m,
        "unequal components",
        result["unequalComponents"],
    )
    return result


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "images",
        nargs="+",
        type=Path,
        help="exported .exr or directory of PNG/EXR/JSON sets",
    )
    ap.add_argument("--report", type=Path)
    args = ap.parse_args()
    records = []
    for path in args.images:
        files = sorted(path.glob("*.exr")) if path.is_dir() else [path]
        if not files:
            raise ValueError(f"{path}: no frames")
        records.extend(check_exr(item) for item in files)
    if args.report:
        args.report.write_text(
            json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
        )
    if not all(d["passed"] for d in records):
        raise SystemExit("export mismatch")


if __name__ == "__main__":
    main()
