# Reality Engine 架构

> survey.ts 从基础计划生成单趟诊断计划，mobile.ts 和 industrial.ts 根据每站验收帧重算目标。rock-route.ts 输出横向参考，控制器驱动关节，渲染层只读。


> 外场通过 solo(id) 创建独立任务参数，单个 Lab 只负责一个平台。旧协作工作台退出前端路由。


采用原生 TypeScript ES 模块和 SI 制。Node 24 直接运行 .ts 脚本，浏览器由 Vite 打包。核心无 DOM、无渲染依赖、无第三方动力学库。只在界面层依赖 Three.js。Python 参考程序放在 reference/ 下，隔离计算路径。

## 状态契约

- 右手坐标，Y 竖直向上，默认重力 (0, −9.81, 0) m/s²。向量为三元数组，矩阵按行存放，四元数 xyzw 将体轴系变换到世界系。时间单位 s，角度 rad，压力 Pa，能量 J。
- 物体原点是质心。世界态包含质心位置、质心速度、姿态和关于质心的世界角动量。体轴系的完整惯性张量经旋转变换。局部碰撞几何可相对于质心偏置，接触对中法线从 A 指向 B，正冲量作用于 B。
- 实验由明确的初始状态、定步长、外载与离散事件定义。显示帧间隔只决定发起几次求解，不能进入方程。渲染、曲线和批量输出使用相同快照协议。
- 外部参数、校准数据、独立验证数据分别管理。真实样本保留来源、试验条件、单位和转换脚本。未标定的设计参数不得当作试验数据。

## 目录约定

src/math 数值计算，src/geometry 几何和质量属性，src/dynamics 刚体和世界步进，src/collision 检测，src/constraints 约束，src/experiments 场景和遥测，src/view 三维视图，src/ui 实验控制，scripts 无界面入口，tests 验证算例，reports 机器可读结果。随阶段增加领域模块。

## 约束与机械装配

src/multibody/joints.ts 在世界坐标系装配逐行约束，用于闭链和带接触的机构。spatial.ts 以父关节排在子关节之前的拓扑序计算树形系统，空间向量上三项为角分量，所有外力矩以对应关节为原点。src/geometry/assembly.ts 将设计坐标下的零件及子装配变换展平到同一参考系，汇总质心，再把各碰撞代理和视图位置平移到质心。模型和几何接口没有渲染依赖。视图由 src/view/cad.ts 生成，爆炸与隐藏只影响检查显示。

## 飞行闭环

src/models/quad.ts 建立 Q-470 的装配、轴线、手性、脚点和转动惯量。src/sensors/sample.ts 对物理真值采样，在独立队列中注入仪器误差。src/control/flight.ts 仅接收测量、已知设计量、重力和密度。油门目标经 src/dynamics/power.ts 的电池、电机、热容再进入 src/aero/propeller.ts 的负载模型。src/experiments/flight.ts 以真实作用点给刚体施加载荷，积分后记录事件和观测。飞行动力默认每秒 480 步，导航接收机 20 Hz，IMU 与姿态仪 240 Hz，磁强计 50 Hz，控制目标 120 Hz。

物理线程没有网格对象。快照 extra 保存轴转角和相对安装变换。主线程在 CAD 部件上重建姿态，剖切和拆解只改变当前显示。物理线程处理同一帧的动作后立即同步该帧，待处理请求独立计数。测量 CSV 对所有时刻的字段取并集，早于第一次传感器交付的原始数值留空。

## 结构与场数据

- src/math/sparse.ts 保存 CSR 与组装、Dirichlet 消元、共轭梯度、小系统 Cholesky 分解和低阶特征模态。src/math/band.ts 为固定带宽的对称直接法。src/fem/assembly.ts 根据单元自由度编号自动选择带存储或 CSR，数值同为双精度。带宽 b 的分解时间 O(n b²)，存储 O(n b)。大带宽时采用对角预条件共轭梯度，每次迭代 O(nnz)。
- src/fem/beam.ts、tetra.ts、shaft.ts 分别处理一维梁、三维实体和圆轴网格。adapt.ts 以恢复应力差标记单元并对共边单元统一二分，返回父单元与新增节点映射。时间积分、材料内部变量和应力恢复分开。增量迭代期间不写入塑性历史。
- src/damage 处理内聚区、弯曲连接、疲劳和历史场。Q-470 落架与机臂从初始时刻就是独立刚体。破坏使约束与碰撞过滤变化。src/dynamics/system.ts 对当下仍连接的刚体计算整机惯量，同时保留所有已脱开部件。src/multibody/pair.ts 联立解锚点的三向平动与三向转动，消除约束间的局部耦合后再解非线性弯曲关系。
- src/soft 下的 XPBD、离散壳、MLS-MPM 拥有独立状态。薄壳和试验球一起参与接触投影，试验球帧由 XPBD 输出。刚体场景的几何代理不对这些自由度再积分。
- Rig.grid 是随实验定义传输的拓扑，Rig.field() 是可回放的节点与单元数值快照。节点坐标按世界米制存放，场通道用 SI，显示倍率只影响量程标签。src/view/fields.ts 负责顶点缓冲复用和图例。JSON 保留拓扑与逐帧数组。VTK 按体单元、三角形或点集写出。刚体表另用 CSV 导出。

