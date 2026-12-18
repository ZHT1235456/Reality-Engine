import {Lab,type Recipe} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {sectionSources} from '../src/experiments/cross-section.ts'
import {fromWater} from '../src/tracing/vessel.ts'
import {indices} from '../src/tracing/interface.ts'
import {type WaterSnapshot} from '../src/geometry/water-section.ts'
import {beamRays,beamCount,beamLimit,ends,compareBeams,referenceRays,longPaths,unpack,type BeamResult} from '../src/diagnostics/glass.ts'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {deflateRawSync,inflateRawSync} from 'node:zlib'
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import type {Audit,Batch} from '../src/tracing/optical-worker.ts'

type OptRecord={recipe:Recipe;model:WaterSnapshot['id'];name:string;limit:number;old:boolean;sceneHash:string;recipeRays:string;batch:Stored;extension?:Stored&{ids:number[];limit:number}}
type Stored={gpu:Batch['gpu'];cpuMs:number;sha256:string;deflate:string}
const sha=(view:Float32Array|Buffer)=>createHash('sha256').update(view).digest('hex')
const packed=(v:BeamResult[])=>{
 const p=new Float32Array(v.length*16),u=new Uint32Array(p.buffer)
 for(const [i,a] of v.entries()){
  p.set([...a.lengths,ends.indexOf(a.end),...a.point,a.count+4096*a.entrance,...a.direction,a.critical,...a.power],16*i)
  u[16*i+15]=a.code
 }
 assert.deepEqual(unpack(p,[0,0,0]),v)
 return p
}
function store(b:Batch):Stored{
 const raw=packed(b.b)
 return {gpu:b.gpu,cpuMs:b.cpuMs,sha256:sha(raw),deflate:deflateRawSync(raw).toString('base64')}
}
function samples(b:Stored){
 const bytes=inflateRawSync(Buffer.from(b.deflate,'base64'))
 assert.equal(sha(bytes),b.sha256)
 return unpack(new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4),[0,0,0])
}

// Reconstruct the old diagonal from the topology, without keeping that
// triangulation in the solver, renderer, exports or interactive UI.
export function fixedSplit(s:WaterSnapshot):WaterSnapshot{
 if(s.id!=='fit'&&s.id!=='raw')return s
 const t=s.triangles.slice()
 for(let i=0;i<t.length;i+=6){
  if(!s.plane[i/3])continue
  const a=t[i],b=t[i+1],c=t[i+2],d=t[i+5]
  if(d>a)t.set([d,a,b,d,b,c],i)
 }
 return {...s,triangles:t}
}

