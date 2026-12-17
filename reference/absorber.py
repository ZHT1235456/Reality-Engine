"""Extract scalar observables from Özer et al., 2015, Figs. 6 and 8 (CC BY).
No bundled PDF. See ABSORBER_PROTOCOL.md for provenance and frozen prediction.
"""

import hashlib
import json
from pathlib import Path

import numpy as np
from pypdf import PdfReader
from pypdf.generic import ContentStream
from scipy.signal import find_peaks

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / ".local/ozer.pdf"
expected = "4efbd9ec4425e97b8c980474275a0a4e928edf6cf19e4a314d99be1e642c7aa5"
if hashlib.sha256(source.read_bytes()).hexdigest() != expected:
    raise ValueError("Unexpected figure layout. Check the PDF hash.")
pdf = PdfReader(source)


def strokes(page):
    group = next(iter(pdf.pages[page - 1]["/Resources"]["/XObject"].values()))
    paths, line = [], []
    for values, op in ContentStream(group.get_object(), pdf).operations:
        if op in (b"m", b"l"):
            line.append(values)
        if op == b"S" and line:
            paths.append(np.array(line, float))
            line = []
    return paths


def frequency(page, count):
    paths = strokes(page)
    # Six grid lines at 2,4,...,12 Hz and two log ticks at 1 and 0.01 V.
    axes, ticks, blue = paths[2:5]
    grid = axes[1:13:2, 0]
    center = np.polyfit(grid, np.arange(2, 13, 2), 1)
    hz = np.polyval(center, blue[:, 0])
    decade = (ticks[-8, 1] - ticks[-12, 1]) / 2
    log_v = (blue[:, 1] - ticks[-8, 1]) / decade
    peaks, _ = find_peaks(log_v)
    modes = []
    for index in peaks[np.argsort(-log_v[peaks])]:
        f = hz[index]
        if all(abs(f - old) >= 1 for old in modes):
            modes.append(f)
        if len(modes) == count:
            break
    if len(modes) != count or not np.all(np.diff(hz) > 0):
        raise ValueError("Cannot read the expected number of peaks")
    return {
        "tracedHz": sorted(modes),
        "binnedHz": [round(5 * f) / 5 for f in sorted(modes)],
        "rulerMaxErrorHz": float(
            np.max(np.abs(np.polyval(center, grid) - np.arange(2, 13, 2)))
        ),
        "curve": np.round(np.stack([hz, 10**log_v], axis=1), 7).tolist(),
    }


def decay():
    axes, red = strokes(6)[:2]
    xmin, xmax = axes[-8, 0], axes[-7, 0]
    ymin, ymax = axes[-6, 1], axes[-8, 1]
    t = (red[:, 0] - xmin) * 5 / (xmax - xmin)
    volts = (red[:, 1] - ymin) * 2 / (ymax - ymin) - 1
    # The curve is a polyline, commonly several vertices per x coordinate.
    # Do not treat vertices as uniformly timed samples. Read one amplitude
    # per complete cycle, half the range to remove the unknown offset.
    cycles = []
    for j in range(40):
        selection = volts[(t >= j / 8) & (t < (j + 1) / 8)]
        cycles.append(np.ptp(selection) / 2)
    midpoints = (np.arange(40) + 0.5) / 8
    beta, intercept = np.polyfit(midpoints[:16], np.log(cycles[:16]), 1)
    return {
        "amplitudeV": np.round(cycles, 7).tolist(),
        "fittedCycles": 16,
        "decayPerSecond": -beta,
        "zeroAmplitudeV": np.exp(intercept),
        "estimatedDamping": -beta / (2 * np.pi * 8),
    }


out = {
    "doi": "10.1155/2015/154892",
    "attribution": "Özer et al., Shock and Vibration (2015), Figs. 6 and 8. CC BY. Digitized and reduced.",
    "sha256": expected,
    "primary": frequency(6, 1),
    "twin": frequency(7, 2),
    "ringdown": decay(),
}
(ROOT / "data/absorber.json").write_text(
    json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
print(out["primary"]["tracedHz"], out["twin"]["tracedHz"])
print(out["ringdown"]["estimatedDamping"])
