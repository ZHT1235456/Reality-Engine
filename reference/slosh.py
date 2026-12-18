"""Pressure-channel and elevation-channel post-processing, free decay.
The three experimental targets are tabulated frequencies. Pressure and
elevation traces in reports/slosh.json are simulation outputs.
"""

import json
from pathlib import Path

import numpy as np
from scipy.fft import rfft, rfftfreq
from scipy.signal import windows

root = Path(__file__).resolve().parents[1]
data = json.loads((root / "reports/slosh.json").read_text(encoding="utf-8"))
source = json.loads((root / "data/liu-slosh.json").read_text(encoding="utf-8"))
assert data["source"] == source


def spectrum(y, dt):
    """Hann-window peak over a fixed band with log quadratic interpolation."""
    y = np.asarray(y, dtype=float)
    nfft = 1 << 17
    z = np.abs(rfft(windows.hann(y.size) * (y - y.mean()), n=nfft))
    f = rfftfreq(nfft, dt)
    index = np.flatnonzero((f >= 0.25) & (f <= 2.5))
    i = index[np.argmax(z[index])]
    a, b, c = np.log(z[i - 1 : i + 2])
    frac = 0.5 * (a - c) / (a - 2 * b + c)
    return (i + frac) / (nfft * dt)


def metrics(d):
    y = np.array(d, dtype=float)
    return {
        "mae_Hz": np.mean(abs(y[:, 0] - y[:, 1])),
        "rmse_Hz": np.sqrt(np.mean((y[:, 0] - y[:, 1]) ** 2)),
        "max_Hz": np.max(abs(y[:, 0] - y[:, 1])),
        "mape_pct": 100 * np.mean(abs(y[:, 0] / y[:, 1] - 1)),
        "bias_Hz": np.mean(y[:, 0] - y[:, 1]),
    }


rows = []
for trial in data["rows"]:
    sample = trial["sample"]
    p = trial["p"]
    depth = sample["fill"]
    dt = trial["dt"]
    # Column-frequency formula is independent of the extracted peaks.
    k = np.pi / p["length"]
    reference = np.sqrt(p["g"] * k * np.tanh(k * p["depth"])) / (2 * np.pi)
    assert abs(reference - sample["reported_theory_Hz"]) < 0.0008
    row = {
        "level": depth,
        "amplitude_mm": p["amplitude"] * 1e3,
        "nx": p["nx"],
        "measured": sample["measured_Hz"],
        "analytic": trial["theory"],
        "in_vacuum": reference,
        "reference": sample["reported_theory_Hz"],
        "crossing": trial["period"]["frequency"],
        "pressure": spectrum(trial["pressure"], dt),
        "modal_fft": spectrum(trial["mode"], dt),
        "volume_error": trial["drift"],
        "pressure_xyz": trial["probe"],
    }
    rows.append(row)
main = [r for r in rows if r["nx"] == 80 and r["amplitude_mm"] == 1]
assert len(main) == 3
stats = {
    key: metrics([(r[key], r["measured"]) for r in main])
    for key in ("crossing", "pressure", "modal_fft", "analytic", "reference")
}
difference = max(abs(r["crossing"] - r["pressure"]) for r in main)
doc = [
    "# 一米有机玻璃槽的自由衰减频率",
    "",
    "[Liu 等，Water 16, 1551 (2024)，表 1]("
    + source["url"]
    + ") 报告了水中加染料、初始扰动后由压力谱识别的一阶频率。槽内长宽高 1 × 0.5 × 1 m。三项均按[事前记录的方案](../reference/SLOSH_PROTOCOL.md)验证，无拟合。作者表 1 的测量值与理论列按原小数精度转录，依据 CC BY 4.0，原文 DOI [10.3390/w16111551](https://doi.org/10.3390/w16111551)。",
    "",
    "## 主结果",
    "",
    "主结果为 80 × 80 网格、1 mm 幅值、两相体积分数输运、10 s 自由响应。前两列频率来自论文，其余为本地复算。仅测量值用于误差统计。",
    "",
    "| 水深 m | 实测 Hz | 原文解析 Hz | 双层解析 Hz | 位移过零 Hz | 压力 FFT Hz | 位移 FFT Hz | 过零相对差 % |",
    "|---:|---:|---:|---:|---:|---:|---:|---:|",
]
for r in main:
    doc.append(
        f"| {r['level']:.1f} | {r['measured']:.3f} | {r['reference']:.3f} | {r['analytic']:.6f} | {r['crossing']:.6f} | {r['pressure']:.6f} | {r['modal_fft']:.6f} | {100 * (r['crossing'] / r['measured'] - 1):.4f} |"
    )
