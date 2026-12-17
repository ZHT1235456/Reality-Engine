import {type V,clamp,add,scale,norm} from '../math/linear.ts'
import {Random} from '../sensors/sample.ts'

/** CIPM-2007, dry CO2 mole fraction 400 ppm by default. Picard et al.,
 * Metrologia 45 (2008) 149-155, Eq (4), Appendix A. SI except degrees Celsius. */
export function moistAir(Tc:number,pressure:number,rh:number,co2=.0004){
 if(!(Tc>=15&&Tc<=27&&pressure>=60000&&pressure<=110000&&rh>=0&&rh<=1&&co2>=0&&co2<.01))
  throw RangeError('CIPM-2007 适用范围为 15–27 °C、60–110 kPa，相对湿度 0–100%。')
 const T=Tc+273.15,t=Tc,p=pressure
 const sat=Math.exp(1.2378847e-5*T*T-.019121316*T+33.93711047-6343.1645/T)
 const f=1.00062+3.14e-8*p+5.6e-7*t*t
 const x=rh*f*sat/p,pt=p/T
 const z=1-pt*(1.58123e-6-2.9331e-8*t+1.1043e-10*t*t+(5.707e-6-2.051e-8*t)*x
     +(1.9898e-4-2.376e-6*t)*x*x)+pt*pt*(1.83e-11-.765e-8*x*x)
 const Ma=(28.96546+12.011*(co2-.0004))*.001,Mv=.01801528
 const density=pt*((1-x)*Ma+x*Mv)/(8.314472*z)
 return {density,sat,moleFraction:x,z,vapor:p*x}
}
/** Meteorological optical range, 5% one-way beam transmission.
 * Achromatic assumption, uniform medium, passive light and hard LiDAR returns only. */
export function extinction(range:number){
 if(!(range>0))throw RangeError('Expected a positive optical range')
 return Math.log(20)/range
}
export const transmittance=(alpha:number,d:number)=>Math.exp(-alpha*d)
export function diffuseReturn(albedo:number,cosine:number,alpha:number,d:number){
 return albedo*Math.max(0,cosine)*transmittance(alpha,2*d)/(d*d)
}
export type AirParameters={
 temperature:number;pressure:number;humidity:number
 wind:number;direction:number;gust:number;visibility:number;rain:number
}
export const standardAir=():AirParameters=>({temperature:20,pressure:101325,humidity:.5,wind:0,direction:0,gust:0,visibility:3000,rain:0})

/** Stationary Ornstein–Uhlenbeck wind fluctuations with exact time propagation.
 * Correlation times and component scales are scenario parameters. */
export class WindField{
 state:V=[0,0,0];rng:Random;value:V=[0,0,0];tau:V
 constructor(seed:number,tau:V=[1.3,.32,1.3]){
  this.rng=new Random(seed)
  if(tau.some(v=>!(v>0)))throw RangeError('Wind correlation times must be positive')
  this.tau=tau
  this.state=[this.rng.gaussian(),this.rng.gaussian(),this.rng.gaussian()]
 }
 velocity(p:AirParameters){
  const g=p.gust,a=p.direction
  this.value=add([p.wind*Math.cos(a),0,p.wind*Math.sin(a)],[g*this.state[0],.32*g*this.state[1],g*this.state[2]])
  return this.value
 }
 step(h:number,p:AirParameters){
  if(!(h>0))throw Error('Invalid wind step')
  for(let j=0;j<3;j++){
   const r=h/this.tau[j]
   this.state[j]=Math.exp(-r)*this.state[j]+Math.sqrt(-Math.expm1(-2*r))*this.rng.gaussian()
  }
  return this.velocity(p)
 }
}
/** Uniform water film on a horizontal test lane per m².
 * Rain supplied in mm/h. Linear drainage ODE integrated exactly. Optional
 * evaporation flux is bounded by available water. No hydroplaning model. */
export class Film{
 height:number;initial:number;tau:number;capacity:number
 supplied=0;drained=0;evaporated=0
 constructor(height=0,tau=24,capacity=.003){
  if(!(height>=0&&height<=capacity&&tau>0&&capacity>0))throw RangeError('Invalid wet surface')
  this.height=this.initial=height;this.tau=tau;this.capacity=capacity
 }
 step(h:number,rain:number,evaporation=0){
  if(!(h>0&&rain>=0&&evaporation>=0))throw RangeError('Invalid liquid flux')
  const rate=rain/3.6e6,s=rate-evaporation,tau=this.tau
  this.supplied+=rate*h
  // Integrate only up to the instant of drying. Cancel the subsequent
  // precipitation by immediate evaporation while the tray is dry.
  const wet=s<0?Math.min(h,tau*Math.log1p(this.height/(-s*tau))):h
  const d=(s*tau-this.height)*(-Math.expm1(-wet/tau))
  const y=clamp(this.height+d,0,this.capacity)
  this.evaporated+=wet*evaporation+rate*(h-wet)
  this.drained+=Math.max(0,this.height+s*wet-y)
  this.height=y
  return y
 }
 get balance(){return this.initial+this.supplied-this.height-this.drained-this.evaporated}
 /** Uncalibrated attenuation law for the grip multiplier. */
 get grip(){return 1-.52*(-Math.expm1(-this.height/.00036))}
}
export class Weather{
 wind:WindField;surface:Film;rho=0;alpha=0;windVelocity:V=[0,0,0]
 constructor(seed:number,p:AirParameters,water=0){
  this.wind=new WindField(seed);this.surface=new Film(water)
  this.update(p)
 }
 private update(p:AirParameters){
  this.rho=moistAir(p.temperature,p.pressure,p.humidity).density
  this.alpha=extinction(p.visibility)
  this.windVelocity=this.wind.velocity(p)
 }
 step(h:number,p:AirParameters){
  this.wind.step(h,p)
  this.update(p)
  // Vapor deficit drives a prescribed thin-film mass-transfer coefficient.
  const deficit=moistAir(p.temperature,p.pressure,p.humidity).sat*(1-p.humidity)
  const flux=(.002+.001*norm(this.windVelocity))*deficit/(461.5*(p.temperature+273.15)*998.2)
  this.surface.step(h,p.rain,flux)
 }
 get wetOptics(){return Math.exp(-this.surface.height/.001)}
 get airDirection(){const u=norm(this.windVelocity);return u?scale(this.windVelocity,1/u):[0,0,0] as V}
}
