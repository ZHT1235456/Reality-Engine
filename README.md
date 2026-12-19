# Reality Engine · 多物理场仿真实验室

<div align="center">

**从零自主构建的双精度（FP64）多物理场物理引擎、三维仿真实验室与可复核科学验证平台**

[![Platform](https://img.shields.io/badge/Platform-Windows%20x64%20%7C%20Web-0F4C81?style=flat-square)](https://github.com/ZHT1235456/Reality-Engine/releases/latest)
[![Core](https://img.shields.io/badge/Solver-TypeScript%20FP64%20%2B%20Rust%2FWASM%20SIMD-0E7490?style=flat-square)](ARCHITECTURE.md)
[![Validation](https://img.shields.io/badge/Validation-349%2F349-15803D?style=flat-square)](VALIDATION_REPORT.md)
[![Experiments](https://img.shields.io/badge/Experiments-47%20Scenarios-4338CA?style=flat-square)](USER_MANUAL.md)
[![Paper](https://img.shields.io/badge/Whitepaper-PDF%20(14p)-B91C1C?style=flat-square)](docs/Reality%20Engine-%E5%9F%BA%E4%BA%8EGPT-6.3%20Astra%E5%BC%80%E5%8F%91%E7%9A%84%E7%89%A9%E7%90%86%E5%BC%95%E6%93%8E.pdf)

[快速下载（Release）](https://github.com/ZHT1235456/Reality-Engine/releases/latest) · [技术白皮书（PDF）](docs/Reality%20Engine-%E5%9F%BA%E4%BA%8EGPT-6.3%20Astra%E5%BC%80%E5%8F%91%E7%9A%84%E7%89%A9%E7%90%86%E5%BC%95%E6%93%8E.pdf) · [数学模型](PHYSICS_THEORY.md) · [系统架构](ARCHITECTURE.md) · [验证报告](VALIDATION_REPORT.md) · [性能基准](BENCHMARKS.md) · [操作手册](USER_MANUAL.md)

</div>

---

## 项目简介

**Reality Engine** 是一套面向科研与工程验证的自研多物理场仿真引擎与中文三维实验平台。系统在**不依赖任何第三方物理引擎**（无 Bullet、PhysX、MuJoCo、Rapier 或 Box2D）的前提下，基于原生 TypeScript（ES 模块，Node.js 24 与浏览器共享）实现了全套 SI 单位制双精度（FP64）求解器，并提供四个无外部依赖的 **Rust/WASM** 内核。近岸水动力使用 FP64，显示网格使用 f32x4 SIMD 加速。

引擎以 **Tauri 2** 封装为 Windows x64 离线便携版桌面软件，内置 **47 个可交互实验场景**、**5 类外场自主平台（Q-470 四旋翼、M-140 双体无人艇、R-620 四驱无人车、K-12 四足机器人、H-24 人形机器人）**、CAD/工程模型交换链路（STEP/IGES/BREP/OBJ/STL/glTF/GLB/URDF/MJCF）、WebGPU 路径追踪静帧成像及完整的无界面 CLI 复算与回归审计管线。

- **技术白皮书**：[《Reality Engine-基于GPT-6.3 Astra开发的物理引擎》](docs/Reality%20Engine-%E5%9F%BA%E4%BA%8EGPT-6.3%20Astra%E5%BC%80%E5%8F%91%E7%9A%84%E7%89%A9%E7%90%86%E5%BC%95%E6%93%8E.pdf)（含核心论文综述、数学原理推导、LaTeX/TikZ 彩色流程图与实验图谱）
- **作者**：朱华天，GPT-6.3 Astra
- **代码规模**　`src/` 下有 437 个 TypeScript 文件，分为 31 个模块。另有 4 个 Rust/WASM 内核、71 个测试文件、89 个 TypeScript 与 Python 脚本，以及 91 份 Markdown 报告。

---

### 海空联合编队

![海空编队穿越岛礁时的船体兴波和推进尾迹](docs/fleet-passage.jpg)

**v0.1.2 支持艇间水动力反馈与岛礁破浪。** 在便携版中按 **Ctrl+K** 搜索「海空联合编队」，或在开发服务地址后加 `#fleet`。按 **空格** 运行，**6** 看 S03、S09 与两艇之间的尾流，**9** 看礁岸，**1** 返回全景。右侧工况可切换静水跟航、长涌浪和交叉风浪。

| 前后艇跟航 | 射流速度场 | 交叉风浪下的礁岸 |
|---|---|---|
| ![S03 与 S09](docs/fleet-coupling.jpg) | ![7.5 cm 水深的桨后射流](docs/fleet-jet.jpg) | ![破浪与飞溅](docs/fleet-surf.jpg) |

每艘艇保留最近 5 秒的推力、阻力功率与实际航行状态。前艇产生的兴波和射流到达后艇时，会改变局部支承、阻力和力矩。点击左下角的水位或射流色图可以测量。礁岸用二维浅水方程计算冲坡、破浪耗散和退水，按水量和能量预算释放水滴包。该降阶模型仍低估强浪撞墙爬升，未完成后艇海试验证。

[模型、适用范围与实测误差](docs/FLEET_WATER.md) · [下载后本地打开交互对照页](reports/fleet-water.html) · [两艇试验数据](reports/fleet-coupling.csv) · [USACE 水槽留出测站](reports/surf-benchmark.json)

默认「交错岛礁」包含三组共九处岛礁。无人机前出探测，金色虚线标示已探明的礁缘，青色虚线显示当前规划的艇队中心线。遇到狭窄航道时自动收拢，通过后恢复所选阵型。切换「镜像岛礁」可观察反向选路，「开阔水面」保留原伴飞模式。运行 npm run passage 复算[绕行与扰动报告](reports/passage.json)。

按 **Ctrl+K** 搜索「海空联合编队」，或在开发服务地址后加 **#fleet**。按空格启动。默认 24 艘艇排成 4 排 6 列，6 架四旋翼分两排在 2.4 m 高度伴飞，编号 A01 至 A06。运行中可切换矩形阵、楔形阵和斜列阵，调整航速、列间距和飞行高度。点击「侧风扰动」后观察队形误差恢复过程。最近艇心距离是水平质心间距。

此场景独立于五个单机任务，使用简化的浮力、推进和飞控模型。[求解原理](PHYSICS_THEORY.md#海空编队) · [复算脚本](scripts/fleet-test.ts) · [数值报告](reports/fleet.json)

## 界面与仿真截图

### 1. 主实验台界面

| K-12 四足机器人 · 山谷越野外场（全界面） | M-475 四轴测量臂 · 工程装配（全界面） |
| :---: | :---: |
| ![K-12 山谷越野外场界面](reports/screenshots/quadruped.png) | ![M-475 四轴测量臂界面](reports/screenshots/workcell.png) |
| *实时呈现地形决策、足底载荷、步态参数与 240 Hz / 内步 960 Hz 时间轴回放* | *175 个装配零件与 12 个碰撞体，支持工具点定位与实时目标偏差遥测* |
| **F-116 法兰 · 孔缘碰撞与细表面接触** | **AT2 相场断裂 · 局部韧度弱带扩展** |
| ![F-116 孔缘碰撞界面](reports/screenshots/clearance.png) | ![AT2 相场裂纹扩展界面](reports/screenshots/fracture.png) |
| *STEP 精密导入、Shewchuk 鲁棒谓词与四次方程连续求根（29,010 三角面）* | *弥散损伤场局部化（$d_{\max}=0.99768$）与反力陡降实时曲线* |

### 2. 五类外场自主平台

| Q-470 四旋翼 · 低空航门穿越 | M-140 双体无人艇 · 近岸港池巡航 |
| :---: | :---: |
| ![Q-470 低空穿越](reports/screenshots/uav.png) | ![M-140 近岸巡航](reports/screenshots/usv.png) |
| **R-620 四驱无人车 · 沙丘越野与车辙** | **H-24 人形机器人 · 高架检修道作业** |
| ![R-620 沙丘越野](reports/screenshots/ugv.png) | ![H-24 高架作业](reports/screenshots/humanoid.png) |

### 3. 机器人精密装配与双目传感器近景

| K-12 头部双目镜座与关节机电装配 | H-24 头部扇扫模组与分体护壳 |
| :---: | :---: |
| ![K-12 近景](reports/robots/K-12.png) | ![H-24 近景](reports/robots/H-24.png) |

### 4. WebGPU 路径追踪成像与自由液面贴壁复核

| APIC 溃流撞壁（逐路径积分静帧） | M-140 海洋波面反射（逐路径积分静帧） |
| :---: | :---: |
| ![APIC 路径追踪](reports/gallery/apic.png) | ![M-140 海洋波面路径追踪](reports/gallery/cross-wave.png) |
| **Q-470 四旋翼（棚灯与极坐标基盘静帧）** | **静水压平衡水槽（贴壁密封几何）** |
| :---: | :---: |
| ![Q-470 路径追踪](reports/gallery/q470.png) | ![静水压平衡密封水槽](reports/gallery/tank-sealed.png) |
| **气液两相 PLIC-VOF 水槽（单侧溃流实验台）** | **粒子法壁面接触修正前（对比参考）** |
| ![气液两相 VOF 水槽界面](reports/screenshots/vof.png) | ![修正前水槽贴壁](reports/gallery/tank-before.png) |

> **贴壁几何对比（粒子法自由液面）**：修正壁面外反射与对偶格贴壁约束前（[tank-before.png](reports/gallery/tank-before.png)）静水贴底面积为 `0.39416 m²`、总贴壁面积 `1.27172 m²`；修正后（[tank-sealed.png](reports/gallery/tank-sealed.png)）与解析值精确一致（贴底 `0.45000 m²`，总贴壁 `1.53000 m²`）。

---

## 核心技术体系与架构

```mermaid
flowchart LR
  subgraph UI["交互与可视化层 (主线程)"]
    THREE["Three.js / WebGL 2\n实例合批 · 剖切 · 遥测"]
    LENS["线性成像 / WebGPU\n路径追踪 · 光路诊断"]
  end
  subgraph WORKER["异步求解与传输层 (Web Worker)"]
    PLAY["Playback / Stream\n固定步长 · 回放历史 · 中止恢复"]
  end
  subgraph CORE["FP64 多物理场核心 (零 DOM / 无第三方引擎)"]
    RIGID["刚体 / CCD / GJK-EPA\n细表面求根 · PGS 约束"]
    MULTI["空间多体 (ABA / RNEA)\n浮基树 · 机电与损伤"]
    CONT["连续介质 / 结构力学\nFEM · AT2 相场 · XPBD · MPM"]
    FLUID["流体 / 水动力\nPIC/FLIP/APIC · VOF · SPH · 弯月面"]
    SENSE["传感 / 导航 / 控制\nESKF · SGM · DP · MPC · ZMP"]
    WASM["Rust/WASM SIMD f64x2\nparticles · surface · swell"]
  end
  subgraph HOST["宿主与复算"]
    TAURI["Tauri 2 桌面端\n流式安全写入"]
    CLI["Node 24 CLI / Python\n批量仿真 · 独立复算"]
  end

  UI <-->|"只读快照 / 命令"| WORKER
  WORKER <--> CORE
  FLUID <-->|"共享线性内存 (零拷贝视图)"| WASM
  CORE --> CLI
  UI --> TAURI
```

### 主要模块一览

| 领域 | 源码目录 | 核心算法与物理模型 |
|---|---|---|
| **刚体与碰撞** | `src/dynamics/` `src/collision/` `src/constraints/` | 世界角动量积分、指数映射中点姿态漂移、动态 BVH、扫掠筛选、GJK/EPA 与 SAT 四点裁剪、旋转凸体保守推进 CCD、细表面四次方程求根、Shewchuk 鲁棒谓词 |
| **空间多体与机构** | `src/multibody/` `src/robotics/` | Featherstone ABA / RNEA（$O(n)$）、浮动基座树动力学、机电与轴塑性扭断耦合、隐式 Schur 消元、多轴测量臂工具点阻尼最小二乘逆解 |
| **结构、断裂与软体** | `src/fem/` `src/damage/` `src/soft/` | Euler–Bernoulli 三次 Hermite 梁、共旋四面体 FEM（Neo-Hookean / Mooney–Rivlin / J2 塑性）、AT2 混合相场断裂、双线性内聚力、XPBD 离散壳、MLS-MPM |
| **流体与毛细光学** | `src/fluid/` `src/tracing/` `src/radiance/` | MAC 交错网格 PIC/FLIP/APIC、PLIC 守恒气液两相 VOF、WCSPH/DFSPH、定容竖直壁毛细平衡与毛细重力波、两级 BVH 光路追踪、Smith–GGX VNDF + 平方启发式 MIS 路径追踪 |
| **水动力与地面力学** | `src/hydro/` `src/vehicle/` `src/aero/` | 六舱静浮精确裁剪、入射波与双向辐射波谱、FLARE 孔口进水、T200/Q-470 旋翼与叶素动量、Magic Formula 组合滑移轮胎、Bekker 压密松土与离床扬砂 |
| **传感、控制与热电** | `src/sensors/` `src/control/` `src/thermal/` `src/missions/` | 四元数 ESKF（带迟到观测重算）、SGM 双目立体匹配、点面 ICP 配准、分层动态规划越障、凸 MPC 与 ZMP 预瞄控制、正交各向异性导热与 4S Thevenin 电池 |
| **原生 SIMD 内核** | `kernels/particles` `kernels/surface` `kernels/swell` | Rust `wasm32-unknown-unknown` + `simd128` 严格 `f64x2` 实现，不启用 relaxed SIMD 或近似倒数，与 TS 参考实现逐位一致 |
| **编队近岸内核** | `kernels/surf` | FP64 非线性浅水、干湿界面、水滴交换与独立的 f32x4 显示网格。色图以解析采样误差验收 |
| **工程交换与桌面** | `src/exchange/` `src-tauri/` | `occt-import-js` 本地 STEP/IGES/BREP 解码、闭合拓扑检查、四面体精确质量积分、glTF/GLB/URDF/MJCF 导出、Tauri 2 流式分块安全写盘 |

### 实验库分类（共 47 个场景）

- **刚体与接触（8）**：`drop`、`projectile`、`elastic`、`stack`、`wall`、`incline`、`rotor`、`hertz`
- **机构与传动（4）**：`pendulum`、`double`、`spring`、`gears`
- **四旋翼飞行（4）**：`uav`、`takeoff`、`prop`、`spin`
- **结构与失效（7）**：`landing`、`beam`、`solid`、`fracture`、`shell`、`mpm`、`absorber`
- **地面车辆（1）**：`ugv`
- **足式机器人（4）**：`quadruped`、`humanoid`、`trail`、`stair`
- **流体与船舶（5）**：`fluid`、`vof`、`gate`、`wetting`、`capwave`
- **水动力学（1）**：`usv`
- **传感与控制（2）**：`survey`、`aerial`
- **能源与热场（2）**：`thermal`、`endurance`
- **水下测量（1）**：`shoal`
- **工程装配（2）**：`workcell`、`clearance`
- **海空联合编队（1）**　`fleet` · 6 架四旋翼与 24 艘双体艇
- **单机长程任务（5）**：`airPatrol`、`tideLine`、`sandLine`、`valveRun`、`relayRun`

---

## 科学验证与数值精度

项目严格区分**数值实现核验**、**参数校准**与**独立实物验证**三个层级，并在 [VALIDATION_REPORT.md](VALIDATION_REPORT.md) 中同时保留通过项与未达标项（不隐瞒误差与模型边界）。

| 回归套件 | 通过 / 总数 | 代表性指标 | 报告来源 |
|---|---:|---|---|
| 阶段 1–10 全量数值回归 | **349 / 349** | 含单机连续作业、艇间响应、近岸守恒、回放与科学文件导出。自由落体首次接触最大相对误差 `2.40×10⁻¹⁵` | [reports/validation.md](reports/validation.md) |
| Windows v0.1.2 便携版 | **47 / 47** | 独立运行 EXE，检查每个场景能否打开并单步推进，验证全屏与右上角退出 | [逐场景结果](reports/desktop-v0.1.2.json) |
| 其中，阶段 10 单机连续作业 | **23 / 23** | 五类独立长程诊断（航门、浅滩、沙地、碎石热源、高架联锁）故障码全 `0` | [reports/stage-10.md](reports/stage-10.md) |
| 五个外场专项回归 | **8 / 8** | 穿门留空、临边停步、作业面支承、扬砂守恒与入口一致性全通过 | [reports/field-trials.md](reports/field-trials.md) |

### 外部公开数据对照摘要

- **EuRoC MAV（动捕与 IMU）**：留出 `V1_01_easy` 后续 12,552 帧（稀疏位置辅助），机体中心位置 RMSE `6.54 mm`，姿态误差 RMSE `3.02°`（[reports/euroc.md](reports/euroc.md)）。
- **KIT FAST 轮胎台架**：15 练 / 15 测划分，方向加权模型纯纵 RMSE `3.41%`、纯侧 `3.48%`、组合 `10.63%`（[reports/kit-tires.md](reports/kit-tires.md)）。
- **电芯 75 Ah 三维热场**：1C/2C 标定后留出 3C，充电 RMSE `0.8796 K`、放电 `1.1344 K`（[reports/pouch.md](reports/pouch.md)）。
- **米级水槽晃荡频率（Liu et al., 2024）**：`80×80` 网格压力 FFT MAPE `0.3386%`，位移过零 MAPE `0.3411%`（[reports/slosh.md](reports/slosh.md)）。
- **如实保留的未达标 / 局限项**：T-380 双臂吸振双峰相对误差 `-8.56% / +13.76%`（未达 5% 目标，[reports/absorber.md](reports/absorber.md)）；玻璃-PTFE 弯月面高度 MAE `3.24 mm`（[reports/meniscus.md](reports/meniscus.md)）；实航 Yellowfish 2 s 预测逊于保持初值（[reports/maneuvers.md](reports/maneuvers.md)）。

---

## 快速开始

### 方式一：直接下载 Windows 便携版（推荐）

下载 [Reality.Engine.exe](https://github.com/ZHT1235456/Reality-Engine/releases/download/v0.1.2/Reality.Engine.exe) 后双击启动，默认全屏，右上角可退出。Windows x64 版内置前端、模型及计算内核，可离线运行，需系统已安装 Microsoft Edge WebView2 运行时。

- [**v0.1.2 发布说明与附件**](https://github.com/ZHT1235456/Reality-Engine/releases/tag/v0.1.2) · [SHA256SUMS.txt](https://github.com/ZHT1235456/Reality-Engine/releases/download/v0.1.2/SHA256SUMS.txt)
- **文件大小**　48,715,776 字节。源码构建的同一程序位于 `release/Reality Engine.exe`。
- **SHA-256**　`48A25892765B11BAABAB48E0CD99B9977BEEF1EC29B00EE72D92C0B9D8790EAE`
- 该程序未附带 Authenticode 代码签名。下载后可在文件所在目录用 `Get-FileHash -Algorithm SHA256 -LiteralPath '.\Reality.Engine.exe'` 核对上面的校验值。
- **快捷操作**：`Space` 运行/暂停 · `Ctrl+K` 搜索并切换 47 个实验 · `5/6/7/8` 切换追尾/侧跟/机载/全景视角 · `1` 恢复默认 · `0` 查看机器人双目头部 · `Alt+单击` 对焦零件 · `Shift+拖动` 施加外力冲量。

### 方式二：从源码运行与构建

环境要求：**Node.js >= 24**、支持 WebGL 2 的现代浏览器（路径追踪静帧功能需 WebGPU）。

```powershell
# 1. 安装依赖并启动本地实验室
npm.cmd ci
npm.cmd run dev

# 2. 严格类型检查与生产构建
npm.cmd run build

# 3. 校验嵌入式 Rust/WASM SIMD 内核与源码摘要
npm.cmd run kernels:check

# 4. 运行全量数值回归或指定阶段
npm.cmd test
npm.cmd test -- 1

# 艇间载荷、礁岸守恒、实测留出与离线交互报告
npm.cmd run fleet:coupling
npm.cmd run surf
npm.cmd run surf:benchmark
npm.cmd run fleet:report

# 5. 从源码重建 Windows x64 便携版 EXE（需 Rust MSVC 与 C++ 构建工具）
npm.cmd run desktop:exe
```

### 常用无界面 CLI 复算示例

```powershell
npm.cmd run sim -- list                                          # 列出全部实验与参数
npm.cmd run sim -- drop h=2 mass=1 e=0.8 g=9.81 hz=240 seconds=2 # 标准落球
npm.cmd run sim -- uav seconds=4 wind=3 stride=24                # Q-470 阵风飞行
node scripts/sim.ts vof n=6 seconds=2                            # 气液两相水槽 + VTK 导出
node scripts/sim.ts workcell model=public/models/F-116.step seconds=1 geometry=glb
node scripts/valley-test.ts                                      # 复算 K-12 山谷自由越野
npm.cmd run solo                                                 # 复算五项独立长程任务
```

---

## 仓库目录结构

```text
Reality-Engine/
├── docs/                  # 中文 LaTeX 技术白皮书源码与编译后 PDF
├── src/                   # 核心求解器、传感控制、光学追踪、工程交换与三维前端（31 个模块）
├── kernels/               # 4 个 Rust/WASM 内核（particles/surface/swell/surf）
├── src-tauri/             # Tauri 2 Windows 桌面端壳与流式文件写入模块
├── scripts/               # 无界面仿真、基准测试、报告生成与复算脚本
├── tests/                 # 自动化数值验证测试文件
├── reference/             # Python 独立参考解、外部公开数据集核对脚本与预注册协议
├── data/                  # 批量算例配方、材料与外部公开数据来源说明
├── public/                # 本地 HDRI / PBR 贴图（Poly Haven CC0）、F-116 STEP 模型与封面
├── reports/               # 机器可读 JSON/CSV/MD 验证报告、截图与离线交互页面
└── *.md                   # 架构、理论、材料、手册、外场、任务、性能与已知局限文档
```

---

## 核心参考文献

本项目物理求解器、几何算法与成像管线独立实现，算法设计参考了以下经典文献与标准（完整列表与公式推导见 [PHYSICS_THEORY.md](PHYSICS_THEORY.md) 与 [技术白皮书](docs/Reality%20Engine-%E5%9F%BA%E4%BA%8EGPT-6.3%20Astra%E5%BC%80%E5%8F%91%E7%9A%84%E7%89%A9%E7%90%86%E5%BC%95%E6%93%8E.pdf)）：

- Van den Bergen, G. (1999). *A Fast and Robust GJK Implementation for Collision Detection of Convex Objects*. Journal of Graphics Tools.
- Guigue, P., & Devillers, O. (2003). *Fast and Robust Triangle-Triangle Overlap Test Using Orientation Predicates*. Journal of Graphics Tools.
- Tang, M., Kim, Y. J., & Manocha, D. (2009). *C2A: Controlled Conservative Advancement for Continuous Collision Detection of Polygonal Models*. IEEE ICRA.
- Featherstone, R. (1983). *The Calculation of Robot Dynamics Using Articulated-Body Inertias*. IJRR.
- Macklin, M., Müller, M., & Chentanez, N. (2016). *XPBD: Position-Based Simulation of Compliant Constrained Dynamics*. ACM MIG.
- Hu, Y., et al. (2018). *A Moving Least Squares Material Point Method with Displacement Discontinuity and Two-Way Rigid Body Coupling*. ACM TOG (SIGGRAPH).
- Jiang, C., et al. (2015). *The Affine Particle-In-Cell Method*. ACM TOG (SIGGRAPH).
- Bender, J., & Koschier, D. (2017). *Divergence-Free SPH for Incompressible and Viscous Fluids*. IEEE TVCG.
- Weymouth, G. D., & Yue, D. K.-P. (2010). *Conservative Volume-of-Fluid method for free-surface simulations on Cartesian-grids*. JCP.
- Popinet, S. (2009). *An accurate adaptive solver for surface-tension-driven interfacial flows*. JCP.
- Di Carlo, J., et al. (2018). *Dynamic Locomotion in the MIT Cheetah 3 Through Convex Model-Predictive Control*. IEEE/RSJ IROS.
- Kajita, S., et al. (2003). *Biped Walking Pattern Generation by Using Preview Control of Zero-Moment Point*. IEEE ICRA.
- Solà, J. (2017). *Quaternion kinematics for the error-state Kalman filter*. arXiv:1711.02508.
- Bernardi, D., Pawlikowski, E., & Newman, J. (1985). *A General Energy Balance for Battery Systems*. J. Electrochem. Soc.
- Möller, T., & Trumbore, B. (1997). *Fast, Minimum Storage Ray-Triangle Intersection*. Journal of Graphics Tools.
- Woop, S., Benthin, C., & Wald, I. (2013). *Watertight Ray/Triangle Intersection*. Journal of Graphics Tools.
- Heitz, E. (2018). *Sampling the GGX Distribution of Visible Normals*. JCGT.
- Hirschmüller, H. (2008). *Stereo Processing by Semiglobal Matching and Mutual Information*. IEEE TPAMI.

---

## 说明与致谢

- 场景环境光照与材质贴图取自 [Poly Haven](https://polyhaven.com/)（CC0-1.0 许可），清单与 SHA-256 哈希见 [public/sites/credits.json](public/sites/credits.json)。
- 本项目所有机器人与无人平台均为参数化研究原型，仿真结果仅用于软件验证与科学研究，**不构成任何实际装备的适航、安全或承载认证**。
- 已知数值局限、待标定参数与交接任务详见 [KNOWN_ISSUES.md](KNOWN_ISSUES.md) 与 [NEXT_TASKS.md](NEXT_TASKS.md)。
