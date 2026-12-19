# 程序接口

## 编队接口

### 水动力与回放

- `new Lab(fleet,{chart:1,interaction:3,wave:0.065,shortSea:32},30)` 创建默认礁区工况。`interaction` 是反馈掩码，0 关闭、1 兴波、2 射流、3 联合。它与背景波、风浪分开，改变后重新初始化。`chart` 可选 0 开阔、1 交错、2 镜像。
- `lab.read()` 中 `wakeEta` 为 S09 四点扰动水位 RMS（mm），`wakeSpeed` 与 `wakeJet` 是水平扰动与桨流 RMS（m/s）。`wakeForce` 以 N 表示力增量的模，`wakeRoll`、`wakePitch`、`wakeYaw` 以 N·m 表示附加力矩。`shipRoll`、`shipPitch` 为实际横纵摇角（°）。
- `surfPower` 是活动区上一窗口的附加耗散功率之和（W），`breakWork` 为累计值（J）。`spray` 为在空水滴包数，`sprayHigh`、`runup` 分别为空中包中心和水深超过 1 mm 的床面最大正高程（m）。`surfMassError` 为单活动域最大水量残差（m³），`surfCfl` 为迄今最大 CFL，`sprayEmitted` 和 `spraySaturated` 为累计释放包数和容量受限检查次数。
- `lab.frame().stern` 按新到旧排列。每块 Float32Array 第 0 项为区间中点（s），随后每艇 16 项，依次为 x、z、艏向 x/z、纵速、左右推力、左右浸深、左右进速、纵向阻力功率和左右桨心 x/z。`surf` 含活动岛编号、时刻、活动格编码及水滴。`cells` 的低十位为高程毫米数加 512，0 为干，高六位为含气率乘 63。`drops` 每五个 Int16 表示相对礁心的 x、y、z（mm）、投影直径（10 μm）及 5/6/5 位速度字。用 `decodeVelocity` 解码速度。
- `SimulationStream` 的传输帧应依次调用 `restoreFleet(previous,frame)`，替换帧使用替换前的末帧作 previous。不能把增量帧直接送给视图。JSON 完整记录保留每个新增源和发生变化的近岸窗口，未带 surf 表示继续使用上个窗口。实验配方可由 `Lab.restore` 重演。`fleetVtk` 与 `coastVtk` 返回可流式写出的字符串生成器。

[公式与文件字段](docs/FLEET_WATER.md)

### 编队指令

实验标识为 fleet。form 命令参数 0、1、2 分别选择矩形、楔形、斜列。gust 参数为 1。cruise、spread、altitude 可实时调整，wave 改变后需重置。执行 npm.cmd run fleet 可重新生成 reports/fleet.json。


> survey=1 使用单趟诊断并禁用附加采样时间和多轮。opLane 表示测距地图规划的横向目标，opLeftPeak 和 opRightPeak 表示手部峰值接触力，单位 N。


> npm run solo 可复算五个独立任务。observation 为每趟有效秒数，opValid 为当前站累计秒数，validN 为第 N 站验收值。样本数、均值和标准差仅对应末段连续窗口。


全部核心模块均为相对路径 ES 模块，Node 24 可直接载入 .ts。公开类型即源码中的 export 声明。

```ts
import {World} from './src/dynamics/world.ts'
import {sphere,plane} from './src/geometry/shapes.ts'
const w = new World({gravity:[0,-9.81,0]})
w.add({id:'floor',mass:0,shape:plane(),surface:{restitution:1}})
const ball = w.add({id:'ball',mass:1,shape:sphere(.16),p:[0,2.16,0],surface:{restitution:.8}})
for(let i=0;i<288;i++){
  w.step(1/240)
  for(const e of w.events) if(e.impact) console.log(e.time,e.before,e.after)
}
console.log(ball.p,w.diagnostics())
```

- BodySpec 使用唯一 id，mass 为 0 表示固定体。box 接受全边长。复合几何通过 collider(shape,offset,tag,q) 指定相对质心的位置与姿态，并显式提供体轴惯性。World.add 复制配置。
- applyForce(F, worldPoint?)、applyTorque(τ) 累积至下一个 step 结束。impulse(J,worldPoint?) 立即更新动量。world/local 变换点坐标。Body.v、w 均在世界系。a、alpha 为整个步长上含冲量的速度差商。
- World.step(dt,substeps=1) 以秒推进，events 只保存本外步。jn 是 N·s，jt 是世界切向冲量，before 和 after 是 B 相对 A 的法向速度。duration=0 代表瞬时冲击。World.save/restore 适用于相同拓扑和外部配置。
- Lab(getExperiment(id),params,hz) 封装执行器与读数。step() 推进一步，read() 读通道，frame() 取真值，act(id,arg) 记录输入。Lab.restore(def,recipe) 从头重演。添加实验需实现 Experiment 并注册到 src/experiments/catalog.ts。所有随机输入应使用显式种子。
- csv、bodyCsv、json、vtk 在 src/experiments/io.ts 中接受 Frame 数组或单帧。可用 scripts/sim.ts 作为调用样例。

## 材料和多体

material(id) 返回典型物性，property(id,key) 严格要求可用标量。Assembly.group 创建父坐标下的局部位姿，add 插入有唯一名称的零件，build 导出 AssemblyModel，bodyFromAssembly 输入的是设计原点的世界位姿。部件 mass 为 0 时只绘制。plate 以 XZ 轮廓沿 Y 挤出，tube 以 Y 为轴。

Connection(a,b,{type,anchor,axis,...}) 的 anchor 和 axis 初始化为世界量，然后存为局部量。将对象加入 World.constraints。Gear 的间隙历史需在每步后调用 advance(dt)。Tree.links 采用局部轴、父系平移和静止相对四元数。inverse(q,qd,qdd,f) 返回广义力，forward(q,qd,tau,f) 返回广义加速度。示例见 tests/multibody.ts。

