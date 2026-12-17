import {readFileSync,writeFileSync} from 'node:fs'
import {michell,ThinHull,wigley,wigleyMesh} from '../src/hydro/michell.ts'
import {exterior,frictionCoefficient} from '../src/hydro/loads.ts'
import {MarineSystem,marine} from '../src/experiments/marine.ts'
import {calm,steadyWake,Wake,type Patch} from '../src/hydro/sea.ts'
import {parameters} from '../src/experiments/lab.ts'
import {steadyPanels} from './potential.ts'
import {sideZ} from '../src/models/hulls.ts'
import {designPoint} from '../src/hydro/flood.ts'
import {relative,errorStats,experiment} from './harness.ts'

type Study={thin:{source:string;fn:number[];cw1000:number[]};total:{source:string;fn:number[];ct1000:number[];reportedArea:number}}
const data=JSON.parse(readFileSync('data/ship-reference.json','utf8')) as Study
const g=9.81,rho=998.2,nu=1.004e-6
function reference(){
 const w=wigley()
 const W=[{transform:w.transform,z:0}]
 const cw=(f:number,end:number)=>{
  const v=f*Math.sqrt(g),L=michell(W,1,v,rho,g,end)
  return 2000*L.resistance/(rho*v*v*w.area)
 }
 const {thin,total}=data
 const thinRows=thin.fn.map((f,i)=>{
  const target=thin.cw1000[i],calc=cw(f,32)
  return {f,target,calc,error:relative(calc,target),truncation:relative(calc,cw(f,16))}
 })
 const totalRows=total.fn.map((f,i)=>{
  const target=total.ct1000[i],wave=cw(f,32),skin=1000*frictionCoefficient(f*Math.sqrt(g)/nu)
  const estimate=wave+skin
  return {f,target,skin,wave,estimate,error:relative(estimate,target)}
 })
 const r=errorStats(totalRows.map(x=>x.estimate),total.ct1000)
 return {area:w.area,thinRows,totalRows,totalStats:r,
  maxError:Math.max(...thinRows.map(x=>x.error)),maxTruncation:Math.max(...thinRows.map(x=>x.truncation))}
}
function meshSweep(){
 const f=.313,v=f*Math.sqrt(g),w=wigley()
 const exact=michell([{transform:w.transform,z:0}],1,v,rho,g,12).resistance
 const result=[]
 for(const n of [8,16,32,64,128]){
  const a=new ThinHull().add(wigleyMesh(n,n/4))
  const r=michell([{transform:a.transform,z:0}],1,v,rho,g,12)
  const error=relative(r.resistance,exact)
  result.push({n,ny:n/4,error,resistance:r.resistance,area:a.area,panels:a.panels.length})
 }
 return {f,exact,result,order:Math.log2(result[3].error/result[4].error)}
}
function towing(){
 const s=new MarineSystem(parameters(marine,{auto:0}))
 const bodies=[0,1].map(i=>{
  const h=new ThinHull()
  for(const c of s.vessel.cells)if(c.side===i){
   const skin=exterior(c)
   h.add({...skin,vertices:skin.vertices.map(p=>designPoint(s.b,s.center,p))})
  }
  return {transform:h.transform,z:sideZ(i),area:h.area}
 })
 const patches=s.slices.map(x=>x.patch)
 const bands=[10,16,24,32,48]
 const transfer=bands.map(b=>steadyPanels(s,b,.045))
 const filters=[.02,.045,.16].map(spread=>steadyPanels(s,24,spread))
 const lower=steadyPanels(s,24,.045,2)
 const results=[]
 for(const speed of [.6,.85,1,1.25,1.5,1.75,2,2.4]){
  const a=michell(bodies,1.4,speed,rho,g,16),b=michell(bodies,1.4,speed,rho,g,24)
  const coarse=steadyWake(s.fluid,patches,speed)
  const fine=steadyWake({...s.fluid,band:24},patches,speed)
  const cf=frictionCoefficient(1.4*speed/nu),skin=.5*rho*speed*speed*cf*(bodies[0].area+bodies[1].area)
  results.push({speed,fr:speed/Math.sqrt(1.4*g),wave:b.resistance,isolated:b.isolated,interference:b.interference,
    cutoff:relative(a.resistance,b.resistance),skin,defaultWake:coarse,fineWake:fine,panel:transfer.map(f=>f(speed)),filter:filters.map(f=>f(speed)),lower:lower(speed),evaluations:b.evaluations})
 }
 return {demihullArea:bodies[0].area,bands,results}
}
export function testResistance(){
 experiment(7,'Wigley 兴波阻力 · Michell 积分、曲面网格与双体干涉',check=>{
  const ref=reference(),m=meshSweep(),ship=towing()
  check('13 个薄船理论表值最大相对差',ref.maxError,.0065)
  check('截断积分变化最大比值',ref.maxTruncation,.0001)
  check('面元积分对解析剖面的差异',m.result.at(-1)!.error,.00065)
  check('网格收敛阶距二阶偏差',Math.abs(m.order-2),.015)
  check('双体波阻 16 与 24 截断相对差',Math.max(...ship.results.map(r=>r.cutoff)),.005)
  const w=wigley()
  const single={transform:w.transform,z:0}
  const one=michell([single],1,1,rho,g),two=michell([single,single],1,1,rho,g)
  check('重合相干源的平方律',relative(two.resistance,4*one.resistance),1e-12)
  check('加减干涉均已捕捉',Number(!ship.results.some(x=>x.interference<0)||!ship.results.some(x=>x.interference>0)),0)
  const f=(x:number)=>x.toFixed(5)
  const md=['# Wigley 船型与 M-140 兴波阻力','',
   '用 [Tuck 整理的 Michell 公式 7–8](https://doi.org/10.1017/S0334270000006329) 计算匀速、深水、无黏、细长船在静水面上的线性兴波阻力。令 λ = √(1+s²)，以 8 点 Gauss 积分逐段求积。Cw = Rw/(ρU²S/2)。除特别说明外长度 1 m，宽 0.1 m，吃水 0.0625 m，g = 9.81 m/s²。','',
   '## 公开数值基准','',
   '[Tsai、Lin 与 Liao，表 1，第 253 页]('+data.thin.source+'#page=21) 的薄船理论列提供 13 组数值结果。以标准抛物剖面的闭式傅里叶变换计算 I 与 J。用独立面积积分得到 S = '+f(ref.area)+' m²。这里使用 32 作为 s 上界，并与 16 对照。最大相对差 '+f(100*ref.maxError)+'%，表值包含舍入。','',
   '| Fn | 表 10³ Cw | 积分 10³ Cw | 相对差 % | 截断变化 % |',
   '|---:|---:|---:|---:|---:|',...ref.thinRows.map(r=>'| '+[r.f,r.target,f(r.calc),f(100*r.error),f(100*r.truncation)].join(' | ')+' |'),'',
   '## 真实三角面离散对闭式变换','',
   'Fn = '+m.f+'，积分上界 12。解析变换的阻力为 '+m.exact.toFixed(8)+' N。以壳面法向积分求 I 与 J，逐片用复指数二阶差商积分。最后两级的观测阶为 '+f(m.order)+'。','',
   '| 纵向 × 垂向 | 有效三角面 | 面积 m² | 阻力 N | 相对差 % |',
   '|---|---:|---:|---:|---:|',...m.result.map(r=>'| '+[r.n+' × '+r.ny,r.panels,f(r.area),r.resistance.toFixed(8),f(r.error*100)].join(' | ')+' |'),'',
   '## 外部总阻力系数参考','',
   '按 [ITTC-1957 摩擦线](https://www.ittc.info/media/11780/75-02-02-01.pdf#page=10) 估算表面摩擦，ν = 1.004×10⁻⁶ m²/s。不计形状因子与附体。[2015 年试验转引表 1 和 5]('+data.total.source+') 给出 1 m 模型和 6 个试验系数。表中湿表面积为 '+data.total.reportedArea+' m²，与解析剖面积分的 '+f(ref.area)+' m² 不同。仅按表中系数的通常千分标度比较。原试验水温、面积口径及约束条件未充分确认，未就此标定。','',
   '| Fn | 转引 10³ Ct | 10³ Cf | 10³ Cw | 合计 | 相对差 % |',
   '|---:|---:|---:|---:|---:|---:|',...ref.totalRows.map(r=>'| '+[r.f,r.target,f(r.skin),f(r.wave),f(r.estimate),f(r.error*100)].join(' | ')+' |'),'',
   '表中 10³ Ct 的 MAE '+f(ref.totalStats.mae)+'，RMSE '+f(ref.totalStats.rmse)+'，最大差 '+f(ref.totalStats.max)+'。此项只陈列偏差。','',
   '## M-140 固定静浮姿态，稳态拖曳','',
   '仅使用双体外壳，不计推进器和舵。双片体相位差考虑横向间距。干涉列为同时计算的波阻减两个孤立片体的和。末两列为实时模型在相同恒速、姿态下的频域稳态解，保留有限水深 2 m、周期边界、滤波与衰减。壳面摩擦列单独列出。各阻力单位 N。','',
   '| U m/s | Fn | 摩擦线 | 深水薄船波阻 | 干涉 | s 上界 16→24 变化 % | 10 阶辐射 | 24 阶辐射 |',
   '|---:|---:|---:|---:|---:|---:|---:|---:|',
   ...ship.results.map(r=>'| '+[r.speed,f(r.fr),f(r.skin),f(r.wave),f(r.interference),f(100*r.cutoff),f(r.defaultWake),f(r.fineWake)].join(' | ')+' |'),'',
   '## 面元波源的短波与平滑敏感性','',
   '匀速、固定姿态。对每个有限水深模态将船体浸没体积投影至 cosh(k(y+H))/cosh(kH)，四次精度三角形求积。波源以 σ = 45 mm 高斯平滑，B 为各轴最大波数下标，24 阶以下可在交互窗口选择。频域扩展至 48 阶用于估计短波截断效应。单位 N。','',
   '| U m/s | B10 | B16 | B24 | B32 | B48 | 32→48 变化 % |','|---:|---:|---:|---:|---:|---:|---:|',
   ...ship.results.map(r=>'| '+[r.speed,...r.panel.map(f),f(100*relative(r.panel[3],r.panel[4]))].join(' | ')+' |'),'',
   '保持 B = 24，改变 σ 与求积公式。末列表示二次结果相对四次结果的绝对差百分比。平滑与衰减均为设计假设。','',
   '| U m/s | σ20 mm | σ45 mm | σ160 mm | σ45 mm 二次 | 求积差 % |','|---:|---:|---:|---:|---:|---:|',
   ...ship.results.map(r=>'| '+[r.speed,...r.filter.map(f),f(r.lower),f(100*relative(r.lower,r.filter[1]))].join(' | ')+' |'),'',
   '两种模型的边界条件、波源和衰减处理不同。高阶截断会引入更短波长的响应，结果对源分布和频带敏感。钝艉分离、真实黏性及姿态变化未进入深水参考。两条波阻不相加，也不作为彼此的实物真值。','']
  writeFileSync('reports/wave-drag.md',md.join('\n'))
  writeFileSync('reports/wave-drag.json',JSON.stringify({ref,m,ship},null,2)+'\n')
  return {error:ref.maxError,mesh:m.order,total:ref.totalStats}
 })
 experiment(7,'匀速辐射源 · 时域与独立频域阻力',check=>{
  const spec={...calm,decay:1.2,band:7}
  const grid=new Wake(spec)
  const init:Patch[]=[{p:[-.12,0,.15],area:0,volume:.012,flotation:[0,0,0]},
   {p:[.17,0,-.112],area:0,volume:.008,flotation:[0,0,0]}]
  const u=1.31,exact=steadyWake(spec,init,u)
  for(let i=0;i<=2400;i++){
   const t=i/240
   grid.advance(init.map(a=>({...a,p:[a.p[0]+u*t,0,a.p[2]]})),t)
  }
  const f=-init.reduce((a,s)=>a+grid.load({...s,p:[s.p[0]+u*10,0,s.p[2]]}).side[0],0)
  check('末时波阻相对误差',relative(f,exact),.0005)
  return {exact,f}
 })
}
