"""Convert Pavlov/CMU MAT aggregates to SI, preserving source row numbers."""
from collections import Counter
import csv
import hashlib
import math
from pathlib import Path

from scipy.io import loadmat


BASE = Path(__file__).resolve().parents[1] / "data" / "sand"
SOURCES = {
    "smooth": "bc1322e81af1815537fb902c4429794a01e262614cdae7f8dd3ec4c613dd1a0e",
    "grouser": "0659fdd6657f801aee6bd1ce66dcf8d4b9ab00d4cac8857e7fa9100b0a516d55",
}


def samples(kind, digest):
    source = BASE / f"all_{kind}_data.mat"
    assert hashlib.sha256(source.read_bytes()).hexdigest() == digest
    data = loadmat(source, simplify_cells=True)["all_results"]
    counts = Counter((p["Vry"], p["beta"]) for p in data)
    assert len(counts) == 9 * 7 and set(counts.values()) == {3}
    for row, p in enumerate(data, 1):
        v = p["avg_Vry"]
        nominal = p["Vry"]
        angle = p["beta"]
        assert math.isclose((v - 10) / max(10, v), p["slip"], abs_tol=1e-11)
        # The trial counter restarts on different days. Source row is the ID.
        fit = kind == "smooth" and nominal in (8, 10, 12) and angle == 0
        yield [
            kind, row, int(fit), nominal, angle, p["avg_Vx"] * 1e-3, v * 1e-3,
            math.radians(p["avg_angle"]), p["slip"], -p["avg_Fz"],
            -p["avg_Fy"], -p["avg_Fx"], -p["avg_Z"] * 1e-3,
            p["std_Fy"], p["std_Fx"], p["std_Fz"], p["std_Z"] * 1e-3,
        ]


def main():
    rows = [r for k, digest in SOURCES.items() for r in samples(k, digest)]
    assert len(rows) == 378 and sum(r[2] for r in rows) == 9
    assert all(math.isfinite(x) for r in rows for x in r[1:])
    out = BASE / "trials.csv"
    with out.open("w", encoding="utf-8", newline="") as file:
        csv_out = csv.writer(file, lineterminator="\n")
        csv_out.writerow([
            "wheel", "mat_row", "fit", "nominal_rim_mm_s", "nominal_beta_deg",
            "travel_m_s", "rim_m_s", "beta_rad", "source_slip", "load_N",
            "long_N", "lat_N", "depth_m", "std_long_N", "std_lat_N",
            "std_load_N", "std_depth_m",
        ])
        csv_out.writerows(rows)
    print(out, len(rows), hashlib.sha256(out.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
