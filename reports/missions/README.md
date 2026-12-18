# 长程任务记录

[打开离线曲线与节点记录](index.html) · [验收明细](../stage-10.md) · [回访定位对照](revisit.md) · [假设与限制](../../MISSIONS.md)

| 平台 | 任务 | 节点 | 仿真秒数 | 水平航程 m | 正向耗电 Wh | 有效样本 | 下载 |
|---|---|---:|---:|---:|---:|---:|---|
| Q-470 | 航门巡查 | 8/8 | 31.90 | 53.42 | 1.356 | 10 | [重演](airPatrol.json) · [全程](airPatrol.csv) · [节点](airPatrol.stations.csv) · [结果](airPatrol.result.json) |
| Q-470 | 航门巡查 · 连续两轮 | 16/16 | 63.70 | 106.87 | 2.712 | 20 | [重演](airPatrol-double.json) · [全程](airPatrol-double.csv) · [节点](airPatrol-double.stations.csv) · [结果](airPatrol-double.result.json) |
| M-140 | 浅滩复测 | 4/4 | 54.80 | 20.59 | 0.694 | 45 | [重演](tideLine.json) · [全程](tideLine.csv) · [节点](tideLine.stations.csv) · [结果](tideLine.result.json) |
| M-140 | 浅滩复测 · 连续两轮 | 8/8 | 109.10 | 41.06 | 1.394 | 90 | [重演](tideLine-double.json) · [全程](tideLine-double.csv) · [节点](tideLine-double.stations.csv) · [结果](tideLine-double.result.json) |
| R-620 | 沙地勘测 | 5/5 | 35.70 | 56.16 | 2.032 | 110 | [重演](sandLine.json) · [全程](sandLine.csv) · [节点](sandLine.stations.csv) · [结果](sandLine.result.json) |
| R-620 | 沙地勘测 · 连续两轮 | 10/10 | 76.40 | 112.16 | 3.143 | 198 | [重演](sandLine-double.json) · [全程](sandLine-double.csv) · [节点](sandLine-double.stations.csv) · [结果](sandLine-double.result.json) |
| R-620 | 沙地勘测 · 记忆停车点 | 10/10 | 75.80 | 112.16 | 3.138 | 198 | [重演](sandLine-revisit.json) · [全程](sandLine-revisit.csv) · [节点](sandLine-revisit.stations.csv) · [结果](sandLine-revisit.result.json) |
| K-12 | 管线热巡检 | 5/5 | 56.03 | 19.19 | 1.134 | 57 | [重演](valveRun.json) · [全程](valveRun.csv) · [节点](valveRun.stations.csv) · [结果](valveRun.result.json) |
| K-12 | 管线热巡检 · 连续两轮 | 10/10 | 112.50 | 38.39 | 2.271 | 114 | [重演](valveRun-double.json) · [全程](valveRun-double.csv) · [节点](valveRun-double.stations.csv) · [结果](valveRun-double.result.json) |
| K-12 | 管线热巡检 · 热源对照 | 5/5 | 52.07 | 19.18 | 1.108 | 56 | [重演](valveRun-alternate.json) · [全程](valveRun-alternate.csv) · [节点](valveRun-alternate.stations.csv) · [结果](valveRun-alternate.result.json) |
| H-24 | 高架联锁巡检 | 3/3 | 36.07 | 7.59 | 0.914 | 36 | [重演](relayRun.json) · [全程](relayRun.csv) · [节点](relayRun.stations.csv) · [结果](relayRun.result.json) |
| H-24 | 高架联锁巡检 · 连续两轮 | 6/6 | 72.00 | 15.18 | 1.845 | 72 | [重演](relayRun-double.json) · [全程](relayRun-double.csv) · [节点](relayRun-double.stations.csv) · [结果](relayRun-double.result.json) |

四足对照将热负荷从阀组 03 移到 02，阈值由 50 °C 改为 75 °C。无人车对照使用去程的导航观测修正返程停车点。

用「读取实验 → 从文件读取」导入重演 JSON 后，引擎会从初值重新计算。单轮以 30 Hz 记录，两轮以 10 Hz 记录，节点时刻取自原控制周期。样本只统计验收窗口中的独立观测，能量统计范围因平台而异。

运行 `npm.cmd run missions` 重算案例并生成本页。这里的设计工况只检验程序行为，未进行现场标定。