## 地面车辆和工作区

`models/rover.ts` 按结构分组构建主车、前防护、四个轮总成与显示连杆。转动体轮廓、质量和惯性由几何层积分。统一的接触循环依次更新 `vehicle/crash`、`vehicle/suspension`、`vehicle/contact` 与一般刚性接触，迭代后提交一次塑性与压密。控制器、轮速编码器与导航按外步采样。地形控制格的 FP64 物理状态转为 FP32 观察快照，视图在相同基函数上重建路面。

`ui/workspace` 管理实验搜索和三个工作区，`ui/instruments` 绑定读数与时间尺，`ui/markers` 从当前帧投影局部测点。`ui/impulse` 使用命中点处的有效质量生成物理输入。浏览历史和选取观察点不写入世界。主题只改样式、照明与部分涂装。重建失败保留已有的实验及控制参数。

## 浮动基座与控制周期

- `models/dog.ts` 和 `models/human.ts` 按关节建立装配，`robotics/anatomy.ts` 由装配质量性质、关节基、接触垫位置生成树。质心参考系与转轴原点保持独立。视觉与碰撞代理使用各段质心偏置。
- `multibody/floating.ts` 给出基座加转动关节的约化坐标运动学、力递推、质量阵和冲量映射。用 `reference/floating.ts` 将每一姿态重新放到含六个虚关节的独立空间代数树上检查。两路共享基本数学运算。
- `robotics/dynamics.ts` 组合 `actuator.ts` 与 `contact.ts`，步内因式分解广义质量阵并按需复用响应列。24 关节系统每步分解 30 阶稠密矩阵。复杂度约 O(n³) 加接触行迭代，适合中小型树。
- `sensors/legs.ts` 产生带时间戳的观测，`control/gait.ts` 与 `balance.ts` 规划足端和侧向支撑，`centroidal.ts` 预测支撑力，`wholeBody.ts` 生成转矩请求。外部控制读取观测与设计参数。真值只用于积分、能量和误差评估及自主机电特性。
- `experiments/legged.ts` 默认输出 240 Hz，反馈 480 Hz，转矩和接触最少 960 Hz，加密时最少 3840 Hz。非默认输出频率将内层采样提升到整倍数。世界代理不重复积分，`bodyFrames` 从关节树发出逐段状态，`Rig.impulse` 负责用户施力。Worker 按固定步重放完整指令。
- `experiments/conditions.ts` 保存可复现实验参数组合。配方不含轨迹。UI 的 `tuning.ts` 将枚举与布尔量映射到选项与开关，`instruments.ts` 从当前物理快照读数。图表可掩去不存在的零力矩点。

## 水槽与流体场

- `fluid/mac.ts`、`liquid.ts`、`advection.ts`、`capillary.ts`、`remap.ts` 实现交错投影与粒子网格传递。`fluid/neighbors.ts` 和 `sph.ts` 独立完成邻域积分、弱可压缩和双投影。共享的 `state.ts` 只统计量，不改变求解。计算代价约 O(P + G + I W) 与 O(P + I P k)，P 是点数，G 是矩形网格单元数，W 为湿单元数，I 为迭代数，k 为支撑内平均邻居数。
- `experiments/tank.ts` 在槽体坐标系组装加速度，场快照每点 9 个 FP32 量，由 Worker 转移专属缓冲，求解状态保留 FP64。UI 用 `geometry/liquid-surface.ts` 体积分布重建双网格，仅在展示液面时执行。三角形不参与压力和质量计算。交互端给水槽全量场历史留 256 MiB 上限，CLI 可以指定采样间隔。

## 无人艇

