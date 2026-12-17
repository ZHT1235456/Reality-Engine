"""Independent thermodynamic check. SI, practical salinity, ITS-90."""

from itertools import product
import json
from pathlib import Path
import gsw
from CoolProp import __version__ as coolprop
from CoolProp.CoolProp import PropsSI

cases = []
for t, s in product([0, 4, 8, 12, 15, 20, 25, 30, 35], [0, 2, 5, 10, 20, 30, 35, 40]):
    sa = gsw.SR_from_SP(s)
    # Both models assume standard composition with no regional anomaly.
    rho = gsw.rho_t_exact(sa, t, 0)
    c = [gsw.sound_speed_t_exact(sa, t, p) for p in [0, 1, 6, 12]]
    row = dict(t=t, s=s, rho=rho, c=c)
    # CoolProp puts the melting point at 273.153 K. Do not force a liquid state below it.
    if s == 0 and t > 0:
        row["mu"] = PropsSI("VISCOSITY", "T", t + 273.15, "P", 101325, "Water")
    cases.append(row)
reference = dict(
    gsw=gsw.__version__, coolprop=coolprop, pressure_dbar=[0, 1, 6, 12], cases=cases
)
path = Path(__file__).resolve().parents[1] / "data" / "water.json"
path.write_text(
    json.dumps(reference, indent=2, allow_nan=False) + "\n", encoding="utf-8"
)