## 飞行与观测

- `buildQuad(radius, batteryShift, payload)` 使用 m、m、kg，返回装配器、质量属性模型、桨轴与足端列表。场景参数 shift 单位为 mm。
- `propeller(omega, rho, axial, height, tipFraction)` 使用 rad/s、kg/m³、m/s、m 和无量纲半径比，返回推力、阻矩、功率、系数、地效因子和外推标记。`bemt(omega,rho,axial,polar)` 另给逐环结果。标定参数由 `effectivePolar(rpm)` 取得。
- `Sampled(hz, seed, options).sample(time, truth)` 的返回值可能缺失，按采样时间戳读取。传感器输出 nav_p、nav_v、nav_q、nav_w、nav_accel、nav_mag 以从 0 起的数字为分量后缀。导航位置和速度为世界系，角速度、比力与磁场为机体系。磁场为假设环境，单位 μT。time 字段单位 s。
- `new Lab(flight).act('gust',6)` 施加横向阵风。`fail` 的参数 0 指首个旋翼。restore 只恢复电气连接。输入序列可由 Lab.recipe 保存，Lab.restore 在同一版本重建闭环。

## 结构与后处理

`new Beam(L,n,rectangle(w,t,E,rho),'cantilever',tipKg)` 可调用 static、section、modes，`beamDynamics` 提供 Newmark 状态。`new Tetrahedra(regularBox(size,counts),rho)` 的 linear、response、equilibrium 返回位移、反力或单元场。先评估再调用 commit 接受不可逆变量。每个三分量向量按 xyz 连排，位移边界为自由度整数到 SI 位移的 Map。markStress 与 bisect 用于应力指示量驱动的局部加密。PhaseField.step 求解一个准静态加载增量。

`Lab.frame().field` 的 x、scalars、vectors、cells 为可选场快照。拓扑在 `lab.rig.grid`。使用 `vtk(frame, lab.rig.grid)` 写场网格，省略第二个参数得到刚体质心。JSON 的第三个参数同为 Grid。外部求解器可用 rig.bodyFrames() 将自身物理状态映射到对应几何体。刚体世界不再推进这些外部自由度。

CLI 的 batch 数组元素支持 `id`、`params`、`seconds`、`hz`、`actions`。单项 actions 为按 tick 升序排列的 `{tick,id,arg}`，第 k 步求解完成后、第 k+1 步开始前施加。也能在单独运行时给 `actions=操作记录.json`。见 [跌落批次](data/landing-batch.json)。

## 刚体操作与地面系统

- `lab.push({body,point,vector})` 对运动刚体在质心局部坐标点施加世界系 N·s。操作记录的 id 是 pointImpulse。用 `lab.apply(action)` 可按 tick 复现，与 `Lab.restore` 一致。使用独立场求解器和只读几何代理的场景不能直接调用刚体冲量。
- `new VehicleSystem(parameters(vehicle, overrides), dt).rig()` 构造 R-620。建议通过 `new Lab(vehicle, overrides, hz)` 步进。每步顺序为 before、解析 substeps 数值或回调、world.step、after。观察 `load0..3`、`pressure0..3`、`angle0..3`、`slip0..3`、`spin0..3` 分别为 N、Pa、rad、无量纲及 rad/s，顺序左前、右前、左后、右后。汇总 maxSlip 用百分数。first 无碰壁时为 −1。
- `tireForces(law,load,friction,vx,slipX,slipY)` 输入法向力与接触面局部速度，返回力、耗散功率、滑移率与侧偏角。`Terrain.response(stencil,Fy,h,commit=false)` 默认不写入历史。提交到同一子步一次。Frame.depth 是可选的 Float32 控制格压密数组，按 i*nz+j 存储，曲面查询使用 `terrainHeight`。

## 足式机器人

`RobotSystem(human, parameters(human ? humanoid : quadruped, overrides), dt)` 构建完整系统。实验 id 为 `quadruped` 和 `humanoid`，CLI 中实时参数 `push` 只设置冲量大小，动作 `kick` 施力，另见 [17 个工况](data/legged-batch.json)。`step(dt)` 执行一个输出间隔，`read()` 提供基座、质心、时域、功、触觉、屈服与控制量。`command('push'|'stop'|'resume'|'fail'|'restore'|'off')`、四足专用 `jump`。重放使用 `Lab.act(name,1)` 或 `Lab.push({body,point,vector})`。

`FloatingTree` 的第 0 段是基座，后续段 i 对应第 i−1 个关节，广义速度下标 i+5。体标识为 `base` 或 `link` 加段号。基座的 `s.p` 是关节基点，帧内的 `bodies.base.p` 是该段质心。真值通道 q、qd、tau、cmd、wind、shaft、limit、travel 加 0 起的关节号，分别为 rad、rad/s、N·m、N·m、A、rad、N·m 和 rad。encoder、measTau 为传感量。foot、footSensor、knee 加足号。人形左右，四足左前、右前、左后、右后。诊断 `zmpValid=0` 时原始 x、z 占位数为零，导出后应跳过这些点。`tripped` 是传感倾倒保护锁存，`fall` 为基座首次达到 62° 的真值时刻，未达到为 −1。坐标以世界 Y 向上，Z 为横向。载荷显示分别为轮胎法向力和支撑垫世界竖直分量。

## 流体

`new MAC({lo,cells,dx})` 定义均匀直角域，cells[2]=1 为二维。先 `setLiquid(level)`，负值为液相。用 `force(h,a)` 和 `project(h,rho,tolerance,maxIt)` 更新面速度。`pressure` 为表压 Pa，`wet.subarray(0,count)` 为求解单元。自设障碍后需 prepare()，粒子平流的壁面仅支持槽体。

