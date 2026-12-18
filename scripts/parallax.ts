/** Project the real wet triangles onto their own plane and independently
 * trace the detector rays through glass at two angles (no GPU retries). */
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {records,experiment} from './glass.ts'
import {RayIndex,probe} from '../src/tracing/ray.ts'
import {contactRaster,detectorCPU,detectorRays,detectorSize,parallax,entranceRay} from '../src/diagnostics/glass.ts'

const runs=[]
for(const run of records()){
 if(run.old&&run.recipe.scene!=='fluid')continue
 const {s,scene,display,opt,hash}=experiment(run)
 assert.equal(hash,run.sceneHash)
 const idx=new RayIndex(scene),{w,h}=detectorSize(display,0),width=640,height=Math.round(width*h/w)
 const base={width,height,side:0 as const,yaw:0}
 const {mask,area}=contactRaster(s,{...base,tilt:0})
 const at=(tilt:number)=>{
  const rays=detectorRays(display,{...base,tilt})
  const result=detectorCPU(rays,idx,opt)
  let wetOnly=0,optOnly=0
  const failed:number[]=[]
  for(let i=0;i<mask.length;i++){
   const v=result.values[4*i+1],end=result.values[4*i+2]
   if(end>=3)failed.push(i)
   if(end===4)continue
   if(mask[i]&&!v)wetOnly++
   if(!mask[i]&&v)optOnly++
  }
  const {wet,where,truncated,mismatch}=result
  return {tilt,wet,where,truncated,mismatch,wetOnly,optOnly,diff:(wetOnly+optOnly)/mask.length,failed}
 }
 const r={side:0 as const,u:.23,v:.24,tilt:0,yaw:45}
 const path=probe(idx,entranceRay(display,r),opt,2048)
 const shift=parallax(path,display,0)
 const measured=at(-32),normal=run.old?undefined:at(0)
 console.log(run.name,width,height,measured.failed.length,measured.diff,normal?.failed.length,normal?.diff)
 runs.push({name:run.name,old:run.old,model:run.model,width,height,area,count:mask.length,mask:mask.reduce((a,b)=>a+b,0),normal,measured,shift})
}
writeFileSync('reports/parallax.json',JSON.stringify(runs,null,2)+'\n')
const fmt=(v:number)=>v.toFixed(4)
const md=['# 贴壁与斜视的区别','',
 '前壁外表面均匀放置探测器。逐三角形投影已经贴壁的液体，在像素中心判断接水。再从同一位置垂直或向下倾斜 32° 入射，追踪穿过玻璃的光线。计算用 FP64，几何和入射射线存为 FP32，最多 2,048 段。两种方法不共享命中判断。','',
 '差异比例均以探测器总数为分母。仅几何、仅斜视表示按外壁坐标分类的两类不一致，排除介质错序。平板内光线有横向位移，斜视下出现差异是折射和遮挡导致的观测偏移，不能直接解释为液体脱离。未完成列统计介质错序与截断两者之和。','',
 '| 工况 | 采样 | 几何面积 m² | 正入射差异 % | 正入射未完成 | 斜视仅几何 | 斜视仅光路 | 斜视差异 % | 斜视未完成 |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...runs.map(({name,width,height,area,normal:n,measured:m})=>'| '+[name,width+'×'+height,area.toPrecision(7),n?fmt(100*n.diff):'—',n?.failed.length??'—',m.wetOnly,m.optOnly,fmt(100*m.diff),m.failed.length].join(' | ')+' |'),'',
 'v1-fit 与 v2-raw 使用原固定对角线，对比本版同帧的 fluid-54 与 fluid-54-raw。旧例只复算发现错误的斜视条件。vof-0 为水柱初始条件。横移量另以 45° 水平入射于前壁宽 23%、高度 24% 处计算，9 mm 玻璃内横移 '+fmt(runs.find(s=>s.name==='vof-0')!.shift!.through*1000)+' mm。','',
 '运行 `node scripts/parallax.ts` 重建 [逐组统计与异常像素序号](parallax.json)。硬件逐光线核对见 [光路对照](glass.md)。没有采用实拍接触线。']
writeFileSync('reports/parallax.md',md.join('\n')+'\n')
