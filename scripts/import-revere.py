"""Reproduce the SI gauge CSV from NOAA's original benchmark #3 archive."""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

URL = "https://nctr.pmel.noaa.gov/benchmark/Solitary_wave/tsunami3_runup.zip"
DIGEST = "b1eb73cbca75d7bb1430374e5a94aaf0abba0ce7a57b3e23fe9e67da943a85cb"
OUTPUT = Path(__file__).resolve().parents[1] / "data" / "experiments" / "revere-1995.csv"


def convert(data: bytes) -> str:
    if sha256(data).hexdigest() != DIGEST:
        raise ValueError("Source archive differs from the 1995 data release used here")
    records = ["case,t_s,G4_m,G5_m,G6_m,G7_m,G8_m,G9_m,G10_m"]
    with ZipFile(BytesIO(data)) as archive:
        for wave in "abc":
            count = 0
            for text in archive.read(f"ts3{wave}.txt").decode("ascii").splitlines():
                row = text.split()
                if len(row) != 8 or not row[0][0].isdigit():
                    continue
                count += 1
                if abs(float(row[0]) - 265 - count / 20) > 1e-6:
                    raise ValueError("Unexpected sampling time")
                records.append(",".join([wave, *row]))
            if count != 600:
                raise ValueError("Incomplete gauge record")
    return "\n".join(records) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, epilog=URL)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    csv = convert(args.archive.read_bytes())
    if args.check:
        if OUTPUT.read_text(encoding="ascii") != csv:
            raise SystemExit("CSV differs from the verified archive")
    else:
        OUTPUT.write_text(csv, encoding="ascii", newline="\n")
    print(f"{OUTPUT.name}: 3 cases x 600 samples, 7 gauges")
