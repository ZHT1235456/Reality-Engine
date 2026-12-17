import {type Q,type V,unit,dot,add,sub,plus,scale,rotate,unrotate,expQ,mul,conj,logQ,identity,clamp,Y} from '../math/linear.ts'
import {type Pose,type Geometry} from '../geometry/shapes.ts'
import {RayScene,type Hit,type Triangle} from '../geometry/rays.ts'
import {transmittance,diffuseReturn} from '../environment/air.ts'
import {Random} from './sample.ts'

export type Mark='plain'|'road'|'check'|'band'|'concrete'|'rack'
export type Finish={name:string;color:number;infrared:number;mark?:Mark;pose?:Pose}
export type Paint={rgb:V;ir:number;style:Mark;pose?:Pose}
export const frameOf=(p:V,q:Q=identity()):Pose=>({p,q})
export const attach=(b:Pose,a:Pose):Pose=>({p:add(b.p,rotate(b.q,a.p)),q:mul(b.q,a.q)})
export function interpolate(a:Pose,b:Pose,x:number):Pose{
 return {p:plus(a.p,sub(b.p,a.p),x),q:mul(a.q,expQ(logQ(mul(conj(a.q),b.q)),x))}
}
export const pointIn=(pose:Pose,p:V)=>unrotate(pose.q,sub(p,pose.p))
export function transformPoint(pose:Pose,x:V){return add(pose.p,rotate(pose.q,x))}
export function srgb(x:number){
 const v=clamp(x,0,1)
 return Math.round(255*(v<=.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-.055))
}
export function linearRGB(hex:number):V{
 return [16,8,0].map(i=>{
  const v=((hex>>i)&255)/255
  return v<=.04045?v/12.92:((v+.055)/1.055)**2.4
 }) as V
}
const white=linearRGB(0xe1e8eb),black=linearRGB(0x242834),safety=linearRGB(0xe5f85c)
function grain(x:number,y:number,z:number){
 // Fixed world-space microtexture. Does not perturb geometry or the measured ranges.
 const a=Math.floor(35*x),b=Math.floor(35*y),c=Math.floor(35*z)
 let n=Math.imul(a,73856093)^Math.imul(b,19349663)^Math.imul(c,83492791)
 n=Math.imul(n^(n>>>16),0x45d9f3b)
 return ((n^(n>>>16))&1023)/1023
}
/** Periodic asphalt reflectance. Smooth aggregate texture with two spatial
 * frequencies and a fine mineral grain. UV period 2.4 m matches the road paint. */