- `models/hulls.ts` 与 `models/vessel.ts` 将放样外壳、内腔、碰撞凸包、横梁、推进器和舵装配到同一设计坐标系。组件质量与干态惯量来自装配，六个舱独立裁剪。
- `hydro/section.ts` 以裁剪多面体的矩计算水线、排水体积和惯性。`statics.ts` 计算初始平衡与微扰刚度。`sea.ts`、`potential.ts`、`loads.ts` 和 `propulsion.ts` 给出入射场、双向辐射波、壳面载荷、附加惯量与双桨双舵。`michell.ts` 仅作稳态离线参考。
- `experiments/marine.ts` 先采样测深与导航，由 `control/course.ts` 驱动差动油门与舵角。在约束前计算流体载荷和附加惯量的冲量响应。用 `contactFilter` 将正面码头的艏部接触交给 `crush.ts`。每个子步后先重建压溃舱，再由 `opening.ts` 与 `flood.ts` 求净流量、通量动量、重心和惯量，更新碰撞代理及辐射波。
- 设计坐标与当前质心之间的变化用 `Rig.frameOffset` 同步，艏部永久变形用绕肋板的轴向缩放表示。Worker 记录模态系数，显示端 `hydro/wavegrid.ts` 作二维逆变换，`view/ocean.ts` 将辐射波与同一入射解叠加并计算反射。回放不独立推进水面。

## 在线观测与传输

试验道将静态碰撞几何传给 `geometry/rays.ts` 的无栈光线求交树。图像与激光使用同一表面，工具和反演程序都不需 WebGL。分辨几何、光学材料、空气介质和渲染材质由不同模块管理。`sensors/optics.ts` 用时间戳队列模拟采样、丢包、传输和交付。相机在曝光时刻取位姿，旋转激光每列插值一次。感知系统仅在到达记录步发布新包，UI 和科学导出可以访问参考量，控制只读约定的测量字段。

`experiments/survey.ts` 将环境、`VehicleSystem`、`GroundNavigation`、`ScanDriver` 与光学测量组合。动力学步开始用最近可用的原始测距和融合状态发布控制命令。步末依据新的位姿、加速度和电机转速生成测量。EKF 在本地重放迟到测量，只重算估计器状态，历史命令和动力学轨迹保持不变。相机与激光、定位分别使用不同的伪随机数流。热源、风、摩擦和薄膜水量连续演化。

感知界面按回放位置从历史向前查找最近的已到达帧，场景中点云使用各束距离。真值校正选项由绘图和 PLY 共用。控制器使用扫描列自身坐标，未使用绘图校正。稀疏记录经 Worker 结构化复制，测距仪仍会使用前一圈，不允许拆出其缓冲区。CPU 时间开销以射线查询和匹配代价体为主。内存预估覆盖完整录制和标定，不含浏览器复制与导出峰值。

### AerialSystem

`buildQuad` 的扫描套件分支在装配时求新的惯量与质心。机体局部安装点相对设计原点定义。惯导估计的参考点为 IMU，`Airborne.current` 搬移回当前装配的质心再接入 `FlightSystem.navigation`。仅初始化时已知摆放状态。飞行控制读取上一步送达的数据及预测值，当前步的施力、积分、气象状态和视线判定产生后续采样。六个定位杆的碰撞和成像使用相同尺寸与位姿。感知页不能改变滤波器或推力。导航覆盖层从回放帧读取估计量、协方差与各站最后一条未过期记录，不访问运行中的估计器。

### 多速率热场和振动台架

`thermal/heat.ts` 只接收体元热容量、方向热导率、接触和边界及热源。`dynamics/series.ts` 处理四片电路可行域与热源记账，`thermal/pack.ts` 区分内部峰值、表面温度和仪表读数。`experiments/energy.ts` 将电源接到外部飞行步，跨步汇总热量，携带上次热场求解时间。体元关联主刚体局部坐标。CPU 使用双精度，视图复用实例几何。

`fem/rotor.ts` 与 `fem/branch.ts` 独立实现弹性转子和对称分支台架。二者都由场景定义台架尺寸，将求解结果映射到网格截面、运动组和未截断历史。机臂用一段蒙皮，支臂使用多片分区以保持装配选取。通用频谱 `sensors/spectrum.ts` 被 ADC、信号分析及数据复算共用。外部报告 JSON 按需加载到 `ui/studies.ts` 和 `ui/pouch-chart.ts`，不在仿真步内读取实验曲线。静态报告的重置按钮仅传递可编辑的初值。

### 落足测绘与离线定位

