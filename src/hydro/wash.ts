import {clamp,unit,scale,type V} from '../math/linear.ts'
import {type SurfaceSpec} from './sea.ts'
import {diameter} from './propulsion.ts'

/** One-way near-wake diagnostic. Advect actuator impulse in spreading
 * Gaussian sections using the relative jet speed and ambient current.
 * There is no second thrust on the vehicle and no periodic wrapping. */
export const jetPeriod=1/40
export const jetAge=4
export const stride=10
export const washBudget=(Math.ceil(jetAge/jetPeriod)+2)*2*stride*4
export const width0=diameter/Math.sqrt(8)
const spread=.095,decay=1.2,airLife=.64,rise=.18
type Packet={
 source:number;bin:number;impulse:number;time:number;x:number;z:number;depth:number
 jx:number;jy:number;jz:number;energy:number;air:number
}
export function spreadJet(v:number,t:number){
 // U σ = U0 σ0, dσ/dx = α and dx/dt = U.
 const s=Math.sqrt(1+2*spread*v*t/width0)
 return {sigma:width0*s,distance:2*v*t/(1+s),speed:v/s}
}
export class PropellerWash{
 surface:SurfaceSpec
 private list:Packet[]=[]
 private last:(Packet|undefined)[]=[]
 input=[0,0]
 entrained=0
 constructor(s:SurfaceSpec){this.surface=s}
 release(i:number,t:number,h:number,p:V,depth:number,axis:V,force:number,jet:number,wet:number){
  const dt=t+.5*h,J=Math.abs(force)*h
  if(!J||!wet||!jet||!h)return
  const bin=Math.floor(dt/jetPeriod)
  let q=this.last[i]
  if(!q||q.bin!==bin){
   q=this.last[i]={source:i,bin,impulse:0,time:0,x:0,z:0,depth:0,jx:0,jy:0,jz:0,energy:0,air:0}
   this.list.push(q)
  }
  const work=.5*J*Math.abs(jet)
  const v=scale(unit(axis),-Math.sign(force)*J)
  q.impulse+=J;q.time+=J*dt;q.x+=J*p[0];q.z+=J*p[2]
  q.depth+=J*Math.max(0,depth)
  q.jx+=v[0];q.jy+=v[1];q.jz+=v[2]
  q.energy+=work;this.input[i]+=work
  // Air exposure is possible only at an intersected disk. The 4% gas
  // entrainment factor is a sensitivity assumption, not a measured rate.
  const gas=.04*wet*(1-wet)*Math.PI*diameter*diameter*.25*Math.abs(jet)*h
  q.air+=gas;this.entrained+=gas
 }
 trim(t:number){
  while(this.list.length&&t-(this.list[0].bin+1)*jetPeriod>=jetAge)this.list.shift()
 }
 /** Frozen per-record state. Replays are independent of rendering cadence.
  * [x,z,submergence,σ, Jx,Jz, TKE, dispersed air volume, age, source]. */
 frame(t:number){
  const {current,depth}=this.surface
  const a=new Float32Array(stride*this.list.length)
  let k=0
  for(const q of this.list){
   const age=t-q.time/q.impulse
   if(age<0||age>=jetAge)continue
   const v0=2*q.energy/q.impulse
   const w=spreadJet(v0,age),d=unit([q.jx,q.jy,q.jz])
   const x=q.x/q.impulse+current[0]*age+w.distance*d[0]
   const z=q.z/q.impulse+current[2]*age+w.distance*d[2]
   const y=clamp(q.depth/q.impulse-w.distance*d[1],0,depth)
   const dissipation=.42*q.energy*(1-w.speed/v0)*Math.exp(-age/decay)
   const air=q.air*Math.exp(-age/airLife)
   a.set([x,z,y,w.sigma,q.jx,q.jz,dissipation,air,age,q.source],k)
   k+=stride
  }
  return k===a.length?a:a.subarray(0,k)
 }
}
/** Vertical Neumann image sum between bed and free surface. The omitted
 * tail is beyond eight standard deviations for 0 <= level,depth <= water. */