`new Liquid(region,{...freshwater,method:'apic'},seed,velocity?)` 或 `new SPH(region,{...sphWater,method:'dfsph'},seed,velocity?)`。调用 `advance(h,a)` 返回内部步数，`state(g)` 返回质量、体积、运动学和点平动能加势能。x、v 为连续 xyz 三元组。Liquid 的 dx 是格宽，SPH 则为粒距。Liquid 设 spacing=0 关闭重采样。测量当前占积先调用 mark()。SPH 的 `compressionEnergy()` 可另取压缩储能。液体默认值与材料来源见 MATERIAL_DATABASE.md。

## 船舶

- `new MarineSystem(parameters(marine, values))` 可访问初始静水解 `eq`、惯性框架刚体 `b`、推进器 `drives`、进水 `flood`、辐射波 `wake`。用 `new Lab(marine, values, 120)` 执行带子步调度的标准实验。方向为世界 +Y 向上，船首 +X，右舷 +Z。航向绕 +Y，入射波和水流的方位从 +X 向 +Z 为正。
- `breachPort` 的参数 1–6 分别为左艉、中、艏，右艉、中、艏，7 为全舱，8 为左舷。命令 `patch` 封闭当前开口，`blackout` 控制左桨，`cutoff` 控制总动力。失电参数 1，恢复 0。
- `read()` 包含 `draft` mm、`liters` L、`inflow` L/s、`GM` m、`residual` mm、`holeArea` cm²、`massError` 与 `externalError` kg、`waveBalance` J。`frame.wave` 为零频高程及每个模态的 ηcos、ηsin、φcos、φsin。`frame.field` 为艇体设计局部坐标，表压 Pa、舱容充液分数和艏部轴向永久压缩比，入射速度 m/s。
- `immersed(mesh,n,d)` 保留 n·x ≤ d 一侧。闭合三角面须一致朝外，n 为单位向量。`equilibrium(shells, props, rho)` 求静浮解。`Wake.advance(patches,time,sinks,projected)` 的最后一项可由 `PanelSource.project` 给出。源项单位为本子步吸入体积 m³，排出为负。

## 感知数据

`Rig.sensors.config` 含相机内参、主动量程参数、基线、激光仰角、安装位姿和物体名表。刚体质心和安装位姿坐标用 m，四元数 xyzw，时间用 s。通过 `lastSensors(frames,i)` 取得回放时已到达的数据。相机 `truth` 与 `depth` 为轴深，左上原点、行优先，零为缺失。激光 `range` 和 `truth` 为射线距离，按方位列 × 垂直通道排列。id 从 0 开始，objects 中 0 表示无参考表面。`start,end,available` 对应采集起止和最早可用时刻。扫描每列的发射位姿存于 poses 的七个相邻浮点数。强度为相对量，confidence 为 0 至 255 的代理评估。

CLI 选项 `sensors=last|all|none` 控制独立文件，默认导出最后一次接收。none 也省略 JSON 原始包。其他模式保留每次到达，stride 抽帧时位于间隔内的包进入顶层 sensorArrivals，按 tick 与 frames 归并。JSON 的 sensors 内类型化数组编码为 {dtype,length,byteOrder,base64}，其余量保持普通 JSON。Python 使用 base64.b64decode 后以指定 numpy dtype 和字节序读取。PLY 包含世界坐标、强度、实测和参考距离、发射时刻、列、线、参考物体索引。PGM 为 P2 毫米，RGB 为 P3 sRGB。

### InertialFilter

从 `sensors/inertial.ts` 创建 `estimateInitial(core,time,sigma,input)`。core 含 p、v、q、bg、ba。初始五项标准差单位依次为 m、m/s、rad、rad/s、m/s²。调用 `new InertialFilter(initial,gravity,noise,horizon)`，用 `step(now,packets)` 交付已抵达的消息。消息 time 使用实际采样秒数，type 区分 imu、position、velocity、field、height 和 distance，同类同一时标可用整数 channel 区别。imu 更新下一段的机体系比力与角速度保持值。lever 为 IMU 到观测点的机体系向量。P 为 15 × 15 行主序双精度误差协方差。返回值为历史维护对象，应只读访问。

### aerial

`Lab(aerial, params, hz)` 最低 240 Hz。`source` 依次为卫星、六站测距、两者和两者均关。`rewind=1` 把样本放回采样时刻。`gnss` 与 `beacons` 动作取 0 或 1，`outlier` 取 1，`pulse` 取 5，实时参数 `gust` 是阵风均方根标度。每站从 0 编号。rangeN 量程、ageN 年龄、usedN 使用标志在无有效记录时为 −1。innovationN 单位 m，tagN0…2 为更新前的标签坐标。场中无效槽填零，配套 active 掩码，最后一个测点在机体质心，供误差箭头使用。Pij 为 IMU 位置协方差，Cij 为质心位置协方差，i 和 j 从 0 到 2。估计四元数 estQ0…3 按 xyzw 排列。`InertialFilter.observation(type,time,channel)` 返回尚在历史中的量测更新前后状态，只读使用。

### 热网格

`new HeatGrid(size, dims, cell, contact?)` 的长度为 m，尺寸和整数格数按 X、Y、Z 排列，以网格中心为原点，X 最快。cell 的 volumetric 为 J/(m³ K)，k 为三个方向 W/(m K)，temperature 为 °C，也可传入分区函数。`boundary(face => wall)` 支持环境温度 ambient、对流 h、发射率 emissivity、辐射环境 radiant、向内输入 inward 和外层热阻 resistance，或独立的 prescribed。空条件为绝热。用 `advance(dt, rates, theta)` 给定每格 W，返回净向外功率和热平衡残差。t 数组为单元中心温度，heatFlux() 返回 cell × xyz 通量向量。只读使用现有网格状态。`PouchSurface` 为实测电流与端电压驱动的深度积分比较类。

