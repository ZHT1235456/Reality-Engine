import {readFileSync,writeFileSync} from 'node:fs'
import type {advance,run} from './vof.ts'
import type {column} from '../tests/column.ts'
type Column=ReturnType<typeof advance>
type Test=ReturnType<typeof run>
type ParticleRun=ReturnType<typeof column>
const columns:Column[]=JSON.parse(readFileSync('reports/column-vof.json','utf8'))
const tests:Test[]=JSON.parse(readFileSync('reports/vof.json','utf8'))
const reference=JSON.parse(readFileSync('reports/column.json','utf8')) as {data:{source:string};runs:ParticleRun[]}
const cases=columns.filter(s=>s.n===24&&s.dt===.0025).map(s=>{
 const apic=reference.runs.find(a=>a.N===24&&a.q===2&&a.method==='apic'&&a.dt===s.dt&&a.aspect===s.aspect)!
 const samples=s.rows.map((r,i)=>{
  if(apic.rows[i].z!==r.z)throw Error('Arrival sample mismatch')
  return [r.z,r.T*1000/s.inv,r.estimate*1000/s.inv,apic.rows[i].arrival*1000/s.inv]
 })
 return {aspect:s.aspect,predicted:s.rawRMSEms,aligned:s.trendRMSEms,apic:apic.rawRMSEms,apicAligned:apic.trendRMSEms,samples}
})
const tank=tests.map(q=>({
 method:q.solver,n:q.n,cfl:q.cfl,hz:q.hz,rmsMesh:q.rmsMesh,
 samples:q.rows.map(r=>[r.t,r.wall[2]/.45*100,r.wall[1],r.wall[3],(r.mesh/r.volume-1)*100,r.cy,r.level,r.kinetic,r.front])
}))
writeFileSync('reports/water-curves.json',JSON.stringify({cases,tank})+'\n')
const f=(x:number,d=4)=>x.toFixed(d),exp=(x:number)=>x.toExponential(2)
const doc=['# 几何体积分数与水槽贴壁核查','',
'运行 `node scripts/vof.ts` 复算[气液水槽](vof.json)与[小水柱](column-vof.json)。另需 `npm test -- 7` 生成[粒子参照](column.json)。`node scripts/vof-report.ts` 仅复算报告与[界面曲线](water-curves.json)。计时为单次测量，受并行负载影响。','',
'## 1.50 m × 0.90 m × 0.30 m 测量槽','',
'初始 0.30 × 0.60 × 0.30 m 水柱，54 L。ρ = 998.2 kg/m³，ν = 1.004 mm²/s，空气 1.204 kg/m³、15 mm²/s。固定重力 9.81 m/s²，六壁不可穿透、自由滑移、未计表面张力。水槽无横向加速度。N 是横向 0.30 m 上的网格数。APIC 以每格 2³ 标记点和定压空气求解，面积从表面网格估计。两相 PLIC 从单元平面截多边形解析积分，气相也参与压力与动量求解。物理边界与表面重建均有不同，比较用于诊断。','',
'接触面积取 0.900 s。到壁是右端接触面积首次超过 0.1 mm² 的输出帧，分辨率为 1 / Hz。区间最小值在 0.8 至 1.2 s 逐帧统计。','',
'| 方法 | N | Hz | CFL 限 | 到壁 s | 贴底 % | 区间最少 % | 右端 m² | 顶盖 m² | 质心高度 m | 最高点 m |',
'|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
...tests.map(a=>{const {impact:b}=a
 return '| '+[a.solver,a.n,a.hz,a.cfl??'—',f(a.arrival),f(100*b.wall[2]/.45,2),f(100*a.minBottom/.45,2),f(b.wall[1]),f(b.wall[3]),f(b.cy),f(b.level)].join(' | ')+' |'
}),'',
'体积漂移为各帧质量折算液量相对 54 L 的最大偏差，几何体积按有向三角面量测。面积误差为 PLIC 浮点网格按壁面共面性求和与求解侧解析积分的六面逐帧最大差。APIC 没有独立的解析面积。E/E₀ 为 2 s 时与初始机械能之比，APIC 只统计水的粒子平动与重力势能，PLIC 含空气和交错面动能。计时按两秒序列累计，分开计量物理积分和三角化，不含场复制与绘图。','',
'| 方法 | N | Hz | CFL 限 | 体积漂移 | 几何 RMS % | 几何最大 % | 面积差 m² | E/E₀ | 子步 | 物理 ms | 重建 ms |',
'|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
...tests.map(a=>'| '+[a.solver,a.n,a.hz,a.cfl??'—',exp(a.drift),exp(a.rmsMesh*100),exp(a.peakMesh*100),a.cfl?exp(a.area):'—',f(a.ratio),a.steps,f(a.ms,1),f(a.triMs,1)].join(' | ')+' |'),'',
'同一时刻各档 PLIC 水体均覆盖整个底面。顶盖接触和回落后的干区随分辨率变化，不能由面积一致性推断顶盖冲击或气泡行为正确。供体动量输运、网格平均密度与压力投影会耗散机械能。详细初始角隙测量见[粒子表面重建](walls.md)。','',
'## 57.15 mm 水柱前缘','',
'使用 [Martin 与 Moyce，1952，表 1 和 2]('+reference.data.source+') 的[均值](../data/column.json)。与[粒子试验](column.md)采用相同的 a、H、采样时刻和闸门瞬时释放近似。两相计算沿厚度方向均匀，容器 7a × (H+a)，上方封闭，保留空气，无表面张力与壁面剪切。格子内液相分数 ≥ 10⁻⁵ 即计入，取最右侧的 PLIC 平面或满格边缘，不删除离散飞溅。线性插值首次通过 Z = x/a 的时间。固定 N=24，采样 Δt=2.5 ms 用于跨高宽比检验。此前已查看过两组数据在 APIC 下的表现，第二组仅作固定参数迁移复测。','',
'公开时间 T = t√(gH)/a 已对 Z=1.44 校时。原列直接比较，趋势列把模拟时间移至该点并排除该点。全部误差换算成 ms。N 为底边 a 的分格数。','',
'| H/a | N | Δt ms | 子步 | MAE ms | RMSE ms | 最大 ms | 平移 ms | 趋势 RMSE ms | 体积漂移 | 物理与观测 ms |',
'|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
...columns.map(a=>'| '+[a.aspect,a.n,1000*a.dt,a.steps,f(1000*a.raw.mae/a.inv),f(a.rawRMSEms),f(1000*a.raw.max/a.inv),f(a.offsetMs),f(a.trendRMSEms),exp(a.drift),f(a.ms,1)].join(' | ')+' |'),'',
'开发组出现系统性提前，网格加密使与实测的偏差变大。减小采样间隔没有消除这个偏差。粗格的数值耗散可能抵消了模型遗漏的真实阻力，尚不能据此校准黏度或断定误差由某一机制引起。','']
for(const r of cases)doc.push('### H/a = '+r.aspect+'，固定设置','',
 'PLIC 直接 / 趋势 RMSE 为 '+f(r.predicted)+' / '+f(r.aligned)+' ms，APIC 为 '+f(r.apic)+' / '+f(r.apicAligned)+' ms。','',
 '| Z | 实测 ms | PLIC ms | APIC ms |','|---:|---:|---:|---:|',
 ...r.samples.map(d=>'| '+d.map(x=>f(x,3)).join(' | ')+' |'),'')
writeFileSync('reports/vof.md',doc.join('\n').trimEnd()+'\n')
console.log('Water studies',cases.length,tests.length)
