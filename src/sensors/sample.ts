import {sub,plus,scale,unrotate,mul,expQ,zero,type V,type Q} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'
export class Random{
 seed:number
 constructor(seed:number){this.seed=seed>>>0}
 uniform(){this.seed=(Math.imul(1664525,this.seed)+1013904223)>>>0;return (this.seed+.5)/4294967296}
 gaussian(){return Math.sqrt(-2*Math.log(this.uniform()))*Math.cos(2*Math.PI*this.uniform())}
}
export type SensorSpec={hz:number;delay:number;sigma:number;bias:number;randomWalk:number;resolution:number;dropout:number}
export type Sample={time:number;value:number[]}
export class Sampled{
 spec:SensorSpec;rng:Random;last?:Sample;next=0;pending:Sample[]=[];drift:number[]=[];dropped=0
 constructor(hz:number,seed:number,options:Partial<SensorSpec>={}){
  this.spec={hz,delay:0,sigma:0,bias:0,randomWalk:0,resolution:0,dropout:0,...options}
  this.rng=new Random(seed)
  if(!(this.spec.hz>0&&this.spec.delay>=0&&this.spec.dropout>=0&&this.spec.dropout<=1))throw Error('Bad sensor timing')
 }
 /** No fabricated intermediate samples when physics frequency is below the requested rate. */
 sample(t:number,truth:number[], noisyChannels=truth.length){
  const s=this.spec
  if(t+1e-10>=this.next){
   this.next+=Math.max(1,Math.floor((t+1e-10-this.next)*s.hz)+1)/s.hz
   const value=truth.map((x,i)=>{
    if(i>=noisyChannels)return x
    this.drift[i]=(this.drift[i]??0)+s.randomWalk*this.rng.gaussian()/Math.sqrt(s.hz)
    const v=x+s.bias+this.drift[i]+s.sigma*this.rng.gaussian()
    return s.resolution>0?Math.round(v/s.resolution)*s.resolution:v
   })
   if(this.rng.uniform()>=s.dropout)this.pending.push({time:t,value})
   else this.dropped++
  }
  while(this.pending.length&&this.pending[0].time+s.delay<=t+1e-10)this.last=this.pending.shift()
  return this.last
 }
}
export type Navigation={p:V;v:V;q:Q;w:V;accel:V;mag:V;positionTime:number;imuTime:number}
export class Avionics{
 imu:Sampled;gnss:Sampled;ahrs:Sampled;mag:Sampled
 constructor(seed:number,noise=0){
  this.imu=new Sampled(240,seed,{sigma:.001*noise,delay:.002,randomWalk:.00003*noise,resolution:.0001*noise})
  this.gnss=new Sampled(20,seed+1,{sigma:.012*noise,delay:.015,randomWalk:.0004*noise,resolution:.001*noise})
  this.ahrs=new Sampled(240,seed+2,{sigma:.0009*noise,delay:.002})
  this.mag=new Sampled(50,seed+3,{sigma:.02*noise,delay:.008})
 }
 sense(t:number,b:Body,g:V,antenna?:V):Navigation|undefined{
  const imu=this.imu.sample(t,[...unrotate(b.q,b.w),...unrotate(b.q,sub(b.a,g))])
  const gps=this.gnss.sample(t,antenna?[...antenna,...b.velocityAt(antenna)]:[...b.p,...b.v])
  // Orientation instrument emulator. Only perturbation channels carry instrument noise.
  const att=this.ahrs.sample(t,[...zero(),...b.q],3)
  const field=this.mag.sample(t,unrotate(b.q,[22,-42,1]))
  if(!imu||!gps||!att||!field)return
  const q=mul(att.value.slice(3,7) as Q,expQ(att.value.slice(0,3) as V))
  const norm=Math.hypot(...q)
  const aq=q.map(x=>x/norm) as Q
  return {p:gps.value.slice(0,3) as V,v:gps.value.slice(3) as V,q:aq,w:imu.value.slice(0,3) as V,accel:imu.value.slice(3,6) as V,mag:field.value as V,positionTime:gps.time,imuTime:imu.time}
 }
}
export class ScalarKalman{
 x:number;P:number;Q:number;R:number
 constructor(x:number,P:number,Q:number,R:number){this.x=x;this.P=P;this.Q=Q;this.R=R}
 update(measured:number,delta=0){
  this.x+=delta;this.P+=this.Q
  const K=this.P/(this.P+this.R)
  this.x+=K*(measured-this.x);this.P=(1-K)**2*this.P+K*K*this.R
  return this.x
 }
}
export function specificForce(b:Body,g:V){return unrotate(b.q,sub(b.a,g))}
export function integrateGyro(q:Q,rate:V,bias:V,h:number){return mul(q,expQ(plus(rate,bias,-1),h))}
export const gnssPredict=(nav:Navigation,t:number)=>sub(nav.p,scale(nav.v,nav.positionTime-t))
