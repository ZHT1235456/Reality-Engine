"""Verify raw bench files, convert gf and produce an independent Welch reference.
See PROPULSION_PROTOCOL.md for the frozen split, attribution and limitations.
"""

import csv
import io
import json
import hashlib
from urllib.request import urlopen
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.signal import welch

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / ".local/albaraj.zip"
LOCAL = ARCHIVE.parent / "albaraj"
URL = "https://zenodo.org/api/records/24144742/files/UAV_Propulsion_Endurance_Dataset_v1.2.0.zip/content"
DOI = "https://doi.org/10.5281/zenodo.24144742"
CHECK = "ce6312335bdfe71b4976a8bef1f2df67"
SIZE = 4096


def encode(obj, path):
    path.write_text(
        json.dumps(obj, ensure_ascii=False, indent=1, allow_nan=False) + "\n",
        encoding="utf-8",
    )


def main():
    LOCAL.mkdir(exist_ok=True, parents=True)
    if not ARCHIVE.is_file():
        with urlopen(URL, timeout=180) as f:
            content = f.read()
        if hashlib.md5(content).hexdigest() != CHECK:
            raise ValueError("Unexpected archive")
        ARCHIVE.write_bytes(content)
    with ARCHIVE.open("rb") as f:
        if hashlib.file_digest(f, "md5").hexdigest() != CHECK:
            raise ValueError("Archive checksum changed")
    with ZipFile(ARCHIVE) as z:

        def read(name):
            return z.read("UAV_Propulsion_Endurance_Dataset/" + name)

        def rows(name):
            return list(csv.DictReader(io.StringIO(read(name).decode("utf-8-sig"))))

        thrust = rows("thrust/thrust.csv")
        curves = {}
        for r in thrust:
            key = r["run_id"] + "/" + r["config"]
            curves.setdefault(key, []).append(
                [float(r["throttle_pct"]), float(r["thrust_gf"]) * 0.00980665]
            )
        if len(curves) != 11 or len(thrust) != 66:
            raise ValueError("Inconsistent thrust table")
        for d in curves.values():
            if [v[0] for v in d] != [0, 20, 40, 60, 80, 100] or d[0][1] != 0:
                raise ValueError("Unexpected sweep")
        attribution = {
            "source": DOI,
            "archiveMD5": CHECK,
            "authors": "M. S. Albaraj, S. Ahmed, S. S. A. Ali",
            "license": "CC BY 4.0",
            "version": "1.2.0",
        }
        encode(
            {
                **attribution,
                "units": ["%", "N"],
                "conversion": "gf to N times 0.00980665",
                "curves": curves,
            },
            ROOT / "data/thrust-9450.json",
        )
        items = []
        with (
            (LOCAL / "vibration.f64").open("wb") as signal,
            (LOCAL / "scipy.f64").open("wb") as ref,
        ):
            for r in rows("metadata/captures.csv"):
                raw = read(r["csv_path"])
                if hashlib.sha256(raw).hexdigest() != r["csv_sha256"]:
                    raise ValueError(r["capture_id"] + " SHA256")
                t, y = np.loadtxt(
                    io.BytesIO(raw), delimiter=",", skiprows=1, usecols=(0, 1)
                ).T
                if (
                    y.size != 50000
                    or np.max(np.abs(np.diff(t) - 0.001)) > 1e-10
                    or not np.isfinite(y).all()
                ):
                    raise ValueError(r["capture_id"] + " timebase")
                f, S = welch(
                    y.reshape(2, 25000),
                    fs=1000.0,
                    window="hann",
                    nperseg=SIZE,
                    noverlap=SIZE // 2,
                    detrend="constant",
                    return_onesided=True,
                    scaling="density",
                    average="mean",
                    axis=-1,
                )
                psd = S.mean(axis=0)
                band = np.flatnonzero((f >= 20) & (f <= 480))
                peak = band[psd[band].argmax()]
                y.astype("<f8").tofile(signal)
                psd.astype("<f8").tofile(ref)
                items.append(
                    {
                        "id": r["capture_id"],
                        "run": r["run_id"],
                        "session": int(r["session_id"]),
                        "timestamp": r["timestamp"],
                        "quality": r["quality_flag"],
                        "peakHz": float(f[peak]),
                        "bandVRMS": float(np.sqrt(psd[band].sum() * f[1])),
                        "sha256": r["csv_sha256"],
                    }
                )
        if len(items) != 87:
            raise ValueError("Unexpected capture count")
        encode(
            {
                **attribution,
                "sampleRate": 1000,
                "nfft": SIZE,
                "unit": "V",
                "items": items,
            },
            ROOT / "data/bench-welch.json",
        )
        print(
            len(thrust),
            "thrust measurements,",
            len(items),
            "accelerometer records",
            sum(x["quality"] != "NONE" for x in items),
            "flagged",
        )


if __name__ == "__main__":
    main()
