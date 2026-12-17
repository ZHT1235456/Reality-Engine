import {type Q,type V,rotate,dot,X,clamp} from '../math/linear.ts'
import {type Navigation,Sampled,Avionics} from '../sensors/sample.ts'
import type {Body} from '../dynamics/body.ts'

export function course(q:Q){
 const x=rotate(q,X)
 return Math.atan2(-x[2],x[0])
}
export const angleError=(x:number)=>Math.atan2(Math.sin(x),Math.cos(x))
export class Helm{
 nav:Avionics;depth:Sampled
 feedback?:Navigation
 clearance=0;speed=0;heading=0;integral=0;rudder=0;port=0;starboard=0;stop=false
 lastUpdate=-1
 constructor(seed:number,noise=0){
  this.nav=new Avionics(seed,noise)
  this.depth=new Sampled(12,seed+13,{sigma:.006*noise,delay:.045,resolution:.001*noise,dropout:.015*noise})
 }
 sense(t:number,b:Body,gravity:V,echo:number,antenna?:V){
  const depth=this.depth.sample(t,[echo])
  this.clearance=depth?.value[0]??0
  if(this.lastUpdate>=0&&t<this.lastUpdate+.004-1e-9)return
  this.lastUpdate=t
  this.feedback=this.nav.sense(t,b,gravity,antenna)
 }
 /** Speed over ground in forward axis, PI with conditional integration.
  * Heading PD uses wrapped AHRS error and gyro yaw rate. */
 control(h:number,automatic:boolean,target:number,heading:number,duty:number,angle:number){
  const nav=this.feedback
  if(nav){
   this.speed=dot(nav.v,rotate(nav.q,X))
   this.heading=course(nav.q)
  }
  if(this.stop||automatic&&!nav){
   this.rudder=this.port=this.starboard=this.integral=0
   return
  }
  if(!automatic||!nav){
   this.rudder=angle;this.port=this.starboard=duty
   return
  }
  const e=target-this.speed
  const request=.39*target+.46*e+this.integral
  if(Math.abs(request)<.96||request*e<0)this.integral=clamp(this.integral+.39*h*e,-.5,.5)
  const turn=clamp(1.34*angleError(heading-this.heading)-.82*nav.w[1],-1,1)
  const v=clamp(request,-.95,.95)
  this.rudder=-Math.sign(v||1)*turn*.49
  this.port=clamp(v-.31*turn,-1,1)
  this.starboard=clamp(v+.31*turn,-1,1)
 }
}
