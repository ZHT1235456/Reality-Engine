import {type V} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'
import {MAC,WET,WALL,faces,type Faces,type Projection,type Region} from './mac.ts'
import {MixturePressure} from './mixture-pressure.ts'
import {GeometricTransport} from './transport.ts'
import {wallFraction} from './plic.ts'

export type MixtureOptions={
 water:number;air:number;nu:number;airNu:number;cfl:number;tolerance:number;iterations:number
}
export const waterAir:MixtureOptions={water:998.2,air:1.204,nu:1.004e-6,airNu:1.5e-5,cfl:.32,tolerance:2e-10,iterations:240}
type Initial=(center:V,dx:number)=>number
/** Optional conservative interface forcing. Projection operates on a
 * reduced pressure when hydrostatic and capillary gradients are removed.
 * Restore the physical gauge before publishing any fields. */
export interface InterfacialLoad{
 limit(s:TwoPhase):number
 accelerate(s:TwoPhase,dt:number,body:V):void
 recover(s:TwoPhase,body:V):void
}
export class TwoPhase{
 boundary?:InterfacialLoad
 readonly spec:MixtureOptions
 readonly m:MAC
 readonly f:Vec
 readonly rho:Vec
 readonly mu:Vec
 readonly stress:Faces
 readonly solver:MixturePressure
 readonly transport:GeometricTransport
 readonly volume0:number
 readonly cell:number
 steps=0;time=0;iterations=0
 maxSpeed=0;maxResidual=0;maxDivergence=0
 projection?:Projection
 viscousLoss=0;pressureWork=0;bodyWork=0;transportWork=0;initialEnergy=0
 constructor(box:Region,initial:Initial,spec:Partial<MixtureOptions>={}){
  const o=this.spec={...waterAir,...spec}
  if(!Object.values(o).every(Number.isFinite)||!(o.water>=o.air&&o.air>0&&o.nu>=0&&o.airNu>=0&&o.cfl>0&&o.cfl<=.48&&o.tolerance>0&&o.tolerance<1&&o.iterations>0))throw Error('Invalid fluid pair')
  const m=this.m=new MAC(box)
  const f=this.f=vec(m.n)
  this.mu=vec(m.n);this.rho=vec(m.n);this.stress=faces(m.n)
  this.cell=m.dx**m.dim
  for(const i of m.cells){
   m.kind[i]=WET
   const c=initial(m.center(i),m.dx)
   if(!(c>=0&&c<=1))throw Error('Invalid initial fraction')
   f[i]=c
  }
  this.volume0=this.volume()
  this.solver=new MixturePressure(m)
  this.transport=new GeometricTransport(m,this.solver.internal)
  this.properties()
 }
 volume(){let sum=0;for(const i of this.m.cells)sum+=this.f[i];return sum*this.cell}
 properties(){
  const {m,rho,mu,f,spec:{water,air,nu,airNu}}=this
  for(let j=0;j<m.cells.length;j++){
   const i=m.cells[j]
   rho[i]=air+(water-air)*f[i]
   mu[i]=air*airNu+(water*nu-air*airNu)*f[i]
  }
 }
 kinetic(){
  const {m,rho,solver:{internal}}=this
  let e=0
  for(let d=0;d<m.dim;d++){
   const s=m.pitch[d],v=m.v[d],a=internal[d]
   for(let j=0;j<a.length;j++){
    const i=a[j]
    e+=(rho[i-s]+rho[i])*v[i]**2
   }
  }
  return .25*this.cell*e
 }
 /** Symmetric Newtonian stress. Zero normal velocity, zero shear at a
  * stationary wall. Each normal or edge shear impulse is applied as a pair. */
 private diffuse(dt:number){
  if(!this.spec.nu&&!this.spec.airNu)return
  const {m,mu,rho,stress,solver:{internal}}=this
  const {dim,pitch,kind,v,cells}=m
  for(let d=0;d<dim;d++)stress[d].fill(0)
  for(let d=0;d<dim;d++){
   const s=pitch[d],u=v[d],x=stress[d]
   for(let j=0;j<cells.length;j++){
    const i=cells[j],q=2*mu[i]*(u[i+s]-u[i])
    x[i]+=q;x[i+s]-=q
   }
   for(let b=d+1;b<dim;b++){
    const a=pitch[b],w=v[b],y=stress[b],list=internal[d]
    for(let j=0;j<list.length;j++){
     const i=list[j]
     if(kind[i-a]===WALL||d===0&&m.barrierX?.[i-a])continue
     const viscosity=4/(1/mu[i]+1/mu[i-a]+1/mu[i-s]+1/mu[i-s-a])
     const q=viscosity*(u[i]-u[i-a]+w[i]-w[i-s])
     x[i]-=q;x[i-a]+=q;y[i]-=q;y[i-s]+=q
    }
   }
  }
  const factor=2*dt/(m.dx*m.dx)
  for(let d=0;d<dim;d++){
   const s=pitch[d],x=stress[d],u=v[d],list=internal[d]
   for(let j=0;j<list.length;j++){
    const i=list[j]
    u[i]+=factor*x[i]/(rho[i]+rho[i-s])
   }
  }
 }
 step(dt:number,g:V){
  const {m,spec:o,solver,transport,f,rho}=this
  if(!(dt>0&&Number.isFinite(dt))||!g.every(Number.isFinite))throw Error('Invalid flow step')
  const start=this.kinetic()
  if(!this.steps)this.initialEnergy=start
  transport.advance(f,o.water,o.air,dt)
  this.properties()
  const remapped=this.kinetic()
  this.transportWork+=remapped-start
  this.diffuse(dt)
  const viscous=this.kinetic()
  this.viscousLoss+=remapped-viscous
  if(this.boundary)this.boundary.accelerate(this,dt,g)
  else for(let d=0;d<m.dim;d++){
   const list=solver.internal[d],u=m.v[d],a=dt*g[d]
   for(let j=0;j<list.length;j++)u[list[j]]+=a
  }
  this.bodyWork+=this.kinetic()-viscous
  const p=this.projection=solver.project(dt,rho,o.tolerance,o.iterations)
  this.boundary?.recover(this,g)
  this.pressureWork+=p.work;this.iterations+=p.iterations
  this.maxResidual=Math.max(this.maxResidual,p.relative)
  this.maxDivergence=Math.max(this.maxDivergence,p.max)
  this.maxSpeed=this.maximum();this.time+=dt;this.steps++
 }
 maximum(){
  const {m,solver:{internal}}=this
  let max=0
  for(let d=0;d<m.dim;d++){
   const list=internal[d],v=m.v[d]
   for(let j=0;j<list.length;j++)max=Math.max(max,Math.abs(v[list[j]]))
  }
  return max
 }
 advance(dt:number,g:V){
  if(!(dt>0&&Number.isFinite(dt)))throw Error('Invalid flow interval')
  const {spec:o,m}=this,dx=m.dx,gravity=Math.hypot(...g)
  const viscous=.045*dx*dx/Math.max(o.nu,o.airNu,1e-18)
  const surface=this.boundary?.limit(this)??Infinity
  if(!(surface>0))throw Error('Invalid surface stress step')
  let sub=0
  this.maxSpeed=this.maximum()
  for(let t=dt;t>1e-14;){
   const u=this.maxSpeed
   const courant=2*o.cfl*dx/Math.max(1e-12,u+Math.sqrt(u*u+4*gravity*o.cfl*dx))
   const maxStep=Math.min(viscous,courant,surface)
   // Avoid a vanishing last interval when a contact-line rate is
   // obtained from a finite difference in the column integrals.
   const dt0=this.boundary?t/Math.ceil(t/maxStep):Math.min(t,maxStep)
   if(!(dt0>0)||++sub>1024)throw Error('Two-phase CFL substep limit')
   this.step(dt0,g);t-=dt0
  }
  return sub
 }
 wetted(n=this.transport.interface.reconstruct(this.f)){
  const {m,f}=this
  const area=m.dx**(m.dim-1),v=[0,0,0,0,0,0]
  for(let j=0;j<m.cells.length;j++){
   const i=m.cells[j]
   for(let d=0;d<m.dim;d++){
    if(m.kind[i-m.pitch[d]]===WALL)v[2*d]+=area*wallFraction(f[i],n[0][i],n[1][i],n[2][i],d,false)
    if(m.kind[i+m.pitch[d]]===WALL)v[2*d+1]+=area*wallFraction(f[i],n[0][i],n[1][i],n[2][i],d,true)
   }
  }
  return v
 }
}