场景 `trail`、`stair` 调用 `RobotSystem.attachFeedback`，通过 `TerrainNavigator` 替换无延迟地形探头。三角面光学环境与接触地面共用几何定义，机载仪器参与质量积分。测量质量、延迟队列、机身状态估计和地图各自管理时间。控制端只接收标定、深度、置信度、回波和机身估计记录。实际地形仅交给触地求解、光线测量和控制后评分。地图快照与光学记录一同稀疏传送，渲染和回放只读。

`robotics/odometry.ts` 共用滚动接触速度公式，`go2.ts` 适配外部录制硬件，`sensors/legs.ts` 适配 K-12 与 H-24。离线 `sensors/scan-motion.ts` 和 `registration.ts` 在机身增量上做逐点校正和体素平面配准。实测动捕只用于初始化对齐与评分。UI 按需载入统计曲线，实测轨迹不驱动仿真。

### 水面控制和试航对照

src/experiments/shoal.ts 组合了 marine.ts 的六自由度船舶、固定测量夹具、干湿界面的光学传感、双程声呐与电调监测。IMU 与 GNSS 经 Helm 导航模块交给 control/bathymetry.ts。声学传感从静态碰撞体建独立 BVH，接收艇的变化质心通过 designPoint 修正固定安装点。底部拟合的接口 Ping 排除真值和误差字段。回波在物理子步交付，外层输出仅发送到达事件。图形按历史索引回溯，逐束测量工具与视图同步。ref 侧 reference/keel.ts 在未读取估计值的条件下计算整船离底间隙。

src/hydro/maneuver.ts 和 math/least-squares.ts 为另一路面向外部实船记录的平面推进和参数辨识。实验协议、输入哈希、拟合参数、留出评分和重复航次审计分别保存在 reference、data/maneuver 和 reports。scripts/hydro-summary.ts 只提取前端所需图线，工具栏按需加载。报告图的坐标轴保持同一缩尺，所有误差统计取完整分辨率。

## 工程模型交换与操作

