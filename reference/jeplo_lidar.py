"""Read Livox CustomMsg. Export per-return acquisition offsets and base
coordinates without applying any ground truth poses or trajectory estimates.
Output is local numerical input, not for redistribution.
"""

from jeplo import messages, translation, lowstate
from jeplo_download import download, root
import numpy as np
import struct, sys


def decode(t, b):
    time0, n = struct.unpack_from("<QI", b, 28)
    n2 = struct.unpack_from("<I", b, 44)[0]
    if abs(t - time0 * 1e-9) > 1e-6 or len(b) != 47 + 20 * n or n2 != n or not n:
        raise ValueError(f"Unexpected CustomMsg schema {len(b)} vs {n} {n2}")
    x = np.ndarray((n, 3), dtype="<f4", buffer=b, offset=52, strides=(20, 4))
    ns = np.ndarray((n,), dtype="<u4", buffer=b, offset=48, strides=(20,))
    tags = np.ndarray((n,), dtype="u1", buffer=b, offset=65, strides=(20,))
    r = np.linalg.norm(x, axis=1)
    idx = (r >= 0.55) & (r <= 9) & (tags == 0)
    if ns.max() > 150000000:
        raise ValueError("Large scan offset")
    # Undo the known Rx(pi) mount, then swap ROS to engine coordinates.
    pts = x[idx] - translation
    y = np.c_[ns[idx] * 1e-9, pts[:, 0], -pts[:, 2], pts[:, 1]].astype("<f4")
    return n, ns.max() * 1e-9, y


def prepare(k):
    _, p = download(k)
    epoch = next(lowstate(p))[0]
    path = root / (k + "-lidar.bin")
    counts = np.zeros(4)
    last = -np.inf
    with path.open("wb") as f:
        for t, frame, b in messages(
            p, "/livox/lidar", "livox_ros_driver2/msg/CustomMsg"
        ):
            if frame != "livox_frame" or t <= last:
                raise ValueError("Bad timestamp or frame")
            last = t
            n, span, y = decode(t, b)
            counts += [1, n, len(y), span]
            f.write(struct.pack("<ddII", t - epoch, span, len(y), n))
            f.write(y.tobytes())
    print(k, counts, path.stat().st_size, "B", flush=True)


if __name__ == "__main__":
    for k in sys.argv[1:] or ["Mask2"]:
        prepare(k)
