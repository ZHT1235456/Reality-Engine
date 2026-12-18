import {PairBlock} from '../multibody/pair.ts'
import type {Body} from '../dynamics/body.ts'
import {dot,cross,sub,zero,add,plus,scale,norm,rotate,expQ,clamp,X,Y,Z,type V} from '../math/linear.ts'
import type {Constraint} from '../constraints/contact.ts'
import {property} from '../materials/database.ts'

export type StrutDesign={
 spring:number;damping:number;preload:number;bump:number;droop:number;stop:number
 yield:number;hardening:number;cap:number;lever:number;section:number;toeArm:number;camberArm:number
}
export function bracket(t:number,preload:number,spring=3800,damping=105):StrutDesign{
 const b=.025,section=b*t*t/6,lever=.028,material='al6061'
 const y=property(material,'yield')*section/lever,u=property(material,'uts')*section/lever
 const cap=(property(material,'failureStrain')-property(material,'uts')/property(material,'E'))*.012*lever/(t/2)
 if(!(t>0&&spring>0&&damping>=0&&preload>=0&&u>y))throw Error('Invalid suspension properties')
 return {spring,damping,preload,bump:.041,droop:.044,stop:104000,yield:y,hardening:(u-y)/cap,cap,lever,section,toeArm:.26,camberArm:.16}
}
/** Conservative suspension force F(d) including droop and bump stops. Positive wheel travel
 * compresses the spring. Compression-only plastic shortening acts in series with it. */
export function elastic(d:number,p:StrutDesign){
 const beyond=d>p.bump?d-p.bump:d< -p.droop?d+p.droop:0
 const force=p.preload+p.spring*d+p.stop*beyond
 return {force,tangent:p.spring+(beyond? p.stop:0),
  energy:.5*p.spring*(d+p.preload/p.spring)**2+.5*p.stop*beyond**2}
}
export function stroke(d:number,old:number,p:StrutDesign){
 let offset=old,r=elastic(d-old,p)
 const plastic=r.force>p.yield+p.hardening*old
 for(let i=0;plastic&&i<4;i++){
  const e=r.force-p.yield-p.hardening*offset
  if(Math.abs(e)<1e-9)break
  offset=clamp(offset+e/(r.tangent+p.hardening),old,p.cap)
  r=elastic(d-offset,p)
  if(offset===p.cap)break
 }
 const tangent=plastic&&offset<p.cap?r.tangent*p.hardening/(r.tangent+p.hardening):r.tangent
 return {offset,force:r.force,tangent,loss:p.yield*offset,energy:r.energy+.5*p.hardening*offset*offset,
  stress:r.force*p.lever/p.section,remaining:p.cap-offset}
}
type Wrench={j:V;m:V}
const combine=(r:Wrench,t:Wrench,q:number):Wrench=>({j:plus(r.j,t.j,q),m:plus(r.m,t.m,q)})
/** The chassis, guard and four wheels are integrated by World. Each wheel has two free relative rates:
 * suspension travel and axle spin. Steering enforces an actuator angle, never the wheel pose. */
