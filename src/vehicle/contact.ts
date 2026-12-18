import {norm,add,cross,dot,plus,sub,scale,rotate,mv,unit,zero,Z,Y,X,type V} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'
import type {Constraint} from '../constraints/contact.ts'
import type {Terrain,Footprint} from '../environment/terrain.ts'
import {distributedContact,referenceLength,sandContact,soilShear} from './sand-contact.ts'
import {lugContact,rollingContact,type LugContact} from './lug-contact.ts'
import {treadRadius,type Tread} from './tread.ts'
import type {WheelGuide} from './suspension.ts'
import {tireForces,tangentImpulse,roverTire,type TireLaw,type TangentMass} from './tire.ts'

export type Pneumatic={R:number;width:number;stiffness:number;damping:number;law:TireLaw}
export const pneumatic=(r=treadRadius,w=.085):Pneumatic=>({R:r,width:w,stiffness:34500,damping:92,law:roverTire})
/** Velocity-level wheel contact. Normal elasticity and damping use backward Euler,
 * the two tangential directions are coupled via the 2x2 point inverse mass. */
export class WheelContact implements Constraint{
 guide:WheelGuide;body:Body;bodies:Body[];road:Terrain;tire:Pneumatic
 nodes:Footprint=[];damping=0
 /** Incremental bed volume and irreversible work available to mobile
  * grains during this substep only. Diagnostics do not close the loop. */
 compacted=0;pressWork=0;rubWork=0
 tread?:Tread;lugs?:LugContact
 mode?:ReturnType<typeof distributedContact>
 nominal?:number
 bed?:ReturnType<typeof sandContact>;shear=0;mobilization=0
 lever=zero();point=zero();normal:V=Y;forward:V=X;side:V=Z
 A:TangentMass={xx:0,yy:0,xy:0};kn=0;h=0;gap=0;mu=1
 jn=0;jx=0;jy=0;load=0;fx=0;fy=0;slip=0;angle=0;compression=0;patch=0;peak=0;v0=zero()
 slipLoss=0;normalLoss=0;peakPressure=0;pressure=0;force=zero();torque=zero();start=0
 constructor(guide:WheelGuide,road:Terrain,tire:Pneumatic=pneumatic()){
  this.guide=guide;this.road=road;this.tire=tire
  this.body=guide.wheel;this.bodies=[this.body]
 }
 prepare(h:number){
  this.h=h
  const {R,width}=this.tire,b=this.body,axle=rotate(b.q,Z),hub=this.guide.hub
  if(this.road.sand){
   const upright=rollingContact(this.road,axle)
   this.lugs=this.tread&&upright?lugContact(this.road,hub,b.q,b.p,this.tread,this.tire.stiffness):undefined
   this.nominal??=referenceLength(R,width,this.tire.stiffness,this.road.sand.spec)
   this.mode=upright&&!this.tread?distributedContact(this.road,hub,axle,b.p,R,width,this.tire.stiffness,this.nominal):this.lugs
   this.bed=this.mode??sandContact(this.road,hub,axle,b.velocityAt(hub),R,width,this.compression,this.normal)
  }
  const {n,dist,point}=this.bed??this.road.near(hub,R)
  if(this.bed)this.nodes=this.bed.nodes
  if(this.road.depth)this.nodes=this.road.stencil(point[0],point[2])
  const extent=plus(n,axle,-dot(n,axle)),r=width*.475
  const support=plus(scale(n,-r),unit(extent,zero()),-(R-r))
  this.gap=this.mode?.gap??dist+dot(n,support)
  this.point=this.mode?.point??plus(add(hub,support),n,-this.gap)
  this.normal=n
  this.forward=unit(cross(n,axle),unit(cross(n,X),Z))
  this.side=unit(cross(this.forward,n))
  this.jn=this.jx=this.jy=0;this.guide.rolling=0
  const p=sub(this.point,b.p),inertia=(u:V,v:V)=>dot(cross(p,u),mv(b.invI,cross(p,v)))
  this.lever=p
  const x=this.forward,y=this.side
  this.A={xx:b.invMass+inertia(x,x),yy:b.invMass+inertia(y,y),xy:inertia(x,y)}
  this.kn=b.invMass+(this.mode?dot(this.mode.moment,mv(b.invI,this.mode.moment)):inertia(n,n))
  this.v0=b.velocityAt(this.point)
  this.mu=this.road.spec.road.grip
  this.start=dot(this.v0,n)
 }
 private settlement(load:number,h:number,commit=false){
  return this.bed?this.road.sand!.response(this.bed.nodes,load,h,commit):this.road.response(this.nodes,load,h,commit)
 }
 solve(){
  const {body:b,h,normal:n,forward:x,side:y,tire:t}=this
  const vz=dot(b.velocityAt(this.point),n)+(this.mode?dot(this.mode.couple,b.w):0)-this.jn*this.kn
  if(this.gap>0&&this.gap+h*vz>=0&&this.jn===0)return
  const k=this.mode?.stiffness??t.stiffness,c=t.damping
  // Avoid a dashpot acting across an open air gap, with an extra branch for rim bottoming.
  const virtual=this.gap+h*vz
  const cEff=this.gap>0?c*Math.max(0,-virtual/Math.max(1e-15,-h*vz)):c
  let j=Math.max(0,-h*(k*virtual+cEff*vz)/(1+h*(h*k+cEff)*this.kn))
  const cap=.27*t.R,extra=180000
  if(virtual+h*this.kn*j< -cap){
   j=Math.max(0,-h*(k*virtual+extra*(virtual+cap)+cEff*vz)/(1+h*(h*(k+extra)+cEff)*this.kn))
  }
  this.damping=cEff
  let descent=0
  if(this.nodes.length&&j>0){
   const fy=(this.jx*x[1]+this.jy*y[1])/h
   let lo=0,hi=j/h,F=hi
   // The immutable-bed solution bounds the deformable-bed reaction above.
   // Couple the trial settlement with normal force in this iteration.
   for(let i=0;i<12;i++){
    const r=this.settlement(n[1]*F+fy,h)
    descent=r.dz/h
    const speed=vz+h*this.kn*F+n[1]*descent
    const d=this.gap+h*speed
    const error=F+k*d+cEff*speed+extra*Math.min(0,d+cap)
    if(Math.abs(error)<1e-8||hi-lo<1e-9)break
    if(error>0)hi=F;else lo=F
    const tangent=1+(k+cEff/h+(d< -cap?extra:0))*(h*h*this.kn+n[1]**2*r.derivative)
    const q=F-error/tangent
    F=q>=lo&&q<=hi?q:.5*(lo+hi)
   }
   j=h*F
  }
  b.impulse(scale(n,j-this.jn),this.point)
  if(this.mode)b.angularImpulse(scale(this.mode.couple,j-this.jn))
  this.jn=j
  const speed=this.guide.hubLocal?b.velocityAt(this.guide.hub):b.v
  const v=plus(b.velocityAt(this.point),Y,descent),vx=dot(speed,x)+x[1]*descent
  const s=tangentImpulse(t.law,h,j,this.mu,vx,dot(v,x),dot(v,y),this.A,this.jx,this.jy,this.bed)
  b.impulse(plus(scale(x,s.x-this.jx),y,s.y-this.jy),this.point)
  this.jx=s.x;this.jy=s.y
  this.guide.rolling=t.law.rolling*t.R*j/h
 }
 complete(h:number){
  const {body:b,normal:n,tire:t}=this
  // Integrate using the lever arm frozen in the velocity solve. Sampling the old
  // world point after drift would add a false vertical speed of order h*v²/R.
  this.load=this.jn/h;this.fx=this.jx/h;this.fy=this.jy/h
  this.force=plus(plus(scale(n,this.load),this.forward,this.fx),this.side,this.fy)
  this.torque=cross(this.lever,this.force)
  if(this.mode)this.torque=plus(this.torque,this.mode.couple,this.load)
  const sand=this.road.sand,V=sand?.volume??0
  const descent=this.nodes.length?this.settlement(this.force[1],h,true).dz/h:0
  this.compacted=(sand?.volume??0)-V
  this.pressWork=Math.max(0,this.force[1]*descent*h)
  const speed=this.guide.hubLocal?b.velocityAt(this.guide.hub):b.v
  const v=plus(add(b.v,cross(b.w,this.lever)),Y,descent),vx=dot(speed,this.forward)+this.forward[1]*descent
  const x=dot(v,this.forward),y=dot(v,this.side)
  const state=tireForces(t.law,this.load,this.mu,vx,x,y)
  this.slip=state.kappa;this.angle=state.angle
  this.slipLoss-=x*this.jx+y*this.jy
  this.rubWork=Math.max(0,-(x*this.jx+y*this.jy))
  const vn=dot(v,n)+(this.mode?dot(this.mode.couple,b.w):0)
  this.compression=Math.max(0,-this.gap-h*vn)
  this.normalLoss+=this.jn>0?h*this.damping*vn*vn:0
  const length=2*Math.sqrt(Math.max(0,2*t.R*this.compression-this.compression**2))
  this.patch=this.bed&&this.load>0?this.bed.width*this.bed.length:t.width*length
  if(this.bed){
   this.mobilization=soilShear(this.bed,this.load,this.mu,vx,x,y,t.law.minSpeed).ratio
   this.shear=this.load>0?Math.hypot(this.fx,this.fy)/this.patch:0
  }
  this.pressure=this.patch>0?this.load/this.patch:0;this.peakPressure=Math.max(this.peakPressure,this.pressure)
  this.peak=Math.max(this.load,this.peak)
  if(!Number.isFinite(norm(this.force)))throw Error('Nonfinite tire reaction')
 }
}
