import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {Liquid,freshwater,type Transfer} from '../src/fluid/liquid.ts'
import {errorStats,relative} from './harness.ts'
import type {V} from '../src/math/linear.ts'

type Series={table:number,aspect:number,Z:number[],T:number[],role:string}
type Source={a:number,width:number,anchor:number,series:Series[],source:string,citation:string,sha256:string}
const data:Source=JSON.parse(readFileSync('data/column.json','utf8'))
const gravity:V=[0,-9.81,0]
/** Fixed protocol. No flow parameter, front threshold or lag is fitted here.
 * Track the first crossing, retaining splashed markers. Stop on the first
 * output sample beyond the last gate, without extrapolating lost data. */
export function column(desc:Series,N:number,method:Transfer,dt=.0025,q=2){
 const {Z,T,aspect,role}=desc,{a,width,anchor}=data,H=a*aspect
 const inv=Math.sqrt(-gravity[1]*H)/a,dx=a/N
 const liquid=new Liquid({cells:[N*7,N*(aspect+1),1],lo:[0,0,0],dx},
  {...freshwater,method,subdivision:q,thickness:width},(x,y)=>x<a&&y<H)
 const start=liquid.state(gravity)
 let lastZ=start.front/a,lastT=0,peakExcess=0
 const sim:number[]=[]
 const t0=performance.now()
 while(liquid.time*inv<6&&sim.length<Z.length){
  liquid.advance(dt,gravity)
  const r=liquid.state(gravity),t=liquid.time*inv,z=r.front/a
  while(z>=Z[sim.length])sim.push(lastT+(t-lastT)*(Z[sim.length]-lastZ)/(z-lastZ))
  lastZ=z;lastT=t
  peakExcess=Math.max(peakExcess,r.total/start.total-1)
 }
 const ms=performance.now()-t0
 if(sim.length!==Z.length||T.length!==Z.length)throw Error('Missing arrival at Z = '+Z[sim.length])
 const j=Z.indexOf(anchor)
 const aligned=sim.map(v=>v+T[j]-sim[j])
 const omit=(_:number,i:number)=>i!==j
 const raw=errorStats(sim,T),trend=errorStats(aligned.filter(omit),T.filter(omit))
 const final=liquid.state(gravity)
 return {aspect,role,method,N,q,dt,dx,particles:liquid.count,ms,steps:liquid.steps,inv,raw,trend,
  rawRelative:sim.reduce((s,v,i)=>s+relative(v,T[i]),0)/T.length,
  rawRMSEms:1000*raw.rmse/inv,trendRMSEms:1000*trend.rmse/inv,
  offset:T[j]-sim[j],failed:liquid.failed,residual:liquid.maxResidual,
  massError:relative(final.mass,start.mass),endEnergyRatio:final.total/start.total,peakExcess,
  rows:Z.map((z,i)=>({z,reference:T[i],arrival:sim[i],error:sim[i]-T[i],aligned:aligned[i],alignedError:aligned[i]-T[i]}))}
}
export function evaluateColumns(){
 const [dev,holdout]=data.series
 const studies=['pic','flip','apic'].flatMap(method=>[8,12,18,24].map(n=>column(dev,n,method as Transfer)))
 for(const dt of [.00125,.000625])studies.push(column(dev,24,'apic',dt))
 for(const q of [3,4])studies.push(column(dev,12,'apic',.0025,q))
 // This configuration was fixed before the first comparison with table 2.
 const blind=column(holdout,24,'apic')
 const all=[...studies,blind],selected=studies[11]
 const f=(x:number)=>x.toFixed(4)
 const out=['# 水柱溃流前缘 · 外部数据复测','',
  '数据来自 [Martin & Moyce，1952，表 1、2]('+data.source+') 的公开均值。见 [抄录、单位与哈希](../data/column.json)。取宽和底边 a = 57.15 mm，H/a = 1 用于开发，H/a = 2 作独立留出。两组沿用相同水参数和释放条件。没有拟合黏度、前缘位置、时间或滑移长度。',
  '',
  'T = t√(gH)/a，Z = x/a。以最右标记点加初始点距的一半为前缘，在记录间隔 Δt 内线性插值首次到达时间。保留飞溅离群粒子。原文因闸门开启时刻不确定已在 Z = 1.44 统一时间基准。下表原始误差直接对公开列计算。趋势列先将模拟的该点移到同一原点，排除该点后统计，不能独立检验释放瞬间。',
  '',
  '最终协议固定 APIC、N = 24、每轴 q = 2、Δt = 2.5 ms。CFL 自动子步。二维等厚、固壁自由滑移、空气定压、无毛细力和闸门运动。N 为底边的网格数。FLIP 使用 95% 增量。表中 MAE、RMSE、最大绝对误差、趋势 RMSE 均为无量纲 T。E/E₀ 取最后采样时的粒子平动加重力势能，不含亚格仿射项。',
  '',
  '| H/a | 算法 | N | q | Δt ms | 步 | MAE | RMSE | 最大 | MAPE % | 趋势 RMSE | E/E₀ | 求解 ms |',
  '|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...all.map(a=>'| '+[a.aspect,a.method.toUpperCase(),a.N,a.q,a.dt*1000,a.steps,f(a.raw.mae),f(a.raw.rmse),f(a.raw.max),f(a.rawRelative*100),f(a.trend.rmse),f(a.endEnergyRatio),a.ms.toFixed(1)].join(' | ')+' |'),
  '',
  '最终协议的原始 RMSE 换算为 '+selected.rawRMSEms.toFixed(2)+' ms（开发）与 '+blind.rawRMSEms.toFixed(2)+' ms（留出）。移除基准后为 '+selected.trendRMSEms.toFixed(2)+' ms 与 '+blind.trendRMSEms.toFixed(2)+' ms。实测数据有限，网格加密会同时改变耗散与前缘采样。误差没有被当作实物验收阈值。边壁摩擦、动态润湿与闸门释放需要单独测量。',
  '']
 for(const r of [selected,blind]){
  out.push('## H/a = '+r.aspect+' · '+(r===selected?'开发':'留出'),'','| Z | 公开 T | 计算 T | 差值 | 对齐后差值 |','|---:|---:|---:|---:|---:|',
   ...r.rows.map(v=>'| '+[v.z,v.reference,f(v.arrival),f(v.error),v.z===data.anchor?'基准':f(v.alignedError)].join(' | ')+' |'),'')
 }
 mkdirSync('reports',{recursive:true})
 writeFileSync('reports/column.md',out.join('\n')+'\n')
 writeFileSync('reports/column.json',JSON.stringify({data,runs:all},null,2)+'\n')
 return {selected,blind,all}
}
