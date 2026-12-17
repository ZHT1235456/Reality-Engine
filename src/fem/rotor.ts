import {inner,vec,axpy,SparseBuilder,type Vec} from '../math/sparse.ts'
import {Beam,type Section} from './beam.ts'

export type Attachment={x:number;mass:number;pitchInertia?:number}
export type RotorLoading={shaft:number;drag:number;thrust:number;lateral?:number}
export type MountDesign={
 length:number;elements:number;section:Section;loads:Attachment[]
 modes:number;damping:number;inertia:number;eccentricity:number;gravity:number
}
export type PlaneState={q:Vec;v:Vec;a:Vec;dv:Vec}
const plane=(n:number):PlaneState=>({q:vec(n),v:vec(n),a:vec(n),dv:vec(n)})
const sinc=(x:number)=>Math.abs(x)<1e-5?1-x*x/6:Math.sin(x)/x

/** Small-deflection cantilever with two bending planes and a free rotor.
 * X along tube, Y up/shaft, Z transverse. Rotor angle is absolute about Y,
 * stator yaw = -dz/dx. Static unbalance U is the first mass moment in kg m.
 * Modal coordinates are mass normalized. Gravity is part of stored energy.
 * See PHYSICS_THEORY for the velocity product discrete gradient. */
export class ElasticRotor{
 readonly beam:Beam;readonly modes:ReturnType<Beam['modes']>
 readonly y:PlaneState;readonly z:PlaneState;readonly spec:MountDesign
 readonly tip:Vec;readonly slope:Vec;readonly stiffness:Vec;readonly weight:Vec;readonly damping:Vec
 readonly inv:Vec;readonly freeZ:Vec;readonly fulcrum:Vec
 angle=0;omega=0;alpha=0;time=0;iterations=0;spinResidual=0
 motorWork=0;airWork=0;dampingLoss=0;externalWork=0;initialEnergy=0
 constructor(design:MountDesign){
  this.spec=design
  const {length:L,elements:n,section,loads,modes:k,inertia:J,eccentricity:U,gravity,damping}=design
  if(!(damping>=0&&damping<1&&J>0&&U>=0&&gravity>=0&&Number.isFinite(damping+J+U+gravity)&&Number.isInteger(k)&&k>0&&k<n))throw Error('Invalid rotor model')
  const beam=this.beam=new Beam(L,n,section)
  const M=new SparseBuilder(beam.size).plus(beam.M)
  for(const {x,mass,pitchInertia=0} of loads){
   if(!(mass>=0&&pitchInertia>=0&&Number.isFinite(mass+pitchInertia)))throw Error('Invalid mounted inertia')
   const {shape,slope,i}=beam.at(x)
   for(let j=0;j<4;j++)for(let u=0;u<4;u++)
    M.add(2*i+j,2*i+u,mass*shape[j]*shape[u]+pitchInertia*slope[j]*slope[u])
  }
  beam.M=M.build()
  const modes=this.modes=beam.modes(k)
  this.y=plane(k);this.z=plane(k)
  this.tip=Float64Array.from(modes,m=>m.shape[2*n])
  this.slope=Float64Array.from(modes,m=>m.shape[2*n+1])
  this.stiffness=Float64Array.from(modes,m=>m.value)
  this.damping=this.stiffness.map(w2=>2*damping*Math.sqrt(w2))
  const uniform=Float64Array.from({length:beam.size},(_,j)=>j%2?0:gravity)
  const g=beam.M.mul(uniform)
  this.weight=Float64Array.from(modes,m=>inner(m.shape,g))
  this.inv=vec(k);this.freeZ=vec(k)
  this.fulcrum=Float64Array.from(modes,m=>beam.section(m.shape,0).curvature)
  if(U*U*inner(this.tip,this.tip)>.5*J)throw Error('Excessive first moment for modal mass')
  this.reset()
 }
 reset(omega=0,angle=0){
  for(const a of [this.y,this.z]){a.q.fill(0);a.v.fill(0);a.a.fill(0);a.dv.fill(0)}
  for(let i=0;i<this.y.q.length;i++)this.y.q[i]=-this.weight[i]/this.stiffness[i]
  this.omega=omega;this.angle=angle;this.alpha=0
  this.motorWork=this.airWork=this.externalWork=this.dampingLoss=this.time=this.spinResidual=0
  this.initialEnergy=this.energy()
 }
 get relative(){return this.omega+inner(this.slope,this.z.v)}
 get fundamental(){return this.modes[0].hz!}
 get bendY(){return inner(this.tip,this.y.q)}
 get bendZ(){return inner(this.tip,this.z.q)}
 get tipA(){return inner(this.tip,this.z.a)}
 get fiberStress(){
  const {E,fiber}=this.spec.section
  return E*fiber*Math.hypot(inner(this.fulcrum,this.y.q),inner(this.fulcrum,this.z.q))
 }
 get residual(){return this.energy()-this.initialEnergy-this.motorWork-this.airWork-this.externalWork+this.dampingLoss}
 energy(){
  const {y,z,spec:{inertia:J,eccentricity:U}}=this
  let v=inner(this.weight,y.q)+.5*J*this.omega**2-U*Math.cos(this.angle)*this.omega*inner(this.tip,z.v)
  for(let i=0;i<y.q.length;i++)v+=.5*(this.stiffness[i]*(y.q[i]**2+z.q[i]**2)+y.v[i]**2+z.v[i]**2)
  return v
 }
 expanded(axis:PlaneState,field:'q'|'v'|'a'='q'){
  const u=vec(this.beam.size)
  this.modes.forEach((m,i)=>axpy(u,axis[field][i],m.shape))
  return u
 }
 /** Solve the rank-one angular coupling. F is held constant across a
  * substep. The balanced case U=0 reduces to implicit midpoint. */
 step(h:number,F:RotorLoading){
  const {shaft,drag,thrust,lateral=0}=F
  if(!(h>0&&Number.isFinite(h+shaft+drag+thrust+lateral)))throw Error('Invalid excitation')
  const {angle,omega,spec:{eccentricity:U,inertia:J},y,z,weight,stiffness:K,damping:D,tip:d,slope:s,inv,freeZ}=this
  let free=0,coupling=0
  for(let i=0;i<d.length;i++){
   const k=K[i],p=D[i]+.5*h*k
   const a=inv[i]=1/(1+.5*h*p)
   y.dv[i]=h*a*(d[i]*thrust-weight[i]-p*y.v[i]-k*y.q[i])
   freeZ[i]=h*a*(s[i]*shaft+d[i]*lateral-p*z.v[i]-k*z.q[i])
   free+=d[i]*freeZ[i];coupling+=d[i]*d[i]*a
  }
  const L=h*(shaft-drag),u0=Math.cos(angle)*omega
  let dw=L/J,delta=0,impulse=0
  for(let j=0;j<32;j++){
   delta=h*(omega+.5*dw)
   const u1=Math.cos(angle+delta)*(omega+dw)
   impulse=U*(u1-u0)
   const mid=angle+.5*delta
   const thetaWeight=Math.cos(mid)*Math.cos(.5*delta)-.25*h*dw*Math.sin(mid)*sinc(.5*delta)
   const next=(L+U*thetaWeight*(free+coupling*impulse))/J
   const residual=Math.abs(next-dw)
   if(residual<=2e-13*Math.max(1,Math.abs(dw))){
    this.spinResidual=residual;this.iterations=j+1
    break
   }
   if(j===31||!Number.isFinite(next))throw Error('Rotor coupling failed; reduce step')
   dw=next
  }
  let dy=0,dz=0,yaw=0,loss=0
  for(let i=0;i<d.length;i++){
   z.dv[i]=freeZ[i]+d[i]*inv[i]*impulse
   const vy=y.v[i]+.5*y.dv[i],vz=z.v[i]+.5*z.dv[i]
   dy+=d[i]*vy;dz+=d[i]*vz;yaw+=s[i]*vz;loss+=D[i]*(vy*vy+vz*vz)
   y.q[i]+=h*vy;z.q[i]+=h*vz
   y.v[i]+=y.dv[i];z.v[i]+=z.dv[i]
   y.a[i]=y.dv[i]/h;z.a[i]=z.dv[i]/h
  }
  this.alpha=dw/h;this.omega+=dw;this.angle=(angle+delta)%(2*Math.PI);this.time+=h
  this.dampingLoss+=h*loss;this.motorWork+=shaft*(delta+h*yaw);this.airWork+=h*thrust*dy-drag*delta;this.externalWork+=lateral*dz*h
 }
}
