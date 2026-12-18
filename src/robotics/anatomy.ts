import {vec,type Vec} from '../math/sparse.ts'
import {norm,add,scale,clamp,sub,expQ,Y,zero,unrotate,type V} from '../math/linear.ts'
import {configuration,FloatingTree,type Segment,type SystemPose,worldPoint} from '../multibody/floating.ts'
import {sphere,collider} from '../geometry/shapes.ts'
import {coupling,driveSmall,driveLarge,type JointSpec} from './actuator.ts'
import type {AssemblyModel} from '../geometry/assembly.ts'
import type {Pad} from './contact.ts'
import type {Anatomy} from './dynamics.ts'

export type Leg={
 name:string;hip:V;side:number;width:number;a:number;b:number;bend:-1|1
 yaw?:number;roll:number;pitch:number;knee:number;ankle?:number;ankleRoll?:number
 end:number;sole:V;stance:V;pads:number[]
}
export type RobotModel=Anatomy & {kind:'dog'|'human';assemblies:AssemblyModel[];legs:Leg[];height:number;footWidth:number;footLength:number;home:Vec;torso:number}
/** Extension withheld at an intended knee flexion. Law of cosines for
 * a serial pitch pair. No target or actual joint angle is clamped here. */
export function kneeReserve({a,b}:Pick<Leg,'a'|'b'>,bend:number){
 const full=a+b
 return full-Math.sqrt(a*a+b*b+2*a*b*Math.cos(bend))
}
export function inverseLeg(leg:Leg,foot:V,q:Vec,yaw=0,pitch=0,roll=0){
 // Coordinates are local to the root, foot refers to the world-facing sole.
 const {a,b,width,hip,bend}=leg,sole=leg.ankle?leg.sole:zero()
 const ankle=unrotate(expQ(Y,yaw),sub(foot,hip))
 const x=ankle[0]+sole[1]*Math.sin(pitch)-sole[0]*Math.cos(pitch)
 const y=ankle[1]-sole[1]*Math.cos(pitch)-sole[0]*Math.sin(pitch)
 const z=ankle[2]-sole[2],D=Math.sqrt(Math.max(1e-10,y*y+z*z-width*width))
 const d=Math.hypot(D,x)
 const flex=bend*Math.acos(clamp((d*d-a*a-b*b)/(2*a*b),-.99999,.99999))
 const thigh=Math.atan2(x,D)-Math.atan2(b*Math.sin(flex),a+b*Math.cos(flex))
 const abduction=Math.atan2(-z,-y)+Math.atan2(width,D)
 if(leg.yaw)q[leg.yaw-1]=yaw
 q[leg.roll-1]=abduction;q[leg.pitch-1]=thigh;q[leg.knee-1]=flex
 if(leg.ankle)q[leg.ankle-1]=pitch-thigh-flex
 if(leg.ankleRoll)q[leg.ankleRoll-1]=roll-abduction
 return Math.max(0,d-a-b,Math.abs(a-b)-d)
}
export function footPosition(leg:Leg,pose:SystemPose){
 return worldPoint(pose[leg.end],leg.sole)
}
export class RobotBuilder{
 links:Segment[]=[];joints:JointSpec[]=[];pads:Pad[]=[];legs:Leg[]=[];assemblies:AssemblyModel[]=[]
 torso=0;rest:number[]=[]
 link(name:string,parent:number,axis:V,offset:V,m:AssemblyModel,lo=-Math.PI,hi=Math.PI,large=false,shaftScale=1,rest=0){
  const link=this.links.length
  if(link>0){
   this.joints.push({label:name,lo,hi,drive:large?driveLarge:driveSmall,
    shaft:coupling((large?.0087:.00535)*shaftScale,large?.028:.021)})
   this.rest.push(rest)
  }
  this.links.push({name,parent,axis,offset,...m.props});this.assemblies.push(m)
  return link
 }
 pad(link:number,center:V,r:number,chain:number,foot?:number,k=54000,d=180,area=Math.PI*r*r){
  const id=this.pads.length
  this.pads.push({link,center,r,chain,foot,k,d,area})
  const m=this.assemblies[link]
  m.colliders.push(collider(sphere(r),sub(center,m.props.center),'contact'+id))
  return id
 }
 build(kind:RobotModel['kind'],height:number,footWidth:number,footLength:number):RobotModel{
  const tree=new FloatingTree(this.links),initial=configuration(this.links.length)
  initial.j.set(this.rest)
  const {legs,pads,joints,assemblies,torso}=this
  const contactPads=pads.filter(p=>p.foot!==undefined)
  const preload=tree.mass*9.81/contactPads.reduce((s,x)=>s+x.k,0)
  initial.p=[0,height-preload,0]
  for(const leg of legs)inverseLeg(leg,leg.stance,initial.j)
  // Center the actual total mass inside the nominal support polygon during design.
  // This adjusts only the neutral configuration used to initialize a new experiment.
  for(let it=0;it<4;it++){
   const {com}=tree.diagnostics(tree.pose(initial),zero())
   const centroid=scale(legs.reduce((p,l)=>add(p,l.stance),zero()),1/legs.length)
   const delta:V=[com[0]-centroid[0],0,com[2]-centroid[2]]
   if(norm(delta)<1e-6)break
   for(const leg of legs){leg.stance=add(leg.stance,delta);inverseLeg(leg,leg.stance,initial.j)}
  }
  const home=vec(joints.length);home.set(initial.j)
  return {tree,initial,pads,joints,assemblies,legs,kind,height,footWidth,footLength,home,torso}
 }
}
