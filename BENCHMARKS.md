# 性能基准

[无界面实测](reports/bench.md) 和 [机器记录](reports/bench.json) 由 `npm.cmd run bench` 生成。逐场景短跑可用 `npm.cmd run bench -- stack drop`，单独保存。计时保持实验默认精度。

开发机为 Intel Core Ultra 7 258V、8 逻辑处理器、约 31.5 GiB 物理内存。系统报告 Intel Arc 140V，驱动 32.0.101.8991。操作系统显存字段对集成显卡不可靠，未据此估算可用预算。

第一阶段浏览器在请求 1920×1080 视口后，受宿主缩放实际布局 1129×635 CSS 像素，三维画布缓冲 1186×649。落球某一统计窗为 60 FPS，P95 16.8 ms，RTF 1.00。此读数只证明交互正常，不能说明全高清或复杂机械场景达标。界面 P95 统计请求帧间隔，FPS 统计实际重绘帧，RTF 统计 Worker 完成的模拟时长与墙钟时长之比。暂停时按需绘制。

结构实验的[单独基准](reports/bench-landing-beam-solid-fracture-shell-mpm.md)可用 `npm.cmd run bench -- landing beam solid fracture shell mpm` 复算。刚体数包括夹具和几何代理，未计入节点数。默认梁 16 个单元，软体 192 个四面体，相场 96 个四面体，薄壳 128 个三角形，材料点 216 个。Q-470 硬着陆默认主频率 480 Hz，每步至少 5 个内部子步。部分实验的 RTF 低于 1，界面保留固定步长，按实际吞吐前进。

## 第五阶段

[独立车辆基准](reports/bench-ugv.md) 以默认路形、240 Hz 记录和至少 480 Hz 内部频率运行 720 步，平均 3.950 ms/步、P95 9.143 ms、RTF 1.05。车辙、碰壁与侧翻的代价更高，自动加密可升至 3840 Hz 或更高的指定下限。基准不含绘图、三维装配创建、采样及导出。

## 足式机器人

执行 `node scripts/bench.ts quadruped humanoid`，见 [CPU 测量](reports/bench-quadruped-humanoid.md)。默认 240 Hz 输出、每输出步 4 个物理子步，720 步计时。K-12 均值 1.274 ms，P95 1.924 ms，RTF 3.27。H-24 均值 2.203 ms，P95 3.042 ms，RTF 1.89。含支撑力优化，不含 Worker 往返和渲染。冲击加密、跌倒接触及高分辨率求解会降低该比值。表中的刚体数包含地形与按段显示的代理。

## 自由液面

`node scripts/bench.ts fluid` 的[默认水槽 CPU 计时](reports/bench-fluid.md)包括 3,456 个标记点的投影、迁移与配对重采样。60 Hz 共 120 步，均值 10.013 ms，P95 13.914 ms，RTF 1.66。无界面计时不含快照、液面三角化、透明渲染与 GPU 读回。不同采样间距的开销见 [stage-7.json](reports/stage-7.json)。

## 无人艇

[默认无界面复测](reports/bench-usv.md) 在 120 Hz 记录、240 Hz 物理子步、六段波源、B = 10 时每记录步均值 3.0938 ms，P95 为 3.7455 ms，实时因子 2.69。运行 `node scripts/bench.ts usv` 可复测。全高清浏览器横浪交互一次观察约 36 FPS，P95 约 33.4 ms，RTF 1.00。该窗口采样包含反射和回放记录，不能确认长期 60 FPS。面元波源、更宽频带、进水和高频压溃增加耗时。[逐工况时间](reports/marine.md) 含读数开销。

## 感知试验道

[车载传感器无界面计时](reports/bench-survey.md) 用 `node scripts/bench.ts survey` 生成。120 Hz，160 × 90 主动成像，360 列 × 16 线激光，二者各 10 Hz。360 步均值 4.1136 ms、P95 为 18.1135 ms、RTF 2.03。相机离散曝光使长尾高于平均。多种尺寸和双目算法的端到端时间另见[试验道报告](reports/survey.md)。

### 飞行导航

[批量计时](reports/aerial.md)从组装后开始计时，含光线、位置估计与评分，有并发的机器人或感知回归负载，不能将不同行直接当作吞吐量排名。1920 × 1080 内嵌预览一次暂停前读数为 45 FPS、P95 16.8 ms、2.04 ms/物理步、RTF 0.99。窗口采样包含首轮初始化。该读数未证明持续 60 FPS。

### 电热、转子与分支梁

[电热报告](reports/energy.md)列出长时及网格收敛算例，[转子](reports/spin.md)记录 16 kHz 机械推进与 1 kHz 测量。[分支梁](reports/absorber.md)在默认双臂 12 s、每跨 12 单元、1920 Hz 计算、240 Hz 记录时，单次无界面标量采集约 285 ms。1280 × 720 浏览器预览加载过程中试施脉冲，窗口读数 60 FPS、P95 16.8 ms、每输出步约 0.19 ms、实时因子 1.00。1920 × 1080 回看 2830 步，三维装配和第二振型云图共 43,174 三角面。读数受浏览器和后台任务影响。

### 足式测绘

