import {type V,zero,clamp} from '../math/linear.ts'
import {vec,inner,type Vec} from '../math/sparse.ts'
import type {Seed,InitVelocity} from './liquid.ts'
import type {Region} from './mac.ts'
import {Neighbors} from './neighbors.ts'
import {pointState} from './state.ts'

export type SphSpec={
 method:'wcsph'|'dfsph';rho:number;nu:number;ratio:number;cfl:number
 sound:number;iterations:number;tolerance:number;freeSurface:number
}
export const sphWater:SphSpec={method:'dfsph',rho:998.2,nu:1.004e-6,ratio:2.4,cfl:.31,sound:32,
 iterations:48,tolerance:1e-4,freeSurface:.93}
type Correction={iterations:number,residual:number,mean:number,work:number}
const clear=():Correction=>({iterations:0,residual:0,mean:0,work:0})
/** Uniform-mass SPH, static rectangular tank in its translating frame.
 * WCSPH uses a Tait-type equation, DFSPH projects density and compression
 * separately using projected Gauss-Seidel on the exact summation Jacobian. */
export class SPH{
 count:number;x:Vec;v:Vec;particleMass:number;volume:number;pitch:number
 pressure:Vec;speed:Vec;curl:Vec;spec:SphSpec;neighbors:Neighbors
 wall:Vec;multiplier:Vec;acc:Vec;time=0;steps=0;maxSpeed=0;maxOver=0;maxRate=0;maxResidual=0;failed=0
 hits=0;pressureWork=0;viscousLoss=0;wallLoss=0;bodyWork=0
 density=clear();compression=clear()
 constructor(region:Region,spec:SphSpec,seed:Seed,velocity:InitVelocity=zero){
  const {dx,lo,cells}=region
  if(!(dx>0&&Number.isFinite(dx)&&cells.every(n=>Number.isInteger(n)&&n>0)&&cells[0]*cells[1]*cells[2]<2000000&&spec.rho>0&&spec.nu>=0&&spec.ratio>=1.5&&spec.ratio<=4&&spec.sound>0&&spec.cfl>0&&spec.cfl<=.45&&spec.freeSurface>=0&&spec.freeSurface<=1&&Number.isInteger(spec.iterations)&&spec.iterations>0&&spec.tolerance>0))throw Error('Invalid SPH configuration')
  const pos:number[]=[],vel:number[]=[]
  for(let k=0;k<cells[2];k++)for(let j=0;j<cells[1];j++)for(let i=0;i<cells[0];i++){
   const x=lo[0]+dx*(i+.5),y=lo[1]+dx*(j+.5),z=lo[2]+dx*(k+.5)
   if(!seed(x,y,z))continue
   pos.push(x,y,z);vel.push(...velocity(x,y,z))
  }
  const n=this.count=pos.length/3
  if(!n)throw Error('Empty SPH domain')
  this.spec={...spec}
  this.pitch=dx;this.particleMass=dx**3*spec.rho;this.volume=dx**3*n
  this.x=Float64Array.from(pos);this.v=Float64Array.from(vel)
  this.wall=vec(3*n);this.acc=vec(3*n);this.pressure=vec(n);this.speed=vec(n);this.curl=vec(n);this.multiplier=vec(n)
  this.neighbors=new Neighbors(region,n,spec.ratio)
  this.neighbors.build(this.x)
  this.measure()
 }
 measure(){
  const {neighbors:a,count:n,v,speed}=this
  let over=0,rate=0,max=0
  for(let i=0;i<n;i++){
   const p=i*3
   speed[i]=Math.hypot(v[p],v[p+1],v[p+2])
   max=Math.max(max,speed[i])
   over=Math.max(over,a.eta[i]-1)
   if(a.eta[i]>=this.spec.freeSurface)rate=Math.max(rate,a.rate(i,v))
  }
  this.maxSpeed=max;this.maxOver=over;this.maxRate=rate
  if(!Number.isFinite(max+over+rate))throw Error('SPH state is nonfinite')
 }
 kinetic(){return .5*this.particleMass*inner(this.v,this.v)}
 /** Integral of p/(ρ₀η²) dη. The DF branch is the energy associated
  * with the implicit density penalty, separate from rate projection. */
 compressionEnergy(){
  const {spec,neighbors:{eta}}=this
  let energy=0
  for(const r of eta)if(r>1)energy+=spec.method==='wcsph'?((r**6-1)/6+1/r-1)/7:.5*(r-1)**2
  return energy*spec.sound**2*this.particleMass
 }
 /** Restrict compression only. Expansion into a free surface has no
  * tensile pressure. Residuals are dimensionless (rates multiplied by h). */
 correct(h:number,density:boolean):Correction{
  const {neighbors:a,count:n,multiplier:l,spec,v}=this,{eta,diag}=a
  const start=this.kinetic()
  const {x,wall}=this
  const radius=.5*this.pitch
  l.fill(0);wall.fill(0)
  const boundary=()=>{
   for(let j=0;j<3*n;j++){
    const k=j%3,dl=a.lo[k]+radius-x[j],dr=a.hi[k]-radius-x[j]
    const u=v[j]-wall[j]
    const bounded=density?clamp(u,dl/h,dr/h):clamp(u,dl>=-1e-12?0:-Infinity,dr<=1e-12?0:Infinity)
    wall[j]=bounded-u;v[j]=bounded
   }
  }
  boundary()
  let iterations=0,residual=0,mean=0
  // λ = c² h (η - 1 + h J v)⁺. Finite numerical sound speed prevents
  // arbitrarily large correction impulses on tiny CFL remainder steps.
  const compliance=density?1/(h*spec.sound)**2:0
  const bias=(i:number)=>density?(eta[i]-1)/h:0
  const skip=(i:number)=>(!density&&eta[i]<spec.freeSurface)||diag[i]<1e-16
  for(;iterations<spec.iterations;){
   const reverse=(iterations&1)>0
   for(let j=0;j<n;j++){
    const i=reverse?n-1-j:j
    if(skip(i))continue
    const r=a.rate(i,v)+bias(i)-compliance*l[i]
    const dl=Math.max(-l[i],r/(diag[i]+compliance))
    if(!dl)continue
    l[i]+=dl;a.accumulate(i,-dl,v)
   }
   boundary()
   iterations++
   residual=mean=0
   for(let i=0;i<n;i++){
    if(skip(i))continue
    const r=(a.rate(i,v)+bias(i)-compliance*l[i])*h
    const e=l[i]>0?Math.abs(r):Math.max(0,r)
    residual=Math.max(residual,e);mean+=e/n
   }
   if(residual<=spec.tolerance)break
  }
  for(let i=0;i<n;i++)this.pressure[i]+=l[i]*spec.rho*eta[i]*eta[i]/h
  if(density)for(let j=0;j<wall.length;j++)if(Math.abs(wall[j])>1e-10)this.hits++
  if(residual>spec.tolerance)this.failed++
  this.maxResidual=Math.max(this.maxResidual,residual)
  const work=this.kinetic()-start
  this.pressureWork+=work
  return {iterations,residual,mean,work}
 }
 tait(h:number){
  const {neighbors:a,pressure:p,spec:{rho,sound},v}=this
  const start=this.kinetic(),B=rho*sound*sound/7
  for(let i=0;i<this.count;i++){
   const r=a.eta[i]
   p[i]=B*Math.max(0,r**7-1)
   if(p[i])a.accumulate(i,-h*p[i]/(rho*r*r),v)
  }
  this.pressureWork+=this.kinetic()-start
 }
 step(h:number,g:V){
  const {count:n,x,v,spec,neighbors:a,acc,pitch:d,particleMass:m}=this
  a.transport(x,v,spec.nu,acc,this.curl)
  for(let j=0;j<3*n;j++){
   const u=h*acc[j]
   this.viscousLoss-=m*u*(v[j]+.5*u)
   v[j]+=u+h*g[j%3]
  }
  this.pressure.fill(0)
  if(spec.method==='dfsph')this.density=this.correct(h,true)
  else this.tait(h)
  for(let j=0;j<3*n;j++){
   const k=j%3,y=x[j]+h*v[j]
   const bound=clamp(y,a.lo[k]+.5*d,a.hi[k]-.5*d)
   if(Math.abs(bound-y)>1e-12){this.hits++;this.wallLoss+=.5*m*v[j]**2;v[j]=0}
   this.bodyWork+=m*g[k]*(bound-x[j]);x[j]=bound
  }
  a.build(x)
  if(spec.method==='dfsph')this.compression=this.correct(h,false)
  this.time+=h;this.steps++;this.measure()
 }
 advance(dt:number,g:V){
  const {spec,pitch:d}=this,gravity=Math.hypot(...g)
  let count=0
  for(let t=dt;t>1e-14;){
   const c=spec.method==='wcsph'?spec.sound*Math.max(1,(1+this.maxOver)**3):0
   const stable=spec.cfl*d/(c+this.maxSpeed+Math.sqrt(d*gravity)+1e-12)
   const h=Math.min(stable,t,.04*d*d/spec.nu)
   if(++count>4096||!(h>0))throw Error('SPH substep budget exceeded')
   this.step(h,g)
   t-=h
  }
  this.neighbors.transport(this.x,this.v,0,this.acc,this.curl)
  return count
 }
 state(gravity:V){return pointState(this,gravity,this.spec.rho,this.pitch,this.neighbors.hi[0])}
}
