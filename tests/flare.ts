import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {slotStep} from '../src/hydro/opening.ts'
import {errorStats} from './harness.ts'

type Recordings={origin:number;source:string;times:number[];height:number[];plateau:number;maximumInterpolatedGap:number}
const data:Recordings=JSON.parse(readFileSync('data/flare.json','utf8'))
const w=.043,h=.034,port=.055+.5*h,tank=.3*.45
function calculate(initial:number,start:number,nu:number|undefined,dt=.005){
 let level=initial*.001,t=start
 const sim:number[]=[]
 for(const target of data.times){
  while(t<target-1e-10){
   const step=Math.min(dt,target-t)
   const a=slotStep({inside:level-port,outside:-1,height:h,area:w*h,cd:.62,nu,g:9.81},step,tank)
   level+=a.volume/tank;t+=step
  }
  sim.push(level*1000)
 }
 const idx=data.height.findIndex(x=>x<89)
 return {initial,start,nu,dt,sim,...errorStats(sim,data.height),
  early:errorStats(sim.slice(0,idx),data.height.slice(0,idx)),late:errorStats(sim.slice(idx),data.height.slice(idx))}
}
export function flare(){
 const nu=1.004e-6,t0=data.origin,H=data.plateau
 const fixed=calculate(233,t0,undefined),dynamic=calculate(233,t0,nu)
 const aligned=calculate(H,t0,nu),fine=calculate(233,t0,nu,.0025)
 const cases=[fixed,dynamic,aligned,calculate(233,11.75,nu),calculate(233,12.25,nu),calculate(233,t0,.8e-6),calculate(233,t0,1.3e-6),fine]
 const numerical=errorStats(dynamic.sim,fine.sim)
 const f=(v:number)=>v.toFixed(3)
 const lines=['# FLARE 单舱排水 · 孔口律外部复测','',
  '来源为 [van ’t Veer、van den Berg 与 Boonstra，2023，图 2–4 与式 12–13]('+data.source+')。按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 取图 3 橙色滤波曲线，插值并换算单位。[数字化数据](../data/flare.json) 与 [Python 复算](../reference/flare.py) 保留原文版本指纹、标尺与方法。每秒一点共 '+data.times.length+' 点，原图虚线间隙最长约 '+f(data.maximumInterpolatedGap)+' s。图中纵向一像素约 0.27 mm，线宽与滤波会引入相关读数误差。没有取得原始 200 Hz 样本。','',
  '箱底 300 × 450 mm，壁厚在开口处为 2 mm。孔口 43 × 34 mm，底边高 55 mm。取通气充分、无空气压差，水体平均速度忽略。开闸时间按图示起始平台结束位置读为 12 s。标称初高 233 mm，另以开闸前平台均值的稳健估计 '+H+' mm 复算。ν 取 20 °C 淡水近似并扫参。系数没有按误差回调。雷诺数公式与该试验出自同一篇论文，属于同源复核。','',
  '各误差以 mm 计。分段 RMSE 按图中水位是否高于开口上缘 89 mm 分组。','',
  '| 孔口 | H₀ mm | 起点 s | ν mm²/s | Δt ms | MAE | RMSE | 最大差 | 上缘以上 | 部分出水 |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...cases.map(c=>'| '+[c.nu?'Re 相关':'固定 0.62',c.initial,c.start,c.nu?f(c.nu*1e6):'—',c.dt*1000,f(c.mae),f(c.rmse),f(c.max),f(c.early.rmse),f(c.late.rmse)].join(' | ')+' |'),'',
  '时间步减半的水位最大变化为 '+f(numerical.max)+' mm。模型没有接触线和弯月面，低水头尾段、启流的局部惯性与舱内晃荡不在该孔口律的适用范围。此比较不验证 M-140 的舱室、破口面积或沉没时间。','',
  '| 试验时标 s | 图中水位 mm | 固定系数 | Re 相关 | 平台初值与 Re 相关 |',
  '|---:|---:|---:|---:|---:|',
  ...data.times.map((t,i)=>'| '+[t,f(data.height[i]),f(fixed.sim[i]),f(dynamic.sim[i]),f(aligned.sim[i])].join(' | ')+' |'),'']
 mkdirSync('reports',{recursive:true})
 writeFileSync('reports/flare.md',lines.join('\n'))
 writeFileSync('reports/flare.json',JSON.stringify({units:'mm, s',data,cases,numerical},null,2)+'\n')
 return {fixed:fixed.rmse,dynamic:dynamic.rmse,aligned:aligned.rmse,numerical}
}
