# Reality Engine · 多物理场实验室

在 Windows 本地运行的研究型仿真项目。浏览器与 Node 共用 TypeScript 双精度求解器，水槽还提供嵌入式 Rust/WASM SIMD 双精度内核。没有引入现成物理引擎。中文三维实验室、批量 CLI 和复算脚本均在本仓库。

**Windows 快速启动**　双击 [Reality Engine.exe](release/Reality%20Engine.exe)，按空格运行，按 Ctrl+K 切换场景。便携版需要 WebView2，右上角可退出。仅下载源码时请参阅[桌面版构建说明](#桌面版与五个外场)。

## 运行截图

![K-12 在山谷越野外场，右侧为速度、步态与地形参数](reports/screenshots/quadruped.png)

*本次开发版的山谷越野界面。按空格启动，观察机器狗如何绕过岩块、抬足跨过土脊，再跳过窄沟。下方四图为项目已有的三维视口截图，点击可看原图。*

| 四旋翼 · 低空穿越 | 无人艇 · 近岸巡航 |
|:---:|:---:|
| [![四旋翼与交错航门](reports/screenshots/uav.png)](reports/screenshots/uav.png) | [![双体无人艇与港池](reports/screenshots/usv.png)](reports/screenshots/usv.png) |
| **无人车 · 沙丘越野** | **人形机器人 · 高架作业** |
| [![四轮驱动车与砂层测站](reports/screenshots/ugv.png)](reports/screenshots/ugv.png) | [![人形机器人与高架检修道](reports/screenshots/humanoid.png)](reports/screenshots/humanoid.png) |

## 技术原理

### 从外力到三维运动

[世界求解器](src/dynamics/world.ts) 把一次仿真推进分成固定子步。无约束刚体先用半步外力更新速度，再推进位置和姿态，最后补上半步速度更新。接触或关节约束参与时，求解器在推进前联立迭代约束冲量。界面按记录频率读取状态，渲染帧率不决定物理步长。

[刚体](src/dynamics/body.ts) 在世界坐标系保存角动量 $L$。当接触点 $x$ 受到冲量 $J$ 时，质心速度和角动量的变化为

$$
\Delta v = J/m, \qquad \Delta L=(x-x_{cm})\times J.
$$

同样大小的冲量作用在质心与机臂末端，产生的平动增量相同，转动响应却不同。姿态推进时，求解器先预测半步姿态，用该姿态下的逆惯性张量算出中点角速度，再通过四元数指数映射更新整步姿态并归一化。

### 接触、摩擦与高速碰撞

对支持连续检测的几何组合，[CCD 模块](src/collision/ccd.ts) 在当前步内寻找首次碰撞时刻。世界求解器把时间步拆到撞击点，求解碰撞响应后继续处理余下时间。每个接触点的法向冲量用于阻止相互穿透，切向冲量受摩擦上限约束。相邻步长接近时，持续接触可以复用上一步的冲量作为迭代初值。几何组合、迭代次数和最大拆步数都会影响结果，详见 [物理模型](PHYSICS_THEORY.md) 与 [已知局限](KNOWN_ISSUES.md)。

### 机器狗如何选路和落脚

[自由越野规划器](src/missions/trail-pilot.ts) 从量化高程图构建分层路线。纵向每 0.25 m 设一层，每层有 17 个横向候选位置，间隔 0.05 m。它比较机身中心与两侧足迹带的地形高差，并给换道和偏离中心线增加代价。每层只允许连接相邻位置，逐层取累计代价最小的前驱，再从终点回溯路线。

规划器把路线交给[步态控制器](src/control/gait.ts)和[全身控制器](src/control/wholeBody.ts)。遇到低脊时提高摆动足，遇到窄沟时检查沟宽和落地区高差。满足条件才减速、下蹲、蹬地，落地后检查两只前足的位置与支撑力，再由后足跨过。坡面和碎石由[高度场](src/environment/terrain.ts)描述，树木只参与渲染。当前规划依赖已知地形，尚未验证未知环境中的连续多沟穿越。

### 如何复核一次实验

运行 <code>node scripts/valley-test.ts</code> 可复算自由越野。脚本按 240 Hz 记录 16 秒，检查左右绕行、腾空、落地和保护状态。最近一次[回归记录](reports/solo/trail.json)中，纵向前进 10.18 m，跳沟期间无支撑时间累计 0.196 s，机身峰值倾角 9.28°。0.82 m/s 是巡航指令，减速和起跳也计入总时长，全程平均纵向速度约 0.64 m/s。

运行 <code>npm.cmd run solo</code> 可复算五项独立长程任务。读数会改变后续目标。例如无人艇以深浅两端声测斜距的均值为目标，按测量结果连续缩小区间，再回到基准点检查漂移。这个推断假定沿线剖面单调。上述结果用于软件回归，实物精度和参数标定状态另见 [验证报告](VALIDATION_REPORT.md)。

## 单机长程任务

从任一外场点击「长程任务」，或按 Ctrl+K 搜索设备。每台设备单独运行。默认执行一次独立诊断，依据现场读数选择复查目标。任务记录给出结果。基础工况可单独切换。

实验库将 22 个基础场景收进运动与碰撞、振动与传动、飞行基础、水槽与界面四组。搜索可直接定位组内实验。泵站协作试验已从软件移除，旧代码和报告保留作研究档案。

| [航门巡查](http://127.0.0.1:5173/#airPatrol) | [浅滩复测](http://127.0.0.1:5173/#tideLine) | [沙地勘测](http://127.0.0.1:5173/#sandLine) | [山谷越野热巡检](http://127.0.0.1:5173/#valveRun) | [高架联锁巡检](http://127.0.0.1:5173/#relayRun) |
|---|---|---|---|---|
| 穿门、标板观测、越顶返航 | 测深、倒航复核 | 驻车加载、记忆回测 | 比较温度、复测最高温处 | 按压、确认释放、撤回 |

[操作与模型边界](MISSIONS.md) · [离线交互曲线](reports/missions/index.html) · [可重演档案](reports/missions/README.md) · [数值验收](reports/stage-10.md)。`npm.cmd run missions` 复算。目标取自已知场地，每一轮沿用同一物理系统。结果仅适用于当前仿真工况，尚无整机实物校准。

## 两台机器人的双目和机械装配

在「高架作业」或「山谷越野」按 **0** 查看头部，用「双目俯角微调」以 0.5° 为步长调整 ±12°。**O** 显示光轴，**V** 在左右眼之间切换，**1** 恢复全貌。修改安装角重新初始化实验。测距与建图请选择「台阶感知」或「落足感知」。[近景、外场模型和零件明细](reports/robots/README.md) 可用 `npm.cmd run robots` 复算。

## 桌面版与五个外场

Windows x64 成品位于 [release/Reality Engine.exe](release/Reality%20Engine.exe)。双击全屏启动，右上角「退出」。本机需有 Microsoft Edge WebView2 运行时。演示和计算均可离线。源码仓库忽略 EXE，重建命令为 `npm.cmd run desktop:exe`，需要 Rust MSVC 工具链及 Windows C++ 构建工具。

启动后按空格运行四旋翼穿越，按 Ctrl+K 打开实验库。顶部场景封面来自程序自身的三维视口，切换工况会重置本次记录。

[低空穿越](http://127.0.0.1:5173/#uav) · [近岸巡航](http://127.0.0.1:5173/#usv) · [沙丘越野](http://127.0.0.1:5173/#ugv) · [山谷越野](http://127.0.0.1:5173/#quadruped) · [高架作业](http://127.0.0.1:5173/#humanoid)

以上链接供本地开发服务使用。按 5、6、7、8 切换追尾、侧跟、机载和全景，按 1 恢复默认。高架作业可按 9 查看扇扫。另有[临边停步对照回放](reports/edge/index.html)。参数、物理边界和操作见[外场手册](FIELD_TRIALS.md)。`npm.cmd test -- field` 只跑外场专项，输出[回归报告](reports/field-trials.md)。[干砂对照](reports/sand/README.md)列出模型误差和未收敛项。五个机型均为自主设计的研究原型，不能用作实际产品的适航、安全或承载认证。

## 启动

需要 Node.js 24。首次获取代码后在 PowerShell 执行 `npm.cmd ci`，再执行 `npm.cmd run dev`，打开终端打印的本地地址。已装依赖的工作区可双击 [启动实验室.cmd](启动实验室.cmd)。无需网络素材。浏览器需要 WebGL 2。服务器默认只监听本机。

| 命令 | 行为 |
|---|---|
| `npm.cmd run build` | 严格类型检查与生产构建 |
| `npm.cmd run preview` | 启动已构建版本 |
| `npm.cmd test` | 全部数值回归与报告 |
| `npm.cmd test -- 1` | 仅第一阶段 |
| `npm.cmd run bench` | 默认场景 CPU 基准 |
| `npm.cmd run kernels:check` | 检查内置水槽内核与 Rust 源文件摘要 |
| `node scripts/particles.ts` | 三种实现各重复六次，逐步对照数值与耗时 |
| `node scripts/sim.ts vof n=6 seconds=2` | 水槽气液两相流、内壁面积、动能、单元 VTK |
| `node scripts/sim.ts gate bed=18 mesh=0` | 18 mm 水深的二维提闸溃流 |
| `npm.cmd run sim -- list` | 列出实验标识、参数与频率 |
| `npm.cmd run sim -- drop h=2 mass=1 e=0.8 g=9.81 hz=240 seconds=2` | 执行标准落球 |
| `npm.cmd run sim -- batch file=data/batch.json` | 批量执行算例 |

实验数据保存在 reports/runs，支持 `out=目录`、`repeat=次数`、`stride=采样间隔步数`。步进时长向上取整至完整物理步。默认同名输出会覆盖，需保留时指定不同目录。CSV 表头按 SI 及各实验声明的通道单位解读。

查看 [操作手册](USER_MANUAL.md)、[接口](API.md)、[架构](ARCHITECTURE.md)、[数学原理](PHYSICS_THEORY.md)、[材料库](MATERIAL_DATABASE.md)、[验证报告](VALIDATION_REPORT.md)、[性能](BENCHMARKS.md)、[研发计划](DEVELOPMENT_PLAN.md)、[进展](PROGRESS.md)、[局限](KNOWN_ISSUES.md)、[交接任务](NEXT_TASKS.md)。

数值通过、参数校准和独立实物验证分开记录。原型结果不能直接用于安全认证或产品定型。

### 四旋翼实验

已启动本地服务时，打开 [Q-470](http://127.0.0.1:5173/#uav)。按空格运行，尝试阵风和姿态恢复。顶部可切换仿真、装配和分析。默认钛蓝与电光青柠，右上角调色板可选择极光蓝紫或中性黑白等六套主题。CLI 示例为 `npm.cmd run sim -- uav seconds=4 wind=3 stride=24`。运行 `npm.cmd test -- 3` 复算[公开桨叶数据](reports/propeller.md)及[飞行动力测试](reports/stage-3.md)。

### 结构与失效

打开 [硬着陆](http://127.0.0.1:5173/#landing)、[悬臂梁](http://127.0.0.1:5173/#beam)、[共旋实体](http://127.0.0.1:5173/#solid)、[相场](http://127.0.0.1:5173/#fracture)、[薄壳冲击](http://127.0.0.1:5173/#shell) 或 [材料点](http://127.0.0.1:5173/#mpm)。可视化菜单随算例提供节点、单元或连接测点数据。硬着陆实验在碰撞后可手动尝试起飞。`npm.cmd run sim -- batch file=data/landing-batch.json stride=8` 可按记录的相同操作比较三种损伤程度。

`npm.cmd test -- 4` 生成[结构测试](reports/stage-4.md)、[梁实测对照](reports/beam-measurements.md)、[硬着陆](reports/landing.md)与[材料点收敛](reports/material-points.md)。可使用 Python 3.12 创建独立环境，执行 `python -m pip install -r reference/requirements.txt` 和 `python reference/verify.py` 生成[独立复算](reports/reference.md)。项目内已有环境时直接用 `.\.venv\Scripts\python.exe reference/verify.py`。

### 地面车辆

打开 [R-620 四驱车](http://127.0.0.1:5173/#ugv)，展开全部参数可选择路形、附着、支耳厚度、碰撞壁与土壤。按 Shift 拖动运动刚体可从命中点施加冲量。按 Ctrl K 搜索全部实验。命令 `npm.cmd test -- 5` 检查[车辆数值实验](reports/stage-5.md)，`npm.cmd run sim -- batch file=data/vehicle-batch.json stride=6` 重演 11 个工况。另见 [KIT 轮胎台架的离线对照](reports/kit-tires.md)，可用 `python reference/kit.py` 下载原始压缩包并重新拟合。

### 足式机器人

打开 [K-12 四足](http://127.0.0.1:5173/#quadruped) 或 [H-24 人形](http://127.0.0.1:5173/#humanoid)，在实验参数区选择工况。适合从原地站立和横向冲量开始，再观察步行、失稳、关节损伤和足底反力。执行 `npm.cmd test -- 6` 或 `npm.cmd run sim -- batch file=data/legged-batch.json stride=16 out=reports/runs/legged`。见[数值验收](reports/stage-6.md)与[逐工况数据](reports/stage-6.json)。两种机器人都是参数化设计样机。

### 自由液面水槽

打开 [交互水槽](http://127.0.0.1:5173/#fluid)。可比较五种流体算法和单侧释放、静平衡、双侧对冲、底座晃动。执行 `npm.cmd test -- 7` 或 `node scripts/sim.ts batch file=data/tank-batch.json stride=12`。参阅[各项判定](reports/stage-7.md)、[公开水柱数据复测](reports/column.md)和[无界面基准](reports/bench-fluid.md)。

### 无人艇与破舱

打开 [M-140 双体无人艇](http://127.0.0.1:5173/#usv)。可切换横浪、回转、触底、破舱与靠岸撞击，在装配视图检查六个舱室。示例 `node scripts/sim.ts usv auto=0 initial=3.4 wall=1 seconds=4 stride=12`。执行 `node scripts/sim.ts batch file=data/marine-batch.json out=reports/runs/marine stride=24` 复算 18 个工况。见[整艇数值实验](reports/marine.md)、[零来流推进器](reports/t200.md)、[孔口复核](reports/flare.md)和[兴波阻力](reports/wave-drag.md)。`npm.cmd test -- 7` 同时检查水槽和船舶。整艇动力与受损表现未做同型实物验证。

### 感知与自主停车

打开 [感知试验道](http://127.0.0.1:5173/#survey)。点击顶部感知，再采集首圈。运行中可切换图像、深度与点云，并回看每条射线。命令 `npm.cmd test -- 8` 执行[感知与控制回归](reports/stage-8.md)，`node scripts/survey.ts` 复现[控制、误差与灵敏度对照](reports/survey.md)，`node scripts/sim.ts survey seconds=1 stride=12 sensors=all` 输出全套测量。另见 [实景图像对照](reports/stereo.md) 和[湿空气对照](reports/air.md)。

### 惯性导航复算

[EuRoC 动捕与 IMU 对照](reports/euroc.md) 使用 [ETH Zürich 研究数据存档](https://doi.org/10.3929/ethz-b-000690084) 的六个 Vicon 序列。数据仅供原授权范围内的非商业研究，本仓库不附原始记录。研究环境执行 `python reference/mocap.py --extra` 与 `node scripts/euroc.ts`。常规回归不需要联网下载。

### 机载组合导航

打开 [Q-470 传感套件](http://127.0.0.1:5173/#aerial)，从相机视角菜单选择基站全景，按空格运行。试着屏蔽定位并关闭基站，观察椭球和飞行误差。可用 `node scripts/aerial.ts` 复现 [35 项数值对照](reports/aerial.md)，或用 `node scripts/sim.ts batch file=data/aerial-batch.json stride=24 out=reports/runs/aerial` 导出 19 个工况的轨迹、连接场与光学记录。

### 热传导与实测对照

主程序菜单「… → 电芯实测对照」和 [独立交互页](reports/pouch.html) 均能查看六组观测记录。见 [电芯报告](reports/pouch.md)、[校准与留出协议](reference/POUCH_PROTOCOL.md)。`python reference/pouch.py --holdout` 从数据仓库下载校验过的 HDF5 并用固定参数生成参考解，`node scripts/pouch.ts` 复算、导出图表与测试样本。固定模型回归随 `npm.cmd test -- 8` 离线运行。

### 电池与振动

- [4S 电池](http://127.0.0.1:5173/#thermal)和[动力受限飞行](http://127.0.0.1:5173/#endurance)支持温度切片、热点、热流和分片电量。用 `node scripts/energy.ts` 与 `node scripts/energy-report.ts` 复现[30 个供电试验](reports/energy.md)。包括超过千秒的耗尽工况。
- [偏心转子](http://127.0.0.1:5173/#spin)和[双臂吸振器](http://127.0.0.1:5173/#absorber)支持脉冲、频率、材料与尺寸检查。分析区可切换时间曲线和 Welch 频谱。「… → 振动与推力对照」同时提供实测图线和标注了条件的计算结果。见[调速试验](reports/spin.md)、[动力台架](reports/propulsion.md)及[双臂试验](reports/absorber.md)。双臂的两个频率误差均超过预设 5% 目标。可用 `node scripts/spin.ts` 和 `node scripts/absorber.ts` 重算。

### 足式感知与步态

打开 [K-12 落足感知](http://127.0.0.1:5173/#trail) 或 [H-24 台阶感知](http://127.0.0.1:5173/#stair)。从「实体着色」切到「观测高程 · 落足点」，或从菜单「… → 步态与定位对照」查看[四足仿真](reports/trail.md)、[双足跨阶](reports/step-transfer.md)与 [Go2 实测对照](reports/jeplo.md)。用 `node scripts/sim.ts trail odometry=1 seconds=3 stride=12 sensors=last` 记录一段纯机载定位的仿真，不需要下载外部数据。

### 浅滩测绘与实航对照

[场景 35](http://127.0.0.1:5173/#shoal) 在 M-140S 上装有多波束阵列、相机、测距与电调观测，支持暂停选束、触底对照与失压保护。可运行 `npm.cmd run sim -- shoal seconds=10 policy=4`。界面文件与帮助可打开等比例实航轨迹、短窗速度误差与数值水槽净空。参见[实航预留结果](reports/maneuvers.md)、[两版控制](reports/reserve.md)、[首轮水槽](reports/shoal.md)及[温盐物性](reports/water.md)。

## 工程模型与测量臂

打开 [四轴测量臂](http://127.0.0.1:5173/#workcell)，拖动测量球旁的目标，按空格启动，或从顶栏工程模型打开 [F-116 法兰](public/models/F-116.step)。支持本地 STEP、IGES、BREP、OBJ、STL、glTF、GLB、URDF、MJCF 和可编辑 .reality。支持的子集及质量规则见 [模型交换说明](ENGINEERING.md)。模型导出在右上角的导出菜单中。

```powershell
npm.cmd test -- 9
node scripts/sim.ts workcell seconds=2 geometry=glb,urdf,reality out=reports/runs/arm
node scripts/sim.ts workcell model=public/models/F-116.step deflection=0.01 seconds=1 geometry=glb out=reports/runs/flange
node scripts/sim.ts replay file=reports/runs/flange/workcell.json out=reports/runs/replay
```

[工具点控制与碰撞](reports/workcell.md) · [STEP 离散](reports/cad.md) · [独立坐标复核](reports/exchange.md) · [第九阶段回归](reports/stage-9.md)

### 孔缘冲击和测量

[孔隙与局部接触实验](http://127.0.0.1:5173/#clearance)可以对比 F-116 中心通孔、键槽、台阶和外包代理。左下切换「接触冲量」，点「定位首次冲击」和右侧剖面图。记录冲击时刻、位置、相对速度、法向和切向冲量。[对照实验](reports/clearance.md)覆盖三档 STEP 网格。控制台使用 `node scripts/sim.ts clearance stride=100 seconds=0.15` 检查输出帧之间的接触明细。

### 材质、微距和图像导出

左下角「镜头与成像」可选实时、精细和摄影，用 Alt 单击零件对焦。支持 PNG 与线性 OpenEXR。[观察相机的几何与像素检查](reports/lens.md)含导出复核说明。

暂停后从「摄影」选择有限快门，可观察四旋翼、单桨、硬着陆和基础刚体等 16 组实验的段内运动。示例为 [Q-470 的曝光积分与采样收敛](reports/shutter.md)。

右下波形按钮打开性能测量。可由导出的逐帧数据重新计算 FPS、P95、RTF、主线程、GPU 和 Worker 开销。[七场景初测](reports/frames-initial.md)。

实体视图的重复零件支持实例绘制，可在性能测量里比较同一帧的两种提交方式。[读回差异](reports/instances.md)列出了实际测量值和局限。

## 水槽贴壁与溃流

- 需要查看内壁时，打开[气液两相水槽](http://127.0.0.1:5173/#vof)，拖到 0.9 s，左下切换「内壁接触」并选择「底板」。[粒子法](http://127.0.0.1:5173/#fluid)与两相法保留独立的求解和重建路径。可以观察覆盖率、真实留空的上部壁面和回落时的局部干区。
- [湿底闸门水槽](http://127.0.0.1:5173/#gate)按竖闸提升速度、上游和下游水深计算流量和闸板受力。二维截面沿宽度均匀延伸，包含气相运动。
- 在右上「文件与帮助 → 水槽与溃流对照」检查[时间步、网格和前缘](reports/vof.md)，或查看[湿底水面轮廓](reports/wetbed.md)。界面曲线是标注工况的离线数据。宏观贴壁试验没有直接验证玻璃润湿性或动态接触角。

### 复查水与内壁是否接触

打开「自由液面水槽」，在右栏选择「静水压平衡」。左下选「内壁接触」，从图例选「底板 · −Y」。底板应为 0.4500 m²，覆盖率 100%。切换「单侧溃流」，拖到 0.9000 s，同帧点「原始核」和「体积与质心」可比较采样条纹与体积偏差。读数对应显示几何。要检查由守恒体积分数推算的接触面，选「气液两相水槽」。[几何误差与反例](reports/surface-fit.md) · [光程校验](reports/optics.md)

### 壁面附近的液位

打开[壁面润湿与弯月面](http://127.0.0.1:5173/#wetting)，依次试「平直液面 · 90°」「玻璃与 PTFE · 角度对照」「亲水角隅 · 55°」。在「剖面对照」里把测点移向槽壁，查看接触线、液位、面积和水量。「实测对照」另算一组外接水浴的玻璃板数据。[模型与实测偏差](reports/meniscus.md) · [独立边值解](reports/meniscus-reference.md) · [数值成本](reports/meniscus-cycles.md)

小槽固定水量，逐帧求毛细、重力和横向体力的准静态平衡。该模型独立于米级水槽中的溃流。

### 液面和内壁

在实验库搜索“毛细波与接触线”或打开 [动态小槽](http://127.0.0.1:5173/#capwave)。拖到 0.20 s，左下选择“内壁接触”并切换到底板，使用右侧“剖面对照”放大两壁。切换“等深释放”可以观察接触线爬升。点“水波对照”查看端高、网格收敛和米级水槽的[实测频率](reports/slosh.md)。

`node scripts/sim.ts capwave seconds=0.8` 输出双相场。运行 `node scripts/wave-stress.ts` 复查模型的[适用范围](reports/wave-limit.md)。平衡润湿选 `wetting`，大幅溃流选 `fluid`、`vof` 或 `gate`。各模型的可解析长度和壁面条件不同，见[理论](PHYSICS_THEORY.md)。

### 液体与玻璃

在自由液面、两相、闸门和毫米槽中用「光路」查看接触线、穿水距离与剩余功率。侧看时先点「正入射」核对内壁。真实几何间隙可用「剖面对照」检查。用 `node scripts/glass.ts` 复算 [CPU 与显卡记录](reports/glass.md)，用 `node scripts/parallax.ts` 核对 [光线与贴壁投影](reports/parallax.md)。七组数值一致性试验不含实物标定。

## 静帧成像与湿壁复核

打开「镜头与成像」可在支持 WebGPU 的设备上追踪当前帧，点击画面对焦，保存 PNG、线性 OpenEXR 和采样日志。设备不可用时仍可操作实时 WebGL 视口。水槽还可在「光路」中区分实际湿壁和折射造成的视差。参阅[操作说明](USER_MANUAL.md)、[光学基准](reports/imaging.md)和[壁面几何](reports/surface-fit.md)。

| 静水实时视口 | 四旋翼静帧 |
|---|---|
| ![静水压平衡](reports/gallery/tank-sealed.png) | ![四旋翼逐路径积分](reports/gallery/q470.png) |

## 外场实验

[近岸巡航与现场说明](FIELD_TRIALS.md)列出场地、配置差异、单位和验证范围。[M-140](http://127.0.0.1:5173/#usv) 默认以近岸套件进入港池。命令行用 `node scripts/sim.ts usv field=1 stride=120`。交互光照和贴图从[本地资源](public/sites/credits.json)读取。