export function experiment(r:Pick<OptRecord,'model'|'recipe'|'old'>){
 const {recipe}=r
 const l=Lab.restore(getExperiment(recipe.scene),recipe),display=l.rig.grid!.liquid!
 let s=sectionSources({recipe,display,sample:l.frame().field!}).find(q=>q.id===r.model)!
 if(r.old)s=fixedSplit(s)
 const scene=fromWater(s),opt=indices(display)
 const hash=createHash('sha256').update(scene.nodes).update(scene.vertices).update(scene.faces).update(scene.instances).digest('hex')
 return {s,scene,opt,display,hash}
}
function audit(r:OptRecord,original?:Audit){
 const {scene,hash,opt,display}=experiment(r)
 const rays=beamRays(display)
 if(original){
  // Browser and Node must reconstruct the same rays without substituting
  // archived positions or the GPU's intersection results.
  assert.deepEqual(Array.from(rays),original.rays)
  r.sceneHash=hash;r.recipeRays=sha(rays)
 }
 assert.equal(hash,r.sceneHash)
 assert.equal(sha(rays),r.recipeRays)
 function verify(batch:Stored,input:Float32Array,limit:number,src?:Batch){
  const ref=referenceRays(scene,input,opt,limit).data
  if(src){
   const d=compareBeams(ref,src.a,1e-12).summary
   assert.equal(d.changed,0,r.name+' CPU path divergence')
   assert.ok(d.water.max<1e-12&&d.position.max<1e-12&&d.matchedPower.max<1e-12)
  }
  const gpu=samples(batch)
  const {summary:v,rows}=compareBeams(ref,gpu,scene.span*1e-4)
  if(src)assert.equal(v.over,src.summary.over,r.name)
  return {ref,gpu,v,rows:rows.filter(t=>t.over).map(t=>({...t,cpu:ref[t.i],gpu:gpu[t.i]}))}
 }
 const base=verify(r.batch,rays,r.limit,original)
 const {ids,data}=longPaths(base.ref,base.gpu,rays)
 const summary=base.v
 const cpu=base.ref.slice(),gpu=base.gpu.slice()
 assert.equal(summary.total,beamCount)
 if(r.old){
  // The historical captures intentionally fail and must remain visible.
  assert.ok(summary.over>0)
 }else{
  assert.equal(summary.changed,0)
  assert.equal(summary.over,ids.length)
  assert.deepEqual(r.extension?.ids??[],ids)
 }
 let second
 if(r.extension){
  const x=r.extension
  assert.deepEqual(x.ids,ids)
  const run=verify(x,data,x.limit,original?.extended)
  second={ids,limit:x.limit,cpu:run.ref,gpu:run.gpu,summary:run.v}
  ids.forEach((id,k)=>{cpu[id]=run.ref[k];gpu[id]=run.gpu[k]})
 }
 const complete=compareBeams(cpu,gpu,scene.span*1e-4).summary
 if(!r.old)assert.equal(complete.over,0)
 const stats={name:r.name,scene:r.recipe.scene,step:r.recipe.tick,time:r.recipe.tick/r.recipe.hz,model:r.model,old:r.old,limit:r.limit,
  sceneHash:hash,cpuMs:r.batch.cpuMs,gpu:r.batch.gpu,shader2:r.extension?.gpu,stats:scene.stats,
  summary,flagged:base.rows,second,complete,longest:Math.max(...cpu.map(p=>p.count))}
 console.log(r.name,summary.total,summary.over,summary.changed,complete.over,complete.water.max*1000)
 return stats
}
const dst='data/glass-beams.json'
export function records():OptRecord[]{return JSON.parse(readFileSync(dst,'utf8'))}
function analyze(folder?:string){
 const rows=folder?[]:records(),out=[]
 if(folder){
  for(const f of readdirSync(folder).filter(f=>f.endsWith('.json')).sort()){
   const a=JSON.parse(readFileSync(folder+'/'+f,'utf8')) as Audit&Pick<OptRecord,'recipe'|'model'>
   const name=f.slice(0,-5)
   const r:OptRecord={name,old:/^v[12]-/.test(name),model:a.model,recipe:a.recipe,limit:name.startsWith('v1-')?64:beamLimit,
    sceneHash:'',recipeRays:'',batch:store(a)}
   const e=a.extended
   if(e)r.extension={...store(e),ids:e.ids,limit:e.limit}
   out.push(audit(r,a))
   rows.push(r)
  }
  assert.ok(rows.length>0)
  writeFileSync(dst,JSON.stringify(rows,null,2)+'\n')
 }else for(const row of rows)out.push(audit(row))
 writeFileSync('reports/glass.json',JSON.stringify(out,null,2)+'\n')
 return out
}
function report(out:ReturnType<typeof analyze>){
 const row=(...cols:(number|string)[])=>'| '+cols.join(' | ')+' |'
 const mm=(x:number)=>(x*1000).toFixed(6)
 const newRows=out.filter(x=>!x.old),all=newRows.reduce((n,r)=>n+r.summary.total,0)
 const long=newRows.flatMap(({name,second:b})=>b?b.cpu.map((cpu,j)=>{
  const gpu=b.gpu[j]
  return row(name,b.ids[j],cpu.count,gpu.count,cpu.critical,cpu.end,mm(cpu.lengths[1]),mm(cpu.lengths[2]),mm(b.summary.position.max))
 }):[])
 const md=['# 空气、玻璃与水的多界面光路校验','',
 '在实验室点「光路 → 显卡对照」得到浏览器记录。每种工况从五面按同一低差异序列发射 '+beamCount+' 条光线。只追踪主透射分支和全反射。功率扣除菲涅耳反射与穿水吸收，不叠加其它反射光。对照 CPU 上的双精度计算和 WebGPU 上的单精度计算，几何及入射数组均以 FP32 存储。','',
 '## 第一轮记录','',
 '同路判据包括终态、段数、首次穿板标签、全反射次数及按顺序混合的 32 位路径签名。签名可能碰撞。每条水内路程的绝对差限值为槽体最长边的万分之一。任一端截断、介质不一致、路径变更或超限均记异常。全样本最大值包含异常。','',
 '| 记录 | t / s | 结构 | 上限 | 段数或路径变化 | 截断 CPU / GPU | 错序 CPU / GPU | 水程最大差 mm | 限值 mm | 异常 |',
 '|---|---:|---|---:|---:|---:|---:|---:|---:|---:|',
 ...out.map(({name,time,model,limit,summary:r})=>row(name,time.toFixed(4),model,limit,r.changed,r.truncated.join(' / '),r.mismatch.join(' / '),mm(r.water.max),mm(r.tolerance),r.over)),'',
 '保留失败对照。v1 是旧的 64 段、边界命中和次生光线起点算法。v2-raw 已改进显卡求交，但还采用固定对角线，射线 405 在同一点撞到两张重叠贴壁面。两端会同时出错，单看数值差会漏掉这个问题。fluid-54-raw 为重新三角化后的同一帧。见 [面片检查](surface-fit.md) 与 [前壁投影](parallax.md)。','',
 '## 延长追踪','',
 '只有达到第一轮段数上限的入射光线才在两端独立从头重算，第二轮上限为 2,048 段，其余样本不做替换。序号起自零。','',
 '| 记录 | 序号 | CPU 段 | GPU 段 | 全反射 | 终态 | 水内 mm | 板内 mm | 同组终点最大差 mm |',
 '|---|---:|---:|---:|---:|---|---:|---:|---:|',...long,'',
 '## 合并后结果','',
 '本版 '+all.toLocaleString('en-US')+' 条光线，异常 '+newRows.reduce((n,r)=>n+r.complete.over,0)+' 条。水程分位数和均方根差覆盖本版全部样本，角度和剩余功率只在完整同路的光线间比较。这是数值对照，未对实物槽体标定。','',
 '| 记录 | 完整同路 | 最长段数 | RMS mm | P95 mm | 水程最大差 mm | 板内最大差 mm | 朝向最大差 ° | 功率最大差 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...newRows.map(({name,longest,complete:r})=>row(name,r.comparable,longest,mm(r.water.rms),mm(r.water.p95),mm(r.water.max),mm(r.glass.max),r.matchedAngle.max.toFixed(6),r.matchedPower.max.toExponential(3))),'',
 '## 一次运行的开销','',
 '显卡标识 '+[...new Set(newRows.map(x=>x.gpu.adapter))].join('、')+'，时间单位 ms。表中为第一轮。同一 Worker 中场景与管线预先创建。核心列由 timestamp-query 计时，总耗时含该批次的上传及回读，初始化另列。字节数为本工具跟踪的缓冲区申请量，不能当作显存占用或整帧速度。单次测量未统计长期抖动。','',
 '| 记录 | 三角形 | 层次节点 | 字节 | CPU | 初始化 | GPU 核心 | GPU 总耗时 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|',
 ...newRows.map(({name,stats,gpu:g,cpuMs})=>row(name,stats.drawn,stats.nodes,g.bytes,cpuMs.toFixed(2),g.setup.toFixed(2),g.ms?.toFixed(3)??'无',g.elapsed.toFixed(2))),'',
 '## 复现与适用范围','',
 '运行 `node scripts/glass.ts`，程序会解压 [显卡原始输出与实验配方](../data/glass-beams.json)，检查原始数据、光线与场景数组 SHA-256，重新从初值推进，再逐条复算双精度路径，生成[数据与失败样本](glass.json)。离线复查不会自动声称重测了显卡。若要替换归档，在程序中逐组导出「逐条校验数据」，按表中记录名保存为 JSON，再运行 `node scripts/glass.ts 目录`。保留 v1 和 v2 前缀供历史失败归档使用。','',
 '平直光学玻璃，空气取 1，水用 [IAPWS R9-97](https://iapws.org/technical-guidance/release/Rindex) 计算，玻璃按 [BOROFLOAT 33](https://www.schott.com/en-us/products/borofloat/technical-details) 在 589.3 nm 取 1.47133。折射与功率采用[光滑介质的菲涅耳方程](https://www.pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission)。无色散、污染散射、偏振累积、玻璃吸收或表面粗糙度。槽底不透光。支架、传动和闸板未进入光程检测体。玻璃中极长的全反射路径只在理想模型下成立。']
 writeFileSync('reports/glass.md',md.join('\n')+'\n')
}
if(import.meta.main)report(analyze(process.argv[2]))