用 `node scripts/bench.ts trail stair` 测量 240 Hz 下的 720 个输出步，另有一个回归进程同时运行。[CPU 表](reports/bench-trail-stair.md)中 K-12 平均 3.05 ms、P95 13.74 ms，H-24 平均 4.11 ms、P95 11.28 ms，含异步光学采样造成的峰值。H-24 在 1280 × 720 的预览窗口一次读数为 28 FPS、P95 49.9 ms，未达到 60 FPS。另见[真实扫描计算](reports/jeplo.md)的计时范围，Stairs 单帧平均 6.66 ms、P95 13.64 ms。

## 工程交换与 M-475

[首轮测量臂单场景](reports/bench-workcell.md) · 240 Hz，每步至少 3 个子步，40 次速度迭代。720 步均值 8.184 ms，P95 为 13.344 ms，RTF 约 0.51。该次负载下未达到实时要求。与 [41 项扫描](reports/workcell.md) 的时长有明显差异，不能跨次直接归因。另有 [CAD 解码与积分计时](reports/cad.md)，计时包括文件解码、拓扑检查、质量积分和粗接触代理构建。

### 细表面

[310 例 CPU 记录](reports/clearance.md)包括网格初始化及受其他进程影响的墙钟时间。静止支撑和高速沿孔壁密集接触时耗时高于自由飞行。O112 一步 496 次分步，整段 1519 次，不能保证实时。命令行默认记录冲击瞬时几何，常规帧 stride 设置不影响接触 CSV。几何细化、迭代次数和场景中实际接触次数均影响成本。

### 关节迭代与扫掠筛选

[交替计时](reports/throughput.md)在同一 Node 进程固定 240 Hz、3 子步、40 次迭代。M-475 机械臂 A、B 各四轮，均值的中位数从 4.7422 降至 1.7083 ms/步，B 组 P95 为 3.4803 ms，墙钟加速 2.7760 倍。较早的 [首次基线](reports/bench-workcell.md)含不同负载条件，不参与这个倍率。此处两条路径都含相同的几何运算优化。

另测 1024 颗稀疏运动球和一面地板，一次候选生成及求首碰的中位耗时，穷举 663.68 ms，排序 1.50 ms。场景以隔开的格点为主，524800 对中保留 18 对，结果不代表高密度接触。每项原始计时和计算环境见 [JSON](reports/throughput.json)。重测用 `node scripts/throughput.ts`，逐步摘要用 `node scripts/identity.ts`。

## 观察相机开销

精细模式显式渲染目标每像素约 28 字节，1920×1080 约 55.37 MiB。摄影模式使用 32 位历史，每像素约 44 字节，同分辨率约 87.01 MiB。二者均未计附加驱动、网格、阴影、默认帧缓冲和读回开销。实时视图不申请这些累积纹理。超过 900 万像素或缺少浮点颜色附件时返回直接显示并提示。观察到一次 1080p Q-470 摄影子样本的 GPU 查询为 14.1 ms，包含成像合成，单次读数不能推及游戏帧率或完整求解耗时。

### 1080p 交互基线

[12 次本机采集](reports/frames-initial.md)共 2060 个有效帧间隔，GPU 全部匹配。Windows 11，Intel Core Ultra 7 258V，Intel Arc 140V，浏览器内核 159，1920×1080 实际绘制分辨率、4 样本抗锯齿，默认物理步长。dev 前缀是本地开发服务器，r 前缀是生产前端预览。每次从第 0 步运行，预热至少 0.5 s，水槽正式测量 1 s，其余 4 s。

开发对照保留三次记录。仪表值写入后读取四个画布宽度，可能触发多次同步排版。换为 ResizeObserver 缓存并跳过隐藏的分析图后，仪表段均值从 12.89 降到 0.63 ms。开发版 Q-470 的三次均为 475 次绘制、181538 个三角形。主线程开销含更新与提交，GPU 有异步重叠。测量实现中，首条 dev-uav 自动结束时还有一批在途请求，采集止于 2160，界面停在 2176。后续修正了这个差异。

生产版悬停三次测得 22.87、30.12、60.03 FPS，首轮两次未达 RTF 1，第三次实时因子 1.000。其它五平台中的 R-620、H-24、K-12 和 M-140 单次实测为 59.17、49.98、54.16、45.62 FPS。水槽每步平均 24.09 ms，RTF 0.492。不同轮次系统负载与初始编译会干扰结果，尚不能声称持续达到 60 FPS。

耗时使用 [WebGL 异步计时查询](https://developer.mozilla.org/en-US/docs/Web/API/EXT_disjoint_timer_query)，丢弃时钟中断时的在途样本。绘制计数来自 [Three.js 渲染器信息](https://threejs.org/docs/pages/WebGLRenderer.html)。采样过程中不查询显存驻留量。[JS 堆接口](https://developer.mozilla.org/en-US/docs/Web/API/Performance/memory)为可选非标准读数，可能漏计 Worker 也可能与其它页面共享。环境可能隐藏[图形设备信息](https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_debug_renderer_info)。

### 重复件与反射

[配对记录](reports/frames-pairs.md)含 1590 个帧间隔，另存[水下物体裁剪修正结果](reports/frames-reflection.md)75 个。减少调用后，GPU 时间与帧率的方向因场景而异。CPU 最慢的一轮 H-24 每步 39.89 ms。Q-470 从 475 次绘制到 127，帧率接近 60。M-140 首帧修正后从 1010 次绘制到 487，总三角形数保持 327172。[变换、同帧核对与计时方法](reports/instances.md)。
