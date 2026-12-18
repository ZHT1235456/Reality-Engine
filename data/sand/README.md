# 单轮砂土台架 · 数据与对照协议

## 来源

- Catherine Pavlov，Carnegie Mellon University，[3D terramechanics](https://github.com/robomechanics/3d-terramechanics/tree/55a6e92b35cb7a94530e47311fd7c4767fafb835/raw-data-processing)。两个 all_*_data.mat 文件是该提交中按次汇总的源文件，遵循随附 [MIT 许可](LICENSE-CMU.txt)。SHA-256 固定在 [转换程序](../../reference/dry_sand.py)。原始时序未随工程分发。
- [Pavlov 2023，第 5 章、表 5.2](https://www.andrew.cmu.edu/user/amj1/papers/Pavlov2023.pdf#page=68) 给出两轮宽度 60 mm，光轮半径 62.5 mm，带齿轮轮缘半径 57.5 mm、齿高 5 mm。土样为 Soil Direct #90。对照仅使用两者共同的外缘半径，未把论文中经拟合的土样参数带入验证。
- [NASA/TM-20250006958 表 1](https://ntrs.nasa.gov/api/citations/20250006958/downloads/TM-20250006958.pdf?attachment=true#page=12) 干砂先验，含水率 0%，n = 1.1，kc = 990 N/mⁿ⁺¹，kφ = 1,528,430 N/mⁿ⁺²，c = 1,040 Pa，φ = 28°。压力系数 B = kc/b + kφ，随轮宽 b 改变。
- [Krebs 等，2001，土壤剪切表](https://www.nads-sc.uiowa.edu/dscna/2001/Papers/Krebs%20_%20Vehicle%20Modeling%20for%20High-Dynamic%20Driving%20Simulator%20A.pdf#page=11) 给出干砂剪切位移尺度 K = 0.025 m。

## 数据处理

在工程根目录运行 `python reference/dry_sand.py`，需要 SciPy。脚本校验两份源数据后写出 [trials.csv](trials.csv)。每类轮有 9 个名义轮缘速度、7 个侧滑角、每组合 3 次重复。trial_num 每天可重复，标识采用文件名和 MATLAB 行号。保留实际速度、实际角度与原始滑移率。均速从 mm/s 转为 m/s，角度从度转为弧度，沉陷从 mm 转为 m。根据原仓库 plot_all_raw_data.m 最后的分组约定，纵向力取 −avg_Fy，侧向力取 −avg_Fx，正支撑载荷取 −avg_Fz，正沉陷取 −avg_Z。标准差为源文件的单次时序标准差。

光轮零侧滑角且名义轮缘速度为 8、10、12 mm/s 的 9 条记录划入拟合子集。剩余光轮 180 条、带齿轮 189 条只用于留出比较。所有预测仅使用垂向轮载、台车速度、轮缘速度和侧滑角。留出样本的实测力和深度不参与求根。来源一致，分组可检验跨工况误差，不能独立检验跨试验台的可迁移性。

## 独立计算

运行 `npm run sand`，输出 [定量报告](../../reports/sand/README.md)。参考台架采用刚性圆轮准静态近似，接触长度 L = √(2Rh − h²)，压力 p = B hⁿ。以 N = b L p 求沉陷 h。单参数最小二乘解 B = Σ(NX)/ΣX²，其中 X = b L hⁿ，拟合时的 h 来自九条训练记录。台架不调用车辆控制器或行驶动画。

以总行驶速度 v 和偏航 β 分解轮坐标速度，残余相对速度取 (v cosβ − vᵣ, v sinβ)。直接调用整车所用剪切积分，取消针对行驶速度的近零正则，将分母保护下限改为 10⁻⁹ m/s。按新压实带宽 b |cosβ| + L |sinβ| 乘以压力位移积分 B hⁿ⁺¹/(n + 1) 估算每米不可逆功，阻力方向与行驶方向相反。这是单轮台架的低阶参照。直行速度约 0.010 m/s，角度较大时不满足浅层假设。

报告分别列出文献参数和单参数拟合结果。对照保留深陷、锁轮及极端侧滑记录，单列高侧滑误差。模型缺少侧面推土、土堆回流、深陷流动与齿间土体失效，不能将这一组试验解释成 R-620 的实物验证。
