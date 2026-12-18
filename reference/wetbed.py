"""Read only the digitized, unordered-in-X interface samples in SPHERIC 05."""

from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile
from io import BytesIO
from urllib.request import urlopen
import json
import numpy as np

URL = "https://9449af45-2363-44f6-8b03-03b6b7c2aee5.usrfiles.com/archives/9449af_7dee085db2b841709dddbaea46035580.zip"
HASH = "45f5bb9f3c0fa54392b40745106cffb1f2573f8561afea830bcd8ab819fd5231"
TIMES = [156, 219, 281, 343, 406, 468, 531, 593]
ROOT = Path(__file__).resolve().parents[1]


def extract():
    cache = ROOT / ".local/spheric5.zip"
    cache.parent.mkdir(exist_ok=True)
    if not cache.is_file():
        with urlopen(URL, timeout=60) as res:
            blob = res.read()
    else:
        blob = cache.read_bytes()
    if sha256(blob).hexdigest() != HASH:
        raise ValueError("Unexpected SPHERIC archive")
    if not cache.is_file():
        cache.write_bytes(blob)
    groups = []
    with ZipFile(BytesIO(blob)) as z:
        for depth, count in [(18, 7), (38, 8)]:
            frames = []
            for i, t in enumerate(TIMES[:count]):
                name = f"SPHERIC_TestCase6/d{depth}_{i + 1}"
                sample = np.loadtxt(BytesIO(z.read(name)))
                if sample.shape[1] != 2 or not np.isfinite(sample).all():
                    raise ValueError(name)
                frames.append(
                    dict(time=t / 1000, sample=np.round(0.01 * sample, 7).tolist())
                )
            groups.append(dict(depth=depth, frames=frames))
    dest = ROOT / ".local/wetbed.json"
    dest.write_text(
        json.dumps(dict(url=URL, sha256=HASH, groups=groups)), encoding="utf8"
    )
    print(
        "SPHERIC",
        [(g["depth"], sum(len(f["sample"]) for f in g["frames"])) for g in groups],
    )


if __name__ == "__main__":
    extract()
