"""Read the published EuRoC Vicon tables without fetching the image streams.
Use the outer ZIP central index then CRC-check each selected inner record.
Requires Range support and a stored DEFLATE block near the directory. Local
unzipped mav0 directories in .local/euroc/<sequence> are also accepted.
"""

import hashlib
import io
import json
import re
import struct
import time
import zipfile
import zlib
from pathlib import Path
from urllib.request import Request, urlopen

url = "https://www.research-collection.ethz.ch/server/api/core/bitstreams/%s/content"
names = ["02ecda9a-298f-498b-970c-b7c44334d880", "ea12bc01-3677-4b4c-853d-87c7870b8c44"]
folder = Path(__file__).resolve().parents[1] / ".local/euroc"
folder.mkdir(parents=True, exist_ok=True)


class Remote(io.RawIOBase):
    def __init__(self, room):
        self.id = names[room - 1]
        self.pos = 0
        self.size = 0
        self.label = room
        self.ranges = {}
        cache = folder / ("v" + str(room) + ".size")
        if cache.exists():
            self.size = int(cache.read_text())
        else:
            self.fetch(None, 131072)
            cache.write_text(str(self.size))

    def fetch(self, start, end):
        assert (
            start is None or 0 <= start < end <= self.size and end - start <= 20000000
        )
        arg = f"{start}-{end - 1}" if start is not None else f"-{end}"
        for attempt in range(3):
            try:
                req = Request(
                    url % self.id,
                    headers={
                        "Range": "bytes=" + arg,
                        "Accept-Encoding": "identity",
                        "User-Agent": "Mozilla/5.0",
                    },
                )
                with urlopen(req, timeout=25) as r:
                    if r.status != 206:
                        raise RuntimeError(r.status)
                    a, b, n = map(int, re.findall(r"\d+", r.headers["Content-Range"]))
                    if start is not None and (a != start or b != end - 1):
                        raise OSError("Wrong range")
                    if self.size and n != self.size:
                        raise OSError("Remote changed")
                    raw = r.read(b - a + 1)
                    if len(raw) != b - a + 1:
                        raise OSError("Short range")
                    self.size = n
                    self.ranges[a] = raw
                    (folder / f"V{self.label}_{a}-{b + 1}.chunk").write_bytes(raw)
                    return
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(0.4 * (attempt + 1))

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, n, w=0):
        self.pos = [0, self.pos, self.size][w] + n
        if self.pos < 0:
            raise ValueError
        return self.pos

    def read(self, size=-1):
        a = self.pos
        b = self.size if size < 0 else min(self.size, a + size)
        if b <= a:
            return b""
        for f in folder.glob(f"V{self.label}_*-*.chunk"):
            i, j = map(int, f.stem.split("_")[1].split("-"))
            if i <= a and j >= b:
                if i not in self.ranges:
                    self.ranges[i] = f.read_bytes()
                self.pos = b
                return self.ranges[i][a - i : b - i]
        left = max(0, min(a, self.size - 131072))
        self.fetch(left, min(self.size, max(left + 131072, b + 4096)))
        self.pos = b
        return self.ranges[left][a - left : b - left]


def span(r, x, start, end, verify):
    r.seek(x.header_offset)
    _, _, _, _, _, _, _, _, _, n, m = struct.unpack("<4s5H3I2H", r.read(30))
    offset = x.header_offset + 30 + n + m
    a = max(0, start)
    b = min(end, x.compress_size)
    r.seek(offset + a)
    raw = r.read(b - a)

    def unpack(i):
        d = zlib.decompressobj(-15)
        data = d.decompress(raw[i:], 64 * 1024 * 1024)
        if verify(data, d.eof and not d.unused_data):
            return data

    if not a:
        return unpack(0)
    for i in range(len(raw) - 5):
        # Stored DEFLATE blocks start with a byte-aligned length and complement.
        if (
            raw[i] != 0
            or raw[i + 1] + raw[i + 3] != 255
            or raw[i + 2] + raw[i + 4] != 255
        ):
            continue
        try:
            data = unpack(i)
            if data:
                return data
        except zlib.error:
            pass
    raise ValueError("No independent block in selected interval")


def unpack_member(data, f):
    name = f.filename.encode("ascii")
    i = data.find(name)
    while i >= 30:
        if data[i - 30 : i - 26] == b"PK\x03\x04":
            n, m = struct.unpack("<HH", data[i - 4 : i])
            raw = data[i + n + m : i + n + m + f.compress_size]
            if f.compress_type == 8:
                raw = zlib.decompress(raw, -15)
            if len(raw) != f.file_size or zlib.crc32(raw) != f.CRC:
                raise ValueError(f.filename + " CRC error")
            return raw
        i = data.find(name, i + 1)
    raise ValueError(f.filename + " missing")


def tables(seq):
    if not re.fullmatch(r"V[12]_0[123]_(?:easy|medium|difficult)", seq):
        raise ValueError("Invalid EuRoC sequence")
    wanted = [
        "mav0/" + a + "/" + b
        for a in ["imu0", "vicon0", "state_groundtruth_estimate0"]
        for b in ["data.csv", "sensor.yaml"]
    ]
    path = folder / seq
    if not all((path / name).exists() for name in wanted):
        r = Remote(int(seq[1]))
        x = next(
            f
            for f in zipfile.ZipFile(r).infolist()
            if f.filename.endswith("/" + seq + ".zip")
        )
        length = x.compress_size
        tail = span(r, x, length - 2097152, length, lambda data, eof: eof)
        last = zipfile.ZipFile(io.BytesIO(tail))
        members = [last.getinfo(n) for n in wanted]
        raw = [tail]
        remaining = [f for f in members if f.header_offset < 0]
        while remaining:
            a = remaining[0]
            # Most of the nested ZIP consists of already-compressed images and
            # stored DEFLATE blocks. Find the exact local record in a window around
            # the predicted (uncompressed) distance from the end, then verify its CRC.
            guess = length - len(tail) + a.header_offset
            for window in [2000000, 6000000]:
                try:
                    chunk = span(
                        r,
                        x,
                        guess - window,
                        guess + window + 1800000,
                        lambda d, e, member=a: member.filename.encode() in d,
                    )
                    break
                except ValueError:
                    if window == 6000000:
                        raise
            raw.append(chunk)
            before = len(remaining)
            remaining = [f for f in remaining if f.filename.encode() not in chunk]
            if len(remaining) >= before:
                raise ValueError("No progress")
        for f in members:
            target = path / f.filename
            target.parent.mkdir(parents=True, exist_ok=True)
            contents = next(
                d
                for d in raw
                if f.filename.encode() in d
                and d.find(f.filename.encode()) >= 30
                and d[
                    d.find(f.filename.encode()) - 30 : d.find(f.filename.encode()) - 26
                ]
                == b"PK\x03\x04"
            )
            target.write_bytes(unpack_member(contents, f))
    return {n: hashlib.sha256((path / n).read_bytes()).hexdigest() for n in wanted}


if __name__ == "__main__":
    import sys

    source = sys.argv[1:] or [
        "V1_02_medium",
        "V1_03_difficult",
        "V2_01_easy",
        "V2_02_medium",
        "V2_03_difficult",
    ]
    for seq in source:
        print(seq, flush=True)
        print(json.dumps(tables(seq)), flush=True)
