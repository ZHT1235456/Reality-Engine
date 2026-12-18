/** Compare the same initialized water column for a full physical run.
 * Adjacent runs use opposite orders. Every solver occupies each slot twice.
 * The hashing, byte comparisons and JSON serialization are outside timers. */
import {createHash} from 'node:crypto'
import {cpus,platform,release} from 'node:os'
import {writeFileSync} from 'node:fs'
import {ok,strictEqual,deepStrictEqual} from 'node:assert/strict'
import {distribution} from '../src/diagnostics/frames.ts'
import {tank} from '../src/experiments/tank.ts'
import {Liquid,freshwater} from '../src/fluid/liquid.ts'
import {digest} from '../src/native/particle-image.ts'
import type {V} from '../src/math/linear.ts'

const device={node:process.version,v8:process.versions.v8,platform:platform(),release:release(),cpu:cpus()[0].model,threads:cpus().length}
const p=Object.fromEntries(tank.inputs.map(i=>[i.key,i.initial]))
const n=p.n,lo:V=[-.75,.06,-.15],cells:V=[5*n,3*n,n],region={lo,dx:.3/n,cells},g:V=[0,-p.g,0]
const spec={...freshwater,nu:p.nu*1e-6,rho:p.rho,sigma:p.sigma*.001,spacing:p.spacing*.01}
ok(p.kernel===1&&p.method===0&&p.shake===0&&p.seed===0)
const methods=['ts','full','pruned'] as const
type Method=typeof methods[number]
const ticks=tank.hz*tank.duration
function start(method:Method){
 const t=performance.now()
 const s=new Liquid(region,{...spec,backend:method==='ts'?'ts':'simd'},(x,y)=>y<lo[1]+.6&&x<lo[0]+.3)
 if(s.kernel)s.kernel.prune=method==='pruned'
 return {s,init:performance.now()-t}
}
function outputs(s:Liquid){
 return [s.x,s.v,s.G,s.pressure,s.advect,s.speed,s.curl,s.grid.kind,s.grid.pressure,s.grid.phi,...s.grid.v,...s.weights,...s.old]
}
const blank={count:0,bytes:0}
const hash=createHash('sha256')
const warmup=methods.map(method=>{
 const {s,init}=start(method),t=performance.now()
 for(let k=0;k<ticks;k++)s.advance(1/tank.hz,g)
 return {method,init,solve:performance.now()-t}
})
const orders=[[0,1,2],[2,1,0],[1,2,0],[0,2,1],[2,0,1],[1,0,2]]
const runs=orders.map((order,r)=>{
 const solvers=methods.map(start),times=methods.map(()=>[] as number[])
 for(let k=0;k<ticks;k++){
  for(const i of order){
   const t=performance.now()
   solvers[i].s.advance(1/tank.hz,g)
   times[i].push(performance.now()-t)
  }
  const arrays=solvers.map(({s})=>outputs(s))
  for(let j=0;j<arrays[0].length;j++){
   const [a,b,c]=arrays.map(fields=>{const x=fields[j];return Buffer.from(x.buffer,x.byteOffset,x.byteLength)})
   if(!a.equals(b)||!a.equals(c))throw Error('Array divergence at '+[r,k,j].join('/'))
   blank.bytes+=2*a.byteLength
   if(!r)hash.update(a)
  }
  blank.count+=2
 }
 const end=solvers.map(({s})=>({particles:s.count,steps:s.steps,contacts:s.hits,exchanges:s.remap!.count,failed:s.failed,
  wallLoss:s.wallLoss,pressureWork:s.pressureWork,viscousLoss:s.viscousLoss,resampling:s.remap!.loss,
  state:s.state(g),residual:s.maxResidual,maxDivergence:s.maxDivergence}))
 for(const state of end){deepStrictEqual(state,end[0]);strictEqual(state.failed,0)}
 const items=methods.map((method,i)=>{
  const {s,init}=solvers[i]
  const ms=times[i],summary=distribution(ms)!
  return {method,init,summary,ms,rtf:1000/(tank.hz*summary.mean),checks:s.kernel?.checks,skips:s.kernel?.skips,wasmBytes:s.kernel?.wasm.memory.buffer.byteLength}
 })
 return {order:order.map(i=>methods[i]),end:end[0],items}
})
const summary=methods.map((method,i)=>{
 const items=runs.map(r=>r.items[i])
 const mean=distribution(items.map(it=>it.summary.mean))!
 const all=distribution(items.flatMap(it=>it.ms))!
 const relative=distribution(items.map((it,k)=>runs[k].items[0].summary.mean/it.summary.mean))!
 return {method,mean,all,relative,speedup:runs.reduce((a,r)=>a+r.items[0].summary.mean,0)/(mean.mean*items.length),
  rtf:1000/(tank.hz*all.mean),init:distribution(items.map(it=>it.init))!}
})
const {items,end}=runs[0]
for(const r of runs)deepStrictEqual(r.end,end)
const report={device,digest,spec,region,g,ticks,dt:1/tank.hz,comparisons:blank,hash:hash.digest('hex'),warmup,summary,runs}
writeFileSync('reports/particles.json',JSON.stringify(report,null,2)+'\n')
const f=(x:number)=>x.toFixed(3)
const pct=100*(1-items[2].checks!/items[1].checks!)
const doc=['# 水柱坍塌 · 粒网内核完整时程','',
 device.cpu+'，'+device.threads+' 逻辑处理器，'+device.platform+' '+device.release+'，Node '+device.node+'，V8 '+device.v8+'。命令 `node scripts/particles.ts`。[每步耗时与物理终态](particles.json)。','',
 'APIC，'+cells.join(' × ')+' 格，'+end.particles+' 个粒子，'+ticks+' 次 60 Hz 推进，'+end.steps+' 个 CFL 子步。每种方法先完整预热一次，随后六轮均从相同初态重建三套独立状态。每步按该轮的固定排列交替调用，六轮遍历全部排列，减少负载变化与执行顺序的影响。计时只覆盖 Liquid.advance，包括 TS 网格投影、边界和自适应步进，不计创建、状态比较、Worker、场快照和绘制。','',
 '| 内核 | 初始化 ms | 步均 ms | 中位 ms | P95 ms | P99 ms | 六轮步均范围 ms | RTF | 总时间比 TS/本项 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...summary.map(s=>'| '+[s.method,f(s.init.mean),f(s.all.mean),f(s.all.median),f(s.all.p95),f(s.all.p99),f(s.mean.min)+' – '+f(s.mean.max),f(s.rtf),f(s.speedup)].join(' | ')+' |'),'',
 'ts 为原 TypeScript，full 为 Rust/WASM SIMD，pruned 在相同 WASM 上启用保守包围盒跳过。四舍五入只用于显示。分位数取最近秩。系统负载、JIT 和垃圾回收未隔离。此处 RTF 只表示 CPU 求解吞吐量。','',
 '| 轮次顺序 | TS 步均 ms | full 步均 ms | pruned 步均 ms | TS/pruned |',
 '|---|---:|---:|---:|---:|',
 ...runs.map(r=>'| '+[r.order.join(' → '),...r.items.map(it=>f(it.summary.mean)),f(r.items[0].summary.mean/r.items[2].summary.mean)].join(' | ')+' |'),'',
 '一次两秒实验中，重采样候选点对距离检查由 '+items[1].checks+' 降至 '+items[2].checks+'，减少 '+pct.toFixed(2)+'%。累计修正 '+end.exchanges+' 对，壁面响应 '+end.contacts+' 次，压力超容差 '+end.failed+' 次。每份 WASM 实例线性内存 '+items[2].wasmBytes+' 字节，另有脚本数组与运行时开销。','',
 '六轮共 '+blank.count+' 次与 TS 的逐帧对照，检验 '+blank.bytes+' 字节，包含标记点位置、速度、梯度、压力、平流速度、速率、涡量以及网格标识、压力、界面函数、面速度、权重和旧场。输出逐位相同，终态能量与诊断也相同。这只验证本离散算法在本机的实现一致性。','',
 '内核 SHA-256 为 `'+digest+'`。首轮基准状态序列原生字节 SHA-256 为 `'+report.hash+'`。']
writeFileSync('reports/particles.md',doc.join('\n')+'\n')
console.log(doc.slice(6,11).join('\n'),end.steps,end.exchanges,blank)
