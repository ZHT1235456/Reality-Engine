import {image} from './swell-image.ts'
import type {WaveGrid} from '../hydro/wavegrid.ts'
import type {V} from '../math/linear.ts'

type Exports=WebAssembly.Exports&{
 memory:WebAssembly.Memory
 create:(n:number,band:number,m:number,waves:number)=>number
 field:(id:number)=>number
 transform:()=>void
 project:()=>void
}
let compiled:WebAssembly.Module|undefined
export class Swell{
 readonly api:Exports
 readonly count:number
 readonly x:Float64Array
 readonly z:Float64Array
 readonly wave:Float64Array
 readonly p:Float32Array
 readonly normal:Float32Array
 constructor(g:WaveGrid,count:number){
  compiled??=new WebAssembly.Module(Uint8Array.from(atob(image),ch=>ch.charCodeAt(0)))
  const api=this.api=new WebAssembly.Instance(compiled).exports as Exports
  const {n,incident:l,fft}=g,waves=l.train.resolved.length
  if(!api.create(n,l.surface.band,count,waves))throw Error('波面尺寸超过本机加速范围')
  const mem=api.memory.buffer
  const d=(j:number,length:number)=>new Float64Array(mem,api.field(j),length)
  this.count=count
  this.x=d(6,count*(4+2*waves));this.z=d(7,this.x.length);this.wave=d(8,2+2*waves)
  this.p=new Float32Array(mem,api.field(9),3*count**2)
  this.normal=new Float32Array(mem,api.field(10),this.p.length)
  d(4,n/2).set(fft.c);d(5,n/2).set(fft.s)
  // Commit the shared memory views together only once creation succeeds.
  const data=[g.height,g.padding,g.dx,g.dz].map((src,i)=>{
   const dst=d(i,n*n)
   dst.set(src)
   return dst
  })
  ;[g.height,g.padding,g.dx,g.dz]=data
  g.swell=this
 }
 project(g:WaveGrid,indices:Int32Array,center:V,t:number,p:Float32Array,n:Float32Array){
  const {step:d,incident:l}=g,c=l.surface.current
  const {x,z,wave,count}=this,list=l.train.resolved
  const mask=g.n-1,X=c[0]*t,Z=c[2]*t
  const m=Math.round((center[0]-X)/d),r=Math.round((center[2]-Z)/d)
  const ax=wave[0]=l.direction[0]*l.k,az=wave[1]=l.direction[2]*l.k
  for(let i=0;i<list.length;i++){
   wave[2+2*i]=list[i].kx;wave[3+2*i]=list[i].kz
  }
  for(let j=0,k=0;j<count;j++){
   const ix=m+indices[j],iz=r+indices[j]
   const u=ix*d+X,v=iz*d+Z,angle=v*az-l.frequency*t
   x[k]=u;z[k]=v
   x[k+1]=ix&mask;z[k+1]=iz&mask
   x[k+2]=l.amplitude*Math.cos(u*ax);x[k+3]=l.amplitude*Math.sin(u*ax)
   z[k+2]=Math.cos(angle);z[k+3]=Math.sin(angle);k+=4
   for(let i=0;i<list.length;i++){
    const q=list[i],a=u*q.kx+q.phase-t*q.frequency,b=v*q.kz
    x[k]=q.amp*Math.cos(a);x[k+1]=q.amp*Math.sin(a)
    z[k]=Math.cos(b);z[k+1]=Math.sin(b);k+=2
   }
  }
  this.api.project()
  p.set(this.p);n.set(this.normal)
 }
}
export function accelerateSea(g:WaveGrid,count:number){
 try{return new Swell(g,count)}
 catch(e){
  console.warn('波面采用 TypeScript 双精度计算',e)
  return undefined
 }
}
