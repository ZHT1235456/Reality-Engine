import {type Air,type Grain,type Flight,hop,apparentGravity} from '../fluid/grain.ts'
import {type V,zero,rotate,Z,add,scale,plus,norm2,sub,dot,clamp} from '../math/linear.ts'
import {property} from '../materials/database.ts'
import type {Terrain} from '../environment/terrain.ts'
import {terrainHeight} from '../environment/terrain.ts'
import type {WheelContact} from './contact.ts'
import {rollingContact} from './lug-contact.ts'

// Nominal mineral density, with independently specified packing. Size
// classes, fractions, scattering, release efficiency and packing are
// sensitivity parameters, not measurements on this field vehicle.
export const grains={
 rho:2650,porosity:.4,
 bins:[{diameter:90e-6,fraction:.12},{diameter:190e-6,fraction:.53},{diameter:410e-6,fraction:.35}],
 retention:.82,scatter:.34,workShare:.002,impulseShare:.01,rate:60
}
const bulkDensity=grains.rho*(1-grains.porosity)
export const airViscosity=property('air','viscosity')
export const parcelFields=['x_m','y_m','z_m','vx_m_s','vy_m_s','vz_m_s','mass_kg','diameter_m','age_s','width_m','wheel','id','clearance_m']
export const parcelStride=parcelFields.length
type Source={volume:number;work:number;normal:number}
type Packet=Grain&Flight&{id:number;mass:number;time:number;wheel:number;spread:number;initial:number;clearance:number}
function empty():Source{return {volume:0,work:0,normal:0}}
function gap(bed:Terrain,x:V){
 return x[1]-terrainHeight(bed.spec,x[0],x[2])+bed.sand!.depth(x[0],x[2])
}
export function opticalArea(mass:number,diameter:number,density=grains.rho){
 // Qext ≈ 2 for a geometric sphere much larger than visible wavelengths.
 return 3*mass/(density*diameter)
}

/** First flight only. The rolling vehicle drives a dilute tracer phase
 * through a budgeted share of irreversible bed work. No second tire
 * impulse, no imposed trajectory and no adjustment of wheel velocity. */
