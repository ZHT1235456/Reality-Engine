import {type V,rotate,unit,plus,sub,cross,X,Y,add,scale} from '../math/linear.ts'
import type {Frame,Lab} from '../experiments/lab.ts'
import type {Venue} from '../experiments/trials.ts'
import {islands} from '../missions/passage.ts'
import {shoreRadius} from '../hydro/reef.ts'
import {terrainHead} from '../models/terrain-head.ts'

export const fieldAngles=['chase','escort','pilot','wide'] as const
export type FieldAngle=typeof fieldAngles[number]|'surf'
export const isFieldAngle=(v:string):v is FieldAngle=>v==='surf'||fieldAngles.some(s=>s===v)
type Lens={eye:V;look:V;up:V;fov:number}
type CameraSet={chase:V;escort:V;onboard:V;tilt:number;focus:number;over:V;center:V}
/** Vectors relative to heading. +X is forward, Y is up and Z points
 * starboard. Onboard offsets refer to the assembly datum, not its COM. */
const rigs:Record<Venue,CameraSet>={
 apron:{chase:[-1.57,.39,.16],escort:[.83,.29,1.11],onboard:[.125,-.024,0],tilt:0,focus:.27,over:[-8,11,13],center:[12,.85,0]},
 harbour:{chase:[-2.44,1.03,.94],escort:[1.43,.48,1.87],onboard:[.45,.45,0],tilt:-.12,focus:.51,over:[-7,10,10],center:[10,0,0]},
 dunes:{chase:[-1.94,.62,.81],escort:[.34,.18,1.78],onboard:[.277,.307,0],tilt:-.117,focus:.36,over:[-3,16,16],center:[16,.23,0]},
 plant:{chase:[-1.16,.39,.59],escort:[.21,.032,1.39],onboard:add(terrainHead(false).slot,[.031,0,0]),tilt:-.276,focus:.18,over:[-1,2.92,2.13],center:[1.98,.046,0]},
 viaduct:{chase:[-2.26,1.06,1.11],escort:[1.6,.51,2.94],onboard:add(terrainHead(true).slot,[.024,0,0]),tilt:-.315,focus:.28,over:[-3.65,4.88,4.23],center:[1.3,.16,0]}
}
/** Stateless pose, for identical shots during seek and forward play. */
export function fieldCamera(lab:Lab,f:Frame,angle:FieldAngle):Lens{
 const site=lab.rig.site!,config=rigs[site]
 const primary=lab.rig.primary.id,base=f.bodies[primary]
 if(angle==='surf'){
  if(lab.def.id!=='fleet'||!lab.p.chart)return fieldCamera(lab,f,'wide')
  const reefs=islands(lab.p.chart)
  const score=(i:number)=>Math.abs(reefs[i].x-base.p[0])+.35*Math.abs(reefs[i].z)
  let i=0
  for(let j=1;j<reefs.length;j++)if(score(j)<score(i))i=j
  const r=reefs[i],a=(lab.rig.ocean?.wave.direction??0)+Math.PI
  const range=shoreRadius(r.r,a,i)+.08
  const look:V=[r.x+Math.cos(a)*range,.085,r.z+Math.sin(a)*range]
  return {eye:add(look,[-1.84,.565,-.65]),look,up:Y,fov:42}
 }
 if(lab.def.id==='fleet'){
  const dir=rotate(base.q,X),ahead=unit([dir[0],0,dir[2]],X),right=cross(ahead,Y)
  if(angle==='wide'){
   const look=add(base.p,lab.def.camera(lab.p).followOffset??[0,0,0])
   return {eye:add(look,[-5,32,3]),look,up:Y,fov:49}
  }
  if(angle==='escort'){
   const front=f.bodies.boat03
   const look=front?scale(add(base.p,front.p),.5):plus(base.p,ahead,1.25)
   const eye=add(plus(plus(look,right,2.23),ahead,-.47),[0,2.79,0])
   return {eye,look,up:Y,fov:58}
  }
  if(angle==='chase'){
   const eye=add(plus(plus(base.p,ahead,-1.77),right,.58),[0,.71,0])
   return {eye,look:plus(base.p,ahead,.85),up:Y,fov:47}
  }
 }
 if(angle==='wide'){
  const d=lab.rig.terrain?.deck,look:V=[...config.center]
  if(d)look[0]=Math.min(d.end*.57,look[0])
  return {eye:config.over,look,up:Y,fov:56}
 }
 if(angle==='pilot'){
  const id=site==='viaduct'?'link'+(Object.keys(lab.rig.assemblies!).length-1):primary
  const b=f.bodies[id]??base,m=lab.rig.assemblies?.[id]
  const eye=add(b.p,rotate(b.q,sub(config.onboard,m?.props.center??[0,0,0])))
  const aim=unit(rotate(b.q,[1,config.tilt,0]))
  return {eye,look:plus(eye,aim,1),up:rotate(b.q,Y),fov:74}
 }
 const dir=rotate(base.q,X),forward=unit([dir[0],0,dir[2]],X),right=cross(forward,Y)
 const [lead,h,lateral]=config[angle]
 const center=add(base.p,lab.def.camera(lab.p).followOffset??[0,0,0])
 const eye=add(plus(plus(center,forward,lead),right,lateral),scale(Y,h))
 const look=plus(center,forward,config.focus*(angle==='chase'?1:.4))
 // The incident console includes a fixed transport strip under the shot.
 // Leave space for the feet, propellers and contact pads in that layout.
 if(lab.def.id.startsWith('flood-')){
  const fov=angle==='chase'?52:44
  return {eye,look:plus(look,Y,-.062*Math.hypot(...sub(look,eye))),up:Y,fov}
 }
 return {eye,look,up:Y,fov:angle==='chase'?43:36}
}
