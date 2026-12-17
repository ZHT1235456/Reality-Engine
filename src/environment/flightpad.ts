import {type V,expQ,rotate,X,Y,plus,scale,norm,sub,add} from '../math/linear.ts'
import type {World} from '../dynamics/world.ts'
import {box,worldShape,type Geometry} from '../geometry/shapes.ts'
import {fixedWorld} from '../sensors/rig.ts'
import type {Finish,Mark} from '../sensors/optics.ts'
import type {Visual} from '../experiments/lab.ts'

/** Outdoor pad with six surveyed anchors. Each ranging phase center is
 * slightly proud of its visible housing. Height diversity conditions y. */
export function flightPad(world:World,objects:Visual[]){
 const surfaces:{shape:Geometry;appearance:Finish}[]=[]
 const surface=(id:string,name:string,color:number,infrared:number,mark:Mark)=>{
  const b=world.get(id),shape=worldShape(b,b.colliders[0])
  surfaces.push({shape,appearance:{name,color,infrared,mark,pose:{p:shape.p,q:shape.q}}})
 }
 surface('floor','标定坪地面',0x35475c,.25,'concrete')
 const anchors:V[]=[]
 for(const [index,[x,y,z]] of [[3.4,2.1,-1.94],[3.1,.73,2.25],[.35,2.38,3.12],[-3.18,.9,2.15],[-3.14,2.35,-2.15],[-.21,.71,-3.06]].entries()){
  const q=expQ(Y,Math.atan2(z,-x)),inward=rotate(q,X)
  const plate=(part:string,label:string,d:V,p:V,style:Mark,color:number)=>{
   const id='station'+index+part,name='基站 '+(index+1)+' · '+label
   world.add({id,p,q,mass:0,shape:box(...d),surface:{restitution:.05,friction:.4}})
   objects.push({id,label:name,color,style})
   surface(id,name,color,.48,style)
  }
  plate('base','配重座',[.38,.09,.5],[x,.045,z],'plain',0x334554)
  plate('mast','桅杆',[.06,y,.06],[x,y*.5,z],'plain',0x768797)
  const receiver=plus([x,y,z],inward,.055)
  plate('panel','光学标靶',[.032,.5,.5],receiver,'check',0xdbe6ec)
  plate('rf','定位天线',[.028,.097,.097],plus(receiver,inward,.03),'plain',0xd6fa57)
  anchors.push(add(receiver,scale(inward,.045)))
 }
 const scene=fixedWorld(surfaces)
 const clear=(from:V,to:V)=>{
  const d=sub(to,from),r=norm(d)
  return r>0&&!scene.scene.query(from,scale(d,1/r),r-.0001).id
 }
 return {scene,anchors,clear}
}
