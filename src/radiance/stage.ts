import {cross,unit,dot,plus,sub,norm,scale,had,add,type V} from '../math/linear.ts'
import type {Placement} from '../tracing/scene.ts'
import type {Optics} from '../tracing/interface.ts'
import type {Ray} from '../tracing/ray.ts'
import type {Offshore,Pupil} from './exterior.ts'

export type Camera={
 eye:V;forward:V;right:V;up:V
 tanY:number;aspect:number;shiftX:number;shiftY:number;focus:number;stop:number
}
export type Finish={
 base:V;rough:number;metal:number;emission:V;opacity:number;cut:number;coat:number;coatRough:number
 ior:number;thin:boolean;anisotropy:number;grain:number
 layer:number;flags:number;tx:V;ty:V
}
export function paint(base:V,rough=.62,metal=0):Finish{
 return {base,rough,metal,emission:[0,0,0],opacity:1,cut:0,coat:0,coatRough:.18,ior:1.5,thin:false,
  anisotropy:0,grain:0,layer:-1,flags:0,tx:[1,0,0],ty:[0,1,0]}
}
export type Stage={
 placements:Placement[]
 films:Finish[]
 maps:Uint8Array<ArrayBuffer>[]
 size:number
 anchor:V
 lens:Camera
 optics:Optics
 span:number
 water:'none'|'tank'|'sea'
 info:string[]
 offshore?:Offshore
 pupil?:Pupil
}

export function packMaterials(materials:Finish[]){
 if(!materials.length)throw Error('没有可用表面。')
 const data=new Float32Array(materials.length*24)
 materials.forEach((m,i)=>{
  data.set([...m.base,m.rough,...m.emission,m.metal,m.opacity,m.cut,m.ior,Number(m.thin),
   m.coat,m.coatRough,m.anisotropy,m.grain,...m.tx,m.layer,...m.ty,m.flags],24*i)
 })
 if(!data.every(Number.isFinite))throw Error('材质含不可用的参数。')
 return data
}

/** Sensor height 24 mm. Shift values are in normalized device coordinates.
 * All coordinates are relative to anchor to retain sub-millimetre detail. */
export function opticsGeometry(c:Camera){
 const image=.012/c.tanY
 const focal=image*c.focus/(image+c.focus)
 return {focal,radius:c.stop>0?focal/(2*c.stop):0}
}
export function cameraRay(c:Camera,u:number,v:number,x=0,y=0):Ray{
 const aperture=opticsGeometry(c).radius
 const at=plus(plus(c.eye,c.right,x*aperture),c.up,y*aperture)
 const forward=plus(plus(c.forward,c.right,(2*u-1+c.shiftX)*c.tanY*c.aspect),c.up,(1-2*v+c.shiftY)*c.tanY)
 return {origin:at,dir:unit(sub(plus(c.eye,forward,c.focus),at))}
}

export type Panel={direction:V;right:V;up:V;w:number;h:number;light:V;weight:number}
export type Sky={top:V;horizon:V;base:V;boxes:Panel[]}
export type LightName='polar'|'diffuse'|'sun'|'warm'|'white'
export const luma:V=[.2126,.7152,.0722]
export const luminance=(x:V)=>dot(luma,x)

function rectangle(d:V,w:number,h:number,color:V,power:number):Panel{
 const direction=unit(d),right=unit(cross(direction,Math.abs(direction[1])>.995?[0,0,-1]:[0,1,0]))
 const up=cross(right,direction)
 return {direction,right,up,w,h,light:scale(color,power/(4*w*h)),weight:power*luminance(color)}
}

/** Distant rectangular panels in the tangent plane at unit radius.
 * Radiance is in relative linear RGB units. Directions are world fixed. */
export function studio(name:LightName):Sky{
 const box=rectangle
 let sky:Sky
 switch(name){
 case 'white':return {top:[1,1,1],horizon:[1,1,1],base:[1,1,1],boxes:[]}
 case 'polar':sky={
  top:[.48,.58,.78],horizon:[.045,.081,.145],base:[.012,.017,.025],boxes:[
   box([1.2,2,1.35],.60,.32,[.92,.967,1],3.4),
   box([-2.5,1,-3.9],.82,.116,[.36,.72,1],3.8),
   box([-2.4,.7,.95],.108,.64,[.76,.88,1],1.52)]
 };break
 case 'diffuse':sky={
  top:[.80,.85,.92],horizon:[.31,.328,.36],base:[.085,.091,.1],boxes:[
   box([1.27,2,.7],.88,.53,[1,.985,.94],3.6),
   box([-1.2,.8,-1],.75,.24,[.95,.975,1],2.3),
   box([-1,.4,1.9],.63,.8,[.96,.99,1],1.2)]
 };break
 case 'sun':sky={
  top:[.18,.42,.9],horizon:[.91,.95,1],base:[.1,.094,.076],boxes:[
   box([1.5,2,-.6],.057,.057,[1,.906,.76],3.1)]
 };break
 case 'warm':sky={
  top:[.22,.19,.18],horizon:[.084,.062,.05],base:[.018,.013,.011],boxes:[
   box([-1.5,.83,1.9],.26,.53,[1,.69,.42],3.8),
   box([1.3,1.4,-2.5],.52,.11,[.86,.94,1],4.1),
   box([.41,.96,1.4],.51,.8,[1,.94,.84],.82)]
 };break
 }
 const total=sky.boxes.reduce((p,b)=>p+b.weight,0)
 for(const b of sky.boxes)b.weight/=total
 return sky
}