export function asphaltTint(x:number,z:number){
 x=(x%2.4+2.4)%2.4
 const lattice=(a:number,c:number)=>{
  let n=Math.imul(a,73856093)^Math.imul(c,83492791)
  n=Math.imul(n^(n>>>16),0x45d9f3b)
  return ((n^(n>>>16))&1023)/1023-.5
 }
 const value=(n:number)=>{
  let u=x*n/2.4,v=z*n/2.4
  const a=Math.floor(u),b=(a+1)%n,c=Math.floor(v)
  u-=a;v-=c;u=u*u*(3-2*u);v=v*v*(3-2*v)
  return (1-v)*((1-u)*lattice(a,c)+u*lattice(b,c))+v*((1-u)*lattice(a,c+1)+u*lattice(b,c+1))
 }
 return 1+.47*value(68)+.41*value(257)+.18*lattice(Math.floor(x*400),Math.floor(z*400))
}
export function pigment(m:Paint,x:V,wet:number){
 const [a,b,c]=m.pose?pointIn(m.pose,x):x
 let color=m.rgb,f=1,ir=m.ir
 switch(m.style){
 case 'check':
  if((Math.floor(b*10+.00001)+Math.floor(c*10+.00001))&1){color=black;ir*=.18}
  else{color=white;ir*=1.15}
  break
 case 'band':
  if(Math.abs(b)<.11){color=(Math.floor(6*(c-b))&1)?safety:black;ir*=color===black?.22:1.3}
  break
 case 'road':{
  const w=Math.abs(c)
  if(Math.abs(w-1.18)<.032||(w<.019&&Math.floor(a*1.25)%3===0)){
   color=white;ir*=2.8
  }else f=asphaltTint(a,c)
  f*=.56+.44*wet;ir*=.34+.66*wet
  break
 }
 case 'concrete':f=.8+.4*grain(a,b,c);break
 case 'rack':
  if(Math.abs(b)>.18||Math.abs(c)>.28){color=black;ir*=.5}
  else if(Math.abs(b)<.032&&Math.abs(c)<.09){color=white;ir*=1.5}
  else f=.8+.4*grain(a,b,c)
 }
 return {color,f,ir:Math.min(1,ir)}
}
export type Pixel={radiance:V;signal:number;id:number;distance:number}
export type Illumination={alpha:number;wet:number;ambient:number;direct:number;light:V;sky:V}
export const studioLight=():Illumination=>({alpha:0,wet:1,ambient:.28,direct:.91,light:unit([-.6,1,.34]),sky:[.54,.68,.82]})
export class OpticalWorld{
 scene=new RayScene()
 names:string[]=['未命中'];paints:Paint[]=[{rgb:[0,0,0],ir:0,style:'plain'}]
 medium:Illumination
 constructor(medium=studioLight()){this.medium=medium}
 finish(f:Finish){
  if(this.names.length>=65536||!(f.infrared>=0&&f.infrared<=1))throw RangeError('Invalid optical material')
  this.names.push(f.name)
  this.paints.push({rgb:linearRGB(f.color),ir:f.infrared,style:f.mark??'plain',pose:f.pose})
  return this.names.length-1
 }
 shape(g:Geometry,f:Finish){
  const id=this.finish(f)
  this.scene.add(id,g)
  return id
 }
 mesh(t:Triangle[],f:Finish){
  const id=this.finish(f)
  for(const z of t)this.scene.triangle(id,z)
  return id
 }
 power(origin:V,d:V,h:Hit){
  if(!h.id)return 0
  const p=plus(origin,d,h.t),m=this.paints[h.id],f=pigment(m,p,this.medium.wet)
  return diffuseReturn(f.ir,-dot(h.n,d),this.medium.alpha,h.t)
 }
 /** Linear radiance units relative to the reference white diffuse target.
  * Uses one direct light with visibility and a homogeneous sky term. */
 trace(origin:V,d:V,max:number):Pixel{
  const h=this.scene.query(origin,d,max),s=this.medium
  if(!h.id)return {radiance:scale(s.sky,1-.4*clamp(d[1],0,1)),signal:0,id:0,distance:0}
  const p=plus(origin,d,h.t)
  const f=pigment(this.paints[h.id],p,s.wet)
  const direct=dot(s.light,h.n)
  const visible=direct>0&&!this.scene.query(plus(p,h.n,1e-6),s.light).id
  const light=(visible?direct*s.direct:0)+s.ambient*(.87+.13*dot(Y,h.n))
  const trans=transmittance(s.alpha,h.t)
  const radiance=plus(scale(s.sky,1-trans),f.color,trans*light*f.f)
  const signal=diffuseReturn(f.ir,-dot(h.n,d),s.alpha,h.t)
  return {radiance,signal,id:h.id,distance:h.t}
 }
}
export type RangeSpec={near:number;far:number;threshold:number;sigma:number;bias:number;resolution:number;miss:number}
export function sampleDistance(actual:number,power:number,s:RangeSpec,rng:Random,drift=0){
 if(!(actual>=s.near&&actual<=s.far&&power>=s.threshold)||s.miss&&rng.uniform()<s.miss)return 0
 const noise=s.sigma?rng.gaussian()*s.sigma*Math.sqrt(1+s.threshold/Math.max(power,1e-12)):0
 const v=actual+s.bias+drift+noise
 const r=s.resolution>0?Math.round(v/s.resolution)*s.resolution:v
 return r>=s.near&&r<=s.far?r:0
}
export type Timed={id:number;start:number;end:number;available:number}
export type StreamSpec={hz:number;latency:number;drop:number}
/** Ordered transport for finite exposures. The sensor can lose entire
 * packets. Sensor times are independent of arrival step rounding. */
export class Transport<T extends Timed>{
 spec:StreamSpec;rng:Random;private queue:T[]=[]
 dropped=0;delivered=0;latest?:T;arrival=-1
 constructor(spec:StreamSpec,seed:number){
  if(!(spec.hz>0&&spec.latency>=0&&spec.drop>=0&&spec.drop<=1))throw Error('Invalid transport timing')
  this.spec=spec;this.rng=new Random(seed)
 }
 enqueue(frame:T){
  if(this.spec.drop&&this.rng.uniform()<this.spec.drop)this.dropped++
  else this.queue.push(frame)
 }
 update(t:number){
  if(this.queue.length>1&&this.queue[1].available<=t+1e-10)throw Error('记录频率不足以分辨传感器采样')
  if(this.queue.length&&this.queue[0].available<=t+1e-10){
   this.latest=this.queue.shift();this.delivered++;this.arrival=t
  }
 }
 packet(t:number){return this.arrival===t?this.latest:undefined}
}
