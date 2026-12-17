"""Download the frozen, public JEPLO ROS2 data, never redistributing recordings."""

from pathlib import Path
from urllib.request import urlopen, Request
from http.client import IncompleteRead
from urllib.error import URLError
from time import sleep
from hashlib import sha256, sha1
import sys

repo = "https://huggingface.co/datasets/ASIG-Lab/JEPLO-Dataset"
commit = "3bc26fd218df48e830af916983a108792bcea45c"
base = repo + "/resolve/" + commit + "/"
root = Path(__file__).resolve().parents[1] / ".local" / "jeplo"
files = {
    "Mask2": (
        159834112,
        "7d9fa5e8882d1bb394c83133fdadcbcb3c7a8fa76145caa2f647294c0c3ca9e2",
        265746,
        "ee9527ad63e1f385cd0711507a1e737dff5ef68e",
    ),
    "Stairs": (
        653271040,
        "c86502edc839c381da3a3248cf199e02c87a2bc525caf63d48f7c6de64a19123",
        1455283,
        "e93b41e559c9b121893c43088195aafd9466dcf5",
    ),
    "Mix": (
        788750336,
        "d634ba601e98ff847712a689e6621accea46d148cfc15cf29fda1b086fe35afc",
        1295878,
        "091b4d0ff8542e086219f7cda149d776c1be8d52",
    ),
    "Box": (
        504008704,
        "deb48b0689ec3be8c236b45fe7108eeb61a9c27d52d57a02abacbc6c9414fd91",
        1113468,
        "8d6496db4854783bbb51aec8c3e6dd167c9d0938",
    ),
}


def fetch(key, n, digest):
    target = root / Path(key).name

    def valid(p):
        if not p.exists() or p.stat().st_size != n:
            return False
        h = sha256() if len(digest) == 64 else sha1(f"blob {n}\0".encode())
        with p.open("rb") as fd:
            for a in iter(lambda: fd.read(1 << 21), b""):
                h.update(a)
        return h.hexdigest() == digest

    if not valid(target):
        print("Fetching", key, n, flush=True)
        tmp = target.with_suffix(".part")
        for attempt in range(2):
            start = tmp.stat().st_size if tmp.exists() and attempt == 0 else 0
            if start > n:
                start = 0
            with tmp.open("ab" if start else "wb") as dst:
                while start < n:
                    end = min(n, start + (12 << 20)) - 1
                    headers = {"Range": f"bytes={start}-{end}"} if n > 12 << 20 else {}
                    for retry in range(5):
                        try:
                            req = Request(base + key, headers=headers)
                            with urlopen(req, timeout=45) as res:
                                if headers and (
                                    res.status != 206
                                    or res.headers.get("Content-Range")
                                    != f"bytes {start}-{end}/{n}"
                                ):
                                    raise ValueError("Unusable HTTP range")
                                data = res.read(end - start + 2)
                            if len(data) != end - start + 1:
                                raise ValueError("Truncated range")
                            break
                        except (
                            URLError,
                            TimeoutError,
                            ConnectionError,
                            IncompleteRead,
                            ValueError,
                        ) as err:
                            print(
                                type(err).__name__, getattr(err, "code", ""), flush=True
                            )
                            if retry == 4:
                                raise RuntimeError(
                                    f"Unable to retrieve {key} {start}-{end}"
                                ) from None
                            sleep(2**retry)
                    dst.write(data)
                    dst.flush()
                    start = end + 1
                    if headers:
                        print("bytes", start, "of", n, flush=True)
            if valid(tmp):
                tmp.replace(target)
                break
        else:
            raise ValueError("Failed integrity check: " + key)
    return target


def download(group):
    n, d, s, g = files[group]
    root.mkdir(parents=True, exist_ok=True)
    name = "EIL_" + group
    gt = fetch("gt/" + name + ".txt", s, g)
    db = fetch(f"bags/{name}/{name}_0.db3", n, d)
    return gt, db


if __name__ == "__main__":
    for group in sys.argv[1:] or ["Mask2"]:
        print(*download(group))
