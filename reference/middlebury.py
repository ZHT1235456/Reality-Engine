"""Fetch only the fixed rectified images for a local benchmark. No images are committed."""
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile
from hashlib import sha256
import subprocess

here = Path(__file__).resolve().parents[1]
root = here / '.local'
root.mkdir(exist_ok=True)
hashes = {
    "cones": "8daad3b8efda895d11fc63b37e1d4d4230f506dfe23d06f0489420b09f4508c4",
    "teddy": "686d35df75f2ad7e5c723992bf12bc5f7b8ad20cb58259d77d51daa45fe1620a",
}
for name, expected in hashes.items():
    archive = root / f'{name}.zip'
    if not archive.is_file():
        source = f'https://vision.middlebury.edu/stereo/data/scenes2003/newdata/{name}/{name}-ppm-2.zip'
        req = Request(source, headers={'User-Agent': 'Mozilla/5.0 RealityEngine/0.1 academic stereo test'})
        with urlopen(req, timeout=60) as stream:
            data = stream.read(2_000_000)
        assert sha256(data).hexdigest() == expected
        archive.write_bytes(data)
    if sha256(archive.read_bytes()).hexdigest() != expected:
        raise RuntimeError(f'Unexpected archive {archive}')
    with ZipFile(archive) as z:
        raw = bytearray()
        for f in ('im2.ppm','im6.ppm','disp2.pgm','disp6.pgm'):
            kind, _, data = z.read(f'{name}/{f}').partition(b'\n450 375\n255\n')
            assert len(data) == 450*375*(3 if kind == b'P6' else 1)
            raw.extend(data)
    (root / f'{name}.raw').write_bytes(raw)
if (here / 'scripts/stereo.ts').exists():
    subprocess.run(['node', 'scripts/stereo.ts'], check=True, cwd=here)
