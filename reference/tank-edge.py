"""Read-only luminance profiles of the static tank. No retouching."""

import argparse
import json
from pathlib import Path

import numpy as np
import OpenEXR


def extract(item: Path):
    with OpenEXR.File(str(item)) as img:
        pixels = next(iter(img.channels().values())).pixels
        rgb = pixels[:, :, :3].astype(np.float64)
    if rgb.shape != (720, 1280, 3) or not np.isfinite(rgb).all():
        raise ValueError("Expected a finite 1280x720 reference film")
    # Fixed band includes both sides of the old bright line. A parallel
    # strip 12 pixels lower is an interior control. Coordinates count from
    # the top-left of the viewport, excluding the control interface.
    x = np.arange(408, 843)
    y = np.rint(385 + 0.192 * (x - 405)).astype(int)
    row = y[None, :] + np.arange(-4, 5)[:, None]
    b = rgb[row, x, 2]
    f = rgb[row + 12, x, 2]
    sx = np.arange(435, 835)
    sy = np.rint(306 + 0.147 * (sx - 435)).astype(int)
    return dict(
        peak=b.max(),
        mean=b.mean(),
        lower=f.mean(),
        peakXY=rgb[391, 433, :].tolist(),
        above4=int(np.sum(b > 4)),
        above1_5=int(np.sum(b > 1.5)),
        surface=rgb[sy, sx, :].mean(axis=0).tolist(),
        profile=[
            [int(xx), int(yy), float(m.mean()), float(m.max()), float(c.mean())]
            for xx, yy, m, c in zip(x, y, b.T, f.T)
        ],
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "films",
        nargs="+",
        type=Path,
        help="WebGL camera EXRs, static balance preset, display dye, EV 0",
    )
    ap.add_argument("--report", type=Path)
    args = ap.parse_args()
    output = []
    for f in args.films:
        row = extract(f)
        print(f, row["peak"], row["mean"], row["above4"], row["lower"])
        output.append(row)
    if args.report:
        args.report.write_text(
            json.dumps(
                dict(
                    schema="re.tank.edge.1",
                    columns=["x", "y", "blueMean", "blueMax", "lowerMean"],
                    records=output,
                ),
                separators=(",", ":"),
            )
            + "\n",
            encoding="utf8",
        )


if __name__ == "__main__":
    main()