### 电热耦合

`src/dynamics/series.ts` 导出的 `series(cells,h,load,limits)` 做一次不改变输入的负载求解。电流指令 `{type:'current',request:20}` 用 A，功率指令 `{type:'power',request:250}` 用 W，电调请求包含 `drives` 和 `hotel`。用 `new ThermalPack(options)` 创建四片电池，`advance(h,load,ambient,film)` 接收秒、负载、摄氏度、W/(m² K)。`flush()` 在离线区间结束时结算剩余热量，`values()` 返回含单位见实验通道的遥测。原始场使用 `grid.t`、`grid.heatFlux()`，体元顺序 X 最快。`ThermalPack` 可接入 `FlightSystem.supply`。

体积分格使用 `Grid.volume`，`size, dims, center` 都在 owner 质心坐标系定义，导出 VTK STRUCTURED_POINTS 的 `CELL_DATA`，坐标为局部 SI，时间为最近热解时间。`FieldFrame.time` 可早于 `Frame.time`。两次热解之间体场数组只读共享，JSON 重复帧以 `fieldTick` 指向最近导出该场的帧。电量场与热解同步，每步电量另见 `values.soc0…3`。命令行示例 `node scripts/sim.ts thermal tab=16 amps=28 seconds=72`，长期对照 `node scripts/energy.ts` 后执行 `node scripts/energy-report.ts`。

### 转子和频谱

`new ElasticRotor(spec)` 接收自由跨、梁元、端部/附加质量、模态数、模态阻尼比、转动惯量、试重矩和重力。调用 `step(h,{shaft,drag,thrust,lateral})`，力矩为 N·m，力为 N，阻力矩传正的大小。`relative` 为电机相对转速 rad/s，`residual` 为含重力的机械能残差 J。`buildSpin(.25,4e-6,65e9,.02)` 返回台架装配及求解器。可用 `node scripts/sim.ts spin rpm=5100 internal=16000 seconds=4` 与 `node scripts/spin.ts`。

`new Welch(hz,windowLength,hop?)` 要求长度为 2 的幂。连续记录一次传入 `append(array)`，不同调用视作断开的记录，`read()` 返回单边谱，`band(spectrum,lo,hi)` 计算带内格点统计。`spectrumAt(frames,index,channel,truth?)` 用截止该帧的记录重算，样本不足返回 undefined。加速度计谱真值只在采样时刻抽取。导出 `spectrumCSV([{name:'current',data}])`。原始标量中 `sample=1` 表示新样本，`samples` 是累计数，整窗前 `rms,centroid,spectrum` 为 −1。

### 双臂吸振器

- `steelRig(twin=true,E=210e9,n=12)` 返回 `BranchDesign`。长度 m，质量 kg，截面属性均为 SI。`junction` 为接头在主梁上的跨内坐标，`twin.mount` 为单侧配重中心到接头的距离。`mountK` 缺省代表刚接。命令行输入时刚度以 kN/m 表示，0 表示刚接。
- `BranchedBeam(spec)` 的 `M,K` 为约束消元后的对称 CSR 矩阵。`modes(k)` 返回前 k 个对称模态的频率、质量归一化向量、迭代次数和相对残差。`expand(u)` 重建截面位移及转角。`resolvent(K,M,C,hz,f)` 使用频率 Hz 和实数力向量，返回实部、虚部及归一化残差。
- `BranchMotion(structure,h,zeta,preload,gravity=9.81,hz=8)` 在静挠度附近积分。`step(force)` 取下一端点竖直力 N，`residual` 以 J 记录功和耗散的结算差。命令 `tap` 请求一个半正弦脉冲，`driver` 为持续激励的开关。
- `node scripts/sim.ts absorber inset=80 arm=215 pull=2 amplitude=0 seconds=5` 复算内移接头的预载卸除。`node scripts/absorber.ts` 输出 [台架对照](reports/absorber.md)。

### 足式环境反馈

- `new Trail(human,p,dt)`，通过 `parameters(human ? stair : trail, overrides)` 获得 p。用 `rig()` 注册。也可用 `new Lab(stair, ...)` 按通用接口操作。示例 `node scripts/sim.ts stair guarded=1 rise=-42 firstStep=0.55 seed=7 seconds=7 stride=12`。参数 `policy=1` 表示全宽踏面，`odometry=1` 表示滚动足垫，2 为点接触，0 为外部跟踪。指令 `feed` 的参数为 0 或 1。
- `ElevationFrame` 按 `ix * nz + iz` 存储，`x0,z0` 为首格中心，`spacing,mean,sigma` 为 m。无数据以 sigma 为零标识，不按实测零高处理。地图内部估计与曲线的真值误差独立，地图导出为 PLY。
- `SplitLegOdometry.push(t,feet,acceleration)` 接受时间递增的样本。位置和速度为在固定系表达的相对基座量，角速度为绝对量，`acceleration` 是旋转并补偿重力后的导航系量。足底载荷与门限使用同一单位。机载估计与点云回放流程分列于[接触协议](reference/JEPLO_PROTOCOL.md)与[逐点配准协议](reference/REGISTRATION_PROTOCOL.md)。依次运行其中的 Python 与 Node 命令后用 `node scripts/jeplo-report.ts` 导出对照。

## 浅滩水槽和实航辨识

