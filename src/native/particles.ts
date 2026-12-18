import {image} from './particle-image.ts'
import type {Faces} from '../fluid/mac.ts'
import type {Liquid} from '../fluid/liquid.ts'
import type {PairRemap} from '../fluid/remap.ts'

type WasmParticle=WebAssembly.Exports&{
 memory:WebAssembly.Memory
 create:(nx:number,ny:number,nz:number,n:number,h:number,x:number,y:number,z:number)=>number
 field:(id:number)=>number
 transfer:(scatter:number,affine:number,blend:number)=>void
 sample:()=>void
 midpoint:(h:number)=>void
 redistribute:(mass:number,radius:number,relax:number,prune:number)=>void
}
let compiled:WebAssembly.Module|undefined
let support:boolean|undefined
export function supportsParticleSIMD(){
 if(support!==undefined)return support
 try{
  const bytes=Uint8Array.from(atob(image),ch=>ch.charCodeAt(0))
  compiled=new WebAssembly.Module(bytes)
  return support=true
 }catch{return support=false}
}
/** Arrays are stable views of one instance's memory. A renderer or file
 * writer must own a copy, never detach an array of the evolving state. */
export class ParticleKernel{
 readonly wasm:WasmParticle
 readonly stats:Float64Array
 prune=true
 checks=0
 skips=0
 constructor(s:Liquid){
  if(!supportsParticleSIMD())throw Error('当前运行环境不支持粒子 WASM SIMD，可选择 TypeScript 内核')
  const e=this.wasm=new WebAssembly.Instance(compiled!).exports as WasmParticle
  const m=s.grid,n=s.count
  if(!e.create(m.nx,m.ny,m.nz,n,m.dx,...m.spec.lo))throw Error('网格或粒子数量超出本机内核容量，可选择 TypeScript')
  const mem=e.memory.buffer
  function field(id:number,size:number){
   const ptr=e.field(id)
   if(ptr<=0||ptr%8)throw Error('粒子内核地址不匹配')
   return new Float64Array(mem,ptr,size)
  }
  function faces(id:number,old:Faces):Faces{
   return old.map((v,k)=>{
    const x=field(id+k,m.n)
    x.set(v)
    return x
   }) as Faces
  }
  function bind(id:number,v:Float64Array){
   const next=field(id,v.length);next.set(v);return next
  }
  s.x=bind(0,s.x);s.v=bind(1,s.v);s.G=bind(2,s.G);s.advect=bind(3,s.advect)
  s.pressure=bind(4,s.pressure)
  m.pressure=bind(5,m.pressure)
  m.v=faces(6,m.v)
  if(s.air)s.air.v=m.v
  s.weights=faces(9,s.weights)
  s.old=faces(12,s.old)
  const kinds=new Uint8Array(mem,e.field(15),m.n)
  kinds.set(m.kind);m.kind=kinds
  this.stats=field(16,8)
 }
 remap(a:PairRemap,mass:number,cutoff:number,relax:number){
  this.wasm.redistribute(mass,cutoff*a.spacing,relax,Number(this.prune))
  const s=this.stats
  a.loss+=s[0];a.count+=s[1];a.total+=s[2];a.max=Math.max(a.max,s[3])
  this.checks+=s[4];this.skips+=s[5]
 }
}
