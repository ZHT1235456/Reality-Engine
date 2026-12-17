# 双支吸振器的预测与数据分离

## 记录

[Özer 等的 2015 年试验](https://doi.org/10.1155/2015/154892)提供台架尺寸、质量、无附件第一共振的约数，以及带附件的实测图。[读取的论文文件](https://pdfs.semanticscholar.org/760c/8777a0ec04a9b554b3add727db48cd12737d.pdf)由论文作者在 CC BY 许可下发表。SHA-256 为 `4efbd9ec4425e97b8c980474275a0a4e928edf6cf19e4a314d99be1e642c7aa5`。这里只保存可复算程序和派生数值。

先读论文正文、图 1、图 6 和图 7。为判断能否从 PDF 重现读数，检查过两页绘图指令中各色路径的点数、边界框和首两个点。制定下列预测时未读取图 8 的峰位。论文已公开，所做工作为回顾性对照。

## 待检验量

- 主梁跨长 380 mm，宽 50 mm，厚 5 mm，电机等端部质量 2.19 kg。单独工作的一阶峰值约 8 Hz 已知，用作几何检查。
- 两条横向对称支臂的单边跨长为 250 mm，宽 32 mm，厚 2 mm。每端 0.34 kg 的配重假设质心位于梁端。材料、边界、附加质量不拟合。钢种未给出。两类梁均按[欧洲型钢与板材 EPD](https://steelconstruction.info/upload/Wiki-Files/6/64/Bauforumstahl_EPD_2018.pdf#page=3)列举的名义值计算，E = 210 GPa，ρ = 7850 kg/m³。
- 采用对称弯曲子空间，以主梁端位移相容条件拼装，忽略偏心、夹持柔度、横向支臂随主梁转角扭转产生的附加惯性、初应力与阻尼频移。每跨 12 单元。
- 以 `new BranchedBeam(steelRig(true)).modes(2)` 的结果固定**两条主梁可见分裂峰预测 5.8522543 和 10.2385376 Hz**。无支臂预测 8.0009608 Hz。
- 从图 8(b) 的蓝线提取两个最高的相异局部峰，峰间至少 1 Hz。按频率升序配对，按图 6、8 所示的 5 s 记录取 0.2 Hz 的分箱参考。报告两个偏差、MAE、RMSE、分裂间隔偏差、与未分裂的基线对比。对图线分辨率不足或方法不适用的情况作记录。以 5% 以内作为本次对照的初步工程目标，预期外的结果如实保留。
- 若从图 6(a) 估计普通钢梁的衰减或测量电压换算，将其仅用于同试件的时间域分析，不能替代不同试件的材料标定。文中试验并未给出 Q-470 的数据。

后续几何、阻尼或夹持位置的改动必须与以上评估分列。

## 复算与留存

固定预测在提交 `8500459`。取得论文后存到工作目录 `.local/ozer.pdf`，提取器会校验 SHA-256 并读取图 6 和图 8 的矢量路径。使用 `reference/requirements.txt` 中的 Python 依赖，按顺序执行以下命令。

```powershell
python reference/absorber.py
python reference/branch.py
node scripts/absorber.ts
npm.cmd test -- 8
```

已提交派生观测 [data/absorber.json](../data/absorber.json) 和独立全坐标参考 [data/branch.json](../data/branch.json)。保留两份数据即可从第三条命令开始离线复算。固定预测未达标，敏感性计算仅解释可能的原因。参见[结果](../reports/absorber.md)。
