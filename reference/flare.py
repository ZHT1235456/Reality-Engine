"""Reproduce digitization of the FLARE single-compartment outflow in Fig. 3."""
from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen
from io import BytesIO
import json
import numpy as np
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parent.parent
URL = 'https://www.marin.nl/api/marin/downloads/get-download/7143/0/2031/block_files_2rjak7lx3gg0/H9-m_wxJMk37L3t_KQmW5qGOY6M%3D/RvtVeer_Journal%20of%20Marine%20Science%20and%20Engineering_jmse-11-01175-v3.pdf'
SHA = '8827cc5a17f27ff3600e23c42e0b6bfb790595b16ae4ea5422d61d6513c0cead'


def trace():
    path = ROOT / '.local/flare.pdf'
    if not path.exists():
        path.parent.mkdir(exist_ok=True)
        with urlopen(URL, timeout=90) as u:
            payload = u.read()
        if sha256(payload).hexdigest() != SHA:
            raise ValueError("Unexpected article version")
        path.write_bytes(payload)
    data = path.read_bytes()
    if sha256(data).hexdigest() != SHA:
        raise ValueError("Pin article revision before digitizing")
    doc = PdfReader(BytesIO(data))
    obj = doc.pages[6]['/Resources']['/XObject']['/Im8'].get_object()
    assert (obj['/Width'], obj['/Height']) == (2553, 1182)
    rgb = np.frombuffer(obj.get_data(), dtype=np.uint8).reshape(1182, 2553, 3)
    r, g, b = rgb.astype(np.int32).transpose(2, 0, 1)
    # Orange low-pass-filtered height above tank bottom. Reject the legend.
    mask = (r - b > 55) & (r - g > 45)
    mask[:300, 900:] = False
    # Axes located at pixel centers in the source image, 0..100 s, 0..250 mm.
    x = np.flatnonzero(mask.any(axis=0))
    y = np.array([np.nonzero(mask[:, i])[0].mean() for i in x])
    return (x - 172.) / 22.89, (995. - y) / 3.7


def main():
    t, h = trace()
    times = np.arange(13., 94., 1.)
    if max(np.diff(t)) > 0.65 or t[-1] < times[-1]:
        raise ValueError("Ambiguous trace")
    plateau = float(np.median(h[(t > 1) & (t < 10)]))
    # Last full second of the plateau is excluded. Opening time rounded
    # to the nearest second, based on onset in the image, not a model fit.
    dataset = {
        "source": "https://doi.org/10.3390/jmse11061175",
        "pdf": URL, "sha256": SHA,
        "credit": "R. van ’t Veer, J. van den Berg, S. Boonstra (2023), J. Mar. Sci. Eng. 11, 1175, Fig. 3, CC BY 4.0",
        "license": "https://creativecommons.org/licenses/by/4.0/",
        "method": "Adapted from the filtered orange trace, linearly interpolated across dashes, approximate. Not raw 200 Hz sensor data.",
        "period": "s", "level": "mm from tank bottom", "origin": 12.0,
        "calibration": {"t0px": 172., "t100px": 2461., "h0px": 995., "h250px": 70.},
        "plateau": round(plateau, 4), "maximumInterpolatedGap": round(float(max(np.diff(t))), 5),
        "times": times.tolist(), "height": np.round(np.interp(times, t, h), 3).tolist()
    }
    out = ROOT / "data/flare.json"
    out.write_text(json.dumps(dataset, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(len(times), 'samples, start level', plateau, 'mm, max gap', max(np.diff(t)))


if __name__ == '__main__':
    main()
