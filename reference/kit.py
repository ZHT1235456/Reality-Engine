"""Reproduce KIT tire comparison. Measured data stay outside source and executable."""
from pathlib import Path
from io import BytesIO
import json
import subprocess
import tarfile
import zipfile
import hashlib
from urllib.request import urlopen
import numpy as np
from scipy.optimize import least_squares

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local/radar-kit.tar'
URL = 'https://radar.kit.edu/radar/api/datasets/p0rr2jc5wmf0drf8/download'
ZIP_SHA256 = '5ffe1c57663f94a85c42498dcd83d875a1263858a8bd6e67970039b06ffb1353'


def tests():
    CACHE.parent.mkdir(exist_ok=True)
    if not CACHE.exists():
        with urlopen(URL, timeout=180) as response:
            data = response.read(16 * 1024**2)
        with tarfile.open(fileobj=BytesIO(data)) as bag:
            assert any(item.name.endswith('.zip') for item in bag if item.isfile())
        CACHE.write_bytes(data)
    with tarfile.open(CACHE) as bag:
        f = next(f for f in bag if f.isfile() and f.name.endswith('.zip'))
        if f.size > 5e6:
            raise ValueError('Unexpected archive size')
        payload = bag.extractfile(f).read()
    if hashlib.sha256(payload).hexdigest() != ZIP_SHA256:
        raise ValueError('Different revision. Inspect the source and splits before repeating.')
    with zipfile.ZipFile(BytesIO(payload)) as z:
        for name in z.namelist():
            if '/TDX W/' not in name or not name.endswith(('.TDA', '.TDB', '.TDX')):
                continue
            label = name.split('/')[-1]
            if '_0G_' not in label:
                continue
            text = z.read(name).decode('latin-1')
            assert 'dry' in text and 'INFLPRES' in text
            info, values = text.split('**MEASURCHANNELS')[1].split('**MEASURDATA')
            columns = [line.split() for line in info.splitlines() if line.strip() and not line.startswith('!')]
            scales = [float(c[-1]) for c in columns]
            records = np.loadtxt(BytesIO(values.split('**END')[0].encode())) * scales
            d = {c[0]: records[:, i] for i, c in enumerate(columns)}
            case = int(label.split('.')[-2].split('_')[-1])
            # Use wheel axes for the local law. TYDEX W lateral positive toward the left.
            # Positive recorded alpha corresponds to the opposite sign of the lateral force.
            a = np.deg2rad(d['SLIPANGL'] if 'SLIPANGL' in d else d['SLIPANG'])
            x = d['LONGSLIP'] / 100
            load = d['FZW']
            if not np.allclose(load, load[0]):
                raise ValueError('Nonconstant load')
            kind = label.split('_')[1]
            if kind == 'LONG':
                a[:] = 0
            yield dict(id=case, load=int(load[0]), kind=kind, file=label, x=x, a=a, fx=d['FXW'], fy=d['FYW'])


def magic(x, c):
    b, shape, peak, curvature = c
    s = b * x
    return peak * np.sin(shape * np.arctan(s - curvature * (s-np.arctan(s))))


def fit(x, y, initial):
    fit = least_squares(lambda c: magic(x, c) - y, initial, bounds=([1, 1.01, .3, -2], [60, 1.99, 1.6, 1.0]),
                        loss='soft_l1', f_scale=.04, ftol=1e-12, xtol=1e-12, max_nfev=3000)
    if not fit.success:
        raise ValueError(fit.message)
    return dict(zip('BCDE', fit.x))


def couplings(x, a, fx, fy, params):
    xcurve = list(params['long'].values())
    ycurve = list(params['side'].values())

    def residual(p):
        u = magic(x, xcurve) / np.hypot(1, p[0]*a/np.hypot(1,p[2]*x))
        v = magic(-a, ycurve) / np.hypot(1, p[1]*x)
        size = np.maximum(1, np.hypot(u/xcurve[2], v/ycurve[2]))
        return np.hstack((u/size-fx, v/size-fy))

    result = least_squares(residual, [10, 10, 10], bounds=([0, 0, 0], [60, 60, 60]), loss='soft_l1', f_scale=.04)
    return dict(bx=float(result.x[0]), by=float(result.x[1]), decay=float(result.x[2]))


def prepare():
    training = []
    held = []
    for test in tests():
        n = test['id']
        train = n in (1, 2, 5, 6, 9, 10, 13, 15, 19, 21, 22, 25, 26, 29, 30)
        (training if train else held).append(test)
    assert len(training) == len(held) == 15
    curves = {}
    for load in (1250, 4000, 6000):
        def group(k):
            return {c:np.concatenate([d[c] for d in training if d['kind']==k and d['load']==load]) for c in ['x','a','fx','fy']}
        longitudinal, lateral = group('LONG'), group('SIDE')
        a, y = lateral['a'], lateral['fy']
        crossing = np.where(np.signbit(y[:-1]) != np.signbit(y[1:]))[0]
        if crossing.size != 1:
            raise ValueError('Need one unique lateral crossing')
        j = int(crossing[0])
        bias = a[j] - y[j]*(a[j+1]-a[j])/(y[j+1]-y[j])
        law = dict(long=fit(longitudinal['x'], longitudinal['fx']/load, [10,1.8,1,.8]),
                   side=fit(bias-a, y/load, [12,1.3,1,-.1]), unaligned=fit(-a,y/load,[12,1.3,1,-.1]), bias=bias)
        combined = group('COMB')
        law['coupling'] = couplings(combined['x'], combined['a'], combined['fx']/load, combined['fy']/load, law)
        curves[load] = law
    return dict(sha256=ZIP_SHA256, curves=curves, training=[d['id'] for d in training],
                held=[{k:v.tolist() if isinstance(v,np.ndarray) else v for k,v in d.items()} for d in held])


if __name__ == '__main__':
    path = CACHE.parent/'kit-evaluation.json'
    path.write_text(json.dumps(prepare()), encoding='utf8')
    subprocess.run(['node','scripts/tires.ts'], cwd=ROOT, check=True)