- `water(T,S)` 接收 0–35 °C 和 0–40 实用盐度。返回 rho、mu、nu、c、fraction。单独的 `soundSpeed(T,S,p)` 以 Pa 表压为第三个参数。
- `shoal` 默认 120 Hz 输出，船体 240 Hz 最低子步。policy 取 0 航向、1 跟线、2 加测深、3 再加雷达、4 再加动态余量与电调失压反馈。时间参数 echoLag、timeout 使用毫秒，reserve 使用毫米，shoal=0 为关闭地形坡面。动作 mute=1/0 切断或恢复测深发射，blackout=1/0 切断或恢复左推进电调供电。
- `Frame.sensors.echo` 在观测包抵达的首个输出步出现。time、range 为逐束秒与米，time=0 表示无效。point、truth 在世界 X/Y/Z 中以米计，每束三分量。errors 是测量 Y 减真值 Y，和正向下水深误差的符号相反。position 是发射中心的导航估计。available 是理论首次可交付时刻。计数顺序为前视行内按左舷到右舷排列，第一行后向 12°。校准记录含 sonar，flow 与 c 是参考值，flowEstimate 与 estimate 是反算设置。点集 PLY 不输出无效量。诊断字段 bottom、ttl 在不可用时为 −1，limit 和 laserGap 在未检出时为 −1，stopCause 为 0 未驻停、1 声学、2 雷达，lossTime 是首次低压持续检出的时刻。
- `Maneuver` 是独立平面试航对照。提供 v 与 p 时按三分量给出，接口 step(dt,wrench) 接收体轴合力、合矩。示例见 [18 组独立参考](reference/planar.py)与[数据处理](scripts/maneuvers.ts)。

## 几何交换与重演

- `readEngineering(sources: Source[], settings?: ReadOptions): Promise<Project>` 仅接受显式字节集合，`deflection` 为米。CLI 同名参数为毫米。约束与单位见 [模型交换](ENGINEERING.md)。
- `compile(project, mapping?): Compiled` 返回每个连杆的设计坐标、装配实体和检查结果。`getExperiment('workcell',project)` 构造实验，`Lab.recipe()` 携带自定义工程。使用 `Lab.restore(getExperiment(r.scene,r.project),r)` 复算。
- `modelFile(lab,frame,format,bodyID?)` 返回后缀和 Payload。`chunks(payload)` 迭代最多 1 MiB 的 Uint8Array，`jsonParts` 和 `bodyRows` 支持增量记录。`readRecipe(blob)` 读取标准完整记录的头部或独立存档，用于重演，不验证帧段内容。

### 细表面和事件

- `compile(doc,{proxy:'facets'})` 对网格保留局部表面。底层 `compile` 无参数默认 `dop`，自定义 workcell 默认 `proxy=3`。自建 `Collider.refinement` 必须是位于同一局部坐标且完全被代理包围的非退化三角面。索引建成后禁止原地修改。可调用 `shareSurface(s)` 明确深冻结以跨实验复用。
- `sphereTriangleTOI(surface,p,v,a,r,h)` 在统一局部坐标求相对常加速度路径进入表面的最早正时间，以秒为单位，无候选返回 Infinity。初始重叠由离散检测解决。旋转改用带曲率界的单独接口。
- `World.traceImpacts` 原生默认关闭，`Lab` 打开。瞬发冲击可带 `ContactEvent.sample`。a、b 保存各自碰撞体的世界坐标 p、q、刚体质心 center 和形状索引。before、after 是接触点速度 B − A。事件最外层 before、after 是沿 n 的分量，jn ≥ 0，jt 是世界轴下 B 收到的切向冲量，work 是两体冲量做功。持续支撑行的 time 为该分段起点，duration 为正。
- `contactRows(frames)` 按事件展开 30 列 CSV，SI 单位。CLI 有接触时生成 `-contacts.csv`。使用 stride 后，JSON 的 contactSteps 只装跳过的接触步，不与 frames 重复。CSV 中外部名称若以公式字符起头则加单引号，JSON 保存原名。
- 场景 `clearance` 的 first 以 ms 记，未发生为 −1。incidence 为法兰外向接触法线与水平面的仰角，单位 °，缺测 −181。depth 以 μm 记，loss 以 mJ 记，用户施加外冲量时需一并检查 appliedWork。

- `new World({fastJoints:false})` 显式使用逐行关节迭代。默认快速路径在每轮仍按约束原序计算。自定义约束无需实现新接口。普通速度快照始终在每次解算之前保存。

### 观察相机

`aimSample(source,out,k,w,h,s,N)` 生成子样本相机，s 用米，N 为 0 表示针孔。`Film.present(scene,camera,state)` 在变更后立即显示，静止 85 ms 后才逐次细化。`capture(view,'png'|'exr')` 导出 Uint8Array，仅当采样已完成才允许读回 EXR。运行时波形与装配层等 HTML 不进入照片。

### 曝光积分

`src/experiments/shutter.ts` 的 `canSample(scene)` 查询支持范围。调用 `expose(def,{op:'expose',recipe,count,seconds,target})` 返回 Interval。target 必须来自该 recipe 的同一 Frame，含 time、bodies、extra。count 为 1 到 1024 的整数，seconds ∈ (0, 0.25]。samples 按物理时间排列，order 是成像顺序。World.onDrift 是同步诊断钩子，参数依次为对象 ID、段首时间、段长、段首位置与姿态、漂移用速度和角速度、可选自由加速度。不得改写数组。

### 逐帧性能记录

`src/diagnostics/frames.ts` 导出 FrameRun、summarize、frameCSV。FrameRun(hz, startMs, generation, durationMs, warmupMs) 接收 work(steps, workerMs)、draw(point) 与 gpu(sample)。逐帧 at 为相对首个绘制时刻的毫秒数，dt 为间隔，tick 为已完成的物理步。GPU 缺测为 null，导出 CSV 留空。经验分位数 p 取从一开始计数的第 ceil(np) 个样本。以 `node scripts/profiles.ts initial` 从本机交互记录重建报告。

