import {scale,dot,cross,sub,mv,X,Y,Z,plus,norm,type V} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'
import type {Constraint} from './contact.ts'
/** Compliant circular pad on a horizontal plane. Linear foundation and strain-dependent damping.
 * The end-step force is solved against the full inertial response in the constraint loop. */
export class GroundPad implements Constraint{
 bodies:Body[];b:Body;local:V;radius:number;area:number;k:number;eta:number;mu:number
 h=0;x:V=[0,0,0];inv:V=[0,0,0];j:V=[0,0,0];initial=0
 prior?:V
 normal=0;peak=0;pressure=0;work=0;viscous=0;sliding=0;duration=0;first=-1;maximum=0
 constructor(b:Body,center:V,radius:number,area:number,E:number,eta:number,mu:number){
  if(!(radius>0&&area>0&&E>0&&mu>=0&&eta>=0))throw Error('Invalid compliant pad')
  this.b=b;this.bodies=[b];this.local=b.local(center);this.radius=radius;this.area=area
  this.k=E*area/(2*radius);this.eta=eta;this.mu=mu
 }
 get indentation(){return Math.max(0,this.radius-this.b.world(this.local)[1])}
 get stored(){return .5*this.k*this.indentation**2}
 beginMidpoint(){
  const x=this.b.world(this.local)
  this.prior=this.b.velocityAt([x[0],0,x[2]])
 }
 prepare(h:number){
  const b=this.b,x=b.world(this.local)
  this.h=h;this.j=[0,0,0];this.initial=this.radius-x[1];this.x=[x[0],0,x[2]]
  if(this.initial<-.03)return
  this.inv=[X,Y,Z].map(d=>{
   const r=cross(sub(this.x,b.p),d)
   return b.invMass+dot(r,mv(b.invI,r))
  }) as V
 }
 solve(){
  if(this.initial<-.03)return
  const v=this.b.velocityAt(this.x),h=this.h,k=this.k,eta=this.eta
  const factor=this.prior ? .5 : 1
  const free=factor*((this.prior?.[1]??0)+v[1]-this.inv[1]*this.j[1])
  if(!this.j[1]&&this.initial<=0&&this.initial-h*free<=0)return
  // Discrete gradient for U(d)=k max(d,0)^2/2. Both transitions use a one-sided secant.
  // Newton's derivative is nonnegative for the impulse residual.
  const trial=free+factor*this.inv[1]*this.j[1],d0=this.initial,d1=d0-h*trial
  let depth=0,derivative=0
  if(!this.prior){depth=Math.max(0,d1);derivative=d1>0?1:0}
  else if(d0>=0&&d1>=0){depth=.5*(d0+d1);derivative=.5}
  else if(d1>0){depth=.5*d1*d1/(d1-d0);derivative=(d1-depth)/(d1-d0)}
  else if(d0>0){depth=.5*d0*d0/(d0-d1);derivative=depth/(d0-d1)}
  const damp=Math.max(0,1-eta*trial)
  const residual=this.j[1]-h*k*depth*damp
  const slope=1+h*k*factor*this.inv[1]*(h*derivative*damp+(damp>0?eta*depth:0))
  const normal=Math.max(0,this.j[1]-residual/slope)
  const tangent:V=[this.j[0]-v[0]/this.inv[0],0,this.j[2]-v[2]/this.inv[2]]
  const projected=scale(tangent,Math.min(1,this.mu*normal/Math.max(1e-22,norm(tangent))))
  const next=plus(projected,Y,normal)
  this.b.impulse(sub(next,this.j),this.x)
  this.j=next
 }
 complete(h:number,t:number){
  const end=this.b.velocityAt(this.x),delta=this.indentation
  const v=this.prior?scale(plus(end,this.prior,1),.5):end
  this.normal=this.j[1]/h;this.pressure=this.normal/this.area
  this.maximum=Math.max(this.maximum,delta)
  this.peak=Math.max(this.peak,this.normal)
  if(this.normal>0){
   this.duration+=h
   if(this.first<0)this.first=t-h+Math.min(h,Math.max(0,-this.initial/(Math.max(1e-10,(delta-this.initial)/h))))
   this.work-=dot(v,this.j)
   this.sliding+=Math.max(0,-v[0]*this.j[0]-v[2]*this.j[2])
  }
  if(this.prior){
   const d1=this.initial-h*v[1],d0=this.initial
   const depth=d0>=0&&d1>=0?.5*(d0+d1):d1>0?.5*d1*d1/(d1-d0):d0>0?.5*d0*d0/(d0-d1):0
   this.viscous+=h*this.k*depth*v[1]*Math.min(1,this.eta*v[1])
   this.prior=undefined
  }else this.viscous+=h*this.k*delta*v[1]*Math.min(1,this.eta*v[1])
 }
}
