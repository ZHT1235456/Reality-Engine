import {readFileSync,writeFileSync} from 'node:fs'
import type {Campaign} from './maneuvers.ts'
import type {Audited} from './maneuver-audit.ts'

const records=JSON.parse(readFileSync('reports/maneuvers.json','utf8')) as Campaign[]
const audits=JSON.parse(readFileSync('reports/maneuver-audit.json','utf8')) as Audited[]
const name={a1:'A1',a2:'A2',yellow:'Yellowfish'}
const f=(n:number,k=4)=>n.toFixed(k)
const row=(...x:(number|string)[])=>'| '+x.join(' | ')+' |'
const err=(s:Campaign['model'])=>f(s.uv.rmse)+' / '+f(s.r.rmse)
const interval=(x:number[])=>'['+f(x[0])+', '+f(x[2])+']'
const head=[
 '# 无人艇实航记录 · 平面动力预测','',
 '在读取预留测试段前按 [9406fba 的协议和 358efb3 的参数](../reference/MANEUVER_PROTOCOL.md)确定求解器与评分方式。结果来自本工程独立计算，原始记录由 [Neto 等，第一套 AERO4River](https://doi.org/10.17632/tf4ym6fsvc.1)、[第二版 AERO4River](https://doi.org/10.17632/ypt9mwg5nt.1)及 [Morel，Yellowfish](https://doi.org/10.17632/zhct73r8bt.1) 按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 发布。此处使用的是不同船型的三自由度降阶模型。不能据此给出 M-140 六自由度、触底、破舱或测深的实物精度。','',
 '## 主要结果','',
 '各格先列机体系二维平移速度向量误差 RMSE（m/s），后列偏航角速度误差 RMSE（rad/s）。每 1 s 以实测状态为初值，用记录的后续激励推进 2 s，只在终点评分。对角组只有线性和二次对角耗散参与标定。保持组直接保留初值。相对目标要求两项都小于保持组，绝对目标要求两项均小于 0.35。','',
 '|组别|航次|样本|窗口|保持|对角组|主模型|逐航次两项均改善|相对 / 绝对|',
 '|---|---:|---:|---:|---:|---:|---:|---:|---|',
 ...[...records,audits[1].distinct].map(s=>row(name[s.key]+' '+(s.test?s===audits[1].distinct?'去重留出':'留出':'标定'),s.runs,s.samples,s.model.uv.n,err(s.hold),err(s.diag),err(s.model),s.good+' / '+s.runs,s.test?(s.beats?'通过':'未过')+' / '+(s.absolute?'通过':'未过'):'开发')),
 '',
 'A1 平移速度超过了绝对目标也比对角组差，偏航率较好。A2 的两个合并指标达到目标，存在多个退化航次。Yellowfish 时间留出段的平移速度逊于保持组。其后半段有 '+records.at(-1)!.clipped+' 个单通道 PWM 超过归一化边界，按事先方案限幅。同一试验的时间分段存在相关性。','',
 '## 重复记录核查','',
 'A2 的 18 个手动试航 MAT 文件中有 9 组不同的计算输入及参考值。上表保留原协议对所有文件的分数，另列事后按各列 FP64 小端字节指纹去重的评分。以下以去重后的序列分析。未发现跨标定与留出完全相同的连续 10 个速度和激励采样。试验场地和设备仍可能相同。','',
 ...audits[1].groups.filter(k=>k.files.length>1).map(t=>'- '+t.files.join('、')+' 的时间、位姿、速度和激励一致。'),
 '',
 '## 分量误差','',
 '每套留出数据的 2 s 终点。平移速度单位 m/s，角速度单位 rad/s，位置单位 m，航向误差用弧度最短角。偏差为有符号的预报减实测，范数均非负，以短划线标记不报告偏差。','',
 '|组别|量|点数|MAE|RMSE|P95|最大绝对差|偏差|','|---|---|---:|---:|---:|---:|---:|---:|',
 ...audits.flatMap(a=>(['u','v','uv','r','pos','heading'] as const).flatMap(k=>{
  const d=a.distinct.model[k]
  return d.n?[row(name[a.key],k,d.n,f(d.mae),f(d.rmse),f(d.p95),f(d.max),k==='uv'||k==='pos'?'—':f(d.bias))]:[]
 })),
 '',
 '## 误差对航次的敏感性','',
 '事后做 4000 次成对有放回重采样，种子 971173。A1、A2 以不同航次为单位。Yellowfish 缺少独立航次，按顺序每 40 个终点组成一块，保留末尾不足 40 个的块。区间为经验分布的 2.5%、97.5% 分位数。Δ 表示模型 RMSE 减去保持 RMSE。Yellowfish 重采样仅使用图表的六位小数，原始打分不舍入。受组数、连续天气和相关性限制，不能将区间解释为实船总体的精度保证。','',
 '|组别|组数|平移速度|偏航率|Δ 平移速度|Δ 偏航率|','|---|---:|---|---|---|---|',
 ...audits.map(({key,interval:x})=>row(name[key],x.groups,...[x.uv,x.r,x.duv,x.dr].map(interval))),
 '',
 '## 整段预测与数值误差','',
 '每段只设置一次初值。给入记录中的推力与力矩或 PWM，之后不做位置与速度观测校正。航向的小偏差会在轨迹积分中累积。步长 25 ms 与 6.25 ms 的差值仅用于数值敏感性，末列为一次运行的功和动能变化闭合残差。','',
 '|组别|对角速度 / 偏航率|主模型速度 / 偏航率|位置 RMSE m|航向 RMSE rad|步长改变的速度三元组最大范数差¹|最大功残差 J|','|---|---:|---:|---:|---:|---:|---:|',
 ...audits.map(({key,distinct:d,step})=>row(name[key],err(d.freeDiag),err(d.free),d.free.pos.n?f(d.free.pos.rmse):'—',d.free.heading.n?f(d.free.heading.rmse):'—',Math.max(...step.map(v=>v.maxDifference)).toExponential(3),d.kinetic.toExponential(3))),
 '',
 '¹ 单位分别为 m/s、m/s、rad/s，数值合成仅作求解器检查。Yellowfish 没有位置或航向真值，对应结构内 n = 0，不能把空统计中的占位零解释为无误差。A1 位置与速度满足左端点前向差分到舍入精度。A2 部分航次航向差分与所列偏航率不一致，保留原记录。未校正传感器融合、时钟、风和水流。以上整段定位误差不足以支持无人艇航迹外推。','',
 '## 逐航次明细','',
 '|航次|持续 s|窗口|保持|主模型|整段速度与角速率|整段位置 RMSE m|末端 m|航向差分与角速率 RMSE rad/s|','|---|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...audits.flatMap(({distinct:d})=>d.traces.map(t=>row(name[d.key]+' '+t.id,f(t.seconds,1),t.local.uv.n,err(t.hold),err(t.local),err(t.free),t.free.pos.n?f(t.free.pos.rmse):'—',t.free.pos.n?f(t.free.pos.end):'—',t.kin?f(t.kin.yaw.rmse):'—'))),
 '',
 '## 重算和假设','',
 '三个拟合模型都有局部参数触及约束边缘。每个等效系数不可视作真实测量。混合耗散、有限载荷响应、静态死区及低阶升力假设应由新的观测独立复核。','',
 ...audits.map(({key,distinct:d})=>'- '+name[key]+' 见[模型记录](../data/maneuver/'+key+'.json)，触边系数为 '+d.active.join('、')+'。'),
 '',
 '先按[方案](../reference/MANEUVER_PROTOCOL.md)准备数据并执行评分，再运行 `node scripts/maneuver-audit.ts` 和 `node scripts/maneuver-report.ts`。详细[全部记录](maneuvers.json)和[去重与重采样](maneuver-audit.json)均包含误差统计。'
]
if(audits.some(a=>a.trainingOverlap.some(t=>t.matches)))throw Error('Unexpected training overlap, inspect data before reporting')
writeFileSync('reports/maneuvers.md',head.join('\n')+'\n')
