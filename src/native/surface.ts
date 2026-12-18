import {image} from './surface-image.ts'
import type {LiquidSurface} from '../geometry/liquid-surface.ts'
import type {ParticleSupport} from '../geometry/particle-support.ts'
import type {V} from '../math/linear.ts'

type SurfaceExports=WebAssembly.Exports&{
 memory:WebAssembly.Memory
 create:(nx:number,ny:number,nz:number,pad:number,points:number,cap:number)=>number
 field:(id:number)=>number
 prepare:(count:number,passes:number,separate:number)=>number
 evaluate:(jac:number)=>number
 finish:()=>void
}

let compiled:WebAssembly.Module|undefined

/** Immutable memory footprint for the lifetime of a grid. Never publish
 * aliases to the GPU, recorder or worker that owns the simulation. */
export class SurfaceKernel{
 readonly exports:SurfaceExports
 readonly points:number
 readonly query:Float64Array
 readonly result:Float64Array
 readonly positions:Float64Array
 readonly labels:Int32Array
 readonly field:Float32Array
 readonly xyz:Float32Array
 readonly indices:Uint32Array
 readonly planes:Int8Array
 readonly density:Float32Array
 readonly cap:Float32Array
 constructor(net:LiquidSurface,points:number){
  compiled??=new WebAssembly.Module(Uint8Array.from(atob(image),ch=>ch.charCodeAt(0)))
  const api=this.exports=new WebAssembly.Instance(compiled).exports as SurfaceExports
  const {dims:[nx,ny,nz],pad,spec,spacing}=net
  const capacity=4*(nx*ny+ny*nz+nx*nz)
  this.points=points
  if(!api.create(nx,ny,nz,pad,points,capacity))throw Error('当前液面超过加速模块网格容量')
  const mem=api.memory.buffer,n=net.field.length
  const config=new Float64Array(mem,api.field(0),12)
  config.set([spec.pitch,spacing,...spec.lo,...spec.size,...net.origin,315/(64*Math.PI*1.87**3)])
  this.query=new Float64Array(mem,api.field(1),7)
  this.result=new Float64Array(mem,api.field(2),22)
  this.positions=new Float64Array(mem,api.field(3),3*points)
  this.labels=new Int32Array(mem,api.field(4),points)
  this.field=new Float32Array(mem,api.field(5),n)
  this.xyz=new Float32Array(mem,api.field(6),3*capacity)
  this.indices=new Uint32Array(mem,api.field(7),6*capacity)
  this.planes=new Int8Array(mem,api.field(8),capacity)
  this.density=new Float32Array(mem,api.field(9),n)
  this.cap=new Float32Array(mem,api.field(10),n)
 }
 prepare(x:ArrayLike<number>,passes:number,support:ParticleSupport){
  this.positions.set(x)
  const split=support.partition(x)
  if(split)this.labels.set(support.labels.subarray(0,x.length/3))
  if(!this.exports.prepare(x.length/3,passes,Number(split)))throw Error('液面核展开失败')
 }
 evaluate(origin:V,b:number[],jacobian=true){
  this.query.set(origin)
  this.query.set(b,3)
  if(!this.exports.evaluate(Number(jacobian)))throw Error('当前液面超过加速模块三角网格容量')
  const a=this.result
  const center:V=[a[1],a[2],a[3]]
  const jacobianMatrix=Array.from({length:4},(_,i)=>{
   const off=4+i*4
   return [a[off],a[off+1],a[off+2],a[off+3]]
  })
  return {volume:a[0],center,jacobian:jacobianMatrix}
 }
 get vertices(){return this.result[20]}
 get length(){return this.result[21]}
}