/** Independent reference for area-to-solid-angle sampling and MIS tests. */
export function lightDensity(s:Sky,d:V){
 let pdf=0,value:V=[0,0,0]
 for(const b of s.boxes){
  const z=dot(d,b.direction)
  if(z<=0||Math.abs(dot(d,b.right))>z*b.w||Math.abs(dot(d,b.up))>z*b.h)continue
  pdf+=b.weight/(4*b.w*b.h*z*z*z)
  value=add(value,b.light)
 }
 return {pdf,value}
}
export function lightSample(s:Sky,r:number,u:number,v:number){
 if(!s.boxes.length)throw Error('No panels')
 let p=0,selected=s.boxes.at(-1)!
 for(const b of s.boxes){
  p+=b.weight
  if(r<p){selected=b;break}
 }
 const q=selected,d=unit(plus(plus(q.direction,q.right,q.w*(2*u-1)),q.up,q.h*(2*v-1)))
 const {pdf,value}=lightDensity(s,d)
 return {d,pdf,radiance:value}
}
export function diffuseLight(s:Sky,normal:V,steps=100){
 let e:V=[0,0,0]
 for(const b of s.boxes){
  const W=2*b.w/steps,H=2*b.h/steps
  let sum=0
  for(let i=0;i<steps;i++)for(let j=0;j<steps;j++){
   const d=plus(plus(b.direction,b.right,(i+.5)*W-b.w),b.up,(j+.5)*H-b.h)
   sum+=Math.max(0,dot(normal,d))/norm(d)**4*W*H
  }
  e=plus(e,b.light,sum)
 }
 return had(e,[1/Math.PI,1/Math.PI,1/Math.PI])
}

export type Quality={width:number;height:number;depth:number;segments:number;seed:number;light:LightName;lens:Camera}
export const baseSeed=431867
const primes=[2,3,5,7,11,13,17,19,23,29,31,37,41,43,47,53]
export function halton(index:number,b:number){
 let value=0,f=1/b
 while(index>0){value+=index%b*f;index=Math.floor(index/b);f/=b}
 return value
}
export const uniformWords=116
/** One sequence per half. Separate random shifts are applied on device. */
export function packedShot(p:Quality,sample:number,start:number,count:number,scene?:Pick<Stage,'offshore'|'anchor'|'pupil'>){
 const a=new Float32Array(uniformWords),bits=new Uint32Array(a.buffer)
 const {lens:c,width,height,seed,depth}=p
 const {radius}=opticsGeometry(c)
 const sky=studio(p.light)
 bits.set([width,height,start,count,sample,depth,seed,sky.boxes.length])
 a.set([...c.eye,radius,...c.forward,c.focus,...c.right,c.tanY*width/height,...c.up,c.tanY,
  c.shiftX,c.shiftY,0,0,...sky.top,0,...sky.horizon,0,...sky.base,0],8)
 bits[27]=p.segments
 sky.boxes.forEach((b,j)=>a.set([...b.direction,b.weight,...b.right,b.w,...b.up,b.h,...b.light,0],40+16*j))
 for(let i=0;i<16;i++)a[88+i]=halton(1+(sample>>1),primes[i])
 const ocean=scene?.offshore
 if(scene&&ocean){
  const [x,y,z]=scene.anchor
  a.set([ocean.x0-x,ocean.z0-z,ocean.x1-x,ocean.z1-z,x,z,ocean.size,ocean.bottom-y,ocean.level-y],104)
  bits[113]=ocean.material
  bits[114]=1
 }
 if(scene?.pupil){
  if(radius>=scene.pupil.clearance)throw Error('光圈范围跨越介质，需缩小光圈或改用针孔。')
  bits[115]=scene.pupil.medium
 }
 return a
}