export class WheelGuide implements Constraint{
 chassis:Body;wheel:Body;anchor:V;design:StrutDesign;bodies:Body[];side:number
 steer=0;steerRate=0;drive=0;brake=0;rolling=0;offset=0;yieldWork=0;damperLoss=0;brakeLoss=0;driveWork=0
 peak=0;peakStress=0;peakOffset=0;error=0;spring=0;damper=0;moment=0;travel=0
 block!:PairBlock;along!:Wrench;twist!:Wrench;impulses:Wrench={j:zero(),m:zero()}
 up:V=Y;axis:V=Z;v:V=zero();w:V=zero();d=0;h=0;a=0;b=0;c=0;startSpin=0
 constructor(chassis:Body,wheel:Body,anchor:V,design:StrutDesign){
  this.chassis=chassis;this.wheel=wheel;this.bodies=[chassis,wheel];this.anchor=anchor;this.design=design
  this.side=Math.sign(anchor[2])
 }
 hubLocal?:V
 get hub(){return this.hubLocal?this.wheel.world(this.hubLocal):this.wheel.p}
 get spin(){return -dot(sub(this.wheel.w,this.chassis.w),rotate(this.wheel.q,Z))}
 get toe(){return -this.side*Math.atan(this.offset/this.design.toeArm)}
 get camber(){return this.side*Math.atan(this.offset/this.design.camberArm)}
 impactProjection(){
  const point=this.hub
  return new PairBlock(this.chassis,this.wheel,point,point).impact(rotate(this.chassis.q,Y),rotate(this.wheel.q,Z))
 }
 position(){
  const a=this.chassis,p=a.world(this.anchor),up=rotate(a.q,Y),diff=sub(this.hub,p),d=dot(diff,up)
  return {up,d,gap:plus(diff,up,-d),point:plus(p,up,d)}
 }
 prepare(h:number,nominalH=h){
  this.h=h
  const {up,d,point,gap}=this.position()
  this.d=d;this.up=up
  const A=this.chassis,B=this.wheel,axle=rotate(B.q,Z)
  this.axis=scale(axle,-1)
  this.startSpin=this.spin
  const target=rotate(A.q,rotate(expQ(Y,this.steer+this.toe),rotate(expQ(X,this.camber),Z)))
  this.v=scale(gap,-.22/nominalH)
  const command=plus(scale(cross(axle,target),.22/nominalH),up,this.steerRate)
  this.w=plus(command,this.axis,-dot(command,this.axis))
  this.block=new PairBlock(A,B,point,this.hub)
  this.along=this.block.impulse(up,zero())
  this.twist=this.block.impulse(zero(),this.axis)
  this.impulses={j:zero(),m:zero()}
  this.a=dot(this.along.j,up)
  this.b=dot(this.twist.j,up)
  this.c=dot(this.twist.m,this.axis)
 }
 solve(){
  const r=this.block.needed(this.v,this.w),h=this.h,p=this.design
  const f=dot(add(this.impulses.j,r.j),this.up)
  const g=dot(add(this.impulses.m,r.m),this.axis)
  const brake=h*(this.brake+this.rolling)
  const velocity=this.hubLocal?this.wheel.velocityAt(this.block.xb):this.wheel.v
  let u=dot(sub(velocity,this.chassis.velocityAt(this.block.xa)),this.up),spin=0
  for(let it=0;it<6;it++){
   const state=stroke(this.d+h*u,this.offset,p)
   const A=this.a+h*p.damping+h*h*state.tangent
   const target=-f-h*state.force+h*h*u*state.tangent
   const fixed=target/A
   const drive=h*this.drive-g-this.b*fixed
   spin=(drive-clamp(drive,-brake,brake))/(this.c-this.b*this.b/A)
   const next=(target-this.b*spin)/A
   if(Math.abs(next-u)<1e-10){u=next;break}
   u=next
  }
  const out=combine(combine(r,this.along,u),this.twist,spin)
  this.block.apply(out.j,out.m)
  this.impulses.j=add(this.impulses.j,out.j)
  this.impulses.m=add(this.impulses.m,out.m)
 }
 complete(h:number){
  const {gap,d}=this.position(),p=this.design
  this.travel=d;this.error=Math.max(this.error,norm(gap))
  const r=stroke(d,this.offset,p),ud=(d-this.d)/h
  this.offset=r.offset;this.yieldWork=r.loss;this.damperLoss+=p.damping*ud*ud*h
  this.spring=r.force;this.damper=p.damping*ud
  this.peak=Math.max(this.peak,r.force+this.damper)
  this.peakStress=Math.max(this.peakStress,Math.abs(r.stress))
  this.peakOffset=Math.max(this.peakOffset,d)
  this.moment=dot(this.impulses.m,this.up)/h
  const speed=.5*(this.spin+this.startSpin)
  const passive=dot(this.impulses.m,this.axis)-h*this.drive
  this.brakeLoss-=passive*speed;this.driveWork+=h*this.drive*speed
 }
}
