"""Independent optional check of the application's two VTK exports (vtk + numpy)."""
import argparse
from pathlib import Path

import numpy as np
from vtkmodules.util.numpy_support import vtk_to_numpy
from vtkmodules.vtkCommonCore import vtkVersion
from vtkmodules.vtkIOLegacy import vtkDataSetReader


def read(path: Path):
    reader = vtkDataSetReader()
    reader.SetFileName(str(path))
    reader.ReadAllScalarsOn()
    reader.ReadAllVectorsOn()
    reader.Update()
    assert reader.GetErrorCode() == 0, path
    grid = reader.GetOutput()
    data = grid.GetPointData()
    arrays = {data.GetArrayName(i): vtk_to_numpy(data.GetArray(i))
              for i in range(data.GetNumberOfArrays())}
    for name, values in arrays.items():
        assert len(values) == grid.GetNumberOfPoints() and np.isfinite(values).all(), name
    print(path.name, grid.GetClassName(), grid.GetNumberOfPoints(), "points")
    return grid, arrays


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fleet", type=Path)
    parser.add_argument("shore", type=Path)
    parser.add_argument("--expected-parcels", type=int)
    args = parser.parse_args()
    print("VTK", vtkVersion.GetVTKVersion())
    field, water = read(args.fleet)
    assert field.GetDimensions() == (289, 1, 289)
    assert water["source_eta_m"].shape == (289**2,)
    assert water["jet_m_s"].shape == water["orbital_m_s"].shape == (289**2, 3)
    print("Maximum direct jet speed (m/s)", np.linalg.norm(water["jet_m_s"], axis=1).max())
    grid, shore = read(args.shore)
    assert grid.GetNumberOfPolys() > 0
    assert np.isin(shore["kind"], [0, 1, 2]).all()
    assert shore["water_depth_m"].min() >= 0
    assert ((shore["aeration"] >= 0) & (shore["aeration"] <= 1)).all()
    air = shore["kind"] == 2
    assert (shore["parcel_velocity_m_s"][~air] == 0).all()
    assert (shore["projected_diameter_m"][air] > 0).all()
    if args.expected_parcels is not None:
        assert air.sum() == args.expected_parcels
    points = vtk_to_numpy(grid.GetPoints().GetData())
    assert np.isfinite(points).all()
    print("Parcels", air.sum(), "highest elevation (m)", points[air, 1].max(initial=0))


if __name__ == "__main__":
    main()
