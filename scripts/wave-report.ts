import {readFileSync,writeFileSync} from 'node:fs'
import type {WaveArchive} from './capwave.ts'

const data=JSON.parse(readFileSync('reports/capwave.json','utf8')) as WaveArchive
const {baseline:p,batch,temporal,modes,statics,runs}=data
const pressure=(v:number)=>v.toFixed(6)
const f=(v:number)=>v.toFixed(4)
const e=(v:number)=>v.toExponential(3)
const table=(series:typeof batch)=>[
 '| 格数 | 水深 mm | 阶数 | 内步 | 理论 Hz | 过零 Hz | 相对差 % | E / E₀ 范围 | 最大体积差比 | 耗时 s |',
 '|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|',
 ...series.map(r=>'| '+[r.p.nx,1000*r.p.depth,r.p.mode,r.stepCount,pressure(r.exact),pressure(r.computed),f(100*r.error),f(r.low)+' – '+f(r.high),e(r.drift),f(r.ms/1e3)].join(' | ')+' |')]
const doc=['# 密闭小槽中的毛细重力波与接触线','',
 '三维观察采用跨度 12 mm 的平面流动。求解域长 36 mm、高 24 mm。重力 9.81 m/s²。20 °C 时取水和空气密度 '+p.liquid.toFixed(5)+' 与 '+p.gas.toFixed(5)+' kg/m³，σ = '+(1000*p.sigma).toFixed(5)+' mN/m。格内 PLIC 输运，压力使用水柱势函数。下列计时只含同机 Node 顺序计算和诊断，存在其他进程竞争，未包含三维绘制。','',
 '## 小振幅驻波','',
 '水和空气都取无黏、两壁 90°、无接触线阻尼。初始一阶至四阶余弦模式振幅 0.020 mm，初速零。每帧从各水柱的体积投影到指定余弦模式。取同向相邻过零时差，先平均周期再求倒数。无频率拟合。两相解析值用有限上下层的线性色散式。记录 E 包含两相动能、液位变化的重力势能、自由面与壁面相对势能。','',
 '### 分格加密 · 两种水深','',
 '二阶驻波 0.5 s，480 Hz。10.47 mm 用于检查初始界面落在不同格内位置的敏感性。', '',
 ...table(batch),'',
 '### 模态比较','',
 '固定 36 × 24 和 480 Hz，记录 0.8 s。高阶模态的频散与数值耗散都更显著。','',
 ...table(modes),'',
 '### 时间步长','',
 '固定 36 × 24、240 Hz，记录 0.5 s。系数乘以显式毛细步长估计值，每个帧间距等分为适当数量的内步。缩短内步能减小能量振荡，不能消除空间离散偏差。','',
 '| 系数 | 限制 μs | 内步 | 过零 Hz | 相对差 % | 最低 E / E₀ | 最高 E / E₀ | 终值 E / E₀ |',
 '|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...temporal.map(t=>'| '+[t.p.safety,f(t.substep*1e6),t.stepCount,pressure(t.computed),f(t.error*100),f(t.low),f(t.high),f(t.end)].join(' | ')+' |'),'',
 '## 静态接触线','',
 '两端 55° 与 125°，启动离散平衡弯月面后推进 16 个内部步。参考是独立能量有限元 720 × 1 的结果，非解析真值。壁高差含重建误差，精度没有逐级单调改善。','',
 '| 格数 | 左端 mm | 右端 mm | 左端减有限元 μm | 末步最大面速 m/s | 最大散度 1/s |','|---:|---:|---:|---:|---:|---:|',
 ...statics.map(t=>'| '+[t.nx,pressure(t.left*1e3),pressure(t.right*1e3),pressure(t.um),e(t.residualSpeed),e(t.maxDivergence)].join(' | ')+' |'),'',
 '## 交互工况','',
 '每工况 193 帧，逐帧对连续水柱与逐格截线各测 361 列。单精度闭合网格水量差为两种几何相对求解器水量的最大绝对差。逐列水量误差来自连续水线在单列内按双精度积分的结果。两种几何相差的高度不等于实物误差。','',
 '| 工况 | 水深范围 mm | 液相峰速 mm/s | 最大漂移 ppm | 逐列误差 pL | 网格差 nL | 两界面最大差 μm | 端壁差 μm | 漏列 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...runs.map(t=>'| '+[t.name,f(t.low)+' – '+f(t.high),f(t.peak),e(t.drift),e(t.maxColumn),f(1e3*t.maxVolume),f(t.maxDiff),f(t.maxWall),t.open].join(' | ')+' |'),'',
 '| 工况 | 动态角 ° | 初始机械能 μJ | 最终机械能 μJ | 接触线耗散 μJ | 黏性耗散 μJ | 输运动能变化 μJ | 角度限幅次数 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|',
 ...runs.map(t=>'| '+[t.name,f(t.minAngle)+' – '+f(t.maxAngle),...[t.first.total,t.end.total,t.end.lineLoss,t.end.viscous,t.end.transport].map(pressure),t.end.limited].join(' | ')+' |'),'',
 '自由液面与润湿能以同水量水平面为零，负值代表势能降低。上述机械能采用单值高度模型，离散动量输运、压力投影、分裂误差与外力均影响收支。界面自由滑移，接触线阻尼为模型参数，没有实测校准。不能用这张表证明真实接触角、压力或耗散大小。','',
 '执行 `node scripts/capwave.ts` 计算[原始记录](capwave.json)，或 `node scripts/wave-report.ts` 重生成本页。另见[传输法线对比](wave-normals.md)、[一米槽实测频率](slosh.md)与[量槽平衡](meniscus.md)。']
writeFileSync('reports/capwave.md',doc.join('\n')+'\n')
console.log('Standing wave records',batch.length,modes.length,temporal.length,runs.length)