### 可选粒网加速

`new Liquid(region, {...freshwater, backend:'simd'}, seed)` 申请独立的双精度实例，缺省或指定 `'ts'` 则保留脚本实现。`supportsParticleSIMD()` 返回本环境能否编译内置镜像。交互水槽初值按环境选择；显式请求 SIMD 且不能创建时报告错误，避免静默更换路径。单实例限制为各轴不超过 65535 格，带四格扩展后的总数 N≤10⁶，粒子数 P≤5×10⁵，且 19P+18N≤2×10⁷。诊断 `liquid.kernel?.checks` 与 `skips` 分别是累计点对检查数与跳过的非空桶访问数。关闭 `kernel.prune` 可单独测量裁剪成本。

常规运行自带生成的镜像。源码复建需要 Rust stable 与 `rustup target add wasm32-unknown-unknown`。执行 `cargo test --locked --manifest-path kernels/particles/Cargo.toml`、`npm.cmd run kernels`、`npm.cmd run kernels:check` 与 `npm.cmd test -- 9`。摘要校验覆盖 Rust 源文件、清单、锁文件与已嵌入的镜像，工具链版本差异可能改变二进制。

### 气液两相

`new TwoPhase({lo,cells,dx}, (center,dx)=>f, options)` 初始化 0 ≤ f ≤ 1 的液相体积分数。SI 单位，`cells[2]===1` 代表二维单位宽度。`advance(dt,[ax,ay,az])` 细分时间步，`volume()` 和 `kinetic()` 返回液量及两相动能，`wetted()` 顺序为 −X、+X、−Y、+Y、−Z、+Z，二维时前四项为单位宽度的接触长度。`phaseField(s)` 是独立可转移帧，含两个相的混合速度、压力、密度、体积分数及分片平面法线。`phaseState(s)` 返回由分片平面求得的一阶矩。二维液相高度用实际 SI 单位。

`sluice({depth:.018,dx:.005,speed:1.5})` 返回 flow 和 gate。使用 `gate!.advance(dt,g)` 推进流动并打开闸门，`gate!.reaction` 在二维时单位为 N/m。`instant:true` 会省略闸门，此时调用 `flow.advance`。初始压力尚未求解时 reaction 为 0，交互实验额外执行静止初始加速度投影。

## 水层光学

`refractiveIndex(temperature,rho,nm=589)`、`waterTension(temperature)` 和 `transmittance(length,alpha?)` 定义在 src/materials/water.ts。分别使用摄氏度、kg/m³、nm、m 和 m⁻¹。`new OpticalCells(spec,dims)` 接收水槽几何和三个格数。`fromVolume(f,n)` 读取 X 方向最快的体积分数和按点交错的局部平面法向，`fromParticles(net)` 读取已完成密度重建的网格。`path(x,u)` 返回从 x 沿 u 射入的总水长，支持起点在槽外，方向不必归一化。`auditWater(renderer,light)` 需要 WebGL 2 上下文，同步执行 3,072 条光线以核对片元程序。

### 液面与剖面

`VolumeSurface(display,passes?,accelerate?)` 实例按 `update(x)` 从等质量粒子重建。设置 `fit=false` 恢复局部核。读取 `stats` 中体积、质心、相对偏差、质心距离与迭代信息。构造器默认 TS，视图默认启用 WASM 请求。场单位与物理世界一致，标量是用于显示的隐式支持值。

`geometry/water-section.ts` 的 `captureWater` 拷贝有向面与壁面索引，`sectionOfWater(snapshot,z)` 从后壁起量，返回以槽底左角为 (0,0) 的 [x₀,y₀,x₁,y₁,wall]。wall=0 表示流体界面，±1、±2、±3 分别表示 ±X、±Y、±Z 固壁。`probeColumn(section,x)` 按有向绕数列出全部水层，closed 为假表示测线异常，gap=null 表示无底层液体。CSV 用 water、dry、open 和层号区分结果。单位 SI。关闭剖面不会注入动作或替换主场景记录。

`node scripts/sections.ts` 生成固定对照，追加不带后缀的文件前缀可逐项核对界面导出的同名 .json、.csv，使用本地实现重放。

### 毛细平衡

- `src/fluid/meniscus.ts` 的 `new Meniscus({L,D,nx,nz,stretch:1.65})` 以 m 计。双精度高度按 `id(i,j)=i*(nz+1)+j` 排列。坐标 `xs,zs` 从左、后内壁起算。角度按 −X、+X、−Z、+Z 排列，单位 °，从水侧量取。
- `capillaryWater(temperature,g)` 返回 σ (N/m)、密度与密度差 (kg/m³)、g 及零横向体加速度 (m/s²)。`solve({...capillaryWater(20),angles:[28,122,90,90]})` 更新 `y`，返回压力乘子 Pa、接触力 N、相对势能 J、体积残差 m³、牛顿步数和残余力 N。`bath:true` 指定外部液面零压差。默认固定平均高度为零。`linearize(load,h)` 更新梯度和带状 Hessian。调用 `surface(base,p)` 前应先对同一载荷完成 `solve(p)`。
- `surface(base,p)` 产生与 `triangles` 一致的顶点、相对液位 m 和压差 Pa，基准高度加入 Y，X、Z 以槽心为零。`#wetting` 导出 VTK 记录自由表面的三个顶点索引和逐点物理量。渲染闭合面由 `MeniscusSurface` 生成。前后墙隐含中性时仅需一格厚度即可独立对照一维解。
- `node scripts/meniscus.ts --ui 文件.json` 对「实测对照」导出复算。`node scripts/sections.ts 文件前缀` 同时检查剖面 JSON 与 CSV。

