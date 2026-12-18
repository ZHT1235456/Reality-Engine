import {writeFileSync} from 'node:fs'
import {cpus,totalmem,release} from 'node:os'
import {Lab} from '../src/experiments/lab.ts'
import {workcell} from '../src/experiments/workcell.ts'
import {World} from '../src/dynamics/world.ts'
import {firstTOI} from '../src/collision/ccd.ts'
import {sweptCandidates} from '../src/collision/swept-pairs.ts'
import {sphere,plane} from '../src/geometry/shapes.ts'
import {type V} from '../src/math/linear.ts'

const info={utc:new Date().toISOString(),host:process.platform+' '+release(),node:process.version,arch:process.arch,cpu:cpus()[0].model,cores:cpus().length,ram:totalmem()/2**30}
function dist(samples:number[]){
 const a=samples.toSorted((a,b)=>a-b)
 const q=(p:number)=>a[Math.round((a.length-1)*p)]
 return {mean:a.reduce((s,x)=>s+x)/a.length,median:.5*(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)]),p95:q(.95),peak:q(1)}
}
const arm=workcell()
function simulate(fast:boolean,steps=480){
 const l=new Lab(arm)
 l.w.options.fastJoints=fast
 const dt:number[]=[]
 const cpu=process.cpuUsage()
 for(let k=0;k<steps;k++){
  const begin=performance.now()
  l.step()
  dt.push(performance.now()-begin)
 }
 const used=process.cpuUsage(cpu)
 const stats=dist(dt)
 return {fast,iterations:l.w.options.iterations,steps,dt:l.dt,substeps:l.rig.substeps,stats,rtf:l.dt*1000/stats.mean,cpuMs:(used.user+used.system)/1000,
  rssMiB:process.memoryUsage().rss/2**20,gap:l.read().gap,servoWork:l.read().servoWork,dtMs:dt}
}
const runs:ReturnType<typeof simulate>[]=[]
for(const fast of [false,true,true,false])simulate(fast,100)
for(const fast of [false,true,true,false,true,false,false,true]){
 const row=simulate(fast)
 runs.push(row)
 console.log('机械臂',fast,row.stats.mean.toFixed(3),row.gap)
}
function aggregate(fast:boolean){
 const selected=runs.filter(a=>a.fast===fast)
 const mean=dist(selected.map(r=>r.stats.mean)).median
 return {mean,rtf:1000*selected[0].dt/mean,pooled:dist(selected.flatMap(x=>x.dtMs))}
}
const fast=aggregate(true),slow=aggregate(false)
const broad=[]
const lines=['# 刚体求解 · 固定配置的交替计时','',info.utc+'，'+info.host+'，'+info.arch+'，Node '+info.node+'，'+info.cpu+'，'+info.cores+' 逻辑处理器，'+info.ram.toFixed(1)+' GiB。','',
 '## M-475','',
 '命令为 `node scripts/throughput.ts`。同一进程，单线程，未运行自建的其他基准。先做 ABBA 四次预热，各 100 步。随后 ABBA BAAB 各跑四次默认实验，每次重建初态。480 个输出步，240 Hz，3 子步，40 轮顺序投影迭代。A 是逐行实现，B 复用每个刚体的三个局部状态向量。两组使用相同的四元数运算、碰撞筛选和控制器。计时范围为 Lab.step，不含导出、窗口和渲染。CPU 时间为进程累计，RSS 为当轮结束时的进程工作集。','',
 '| 顺序 | 迭代 | 均值 ms | P95 ms | 最大 ms | RTF | CPU ms | RSS MiB | 末距 mm | 驱动功 J |',
 '|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|']
const f=(x:number)=>x.toFixed(4)
for(const [i,r] of runs.entries())lines.push('| '+[i+1,r.fast?'B':'A',f(r.stats.mean),f(r.stats.p95),f(r.stats.peak),f(r.rtf),r.cpuMs.toFixed(2),r.rssMiB.toFixed(1),r.gap.toFixed(8),r.servoWork.toFixed(8)].join(' | ')+' |')
lines.push('','每组四轮均值的中位数分别为 '+f(slow.mean)+' 与 '+f(fast.mean)+' ms/步。B 相对 A 的墙时加速为 '+f(slow.mean/fast.mean)+' 倍，RTF 为 '+f(fast.rtf)+'。各组汇集后 P95 分别为 '+f(slow.pooled.p95)+' 与 '+f(fast.pooled.p95)+' ms。单次墙时仍受电源状态和其他进程影响。','',
 '## 大量稀疏碰撞体','',
 '测试首碰检测本身，以 0.18 m 间距放置半径 0.022 m 的球，沿规则格点分层。对首对球施加相向初速度，保留少数其他交叉运动。统一 1/120 s 扫掠窗口，加入固定地面。预先生成代理，分别用穷举和排序筛选计算最早时间。各方法先预热两次，再交替计时 12 次。结果只对应这里的稀疏分布，不外推密集堆叠。','',
 '| 球数 | 全对数 | 保留 | 首碰 ms | 穷举中位 ms | 排序中位 ms | 加速 |',
 '|---:|---:|---:|---:|---:|---:|---:|')
for(const n of [32,64,128,256,512,1024]){
 const w=new World(),acc=new Map(),h=1/120
 for(let i=0;i<n;i++){
  const p:V=[(i%16)*.18, .12+.18*Math.floor(i/256), .18*Math.floor(i/16%16)]
  const v:V=[i<2?i?-12:12:i%53?0:22,0,.3]
  acc.set(w.add({id:'b'+i,mass:1,shape:sphere(.022),p,v}),w.options.gravity)
 }
 w.add({id:'floor',shape:plane(),mass:0})
 const all=w.broad.proxies(w.bodies)
 const keys=sweptCandidates(all,acc,h)!
 const prune:number[]=[],brute:number[]=[]
 let first=0
 for(let r=0;r<14;r++)for(const flag of [r%2===0,r%2!==0]){
  const start=performance.now()
  const t=firstTOI(all,acc,h,w.disabled,.0004,.06,false,undefined,true,undefined,flag)
  const ms=performance.now()-start
  if(!first)first=t
  if(t!==first||first>=h)throw Error('首碰时刻出现差异')
  if(r>=2)(flag?prune:brute).push(ms)
 }
 const a=dist(brute).median,b=dist(prune).median
 const row={n,candidates:keys.length,total:n*(n+1)/2,first,prune,brute,ratio:a/b}
 console.log(n,row.candidates,f(a),f(b))
 broad.push(row)
 lines.push('| '+[n,row.total,row.candidates,f(first*1000),f(a),f(b),f(a/b)].join(' | ')+' |')
}
writeFileSync('reports/throughput.md',lines.join('\n')+'\n')
writeFileSync('reports/throughput.json',JSON.stringify({info,runs,fast,slow,broad})+'\n')
if(new Set(runs.map(r=>r.gap)).size!==1||new Set(runs.map(r=>r.servoWork)).size!==1)process.exitCode=1
