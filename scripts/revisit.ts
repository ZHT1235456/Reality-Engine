import {readFileSync,writeFileSync} from 'node:fs'
import {fieldRun} from '../tests/operations.ts'
import {plans} from '../src/missions/plans.ts'
import {experiment,results,passed} from '../tests/harness.ts'
import type {workRecord} from '../src/missions/record.ts'
const base='reports/missions/sandLine-'
const plan=plans.find(p=>p.id==='sandLine')!
if(!process.argv.includes('--analyze'))fieldRun(plan,{rounds:2,retrace:1},'-revisit')
function analyze(suffix:string){
 const read=(ext:string)=>readFileSync(base+suffix+ext,'utf8')
 const receipt:ReturnType<typeof workRecord>=JSON.parse(read('.result.json')).receipt
 if(receipt.completed!==10||receipt.tours.length!==2)throw Error('缺失完整双程记录')
 const [header,...raw]=read('.csv').trim().split(/\r?\n/)
 const keys=header.split(',')
 const rows=raw.map(row=>{
  const cells=row.split(',')
  const get=(k:string)=>Number(cells[keys.indexOf(k)])
  return {t:get('opElapsed'),x:get('x'),z:get('z'),at:get('opIndex'),n:get('opSamples')}
 })
 const point=(i:number)=>{
  const s=receipt.steps[i]
  const row=rows.findLast(r=>r.at===i&&r.t<=s.time!&&r.n>=1)
  if(!row||s.time!-row.t>.101)throw Error('缺失测站记录 '+i)
  return {navX:s.x!,navZ:s.z!,x:row.x,z:row.z,t:row.t,sink:s.mean!,age:s.time!-row.t}
 }
 const pairs=[0,1,2,3].map(i=>{
  const a=point(i),b=point(8-i)
  return {station:i+1,first:a,second:b,offset_m:Math.hypot(a.x-b.x,a.z-b.z),
   navOffset_m:Math.hypot(a.navX-b.navX,a.navZ-b.navZ),delta_mm:b.sink-a.sink}
 })
 const average_m=pairs.reduce((sum,p)=>sum+p.offset_m,0)/pairs.length
 const rms_m=Math.sqrt(pairs.reduce((sum,p)=>sum+p.offset_m**2,0)/pairs.length)
 const max_m=Math.max(...pairs.map(p=>p.offset_m))
 return {pairs,average_m,rms_m,max_m}
}
const nominal=analyze('double'),memory=analyze('revisit')
experiment(10,'R-620 · 首轮定位回访，独立核对车体质心',check=>{
 check('每站的两次实算质心最大间距',memory.max_m,.10,'m')
 check('相对基准的均方根比',memory.rms_m/nominal.rms_m,.4)
 check('首轮样本均值变化',Math.max(...nominal.pairs.map((p,i)=>Math.abs(p.first.sink-memory.pairs[i].first.sink))),1e-8,'mm')
 return {nominal,memory}
})
const valid=results.every(passed),mm=(m:number)=>(m*1000).toFixed(1)
const md=['# R-620 · 四站回访','',
 '相同种子和初始状态下改变返程定位方式。两次实验均以 10 Hz 记录，使用作业验收前最后一帧的车体质心计算水平间距。控制器只读取带噪导航量。','',
 '| 测站 | 基准间距 mm | 记忆停车点间距 mm | 首次沉陷 mm | 回测沉陷 mm |','|---|---:|---:|---:|---:|',
 ...memory.pairs.map((p,i)=>'| 0'+p.station+' | '+mm(nominal.pairs[i].offset_m)+' | '+mm(p.offset_m)+' | '+p.first.sink.toFixed(2)+' | '+p.second.sink.toFixed(2)+' |'),
 '', '四站均方根间距从 '+mm(nominal.rms_m)+' mm 变为 '+mm(memory.rms_m)+' mm。最大回访间距为 '+mm(memory.max_m)+' mm。'+(valid?'通过':'未通过')+'本组工程阈值。','',
 '倒车时沿用首轮停车的导航估计，给低速制动预留 0.13 m 捕获距离。停车位仍有偏差。质心接近也不能保证轮迹完全重合，沉陷差不能单独用来识别土壤参数。','',
 '[原测线](sandLine-double.json) · [记忆停车点](sandLine-revisit.json) · [计算明细](revisit.json)','']
writeFileSync('reports/missions/revisit.md',md.join('\n'))
writeFileSync('reports/missions/revisit.json',JSON.stringify({valid,nominal,memory,tests:results},null,2)+'\n')
console.log(md.at(-6))
if(!valid)process.exitCode=1