export class Saltation{
 private road:Terrain
 private budget:Source[]=[]
 private next=1/grains.rate
 private emitted=0
 private fraction:number
 active:Packet[]=[]
 time=0
 launched=0;landed=0;spent=0;recovered=0
 windWork=0;gravityWork=0;dragLoss=0
 sourceBudget=0;sourceMass=0
 pressureImpulse=0;ejectImpulse=0
 peakRe=0;peakClearance=0;longest=0
 momentum=zero();weight=zero();drag=zero();rest=zero()
 constructor(road:Terrain,fraction:number){
  if(!road.sand||!(fraction>0&&fraction<=1))throw Error('扬砂需要可压密的砂层和有效动员比例')
  this.road=road;this.fraction=fraction
 }
 collect(contacts:WheelContact[]){
  for(let i=0;i<contacts.length;i++){
   const c=contacts[i],q=this.budget[i]??=empty()
   if(!(c.load>0&&c.compacted>0))continue
   q.volume+=c.compacted
   q.work+=c.pressWork+c.rubWork
   q.normal+=c.jn
  }
 }
 private release(k:WheelContact,i:number,q:Source,h:number){
  const max=q.volume*this.fraction*bulkDensity,E=grains.workShare*q.work
  this.sourceMass+=max;this.sourceBudget+=E
  this.pressureImpulse+=grains.impulseShare*q.normal
  const a=k.guide,spin=a.spin,n=k.normal
  if(!(max>0&&E>0&&k.load>0&&k.bed&&Math.abs(spin)>0))return
  if(!rollingContact(this.road,rotate(k.body.q,Z)))return
  // A grain carried around the trailing edge is released tangentially.
  // Determine the trailing half-chord from compression and sinkage.
  const R=k.tire.R,d=clamp(k.compression+k.bed.dz,0,.45*R)
  const L=Math.sqrt((2*R-d)*d),x=plus(plus(a.hub,n,d-R),k.forward,-Math.sign(spin)*L)
  const v=k.body.velocityAt(x),up=dot(n,v)
  if(up<=0)return
  // Symmetric lateral scattering redistributes part of the upward
  // velocity. The pair has no added net cross-track momentum.
  const C=grains.scatter,S=Math.sqrt(1-C*C)
  const speed=scale(plus(v,n,up*(S-1)),grains.retention)
  const lateral=C*up*grains.retention
  const meanSquare=norm2(speed)+lateral*lateral
  if(meanSquare<1e-12)return
  const m=Math.min(max,2*E/meanSquare,grains.impulseShare*q.normal/Math.sqrt(meanSquare))
  const sigmaX=h*dot(k.body.velocityAt(a.hub),k.forward)/Math.sqrt(12)
  const sigmaZ=k.tire.width/(2*Math.sqrt(12))
  // Isotropic display covariance of a finite emission interval. It is
  // not used as an external force or as a lifetime for the parcels.
  const initial=.5*(sigmaX**2+sigmaZ**2),spread=.12**2*meanSquare
  for(const sign of [-1,1]){
   const seed=plus(x,k.side,sign*k.tire.width/(2*Math.sqrt(3)))
   seed[1]-=gap(this.road,seed)
   const u=plus(speed,k.side,sign*lateral)
   if(dot(u,n)<=0)continue
   for(const {diameter,fraction} of grains.bins){
    const mass=.5*m*fraction
    this.active.push({x:seed,v:u,diameter,rho:grains.rho,id:++this.emitted,mass,wheel:i,spread,initial,time:0,clearance:0})
    this.launched+=mass;this.spent+=.5*mass*norm2(u)
    this.ejectImpulse+=mass*Math.sqrt(norm2(u));this.momentum=plus(this.momentum,u,mass)
   }
  }
 }
 /** Stop at the first bracketed crossing on the frozen bed. Substeps are
  * bounded in time and by horizontal travel relative to grid spacing. */
 private move(p:Packet,a:Air,dt:number){
  const g=apparentGravity(p,a),half=this.road.sand!.spec.dx*.5
  let left=dt
  while(left>1e-12){
   const speed=Math.sqrt(p.v[0]*p.v[0]+p.v[2]*p.v[2])
   const travel=p.clearance>2*half?Math.min(.025,.5*p.clearance):half
   let h=Math.min(left,1/180,travel/Math.max(.01,speed))
   let out=hop(p,p,a,h),dy=gap(this.road,out.x)
   const hit=dy<=0
   if(hit){
    let lo=0,hi=h
    for(let k=0;k<18;k++){
     const q=.5*(lo+hi),s=hop(p,p,a,q)
     if(gap(this.road,s.x)>0)lo=q;else hi=q
    }
    h=.5*(lo+hi);out=hop(p,p,a,h)
    dy=gap(this.road,out.x)
   }
   const m=p.mass
   this.windWork+=m*out.wind;this.dragLoss+=m*out.loss
   this.gravityWork-=m*g*(out.x[1]-p.x[1])
   this.drag=plus(this.drag,out.drag,m);this.weight[1]-=m*g*h
   this.peakRe=Math.max(this.peakRe,out.re)
   p.time+=h;left-=h
   p.v=out.v;p.x=out.x;p.clearance=dy
   this.peakClearance=Math.max(this.peakClearance,dy);this.longest=Math.max(this.longest,p.time)
   if(hit){
    this.landed+=m;this.recovered+=.5*m*norm2(p.v)
    this.rest=plus(this.rest,p.v,m)
    return false
   }
  }
  return true
 }
 step(contacts:WheelContact[],a:Air,dt:number){
  let keep=0
  for(let i=0;i<this.active.length;i++){
   const p=this.active[i]
   if(this.move(p,a,dt))this.active[keep++]=p
  }
  this.active.length=keep
  this.time+=dt
  if(this.time+1e-12<this.next)return
  const period=Math.max(dt,1/grains.rate)
  while(this.time+1e-12>=this.next)this.next+=1/grains.rate
  for(let i=0;i<contacts.length;i++){
   if(this.budget[i])this.release(contacts[i],i,this.budget[i],period)
   this.budget[i]=empty()
  }
 }
 read(){
  let mass=0,k=0,surface=0,net=zero()
  for(const p of this.active){
   mass+=p.mass;k+=.5*p.mass*norm2(p.v)
   surface+=opticalArea(p.mass,p.diameter);net=plus(net,p.v,p.mass)
  }
  const balance=k+this.recovered+this.dragLoss-this.windWork-this.gravityWork-this.spent
  const inertial=sub(sub(add(net,this.rest),add(this.momentum,this.drag)),this.weight)
  return {
   sandAir:mass*1e3,sandFall:this.landed*1e3,sandEjected:this.launched*1e3,sandReserve:this.sourceMass*1e3,
   sandPackets:this.active.length,sandFlight:this.longest,sandHeight:this.peakClearance*1000,sandArea:surface,
   sandWind:this.windWork,sandGravity:this.gravityWork,sandHeat:this.dragLoss,sandImpact:this.recovered,
   sandEnergy:k,sandLaunch:this.spent,sandBudget:this.sourceBudget,sandRe:this.peakRe,
   sandMassError:mass+this.landed-this.launched,sandEnergyError:balance,sandMomentumError:Math.sqrt(norm2(inertial))
  }
 }
 snapshot(){
  const data=new Float32Array(parcelStride*this.active.length)
  let k=0
  for(const p of this.active){
   data.set(p.x,k);data.set(p.v,k+3)
   data[k+6]=p.mass;data[k+7]=p.diameter;data[k+8]=p.time
   data[k+9]=Math.sqrt(p.initial+p.time*p.time*p.spread)
   data[k+10]=p.wheel;data[k+11]=p.id;data[k+12]=p.clearance
   k+=parcelStride
  }
  return data
 }
}