### 两相毛细波

- `new WaveChannel(waveCase(parameters(capwave)))` 建立 `src/fluid/wave-channel.ts` 中的二维水气求解器。WaveCase 的角度用 °，线摩擦用 Pa·s，其余尺寸和参数按 SI。要求均匀正方形网格、足够上层与下层厚度、每半波至少 4 格。用于校核时应加密网格。
- `step(dt,ax)` 积分时长 s 和加速度 m/s²，返回内部步数。每个输出时刻调用 `profile(3)` 检查完整曲线是否仍在域内。出现越界异常后放弃该实例，使用有效存档重建。只读取 `flow`、`h`、`curvature` 和 `current`，依次为两相网格、列积分 m、曲率 1/m 和动态角余弦。`mode()` 返回模态系数 m，`energy()` 按单位槽宽给出 J/m，`standingFrequency(p)` 返回线性频率 Hz。
- `Lab(capwave)` 中 `height`、`amplitude` 的单位 mm，`drag` 用 mPa·s，`drive` 和 `frequency` 可在运行中修改。场记录的 `waterline` 是以底板为零的 Float64Array（m，长度 3 nx + 1）。场量 `fraction` 以 0 至 1 储存，绘制时换算为百分比。VTK 记录原始格点或单元量，连续曲线与逐格切面可由剖面 JSON 和 CSV 导出。
- `SimulationStream.execute(request)` 处理 init、act、advance。同一组消息用相同 epoch，切换实验或从停点恢复要更换 epoch。成功时返回 `{result,transfer}`，过期的非初始化消息忽略。错误时 `result.error`、`frames` 和可选 `recipe` 标明能保留的记录。遇错后要求重新 init，调用者保留工程数据。

### 水槽光路

`fromWater(snapshot)` 生成 `Layout`，`new RayIndex(layout)` 用于 `probe(index, {origin, dir}, indices(snapshot.spec), 2048)`。长度按空气、水、玻璃排列，单位 m。每段的 `angle` 和 `outAngle` 以度计，`power` 是各波段相对入射功率。终态 `escaped`、`surface`、`bed`、`limit`、`mismatch` 分别对应出射、击中实体、到达底板、截断和介质不连续。`src/diagnostics/glass.ts` 生成确定性射线与前壁等五个方向的栅格，`longPaths` 仅收集任一端被截断的入射光线。JSON 的 `a` 和 `b` 是 CPU、GPU 原结果，`extended.ids` 回指原行号。

## 静帧成像

`snapshot(view)` 取得当前可见实体，返回 `Stage`。眼点和光线位置相对 `anchor`，内部玻璃与水网格使用 SI 世界坐标。`frameCamera` 支持离轴视场，`cameraRay` 的屏幕坐标在 [0,1]，左上原点，光圈采样在单位圆内。`Quality` 指定宽、高、镜头、非镜面散射上限、光路段上限、光源和种子，像素数不超过 2,097,152。

`studio-worker` 消息依次为 `create {stage}`、`set {data:{quality,goal,paused,generation}}`，可选 `pick {u,v,generation}`。改变镜头或环境时增加 generation。返回 `ready`、`live`、`image`、`rest`、`pick` 或 `error`。仅 image 带完整 RGB 浮点数据。采样记录中 n 为每像素完整样本数，k 为下一轮已完成的像素数。点击保存会等待完整轮并暂停。EXR 未做色调变换，PNG 使用显示变换，JSON 保存场景配方、镜头、材质与按时间累计的计数，异常回溯仅限部分路径。记录没有嵌入完整三角形与纹理，复现需要同版场景和视图设置。

`node scripts/imaging.ts` 对存档重算。传入形如 `标签=绝对或相对路径.json` 的参数可追加或替换对应的光线追踪样本，`--new` 从空表生成，当前报告要求至少一个第 54 步 960×540、256 次的水槽样本。Python `reference/verify-studio.py` 接收 EXR 路径或同名三件套的目录，可追加 `--report 文件.json`。

## 外场

`new Lab(def,entryParameters(def.id))` 以登记工况进入，传空参数仍是实验室基线。CLI 的 `field=1` 应用于指定机型，`node scripts/sim.ts field stride=120` 批量执行。水上外场的 `Frame.wash` 和 `washVtk()` 见[外场数据约定](FIELD_TRIALS.md)。`SurfaceWash.probe(x,z)` 输入世界坐标米，返回 ux、uz、speed、energy、air，越出窗口则返回 undefined。

## 外场

```ts
import {getExperiment} from './src/experiments/catalog.ts'
import {entryParameters} from './src/experiments/trials.ts'
import {Lab} from './src/experiments/lab.ts'

const l = new Lab(getExperiment('uav'), {...entryParameters('uav'), cruise: 2.3})
for (let i = 0; i < 14 / l.dt; ++i) l.step()
console.log(l.read().gates, l.read().margin)
```

- `entryParameters(id)` 返回新对象。uav、ugv、usv、quadruped、humanoid 分别使用 apron、dunes、harbour、plant、viaduct。site = 1 只选择场地。需要整套初值时使用该函数或命令行 field=1。
- 飞行输入 cruise、trim、crosswind 单位为 m/s、m、m/s。输出 gates、passed、margin、measuringGap、targetZ。机器人 deck 和 edge 单位为 m。
- ugv 的 dust 以千分数输入。rutGrid 为 0 至 3，格距 0.025/2^rutGrid m。tread 为 0、1、2。grains 是可选 Float32Array，每组按 x、y、z、vx、vy、vz、质量、直径、年龄、扩散宽度、轮号、组号、净高度排列，使用 SI。遥测 sandAir、sandEjected、sandFall 以 g 显示，sandMassError 以 kg 表示。列名及版本以 [parcelFields](src/vehicle/saltation.ts) 和导出头为准。
- `npm.cmd test -- field` 单独写 reports/field-trials.md 和 JSON，不覆盖全量报告。

