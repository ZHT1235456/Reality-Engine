# 工程模型、测量臂与交换规则

## 交互

1. 顶栏打开工程模型。直接拖入文件，或点“读取 F-116 法兰 · STEP”。有依赖的模型一起选中，或把主文件和引用的几何文件放进一个 ZIP。此时应只有一个可辨认的主文件。
2. “检查”列出每一连杆的质量来源、局部质心、惯性张量、离散质量诊断、警告及来源文件摘要。切到导入页可更改单位、向上轴或 STEP 目标弦偏差并重读。重新读取会另开修订历史。
3. 左键拖动旋转检查，滚轮缩放。点击实体或进入“部件”，按外观或接触件编辑。编辑器中长度为 mm，角度为 °，密度为 kg/m³。上方按钮或 Ctrl Z / Ctrl Y 撤销或重做。按“连接”选择父连杆下的关节、限位和阻尼，或指定末端工具点。保存工程得到 .reality。
4. 点击“进入仿真”。装配外包框居中落到实验室地面上方，初始最低点间隙另设。相机和爆炸图只改变显示。M-475 工具点位置相对设计坐标原点，目标按 Y 向上给定，默认控制器只在固定基座模式可用。关节控制读取延迟编码器，电机输出有力矩或力上限。失电后仍计算重力、阻尼、接触和限位。
5. 右上角导出当前记录。模型选项里的 GLB 与 glTF 包含当前帧刚体层级、三角面、设计基色与金属粗糙度。OBJ 按部件输出，米、Y 向上，无 MTL。独立二进制 STL 为毫米、Z 向上。无独立装配外形的场景按几何代理输出。网格场、光学帧、海面、地面、光照、标注和隐藏状态不写入上述几何。另存 VTK 或传感器记录。
6. 工程场景另可输出设计零位的 .reality 和 URDF ZIP。后者含 robot.urdf、mapping.json、局部米制 STL，连杆和关节名使用编号。导入单独 URDF 时需根据外部软件设置固定基座和驱动，不包含工具点、控制律、载荷或实验历史。完整复算使用实验存档。

## 文件语义和限制

