import {clamp} from '../math/linear.ts'
import {propeller,radToRPM} from '../aero/propeller.ts'
import {rpmLimit} from '../aero/apc.ts'
import {thermalStep} from '../thermal/lumped.ts'

export type BatterySpec={capacityAh:number;cells:number;resistance:number;emptyV:number;fullV:number}
export const pack4s:BatterySpec={capacityAh:3.3,cells:4,resistance:.035,emptyV:3.3,fullV:4.2}
export class Battery{
 spec:BatterySpec;soc:number;voltage:number;amps=0;joules=0;heat=0
 constructor(spec=pack4s,soc=.85){this.spec=spec;this.soc=soc;this.voltage=this.openCircuit()}
 openCircuit(){const s=this.spec;return s.cells*(s.emptyV+(s.fullV-s.emptyV)*this.soc)}
 step(amps:number,h:number){
  this.amps=this.soc>0?Math.max(0,amps):0
  const R=this.spec.resistance
  this.voltage=Math.max(0,this.openCircuit()-this.amps*R)
  this.soc=clamp(this.soc-h*this.amps/(3600*this.spec.capacityAh),0,1)
  this.joules+=this.voltage*this.amps*h;this.heat+=this.amps**2*R*h
 }
}
export const motor920={kv:920,resistance:.142,idle:.5,imax:15,maxPower:220}
const ke=radToRPM/motor920.kv
/** All powers at the DC input, phase currents after the ESC. */
export type Drive={
 emf:number;resistance:number;request:number;thermal:number
}
export function windingCurrent(d:Drive,V:number){
 const limit=Math.min(motor920.imax,motor920.maxPower/Math.max(1,V))
 return Math.max(0,Math.min(d.request,limit*d.thermal,(V-d.emf)/d.resistance))
}
export function inputPower(d:Drive,V:number,gain=1){
 const i=windingCurrent(d,V)*gain
 return (d.emf+d.resistance*i)*i/.97
}
export interface PropulsionBus{
 voltage:number;amps:number;soc:number
 allocate(h:number,drives:Drive[],hotel:number,ambient:number,speed:number,wash:number):{gain:number;auxiliary:number}
}
export class Rotor{
 omega=0;angle=0;temperature=25;current=0;duty=0;enabled=true;spanFraction=1
 inertia:number
 constructor(inertia:number){this.inertia=inertia}
 drive(target:number,rho:number):Drive{
  const omega=this.omega,set=clamp(target,0,rpmLimit)/radToRPM
  const R=motor920.resistance*(1+.00393*(this.temperature-25))
  const feed=propeller(set,rho).torque/ke+motor920.idle*Math.min(set/110,1)
  const desired=feed+(set-omega)*this.inertia/(.023*ke)
  const thermal=clamp((130-this.temperature)/30,0,1)
  return {emf:ke*omega,resistance:R,request:this.enabled&&set>0?desired:0,thermal}
 }
 step(target:number,h:number,V:number,rho:number,axial:number,height:number,ambient:number,gain=1,drive=this.drive(target,rho)){
  const omega=this.omega,R=drive.resistance
  const aero=propeller(omega,rho,axial,height,this.spanFraction)
  const idle=motor920.idle*Math.min(omega/110,1)
  this.current=windingCurrent(drive,V)*gain
  this.duty=this.current?clamp((ke*omega+this.current*R)/V,0,1):0
  const shaft=ke*(this.current-idle)
  const net=shaft-aero.torque
  this.omega=Math.max(0,omega+h*net/this.inertia)
  this.angle=(this.angle+.5*(this.omega+omega)*h)%(Math.PI*2)
  const loss=this.current*this.current*R+ke*idle*omega
  this.temperature=thermalStep(this.temperature,ambient,loss,24,.65+.035*aero.induced,h)
  return {...aero,shaft,rotorAcceleration:(this.omega-omega)/h,busCurrent:this.duty*this.current/.97,loss}
 }
}
