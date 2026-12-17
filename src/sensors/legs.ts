import type {Articulated} from '../robotics/dynamics.ts'
import type {RobotModel} from '../robotics/anatomy.ts'
import type {ArticulatedState} from '../multibody/floating.ts'
import {read3} from '../multibody/floating.ts'
import {SplitLegOdometry,padSamples} from '../robotics/odometry.ts'
import {Sampled} from './sample.ts'
import {norm,expQ,unrotate,rotate,mul,qnorm,zero,sub,scale,type V,type Q} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'
import type {Terrain} from '../environment/terrain.ts'
export type Estimation={state:ArticulatedState;forces:V[];torques:Vec;accel:V;time:number;ready:boolean;range:(x:number,z:number)=>number;normal:(x:number,z:number)=>V}

/** Reference optical tracking volume for the floating base, independent IMU,
 * shaft transducers, encoder and tactile channels. Controller retains the latest
 * delivered packets only. Height probes see a sampled local terrain. */
export class LegSensors{
 encoder:Sampled;rates:Sampled;joints:Sampled;load:Sampled;tracker:Sampled;imu:Sampled;accel:Sampled
 prev=zero();lastTime=0;estimate:Estimation
 odometer?:SplitLegOdometry;model:RobotModel
 constructor(model:RobotModel,terrain:Terrain,seed=25,noise=0,delay=0,loss=0){
  this.model=model
  const sample=(hz:number,i:number,sigma:number)=>new Sampled(hz,seed+i,{sigma:sigma*noise,delay,resolution:.12*noise*sigma,dropout:loss})
  this.encoder=sample(960,1,.00027)
  this.rates=sample(960,2,.008)
  this.joints=sample(480,3,.034)
  this.load=sample(480,4,.22)
  this.tracker=sample(240,5,.00075)
  this.imu=sample(480,6,.0009)
  this.accel=sample(480,7,.019)
  const state=structuredClone(model.initial)
  const range=(x:number,z:number)=>{
   const h=terrain.height(Math.round(x*250)/250,Math.round(z*250)/250)
   return Math.round(h*2000)/2000
  }
  const normal=(x:number,z:number)=>{
   const v:V=[range(x-.024,z)-range(x+.024,z),.048,range(x,z-.024)-range(x,z+.024)]
   return scale(v,1/norm(v))
  }
  this.estimate={state,range,normal,torques:vec(state.j.length),accel:zero(),forces:model.pads.map(zero),time:0,ready:false}
 }
 /** The installation datum and launch speed are specified by the experiment.
  * Do not request a tracking measurement when running proprioceptively. */
 installOdometry(y:number,vx:number,rolling:boolean){
  const c={rolling,threshold:7,release:3,rise:22,onset:.008,fusion:.022}
  const od=this.odometer=new SplitLegOdometry(c,c,.65,[0,y,0])
  od.v=od.high.v=od.low.v=[vx,0,0]
 }
 observe(robot:Articulated){
  const {s,time:t}=robot,q=s.q,v=read3(s.u)
  const a=t>this.lastTime?scale(sub(v,this.prev),1/(t-this.lastTime)):zero()
  this.prev=v;this.lastTime=t
  const imu=this.imu.sample(t,[...unrotate(q,read3(s.u,3)),...zero(),...q],6)
  const accel=this.accel.sample(t,unrotate(q,sub(a,robot.env.gravity)))
  const od=this.odometer,tracker=od?undefined:this.tracker.sample(t,[...s.p,...v])
  const shaft=this.joints.sample(t,robot.motors.map(m=>m.torque))
  const angles=this.encoder.sample(t,Array.from(s.j))
  const speeds=this.rates.sample(t,Array.from(s.u.subarray(6)))
  const load=this.load.sample(t,robot.feet.flatMap(r=>r.force))
  const est=this.estimate
  if(!imu||!accel||(!od&&!tracker)||!shaft||!angles||!speeds||!load)return est
  const x=est.state
  x.q=qnorm(mul(imu.value.slice(6) as Q,expQ(read3(imu.value,3))))
  x.p=od?od.p:read3(tracker!.value)
  x.j.set(angles.value)
  x.u.set(od?od.v:read3(tracker!.value,3));x.u.set(rotate(x.q,read3(imu.value)),3);x.u.set(speeds.value,6)
  est.forces=est.forces.map((_,i)=>read3(load.value,i*3))
  est.torques.set(shaft.value)
  est.time=Math.min(imu.time,angles.time,tracker?.time??Infinity,load.time)
  est.accel=read3(accel.value);est.ready=true
  if(od){
   est.time=Math.min(est.time,speeds.time,accel.time)
   if(est.time>od.time){
    if(!od.high.steps)od.p=scale(rotate(x.q,[0,1,0]),od.p[1])
    const k=this.model.tree.pose(x)
    const pads=padSamples(this.model,k,est.forces)
    const measured=sub(rotate(x.q,est.accel),scale(robot.env.gravity,-1))
    od.push(est.time,pads,measured)
   }
   x.p=od.p;x.u.set(od.v)
  }
  return est
 }
}