export function levelKernel(depth:number,sigma:number,water:number,level=0){
 const limit=Math.ceil(4*sigma/water)
 let sum=0
 for(let j=-limit;j<=limit;j++){
  const d=depth+2*j*water
  if(!level)sum+=2*Math.exp(-.5*(d/sigma)**2)
  else sum+=Math.exp(-.5*((d-level)/sigma)**2)+Math.exp(-.5*((d+level)/sigma)**2)
 }
 return sum/(Math.sqrt(2*Math.PI)*sigma)
}
export const washSlice=.15
export const speedLimit=(deep:boolean)=>deep?1.6:.16
export const jetView=(mode:string)=>mode==='wash'||mode==='jet'
export const washExtent=9.6
export const washSize=288
/** World-aligned reconstruction of the Gaussian packets. Sample centres
 * are half a cell from the lower edge. Unclipped SI values are retained
 * independently from the 8-bit display texture. */
export class SurfaceWash{
 n:number;dx:number;x0=0;z0=0
 vx:Float32Array;vz:Float32Array;k:Float32Array;air:Float32Array
 data:Uint8Array
 private kernel:Float64Array
 private sources?:{a:Float32Array;s:SurfaceSpec;level:number}
 constructor(n=washSize,extent=washExtent){
  const count=n*n
  this.n=n;this.dx=extent/n
  this.vx=new Float32Array(count);this.vz=new Float32Array(count)
  this.k=new Float32Array(count);this.air=new Float32Array(count)
  this.kernel=new Float64Array(n)
  this.data=new Uint8Array(4*count)
 }
 fill(a:Float32Array,center:V,s:SurfaceSpec,level=0){
  if(!(level>=0&&level<=s.depth))throw RangeError('射流切面超过水深')
  this.sources={a,s,level}
  const {vx,vz,k,air,n,dx,kernel}=this
  const x0=this.x0=(Math.round(center[0]/dx)-n/2)*dx
  const z0=this.z0=(Math.round(center[2]/dx)-n/2)*dx
  vx.fill(0);vz.fill(0);k.fill(0);air.fill(0)
  for(let i=0;i<a.length;i+=stride){
   const x=(a[i]-x0)/dx-.5,z=(a[i+1]-z0)/dx-.5,depth=a[i+2],sigma=a[i+3]
   const y=levelKernel(depth,sigma,s.depth,level)/(2*Math.PI*sigma*sigma)
   const bubbles=a[i+7]?a[i+7]*levelKernel(Math.max(0,depth-rise*a[i+8]),sigma,s.depth,level)/(2*Math.PI*sigma*sigma):0
   const jx=y*a[i+4]/s.rho,jz=y*a[i+5]/s.rho,E=y*a[i+6]/s.rho
   const r=4.5*sigma/dx,p=-.5*dx*dx/(sigma*sigma)
   const u0=Math.max(0,Math.ceil(x-r)),v0=Math.max(0,Math.ceil(z-r)),u1=Math.min(n-1,x+r),v1=Math.min(n-1,z+r)
   for(let u=u0;u<=u1;u++)kernel[u]=Math.exp(p*(u-x)*(u-x))
   for(let v=v0;v<=v1;v++){
    const row=Math.exp(p*(v-z)*(v-z))
    for(let u=u0,j=v*n+u;u<=u1;u++,j++){
     const m=row*kernel[u]
     vx[j]+=m*jx;vz[j]+=m*jz;k[j]+=m*E;air[j]+=m*bubbles
    }
   }
  }
 }
 /** Point interrogation uses the continuous packets, avoiding phase bias
  * from a narrow jet crossing texels. The VTK plane uses cell centres. */
 probe(x:number,z:number){
  if(!this.sources||x<this.x0||x>=this.x0+this.n*this.dx||z<this.z0||z>=this.z0+this.n*this.dx)return
  const {a,s,level}=this.sources
  let ux=0,uz=0,energy=0,air=0
  for(let i=0;i<a.length;i+=stride){
   const dx=x-a[i],dz=z-a[i+1],depth=a[i+2],sigma=a[i+3],r=sigma*sigma
   const g=Math.exp(-.5*(dx*dx+dz*dz)/r)/(2*Math.PI*r)
   const v=g*levelKernel(depth,sigma,s.depth,level)/s.rho
   ux+=v*a[i+4];uz+=v*a[i+5];energy+=v*a[i+6]
   if(a[i+7])air+=g*a[i+7]*levelKernel(Math.max(0,depth-rise*a[i+8]),sigma,s.depth,level)
  }
  return {ux,uz,speed:Math.hypot(ux,uz),energy,air}
 }
 interpolate(x:number,z:number){
  const {n,vx,vz,k,air}=this
  const u=(x-this.x0)/this.dx-.5,v=(z-this.z0)/this.dx-.5
  if(!(u>=0&&v>=0&&u<n-1&&v<n-1))return
  const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,p=j*n+i
  const bilinear=(d:Float32Array)=>(1-b)*(d[p]*(1-a)+a*d[p+1])+b*(d[p+n]*(1-a)+a*d[p+n+1])
  const ux=bilinear(vx),uz=bilinear(vz)
  return {ux,uz,speed:Math.hypot(ux,uz),energy:bilinear(k),air:bilinear(air)}
 }
 /** R turbulent speed, G optically active air, B mean speed. */
 display(deep=false){
  const limit=speedLimit(deep)
  const {data:d,k,vx,vz,air}=this
  for(let i=0,j=0;i<k.length;i++,j+=4){
   if(k[i]+air[i]===0&&vx[i]===0&&vz[i]===0){d[j]=d[j+1]=d[j+2]=d[j+3]=0;continue}
   d[j]=Math.round(255*Math.min(1,2*Math.sqrt(2*k[i]/3)))
   d[j+1]=Math.round(255*(1-Math.exp(-16*air[i])))
   d[j+2]=Math.round(255*Math.min(1,Math.sqrt(vx[i]*vx[i]+vz[i]*vz[i])/limit))
   d[j+3]=255
  }
  return d
 }
}

