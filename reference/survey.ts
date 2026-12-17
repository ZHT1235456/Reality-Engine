import {Lab,type Action,type Values} from '../src/experiments/lab.ts'
import {survey} from '../src/experiments/survey.ts'
import type {CameraFrame} from '../src/sensors/camera.ts'
export type Job={label:string;params:Values;actions?:Action[];seconds:number;hz?:number}
class Samples{
 n=0;sum=0;square=0;abs=0;max=0
 add(e:number){
  if(!Number.isFinite(e))throw Error('Non-finite residual')
  this.n++;this.sum+=e;this.square+=e*e;this.abs+=Math.abs(e);this.max=Math.max(this.max,Math.abs(e))
 }
 report(){
  const {n,max}=this
  return {n,mae:this.abs/(n||1),bias:this.sum/(n||1),rmse:Math.sqrt(this.square/(n||1)),max}
 }
}
class Band{
 range:string;reference=0;depth=new Samples();pixel=new Samples();bad=0
 constructor(name:string){this.range=name}
 add(z:number,m:number,bf:number){
  this.reference++
  if(!m)return
  this.depth.add(m-z)
  const e=bf*(1/m-1/z)
  this.pixel.add(e)
  if(Math.abs(e)>1)this.bad++
 }
 report(){
  return {range:this.range,reference:this.reference,coverage:this.depth.n/(this.reference||1),bad1:this.bad/(this.depth.n||1),
   depth:this.depth.report(),px:this.pixel.report()}
 }
}
class CameraStudy{
 bg=0;bad=0;bands=['全距','0–2','2–5','5–10','>10'].map(a=>new Band(a))
 evaluate(f:CameraFrame,bf:number){
  for(let i=0;i<f.depth.length;i++){
   const z=f.truth[i],m=f.depth[i]
   if(z){
    this.bands[0].add(z,m,bf)
    this.bands[z<=2?1:z<=5?2:z<=10?3:4].add(z,m,bf)
   }else{
    this.bg++
    if(m)this.bad++
   }
  }
 }
 report(){return {background:this.bg,spurious:this.bad,falseRate:this.bad/(this.bg||1),bands:this.bands.map(b=>b.report())}}
}
/** Closed loop metrics are evaluated against truth outside the controllers.
 * Each camera or scanner packet counts once at its reception tick. */
export function trial(job:Job){
 const start=performance.now(),{hz=120,params,actions=[],seconds,label}=job
 const lab=new Lab(survey,params,hz),sensors=lab.rig.sensors!,s=sensors.config
 const depth=new CameraStudy(),laser=new Samples(),estimate=new Samples(),raw=new Samples(),lane=new Samples(),gap=new Samples()
 const arrivals=new Samples()
 let laserTruth=0,images=0,scans=0,imbalance=0,startDrive=-1,time=0,lag=0,stale=0,maxTemp=-Infinity,maxSpeed=0,maxFilm=0
 let i=0,bad=0
 for(let t=0;t<=Math.round(seconds*hz);t++){
  while(actions[i]?.tick===t)lab.apply(actions[i++])
  const p=sensors.read(),v=lab.read()
  if(!Object.values(v).every(Number.isFinite))throw Error('Divergence at '+lab.w.tick)
  const now=t/hz
  for(const packet of [p?.image,p?.sweep]){
   if(!packet)continue
   const expected=Math.ceil(packet.available*hz-1e-8)
   arrivals.add(t-expected)
   if(now<packet.available-1e-9||packet.start>packet.end||packet.end>packet.available)bad++
  }
  if(p?.image){
   images++
   depth.evaluate(p.image,s.camera.baseline*s.camera.intrinsics.fx)
  }
  if(p?.sweep){
   scans++
   for(let k=0;k<p.sweep.range.length;k++){
    const m=p.sweep.range[k],d=p.sweep.truth[k]
    if(d)laserTruth++
    if(m)laser.add(m-d)
   }
  }
  if(v.vx>.5){
   if(startDrive<0)startDrive=now
   estimate.add(v.estError)
   lane.add(v.laneError)
   if(v.gpsValid)raw.add(v.gpsError)
   if(v.stopGap>=0&&v.trueGap>=0)gap.add(v.stopGap-v.trueGap)
   time+=lab.dt
  }
  maxSpeed=Math.max(maxSpeed,v.vx)
  maxTemp=Math.max(maxTemp,v.driveTemp);maxFilm=Math.max(maxFilm,v.film)
  lag=Math.max(lag,v.gpsAge)
  stale+=v.timeout*lab.dt
  imbalance=Math.max(imbalance,Math.abs(v.filmBalance))
  if(t<Math.round(seconds*hz))lab.step()
 }
 if(i!==actions.length)throw Error('Action outside trial')
 const v=lab.read()
 return {label,seconds,hz,steps:lab.w.tick,arrival:arrivals.report(),bad,
  recipe:lab.recipe(),camera:{...depth.report(),images,drops:v.cameraDrops},laser:{...laser.report(),reference:laserTruth,scans,drops:v.laserDrops},
  nav:{estimate:estimate.report(),raw:raw.report(),lane:lane.report(),gap:gap.report(),rejects:v.ekfRejected,rewinds:v.rewinds,lag,stale},
  climate:{imbalance,maxFilm,finalFilm:v.film,supplied:v.rainSupply,maxTemp,grip:v.grip,rho:v.rho},
  driving:{startDrive,time,maxSpeed,x:v.x,z:v.z,finalSpeed:v.vx,yaw:v.yaw,firstBrake:v.firstBrake,stopped:v.stopped,stopGap:v.stopGap,trueGap:v.trueGap,minGap:v.minGap,miss:v.trueGap-lab.p.margin,
   parked:v.parked,wallImpulse:v.wallImpulse,crush:v.crush,command:v.commandedSpeed,trackRelease:v.releasedTracks,drivetrainLoss:v.driveLoss},
  ms:performance.now()-start}
}
