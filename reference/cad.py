"""Recreate the F-116 STEP and integrate native CAD surfaces before meshing.

OCCT uses mm here. Moments and areas are converted to SI at unit density.
The CAD kernel family is shared with the reader. The native surface integral
and the engine's signed tetrahedron moments are independent numerical paths.
"""

import hashlib
import json
import math
import re
from pathlib import Path
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepGProp import BRepGProp
from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
from OCP.GProp import GProp_GProps
from OCP.gp import gp_Ax2, gp_Dir, gp_Pnt
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader, STEPControl_Writer, STEPControl_AsIs

FIXTURES = Path("node_modules/occt-import-js/test/testfiles")
OUT = Path("public/models/F-116.step")


def cylinder(x, y, start, r, h):
    axis = gp_Ax2(gp_Pnt(x, y, start), gp_Dir(0, 0, 1))
    return BRepPrimAPI_MakeCylinder(axis, r, h).Shape()


def machine():
    """Original reference part with one indexing slot, through bore and pilots."""
    plate = cylinder(0, 0, 0, 58, 9)
    hub = cylinder(0, 0, 9, 24, 18)
    part = BRepAlgoAPI_Fuse(plate, hub).Shape()
    bore = cylinder(0, 0, -1, 13, 29)
    keyway = BRepPrimAPI_MakeBox(gp_Pnt(9, -3, -1), 8, 6, 29).Shape()
    tool = BRepAlgoAPI_Fuse(bore, keyway).Shape()
    part = BRepAlgoAPI_Cut(part, tool).Shape()
    for j in range(8):
        theta = math.pi * (j + 0.5) / 4
        x, y = 43 * math.cos(theta), 43 * math.sin(theta)
        for z, r, h in [(-1, 3.2, 11), (5, 5.6, 5)]:
            part = BRepAlgoAPI_Cut(part, cylinder(x, y, z, r, h)).Shape()
    part = BRepAlgoAPI_Cut(part, cylinder(-34, 5, -1, 3, 11)).Shape()
    if not BRepCheck_Analyzer(part).IsValid():
        raise ValueError("Invalid reference B-Rep")
    return part


def save(part):
    OUT.parent.mkdir(exist_ok=True, parents=True)
    writer = STEPControl_Writer()
    if writer.Transfer(part, STEPControl_AsIs) != IFSelect_RetDone:
        raise ValueError("STEP transfer")
    if writer.Write(str(OUT)) != IFSelect_RetDone:
        raise ValueError("STEP export")
    # No machine identity or varying time in this deterministic CAD fixture.
    data = re.sub(
        r"FILE_NAME\(.*?\);",
        "FILE_NAME('F-116.step','2026-12-18T00:00:00',('Reality Engine'),"
        "('Reality Engine'),'OCCT','Reality Engine','');",
        OUT.read_text(encoding="ascii"),
        flags=re.S,
    )
    data = "\n".join(row.rstrip() for row in data.splitlines()) + "\n"
    OUT.write_text(data, encoding="ascii", newline="\n")


def read(path):
    reader = STEPControl_Reader()
    if reader.ReadFile(str(path)) != IFSelect_RetDone:
        raise ValueError("Invalid input " + str(path))
    reader.TransferRoots()
    return reader.OneShape()


def properties(part):
    surface, volume = GProp_GProps(), GProp_GProps()
    BRepGProp.SurfaceProperties_s(part, surface, 1e-10)
    BRepGProp.VolumeProperties_s(part, volume, 1e-10)
    m = volume.MatrixOfInertia()
    return {
        "volume": volume.Mass() * 1e-9,
        "area": surface.Mass() * 1e-6,
        "center": [v * 1e-3 for v in volume.CentreOfMass().Coord()],
        "inertia": [m.Value(i + 1, j + 1) * 1e-15 for i in range(3) for j in range(3)],
    }


def main():
    part = machine()
    save(part)
    paths = [OUT] + [
        FIXTURES / name
        for name in [
            "rounded-cube/rounded-cube.step",
            "conical-surface/conical-surface.step",
            "cax-if/as1_pe_203.stp",
            "cube-10x10mm/Cube 10x10.stp",
            "cube-units/cube-m.step",
            "cube-units/cube-in.step",
            "cube-units/cube-mm.step",
        ]
    ]
    cases = []
    for path in paths:
        result = properties(part if path == OUT else read(path))
        if path == OUT:
            # Check keyed bore against an analytic cross-sectional calculation.
            a = 3.0
            removed = 2 * 17 * a - (
                a * math.sqrt(13**2 - a * a) + 13**2 * math.asin(a / 13)
            )
            v = (
                math.pi
                * (
                    58**2 * 9
                    + 24**2 * 18
                    - 13**2 * 27
                    - 8 * (3.2**2 * 5 + 5.6**2 * 4)
                    - 3**2 * 9
                )
                - removed * 27
            )
            assert abs(v * 1e-9 / result["volume"] - 1) < 1e-10
            result["analyticVolume"] = v * 1e-9
        cases.append(
            {
                "file": path.as_posix(),
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                **result,
            }
        )
        print(path.name, result["volume"], result["area"])
    Path("reports/cad-reference.json").write_text(
        json.dumps(cases, indent=2) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    main()
