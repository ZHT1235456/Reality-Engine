import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {measureBounce} from './rigid.ts'
import {errorStats,experiment} from './harness.ts'
type Dataset={observations:number[][];surfaces:string[];drop_m:number;approxMass_kg:number;dropTolerance_m:number;doi:string}
const data:Dataset=JSON.parse(readFileSync(new URL('../data/experiments/tennis.json',import.meta.url),'utf8'))
const mean=(v:number[])=>v.reduce((s,x)=>s+x,0)/v.length
export function testTennis(){
 experiment(1,'网球单一高度留出复测 · 非跨工况验证',check=>{
  const predictions:number[]=[],targets:number[]=[]
  const rows=data.surfaces.map((surface,i)=>{
   const calibration=data.observations.filter(row=>row[0]<=5).map(row=>row[i+1])
   const validation=data.observations.filter(row=>row[0]>5).map(row=>row[i+1])
   const e=Math.sqrt(mean(calibration)/data.drop_m)
   const y=measureBounce(data.drop_m,data.approxMass_kg,e,9.81,.033,960).measured.peak
   const sigma=Math.sqrt(calibration.reduce((s,x)=>s+(x-mean(calibration))**2,0)/(calibration.length-1))
   const ys=validation.map(()=>y)
   targets.push(...validation);predictions.push(...ys)
   return {surface,e,calibration,validation,sim:y,sigma,dropSensitivity:e**2*data.dropTolerance_m,...errorStats(ys,validation)}
  })
  const all=errorStats(predictions,targets)
  check('留出记录计数偏差',Math.abs(all.n-20),0)
  check('同工况平均绝对偏差 · 回归上限',all.mae*1000,15,'mm')
  const mm=(x:number)=>(x*1000).toFixed(3)
  const report=['# 网球回弹与留出观测','','数据来自 [P. Chanda，Research Square 预印本，表 1]('+data.doi+')，2026-09-29，CC BY 4.0。数值已转录为 JSON。预印本的试验质量未经本项目独立复核。','',
   '释放高度 1.000 ± 0.005 m，质量约 58 g。各表面取试次 1–5 的平均反弹高度，按 e = √(平均反弹高度 / 释放高度) 标定。试次 6–10 从未参与拟合。用引擎以 960 Hz 仿真并取首跳采样峰值。g=9.81 m/s²，半径 33 mm 为计算设置，在净高度模型中抵消。无风阻、旋转或接触时长模型。','',
   '| 表面 | 标定 e | 仿真 mm | 标定样本标准差 mm | 留出 MAE mm | 留出 RMSE mm | 最大误差 mm | 释放高度扰动影响 mm |','|---|---:|---:|---:|---:|---:|---:|---:|',
   ...rows.map(r=>'| '+[r.surface,r.e.toFixed(5),...[r.sim,r.sigma,r.mae,r.rmse,r.max,r.dropSensitivity].map(mm)].join(' | ')+' |'),
   '','合计 '+all.n+' 个留出观测，MAE '+mm(all.mae)+' mm，RMSE '+mm(all.rmse)+' mm，最大绝对误差 '+mm(all.max)+' mm。末列为 e 固定时将释放高度扰动 5 mm 的一阶影响。','',
   '同一网球、同一高度的重复试次只检验同工况重测表现。这里 e 包含未单独建模的气动与材料损失。15 mm 是本项目的回归告警值，不能据此推断跨高度、跨批次或材料本构精度。独立实验室外部验证尚缺。']
  mkdirSync('reports',{recursive:true});writeFileSync('reports/tennis.md',report.join('\n')+'\n')
  return {rows,all}
 })
}
