import {type V,plus,unit,rotate,clamp} from '../math/linear.ts'
import type {Pose} from '../geometry/shapes.ts'
import {type RangeSpec,type Timed,type StreamSpec,type OpticalWorld,attach,pointIn,srgb,sampleDistance,interpolate,Transport} from './optics.ts'
import {type Matching,matchStereo} from './stereo.ts'
import {Random} from './sample.ts'

/** Right-handed sensor axes are forward +X, up +Y, image right +Z.
 * The public pixel coordinates are zero-based at the first pixel center. */
export type Calibration={width:number;height:number;fx:number;fy:number;cx:number;cy:number;k1:number;k2:number;p1:number;p2:number}
export function lens(width:number,height:number,fov:number):Calibration{
 if(![width,height].every(v=>Number.isSafeInteger(v)&&v>0)||!(fov>0&&fov<Math.PI))throw RangeError('Invalid pinhole model')
 const fx=.5*width/Math.tan(fov*.5)
 return {width,height,fx,fy:fx,cx:(width-1)*.5,cy:(height-1)*.5,k1:0,k2:0,p1:0,p2:0}
}
export function project(c:Calibration,p:V){
 const z=p[0]
 if(!(z>0))return null
 const x=p[2]/z,y=-p[1]/z,r2=x*x+y*y,f=1+r2*(c.k1+r2*c.k2)
 return {u:c.cx+c.fx*(x*f+2*c.p1*x*y+c.p2*(r2+2*x*x)),v:c.cy+c.fy*(y*f+c.p1*(r2+2*y*y)+2*c.p2*x*y),z}
}
export function projectWorld(c:Calibration,pose:Pose,p:V){return project(c,pointIn(pose,p))}
export function unproject(c:Calibration,u:number,v:number,z:number):V{
 const a=(u-c.cx)/c.fx,b=(v-c.cy)/c.fy
 let x=a,y=b
 if(c.k1||c.k2||c.p1||c.p2)for(let k=0;k<14;k++){
  const r=x*x+y*y,f=1+r*(c.k1+r*c.k2),s=2*(c.k1+2*r*c.k2)
  const e=x*f+2*c.p1*x*y+c.p2*(r+2*x*x)-a
  const d=y*f+2*c.p2*x*y+c.p1*(r+2*y*y)-b
  if(Math.max(Math.abs(e),Math.abs(d))<1e-13)break
  const A=f+s*x*x+2*c.p1*y+6*c.p2*x,B=x*y*s+2*(c.p1*x+c.p2*y),C=f+s*y*y+2*c.p2*x+6*c.p1*y
  const det=A*C-B*B
  if(det<1e-10||k===13)throw RangeError('Lens inversion failed at this pixel')
  x-=(C*e-B*d)/det;y-=(A*d-B*e)/det
 }
 return [z,-y*z,x*z]
}
export type CameraSpec=StreamSpec&{
 mount:Pose;intrinsics:Calibration;range:RangeSpec;baseline:number;matcher?:Matching
 exposure:number;noise:number;drift:number
}
export type CameraFrame=Timed&{
 pose:Pose;rgb:Uint8Array;right?:Uint8Array
 truth:Float32Array;objects:Uint16Array;depth:Float32Array
 confidence:Uint8Array;disparity?:Float32Array
}
export function frameDepth(f:CameraFrame,c:Calibration,i:number,measured=true){
 const z=(measured?f.depth:f.truth)[i]
 if(!z)return null
 return plus(f.pose.p,rotate(f.pose.q,unproject(c,i%c.width,Math.floor(i/c.width),z)),1)
}
function digital(channel:number,rng:Random,s:CameraSpec){
 const amount=s.exposure*channel
 // Unit exposure is 12,000 expected electrons at reference white.
 const sigma=s.noise*Math.sqrt(Math.max(0,amount)*12000+4**2)/12000
 return srgb(amount+(sigma?sigma*rng.gaussian():0))
}
export class Camera{
 spec:CameraSpec;rng:Random;stream:Transport<CameraFrame>;rays:V[]=[];next=0;offset=0
 constructor(spec:CameraSpec,seed:number){
  this.spec=spec;this.stream=new Transport(spec,seed+1);this.rng=new Random(seed)
  const c=spec.intrinsics
  if(spec.matcher&&(!(spec.baseline>0)||c.k1||c.k2||c.p1||c.p2))throw Error('Stereo matching requires rectified images and a positive baseline')
  if(!(c.width*c.height<=2048*1536&&c.fx>0&&c.fy>0&&spec.exposure>0))throw RangeError('Invalid sensor format')
  for(let j=0;j<c.height;j++)for(let i=0;i<c.width;i++)this.rays.push(unit(unproject(c,i,j,1)))
 }
 expose(scene:OpticalWorld,pose:Pose,id:number,t:number):CameraFrame{
  const s=this.spec,c=s.intrinsics,n=this.rays.length
  const rgb=new Uint8Array(n*3),truth=new Float32Array(n),objects=new Uint16Array(n)
  const depth=new Float32Array(n),confidence=new Uint8Array(n)
  this.offset+=s.drift*this.rng.gaussian()/Math.sqrt(s.hz)
  const capture=(data:Uint8Array,pos:V,reference:boolean)=>{
   for(let i=0;i<n;i++){
    const d=this.rays[i],x=scene.trace(pos,rotate(pose.q,d),s.range.far)
    for(let k=0;k<3;k++)data[3*i+k]=digital(x.radiance[k],this.rng,s)
    if(reference){
     objects[i]=x.id;truth[i]=x.distance*d[0]
     if(!s.matcher){
      depth[i]=sampleDistance(x.distance,x.signal,s.range,this.rng,this.offset)*d[0]
      if(depth[i])confidence[i]=Math.round(255*clamp(x.signal/(x.signal+s.range.threshold),0,1))
     }
    }
   }
  }
  capture(rgb,pose.p,true)
  const f:CameraFrame={pose,rgb,truth,objects,depth,confidence,start:t,end:t,id,available:t+s.latency}
  if(s.matcher){
   const right=f.right=new Uint8Array(3*n)
   capture(right,plus(pose.p,rotate(pose.q,[0,0,s.baseline]),1),false)
   const match=matchStereo(rgb,right,c.width,c.height,s.matcher)
   f.disparity=match.disparity
   for(let i=0;i<n;i++){
    if(!match.disparity[i])continue
    const z=s.baseline*c.fx/match.disparity[i],r=z/this.rays[i][0]
    if(r<s.range.near||r>s.range.far)continue
    depth[i]=z;confidence[i]=match.confidence[i]
   }
  }
  return f
 }
 advance(scene:OpticalWorld,t0:number,t:number,prev:Pose,b:Pose){
  const next=this.next/this.spec.hz
  if(t+1e-10>=next){
   if(next<t0-1e-9)throw Error('Missed camera exposure')
   const x=attach(t===t0?b:interpolate(prev,b,clamp((next-t0)/(t-t0),0,1)),this.spec.mount)
   this.stream.enqueue(this.expose(scene,x,this.next++,next))
  }
  this.stream.update(t)
 }
}
