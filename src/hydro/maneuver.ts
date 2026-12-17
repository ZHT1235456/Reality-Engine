import {type V,type M,norm2,inverse,dot,mv,madd,add,sub,scale,zero,clamp,plus} from '../math/linear.ts'

/** Horizontal plane, first two components in heading and positive lateral
 * direction, last component a scalar about their right-handed normal.
 * Position on the x / -z map, yaw about Y, heading zero is engine +X. */
export type PlanarSpec={
 inertia:V
 swayYaw:number
 damping:V
 quadratic:V
 /** Diagonal, positive-semidefinite cross-flow terms. */
 resistance:V
 /** Additional zero-work loads [k0*v*r, -k1*u*r, (k1-k0)*u*v]. */
 circulation:[number,number]
 /** Quadratic side forces at equal distances forward and aft of the origin. */
 keel?:[number,number]
}
export type TrialState={v:V;p:V}
export type TrialModel=PlanarSpec&{
 lag:V
 thrust:V
}
export function planarInertia(s:PlanarSpec):M{
 const [x,y,z]=s.inertia,c=s.swayYaw
 if(!(x>0&&y>0&&z>0&&y*z>c*c&&s.inertia.every(Number.isFinite)&&
    [...s.damping,...s.quadratic,...s.resistance,...s.keel??[]].every(t=>Number.isFinite(t)&&t>=0)&&s.circulation.every(Number.isFinite)))
   throw Error('Manoeuvring model must have positive inertia and nonnegative damping')
 return [x,0,0,0,y,c,0,c,z]
}

/** Rigid and hydrodynamic planar gyroscopic reaction, including sway-yaw
 * coupling. Can be combined with an optional antisymmetric lift term. */
export function maneuverForces(s:PlanarSpec,vel:V){
 const [u,v,r]=vel,[a,b]=s.inertia,l=s.swayYaw,A=b+s.circulation[0],B=a+s.circulation[1]
 const gyro:V=[r*(A*v+l*r),-B*r*u,u*((B-A)*v-l*r)]
 const d=s.damping,k=s.quadratic,e=s.resistance
 const drag:V=[
  (d[0]+k[0]*Math.abs(u)+e[0]*u*u)*u,
  (d[1]+k[1]*Math.abs(v)+e[1]*Math.abs(u))*v,
  (d[2]+k[2]*Math.abs(r)+e[2]*Math.abs(u))*r,
 ]
 if(s.keel){
  const f=v+.39*r,g=v-.39*r
  const bow=s.keel[0]*Math.abs(f)*f,aft=s.keel[1]*Math.abs(g)*g
  drag[1]+=bow+aft;drag[2]+=.39*(bow-aft)
 }
 return {gyro,drag,rhs:sub(gyro,drag)}
}
export function maneuverJacobian(s:PlanarSpec,vel:V):M{
 const [u,v,r]=vel,[a,b]=s.inertia,l=s.swayYaw,A=b+s.circulation[0],B=a+s.circulation[1]
 const d=s.damping,k=s.quadratic,e=s.resistance,w=Math.abs(u),f=Math.sign(u)
 const b1=s.keel?2*s.keel[0]*Math.abs(v+.39*r):0,b2=s.keel?2*s.keel[1]*Math.abs(v-.39*r):0
 const c=.39*(b1-b2)
 return [
  -d[0]-2*k[0]*w-3*e[0]*u*u,A*r,A*v+2*l*r,
  -B*r-e[1]*f*v,-d[1]-2*k[1]*Math.abs(v)-e[1]*w-b1-b2,-B*u-c,
  (B-A)*v-l*r-e[2]*f*r,(B-A)*u-c,-l*u-d[2]-2*k[2]*Math.abs(r)-e[2]*w-.39*.39*(b1+b2),
 ]
}

/** Implicit midpoint, Newton solve with a defect check. Gyroscopic work
 * vanishes identically at each iterate. p[2] is unwrapped heading. */
export class Maneuver{
 spec:PlanarSpec
 p:V;v:V;mass:M;acceleration:V=zero()
 work=0;loss=0;initial:number;time=0;worst=0
 constructor(s:PlanarSpec,init:TrialState={p:zero(),v:zero()}){
  this.spec=structuredClone(s);this.mass=planarInertia(s)
  this.v=[...init.v];this.p=[...init.p]
  this.initial=this.energy
 }
 get energy(){return .5*dot(this.v,mv(this.mass,this.v))}
 get residual(){return this.energy-this.initial+this.loss-this.work}
 step(h:number,force:V){
  if(!(h>0&&Number.isFinite(h)&&force.every(Number.isFinite)))throw RangeError('Invalid manoeuvre step')
  const {spec:s,v:v0,mass:M,p}=this,dt=h*.5
  let v=v0
  for(let i=0;i<12;i++){
   const {drag,rhs}=maneuverForces(s,v)
   const defect=plus(mv(M,sub(v,v0)),add(rhs,force),-dt)
   if(norm2(defect)<1e-26*(1+norm2(mv(M,v)))){
    this.worst=Math.max(this.worst,i)
    const r=p[2]+v[2]*dt,x=Math.cos(r),y=Math.sin(r)
    this.p=[p[0]+h*(x*v[0]-y*v[1]),p[1]+h*(y*v[0]+x*v[1]),p[2]+h*v[2]]
    this.acceleration=scale(sub(v,v0),1/dt)
    this.v=sub(scale(v,2),v0)
    this.work+=dot(force,v)*h
    this.loss+=dot(drag,v)*h
    this.time+=h
    return this.v
   }
   const jac=madd(M,maneuverJacobian(s,v),-dt)
   v=sub(v,mv(inverse(jac),defect))
  }
  throw Error('Manoeuvre midpoint solve did not converge at '+this.time+' s')
 }
}

/** Exact interval-average and endpoint loads of a first-order drive under
 * piecewise constant commands. State and force are allowed to change sign. */
export class LoadResponse{
 lag:V;value:V
 constructor(lag:V,initial:V=zero()){
  if(!lag.every(t=>t>=0&&Number.isFinite(t)))throw Error('Invalid time constants')
  this.lag=[...lag];this.value=[...initial]
 }
 step(h:number,command:V):V{
  if(!(h>0&&Number.isFinite(h)))throw Error('Invalid command step')
  const avg:V=zero()
  for(let i=0;i<3;i++){
   const lag=this.lag[i],du=command[i]-this.value[i]
   const d=lag?-Math.expm1(-h/lag)*du:du
   this.value[i]+=d
   avg[i]=command[i]-d*lag/h
  }
  return avg
 }
}

/** Morel et al., MarTech 2023, p.2. Static reference curve only. */
export function yellowfishPWM(duty:number){
 const d=clamp(duty,-1,1)
 return d>=.0775?d*(15.7454*d+15.8080)-1.3197:d<=-.0925?d*(12.4403-12.3884*d)+1.2567:0
}
export function twinLoad(left:number,right:number,span=.675):V{
 const a=yellowfishPWM(left),b=yellowfishPWM(right)
 return [a+b,0,.5*span*(a-b)]
}
