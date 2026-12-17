import {type V,plus,rotate,clamp} from '../math/linear.ts'
import type {Pose} from '../geometry/shapes.ts'
import {type RangeSpec,type Timed,type StreamSpec,type OpticalWorld,attach,sampleDistance,interpolate,Transport} from './optics.ts'
import {Random} from './sample.ts'
export type LaserSpec=StreamSpec&{
 /** Optional forward sector. Column centers span the open interval ±sector/2. */
 sector?:number;mount:Pose;columns:number;angles:number[];range:RangeSpec;drift:number
}
export type MeasuredSweep=Timed&{range:Float32Array;intensity:Float32Array}
export type Sweep=MeasuredSweep&{
 truth:Float32Array;objects:Uint16Array;poses:Float64Array
}
export function laserRay(spec:LaserSpec,i:number):V{
 const n=spec.angles.length
 // From rear through left and forward to the right. Simultaneous vertical channels.
 const az=spec.sector?spec.sector*((Math.floor(i/n)+.5)/spec.columns-.5):2*Math.PI*(Math.floor(i/n)/spec.columns-.5),el=spec.angles[i%n]
 return [Math.cos(az)*Math.cos(el),Math.sin(el),Math.sin(az)*Math.cos(el)]
}
export function rayPose(s:Sweep,column:number):Pose{
 const k=column*7,v=s.poses
 return {p:[v[k],v[k+1],v[k+2]],q:[v[k+3],v[k+4],v[k+5],v[k+6]]}
}
export function lidarPoint(s:Sweep,spec:LaserSpec,i:number,truth=false,rolling=true){
 const d=(truth?s.truth:s.range)[i]
 if(!d)return null
 const b=rayPose(s,rolling?Math.floor(i/spec.angles.length):spec.columns-1)
 return plus(b.p,rotate(b.q,laserRay(spec,i)),d)
}
export function sampleTime(s:Timed,spec:LaserSpec,i:number){return s.start+Math.floor(i/spec.angles.length)/(spec.hz*spec.columns)}
function empty(s:LaserSpec,id:number):Sweep{
 const n=s.columns*s.angles.length,end=(id+1)/s.hz
 return {id,start:id/s.hz,end,available:end+s.latency,range:new Float32Array(n),intensity:new Float32Array(n),
  truth:new Float32Array(n),objects:new Uint16Array(n),poses:new Float64Array(s.columns*7)}
}
/** Continuous spinning LiDAR. Each azimuth column uses the interpolated
 * instrument pose at the physical firing time. Completed scans are immutable. */
export class Scanner{
 spec:LaserSpec;rng:Random;stream:Transport<Sweep>;rays:V[]=[]
 next=0;current:Sweep;biases:Float64Array
 constructor(spec:LaserSpec,seed:number){
  this.spec=spec;this.stream=new Transport(spec,seed+1);this.rng=new Random(seed)
  if(spec.sector!==undefined&&!(spec.sector>0&&spec.sector<=2*Math.PI))throw RangeError('Invalid scanner field of view')
  if(!(Number.isSafeInteger(spec.columns)&&spec.columns>=4&&spec.angles.length>0&&spec.columns*spec.angles.length<=1e6))throw RangeError('Invalid scanner')
  this.biases=new Float64Array(spec.angles.length)
  this.current=empty(spec,0)
  for(let i=0;i<this.current.range.length;i++)this.rays.push(laserRay(spec,i))
 }
 advance(scene:OpticalWorld,t0:number,t:number,a:Pose,b:Pose){
  const s=this.spec,m=s.angles.length,rate=s.hz*s.columns
  while(this.next/rate<=t+1e-10){
   const sample=this.next/rate
   if(sample<t0-1e-9)throw Error('Missed laser firing')
   if(this.next&&this.next%s.columns===0){
    this.stream.enqueue(this.current)
    this.current=empty(s,this.next/s.columns)
   }
   const k=this.next%s.columns,f=this.current
   const x=attach(t===t0?b:interpolate(a,b,clamp((sample-t0)/(t-t0),0,1)),s.mount)
   f.poses.set(x.p,7*k);f.poses.set(x.q,7*k+3)
   for(let j=0;j<m;j++){
    const i=k*m+j,d=rotate(x.q,this.rays[i]),h=scene.scene.query(x.p,d,s.range.far)
    if(s.drift)this.biases[j]+=s.drift*this.rng.gaussian()/Math.sqrt(rate)
    if(!h.id)continue
    f.truth[i]=h.t;f.objects[i]=h.id
    const power=scene.power(x.p,d,h)
    const r=sampleDistance(h.t,power,s.range,this.rng,this.biases[j])
    if(r){f.range[i]=r;f.intensity[i]=power}
   }
   this.next++
  }
  this.stream.update(t)
 }
}
