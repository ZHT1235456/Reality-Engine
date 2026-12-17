import {clamp,norm,plus,rotate,type V} from '../math/linear.ts'
import type {Pose} from '../geometry/shapes.ts'
import {attach,interpolate} from './optics.ts'
import {WalkingMap,type ElevationFrame} from './elevation.ts'
import {type CameraFrame,unproject} from './camera.ts'
import {laserRay,sampleTime,type MeasuredSweep} from './lidar.ts'
import type {SensorConfig} from './rig.ts'

type Stamped=Pose&{time:number}
export class HeadHistory{
 samples:Stamped[]=[]
 append(t:number,pose:Pose){
  const a=this.samples
  if(a.length&&a.at(-1)!.time>=t)return
  a.push({time:t,p:[...pose.p],q:[...pose.q]})
  while(a.length&&a[0].time<t-1.3)a.shift()
 }
 /** No reference poses are available here. Reject extrapolation beyond
  * 12.5 ms and interpolation over a long gap in delivered tracking. */
 at(t:number):Pose|undefined{
  const s=this.samples,n=s.length
  if(!n||t<s[0].time-.0125||t>s[n-1].time+.0125)return
  if(t<=s[0].time)return s[0]
  if(t>=s[n-1].time)return s[n-1]
  let a=0,b=n-1
  while(b-a>1){const k=(a+b)>>1;if(s[k].time<=t)a=k;else b=k}
  const delta=s[b].time-s[a].time
  if(delta>.025)return
  return interpolate(s[a],s[b],(t-s[a].time)/delta)
 }
}
export type MeasuredImage=Pick<CameraFrame,'depth'|'start'|'confidence'>
export type MapOptions={spacing:number;stairs:boolean;feedback:boolean;source:number;noise:number;deskew:boolean}
export type MapQuality={ahead:number;observed:number;known:number;min:number;max:number;count:number}
const fresh=():MapQuality=>({ahead:0,observed:0,known:0,min:0,max:0,count:0})
/** The physical camera and depth reference never enter the controller.
 * Caller provides calibration, measured depths, and an estimate history. */
export class TerrainNavigator{
 history=new HeadHistory()
 config:SensorConfig;map:WalkingMap;options:MapOptions
 latest?:ElevationFrame
 quality=fresh()
 images=0;scans=0;skipped=0;noPose=0;lastValid=-1;frozen=false
 private cameraRays:V[]
 private laserRays:V[]
 constructor(config:SensorConfig,options:MapOptions){
  this.config=config;this.options=options
  this.map=new WalkingMap(options.spacing,options.stairs)
  this.map.enabled=options.feedback
  const c=config.camera.intrinsics,l=config.laser
  this.cameraRays=Array.from({length:c.width*c.height},(_,i)=>unproject(c,i%c.width,Math.floor(i/c.width),1))
  this.laserRays=Array.from({length:l.angles.length*l.columns},(_,i)=>laserRay(l,i))
 }
 private insert(pose:Pose,local:V,dist:number,uncertainty:number){
  if(!(dist>0))return
  const r=rotate(pose.q,local)
  if(r[1]>-.075)return
  const p=plus(pose.p,r,dist)
  // Joint-angle and registration terms grow with horizontal range.
  // Do not apply a near-horizontal ray as a vertical height observation.
  const sigma2=(uncertainty*r[1])**2+(r[0]**2+r[2]**2)*(dist*this.options.noise*.0017)**2
  this.map.grid.add(p[0],p[1],p[2],sigma2)
 }
 camera(t:number,img:MeasuredImage,x:number,z:number){
  if(this.options.source===2)return 0
  const c=this.config.camera
  const b=this.history.at(img.start)
  if(!b){this.noPose++;return 0}
  const e=attach(b,c.mount)
  const g=this.map.grid
  g.begin(t,x,z)
  if(img.depth.length!==this.cameraRays.length||img.confidence.length!==img.depth.length)throw Error('Elevation imager dimensions')
  for(let i=0;i<img.depth.length;i++){
   const d=img.depth[i],r=this.cameraRays[i]
   if(!d||c.matcher&&img.confidence[i]<48)continue
   const sigma=c.matcher?Math.max(.002,.22*d*d/(c.baseline*c.intrinsics.fx)):c.range.sigma/norm(r)
   this.insert(e,r,d,sigma)
  }
  this.images++
  return g.end((this.options.noise*.0012)**2)
 }
 laser(t:number,f:MeasuredSweep,x:number,z:number){
  if(this.options.source===1)return 0
  const l=this.config.laser,n=l.angles.length
  if(f.range.length!==this.laserRays.length)throw Error('Elevation scanner dimensions')
  const g=this.map.grid
  g.begin(t,x,z)
  for(let col=0;col<l.columns;col++){
   const b=this.history.at(this.options.deskew?sampleTime(f,l,col*n):f.end)
   if(!b){this.noPose++;continue}
   const p=attach(b,l.mount)
   for(let i=col*n;i<col*n+n;i++)this.insert(p,this.laserRays[i],f.range[i],l.range.sigma)
  }
  this.scans++
  return g.end((this.options.noise*.0012)**2)
 }
 receive(t:number,at:V,img?:MeasuredImage,scan?:MeasuredSweep){
  const {map}=this,g=map.grid
  g.time=t
  if(!img&&!scan)return
  if(this.frozen){this.skipped++;return}
  const [x,,z]=at
  let cells=0
  if(img)cells+=this.camera(t,img,x,z)
  if(scan)cells+=this.laser(t,scan,x,z)
  if(!cells)return
  map.treads?.update(g,x,z)
  const snapshot=this.latest=g.snapshot(x,z,.54,1.29,.54)
  const q=this.quality=fresh()
  q.min=Infinity;q.max=-Infinity
  for(let i=0;i<snapshot.sigma.length;i++){
   if(!snapshot.sigma[i])continue
   q.min=Math.min(q.min,snapshot.mean[i]);q.max=Math.max(q.max,snapshot.mean[i]);q.count++
  }
  if(!q.count)q.min=q.max=0
  let total=0,seen=0,ready=0
  // Measured area in the stance corridor 0.32–0.86 m ahead. Unknown
  // heights stay distinct from zero, including cells filled by a prior.
  for(let i=0;i<=18;i++)for(let j=-6;j<=6;j++){
   const u=x+.32+i*.03,v=z+j*.035
   total++
   if(g.at(u,v)>=0)seen++
   if(map.sample(u,v)!==undefined)ready++
  }
  q.known=ready/total;q.observed=seen/total
  if(q.known>.52)this.lastValid=t
  for(let i=0;i<34;i++){
   const u=x+.25+i*.03
   if(map.sample(u,z-.095)!==undefined&&map.sample(u,z+.095)!==undefined)q.ahead=u-x
  }
  return snapshot
 }
 /** Only slow the demand passed to the gait generator. No kinematic stop. */
 safeSpeed(t:number,requested:number,cautious:boolean){
  if(!cautious)return requested
  if(this.lastValid<0)return 0
  return requested*clamp((.55-(t-this.lastValid))/.33,0,1)
 }
}
