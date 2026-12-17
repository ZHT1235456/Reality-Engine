import {clamp} from '../math/linear.ts'
import {t200Fit} from './t200-fit.ts'

const rpm=30/Math.PI
export const diameter=.076
const diskArea=Math.PI*diameter**2/4
function clenshaw(coeff:number[],x:number){
 let b=0,c=0
 for(let i=coeff.length-1;i>0;i--){const a=2*x*b-c+coeff[i];c=b;b=a}
 return coeff[0]+x*b-c
}
export function staticForce(rotations:number){
 const [a,b]=(rotations<0?t200Fit.astern:t200Fit.ahead).K,s=rotations/1000
 return s*Math.abs(s)*(a+b*Math.abs(s))
}
/** Signed normalized input. One specimen, zero external inflow, 10–20 V.
 * The 18–20 V interval is extrapolated. */
export function bollard(voltage:number,duty:number){
 if(!(voltage>=10&&voltage<=20&&Math.abs(duty)<=1))throw Error('Outside static thruster input range')
 const rows=(duty<0?t200Fit.astern:t200Fit.ahead).rows
 const j=voltage>14?1:0,u=2*Math.abs(duty)-1,t=(voltage-rows[j].voltage)/4
 const interpolate=(key:'rpm'|'rootPower')=>{
  const a=clenshaw(rows[j][key],u),b=clenshaw(rows[j+1][key],u)
  return a+(b-a)*t
 }
 const n=interpolate('rpm')
 if(!duty||n<300)return {rpm:0,power:0,thrust:0}
 const r=n*Math.sign(duty)
 return {rpm:r,power:Math.max(0,interpolate('rootPower'))**3,thrust:staticForce(r)}
}
/** Fraction of a circular disk under a horizontal plane. */
export function diskFraction(h:number,r:number){
 if(h>=r)return 1
 if(h<=-r)return 0
 const x=h/r
 return .5+(Math.asin(x)+x*Math.sqrt(1-x*x))/Math.PI
}
export function induced(thrust:number,area:number,rho:number,inflow:number){
 return Math.hypot(.5*inflow,Math.sqrt(.5*thrust/(area*rho)))-.5*inflow
}
export class Thruster{
 omega=0;angle=0;thrust=0;drive=0;load=0;power=0;energy=0;propWork=0;driveWork=0
 fluidRatio=0;jet=0;mechanical=0
 inertia:number
 constructor(inertia=4.7e-5){
  if(!(inertia>0))throw Error('Invalid rotor inertia')
  this.inertia=inertia
 }
 get rpm(){return this.omega*rpm}
 /** Midpoint angular momentum. The forward-speed correction and load law are
  * engineering hypotheses. Static speed and thrust use the measured fit. */
 step(h:number,duty:number,voltage:number,rho:number,wet:number,axial:number){
  const fraction=this.fluidRatio=clamp(wet,0,1)
  const a=bollard(voltage,duty),target=a.rpm/rpm,w=this.omega
  const K=4.1*(rpm/1000)**3
  // Quadratic shaft load, normalized at 998.2 kg/m³, 4.1 W at 1 krpm.
  const torque=target===0?0:clamp(K*target*Math.abs(target)+.0013*(target-w),-.78,.78)
  const advance=axial*Math.sign(w)/Math.max(.35,Math.abs(w)*diameter/(2*Math.PI))
  const Q=K*(.015+.985*fraction*(rho/998.2)*clamp(1-.35*advance,.3,1.7))
  const H=.5*h/this.inertia
  const y=w+H*torque
  const mid=2*y/(1+Math.sqrt(1+4*Q*H*Math.abs(y)))
  this.omega=2*mid-w;this.angle+=h*mid
  this.drive=torque;this.load=Q*mid*Math.abs(mid)
  this.mechanical=torque*mid
  this.driveWork+=h*this.mechanical
  this.propWork+=h*this.load*mid
  // Static input power in excess of the model shaft power sets steady losses.
  // Reversal losses are dissipated. No regeneration assumed.
  const losses=Math.max(0,a.power-K*Math.abs(target)**3)
  this.power=target?Math.max(0,this.mechanical)+losses+.00085*(target-mid)**2:0
  this.energy+=this.power*h
  const sign=Math.sign(mid),u=sign*axial,speed=Math.abs(mid)/(2*Math.PI)
  const j=u/Math.max(.1,diameter*speed)
  const guess=Math.abs(staticForce(mid*rpm))*rho/998.2*clamp(1-.8*j,0,1.5)*fraction
  let t=guess
  this.jet=0
  if(t>0&&fraction>1e-9){
   const area=diskArea*fraction,available=Math.abs(this.load*mid)
   const watts=(t:number)=>t*(u+induced(t,area,rho,u))
   if(watts(t)>available){
    let lo=0,hi=t
    for(let i=0;i<22;i++){
     const q=.5*(lo+hi)
     if(watts(q)>available)hi=q
     else lo=q
    }
    t=lo
   }
   this.jet=sign*2*induced(t,area,rho,u)
  }else t=0
  this.thrust=sign*t
 }
}
