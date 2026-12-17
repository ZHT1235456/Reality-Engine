"""Prepare the public manoeuvre records for the simulator. Use --holdout after model freeze."""

from pathlib import Path
import hashlib
import io
import json
import sys
import subprocess
import zipfile
import numpy as np
import scipy.io
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".local" / "marine"
DATA = {
    "a1": (
        "tf4ym6fsvc",
        "d47c8c5b94ef2e47a0e3e9cb7492234c84a6869ed573b148db4ec3c9e7f8219f",
    ),
    "a2": (
        "ypt9mwg5nt",
        "7d75d430bd5158949e3463fcd092ca0c2ea380e74824c3ed237155c1b92924b6",
    ),
    "yellow": (
        "zhct73r8bt",
        "20d48cbb4316cf6ba182d2de3df3c9521dac530f6acebfc72d73635538108da2",
    ),
}


def archive(key):
    code, expected = DATA[key]
    path = CACHE / (code + ".zip")
    url = "https://data.mendeley.com/public-api/zip/" + code + "/download/1"
    if not path.is_file():
        CACHE.mkdir(exist_ok=True, parents=True)
        try:
            with urlopen(url, timeout=35) as f:
                data = f.read(10_000_000)
        except OSError:
            if sys.platform != "win32":
                raise
            # The public archive may not be served to urllib.
            subprocess.run(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "Invoke-WebRequest -UseBasicParsing -Uri '"
                    + url
                    + "' -OutFile '"
                    + code
                    + ".zip'",
                ],
                creationflags=subprocess.CREATE_NO_WINDOW,
                cwd=CACHE,
                check=True,
            )
            data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError(f"Changed archive for {key}. Verify version and files.")
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"{path.name} failed SHA-256")
    return zipfile.ZipFile(path)


def extract(key, holdout=False):
    cases = []
    with archive(key) as z:
        for name in sorted(z.namelist()):
            if not name.endswith(".mat"):
                continue
            if key != "yellow" and holdout != name.startswith(
                ("Validation_", "Manual ")
            ):
                continue
            data = z.read(name)
            if key == "yellow":
                arr = scipy.io.loadmat(io.BytesIO(data))[
                    "DatosExp200_u_v_t_deltaL_deltaR_r"
                ]
                if arr.shape != (16025, 6):
                    raise ValueError("Yellowfish dimensions")
                arr = arr[8000:] if holdout else arr[:8000]
                cols = ["u", "v", "t", "left", "right", "r"]
            else:
                d = scipy.io.loadmat(
                    io.BytesIO(data),
                    variable_names=[
                        "t",
                        "x",
                        "y",
                        "yaw",
                        "u",
                        "v",
                        "r",
                        "yaw_speed",
                        "fx",
                        "fy",
                        "tn",
                    ],
                )
                if "yaw_speed" in d:
                    d["r"] = d["yaw_speed"]
                cols = ["t", "x", "y", "yaw", "u", "v", "r", "fx", "fy", "tn"]
                arr = np.column_stack([d[c].ravel() for c in cols])
            if not np.isfinite(arr).all():
                raise ValueError("nonfinite " + name)
            cols_data = {k: arr[:, i].tolist() for i, k in enumerate(cols)}
            tag = (
                Path(name)
                .stem.replace("Identification_Experimental_Tests_", "ID")
                .replace("Validation_Experimental_Tests_", "V")
                .replace("Result_", "")
                .replace("FinalTest_Track_", "manual")
            )
            if key == "yellow":
                tag = "late" if holdout else "early"
            cases.append(
                dict(
                    key=key,
                    name=tag,
                    file=name,
                    sha=hashlib.sha256(data).hexdigest(),
                    **cols_data,
                )
            )
    return cases


if __name__ == "__main__":
    holdout = "--holdout" in sys.argv
    for key in DATA:
        rows = extract(key, holdout)
        dt = np.concatenate([np.diff(r["t"]) for r in rows])
        print(
            key,
            len(rows),
            "runs",
            dt.size + len(rows),
            "samples",
            np.min(dt),
            np.median(dt),
            np.max(dt),
        )
        p = CACHE / (key + ("-test" if holdout else "-train") + ".json")
        p.write_text(
            json.dumps(rows, allow_nan=False, separators=(",", ":")), encoding="utf-8"
        )
