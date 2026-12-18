"""Cross-reader check on generated geometry. No dynamics from another engine."""

from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
from zipfile import ZipFile
import importlib.metadata as pkg

import numpy as np
import trimesh
from yourdfpy import URDF

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / ".local" / "exchange"
AXES = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=float)
REF = json.loads((DATA / "generated.json").read_text(encoding="utf8"))


def error(a, b):
    return float(np.linalg.norm(np.asarray(a) - b))


def tensor(t):
    return np.asarray(t).reshape(3, 3)


def integrate(parts):
    m = sum(a for a, b, c in parts)
    center = sum(a * b for a, b, c in parts) / m
    inertia = np.zeros((3, 3))
    for mass, point, I in parts:
        v = point - center
        inertia += I + mass * (np.dot(v, v) * np.eye(3) - np.outer(v, v))
    return m, center, inertia


def check_file(name, sha):
    path = DATA / name
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError(name)
    return path


def robot(row):
    name = row["model"]
    err = {}

    def record(key, v):
        err[key] = max(float(v), err.get(key, 0))

    with TemporaryDirectory() as temp:
        folder = Path(temp)
        with ZipFile(check_file(name + ".zip", row["sha256"])) as z:
            # Read only the generated URDF and the numbered attachments.
            mapping = json.loads(z.read("mapping.json"))
            for file in z.namelist():
                if file == "robot.urdf" or (
                    file.startswith("meshes/P")
                    and file[8:-4].isdigit()
                    and file.endswith(".stl")
                ):
                    dest = folder / file
                    dest.parent.mkdir(exist_ok=True)
                    dest.write_bytes(z.read(file))
        arm = URDF.load(
            str(folder / "robot.urdf"),
            load_collision_meshes=True,
            build_collision_scene_graph=True,
        )
        assert arm.validate()
        count = len(arm.scene.geometry)
        contacts = sum(len(x.collisions) for x in arm.link_map.values())
        assert count == 175 and contacts == 12
        for sample in row["samples"]:
            arm.update_cfg(
                dict(
                    zip(
                        ["J1", "J2", "J3", "J4"],
                        np.asarray(sample["q"], dtype=float),
                        strict=True,
                    )
                )
            )
            parts = []
            for i, out in enumerate(sample["world"]):
                link = "L" + str(i)
                T = arm.get_transform(link)
                record("pivot", error(AXES @ T[:3, 3], sample["origins"][i]))
                obj = arm.link_map[link].inertial
                F = T @ obj.origin
                Q = AXES @ F[:3, :3]
                center = AXES @ F[:3, 3]
                inertia = Q @ obj.inertia @ Q.T
                record("mass", abs(obj.mass - out["mass"]))
                record("center", error(center, out["center"]))
                record("inertia", error(inertia, tensor(out["inertia"])))
                parts.append((obj.mass, center, inertia))
            goal = mapping["tool"]
            pt = AXES @ (arm.get_transform(goal["link"]) @ np.r_[goal["point"], 1])[:3]
            record("tcp", error(pt, sample["tcp"]))
            mass, center, inertia = integrate(parts)
            total = sample["total"]
            record("totalMass", abs(mass - total["mass"]))
            record("totalCenter", error(center, total["center"]))
            record("totalInertia", error(inertia, tensor(total["inertia"])))
    return dict(
        model=name,
        sha256=row["sha256"],
        samples=len(row["samples"]),
        contacts=contacts,
        parts=count,
        errors=err,
    )


def scene(row):
    name = row["id"]
    doc = trimesh.load_scene(check_file(name + ".glb", row["sha256"]))
    parts = []
    invalid = []
    for obj in doc.graph.nodes_geometry:
        M, key = doc.graph[obj]
        mesh = doc.geometry[key].copy()
        mesh.merge_vertices(merge_norm=True, digits_vertex=10)
        mesh.update_faces(mesh.nondegenerate_faces(height=1.0e-12))
        if not mesh.is_volume:
            invalid.append(key)
        v = mesh.mass_properties
        R = M[:3, :3]
        parts.append((v.mass, R @ v.center_mass + M[:3, 3], R @ v.inertia @ R.T))
    assert len(parts) == row["parts"]
    volume, center, inertia = integrate(parts)
    delta = error(inertia, tensor(row["inertia"]))
    return dict(
        **row,
        invalid=invalid,
        errors=dict(
            volume=abs(volume - row["volume"]) / volume,
            center=error(center, row["center"]),
            inertia=delta / np.linalg.norm(inertia),
        ),
    )