- `exchange/import.ts` 统一接入磁盘选中的显式字节集合。浏览器的导入 Worker 可终止，120 s 超时。STEP / IGES / BREP 使用本地 [OCCT 转换器](https://github.com/kovacsv/occt-import-js)。`model.ts` 约束可序列化 Project，`topology.ts` 检查有向闭壳，`physical.ts` 把可见装配、接触代理和质量来源同时编译到同一连杆坐标系。外部标识符不作为运行时刚体 ID。
- `ui/engineering.ts` 独立预览，`exchange/history.ts` 用不可变修订实现 40 步撤销，跨修订复用未改几何。进入实验才提交至 `experiments/workcell.ts`。装配本地零位、质量中心和实验地面平移分开存储。世界与预览的质量均来自同一编译器。控制器通过编码读数和速度电机工作。场景帧携带测头位置和目标，拖动只记录参数事件。
- 工程跟随初始化配方进入动力学 Worker，仅随初始请求发送。Worker 回传配方增量时由主线程重新附上原始设计。序列化输出由 `exchange/output.ts` 区分几何快照与关节设计。`snapshot.ts` 用 CPU 表面构造器和真值状态，离屏也可运行。
- 桌面端使用 [Tauri 原始 IPC](https://docs.rs/tauri/latest/tauri/ipc/struct.Request.html)，每次最多 1 MiB 数据和 8 B 顺序头，单任务、无路径访问接口。Rust 由系统对话框获得文件名，核对后缀，写入同目录临时文件，结束时核对块数和字节总量、刷盘并[替换目标](https://docs.rs/tempfile/latest/tempfile/struct.NamedTempFile.html#method.persist)。浏览器下载使用分块 Blob，CLI 按块写文件。

### 几何、时间和渲染的分离

- `geometry/triangle-tree.ts` 在面局部空间构建扁平二叉树。一次预序遍历，用 escape 索引跳过整棵子树。包围盒、单侧半空间和剖切平面共享树。深冻结后的边界可以跨实验共享，刚体和热启动缓存仍独立。
- `geometry/intersections.ts` 检查相交与顶点扇区，`geometry/planar.ts` 在 FP32 量化后对板材端面做局部翻边。几何谓词由 robust-predicates 提供。三角树、闭合判据、扫掠、接触响应、张量积分均为项目实现。
- `collision/surface.ts` 及 `collision/surface-sweep.ts` 以细表面处理球和无限地面，其他形状回退到外包。求解器只存发生瞬时冲击的碰撞体位姿和相对速度，三角面按模型、索引、面数回查，避免逐点复制网格。`geometry/contact-section.ts` 从几何求交重建截面，不读取渲染网格。
- `experiments/impacts.ts` 在输出帧上增量索引瞬发接触。时间轴和 `ui/impact-desk.ts` 按已有历史选择事件，不改变计算。实际求解中一个输出步内的所有接触行写入接触 CSV，命令行抽帧仅压缩常规通道。

### 刚体求解中的数据复用

`WorldOptions.fastJoints` 默认启用。只有各关节采用内置的两体约束行且未重载 solve 时，才统一展开到 `multibody/sweep.ts`，以相同顺序计算。先为参与者复制速度、角速度和角动量，防止外部持有的状态、起始加速度记录与隐式中点快照被修改。每行仍按更新的角动量重算角速度。混合约束、定制连接和损伤关节保持原路径。可关掉该选项逐行核对。

离散检测与同一构型的连续检测重用代理，冲量解算投影后重新生成。36 个及以上的几何代理使用 `collision/swept-pairs.ts`，每个轴计算常加速度平移的端点以及区间内的极值，另加以刚体质心为基准的转动弧长界。按分布跨度与总投影宽度之比选轴，排序淘汰没有重叠的区间，地面单独处理，恢复原对序再求时间根。候选多于 262144 时回到常数额外存储的全对检查。排序扫描的基本原理参见 [GPU Gems 3 第 32 章](https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-32-broad-phase-collision-detection-cuda)。此处仍在 CPU 运行。

## 线性成像

`src/view/reflections.ts` 与 `machining.ts` 为观察专用材质。`film.ts` 管理一个带深度的 RGBA16F 场景缓冲及双缓冲历史。实时绘制和静态增量采样分别计时。屏幕辅助和投影拾取只使用原始中心相机。曝光、对焦及导出在 `ui/lens-desk.ts`，EXR 导出器按需加载。物理求解器不访问三维材质。

有限快门在单独的 Worker 恢复实验和操作记录，在曝光时段通过 World.onDrift 收集每个活动刚体的运动段。复算末态通过核对后，LongExposure 才把采样绑定到 Film.exposurePose。每次绘制后恢复观察姿态。摄影历史缓冲采用 RGBA32F，精细模式为 RGBA16F。

交互计时分为 `diagnostics/frames.ts` 的步数与帧间隔归并、`view/meter.ts` 的异步 GPU 环形队列、`view/resources-audit.ts` 的逻辑资源估算和 `ui/run-desk.ts` 的前台控制。渲染调用的 ID 与采集序列号联合识别异步结果。帧间隔只使用发生实际绘制的循环起始时间。逐步物理代价按 Worker 批次总时长除以步数。

每次载入实验创建独立的 CadBank，供组件按几何、表面处理和颜色共用资源。`view/instances.ts` 在实时实体绘制期间暂时以更新后的实例矩阵替换重复件。观察相机中的反射、阴影与主视图使用同一份姿态。按局部原点计算实例变换，水下部件保留单件视锥测试。曝光和导出继续使用原始装配。`view/image-audit.ts` 支持独立的同帧回读。

### 水槽计算边界

`kernels/particles` 是无外部依赖的 Rust 库，按 [wasm32-unknown-unknown](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html) 加 [simd128](https://doc.rust-lang.org/core/arch/wasm32/index.html) 编译。每个 JS 执行环境只编译一次模块，每个 Liquid 各有实例、容量限制、交错面网格和重采样链表。初始化先分配全部 Rust 存储，再以 [WebAssembly.Memory](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory) 上的视图连接网格、旧场、权重、标记点和仿射梯度。热路径不增长内存。主线程和 Worker 的实验各自独立。Worker 只转移新复制的显示帧，保留求解缓冲。

速度散布与回采、压力采样、中点平流、重采样使用可替换的四个入口。液相标记、黏性、压力投影、界面条件、速度延拓、时间步长、边界冲量和能量账本仍由 TS 双精度实现。内核逐对处理沿网格 X 相邻的面，保持每个粒子的标量归约顺序，使用标准 [f64x2 操作](https://doc.rust-lang.org/core/arch/wasm32/fn.f64x2_add.html)。不启用 relaxed SIMD、FMA 合并或近似倒数。后续如改 Rust 源码需执行 `npm.cmd run kernels` 重建并提交内置镜像。

### 播放与求解线程

`Playback` 用单调墙钟维护待算仿真时间，界面刷新与 Worker 完成均可发起求解，同一时刻只有一批未完成的推进请求。第一批计算一步，之后按已测开销估算 25 ms 的步数，单批上限 96 步。等待中保留额度，回放至已有历史尾部时只扣实际回放的步数。无画面刷新超过 100 ms 时停止完成回调续发。挂起时截断积压的墙钟时间，模拟进度因此减慢，固定物理步与全部已算快照仍保留。

### 守恒气液流

`fluid/plic.ts` 是无状态立方体几何积分。`fluid/transport.ts` 重建法线，用分向扫掠通量同时更新体积分数和交错速度。`fluid/mixture-pressure.ts` 使用 Neumann IC(0)-PCG。`fluid/mixture.ts` 组合黏性、体力、压力和子步。`fluid/gate.ts` 将可通过面的索引表与压力及输运两侧共享，以每个面心开启时刻分裂积分。边界只允许从闭合向开放演化。没有运动边界的场景不分配挡板标记。

`phase-readout.ts` 把双精度相量与面场变成独立可转移帧，侧壁求交、质心和水量均在求解线程读出。显示侧 `geometry/poly-liquid.ts` 裁切单元并扣除相邻单元在共面处的液体多边形，保留分片线性界面间的台阶。`wetted.ts` 逐三角面核算接触面积、轮廓线和有向体积。绘图不回写求解场。二维闸门按真实宽度 150 mm 拉伸，VTK 同样按一个展向单元导出。时间序列逐场估算字节数，交互回放预算 256 MiB。

### 水槽重建的双实现

`VolumeSurface` 拥有显示网格，`ParticleSupport` 通过空间哈希及并查集找连通组。TS 管理非线性迭代和法线拆分。可选 Rust 路径在 `kernels/surface` 完成密度、镜像、过滤、三角化、形状微分和积分。准备阶段检查整个允许阈值范围内有机会发生符号变化的双网格单元，依原顺序保留，反复求值时只访问相邻样本。最后完整重算一次标量场，供光学路径及导出使用。内存视图从不跨线程转移。超过固定容量或 WASM 不可用时由同方程的 TS 接管，界面在偏差读数提示内显示。离线执行 `npm.cmd run kernels` 生成两个独立模块，`npm.cmd run kernels:check` 核查嵌入镜像与当前 Rust 源文件。

### 毛细量槽

`Meniscus` 仅依赖数学、物性库。装配切线和势能共用网格与求积。自适应线搜索比较差分能量，带状分解复用工作区。`wetting.ts` 生成 SI 场与回放序列。液面有限元拓扑、渲染的水体外壳、接触面提取和导出剖面共用同一套顶点。底板和侧面只用于闭合体积，不纳入自由液面能。分开侧壁的着色法线，保留连续的物理索引。

`MeniscusPath` 逐单元保存四角高度及实际边界，CPU 与 GLSL 根据射线与两条对角线的相交参数分段积分。只在光线穿过的网格内工作，最坏遍历 nx+nz。光程之和保留水面之上的空气段。实测对照按需载入 `diagnostics/capillary.ts` 和带来源的数据，和三维量槽的质量边界隔离。

### 两相界面载荷与记录恢复

`TwoPhase` 提供可选的 `InterfacialLoad`。每次子步先输运相率与交错动量，再更新物性、推进黏性，交给 `WaveChannel.accelerate` 处理表面势及体力，随后作压力投影与物理压强恢复。周期分析单独位于 `diagnostics/standing.ts`。通过 `fields.ts` 中原始单元场与 `waterline` 分流，VTK 可取有限体积数据，三维曲面、光程与剖面共享连续水线。剖面对照还可直接重建每格 PLIC。未选择界面载荷时保留两相溃流原有行为。

`SimulationStream` 和 Web Worker 的事件注册分离。每批只发布整步快照。中止时保留已完成帧、对应步数和已经执行的操作，丢弃求解器实例。主界面作废未完成请求，回退超前的实时输入。恢复会创建新的消息代号并从初值重演至选定时刻。延迟到达的旧响应无法追加到恢复后的记录。显式异常中止可恢复，进程崩溃只能恢复至主线程已收到的记录。

### 光学计算

`src/tracing` 从冻结的液体几何读入三角面、介质编号及内壁尺寸，构造顶层实例和底层几何两级 [BVH](https://www.pbr-book.org/4ed/Primitives_and_Intersection_Acceleration/Bounding_Volume_Hierarchies)。12 桶面积代价划分，节点深度优先存储，可用跳转位置无栈遍历。CPU 与显卡共享 FP32 顶点、索引和层次，CPU 在 FP64 上求交，WGSL 投影采用 [Woop 等](https://jcgt.org/published/0002/01/05/) 的主轴与剪切思路。对共面板使用面坐标计算 t。次生光线重建局部重心位置并跳过上一面。光程诊断不向物理 Worker 回写。独立 Worker 串行接收扫描和校验任务，不可用时可切回双精度扫描。

## 离线静帧与水槽边界

- `src/radiance/snapshot.ts` 在主线程复制可见实例、有效绘制区间、顶点属性、纹理和用户切面。只转移副本所有权。装配透明罩近似为薄片。刻度、辅助线与透明覆盖层不参加水槽介质判定。光源、虚拟材料和求解器材料各自独立。
- `src/geometry/tank-frame.ts` 以净口、玻璃厚度和槽底标高参数化外置角件、垫片和分层底座。实时和静帧共用。浸润区与透明窗在 `src/tracing/mesh.ts` 统一成闭壳边界。静帧通过 `src/radiance/bonds.ts` 用底窗顶点替代重叠胶面。独立光路工具仍测不含遮挡件的玻璃壳。
- `src/radiance/studio-worker.ts` 在独立 Worker 构建两级 BVH，管理 GPU 生命周期、代次丢弃和暂停边界。每个像素只有一个写者。按像素标识和样本编号重算长路径，第一次仅写入队列。一次读回完成后发送 FP32 成像结果，WebGL 实时视口和仿真 Worker 不读取这份结果。
- `src/radiance/standards-worker.ts` 运行独立几何与同一套着色器。离线 Node 检查源码指纹、计数完整性并重新计算验收误差。实机 GPU 结果和归档重算分列。

`src/radiance/exterior.ts` 负责水域外推、边界与点选求交。`src/radiance/pupil.ts` 计算相机起始介质和光圈净空。两者只消费水动力快照。在光线追踪中，外延用光学附加参数表示，解析水面、海床和有限网格同时竞争最近交点。

## 外场、现地装配与回放

`experiments/trials.ts` 定义入口参数，`environment/installations.ts` 记录固定接触几何，`view/sites` 建立按材质分批的近景。主场景使用场地日照，装配、剖切和工程视图保留可控棚灯。试验工装的可见性与固定碰撞体注册是两件独立的事。热替换时仅开发版尝试恢复初值和操作。素材不走外网。

M-140 的辐射谱与诊断射流各自保存在 `Frame.wave`、`Frame.wash`。Worker 移交每帧的只读快照，不移交下一步需要的状态。独立的 Rust 模块 `kernels/swell` 在固定内存上重建双精度波面，镜像在 `src/native/swell-image.ts`。支持 SIMD 时启用，失败回退到同阶 TypeScript。多重绘制按需建立兼容的静态顶点布局和材质组，保留每一件的模型矩阵与包围球。透明件、切面、静帧和拾取保持原始对象路径。

## 五个外场入口

- [trials.ts](src/experiments/trials.ts) 统一提供场地、图形标签与初值。GUI、命令行、Worker 和存档共享原有实验 ID。浏览器入口读取预设，命令行未指定 field 时保持实验室基线。
- 航门几何在 [apron.ts](src/environment/apron.ts) 中定义。跟踪控制只接收导航观测。判门使用真值，独立统计已通过门数和最小投影净距。
- 砂床接触与胎齿求积在 src/vehicle。src/environment/sand.ts 管理稀疏场，16 × 16 分块更改通过修订号和增量发布。颗粒快照为单独可转移数组，渲染器按状态和质量绘制。场地切换释放 GPU 缓存。
- [catwalk.ts](src/environment/catwalk.ts) 定义有厚度的有限平台。足端求解与平台表面图形读取 TerrainSpec.deck，同一宽度和高差控制临边与地坪。外场附件在装配求质量属性和生成浮动树前加入。
- 场地由 src/view/sites 构建，按材质合并静态几何。大气照明本地读取 HDR。装配检查时隐藏外场布景，仍保留求解器状态。[封面](public/field)为 WebGL 导出的静帧，仅用于实验库导航。
- 桌面入口打包本地 dist，窗口配置位于 src-tauri/tauri.conf.json。npm.cmd run desktop:exe 运行 Tauri 2 的 no-bundle 构建，复制 EXE 并生成 SHA-256。

## 机器人装配和任务层（2026-12-18）

- `src/geometry/fairing.ts` 与模型装配提供分体护壳、关节机匣及镜片坐标。渲染、惯量积分、射线安装和装配导出共用装配变换。视口的 `boresight.ts` 与 `robot-closeup.ts` 将装配坐标转换到连杆质心局部系，再用当前帧姿态成像。
- `src/experiments/operations.ts` 选择外场配置。任务清单位于 `src/missions/plans.ts`。节点只给目标和验收语义。Director 管理窗口、轮次、能源、故障及事件。移动平台与工业机器人的适配器分别在 `mobile.ts`、`industrial.ts`。定位和作业观测决定动作。独立真值审计负责评估碰撞、稳定性和能耗。
- `Lab.step` 在记录帧内反复执行平台前处理、世界积分和后处理，合并该段碰撞事件。最后一个周期才提交记录帧号。Worker 在终态截断批次。模型和命令序列可用相同接口无界面复算。持续轮次共用同一物理实例，包含随机数流、电池、绕组温度和地形历史。
- `src/missions/record.ts` 从当前帧构造节点、轮次与测量结论，`src/ui/mission.ts` 仅查看播放头之前的数据。视口的 `src/view/sites/operation.ts` 显示设施、测站和接触板位移。离线报告从计算记录生成，未被控制器或求解器读取。

## 长程任务的进程与数据边界

[南湾泵站抢排](RECOVERY.md) 从 `src/bootstrap.ts` 切换工作区。普通实验室和 `#recovery` 各自拥有一个渲染循环。跳转前在 sessionStorage 留下原实验配方，回到相同实验时尝试恢复。

- `src/recovery/spec.ts` 约束初态、场地常数、命令和场景配置。`run.ts` 的 Recovery 拥有唯一整数时钟、各平台的活动记录、供电、测量、调度、事件及独立验收。控制步长固定为 0.1 s。
- `field.ts` 复用 Lab、Director、四旋翼与艇车动力学、浮基机器人和原生控制频率。每台设备的任务清单只含作业目标。并发出动共用站内状态，各自的局部场地保留物理初态、碰撞和传感器。`pack.ts` 在车载质量件上补充电源包外观，不重复增加惯量。
- `gauge.ts` 生成双尺图像测量。`policy.ts` 隔离规划估算、延迟仪表以及站内流量控制。`hydraulics.ts` 负责两个水量控制体、双泵、热状态、供电和清污。`extractor.ts` 计算解卡链条的牵引、位移和热保护。H-24 只在支承、未接触的等待工位插入新工作，保持此前的接触史、观测、功耗与机械状态。
- `session.ts` 在 Web Worker 与 Node 复算工具间共享。输入是初始条件和带整数 tick 的命令，输出是连续的状态批次。批次长度受墙钟影响，固定步长与命令时刻保持不变。所有仿真动作先通过状态约束检查。
- `stream.ts` 的 Tape 按任务时钟索引状态。动作帧按设备独立保存，驻留时只记变化的站内量和待机能耗。车辙增量合并后再回看。已返回设备保留最后一帧，UI 显示归位时间。
- `desk.ts`、`dialogs.ts`、`presentation.ts`、`graph.ts` 和 `station-view.ts` 显示站内及各外场。对照曲线由 `scripts/recovery-study.ts` 从 JSON 与 CSV 生成，`compare.ts` 只读采样点。选择复算时只向物理线程传递配方。静态曲线不能写入动力学状态。

每次推进先执行上一时刻允许的现场操作，再采样和积分站内两个子步，最后接收现场观测、切换联锁及判定终态。这样刚取得的测量结果不能追溯改变已经发生的水量和能量交换。


### 海空编队岛礁航行

src/missions/passage.ts 负责探测、通道搜索与局部避碰。fleet.ts 传递控制参考并保存已探明掩码及通道中心。archipelago.ts 依据回放帧绘制礁缘和规划线。


### 编队水场与回放

1. `FleetLoads` 只向刚体施加作用点力，按动力学子步累计源记录。`FleetField` 从已完成的区间重建有向波包和左右桨冲量。空间哈希只做候选筛选，计算使用世界坐标。
2. `Coast` 调度每座活动礁岛的 `ReefWater`。`kernels/surf` 独立实例持有 FP64 有限体积单元、边界、通量和飞溅粒子。`ReefGrid` 同时定义岩面与水深。水体对船舶的反馈由工作线程读取，绘图不会修改求解状态。
3. 工作线程把刚体状态紧凑保存为 Float64，每个推进区间和近岸窗口只传一次。`restoreFleet` 重建只读引用和可随机寻址的记录，轨迹可直接读位置。活动画面按需展开刚体字典。命令替换、复算及导出遵循相同的时间顺序。
4. `FleetWake` 用独立的 WASM SIMD 内存或标量路径重建显示网格，`CoastalWater` 按法线与卷气着色。`spray.ts` 使用记录的飞溅位置及速度。`fleet-io.ts` 的外海 VTK 直接采样 FP64 解析场，与相机、材质和 GPU 无关。

[算法与数据流](docs/FLEET_WATER.md)
