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

## 标定记录和最终配置

对校准段从头开始每 3 s 用当时实测机体速度设置一次初值。驱动器只从记录起点的零载荷和后续输入推算，跨分段保留。推进命令按左端点保持。每个分量的一阶响应在子区间内解析积分，取均值推进。动力积分用隐式中点。标定步长 50 ms，评分 25 ms。目标含逐分量尺度归一化、Huber 门限 2 和向各起点的弱正则。归一化上下界内用有限差分切向和 Levenberg–Marquardt 迭代。每项初值、上下界、触边参数、损失历史和最终系数均在 [参数存档](../data/maneuver/)。

- 对角阻尼组只调整三个速度分量的线性和二次阻力。主模型允许附加的三次或混合耗散、前后距原点 0.39 m 的两个等效横流作用点、保持瞬时无功的横向力耦合，以及三个独立时间常数。分布载荷的两个位置是工程假设。A1 以 25 kg 量级为依据，附加惯量未单独测出，联合拟合惯量对角。A2 固定使用[研究者的第 2 和 4 表](https://www.mdpi.com/1424-8220/23/22/9085)给出的实测刚体和估算附加惯量。Yellowfish 使用上述 2023 年报告的名义值。A2 和 Yellowfish 固定惯量，辨识净载荷增益。因为质量、力的尺度和阻力可互相补偿，这些增益不能理解为实测推进效率。
- 开发过程中的初步版本采用固定纵向惯量、无分布横流。A1、A2、Yellowfish 的 2 s 平移速度 RMSE 分别为 0.371、0.371、0.140 m/s。加入纵向惯量估计及横流后为 0.353、0.325、0.141 m/s，其中 A2 三个惯量均到上界。改为固定 A2 惯量、估计驱动增益后为 0.324 m/s，角速度从 0.255 变为 0.261 rad/s。基于惯量可追溯性选用固定方案。A1 与 Yellowfish 保留横流形式。A1 的平移速度甚至校准集仍未达到探索性门槛。A1 的位置和航向与前向差分速度一致至舍入精度，说明它们不是相互独立的观测。
- [Python 高阶积分](planar.py)用合成外载验证。中间版本中 A2 出现三个惯量恰好为整数，NumPy 推导出整数矩阵，导致 −1.653 耦合项截断，最细步位姿偏差仍达 0.00674。显式改成 float64 并对赋值做断言后，同一配置最细步误差 2.98 × 10⁻⁷。最终参数另算，保留原有阈值。
- 本节记录时尚未做保留段评分。不用保留数据重新决定模型。运行 `node scripts/fit-maneuver.ts`、`python reference/planar.py`、`node scripts/maneuvers.ts` 可重算当前开发结果。评分运行 `python reference/maneuvers.py --holdout` 及 `node scripts/maneuvers.ts --holdout`。分别以量纲参数开关与整段数据验收，输出[逐航次数据](../reports/maneuvers.json)。traces 每行含相对时间、实测/对角/主模型速度三元组，若有位姿再依同序给出平面位姿。windows 记录终点时间和实测、保持、对角、主模型的速度三元组。测量值的舍入仅用于图表，分数在舍入前计算。
