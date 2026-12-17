import {property} from '../materials/database.ts'
import {thermalStep} from '../thermal/lumped.ts'
import {clamp} from '../math/linear.ts'

/** Effective SI parameters on one side of a lossless ideal ratio, plus bearing
 * and gear friction on the output side. These values are engineering inputs. */
export type Winding={gear:number;kt:number;R:number;limit:number;V:number;inertia:number;viscous:number;dry:number;heatCapacity:number;loss:number}
export const driveSmall:Winding={gear:9,kt:.088,R:.148,limit:38,V:43,inertia:.0048,viscous:.025,dry:.13,heatCapacity:158,loss:2.8}
export const driveLarge:Winding={gear:16,kt:.142,R:.114,limit:58,V:58,inertia:.027,viscous:.075,dry:.34,heatCapacity:336,loss:4.6}
export function motor(m:Winding,command:number,speed:number,temp:number,derate=1){
 const R=m.R*(1+.00393*(temp-24)),K=m.gear*m.kt
 const limit=m.limit*clamp((140-temp)/28,0,1)*clamp(derate,0,1)
 const emf=K*speed
 // A freewheeling bridge can block current beyond base speed.
 const lo=Math.max(-limit,Math.min(0,(-m.V-emf)/R))
 const hi=Math.min(limit,Math.max(0,(m.V-emf)/R))
 const amps=clamp(command/K,lo,hi)
 const torque=K*amps,copper=R*amps*amps
 return {torque,amps,copper,power:copper+torque*speed,available:limit*K,emf,voltage:emf+amps*R}
}
export function coupling(radius:number,length:number,zeta=.22,material='al6061'){
 const E=property(material,'E'),G=E/(2+2*property(material,'nu')),J=Math.PI*radius**4/2
 const k=G*J/length,y=property(material,'yield')*J/(Math.sqrt(3)*radius)
 const u=property(material,'uts')*J/(Math.sqrt(3)*radius)
 const cap=Math.sqrt(3)*(property(material,'failureStrain')-property(material,'uts')/E)*length/radius
 if(!(radius>0&&length>0&&cap>0&&u>y))throw Error('Invalid torsion specimen')
 return {k,y,cap,H:(u-y)/cap,zeta,radius,length,J}
}
export type Shaft=ReturnType<typeof coupling>
export type JointSpec={lo:number;hi:number;drive:Winding;shaft:Shaft;label:string;group?:'waist'|'distal'|'arm'}
export type History={plastic:number;accumulated:number;broken:boolean}
export function torsion(s:Shaft,old:History,angle:number){
 if(old.broken)return {...old,k:0,torque:0,elastic:0,excess:0}
 const trial=s.k*(angle-old.plastic),sign=Math.sign(trial)
 const excess=Math.max(0,Math.abs(trial)-s.y-s.H*old.accumulated)
 const delta=excess/(s.k+s.H)
 const plastic=old.plastic+sign*delta,accumulated=old.accumulated+delta
 const k=excess>0?s.H*s.k/(s.H+s.k):s.k
 return {torque:s.k*(angle-plastic),k,plastic,accumulated,excess,broken:accumulated>=s.cap,
  elastic:.5*(s.k*(angle-plastic)**2+s.H*accumulated**2)}
}
export class Actuator{
 spec:JointSpec
 state:History={plastic:0,accumulated:0,broken:false}
 theta=0;speed=0;temperature=24;winding=true;command=0;torque=0;peak=0
 bus=0;loss=0;work=0;released=0;heat=0;discrete=0;dissipated=0;peakStress=0
 output=0;drag=0;h=0;r=0;a=0;c=0;spring0=0;slope=0
 electrical:ReturnType<typeof motor>
 constructor(spec:JointSpec){
  this.spec=spec
  this.electrical=motor(spec.drive,0,0,24)
 }
 reset(angle:number,preload=0){
  const s=this.spec.shaft
  // Assemble at most at initial yield. Any larger imbalance must load the
  // coupling via dynamics, not via arbitrary initial plastic displacement.
  this.torque=clamp(preload,-s.y,s.y)
  this.theta=angle+this.torque/s.k
 }
 lostLow=0;lostHigh=0
 get limit(){return {lo:this.spec.lo+this.lostLow,hi:this.spec.hi-this.lostHigh}}
 seatStop(angle:number){
  // A plastically distorted key only jams free travel. Inserting a stop
  // through an occupied joint would create elastic energy without work.
  const {lo,hi}=this.spec,p=this.state.plastic,cap=Math.min(.36,.42*(hi-lo))
  this.lostLow=Math.max(this.lostLow,Math.min(cap,angle-lo,-p))
  this.lostHigh=Math.max(this.lostHigh,Math.min(cap,hi-angle,p))
 }
 get strength(){
  const s=this.spec.shaft
  return this.state.broken?0:s.y+s.H*this.state.accumulated
 }
 prepare(h:number,command:number){
  const m=this.spec.drive,s=this.spec.shaft
  this.h=h;this.command=command
  const f=this.electrical=motor(m,command,this.speed,this.temperature,this.winding&&!this.state.broken?1:0)
  this.drag=m.viscous+m.dry/Math.hypot(.15,this.speed)
  this.a=m.inertia/h+this.drag
  this.r=m.inertia/h*this.speed+f.torque
  this.c=this.state.broken?0:2*s.zeta*Math.sqrt(m.inertia*s.k)
 }
 /** Schur elimination. The rotor balance and the implicit shaft law give
  * transmitted torque = output - dragToLink * endRate. */
 linearize(angle:number,twist:number){
  const {h,c,a,r}=this
  const t=torsion(this.spec.shaft,this.state,twist)
  this.spring0=t.torque+t.k*(this.theta-angle-twist)
  this.slope=c+h*t.k
  this.output=(a*this.spring0+this.slope*r)/(a+this.slope)
  return {drive:this.output,dragToLink:a*this.slope/(a+this.slope)}
 }
 rotor(rate:number){return (this.r-this.spring0+this.slope*rate)/(this.a+this.slope)}
 trial(angle:number,rate:number){
  const w=this.rotor(rate),twist=this.theta-angle+this.h*(w-rate)
  const t=torsion(this.spec.shaft,this.state,twist)
  const error=t.torque+this.c*(w-rate)-this.spring0-this.slope*(w-rate)
  return {w,twist,t,error}
 }
 complete(angle:number,rate:number){
  const {w,t}=this.trial(angle,rate),{drive:m,shaft:s}=this.spec
  const h=this.h,f=this.electrical
  this.torque=this.spring0+this.slope*(w-rate)
  this.peak=Math.max(this.peak,Math.abs(this.torque))
  this.peakStress=Math.max(this.peakStress,Math.abs(t.torque)*s.radius/s.J)
  const slip=this.c*(w-rate)**2,gear=this.drag*w*w
  const plastic=(t.accumulated-this.state.accumulated)*s.y
  const released=t.broken&&!this.state.broken?t.elastic:0
  this.discrete+=.5*m.inertia*(w-this.speed)**2
  if(!this.state.broken)this.discrete+=.5*(s.k*(h*(w-rate)-(t.plastic-this.state.plastic))**2+s.H*(t.accumulated-this.state.accumulated)**2)
  this.dissipated+=plastic;this.released+=released
  this.loss+=(slip+gear)*h+plastic+released
  this.heat+=h*f.copper
  this.work+=h*f.torque*w;this.bus+=h*(f.copper+f.torque*w)
  this.temperature=thermalStep(this.temperature,24,f.copper+gear,m.heatCapacity,m.loss,h)
  this.theta+=h*w;this.speed=w
  this.state={plastic:t.plastic,accumulated:t.accumulated,broken:t.broken}
  this.seatStop(angle+rate*h)
 }
 energy(angle:number){
  const {drive:m,shaft:s}=this.spec
  const stored=this.state.broken?0:.5*(s.k*(this.theta-angle-this.state.plastic)**2+s.H*this.state.accumulated**2)
  return stored+.5*m.inertia*this.speed**2
 }
}
