/** Four series LiPo cells. SI except Ah and °C on the public design inputs.
 * OCV and DC resistance are the regressions in Appl. Sci. 10 (2020) 8080,
 * eq. 36–37. RC split, temperature law and fixture losses are assumptions.
 * Positive current supplies a load. No balancing path or hysteresis. */
import {clamp} from '../math/linear.ts'
import {inputPower,type Drive} from './power.ts'

export const capacityAh=3.3
export const rcFarads=4800
// Fig. 13 labels the independent variable in Wh; eq. 34 implies Ah.
// Use the plotted unit by default, carry the alternate reading in sensitivity runs.
export const dcResistance=.021*(3.7*capacityAh)**(-.8056)
export const alternateFactor=3.7**.8056
export const cellVoltage=(s:number)=>3.4+s*(1.2+s*(-2.1+1.7*s))
export const cellIntegral=(s:number)=>s*(3.4+s*(.6+s*(-.7+.425*s)))
export type ElectricalState={soc:number;vp:number;capacity:number;rFactor:number;tab:number;temperature:number}
export function newCell(soc=.85,fraction=1,rFactor=1,tab=.00075,temperature=24):ElectricalState{
 if(!(soc>=0&&soc<=1&&fraction>0&&rFactor>0&&tab>=0&&Number.isFinite(fraction+rFactor+tab+temperature)&&temperature> -273.15))throw RangeError('Invalid cell state')
 return {soc,capacity:capacityAh*3600*fraction,rFactor,tab,vp:0,temperature}
}
export function resistance(c:ElectricalState){
 return dcResistance*c.rFactor*Math.exp(1300*(1/(273.15+c.temperature)-1/297.15))*(1+.6*(1-c.soc)**4)
}
export function stored(c:ElectricalState){
 return c.capacity*cellIntegral(c.soc)+.5*rcFarads*c.vp*c.vp
}
export function prepare(c:ElectricalState,h:number){
 const r=resistance(c),R=.75*r,Rp=.25*r
 const z=h/(Rp*rcFarads),lost=-Math.expm1(-z),mean=lost/z
 // Variance of exp(-t/tau) over [0,h], avoiding cancellation at small z.
 const variance=z<.001?z*z*(1-z+17*z*z/30)/12:Math.max(0,mean*(1-.5*lost-mean))
 return {...c,R,Rp,mean,lost,variance,h,f:h/c.capacity}
}
type Frozen=ReturnType<typeof prepare>
/** Mean of cubic OCV on an interval with linear state of charge.
 * Simpson is exact and well-conditioned down to single physics ticks. */
function avg(c:Frozen,i:number){
 const a=c.soc,b=a-i*c.f
 const u=(cellVoltage(a)+4*cellVoltage(.5*(a+b))+cellVoltage(b))/6
 const vp=c.vp*c.mean+i*c.Rp*(1-c.mean)
 return u-vp-i*(c.R+c.tab)
}
function limit(c:Frozen,i:number){
 const u=cellVoltage(c.soc-i*c.f)-i*(c.R+c.tab)
 const delta=(i*c.Rp-c.vp)*c.lost
 // Conservative: combine end OCV with worst RC drop anywhere in the step.
 return u-c.vp-(i>=0?Math.max(delta,0):Math.min(delta,0))
}
function evaluate(c:Frozen,i:number){
 const drop=i*c.Rp-c.vp,vp=c.vp+drop*c.lost
 const soc=clamp(c.soc-i*c.f,0,1)
 const ohmic=i*i*c.R*c.h,tab=i*i*c.tab*c.h
 const polarization=c.h*((c.vp*c.mean+i*c.Rp*(1-c.mean))**2+drop*drop*c.variance)/c.Rp
 const voltage=avg(c,i),end=cellVoltage(soc)-vp-i*(c.R+c.tab)
 return {soc,vp,voltage,end,ohmic,tab,polarization,work:i*voltage*c.h}
}
/** Find largest x in [0,hi] satisfying a monotone upper bound. */
function solve(hi:number,within:(x:number)=>boolean){
 if(within(hi))return hi
 let lo=0
 for(let j=0;j<43;j++){
  const mid=(lo+hi)/2
  if(within(mid))lo=mid
  else hi=mid
 }
 return lo
}
export type Load={type:'current'|'power';request:number}|{type:'esc';drives:Drive[];hotel:number}
export type Limits={amps:number;charge:number;minV:number;maxV:number}
export const designLimits:Limits={amps:52,charge:6.6,minV:3.25,maxV:4.2}
/** This function does not mutate the cells. Each accepted solution is
 * committed only after the corresponding heat advance can be performed. */
export function series(states:ElectricalState[],h:number,load:Load,limits=designLimits){
 const {amps,charge,minV,maxV}=limits
 const requested=load.type==='esc'?load.hotel:load.request
 if(!states.length||!(Number.isFinite(h+amps+charge+minV+maxV+requested)&&h>0&&h<=30&&amps>=0&&charge>=0&&minV>0&&maxV>minV)||
   load.type==='esc'&&(load.hotel<0||load.drives.some(d=>!Number.isFinite(d.emf+d.resistance+d.request+d.thermal)||d.resistance<=0)))throw RangeError('Invalid battery load')
 const c=states.map(x=>prepare(x,h))
 const bus=(i:number)=>c.reduce((s,x)=>s+avg(x,i),0)
 const sign=requested>=0?1:-1
 const cap=sign>0?Math.min(amps,...c.map(x=>x.soc/x.f)):Math.min(charge,...c.map(x=>(1-x.soc)/x.f))
 const upper=solve(cap,x=>sign>0?c.every(t=>limit(t,x)>=minV):c.every(t=>limit(t,-x)<=maxV))
 let gain=1,auxiliary=0,i=sign*upper,limited=false
 if(load.type==='esc'){
  const demand=(v:number,g:number)=>load.hotel+load.drives.reduce((s,d)=>s+inputPower(d,v,g),0)
  const v=bus(upper),available=upper*v
  if(available<demand(v,1)){
   auxiliary=Math.min(available,load.hotel)
   gain=available<=load.hotel?0:solve(1,g=>demand(v,g)<=available)
   limited=true
  }else{
   auxiliary=load.hotel
   i=solve(upper,x=>{const v=bus(x);return x*v<=demand(v,1)})
  }
 }else{
  const target=Math.abs(requested)
  if(load.type==='current')i=sign*Math.min(target,upper)
  else i=sign*solve(upper,x=>x*bus(sign*x)<=target)
  limited=(load.type==='current'?upper:upper*bus(sign*upper))<target-1e-10
 }
 const voltage=bus(i),steps=c.map(t=>evaluate(t,i))
 if(!(voltage>0&&Number.isFinite(voltage+i+auxiliary+gain))||steps.some(a=>!Number.isFinite(a.tab+a.ohmic+a.polarization+a.vp+a.soc+a.end)))throw Error('Electric solve failed')
 return {voltage,current:i,power:i*voltage,upper,limited,steps,auxiliary,gain}
}
