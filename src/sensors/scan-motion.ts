import type {Pose} from '../geometry/shapes.ts'
import {type V,plus,sub,rotate,qnorm} from '../math/linear.ts'
import {PlaneAtlas,composePose,relativePose,type ScanOptions,type ScanUpdate} from './registration.ts'

export type StampedPose=Pose&{t:number}
/** Monotonic, short extrapolation-free pose buffer. Linear translation,
 * shortest-arc normalized quaternion interpolation for adjacent IMU ticks. */
export class PoseHistory{
 samples:StampedPose[]=[]
 cursor=0
 push(a:StampedPose){
  if(!(a.t>(this.samples.at(-1)?.t??-Infinity)&&Number.isFinite(a.t)))throw Error('Out of order pose')
  this.samples.push({p:[...a.p],q:[...a.q],t:a.t})
 }
 at(t:number,limit=.03):Pose|undefined{
  const v=this.samples,n=v.length
  if(!n||t<v[0].t||t>v[n-1].t||!Number.isFinite(t))return
  let i=this.cursor
  while(i>0&&v[i].t>t)i--
  while(i+1<n&&v[i+1].t<=t)i++
  this.cursor=i
  const a=v[i]
  if(t===a.t)return a
  const b=v[i+1],dt=b.t-a.t
  if(dt>limit)return
  const x=(t-a.t)/dt
  const s=a.q,u=b.q,y=s[0]*u[0]+s[1]*u[1]+s[2]*u[2]+s[3]*u[3]<0?-x:x
  return {p:plus(a.p,sub(b.p,a.p),x),q:qnorm([(1-x)*s[0]+y*u[0],(1-x)*s[1]+y*u[1],(1-x)*s[2]+y*u[2],(1-x)*s[3]+y*u[3]])}
 }
}
/** Input x/y/z after calibration to body axes at the actual firing time.
 * Reading poses after the scan has ended is unnecessary. */
export function deskewReturns(data:ArrayLike<number>,start:number,end:number,history:PoseHistory,deskew=true){
 const last=history.at(end),cloud:V[]=[]
 if(!last)return cloud
 if(data.length%4!==0||start>end)throw Error('Expected [offset,x,y,z] points')
 for(let i=0;i<data.length;i+=4){
  const t=start+data[i]
  if(!(t>=start&&t<=end+1e-7))throw Error('Return outside scan interval')
  const p:V=[data[i+1],data[i+2],data[i+3]]
  if(!p.every(Number.isFinite))continue
  if(!deskew){cloud.push(p);continue}
  const pose=history.at(Math.min(end,t))
  if(!pose)continue
  const q=relativePose(last,pose)
  cloud.push(plus(q.p,rotate(q.q,p),1))
 }
 return cloud
}
/** Frame-to-map correction of a causal, relative-motion stream. The map
 * never integrates the frame before it is scored. */
export class ScanOdometry{
 map:PlaneAtlas
 last?:{t:number;prior:Pose;estimate:Pose}
 inserted=0;rejected=0
 constructor(options:Partial<ScanOptions>={}){this.map=new PlaneAtlas(options)}
 push(t:number,prior:Pose,cloud:V[]){
  if(!(t>(this.last?.t??-Infinity)&&Number.isFinite(t)))throw Error('Invalid scan sequence')
  const estimate=this.last?composePose(this.last.estimate,relativePose(this.last.prior,prior)):prior
  const warmup=this.map.scans<2
  const a:ScanUpdate=warmup?{pose:estimate,matches:0,rmse:0,iterations:0,used:0,accepted:false,shift:0,turn:0,conditioning:0}:this.map.fit(estimate,cloud)
  if((warmup||a.accepted)&&cloud.length>=this.map.options.minInliers){
   this.map.integrate(a.pose,cloud);this.inserted++
  }else this.rejected++
  this.last={t,prior,estimate:a.pose}
  return a
 }
}
