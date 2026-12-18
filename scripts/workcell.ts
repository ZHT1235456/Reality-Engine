import {writeFileSync} from 'node:fs'
import {conditions} from '../src/experiments/conditions.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {workcell} from '../src/experiments/workcell.ts'
import {norm,sub,type V} from '../src/math/linear.ts'
const def=workcell()
const trials=conditions.workcell
function run(title:string,p:Values,seconds=2,planes=true,coupled=true){
 const l=new Lab(def,p)
 l.w.options.sweepPlanes=planes;l.w.options.coupledImpact=coupled
 const start=performance.now(),n=seconds*240,steps=Number(l.rig.substeps)
 let depth=0,defect=0,sat=0,settle=0,energyGrow=0,splits=0,peak=0,min=Infinity,contactTime=-1,budget=0
 const energy=l.w.diagnostics().total
 const curve:number[][]=[]
 for(let i=0;i<n;i++){
  l.step()
  const a=l.read()
  depth=Math.max(depth,a.depth);defect=Math.max(defect,a.defect)
  if(a.effortPct>=99.99)sat++
  peak=Math.max(peak,a.effortPct)
  if(a.gap>1)settle=(i+1)/240
  min=Math.min(min,a.gap)
  splits+=l.w.stats.splits
  energyGrow=Math.max(energyGrow,a.total-energy-a.servoWork)
  if(contactTime<0&&l.w.events.length)contactTime=l.w.events[0].time
  budget+=l.w.events.length
  if(i%6===5)curve.push([l.w.time,a.tipX,a.tipY,a.tipZ,a.gap,a.effortPct,a.defect,a.depth,a.servoWork])
 }
 const ms=(performance.now()-start)/n,a=l.read()
 const end=[a.tipX,a.tipY,a.tipZ] as V
 const r={title,p,seconds,steps,planes,coupled,depth,defect,peak,work:a.servoWork,sat:sat/n,min,gap:a.gap,
  settle:settle>=seconds?-1:settle,energyGrow,splits,contactTime,budget,ms,end,curve}
 console.log(title,steps,+planes,+coupled,depth.toFixed(4),defect.toFixed(4),a.gap.toFixed(4))
 return r
}
const results=trials.map(([title,p])=>run(title,p))
for(const i of [0,3,5,6]){
 const [name,p]=trials[i]
 if(i)for(const [a,b] of [[false,false],[false,true],[true,false]])results.push(run(name,p,2,a,b))
 for(const resolution of [2,4,6,12])results.push(run(name,{...p,resolution}))
}
for(const latency of [0,15,50,80,100])results.push(run('延迟 '+latency+' ms',{latency}))
for(const encoder of [0,5,10,20])results.push(run('编码倍率 '+encoder,{encoder}))
const report=new Lab(def).rig.engineering!.compiled.report
const summary=results.map(({curve,...r})=>{
 const ref=results.find(s=>s.title===r.title&&s.steps===12)
 return {...r,endDifference:ref?norm(sub(r.end,ref.end)):undefined}
})
const lines=['# 四轴测量臂 · 功能、冲量和时间步复核','','M-475 是本项目的设计假设，未进行实物测量。'+report.parts+' 件，'+report.contacts+' 个碰撞体，总设计质量 '+report.mass.toFixed(5)+' kg。Y 向上，目标坐标相对于装配设计原点，测量点为探球中心。只有固定基座且启用工具点跟踪时，目标距离才是跟踪误差。其他时候仅是几何距离。','',
 '每组 2 s，输出 240 Hz，子步数 n。S 为转动平面预测，J 为碰撞瞬间的关节约束。探测时记录投影前峰值，约束误差为输出时横向或全向锚点间距最大值。到达时间为最终保持在 1 mm 内之前最后一个超限采样时刻。饱和比例按每一输出步中任意一个子步达到出力上限计。Δr 是末端与同名 12 子步结果的空间距离。对冲击后的强非线性运动，该量不能当作真值误差。','',
 '| 工况 | n | S | J | 末距 mm | Δr mm | 末段进入 s | 最大穿透 mm | 锚距 mm | 饱和 % | 驱动净功 J | CPU ms/步 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for(const r of summary)lines.push('| '+[r.title,r.steps,+r.planes,+r.coupled,r.gap.toFixed(4),r.endDifference?.toFixed(4)??'—',r.settle<0?'—':r.settle.toFixed(4),r.depth.toFixed(5),r.defect.toFixed(5),(100*r.sat).toFixed(1),r.work.toFixed(4),r.ms.toFixed(2)].join(' | ')+' |')
lines.push('','平面预测以本步世界角速度恒定为假设，实际转动仍由六自由度刚体和关节重新求解。连续碰撞时刻由窄相位再次确认。投影、有限次约束迭代、低速支撑及小步长跨限位都会影响结果，尤其在低出力压地时。驱动功按求解后力矩与相对角增量或推力与位移增量累加。未计电机电损和驱动链效率。')
writeFileSync('reports/workcell.md',lines.join('\n')+'\n')
writeFileSync('reports/workcell.json',JSON.stringify({node:process.version,report,summary,series:results.map(r=>r.curve),columns:['s','x_mm','y_mm','z_mm','distance_mm','peak_percent','constraint_mm','depth_mm','work_J']})+'\n')
