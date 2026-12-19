# 材料数据库

## 编队近岸介质

当前编队水体按 20 °C 淡水近似，密度 998.2 kg/m³，表面张力由 [waterTension(20)](src/materials/water.ts) 按 IAPWS R1-76(2014) 计算。海面外观不代表启用了海水盐度修正。飞溅使用静止空气密度 1.225 kg/m³ 与球滴阻力系数 0.47 的近似，未按雷诺数动态标定。床面阻力系数 0.022、粒径 1.1 至 2.9 mm、能量份额、泡沫寿命和桨流扩散率均为建模假设。岛礁为固定合成地形，未引入实测岩石冲蚀、孔隙或渗透数据。

> 碎石路为固定参数化高度场，12 mm 为地形幅值系数，未添加实测岩石材料数据。


> 单机长程任务沿用各外场材料参数，没有新增材料标定。


运行 `npm.cmd run materials` 从 [源文件](src/materials/database.ts) 生成。全量数据见 [JSON](data/materials.json)。来源于厂商、公开工程表和手册。查阅日期 2026-12-17 至 18。典型值、特征值、最低值与实测值不可混用。不同形态的同名材料不共享未经验证的本构参数。

## 符号与缺失值

ρ 为密度，E 为弹性模量，ν 为泊松比，G 为剪切模量，K 为体积模量。yield、uts、compression、mor 分别为屈服、抗拉、抗压、弯曲断裂强度。failureStrain 为工程断裂伸长比。cp、k、alpha 为比热、导热率和线膨胀系数。Kic、Gc、rate、loss 等字段按证据选填，不用强度直接反推。方向分量 E1 和 Xt 仅指主纤维方向。

不完整参数保持未定义。调用 property 请求不存在的标量会报错。各向同性弹性若同时给出 E、ν，计算 G=E/[2(1+ν)] 与 K=E/[3(1−2ν)]，下表标注为推导量。不能从单向拉伸数据补齐横向模量、层间断裂能或速率敏感性。

