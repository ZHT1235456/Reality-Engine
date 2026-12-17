import {type Pose} from '../geometry/shapes.ts'
import type {RayScene} from '../geometry/rays.ts'
import {type V,add,sub,scale,plus,dot,norm,norm2,rotate,cross} from '../math/linear.ts'
import {type StreamSpec,type Timed,Transport} from './optics.ts'
import {Random} from './sample.ts'

export type EchoSpec=StreamSpec&{
 mount:V;rows:number;columns:number;front:number;aft:number;halfBeam:number
 minimum:number;maximum:number;noise:number;c:number;estimate:number;flow:V;flowEstimate:V
}
export type MovingPose=Pose&{v:V}
export type EchoFrame=Timed&{
 position:V;point:Float32Array;time:Float32Array;range:Float32Array;valid:number
 // Scoring only. Never fed into the depth protection algorithm.
 truth:Float32Array;errors:Float32Array;meanSquare:number;bias:number;missed:number
}
/** Exact moving receiver in a uniform flow; reflector fixed in the tank.
 * n is the unit transmit direction in the medium. */
export function travel(first:number,c:number,n:V,flow:V,velocity:V){
 const relative=sub(velocity,flow)
 // Receiver at v*t1, reflector at (c*n+u)*t1.
 const r=scale(plus(relative,n,-c),first)
 const a=c*c-norm2(relative),b=dot(relative,r)
 if(!(a>0&&first>=0))throw RangeError('Receiver must be subsonic')
 return first+(b+Math.sqrt(b*b+a*norm2(r)))/a
}
/** Eliminate t_return from the same geometry. No iteration or ground truth. */
export function outbound(time:number,c:number,n:V,flow:V,velocity:V){
 const relative=sub(velocity,flow)
 if(!(c>norm(relative)&&time>=0))throw RangeError('Invalid echo travel time or velocity')
 return time*(c*c-norm2(relative))/(2*c*(c-dot(n,relative)))
}
export function fan(spec:EchoSpec){
 const {rows,columns,front,aft,halfBeam}=spec
 if(!(rows>=2&&columns>=2&&Number.isInteger(rows)&&Number.isInteger(columns)&&rows*columns<=16384&&front>aft&&halfBeam>0))throw RangeError('Invalid sonar aperture')
 return Array.from({length:rows*columns},(_,i):V=>{
  const a=aft+(front-aft)*Math.floor(i/columns)/(rows-1)
  const z=halfBeam*(2*(i%columns)/(columns-1)-1)
  return [Math.sin(a)*Math.cos(z),-Math.cos(a)*Math.cos(z),Math.sin(z)]
 })
}
export function transducer(pose:MovingPose,mount:V,angular:V):MovingPose{
 const r=rotate(pose.q,mount)
 return {p:add(pose.p,r),q:pose.q,v:add(pose.v,cross(angular,r))}
}
/** Single-scatter, diffuse bed. All beams transmit at the same instant.
 * A packet is only usable after its *last* acoustic return plus latency. */
export class Sounder{
 spec:EchoSpec;stream:Transport<EchoFrame>;directions:V[];rng:Random
 next=0;serial=0;drift=0;off=false
 constructor(spec:EchoSpec,seed:number){
  if(!(spec.minimum>=0&&spec.maximum>spec.minimum&&spec.estimate>=1000&&spec.c>=1000&&spec.noise>=0&&
    spec.maximum*2.1/spec.c<1/spec.hz))throw Error('Echo outside unambiguous range')
  this.spec=spec;this.stream=new Transport(spec,seed+17)
  this.rng=new Random(seed);this.directions=fan(spec)
 }
 ping(scene:RayScene,t:number,actual:MovingPose,nav:MovingPose,immersed=true):EchoFrame{
  const {directions,rng,spec:s}=this,n=directions.length
  this.drift+=s.noise*.08e-6*rng.gaussian()/Math.sqrt(s.hz)
  const frame:EchoFrame={id:++this.serial,start:t,end:t,available:t,position:[...nav.p],
   range:new Float32Array(n),point:new Float32Array(3*n),time:new Float32Array(n),truth:new Float32Array(3*n),
   errors:new Float32Array(n),meanSquare:0,bias:0,valid:0,missed:0}
  for(let i=0;immersed&&i<n;i++){
   const d=rotate(actual.q,directions[i])
   if(d[1]>=-.025)continue
   const velocity=plus(s.flow,d,s.c),speed=norm(velocity),unit=scale(velocity,1/speed)
   const h=scene.query(actual.p,unit,s.maximum)
   if(!h.id||h.t<s.minimum)continue
   const a=-dot(unit,h.n)
   if(a<.1)continue
   const hit=plus(actual.p,unit,h.t)
   frame.truth.set(hit,3*i)
   const flight=travel(h.t/speed,s.c,d,s.flow,actual.v)
   frame.end=Math.max(frame.end,t+flight)
   if(s.noise&&rng.uniform()<s.noise*.0015/(a*a)){frame.missed++;continue}
   const reading=flight+this.drift+s.noise*(1.5e-6+2e-6*rng.gaussian()/Math.sqrt(a))
   const tof=s.noise?Math.round(1e6*reading)*1e-6:reading
   if(tof<=0)continue
   const ray=rotate(nav.q,directions[i]),time=outbound(tof,s.estimate,ray,s.flowEstimate,nav.v)
   const echo=plus(nav.p,plus(s.flowEstimate,ray,s.estimate),time)
   const err=echo[1]-hit[1]
   frame.time[i]=tof;frame.range[i]=norm(sub(echo,nav.p))
   frame.errors[i]=err
   frame.point.set(echo,3*i);frame.meanSquare+=err*err;frame.bias+=err;frame.valid++
  }
  frame.available=frame.end+s.latency
  if(frame.valid){frame.meanSquare/=frame.valid;frame.bias/=frame.valid}
  return frame
 }
 advance(scene:RayScene,t:number,actual:MovingPose,nav?:MovingPose,immersed=true){
  if(t+1e-10>=this.next){
   this.next+=(Math.floor((t+1e-10-this.next)*this.spec.hz)+1)/this.spec.hz
   if(nav&&!this.off)this.stream.enqueue(this.ping(scene,t,actual,nav,immersed))
  }
  this.stream.update(t)
 }
}