doc += [
    "",
    "| 指标来源 | MAE Hz | RMSE Hz | 峰值 Hz | MAPE % | 有符号平均差 Hz |",
    "|---|---:|---:|---:|---:|---:|",
]
for key, name in zip(
    stats, ["位移过零", "压力 FFT", "位移 FFT", "双层解析", "原文解析"], strict=True
):
    m = stats[key]
    doc.append(
        f"| {name} | {m['mae_Hz']:.6f} | {m['rmse_Hz']:.6f} | {m['max_Hz']:.6f} | {m['mape_pct']:.4f} | {m['bias_Hz']:.6f} |"
    )
doc += [
    "",
    f"80 格下压力峰频率与液位过零频率最大差 {difference:.6f} Hz。原文未公布本项完整压力时序与初始空间扰动。本地以左端第一列、约半深处的格压为第二读数。一共 601 个压力点，原始频率分辨率约 0.1 Hz。插值用于在单一主峰附近估计频率，表中计算位数便于复算，不能代表实验精度。",
    "",
    "## 分格和初始幅值",
    "",
    "| 水深 m | 每边格数 | 初幅 mm | 位移过零 Hz | 压力 FFT Hz | 过零减实测 Hz | 过零减双层解析 Hz | 体积最大相对差 |",
    "|---:|---:|---:|---:|---:|---:|---:|---:|",
]
for r in sorted(rows, key=lambda a: (a["level"], a["nx"], a["amplitude_mm"])):
    doc.append(
        f"| {r['level']:.1f} | {r['nx']} | {r['amplitude_mm']:.1f} | {r['crossing']:.6f} | {r['pressure']:.6f} | {r['crossing'] - r['measured']:+.6f} | {r['crossing'] - r['analytic']:+.6f} | {r['volume_error']:.2e} |"
    )
doc += [
    "",
    "三种水深的计算一阶频率均偏高。粗网格的数值色散可能偶然减小对实测值的误差。以预设的最细网格为主。计算模型省略横向运动、染料影响、侧墙黏性边界层与实际接触角，不能由此验证三维强迫涡、毛细尺度的动态润湿或冲击载荷。",
    "",
    "执行 `node scripts/slosh.ts` 计算[全量时序](slosh.json)，再运行 `python reference/slosh.py` 计算[压力频谱和误差表](slosh-analysis.json)。",
]
mirror = json.loads((root / "reports/slosh-mirror.json").read_text(encoding="utf-8"))
assert mirror["source"] == source
assert data["rows"][0]["p"]["advection"] == "height"
control = [
    r for r in mirror["rows"] if r["p"]["nx"] == 80 and r["p"]["amplitude"] == 0.001
]
assert len(control) == 3
doc += [
    "",
    "### 更改界面法线前后",
    "",
    "第一轮用镜像梯度法线，第二轮采用水柱斜率。法线选择基于[毫米槽的几何检查](wave-normals.md)。两轮使用同一组频率，不能累计样本量。执行 `node scripts/slosh.ts --mirror` 生成[第一轮摘要](slosh-mirror.json)。",
    "",
    "| 水深 m | 镜像梯度 Hz | 水柱斜率 Hz | 第二轮减第一轮 Hz |",
    "|---:|---:|---:|---:|",
]
for r, c in zip(main, control, strict=True):
    assert r["level"] == c["sample"]["fill"]
    r["mirror"] = c["period"]["frequency"]
    doc.append(
        f"| {r['level']:.1f} | {r['mirror']:.8f} | {r['crossing']:.8f} | {r['crossing'] - r['mirror']:+.8f} |"
    )
print(doc[8:12])
print(stats["crossing"], stats["pressure"], "cross-check", difference)
(root / "reports/slosh.md").write_text("\n".join(doc) + "\n", encoding="utf-8")
(root / "reports/slosh-analysis.json").write_text(
    json.dumps(
        {
            "source": source,
            "rows": rows,
            "stats": stats,
            "max_identification_delta_Hz": difference,
        },
        indent=2,
    )
    + "\n",
    encoding="utf-8",
)
if difference > 0.002 or stats["crossing"]["mape_pct"] > 1:
    raise ArithmeticError("Check pressure extraction and model bias")
