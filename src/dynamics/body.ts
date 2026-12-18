import { add,sub,dot,cross,plus,scale,zero,identity,qnorm,expQ,mul,rotate,unrotate,diag,det,inverse,mv,transform,norm2,type V,type M,type Q } from '../math/linear.ts'
import {collider,part,kinetic,type Collider,type Shape} from '../geometry/shapes.ts'

export interface Surface {
 restitution:number; staticFriction:number; friction:number; rolling:number; twist:number
}
export const defaultSurface:Surface={restitution:0.15,staticFriction:0.65,friction:0.5,rolling:0,twist:0}
export type BodySpec={
 id:string; mass:number; inertia?:M; p?:V; q?:Q; v?:V; w?:V; L?:V;
 surface?:Partial<Surface>; layer?:number; mask?:number; ccd?:boolean
} & ( { shape:Shape; colliders?:never } | { colliders:Collider[];shape?:never } )
export type BodyState={p:V;q:Q;v:V;L:V;a:V;alpha:V}
export function checkInertia(a:M){
 if(!(a.every(Number.isFinite)&&a[0]>0&&a[0]*a[4]-a[1]*a[3]>0&&det(a)>0&&
 Math.max(Math.abs(a[1]-a[3]),Math.abs(a[2]-a[6]),Math.abs(a[5]-a[7]))<1e-10*Math.max(a[0],a[4],a[8])))throw Error('Expected a symmetric positive definite inertia tensor')
}
export class Body{
 id:string; mass:number; invMass:number
 inertia:M; localInv:M; invI:M; colliders:Collider[]
 surface:Surface;layer:number;mask:number;ccd:boolean
 p:V;q:Q;v:V;L:V;w:V;a=zero();alpha=zero()
 force=zero(); torque=zero()
 /** Optional inverse inertias for a contact coupled to a surrounding medium,
  * in world coordinates, frozen for one substep. angularMap converts a
  * total angular impulse into the portion acquired by this rigid body. */
 contactMetric?:{linear:M;angular:M;angularMap:M}
 constructor(spec:BodySpec){
  const {id,mass}=spec
  if(!(id&&Number.isFinite(mass)&&mass>=0))throw Error('Invalid body id or mass')
  this.id=id;this.mass=mass;this.invMass=mass>0?1/mass:0
  this.p=spec.p??zero();this.q=qnorm(spec.q??identity());this.v=spec.v??zero()
  this.colliders=spec.colliders??[collider(spec.shape)]
  this.surface={...defaultSurface,...spec.surface}
  if(Object.values(this.surface).some(x=>!Number.isFinite(x)||x<0)||this.surface.restitution>1)throw Error('Invalid contact coefficients')
  this.layer=spec.layer??1;this.mask=spec.mask??-1;this.ccd=spec.ccd??true
  let inertia=spec.inertia
  if(mass){
   if(this.colliders.some(c=>c.shape.kind==='plane'))throw Error('A plane must be fixed')
   if(!inertia){
    if(!spec.shape||spec.shape.kind==='plane')throw Error('Supply inertia for compound bodies')
    const props=part(spec.shape,mass)
    if(norm2(props.center)>1e-16)throw Error('Recenter hull or specify inertia and offset')
    inertia=props.inertia
   }
   checkInertia(inertia)
  }
  this.inertia=inertia??diag(0)
  this.localInv=mass?inverse(this.inertia):diag(0)
  this.invI=transform(this.localInv,this.q)
  this.L=spec.L??mv(transform(this.inertia,this.q),spec.w??zero())
  this.w=mv(this.invI,this.L)
  this.assertFinite()
 }
 assertFinite(){
  if(![...this.p,...this.v,...this.q,...this.L,...this.w,...this.a,...this.alpha].every(Number.isFinite))throw Error('Nonfinite state of '+this.id)
 }
 state():BodyState{return {p:[...this.p],v:[...this.v],q:[...this.q],L:[...this.L],a:[...this.a],alpha:[...this.alpha]}}
 restore(s:BodyState){
  Object.assign(this,structuredClone(s));this.sync();this.assertFinite()
 }
 sync(){this.invI=transform(this.localInv,this.q);this.w=mv(this.invI,this.L)}
 world(x:V){return add(this.p,rotate(this.q,x))}
 local(x:V){return unrotate(this.q,sub(x,this.p))}
 velocityAt(x:V){return add(this.v,cross(this.w,sub(x,this.p)))}
 applyForce(f:V,x?:V){
  this.force=add(this.force,f)
  if(x)this.torque=add(this.torque,cross(sub(x,this.p),f))
 }
 applyTorque(t:V){this.torque=add(this.torque,t)}
 angularImpulse(t:V){
  if(!this.invMass)return
  this.L=add(this.L,t);this.w=mv(this.invI,this.L)
 }
 contactResponse(x:V,d:V){
  if(!this.invMass)return 0
  const r=cross(sub(x,this.p),d),metric=this.contactMetric
  return (metric?dot(d,mv(metric.linear,d)):this.invMass)+dot(r,mv(metric?.angular??this.invI,r))
 }
 contactTurn(j:V){
  this.angularImpulse(this.contactMetric?mv(this.contactMetric.angularMap,j):j)
 }
 contactImpulse(j:V,x:V){
  const m=this.contactMetric
  if(!m){this.impulse(j,x);return}
  this.v=add(this.v,mv(m.linear,j));this.contactTurn(cross(sub(x,this.p),j))
 }
 impulse(j:V,x?:V){
  if(!this.invMass)return
  this.v=plus(this.v,j,this.invMass)
  if(x)this.angularImpulse(cross(sub(x,this.p),j))
 }
 clear(){this.force=zero();this.torque=zero()}
 energy(){return kinetic(this.mass,this.v,this.invI,this.L)}
 /** Split kick and drift. Keep L in the inertial frame. */
 kick(a:V,h:number){
  this.v=plus(this.v,a,h)
  this.angularImpulse(scale(this.torque,h))
 }
 drift(h:number){
  this.p=plus(this.p,this.v,h)
  if(!norm2(this.L))return
  const omega=midSpin(this,h,this.L,this.w)
  this.q=qnorm(mul(expQ(omega,h),this.q));this.sync()
  return omega
 }
}
/** Shared by the actual drift and the continuous free-flight predictor.
 * L must include the applied kick, w must refer to the starting attitude. */
export function midSpin(b:Body,h:number,L:V,w:V){
 const half=mul(expQ(w,h/2),b.q)
 return rotate(half,mv(b.localInv,unrotate(half,L)))
}
export type MovingFrame={acceleration:V;omega:V;alpha:V}
export function inertialAcceleration(frame:MovingFrame,p:V,v:V):V{
 return scale(add(add(frame.acceleration,scale(cross(frame.omega,v),2)),add(cross(frame.alpha,p),cross(frame.omega,cross(frame.omega,p)))),-1)
}