| 输入 | 支持的语义 | 需要留意 |
|---|---|---|
| [STL](https://www.loc.gov/preservation/digital/formats/fdd/fdd000505.shtml) | ASCII 与二进制三角面 | 默认 mm、Z 向上，无材料和连杆信息 |
| [OBJ](https://www.loc.gov/preservation/digital/formats/fdd/fdd000507.shtml) | 顶点、负索引、多边形耳切、对象、局部 MTL 漫反射色 | 默认 m、Y 向上。单个对象取首个材质。拒绝不共面的多边形 |
| [glTF 2 / GLB](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) | 层级、仿射、镜像、索引、交错或稀疏位置、三角面与条带、扇形、PBR 主色 | 米、Y 向上。暂不处理蒙皮、纹理、必需扩展或变形动画。静态读入为一个刚体 |
| [STEP / IGES / BREP](https://github.com/kovacsv/occt-import-js) | 本地 WebAssembly 解码，保留实例路径与实体主色 | 前两者依据文件换算为 m。BREP 缺省 mm。默认 Z 向上。只保留离散外形，不生成特征树、约束或曲面回写 |
| [URDF](https://github.com/ros/urdfdom/tree/rolling/urdf_parser/src) | 单根树、质心惯性、外观、碰撞体、转动、连续转动、移动、固定、限位、阻尼、干摩擦 | 默认为 SI、Z 向上。局部网格为 STL / OBJ。暂不处理 mimic、传动、宏、控制器。无 collision 时按文件无接触，可手动启用外观代理 |
| [MJCF](https://mujoco.readthedocs.io/en/latest/XMLreference.html) | 局部位姿、默认类、fromto、质量密度、显式惯量、独立根体或地面基座、单轴、球铰与固定 | 顶层自由与固定系统须分开。每体至多一个关节。球铰暂不支持摩擦和限位。复杂材料、执行器、世界设置、接触掩码、腱和传感器不按原软件运行 |
| .reality | 版本 1 工程，Y 或 Z 向上 | 文档内部 SI、行主序惯性矩阵、四元数 xyzw，读入会重查结构与预算 |
| [ZIP](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) | 单卷、未加密、UTF-8，相对路径，存储或 DEFLATE，逐文件 CRC | 不支持嵌套、ZIP64 和多主文件选择。不将归档解压到磁盘 |

读取上限为 96 MiB、512 文件、4,096 个几何件、128 刚体、480,000 个输入三角面和 160 万个输入顶点。支持直接作为资产输入的文件只从本次显式选中的集合读取。遇到同名依赖要先消除歧义。巨型装配请分段处理。受导出细分级别影响，输出几何可能超过再导入上限。铰链限位限于零位 ±π。URDF 无标准球铰，弹簧、多个根体或无行程限位的移动副应保留为 .reality。

闭合体先查有向棱、开放边和独立壳，去除退化三角面、缝合顶点并尝试定向。单点拼接的双扇区、自交、共面重叠或相交检测超预算时，不由该壳自动推断质量。几何与惯量失败时不补洞。URDF 等显式质量与惯量优先。URDF 缺少惯量且有碰撞几何时由碰撞几何推断，其他普通网格体由可见几何推断。空腔按嵌套深度处理。各部件独立计入，未消除交叠。未知质量的根体须固定，未知质量的非根体只可静态查看。用户显式启用的包围盒估算可能显著高估有孔件。导入实验默认选三角面，球对表面及表面对无限平面使用离散面，其他组合仍使用 26 向外包或局部包围盒。圆柱采用外切 16 棱柱。编辑器预览显示三角面，下拉框中的外包、包围盒与无接触选项只改变实验。未给定碰撞细节时不能确认孔隙配合。

## 批处理

```powershell
node scripts/sim.ts workcell model=public/models/F-116.step density=2700 deflection=0.01 seconds=0 geometry=glb,reality out=reports/runs/sample
node scripts/sim.ts workcell drive=1 axis1=45 seconds=1 geometry=urdf,glb out=reports/runs/robot
node scripts/sim.ts workcell model=reports/runs/robot/workcell-urdf.zip drive=0 seconds=0.3 out=reports/runs/passive
node scripts/sim.ts replay file=reports/runs/passive/workcell.json out=reports/runs/replayed
node scripts/sim.ts uav seconds=0.2 geometry=glb,stl out=reports/runs/airframe
```

`assets=a.bin,b.stl` 提供附属文件。支持 `unit=mm|cm|m|inch`、`up=Z|Y` 和以 mm 计的 `deflection`。批量 JSON 作业顶层支持 model、assets 数组、unit、up、deflection、geometry 字符串与 body ID。场景参数放入 params。CLI 的 0 s 作业只检查初始条件。带连杆的静态工程不应以动能或位置误差作为控制验收。

## 复核路径

- 重建法兰与原生参考用 `python reference/cad.py`，再运行 `node scripts/cad.ts` 得到 [32 次离散对照](reports/cad.md)。
- `node scripts/workcell.ts` 重做 [机械臂测试](reports/workcell.md)。包括不可达和电机饱和，默认样机参数属设计假设。
- `node scripts/export-check.ts` 后运行 `python reference/exchange.py`，用独立读取器检验 [134 个构型和六个 GLB](reports/exchange.md)。参考依赖见 reference/requirements.txt。

## 孔缘接触复核

[原始零件](public/models/F-116.step) 使用毫米，为自主设计的单件。STEP 的 Z 轴转到实验室 Y 轴。轮毂外径 48 mm，端面位于 76 mm 高，通孔半径 13 mm，键槽沿 +X，宽 6 mm。周围有 8 个带沉孔的安装孔以及定位孔。无实体试验数据。三档离散请求弦偏差 100、10、1 μm，三角面分别为 3560、6488、20292。随应用保存相同网格和源文件 SHA-256，复算无需文件对话框。

```powershell
node scripts/flange.ts
node scripts/clearance.ts
node scripts/sim.ts clearance mesh=2 offsetX=-8.55 radius=5 mu=0 seconds=0.15 stride=100
```

[质量积分](reports/cad.md)与[孔缘接触误差](reports/clearance.md)是两种检查。前者比较体积、质心和惯量，后者比较时刻、法向与冲量。二者都不能证明没有漏掉局部配合。狭缝处应结合显式尺寸、网格级别及步长研究。原始 B-Rep 仍是尺寸基准。