def run():
    versions = {p: pkg.version(p) for p in ("trimesh", "yourdfpy", "numpy")}
    robots = [robot(x) for x in REF["design"]]
    scenes = [scene(x) for x in REF["scenes"]]
    root = ROOT / "reports"
    report = {"versions": versions, "robots": robots, "scenes": scenes}
    (root / "exchange.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf8"
    )
    lines = [
        "# 独立读取与坐标复核",
        "",
        "执行 `node scripts/export-check.ts` 和 `python reference/exchange.py`。本报告检查形状和数值传递，实物质量、装配公差和执行器响应尚无实测校准。原始输出的 SHA-256 和逐项误差见 [JSON](exchange.json)。",
        "",
        "## 运动链与惯量",
        "",
        "使用 [yourdfpy](https://yourdfpy.readthedocs.io/en/latest/api/yourdfpy.html) "
        + versions["yourdfpy"]
        + " 独立加载 [URDF](https://github.com/ros/urdfdom/tree/rolling/urdf_parser/src) 与关联 STL。两套文件均有 5 根连杆、4 个活动关节、175 个外观件、12 个碰撞件。Offset 为坐标压力测试，改变根位姿、上方向、关节轴和非零轴心，含一个俯仰 90° 的坐标系。每组分别测试零位、上下限和 64 个不同的关节组合，这些构型只作代数检查。工具端点为球心。",
        "",
        "| 样机 | 构型 | 轴心 m | 工具点 m | 连杆质心 m | 连杆惯量 kg·m² | 总质心 m | 总惯量 kg·m² |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in robots:
        e = r["errors"]
        lines.append(
            "| "
            + " | ".join(
                [r["model"], str(r["samples"])]
                + [
                    f"{e[k]:.3g}"
                    for k in (
                        "pivot",
                        "tcp",
                        "center",
                        "inertia",
                        "totalCenter",
                        "totalInertia",
                    )
                ]
            )
            + " |"
        )
    lines.extend(
        [
            "",
            "坐标均转换回 Y 向上，距离取 2 范数，质心惯量差取 Frobenius 范数。报告各构型的最大值。包含零位实体坐标到关节坐标的平移，外部脚本独立作平行轴求和。",
            "",
            "## 外观实体",
            "",
            "六个实验用默认步长运行到 0.25 s。使用 [Khronos 验证器](https://github.com/KhronosGroup/glTF-Validator) 检查 [GLB](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) 结构，再用 [trimesh](https://trimesh.org/trimesh.triangles.html) "
            + versions["trimesh"]
            + " 作几何和体积分检查。合并法向分缝处相同位置的顶点，取小数点后 10 位，去除高度不到 10⁻¹² m 的退化面，不修补边界和面方向。",
            "",
            "| 实验 | 零件 | 三角面 | 格式错误 / 警告 | 无效件 | 回读翻面 | 体积相对差 | 质心差 m | 惯量相对差 |",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
    )
    for r in scenes:
        e = r["errors"]
        g = r["glTF"]
        lines.append(
            f"| {r['id']} | {r['parts']} | {r['triangles']} | {g['numErrors']} / {g['numWarnings']} | {len(r['invalid'])} | {r['flips']} | {e['volume']:.3g} | {e['center']:.3g} | {e['inertia']:.3g} |"
        )
    lines.extend(
        [
            "",
            "体积和惯量按各可见零件独立闭壳、单位密度求和，重叠空间多次计入。坐标由导出节点层级得到，惯量比较总质心处矩阵。该检验不证明实体之间无干涉、网格无自交，也不能从外观反推出各执行器的真实质量。",
        ]
    )
    (root / "exchange.md").write_text("\n".join(lines) + "\n", encoding="utf8")
    for r in robots + scenes:
        print(r.get("model", r.get("id")), r["errors"])
    assert all(max(x["errors"].values()) < 1e-10 for x in robots)
    assert all(max(x["errors"].values()) < 1e-7 and not x["invalid"] for x in scenes)


if __name__ == "__main__":
    run()
