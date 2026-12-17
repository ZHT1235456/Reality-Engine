# Q-470 的数据与假设

Q-470 是本项目的参数化试验装配，采用 X 向前、Y 向上、Z 向右的机体坐标。名称中的数字取自默认对角两电机轴线的距离 470 mm。不同厂商的部件按名义数据组合，尚未在台架上共同测试。下列数值的来源各不相同。

## 螺旋桨

- [UIUC Propeller Database，Brandt、Deters、Ananda、Dantsker 与 Selig](https://m-selig.ae.illinois.edu/props/propDB.html)，[Volume 1 索引](https://m-selig.ae.illinois.edu/props/volume-1/propDB-volume-1.html)。选择 APC Slow Flyer 10×4.7。叶素站由 [几何数据](https://m-selig.ae.illinois.edu/props/volume-1/data/apcsf_10x4.7_geom.txt) 的 r/R、c/R、β 转换为 m、m、rad。R=0.127 m，根部未测区域延伸仅用于显示及质量近似，未计入叶素升阻力。
- [静推记录 kt0835](https://m-selig.ae.illinois.edu/props/volume-1/data/apcsf_10x4.7_static_kt0835.txt) 去除表头，按原始顺序从 1 开始计数。奇数 8 行装入 src/aero/apc.ts。偶数 8 行仅进入 tests/propeller-data.ts。6528 rpm 高于训练集上界 6226 rpm，按末端系数换算，无额外拟合。
- 轴向来流取 [rd0839](https://m-selig.ae.illinois.edu/props/volume-1/data/apcsf_10x4.7_rd0839_6023.txt) 和 [rd0840](https://m-selig.ae.illinois.edu/props/volume-1/data/apcsf_10x4.7_rd0840_6020.txt) 的近 6020 rpm 正推力区间。13 个散点用于 J 修正，12 个交错散点留出。2 组重复附近的差异包含试验散布。J=0 取静推插值。固定截断只用于抑制区间外发散，未校准倒流、风车和涡环态。
- [APC 10×4.7 SF 规格](https://www.apcprop.com/product/10x4-7sf/) 的 0.42 oz 换算约 11.907 g。[厂商转速表](https://www.apcprop.com/technical-information/rpm-limits/) 的慢飞系列限制按 65000/10 给出，油门指令限于 6500 rpm。台架数据中更高的测量只参与数值对照。反转桨用几何镜像和相同系数。桨毂分配总质量的 10%，两片各 45%，转动惯量由离散桨段计算。翼型厚度、弯度与涂装为设计假设。

## 电机与电池

[T-Motor MN2212 V2.0 KV920 厂商型号表](https://store.tmotor.com/product/mn2212-v2-motor-navigator-type.html) 提供 920 rpm/V、142 mΩ、10 V 下空载 0.5 A、15 A 与 220 W 短时额定数据、外径约 27.5 mm，以及不含线的 54 g。模型将 54 g 分配给底座、铁芯、绕组、外转子、端盖、标识环和轴。锁母与桨座另计。该表的其他桨和电压组合未用来标定本装配。电气实现是直流等效，忽略换相和绕组电感。限流与温度降额是控制假设，不能据此推导真实电机连续额定功率。

[Gens ace G-Tech 3300 mAh 4S 型号页](https://gensace.de/products/gens-ace-g-tech-3300mah-60c-14-8v) 的标称容量 3.3 Ah、14.8 V、质量 331 g 和 138 × 42 × 26 mm 用于外形与质心。以 85% 初始化。3.3–4.2 V/节线性开路电压、35 mΩ 包内阻、97% 驱动效率、4.5 W 电子负载、电机热容与对流系数均为可替换的试算参数。没有放电曲线或热试验的校准证据。

## 装配与模型边界

[项目材料表](../MATERIAL_DATABASE.md) 提供标有 density 的部件所用密度。标有 design 的条目包含上述标称质量和机载电子、线缆、罩壳等设计赋值，不构成供应商的逐项称重结果。两层板扣除圆孔，圆管保留管壁，导线按折线分段。显示用圆角、曲线和螺纹细节不参与实心体积分。电机和电池按外形与质量推算惯性，未测真实转动惯量。CAD 仍有互穿和简化的潜在误差。机臂与载荷行程允许修改，尚未针对每个组合进行机械适配试验。

轴流叶素与动量平衡思路可参考[公开的旋翼叶素推导](https://escholarship.org/content/qt6dv2q4mw/qt6dv2q4mw.pdf#page=5)。[NASA 旋翼飞行附录](https://ntrs.nasa.gov/api/citations/20230003601/downloads/NASA%20TP-20220000355%20appxA.pdf#page=131) 提供地效建模背景。这里使用单盘静态镜像近似和高度下限，不计相邻旋翼干扰。整体机身阻力面积 0.036 m²、转动阻尼和阵风参数为工程假设。传感器噪声与延时用于灵敏度研究，未声称对应某一器件。

[留出点误差表](../reports/propeller.md) 和 [第三阶段验收](../reports/stage-3.md) 可由 `npm.cmd test -- 3` 复算。
