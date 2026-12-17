import {type V,type Q,identity,expQ,Y} from '../math/linear.ts'
import {type World} from '../dynamics/world.ts'
import {box,worldShape,type Geometry} from '../geometry/shapes.ts'
import type {Visual} from '../experiments/lab.ts'
import type {Finish,Mark} from '../sensors/optics.ts'
import {fixedWorld} from '../sensors/rig.ts'

/** Measured fixture geometry is registered from the physics colliders.
 * All returns belong to fixed surfaces. The moving host is self-filtered. */
export function rangeCourse(w:World,visuals:Visual[],wall:number,dark:number,targets:number){
 const surfaces:{shape:Geometry;appearance:Finish}[]=[]
 const surface=(id:string,name:string,color:number,infrared:number,mark:Mark)=>{
  const b=w.get(id),shape=worldShape(b,b.colliders[0])
  const pose={p:shape.p,q:shape.q}
  surfaces.push({shape,appearance:{name,color,infrared,mark,pose}})
 }
 surface('floor','测试道路',0x38465b,.19,'road')
 if(wall){
  const v=visuals.find(v=>v.id==='barrier')!
  v.style='band';v.color=0x7394ac
  surface('barrier','终端碰撞壁',v.color,dark,'band')
 }
 const fixture=(id:string,label:string,d:V,p:V,style:Mark,color:number,refl:number,q:Q=identity())=>{
  w.add({id,mass:0,shape:box(...d),p,q,surface:{restitution:.08,friction:.38}})
  visuals.push({id,label,color,style})
  surface(id,label,color,refl,style)
 }
 for(let i=0;i<targets;i++){
  const a=i%2?1:-1,t='架位 '+(i+1),x=1.85+1.35*i
  const q=expQ(Y,-a*.49)
  if(i%4===0){
   fixture('chart'+i,'标定板 '+(i+1),[.052,.8,.6],[x,.54,a*1.46],'check',0xf3f6f7,.63,q)
   fixture('base'+i,'标定板底座 '+(i+1),[.24,.14,.5],[x,.07,a*1.46],'plain',0x263342,.21,q)
  }else{
   fixture('storage'+i,t,[.48,.56,.7],[x,.28,a*1.64],'rack',[0xb4d957,0x7297c9,0xb3bcd2,0x4d6a76][i%4],.54,q)
  }
 }
 return fixedWorld(surfaces)
}
