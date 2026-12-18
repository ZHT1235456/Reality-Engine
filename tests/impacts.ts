import {Lab,type Frame} from '../src/experiments/lab.ts'
import {contactRows,jsonParts} from '../src/experiments/io.ts'
import {ImpactIndex} from '../src/experiments/impacts.ts'
import {clearance} from '../src/experiments/clearance.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {contactSection,meshSlice,type Pair} from '../src/geometry/contact-section.ts'
import {convexBoundary} from '../src/collision/surface-sweep.ts'
import {box} from '../src/geometry/shapes.ts'
import {experiment} from './harness.ts'
import {type V,norm,dot,sub,cross,X,Y,Z} from '../src/math/linear.ts'

const area=(path:Pair[])=>Math.abs(path.slice(1).reduce((a,p,i)=>a+.5*(path[i][0]*p[1]-path[i][1]*p[0]),0))
export function testImpacts(){
 experiment(9,'冲击剖面 · 共面顶点、剖面面积与前后相对速度',check=>{
  let areaError=0,orthogonality=0,curves=0,missing=0,polarity=0
  const brick=convexBoundary(box(1,2,4))
  for(const [n,u,v,a] of [[X,Y,Z,8],[Y,Z,X,4],[Z,X,Y,2]] as [V,V,V,number][]){
   for(const k of [0,1,-1]){
    const origin:V=[.5*k*n[0],k*n[1],2*k*n[2]]
    const cut=meshSlice(brick,n,origin,u,v)
    if(cut.kind!=='edges'||!cut.closed||cut.paths.length!==1)throw Error('长方体截面拓扑异常')
    areaError=Math.max(areaError,Math.abs(area(cut.paths[0])-a))
   }
  }
  for(const [,p] of conditions.clearance){
   const l=new Lab(clearance,p)
   while(!l.w.events.length&&l.w.tick<200)l.step()
   const e=l.w.events[0]
   if(!e?.sample)throw Error('缺少冲量前的刚体位置')
   polarity=Math.max(polarity,Math.abs(dot(e.sample.before,e.n)-e.before),Math.abs(dot(e.sample.after,e.n)-e.after))
   for(let theta=0;theta<36;theta++){
    const {plane:{n,u,w},parts}=contactSection(e,(id,i)=>l.w.get(id).colliders[i].refinement,theta*Math.PI/18)
    orthogonality=Math.max(orthogonality,norm(sub(cross(n,w),u)),Math.abs(1-norm(w)))
    for(const part of parts){
     if(part.kind==='empty'||part.kind==='edges'&&!part.closed)missing++
     if(part.kind==='circle'&&Math.abs(Math.hypot(...part.center)-part.r)>2e-9)missing++
    }
    curves++
   }
  }
  check('共面和正交截面面积误差',areaError,1e-12,'m²')
  check('缺面、非闭合或圆截面偏离冲击点',missing,0)
  check('截面正交性',orthogonality,1e-12)
  check('碰前碰后法向符号与投影',polarity,1e-12,'m/s')
  return {curves}
 })
 experiment(9,'帧间冲击 · 多点索引、完整回放与降采样导出',check=>{
  const l=new Lab(clearance),frames:Frame[]=[l.frame()],idx=new ImpactIndex()
  for(let i=0;i<72;i++){
   l.step();frames.push(l.frame());idx.update(frames)
  }
  const {items}=idx
  check('72 步冲击点计数差',Math.abs(items.length-3),0)
  check('峰值索引',idx.peak,0)
  check('首帧可见冲击数',idx.reached(0),0)
  check('第 57 步已发生冲击数误差',Math.abs(idx.reached(57)-1),0)
  check('双点时间不同',Math.abs(items[1].event.time-items[2].event.time),1e-12,'s')
  check('键槽左右接触间距',Math.abs(Math.abs(items[1].event.x[2]-items[2].event.x[2])-.006),1e-10,'m')
  const again:Frame[]=[]
  Lab.restore(clearance,l.recipe(),f=>again.push(f))
  check('回放事件不一致',+(JSON.stringify(again.map(x=>x.events))!==JSON.stringify(frames.map(x=>x.events))),0)
  const skip=frames.slice(1,-1).filter(x=>x.events.length).map(({tick,time,events})=>({tick,time,events}))
  const packed=JSON.parse([...jsonParts(l.recipe(),[frames[0],frames.at(-1)!],undefined,undefined,[],skip)].join(''))
  check('稀疏 JSON 遗失接触步',+(JSON.stringify(packed.contactSteps)!==JSON.stringify(skip)),0)
  const csv=[...contactRows(frames)]
  check('逐点 CSV 行数差',Math.abs(csv.length-4),0)
  check('CSV 列数差',Math.max(...csv.map(x=>Math.abs(x.split(',').length-30))),0)
  const copy=structuredClone(skip[0])
  copy.events[0].tagA='=1+2'
  check('来源标签被解析为公式',+![...contactRows([copy])][1].includes(",'=1+2,"),0)
  const old=frames.slice(0,55)
  idx.update(old)
  check('旧积分步保留未来事件',Math.abs(idx.items.length-1),0)
  idx.update([new Lab(clearance).frame()])
  check('切场景后残留',idx.items.length,0)
  return {times:skip.map(x=>x.events[0].time),rows:csv.length}
 })
}
