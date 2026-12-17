import {writeFileSync,mkdirSync} from 'node:fs'
import {Beam,rectangle} from '../src/fem/beam.ts'
import {property} from '../src/materials/database.ts'
import {Random} from '../src/sensors/sample.ts'
import {errorStats,relative} from './harness.ts'
// Pal, Physics Education (2026), Tables 1-2. Length in mm and fundamental frequency in mHz.
const bars=[
 {name:'铝',proxy:'al6061',w:.02418,t:.00215,totalG:82.51,data:[[255,4783,20],[311,3514,20],[354,2926,30],[398,2436,20],[454,2015,30],[513,1655,20]]},
 {name:'钢',proxy:'c1020',w:.02943,t:.00148,totalG:212.8,data:[[251,4927,30],[297,3839,30],[348,3036,10],[396,2495,200],[452,2095,100],[504,1747,200]]}
]
function predict(L:number,w:number,t:number,E:number,rho:number,tipMass=.26002){
 const b=new Beam(L,10,rectangle(w,t,E,rho),'cantilever',tipMass)
 return b.modes()[0].hz!
}
export function measuredBeams(){
 const report=['# 梁弯曲振动实测对照','',
 '[S. K. Pal, Physics Education (2026)，表 1、2 与结果讨论](https://doi.org/10.1088/1361-6552/ae7d7b)。钢、铝条自由端共同携带 260.02 g 的手机与吊袋，测量加速度频谱。长度和频率在代码内换为 mm、mHz 储存。梁本体使用可动段的一致质量矩阵，端点平移质量按实测附加，忽略吊线柔度、手机偏置、夹具柔度与剪切。把铝和钢分别近似为[材料库](../MATERIAL_DATABASE.md)中的两种牌号，仅用于有出处的初始值。原文总质量包含支承段，无法直接等同于每个悬长的分布质量。','',
 '每种材料由第 1、3、5 行在频率域做最小二乘，只拟合等效 E。第 2、4、6 行始终留出。假定密度与几何不变，因端质量已知且 K 与 E 成正比，频率按 √E 缩放。原始代理材料结果一并保留。留出点检验同试件改变长度时的预测能力，没有独立标定夹具或真实材料牌号。','',
 '敏感性试算按每个留出点取 128 次，长度与厚度独立均匀扰动 ±1 mm、±0.03 mm，固定等效 E。铝厚度不确定量取自原文讨论，钢沿用同一幅度作为假设。P05–P95 为条件分布模拟区间，未涵盖材料或模型系统误差，不能作为置信保证。']
 const rng=new Random(20357)
 const results=bars.map(b=>{
  const E=property(b.proxy,'E'),rho=property(b.proxy,'rho')
  const samples=b.data.map(([l,f,spread],i)=>({L:l/1000,f:f/1000,quoted:spread/1000,raw:predict(l/1000,b.w,b.t,E,rho),fit:i%2===0}))
  const cal=samples.filter(x=>x.fit)
  const factor=cal.reduce((s,x)=>s+x.f*x.raw,0)/cal.reduce((s,x)=>s+x.raw*x.raw,0),effective=E*factor*factor
  const rows=samples.map(s=>{
   const value=predict(s.L,b.w,b.t,effective,rho)
   const values=s.fit?[]:Array.from({length:128},()=>predict(s.L+.001*(2*rng.uniform()-1),b.w,b.t+.00003*(2*rng.uniform()-1),effective,rho)).sort((a,b)=>a-b)
   return {...s,value,error:relative(value,s.f),p05:values[6],p95:values[121]}
  })
  const test=rows.filter(r=>!r.fit)
  function stats(k:'raw'|'value'){
   return {...errorStats(test.map(x=>x[k]),test.map(x=>x.f)),mape:100*test.reduce((s,x)=>s+relative(x[k],x.f),0)/test.length}
  }
  const raw=stats('raw'),fitted=stats('value')
  report.push('','## '+b.name+' · '+b.proxy,'',
   '宽 '+(b.w*1000).toFixed(2)+' mm，厚 '+(b.t*1000).toFixed(2)+' mm。报告全长质量 '+b.totalG+' g，代理密度 '+rho+' kg/m³。初始 E '+(E/1e9).toFixed(2)+' GPa，等效 E '+(effective/1e9).toFixed(3)+' GPa。','',
   '| 悬长 mm | 分组 | 观测 Hz | 标注 ±Hz | 代理 Hz | 拟合后 Hz | 相对误差 % | P05 – P95 Hz |','|---:|---|---:|---:|---:|---:|---:|---:|',
   ...rows.map(x=>'| '+[Math.round(x.L*1000),x.fit?'拟合':'留出',x.f,x.quoted,x.raw.toFixed(4),x.value.toFixed(4),(100*x.error).toFixed(3),x.fit?'—':x.p05.toFixed(4)+' – '+x.p95.toFixed(4)].join(' | ')+' |'),
   '','| 留出组 | MAE Hz | RMSE Hz | 最大误差 Hz | MAPE % |','|---|---:|---:|---:|---:|',
   ...[raw,fitted].map((s,i)=>'| '+(i?'标定':'代理')+' | '+[s.mae,s.rmse,s.max,s.mape].map(n=>n.toFixed(5)).join(' | ')+' |'))
  return {proxy:b.proxy,E,rho,effective,rows,raw,fitted}
 })
 mkdirSync('reports',{recursive:true});writeFileSync('reports/beam-measurements.md',report.join('\n')+'\n')
 return results
}
