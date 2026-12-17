import {readFileSync} from 'node:fs'
import {PouchSurface,type ElectricalHistory} from '../src/thermal/pouch.ts'
import {experiment,relative} from './harness.ts'
import {HeatGrid,exchange} from '../src/thermal/heat.ts'
import type {V} from '../src/math/linear.ts'

const metal={k:[18,18,18] as V,volumetric:3.1e6,temperature:20}
const iso=(h:number,theta:number)=>{
 const g=new HeatGrid([1,1,1],[1,1,1],{temperature:2,k:[2,2,2],volumetric:12})
 g.boundary(()=>({ambient:22,h:4}))
 // Six identical faces with half-cell resistance 1/4 and film resistance 1/4.
 for(let j=0;j<2/h;j++)g.advance(h,[12],theta)
 return Math.abs(g.t[0]-(23-21*Math.exp(-2)))
}
export function cosine(n:number){
 const L:V=[.11,.081,.154],m:V=[1,1,2],k:V=[17,1.7,9.3],volumetric=1.9e6,dt=.25
 const w=m.map((q,i)=>Math.PI*q/L[i]),omega=w.reduce((s,a,i)=>s+k[i]*a*a,0)/volumetric
 const g=new HeatGrid(L,[n,n,n],p=>{
  const u=w.reduce((s,a,i)=>s*Math.cos(a*(p[i]+L[i]*.5)),1)
  return {k,volumetric,temperature:30+10*u}
 })
 const start=g.t.slice(),blank=new Float64Array(g.n)
 for(let j=0;j<80;j++)g.advance(dt,blank,.5)
 let sq=0,base=0,max=0
 for(let i=0;i<g.n;i++){
  const truth=30+(start[i]-30)*Math.exp(-omega*g.time),delta=g.t[i]-truth
  sq+=delta*delta;base+=(truth-30)**2;max=Math.max(max,Math.abs(delta))
 }
 return {n,relative:Math.sqrt(sq/base),max,rmse:Math.sqrt(sq/g.n),balance:g.balance,mean:g.temperature(),omega}
}
export function testHeat(){
 experiment(8,'包覆 NMC 电芯 · 外部电流电压驱动与 Python 特征分解复算',check=>{
  const law=JSON.parse(readFileSync('data/pouch-model.json','utf8'))
  const cases:(ElectricalHistory&{name:string;mean:number[];points:number[][]})[]=JSON.parse(readFileSync('data/pouch-checks.json','utf8')).checks
  const scores=cases.map(c=>{
   const p=new PouchSurface(law,c)
   let worst=0,sq=0
   for(const [j,sample] of c.points.entries()){
    const v=p.next(),avg=v.reduce((a,b)=>a+b,0)/v.length
    sq+=(avg-c.mean[j+1])**2
    for(const [i,k] of [0,138,v.length-1].entries())worst=Math.max(worst,Math.abs(v[k]-sample[i]))
   }
   check(c.name+' 三点时序与谱解最大差',worst,1e-7,'K')
   check(c.name+' 整体热平衡',Math.abs(p.grid.balance),1e-5,'J')
   return {name:c.name,gridMeanToMeasuredRMSE:Math.sqrt(sq/c.points.length),worst}
  })
  check('试验组缺失',Math.abs(cases.length-6),0)
  return {scores}
 })
 experiment(8,'热传导 · 分层平板、界面与外表面对流热阻',check=>{
  const L=.082,Ta=52,Tb=16,R=.0021,film=.01,ka=21,kb=.53
  const flux=(Ta-Tb)/(2*film+L*.5*(1/ka+1/kb)+R)
  const profile=(x:number)=>x<0?Ta-flux*(film+(x+L/2)/ka):Tb+flux*(film+(L/2-x)/kb)
  const g=new HeatGrid([L,.02,.04],[14,2,3],p=>({...metal,k:[p[0]<0?ka:kb,3,2],temperature:profile(p[0])}),(i,j,a)=>!a&&j%14===7?R:0)
  g.boundary(f=>f.axis===0?{h:1/film,ambient:f.sign<0?Ta:Tb}:undefined)
  const start=g.t.slice()
  for(let i=0;i<10;i++)g.advance(10,new Float64Array(g.n))
  const q=g.heatFlux()
  check('理论温度剖面稳态',Math.max(...g.t.map((x,i)=>Math.abs(x-start[i]))),5e-11,'K')
  check('串联热流',Math.max(...q.map((x,i)=>Math.abs(x-(i%3?0:flux)))),1e-8,'W/m²')
  check('平衡残差',Math.abs(g.balance),1e-9,'J')
  return {flux,max:Math.max(...g.t),min:Math.min(...g.t)}
 })
 experiment(8,'三维各向异性衰减 · 隔热边界和网格收敛阶',check=>{
  const data=[6,12,24].map(cosine)
  const rates=data.slice(1).map((v,i)=>Math.log2(data[i].relative/v.relative))
  for(const r of data){
   check(r.n+'³ 能量偏差',Math.abs(r.balance),1e-7,'J')
   check(r.n+'³ 平均温度偏差',Math.abs(r.mean-30),1e-10,'K')
  }
  check('24³ 相对 L2 误差',data[2].relative,.002)
  check('误差阶偏离 2',Math.max(...rates.map(x=>Math.abs(x-2))),.06)
  return {rates,data}
 })
 experiment(8,'时间收敛 · 后向欧拉与梯形法，解析一阶热网络',check=>{
  const rows=[1,.5].map(theta=>{
   const errors=[.25,.125,.0625,.03125].map(h=>iso(h,theta))
   const order=Math.log2(errors[2]/errors[3])
   check('θ='+theta+' 阶差',Math.abs(order-(theta===1?1:2)),.05)
   check('θ='+theta+' 温度误差',errors[3],theta===1?.10:.001,'K')
   return {theta,errors,order}
  })
  return {rows}
 })
 experiment(8,'非线性辐射与热量账本 · 局部加热、冷却和失败保护',check=>{
  const wall={h:35,ambient:22,emissivity:.81,radiant:18,inward:4,resistance:.0015}
  const T=123,half=.003,d=1e-4,s=exchange(T,half,wall)
  check('外壁切线',relative(s.slope,(exchange(T+d,half,wall).flux-exchange(T-d,half,wall).flux)/(2*d)),1e-8)
  check('半单元通量',Math.abs(s.flux-(T-s.surface)/(half+wall.resistance)),1e-8,'W/m²')
  const g=new HeatGrid([.14,.021,.05],[18,6,7],{...metal,temperature:22,k:[20,.3,8]})
  g.boundary(()=>wall)
  const P=new Float64Array(g.n)
  P[54]=34
  for(let j=0;j<40;j++)g.advance(.5,P)
  const peak=Math.max(...g.t)
  check('输入热量',Math.abs(g.generated-680),1e-9,'J')
  check('温升大于平均值',Number(!(peak>g.temperature()+1)),0)
  P.fill(0)
  for(let j=0;j<30;j++)g.advance(1,P)
  check('降温',Math.max(0,Math.max(...g.t)-peak),0,'K')
  check('累计能量不平衡',Math.abs(g.balance),1e-6,'J')
  const snapshot=g.t.slice()
  let rejected=0
  try{g.advance(20,P.fill(-1e9))}catch{rejected++}
  check('拒绝负绝对温度',1-rejected,0)
  check('不提交失败步',Math.max(...g.t.map((t,i)=>Math.abs(t-snapshot[i]))),0)
  return {peak,cooled:Math.max(...g.t),generated:g.generated,lost:g.exported,balance:g.balance}
 })
}
