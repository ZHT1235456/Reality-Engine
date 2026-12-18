/** Geometry snapshots are taken from SI body truth, not from display
 * matrices, explosion offsets, camera state or graphics annotations. */
import {type BufferGeometry} from 'three'
import type {Frame,Lab} from '../experiments/lab.ts'
import {type Stock,type Component} from '../geometry/assembly.ts'
import {type V,type M,add,sub,had,scale,cross,norm2,rotate,rotation,mul,mm,mv,diag,det,transpose,inverse,unit} from '../math/linear.ts'
import {stockGeometry} from '../view/cad.ts'
import {primitive} from '../view/resources.ts'
import {type Pose} from '../geometry/shapes.ts'

export type SurfaceMesh={positions:Float32Array;indices:Uint32Array;normals:Float32Array}
export type PartMesh=Pose&{id:string;name:string;group:string;color:number;metal:number;roughness:number;data:SurfaceMesh}
export type Snapshot={name:string;time:number;tick:number;items:PartMesh[];notes:string[]}
const triplet=(v:ArrayLike<number>,i:number):V=>[v[i*3],v[i*3+1],v[i*3+2]]
export function sampleGeometry(g:BufferGeometry):SurfaceMesh{
 const position=g.getAttribute('position'),normal=g.getAttribute('normal')
 const positions=new Float32Array(position.count*3),normals=new Float32Array(position.count*3)
 const count=g.index?.count??position.count,indices=new Uint32Array(count)
 let length=0
 for(let i=0;i<position.count;i++){
  const p=[position.getX(i),position.getY(i),position.getZ(i)]
  if(!p.every(Number.isFinite))throw Error('几何体包含非有限位置')
  positions.set(p,i*3)
  normals.set(unit([normal.getX(i),normal.getY(i),normal.getZ(i)]),i*3)
 }
 for(let j=0;j<count;j+=3){
  const a=g.index?.getX(j)??j,b=g.index?.getX(j+1)??(j+1),c=g.index?.getX(j+2)??(j+2)
  const o=triplet(positions,a)
  if(!norm2(cross(sub(triplet(positions,b),o),sub(triplet(positions,c),o))))continue
  indices[length++]=a;indices[length++]=b;indices[length++]=c
 }
 g.dispose()
 if(!length)throw Error('部件三角面全部退化')
 return {positions,indices:indices.slice(0,length),normals}
}
function deformed(data:SurfaceMesh,A:M){
 const positions=data.positions.slice(),normals=data.normals.slice(),B=transpose(inverse(A))
 for(let i=0;i<positions.length/3;i++){
  positions.set(mv(A,triplet(data.positions,i)),3*i)
  normals.set(unit(mv(B,triplet(data.normals,i))),3*i)
 }
 const indices=data.indices.slice()
 if(det(A)<0)for(let i=0;i<indices.length;i+=3)[indices[i],indices[i+1]]=[indices[i+1],indices[i]]
 return {positions,normals,indices}
}
const swatch:Record<Component['finish'],[number,number]>={
 metal:[.78,.29],brushed:[.8,.31],paint:[.22,.36],carbon:[.38,.39],rubber:[.01,.87],
 glass:[.13,.08],led:[.02,.2],matte:[.04,.57],
}
export function snapshot(lab:Lab,frame:Frame,selected?:string):Snapshot{
 const items:PartMesh[]=[],r=lab.rig
 const notes=['当前帧实体，设计基色，不含地面、光照、测量图层或爆炸偏移。']
 const cache=new Map<Stock|string,SurfaceMesh>()
 let faces=0
 function append(e:PartMesh){
  if((faces+=e.data.indices.length/3)>3600000)throw Error('导出网格过大，请仅导出选中刚体')
  items.push(e)
 }
 for(const v of r.visuals){
  if(v.style==='ground'||(selected&&selected!==v.id))continue
  const b=frame.bodies[v.id],m=r.assemblies?.[v.id]
  if(!b)continue
  const id=v.id
  const shift=r.frameOffset?.(v.id,frame.extra)??[0,0,0]
  const world=(p:V)=>add(b.p,rotate(b.q,add(shift,p)))
  if(!m){
   if(Object.keys(r.assemblies??{}).length&&!selected)continue
   for(const c of lab.w.get(v.id).colliders){
    if(c.shape.kind==='plane')continue
    append({id,name:c.tag||v.label,group:v.label,p:world(c.offset),q:mul(b.q,c.q),
     data:sampleGeometry(primitive(c.shape,false)),color:v.color,metal:.3,roughness:.44})
   }
   if(!notes.includes('未装配的刚体按碰撞几何输出。'))notes.push('未装配的刚体按碰撞几何输出。')
   continue
  }
  const move=r.motion?.(v.id,frame.extra)??{}
  for(const c of m.parts){
   const key=c.stock.kind==='skin'?c.stock:JSON.stringify(c.stock)
   const change=Object.hasOwn(move,c.name)?move[c.name]:Object.hasOwn(move,c.group)?move[c.group]:undefined
   if(change?.visible===false)continue
   if(!cache.has(key))cache.set(key,sampleGeometry(stockGeometry(c.stock)))
   let data=cache.get(key)!,p=c.p,q=c.q
   if(change){
    p=add(change.pivot,rotate(change.q,sub(p,change.pivot)))
    if(change.offset)p=add(p,change.offset)
    q=mul(change.q,q)
    if(change.stretch||change.scaleAtPivot){
     const s=change.scaleAtPivot??[1,1,1],R=rotation(q)
     p=add(change.pivot,had(s,sub(p,change.pivot)))
     const A=mm(mm(transpose(R),diag(...s)),mm(R,diag(...(change.stretch??[1,1,1]))))
     if(Math.abs(det(A))<1e-14)continue
     data=deformed(data,A)
    }
   }
   const [metal,roughness]=swatch[c.finish]
   append({id,name:c.name,group:c.group,p:world(sub(p,m.props.center)),q:mul(b.q,q),data,
    color:c.color,metal:c.pbr?.metal??metal,roughness:c.pbr?.roughness??roughness})
  }
 }
 if(!items.length)throw Error('所选对象没有可输出的几何')
 if(r.grid)notes.push('场数据与变形网格请另存 VTK，本文件仅含各刚体的装配外形。')
 return {name:lab.def.name,time:frame.time,tick:frame.tick,items,notes}
}
export function worldVertex(e:PartMesh,i:number,k=1){
 return scale(add(e.p,rotate(e.q,triplet(e.data.positions,i))),k)
}
export function linearColor(n:number){
 return [16,8,0].map(k=>{
  const v=((n>>k)&255)/255
  return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
 })
}
