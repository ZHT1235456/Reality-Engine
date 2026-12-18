"""Re-extract only the five published experimental marks (not the model
curves) of Fig. 7 from NIST's 2009 Bullard & Garboczi paper. Run at root.
Requires pypdf. A changed PDF must be reviewed before changing the indices.
"""

import json
import sys
from hashlib import sha256
from pathlib import Path

from pypdf import PdfReader

source = Path(sys.argv[1] if len(sys.argv) > 1 else ".local/bullard.pdf")
digest = sha256(source.read_bytes()).hexdigest()
if digest != "e90c8fa27a1de8a20b8c0573bc2e141a5b405c3ec0a25319e664691f128a5730":
    raise ValueError(f"Review figure positions for PDF {digest}")
ops = PdfReader(source).pages[5].get_contents().operations


def vertex(index, operation=b"m"):
    point, op = ops[index]
    if op != operation or len(point) != 2:
        raise ValueError("Unexpected figure operator")
    return tuple(float(x) for x in point)


# Fit the axes to the intersections of long tick marks. The plot has
# a negative vertical margin below y=0. Do not use the box's lower edge.
x0, x1 = vertex(2443)[0], vertex(2463)[0]  # widths 0.00 and 0.75 mm
y0, y1 = vertex(2600)[1], vertex(2620)[1]  # heights 0 and 50 mm
for j in range(6):
    assert abs((vertex(2443 + 4 * j)[0] - x0) * 5 / (x1 - x0) - j) < 0.001
    assert abs((vertex(2600 + 4 * j)[1] - y0) * 5 / (y1 - y0) - j) < 0.001
points = []
for i in range(2331, 2371, 8):
    segments = [(vertex(t), vertex(t + 1, b"l")) for t in range(i, i + 8, 2)]
    # Stars consist of two orthogonal and two diagonal strokes.
    x = segments[1][0][0]
    y = segments[0][0][1]
    for a, b in segments:
        assert (
            abs(x - 0.5 * (a[0] + b[0])) < 0.025
            and abs(y - 0.5 * (a[1] + b[1])) < 0.025
        )
    points.append(
        {"gap_mm": (x - x0) * 0.75 / (x1 - x0), "rise_mm": (y - y0) * 50 / (y1 - y0)}
    )

result = {
    "source": "https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=861608#page=6",
    "doi": "10.1103/PhysRevE.79.011604",
    "figure": 7,
    "series": "Measured",
    "page": 6,
    "sha256": digest,
    "experiment": "O'Brien, Craig and Peyton (1968), Fig. 5c, Table II",
    "original": "https://deepblue.lib.umich.edu/bitstream/2027.42/33195/1/0000583.pdf#page=5",
    "method": "Wedge approximated as locally parallel plates. Transferred from NIST's digitization, not direct readings.",
    "liquid": "water",
    "temperature_C": 27,
    "plates": ["glass", "PTFE"],
    "advancing_deg": [14, 110],
    "interpolation_less_than_mm": 1,
    "calibration_points": 0,
    "caveat": "Figure positions retained. Last star near 0.55 mm despite description of measurements up to 0.5 mm. The reported angles are separate drop tests.",
    "points": points,
}
Path("data/capillary.json").write_text(
    json.dumps(result, indent=2) + "\n", encoding="utf-8"
)
for p in points:
    print(p)
