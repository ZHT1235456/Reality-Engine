import {Camera,lens,type CameraSpec,type CameraFrame} from './camera.ts'
import {Scanner,type LaserSpec,type Sweep} from './lidar.ts'
import {OpticalWorld,frameOf,type Finish} from './optics.ts'
import {type Pose,type Geometry} from '../geometry/shapes.ts'
import {type V,sub} from '../math/linear.ts'
import {referenceStereo} from './stereo.ts'

export type SensorBundle={echo?:import('./sonar.ts').EchoFrame;image?:CameraFrame;sweep?:Sweep;elevation?:import('./elevation.ts').ElevationFrame}
export type SensorConfig={sonar?:import('./sonar.ts').EchoSpec;mapSpacing?:number;camera:CameraSpec;laser:LaserSpec;objects:string[];host:string}
export type MountedSensors={config:SensorConfig;read:()=>SensorBundle|undefined}
export type SensorOptions={noise:number;rate:number;latency:number;loss:number;columns:number;resolution:number;mode:number;quality?:number;seed:number;exposure:number}
export function sensorSpecs(camera:Pose,laser:Pose,baseline:number,p:SensorOptions){
 const noise=p.noise
 const timing={hz:p.rate,latency:p.latency*.001,drop:p.loss*.01}
 const width=[96,160,256,384][p.resolution]
 const c:CameraSpec={...timing,hz:Math.min(p.rate,15),mount:camera,baseline,intrinsics:lens(width,width*9/16,Math.PI/2),
  noise,drift:.0002*noise,exposure:p.exposure,range:{near:.16,far:24,threshold:1.8e-4,sigma:.003*noise,bias:.0011*noise,resolution:.001*noise,miss:.001*noise}}
 if(p.mode>0)c.matcher={...referenceStereo,directions:p.mode===2?8:4,disparities:width/4,island:8,
  minContrast:p.quality===0?0:Math.max(.5,2.3*noise),minDisparity:p.quality===2?2:0}
 const l:LaserSpec={...timing,mount:laser,drift:.0005*noise,columns:p.columns,angles:Array.from({length:16},(_,j)=>(2*j-15)*Math.PI/180),
  range:{near:.15,far:25,threshold:2.5e-4,sigma:.006*noise,bias:.002*noise,resolution:.002*noise,miss:.002*noise}}
 return {camera:c,laser:l}
}
export function roverInstruments(center:V,p:SensorOptions){
 return sensorSpecs(frameOf(sub([.302,.171,-.047],center)),frameOf(sub([.221,.249,0],center)),.094,p)
}
function summary(estimate:Float32Array,truth:Float32Array){
 let n=0,r=0,mae=0,sq=0,worst=0,phantom=0
 for(let i=0;i<truth.length;i++)if(truth[i]){
  n++
  if(estimate[i]){
   const e=Math.abs(estimate[i]-truth[i])
   r++;mae+=e;sq+=e*e;worst=Math.max(worst,e)
  }
 }else if(estimate[i])phantom++
 return {truth:n,phantom,phantomRate:truth.length>n?phantom/(truth.length-n):0,count:r,coverage:n?r/n:0,mae:r?mae/r:0,rmse:r?Math.sqrt(sq/r):0,max:worst}
}
export function poseSnapshot(pose:Pose):Pose{return {p:[...pose.p],q:[...pose.q]}}
export class Perception{
 camera:Camera;laser:Scanner;world:OpticalWorld;config:SensorConfig;last:Pose;time=0
 image=summary(new Float32Array(),new Float32Array());scan=this.image
 constructor(host:string,spec:{camera:CameraSpec;laser:LaserSpec},seed:number,scene:OpticalWorld,pose:Pose){
  this.camera=new Camera(spec.camera,seed+188)
  this.laser=new Scanner(spec.laser,seed+424)
  this.world=scene;this.config={...spec,host,objects:scene.names}
  this.last=poseSnapshot(pose)
  this.advance(0,pose)
 }
 advance(t:number,b:Pose){
  const s=this.world
  this.camera.advance(s,this.time,t,this.last,b)
  this.laser.advance(s,this.time,t,this.last,b)
  this.time=t;this.last=poseSnapshot(b)
  const f=this.camera.stream.packet(t),q=this.laser.stream.packet(t)
  if(f)this.image=summary(f.depth,f.truth)
  if(q)this.scan=summary(q.range,q.truth)
 }
 read(){
  const image=this.camera.stream.packet(this.time),sweep=this.laser.stream.packet(this.time)
  return image||sweep?{image,sweep}:undefined
 }
 rig():MountedSensors{return {config:this.config,read:()=>this.read()}}
 diagnostics(){
  const c=this.camera.stream,l=this.laser.stream,f=this.image,a=this.scan
  return {cameraFrames:c.delivered,cameraDrops:c.dropped,imageAge:c.latest?this.time-c.latest.start:-1,
   laserSweeps:l.delivered,laserDrops:l.dropped,laserAge:l.latest?this.time-l.latest.end:-1,
   laserHits:a.count,laserCoverage:100*a.coverage,laserMAE:1000*a.mae,laserRMSE:1000*a.rmse,
   depthPhantom:f.phantom,depthPhantomRate:100*f.phantomRate,depthValid:f.count,depthCoverage:100*f.coverage,depthMAE:1000*f.mae,depthRMSE:1000*f.rmse,depthMax:f.max}
 }
}
export function estimateRecording(s:SensorConfig,seconds:number,hz:number){
 const pixels=s.camera.intrinsics.width*s.camera.intrinsics.height,lasers=s.laser.columns
 const images=1+Math.ceil(seconds*s.camera.hz),scans=1+Math.ceil(seconds*s.laser.hz)
 const maps=s.mapSpacing?(images+scans)*Math.ceil(1.87/s.mapSpacing)*Math.ceil(1.12/s.mapSpacing)*12:0
 const ping=s.sonar?(seconds*s.sonar.hz+1)*(s.sonar.columns*s.sonar.rows*36+1024):0
 return maps+ping+images*pixels*(s.camera.matcher?21:14)+scans*lasers*(7*8+s.laser.angles.length*14)+seconds*hz*9500
}
export function fixedWorld(surfaces:{shape:Geometry;appearance:Finish}[]){
 const s=new OpticalWorld()
 for(const v of surfaces)s.shape(v.shape,v.appearance)
 s.scene.finish()
 return s
}
