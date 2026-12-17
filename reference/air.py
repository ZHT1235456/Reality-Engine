"""Reference density calculated independently of the CIPM-2007 implementation."""
import json
from itertools import product
from pathlib import Path
from CoolProp import __version__ as version
from CoolProp.HumidAirProp import HAPropsSI

cases = []
for t,p,h in product([15, 20, 25, 27], [60000, 80000, 101325, 110000], [0, .5, 1]):
    v = HAPropsSI("Vha", "T", t+273.15, "P", p, "R", h)
    cases.append(dict(t=t,p=p,h=h,density=1/v))
reference = dict(coolprop=version,quantity="1/Vha [kg/m3]",cases=cases)
path = Path(__file__).resolve().parents[1] / "data" / "air.json"
path.write_text(json.dumps(reference,indent=2)+'\n',encoding='utf-8')
