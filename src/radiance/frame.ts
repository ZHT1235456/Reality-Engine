import {clamp,type V} from '../math/linear.ts'
import type {Quality,Stage} from './stage.ts'
import type {Layout} from '../tracing/scene.ts'

export type Configuration={quality:Quality;goal:number;paused:boolean;generation:number}
export type Ready={op:'ready';adapter:string;acceleration:Layout['stats'];build:number;setup:number;bytes:number;clock:boolean}
export const counterWords=22
export type Counters={escaped:number;roulette:number;rejected:number;limit:number;order:number;open:number;invalid:number;bounceLimit:number;
  hits:number;shadows:number;scattered:number;interfaces:number;critical:number;deferred:number;longestChain:number;zeroChord:number;bonded:number;outerWater:number;seabed:number}
export type Diagnostics={
 rgb:V;max:number;rms:number;relative?:number
}
export type Progress={
 generation:number;n:number;k:number;bytes:number;gpuMs:number;wallMs:number;timed:number;batches:number;maxTileMs:number;maxBatch:number;minBatch:number
}
export type Warning={origin:V;iteration:number;dir:V;pixel:number;hit:V;medium:number;prior:number[];current:number[]}
export type Frame=Progress&{stats:Diagnostics;counts:Counters;warnings:Warning[];firstPath?:Warning[]}
export type Request=
 {op:'create';stage:Stage}|{op:'set';data:Configuration}|{op:'pick';u:number;v:number;generation:number}
export type Response=
 Ready|{op:'rest';generation:number}|{op:'live';data:Progress}|{op:'image';pixels:Float32Array<ArrayBuffer>;data:Frame}|
 {op:'pick';generation:number;depth:number;name:string}|{op:'error';message:string}

export function checkQuality(q:Quality){
 const {width:w,height:h,depth,lens:c}=q
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w*h>2097152)throw Error('分辨率超出 2,097,152 像素上限。')
 if(!Number.isSafeInteger(depth)||depth<1||depth>24)throw Error('反射深度超出范围。')
 if(!Number.isSafeInteger(q.segments)||q.segments<1||q.segments>2048)throw Error('光路段数超出范围。')
 if(![...c.eye,...c.forward,...c.up,...c.right,c.shiftX,c.shiftY,c.focus,c.stop,c.tanY].every(Number.isFinite)||
    c.focus<=0||c.stop<0||c.tanY<=0)throw Error('无效的镜头参数。')
}
export function counters(v:Uint32Array|number[]):Counters{
 const [escaped,roulette,rejected,limit,order,open,invalid,bounceLimit,hits,shadows,scattered,interfaces,critical]=v
 return {escaped,roulette,rejected,limit,order,open,invalid,bounceLimit,hits,shadows,scattered,interfaces,critical,
  deferred:v[16],longestChain:v[17],zeroChord:v[18],bonded:v[19],outerWater:v[20],seabed:v[21]}
}

/** Independent random shifts give two equal-size estimates at even N.
 * Their half-difference estimates noise, not model or truncation error. */
export function resolve(image:Float32Array,n:number){
 if(!Number.isInteger(n)||n<1||!image.length||image.length%8!==0)throw Error('无效的线性图像。')
 const len=image.length/8
 const pixels=new Float32Array(4*len)
 let max=0,unscaled=0,variance=0
 const rgb:V=[0,0,0],odd=n>>1
 for(let i=0,k=0;i<image.length;i+=8,k+=4){
  if(image[i+3]!==n-odd||image[i+7]!==odd)throw Error('采样计数不一致，出图已停止。')
  for(let j=0;j<3;j++){
   const a=image[i+j],b=image[i+j+4],v=(a+b)/n
   if(!(v>=0&&Number.isFinite(v)))throw Error('图像包含无效亮度。')
   rgb[j]+=v
   variance+=((a-b)/n)**2
   unscaled+=v*v
   max=Math.max(max,v)
   pixels[k+j]=v
  }
  pixels[k+3]=1
 }
 const stats:Diagnostics={
  rgb:rgb.map(k=>k/len) as V,max,rms:Math.sqrt(unscaled/(3*len)),
  relative:n%2===0&&unscaled?Math.sqrt(variance/unscaled):undefined
 }
 return {pixels,stats}
}

/** Display transform only. Linear EXR never uses this mapping. */
export function curve(x:number){
 // Rational filmic curve followed by the sRGB EOTF inverse.
 const y=clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0,1)
 return y<=.0031308?12.92*y:1.055*y**(1/2.4)-.055
}
const table=Uint8ClampedArray.from({length:32769},(_,i)=>Math.round(255*curve(i/4096)))
export function tonemap(pixels:Float32Array,gain:number,buf=new Uint8ClampedArray(pixels.length)){
 const k=4096*2**gain
 for(let i=0;i<pixels.length;i+=4){
  for(let j=0;j<3;j++)buf[i+j]=table[Math.max(0,Math.min(table.length-1,Math.round(k*pixels[i+j])))]
  buf[i+3]=255
 }
 return buf
}
