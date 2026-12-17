# 无人艇转向与推进 · 预留方案

## 数据分离

- [Neto、Honorio、Silva、Pancoti，AERO4River 第一套数据](https://doi.org/10.17632/tf4ym6fsvc.1) 的 3 组 Identification 用作标定，3 组 Validation 作为保留测试，简称 A1。船型背景见[初版设计报告](https://www.mdpi.com/1424-8220/21/2/571)。第一版构型、测次载荷和力传感标定仍有不确定性。
- [Neto 等，第二版](https://doi.org/10.17632/ypt9mwg5nt.1) 的 40 组 Sub-optimal Signals 用作标定，18 组 Manual Operational Tests 用于分布变化下的测试，简称 A2。使用 MAT 顶层的推进力、转矩、机体速度、yaw_speed 和位置。不给算法单独识别每场水流。版本背景见 [2023 年模型研究](https://www.mdpi.com/1424-8220/23/22/9085) 和[设计者文献第 61 页](https://repositorio.ufjf.br/jspui/bitstream/ufjf/14004/1/accacioferreiradossantosneto.pdf#page=61)。A1 和 A2 各自标定，不混合样本。
- [Morel，Yellowfish 试航记录](https://doi.org/10.17632/zhct73r8bt.1) 的单段 16025 行中前 8000 行用于开发，后 8025 行为时间留出。同艇同次记录，可能与文献采用的数据有重叠。只有速度、左右归一化 PWM 和时间。采用[公开的质量、惯量及静态推力曲线](https://martech-workshop.org/martech-editions/2023/proceedings/papers/15.pdf#page=2)作参照。按 [技术报告表 VI](https://www.researchgate.net/publication/361188448_Modelling_and_Identification_of_an_Autonomous_Surface_Vehicle_Technical_Report) 的 0.675 m 双船体中心间距近似推进器间距，不能视为直接测量。按[执行器研究](https://bluerobotics.com/wp-content/uploads/2025/04/1-s2.0-S002980182403436X-main.pdf#page=5)的轴向和符号，PWM 对称截断至 ±1。没有带时间戳的实测端电压，静态系数不能直接代表航行推力。
- 三套数据均为 CC BY 4.0，原始文件按 SHA-256 锁定，见 [Python 读取脚本](maneuvers.py)。此处对照与推断由 Reality Engine 项目完成。校准前执行 `python reference/maneuvers.py`。原压缩包同时含预留记录。A1 验证文件只完成元数据和二进制校验，A2 未载入手动记录，Yellowfish 读取矩阵后只处理前段。模型参数与评估脚本提交后再用 `python reference/maneuvers.py --holdout` 提取测试段。

## 预测任务

只评估平面运动，模型与 M-140 甲板、舱室和姿态无参数共享。给定每段首帧初值和各时刻的力矩、力或两路归一化 PWM，自由推进，禁止以实测轨迹修正预测。测量频率的输出与原始时标逐点比较。时域分两类。

1. 短时面向控制的 2 s 预测，A1、A2 从 0 s 起每 1 s 设一个初值，Yellowfish 间隔也为 1 s。只评估完整窗口的终点，允许读取窗口前的激励历史估计动力响应。与相同起点机体速度与角速度保持的基线比较。三个速度分量分别报告 MAE、RMSE、P95 和最大误差。首要指标分别为机体平移速度向量 RMSE 和偏航角速度 RMSE，均小于对应保持基线。另设探索性绝对目标分别为 0.35 m/s 和 0.35 rad/s。所有可评分样本合并，逐航次结果另列。交叠窗口不视为独立观测。
2. 长时从每次记录首帧积分到终点，不作对齐。A1、A2 报告平面位置、航向及速度误差。Yellowfish 只报告速度。检查运动学一致性，轨迹由同一数据微分或积分得到时不能计为另一套实测。缺失、重复、时基和物理量不符均须注明，异常数据不得仅因误差大而删除。

若出现通道格式差异，只允许做数据适配并记录决策，不按预留成绩选模型。A1/A2 的记录值可能含指令、分配或估计环节误差，估计参数仅为等效值。量纲取 SI。