/** Two water-relative planes. x varies fastest, then y, then z (VTK).
 * A single frame is recomputed in SI without display clamping. */
export function* washVtk(a:Float32Array,center:V,s:SurfaceSpec,time:number){
 const layers=[washSlice,0].map(level=>{
  const field=new SurfaceWash()
  field.fill(a,center,s,level)
  return field
 })
 const {n,x0,z0,dx}=layers[0]
 yield ['# vtk DataFile Version 3.0','Propulsor diagnostic - SI - y relative to surface - '+time+' s','ASCII',
  'DATASET STRUCTURED_POINTS','DIMENSIONS '+n+' 2 '+n,'ORIGIN '+[x0+.5*dx,-washSlice,z0+.5*dx].join(' '),
  'SPACING '+[dx,washSlice,dx].join(' '),'POINT_DATA '+(n*n*2)].join('\n')+'\n'
 for(const key of ['v','k','air'] as const){
  yield key==='v'?'VECTORS jet_horizontal_m_s float\n':
   'SCALARS '+(key==='k'?'turbulent_energy_m2_s2':'gas_volume_fraction')+' float 1\nLOOKUP_TABLE default\n'
  for(let j=0;j<n;j++)for(const f of layers){
   const lines=[]
   for(let i=j*n;i<(j+1)*n;i++)lines.push(key==='v'?f.vx[i]+' 0 '+f.vz[i]:f[key][i])
   yield lines.join('\n')+'\n'
  }
 }
}
