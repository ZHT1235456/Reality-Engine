"""IAPWS R9-97 Table 3 verification. Use HEOS for density only."""

import json
from pathlib import Path
from CoolProp.CoolProp import PropsSI

root = Path(__file__).resolve().parents[1]
samples = [
    (226.50, [1.394527, 1.394711, 1.396526, 1.412733]),
    (226.50, [1.0002168, 1.375622, 1.377286, 1.391983]),
    (226.50, [1.0001683, 1.0017754, 1.338299, 1.359330]),
    (226.50, [1.0001008, 1.0010155, 1.0109906, 1.198312]),
    (589, [1.334344, 1.334494, 1.335969, 1.349101]),
    (589, [1.0001876, 1.318725, 1.320084, 1.332057]),
    (589, [1.0001456, 1.0015359, 1.287891, 1.305191]),
    (589, [1.0000871, 1.0008773, 1.0094939, 1.170231]),
    (1013.98, [1.326135, 1.326279, 1.327710, 1.340435]),
    (1013.98, [1.0001837, 1.311257, 1.312577, 1.324202]),
    (1013.98, [1.0001427, 1.0015052, 1.281529, 1.298369]),
    (1013.98, [1.0000856, 1.0008619, 1.0093267, 1.167119]),
]
rows = []
for i, (nm, values) in enumerate(samples):
    t = [0, 100, 200, 500][i % 4]
    for p, n in zip([0.1, 1, 10, 100], values):
        # Table 3 specifies the liquid branch at 0 °C, even just below the
        # nominal melting point at 0.1 MPa. Keep all other phases automatic.
        rho = PropsSI(
            "D", "T|liquid" if t == 0 else "T", 273.15 + t, "P", p * 1e6, "HEOS::Water"
        )
        rows.append(
            dict(
                celsius=t,
                pressureMPa=p,
                nm=nm,
                rho=rho,
                n=n,
                tolerance=1e-7 if n < 1.1 else 1e-6,
            )
        )
source = "https://iapws.org/public/documents/cMTlA/rindex.pdf#page=6"
base = [
    dict(
        T=t,
        rho=PropsSI("D", "T", t + 273.15, "P", 101325, "HEOS::Water"),
        air=PropsSI("D", "T", t + 273.15, "P", 101325, "HEOS::Air"),
    )
    for t in range(1, 100)
]
(root / "data/water-optics.json").write_text(
    json.dumps(dict(source=source, rows=rows, base=base), indent=2) + "\n",
    encoding="utf8",
)
print("IAPWS", len(rows), base[19])