| 代号 | 材料和牌号 | 物性与单位 | 条件与资料 |
|---|---|---|---|
| ss304 | 不锈钢<br>UNS S30400 | rho 8000 kg/m³<br>E 193000000000 Pa<br>yield 235000000 Pa<br>uts 640000000 Pa | 退火棒材，MatWeb。强度取退火态，未采用冷作数据。 [资料](https://matweb.com/search/DataSheet.aspx?MatGUID=072da6c8d36c4c519a87c9b082c58cd3) |
| structuralSteel | 结构钢<br>型钢与板材名义值 | rho 7850 kg/m³<br>E 210000000000 Pa | Bauforumstahl 产品环境声明，工程基准。试件具体牌号不明，不据此给出强度。 [资料](https://steelconstruction.info/upload/Wiki-Files/6/64/Bauforumstahl_EPD_2018.pdf#page=3) |
| c1020 | 碳钢<br>AISI 1020 | rho 7870 kg/m³<br>E 186000000000 Pa<br>nu 0.29 1<br>uts 420000000 Pa<br>yield 350000000 Pa<br>k 51.9 W/(m·K)<br>推导 G 72.093 GPa<br>推导 K 147.619 GPa | 冷轧，导热率为表中一般钢典型值。 [资料](https://matweb.com/search/datasheet_print.aspx?matguid=10b74ebc27344380ab16b1b69f1cffbb) |
| al6061 | 铝合金<br>6061-T6 / T651 | rho 2700 kg/m³<br>E 68900000000 Pa<br>nu 0.33 1<br>uts 310000000 Pa<br>yield 276000000 Pa<br>k 167 W/(m·K)<br>cp 896 J/(kg·K)<br>alpha 0.0000236 1/K<br>failureStrain 0.12 1<br>Kic 29000000 Pa√m<br>推导 G 25.902 GPa<br>推导 K 67.549 GPa | AA 典型值，ν 为资料估算。导热率约 25 °C，线膨胀系数为 20–100 °C 平均值，伸长率对应 1/16 in 试样。KIC 为 TL 取向。 [资料](https://asm.matweb.com/search/SpecificMaterial.asp?bassnum=MA6061T6) |
| ti64 | 钛合金<br>Ti-6Al-4V ELI R56401 | rho 4430 kg/m³<br>yield 759000000 Pa<br>uts 828000000 Pa | Allegheny Ludlum 室温退火，0.2% 屈服。 [资料](https://asm.matweb.com/search/SpecificMaterial.asp?bassnum=NLTIT05E) |
| cfrp | 碳纤维复合材料<br>Sika CarboDur S | rho 1600 kg/m³<br>E1_Pa 165000000000<br>Xt_Pa 3100000000 | 2025-09 v08.01 板材。沿纤维 ASTM D3039 均值。不能直接代表编织层或管材。 [资料](https://zaf.sika.com/content/dam/dms/za01/0/sika_carbodur_s.pdf#page=2) |
| gfrp | 玻璃纤维复合材料<br>APCM DA 409U / S2 | flexuralModulus 28300000000 Pa<br>mor 772000000 Pa<br>Xt_Pa 1250000000 | 单向预浸料。拉伸 ASTM D3039，弯曲 ASTM D790。 [资料](https://apm.matweb.com/search/datasheet.aspx?MatGUID=ea5ccbb829a0465295c1fa9d7c9dd568) |
| float | 普通玻璃<br>Pilkington ATS-129 | rho 2500 kg/m³<br>E 72000000000 Pa<br>nu 0.22 1<br>mor 41000000 Pa<br>k 0.937 W/(m·K)<br>cp 880 J/(kg·K)<br>推导 G 29.508 GPa<br>推导 K 42.857 GPa | 退火钠钙硅浮法玻璃，MOR 为在役表面 60 s 载荷平均值，不含切割边。热参数约 24 °C。 [资料](https://www.pilkington.com/-/media/pilkingtonredesign/downloads/usa/architectural/technical-bulletins/ats-129---properties-of-soda-lime-silica-float-glass.pdf) |
| tempered | 钢化玻璃<br>Pilkington ATS-129 | rho 2500 kg/m³<br>E 72000000000 Pa<br>nu 0.22 1<br>mor 165000000 Pa<br>k 0.937 W/(m·K)<br>cp 880 J/(kg·K)<br>推导 G 29.508 GPa<br>推导 K 42.857 GPa | 全钢化钠钙硅浮法玻璃，MOR 为在役表面 60 s 载荷平均值，不含切割边。热参数约 24 °C。 [资料](https://www.pilkington.com/-/media/pilkingtonredesign/downloads/usa/architectural/technical-bulletins/ats-129---properties-of-soda-lime-silica-float-glass.pdf) |
| pom | 工程塑料<br>Delrin 150 NC010 | rho 1420 kg/m³<br>E 3100000000 Pa<br>nu 0.37 1<br>yield 73000000 Pa<br>推导 G 1.131 GPa<br>推导 K 3.974 GPa | POM 均聚物，ISO 1183 密度，ISO 527-1/-2 拉伸。 [资料](https://www.matweb.com/search/datasheet.aspx?ckck=1&matguid=04dbd80b79f549ac9ff81af06b02efe2) |
| rubber | 橡胶<br>Parker E3750 EPDM | rho 1150 kg/m³<br>hardnessA 67 Shore A<br>uts 12400000 Pa<br>failureStrain 2.8 1 | 厂商典型值。密度 DIN EN ISO 1183-1，拉伸 DIN 53504 S2，硬度 DIN ISO 48-4。 [资料](https://www.parker.com/content/dam/Parker-com/Literature/Praedifa/Compound_Data_Sheets/EMG_PTD_Compound-Data-Sheet_EPDM_E3750_DE.pdf) |
| silicone | 硅胶<br>Smooth-On Ecoflex 00-30 | rho 1070 kg/m³<br>uts 1378951 Pa<br>failureStrain 9 1 | 厂商标称。强度原单位 200 psi。100% 定伸应力不能作为小应变杨氏模量。 [资料](https://www.smooth-on.com/products/ecoflex-00-30/) |
| foam | 泡沫材料<br>Divinycell PN80 | rho 80 kg/m³<br>compression 1000000 Pa<br>compressionModulus 80000000 Pa<br>G 20000000 Pa | 闭孔芯材名义值，ASTM D1621 压缩与 ISO 1922 剪切。 [资料](https://www.diabgroup.com/media/dyblo00w/diab-divinycell-pn-march-2023-rev14-si.pdf) |
| fir | 木材<br>Douglas fir | rho 510 kg/m³<br>mor 86200000 Pa<br>compression 47900000 Pa<br>E1_Pa 12170000000 | 气干平均值，木纹方向与含水率敏感。 [资料](https://www.wood-database.com/douglas-fir/) |
| concrete | 混凝土<br>C30/37 | E 32836570000 Pa<br>compression 30000000 Pa<br>uts 2900000 Pa | EN 1992-1-1 表值。28 日圆柱特征抗压与平均抗拉，割线模量按 22(fcm/10)^0.3 GPa 计算，fcm=38 MPa。 [资料](https://eurocodeapplied.com/design/en1992/concrete-design-properties) |
| clay | 土壤<br>软至中等黏土 | rhoRange 1601.8–1842.1 kg/m³ | 典型湿容重 100–115 lbf/ft³，地下水位以上，标准重力换算体密度区间。 [资料](https://www.govinfo.gov/content/pkg/GOVPUB-C13-12a1d783f503300f74c4338aa23e8909/pdf/GOVPUB-C13-12a1d783f503300f74c4338aa23e8909.pdf#page=52) |
| sand | 沙粒<br>级配不良砂 | rhoRange 1681.9–1842.1 kg/m³ | 典型湿容重 105–115 lbf/ft³，地下水位以上，换算为散体密度范围，不代表单粒密度。 [资料](https://www.govinfo.gov/content/pkg/GOVPUB-C13-12a1d783f503300f74c4338aa23e8909/pdf/GOVPUB-C13-12a1d783f503300f74c4338aa23e8909.pdf#page=52) |
| water | 水<br>H₂O | rho 998.3 kg/m³<br>k 0.5996 W/(m·K)<br>viscosity 0.001002 Pa·s<br>cp 4182 J/(kg·K) | OECD NEA CSNI/R(2011)5 附表 A2，20 °C。 [资料](https://one.oecd.org/document/NEA/CSNI/R%282011%295/en/pdf#page=70) |
| seawater | 海水<br>35 g/kg | rho 1024.9 kg/m³<br>viscosity 0.001077 Pa·s<br>k 0.602 W/(m·K)<br>cp 3999 J/(kg·K) | 20 °C、常压。二手汇总数据，需独立标定。 [资料](https://mechcodex.com/reference/seawater-properties) |
| air | 空气<br>标准海平面大气 | rho 1.225 kg/m³<br>viscosity 0.00001789 Pa·s | NASA 标准大气表，288.15 K。 [资料](https://ntrs.nasa.gov/api/citations/20060053240/downloads/20060053240.pdf#page=32) |

## 数据审查

已将 g/cm³、MPa、GPa、psi、kJ/(kg·K)、mPa·s 换算至 SI。土体采用标准重力下的湿容重换算体密度范围。橡胶预设选择密度单位可核查的 EPDM 表。空气与液体只对应所列温度、盐度与压力，当前不作跨状态外推。高分子长期蠕变、强化玻璃残余应力层以及土体含水率耦合仍缺。

水槽沿用 [Smits 表 C.3](https://courses.washington.edu/me431/handouts/Smits_text_part1.pdf#page=309) 的 20 °C 淡水密度 998.2 kg/m³ 与运动黏度 1.004×10⁻⁶ m²/s，与上述另一张表舍入精度略有差别。水槽默认关闭毛细项。独立球滴考题取给定 0.072 N/m。实际温度关系见 [IAPWS 2014](https://iapws.org/public/documents/CH-L9/Surf-H2O-2014.pdf)。

## 外部工程的质量来源

外观颜色不推断材质。没有声明密度或质量的普通几何默认以 2,700 kg/m³ 试算，可编辑。该数只是缺省假设，不能作为牌号证据。MJCF 的未指定几何密度按其语义取 1,000 kg/m³。URDF 声明连杆惯量时不再叠加零件质量。M-475 样机的克重分配、驱动额定值和关节摩擦均为设计输入，尚未进行实机标定。细则见 [工程模型](ENGINEERING.md)。

## 光路用材料

多界面光路假定 [SCHOTT BOROFLOAT 33](https://www.schott.com/en-us/products/borofloat/technical-details) 光学板，589.3 nm 下 n = 1.47133。普通和钢化浮法玻璃的力学表独立保留，不混用强度数据。水的折射率按 [IAPWS R9-97](https://iapws.org/technical-guidance/release/Rindex) 计算，米槽取名义 20 °C、998.2 kg/m³，毛细槽采用该帧计算条件。纯水吸收取 [Lohrenz 等，表 3](https://seabass.gsfc.nasa.gov/archive/USM/lohrenz/documents/Cruise_report_Pelican_AprMay2006.pdf#page=10) 的 650、550、450 nm 三点，依次为 0.340、0.0565、0.00922 m⁻¹。板厚、表面光洁度和空气折射率 1 为设计近似。尚未测量具体槽体。

## 干砂与离床示踪

干砂压密、抗剪和轮宽换算见[单轮协议](data/sand/README.md)。外场床层参数为文献先验。颗粒相采用矿物密度 2,650 kg/m³ 的常用量级，参考 [Verruijt，第 3 章](https://www-mdp.eng.cam.ac.uk/web/library/enginfo/textbooks_dvd_only/soilmechs/SoilMechBook.pdf#page=21)。孔隙率 0.40、粒径 90 / 190 / 410 μm、质量份额 12 / 53 / 35% 和首次释放效率都是敏感性输入。缺少现场取样、筛分、含水量与车轮扬砂实测。

## 机器人外观与质量口径

H-24、K-12 的涂装、玻璃镀膜色、警示条与端盖色不改变力学常数。装配表中的 design 为分配质量，visual 为不计质量的标记，density 为几何体积与库密度的乘积。镜片、护具和新壳体没有新增实测材料数据。

## 单项作业的设计输入

H-24 导向板轴向刚度 360 N/m，行程 27 mm 后另加 6000 N/m，等效黏性阻尼 6 N·s/m。它们描述整件的设计力学特性。K-12 的左侧测温组件由底座、测温头、遮光环与接收窗组成，合计设计质量 0.061 kg。阀体发射率 0.90、对流系数 12 W/(m²·K) 和各站热流为显式合成边界条件，未录入材料实测库。轮下物性沿用已有干砂场地参数。[任务模型与适用范围](MISSIONS.md) 列明尚未标定的部分。

## 泵站模型的设计输入

下列数值用于合成对照实验，没有实物牌号、泵台标定、管网测量或电池包放电试验的背书。设计来源为 `src/recovery/spec.ts`、`hydraulics.ts`、`extractor.ts` 和 `src/missions/plans.ts`。它们不修改已有材料卡。

| 部件 | 输入 | 单位与适用范围 |
|---|---|---|
| 前池、泵井、水 | 39 与 12，998 | 平均截面积 m²，恒密度 kg/m³ |
| 移动泵 | 6.35，760，0.62，85，258，0.0045，3540 | 关死扬程 m、泵曲线系数 s²/m⁵、效率、空载功率系数 W、额定角速度 rad/s、转动惯量 kg·m²、功率限值 W |
| 固定泵 | 7.10，1020，0.69，135，296，0.009，4900 | 同上 |
| 管网 | 东井 610、西井 225、固定 405 | 二次损失系数 s²/m⁵。仅在本任务的管路几何假定下适用 |
| 供电包 | 16 Ah、51.2 V、7.5 kg、94 A | 端口热限流从 52 °C 开始，3.5% 低电量保护。整包聚合质量已计入车体，附加饰件不另计质量 |
| 触板 | 360 N/m、6 N·s/m、7 mm、2 mm | 主刚度、阻尼、触发、释放。27 mm 后追加 6000 N/m 止挡 |
| 清污耙 | 0.13 m/s、260 W、0.046 kg/s | 正向工作。堵塞取决于截留质量，通流比例下限 0.018 |
| 解卡机构 | 900 N、0.19 m/s、180 mm、310 W、80 J/K | 堵转力、空载反向速度、有效退出行程、堵转功率、集总热容。等效受压面积 0.85 m² 已合并摩擦影响 |

进水测量参考 [USBR 矩形堰公式及适用条件](https://www.usbr.gov/tsc/techreferences/mands/wmm/chap07_09.html)。额定扬程、污物截留、机电热保护和能量阈值仍需独立的部件试验。
