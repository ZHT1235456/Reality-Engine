# 南湾泵站 · 存档复算记录

2026-12-18，Windows x64，Node.js 24.22.3。输入来自[整场实验](README.md)。复算通过任务台和命令行共用的 Session 从初态重建，按整数步应用档案中的实际决策。曲线只用于比对。求解器没有从参考曲线读取位置、流量或结果。

| 档案 | 终态 | 结束时刻 | 与参考终值的最大绝对差 | 比对范围 |
|---|---|---:|---:|---|
| [信号中断](signal.json) | 拒绝派遣 | 00:13.7 | 0 | 12 个终值和阶段、隔离、接驳状态 |
| [临界电量西井](west54.json) | 独立运行 | 25:02.2 | 0 | 同上 |
| [东井均压](relief.json) | 独立运行 | 26:52.2 | 0 | 同上，事件日志逐条一致，1658 行 × 53 列，共 87874 次比对，差异 0 |
| [西井均压](reliefWest.json) | 独立运行 | 23:04.2 | 0 | 同上，事件日志逐条一致，1439 行 × 53 列，共 76267 次比对，差异 0 |

12 项终值为时间、两池水位、两泵累计排量、累计进水、移动电源输出、电网供能、剩余电量、柜温、验收窗口和溢流体积。终值要求绝对差小于 1e-8（按各自原始单位）。离散状态严格相等。CSV 使用 10 位有效数字，比对每秒和事件时刻。比较的是该次运行的共同通道。通过比对后，东井和西井 CSV 已用同次复算输出扩充了 7 列抢修信号。因此对现有文件再验证时每行会检查 60 列。

```powershell
npm.cmd run recovery:replay -- reports/recovery/signal.json
npm.cmd run recovery:replay -- reports/recovery/west54.json
npm.cmd run recovery:replay -- reports/recovery/relief.json reports/recovery/relief.csv
npm.cmd run recovery:replay -- reports/recovery/reliefWest.json reports/recovery/reliefWest.csv
```

脚本将新曲线和比对结果写在 `reports/runs/`，不会覆盖参考试验。单个试验复算包含全部活动设备高频积分，可能需要数分钟。跨处理器、操作系统或 JS 运行时未保证逐位一致。
