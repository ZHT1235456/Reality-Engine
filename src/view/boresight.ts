import * as T from 'three'
import type {AssemblyModel} from '../geometry/assembly.ts'
import {plus,sub,add,rotate,unit,cross,Y} from '../math/linear.ts'
import type {Lab,Frame} from '../experiments/lab.ts'
import {stereoFov} from '../models/terrain-head.ts'
import {lens} from '../sensors/camera.ts'

/** Use the actual outward window faces. This is a dimensioning guide,
 * independent of scene intersections, images or detector range. */
export function lensAxes(model:AssemblyModel){
 return [-1,1].map(s=>{
  const c=model.parts.find(p=>p.name.endsWith(' · 镜片 '+s))
  if(!c||c.stock.kind!=='tube')throw Error('双目镜片缺失')
  const axis=rotate(c.q,Y)
  const p=plus(sub(c.p,model.props.center),axis,c.stock.length*.5)
  return {p,axis}
 })
}
export function boresight(parent:T.Group,model:AssemblyModel){
 const root=new T.Group()
 for(const [i,{p,axis}] of lensAxes(model).entries()){
  const q=new T.Vector3(...axis),r=new T.Vector3(...p)
  const geometry=new T.BufferGeometry().setFromPoints([r,r.clone().addScaledVector(q,.23)])
  const mat=new T.LineBasicMaterial({toneMapped:false,color:i?0xffbb44:0x54ecff,transparent:true,opacity:.92,depthWrite:false})
  root.add(new T.Line(geometry,mat))
  const markers=new T.PointsMaterial({color:mat.color,toneMapped:false,size:4,sizeAttenuation:false,depthWrite:false})
  root.add(new T.Points(geometry,markers))
 }
 root.traverse(o=>{o.userData.guide=true})
 root.visible=false;parent.add(root)
 return root
}

export type Eye='leftEye'|'rightEye'
export const isEye=(name?:string):name is Eye=>name==='leftEye'||name==='rightEye'
/** Use the two optical windows as datums, including any shift in link
 * COM. A view uses the current frame, not the last delayed sensor packet. */
export function stereoRig(lab:Lab,link:string){
 const axes=lensAxes(lab.rig.assemblies![link])
 const lateral=unit(sub(axes[1].p,axes[0].p))
 const human=(lab.def.platform??lab.def.id)==='humanoid'||lab.def.id==='stair'
 const c=lab.rig.sensors?.config.camera.intrinsics??lens(96,54,stereoFov(human))
 return {axes,link,lateral,aspect:c.width/c.height,fov:2*Math.atan(c.height/(2*c.fy))*180/Math.PI}
}
export function stereoPose(rig:ReturnType<typeof stereoRig>,frame:Frame,key:Eye){
 const b=frame.bodies[rig.link],a=rig.axes[key==='leftEye'?0:1]
 const eye=add(b.p,rotate(b.q,a.p)),look=add(eye,rotate(b.q,a.axis))
 return {eye,look,up:rotate(b.q,unit(cross(rig.lateral,a.axis))),fov:rig.fov}
}
