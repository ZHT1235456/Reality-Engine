import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {clearance} from '../src/experiments/clearance.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {flangeInfo} from '../src/models/flange.ts'
import {norm,unit,dot,clamp,sub,plus,zero,type V} from '../src/math/linear.ts'

const source=createHash('sha256').update(readFileSync('public/models/F-116.step')).digest('hex')
if(!flangeInfo.every(m=>m.source===source))throw Error('STEP 已更新，请先运行 node scripts/flange.ts')
function stats(a:number[]){
 if(!a.length||!a.every(Number.isFinite))throw Error('缺少有效观测')
 const b=a.map(Math.abs).sort((x,y)=>x-y)
 return {n:a.length,mae:b.reduce((x,y)=>x+y,0)/a.length,rmse:Math.sqrt(a.reduce((x,y)=>x+y*y,0)/a.length),
  p95:b[Math.ceil(b.length*.95)-1],max:b.at(-1)!}
}
function rim(mesh:number,i:number){
 // Vertical motion away from the slot. Use nominal length dimensions,
 // independent of tessellation and the mesh collision implementation.
 const rho=[2.5,5,8,10][i%4]*1e-3,q=[.2,.47,.75,.91,.97][Math.floor(i/4)%5]
 const az=Math.PI*(.5+((i+.5)*.6180339887498949%1))
 const dist=.013-rho*q,ux=Math.cos(az),uz=Math.sin(az)
 const h=rho*Math.sqrt(1-q*q),s=.028+rho-h,e=.56,g=9.81
 const referenceT=Math.sqrt(2*s/g),normal:V=[-ux*q,h/rho,-uz*q]
 const p={offsetX:1e3*dist*ux,offsetZ:1e3*dist*uz,radius:rho*1000,mesh,g,e,mu:0}
 const l=new Lab(clearance,p)
 while(l.w.time<.13&&!l.w.events.length)l.step()
 const first=l.w.events[0]
 if(!first||first.tagA!=='法兰')throw Error('没有检测到孔缘 '+mesh+' '+i)
 const set=l.w.events.filter(a=>Math.abs(a.time-first.time)<1e-10)
 let j=zero()
 for(const a of set)j=plus(j,a.n,a.jn)
 const n=unit(j),mass=l.w.get('probe').mass
 const prediction=(1+e)*mass*g*referenceT*normal[1],referenceJ=plus(zero(),normal,prediction)
 // Distinguish restitution error on the polygon from curvature error.
 const newton=Math.max(...set.map(a=>Math.abs(a.after+e*a.before)/Math.abs(a.before)))
 return {i,p,az,q,referenceT,normal,referenceJ,mass,time:first.time,n,j,newton,contacts:set.length,
  us:1e6*(first.time-referenceT),degrees:Math.acos(clamp(dot(n,normal),-1,1))*180/Math.PI,
  scalarPercent:100*(norm(j)/prediction-1),vectorPercent:100*norm(sub(j,referenceJ))/prediction}
}
const samples=flangeInfo.flatMap((_,k)=>Array.from({length:120},(_,i)=>rim(k,i)))
const errors=flangeInfo.map((m,k)=>{
 const a=samples.filter(x=>x.p.mesh===k)
 const table={...m,us:stats(a.map(x=>x.us)),degrees:stats(a.map(x=>x.degrees)),
  scalarPercent:stats(a.map(x=>x.scalarPercent)),vectorPercent:stats(a.map(x=>x.vectorPercent)),newton:stats(a.map(x=>x.newton))}
 console.log('弦偏差',m.um,'μm',table.us.rmse,table.degrees.rmse,table.vectorPercent.rmse,table.newton.max)
 return table
})
function stress(label:string,p:Values,hz:number,duration:number){
 const start=performance.now(),l=new Lab(clearance,p,hz)
 const e0=l.w.diagnostics().total
 let peak=0,gain=0,deviation=0,error=''
 try{
  for(let j=0;j<Math.round(duration*hz);j++){
   l.step()
   peak=Math.max(peak,l.w.stats.splits)
   deviation=Math.max(deviation,l.w.stats.maxDepth*1e6)
   gain=Math.max(gain,l.w.diagnostics().total/e0-1)
  }
 }catch(e){error=String(e)}
 const {loss,first,impacts,height,splits,points,speed}=l.read()
 return {label,p,hz,duration,time:l.w.time,height,speed,peak,first,impacts,points,deviation,gain,splits,loss,ms:performance.now()-start,error}
}
const seed=124856
let state=seed
const rand=()=>(state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32
const presets=clearance.rates!.flatMap(hz=>conditions.clearance.map(([label,p])=>stress(label,p,hz,.65)))
const oblique=Array.from({length:250},(_,j)=>{
 const hz=[120,240,480,960][j%4],angle=rand()*Math.PI*2,d=rand()*58
 return stress('O'+j,{offsetX:Math.cos(angle)*d,offsetZ:Math.sin(angle)*d,radius:rand()*14+.5,gap:1+rand()*30,
  side:rand()*5-2.5,speed:rand()**4*250,spin:(rand()-.5)*400,mesh:j%3,e:rand(),mu:rand()},hz,.25)
})
const runs=[...presets,...oblique]
const errorsInRuns=runs.filter(r=>r.error||Math.abs(r.time-r.duration)>1e-8)
const fmt=(x:number)=>Number(x.toPrecision(5)).toString()
const lines=['# F-116 测量球 · 接触与网格收敛','','复算命令为 `node scripts/clearance.ts`。文件指纹、逐例参数和结果见 [JSON](clearance.json)。','',
 '## 独立圆孔几何解','',
 '取 13 mm 半径的理想圆孔，避开键槽，从静止下落，球底净高 28 mm，g = 9.81 m/s²，无摩擦，恢复系数 0.56。对球心至最近孔壁的水平距离 d 与测球半径 r，首碰时球心高出端面 h = √(r² − d²)，法向以 d/r 向心、h/r 向上。自由落体求时刻 t，理想冲量为 (1 + e) m g t h/r。三档各 120 个相同构型，4 种半径 2.5、5、8、10 mm，d/r 取 0.20、0.47、0.75、0.91、0.97。方位用黄金比例确定性序列覆盖远离槽口的半圆。积分输出 480 Hz，碰撞发生在分步内部。','',
 '| 请求弦偏差 μm | 面数 | 时刻 MAE μs | 时刻 RMSE μs | 时刻最大 μs | 法向角 RMSE ° | 法向角最大 ° | 冲量模长 RMSE % | 冲量向量 RMSE % | 最大局部恢复系数差 |',
 '|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for(const e of errors)lines.push('| '+[e.um,e.m,e.us.mae,e.us.rmse,e.us.max,e.degrees.rmse,e.degrees.max,e.scalarPercent.rmse,e.vectorPercent.rmse,e.newton.max].map(fmt).join(' | ')+' |')
lines.push('','请求弦偏差是 STEP 离散器输入，不能代替实测几何误差。向量误差按理想冲量模长归一化，法向角对比合冲量方向。恢复系数差按各激活接触点求。即使局部冲量满足牛顿恢复关系，也可能因离散法向变化而偏离光滑零件。','','## 回归与极端工况','',
 '10 套预设以 120 至 3840 Hz 输出各 0.65 s。另设 O0 至 O249，持续 0.25 s，模拟脉冲与擦碰。固定 32 位 LCG 初态 '+seed+'。半径 0.5 至 14.5 mm，重力 9.81 m/s²，下落速率 250u⁴ m/s，u 为 [0,1) 伪随机数，水平速度在 ±2.5 m/s 内，自转在 ±200 rad/s 内，摩擦和恢复系数各在 [0,1) 内。记录所有接触投影前的最大穿透，含地面及支座。能量增长只统计总机械能相对初态的正向超出量。','',
 '| 类别 | 次数 | 失败数 | 峰值穿透 P95 μm | 穿透最大 μm | 最大相对能量增长 | 单步最大分步数 | 平均墙时 ms/例 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|')
for(const rows of [presets,oblique]){
 const dep=stats(rows.map(r=>r.deviation))
 lines.push('| '+[rows===presets?'预设':'斜入射',rows.length,rows.filter(r=>errorsInRuns.includes(r)).length,fmt(dep.p95),fmt(dep.max),
  fmt(stats(rows.map(r=>r.gain)).max),stats(rows.map(r=>r.peak)).max,fmt(stats(rows.map(r=>r.ms)).mae)].join(' | ')+' |')
}
lines.push('','### 时间分辨率与几何敏感性','',
 '| 过盈碰撞 Hz | 首碰 ms | 峰值穿透 μm | 法兰冲击时刻数 | 末高 mm | 末速 m/s |',
 '|---:|---:|---:|---:|---:|---:|')
for(const r of presets.filter(x=>x.label==='过盈碰撞'))lines.push('| '+[r.hz,r.first,r.deviation,r.impacts,r.height,r.speed].map(fmt).join(' | ')+' |')
const worst=oblique.toSorted((a,b)=>b.peak-a.peak)[0]
lines.push('','单步最密集的斜入射工况为 '+worst.label+'，累计 '+worst.splits+' 次分步。细小径向余量内的快速滚滑会依次碰到多条棱，产生强烈的离散几何依赖。低频持续支撑的投影误差可能不单调。未对高速冲击引起的形变、发热、塑性或破坏建模。这些工况只检查刚体几何、接触数值稳定性和成本，未进行硬件实测校准。')
for(const r of errorsInRuns)lines.push('',r.label+' · '+r.hz+' Hz · '+r.error)
writeFileSync('reports/clearance.md',lines.join('\n')+'\n')
writeFileSync('reports/clearance.json',JSON.stringify({node:process.version,source,seed,errors,samples,presets,oblique})+'\n')
console.log(runs.length,'工况，未完成',errorsInRuns.length)
if(errorsInRuns.length||errors.at(-1)!.vectorPercent.rmse>=errors[0].vectorPercent.rmse)process.exitCode=1
