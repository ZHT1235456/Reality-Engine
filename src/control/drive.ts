import {clamp,unrotate} from '../math/linear.ts'
import {Battery} from '../dynamics/power.ts'
import type {Navigation} from '../sensors/sample.ts'
import {thermalStep} from '../thermal/lumped.ts'

export const brushless={gear:8,ke:.042,R:.093,limit:42,efficiency:.91,bridge:.96}
export const drivePack={cells:10,capacityAh:21,resistance:.031,emptyV:2.9,fullV:3.6}
export class DriveAxle{
 ambient=24;cooling=3
 current=0;motorSpeed=0;temperature=24;loss=0;power=0;torque=0
 /** Current-regulated quasi-static equivalent. The open differential imposes
  * equal output torques at unequal speeds. A braking chopper rejects reverse power. */
 update(demand:number,left:number,right:number,V:number,h:number,direction:1|-1=1){
  const m=brushless
  this.motorSpeed=.5*(left+right)*m.gear*direction
  const emf=m.ke*this.motorSpeed
  const R=m.R*(1+.00393*(this.temperature-24))
  const maxCurrent=V>0?clamp((V-emf)/R,0,m.limit*clamp((135-this.temperature)/25,0,1)):0
  const wanted=clamp(demand,0,1)*m.limit
  this.current=clamp(wanted+(this.current-wanted)*Math.exp(-h/.012),0,maxCurrent)
  const mech=emf*this.current,geared=mech>0?m.efficiency:1/m.efficiency
  this.torque=.5*m.gear*geared*m.ke*this.current*direction
  const heat=R*this.current**2
  this.power=Math.max(0,mech+heat)/m.bridge
  this.loss+=h*(this.power-mech*geared)
  this.temperature=thermalStep(this.temperature,this.ambient,heat,360,this.cooling,h)
  return this.torque
 }
}

export type DriverInput={target:number;throttle:number;brake:number;steer:number;auto:boolean;reverse?:boolean;spinTarget?:number}
export class Driver{
 axles=[new DriveAxle(),new DriveAxle()]
 pack=new Battery(drivePack,.9)
 angle=0;rate=0;speed=0;integral=0;demand=0;brake=0;power=0
 update(h:number,cmd:DriverInput,nav:Navigation|undefined,encoders:number[],spin:number[]){
  if(nav)this.speed=unrotate(nav.q,nav.v)[0]
  const direction=cmd.reverse?-1:1
  const error=cmd.target-direction*this.speed
  let request=cmd.throttle
  if(cmd.auto&&nav){
   const out=.88*error+this.integral
   if(cmd.brake>0)this.integral=0
   else if(out>=-1&&out<=1||error*out<0)this.integral=clamp(this.integral+h*1.7*error,-.58,.95)
   request=clamp(out,-1,1)
  }else if(cmd.auto)request=0
  const powered=this.pack.soc>0
  this.brake=clamp(Math.max(cmd.brake,-request*.58),0,1)
  this.demand=this.brake>0||!powered?0:clamp(request,0,1)
  this.rate=powered?clamp((cmd.steer-this.angle)*12,-1.4,1.4):0
  this.angle+=h*this.rate
  const voltage=powered?this.pack.voltage:0
  this.power=powered?11+Math.abs(this.rate)*6:0
  for(let i=0;i<2;i++){
   const axle=this.axles[i]
   // Encoder-based motor overspeed limiter. Actual shaft speed sets back EMF.
   const speed=encoders.length===4?(encoders[2*i]+encoders[2*i+1])*.5*direction:0
   const cut=cmd.spinTarget!==undefined&&encoders.length===4?
    clamp(1-(Math.max(direction*encoders[2*i],direction*encoders[2*i+1])-cmd.spinTarget)/8,0,1):1
   axle.update(this.demand*clamp((104-speed)/9,0,1)*cut,spin[2*i],spin[2*i+1],voltage,h,direction)
   this.power+=axle.power
  }
  const R=this.pack.spec.resistance,V=this.pack.openCircuit()
  const current=2*this.power/(V+Math.sqrt(Math.max(0,V*V-4*R*this.power)))
  this.pack.step(current,h)
 }
}