## 单项作业与机器人观察

```ts
import {Lab} from './src/experiments/lab.ts'
import {getExperiment} from './src/experiments/catalog.ts'
import {workRecord} from './src/missions/record.ts'

const job = new Lab(getExperiment('sandLine'), {rounds: 2, retrace: 1}, 10)
const director = job.rig.mission!
while (!director.ended) job.step()
const result = workRecord(director.plan, job.p, job.read())
const replay = Lab.restore(job.def, job.recipe())
console.log(result.tours, result.findings, replay.read().opEnergy)
```

- 场景 ID 为 `airPatrol`、`tideLine`、`sandLine`、`valveRun`、`relayRun`。作业速度 `pace` 使用 m/s，`rounds` 取 1 至 3 的整数，`deadline` 是每轮时限秒数，`allowance` 为所有轮次合计 Wh。记录取 10、15、30 Hz。检查 `rig.mission.ended` 后停止外部循环。终态不再接收指令或推进。
- `lossRate` 为作业报文丢帧率，机器人另有 `rangeDrop` 临边测距丢帧率和 `dropout` 本体传感丢包率，均以百分数表示。K-12 的 `hotValve` 取 0 至 3，分别代表无附加热源及阀组 02、03、04。`heatFlux` 使用 W/m²，`threshold` 使用 °C。R-620 的 `retrace=1` 使后续轮次回访首次验收定位。两台机器人均有 `eyeTrim`（±12°），改变初值后重新装配。`WholeBody.upper` 索引为关节序号，值为弧度参考量，仅输入关节反馈控制。
- `lab.act('opHold',1)` 保持，参数 0 恢复。`lab.act('opAbort',1)` 中止。状态 `opState` 的 0 至 5 依次为在途、作业、保持、完成、人工中止、未完成。`opIndex` 为从零开始的全局目标序号，`opLocal` 为轮内序号，`opRound` 从 1 开始。`opDone` 为验收数。每站用 `doneN`、`arrivalXN`、`arrivalZN`、`meanN`、`stdN`、`samplesN`、`usedN` 和 `pathN` 保存时刻、观测值与累计量，未验收时刻为 −1。
- `opFault` 的 0 至 13 依次为正常、人工中止、超时、预算耗尽、定位中断、碰撞或失稳、临边保护、驱动故障、作业超时、越站、作业报文失联、触板过载、不足以再出发、临边测距失联。保护是试验终止条件。
- `workRecord` 返回 `steps`、`tours` 和 `findings`。未验收的读数用 null 表示。`workCsv` 返回带 UTF-8 BOM 的节点表。`Lab.recipe()` 生成版本 1 的重演输入，结果汇总和重演输入用途不同。

## 南湾泵站长程任务

可从 Node.js 24 的 ESM 直接导入。下面在测量返回时派车，在检测到卡堵时发出减载指令。修改决策后由同一求解器重算。

```ts
import {Recovery} from './src/recovery/run.ts'
import {situations} from './src/recovery/spec.ts'
const sim = new Recovery(situations[7].p)
while (!sim.ended) {
  sim.step()
  if (sim.awaiting) sim.apply('west')
  if (sim.awaitingRepair) sim.apply('unload')
}
console.log(sim.state(), sim.file(), sim.logs)
```

- `Recovery(Partial<Incident>)` 接受初始水位 initial（m）、初始来水 runoff（L/s）、浅滩静水深 tide（m）、含污量 silt（g/m³）、电量比例 charge、故障编号 fault（1 到 3）、随机种子 seed、水尺丢帧率 instrumentLoss、清污耙是否正常 rake。branch 的 0、1、2、3 依次为自动、东井、西井、现场选路。rescue 的 0、1、2 依次为卡堵保护停机、自动减载、现场处置。
- `step()` 推进 0.1 s。结束后禁止继续积分。`state()` 返回站内真值、仪表、设备摘要和任务时刻。`record()` 还返回各活动平台的三维帧，并消耗一次车辙增量，记录程序每步只调用一次。`file()` 复制可重演配方。
- `apply(id)` 在当前整数 tick 执行一次合法干预。east / west 派车，pauseAux / resumeAux 请求应急泵启停，clear 请求清污，unload / pull 选择均压或维持原泵指令反转，abort 中止。无权限的动作会抛错且不记入存档。命令在对应 tick 完成积分后、下一步前生效。
- `parseRecovery(text)` 解析 `{version:1,type:'lift-station',spec,events:[{tick,id}],tick}`。早期没有 rescue 的存档按 0 处理。最多 8192 条命令，最长 27000 步。人工中止须为最后一条指令且截止 tick 相同。载入还要在相应状态检查动作是否合法。
- `Session.respond(request,budgetMs)` 接受 init、advance、act。`Tape.snapshot(tick)` 截取进度，`decision()` 和 `intervention()` 返回分支点以前的配方，不保留原分支点当帧的决定。`recoveryCSV` 为分行生成器。文件名含空格时在命令行加双引号。
- `npm.cmd run recovery:replay -- progress.json` 输出 10 Hz CSV 和带日志的 JSON。也可输入带 file、result、logs 的报告。追加与报告配套的 **每秒及事件帧** CSV 路径时，比对公共列，输出同样的采样步距。数字绝对差大于 1e-8、文本差异、终态或事件不一致都使验证失败。输出位于 `reports/runs/`。
