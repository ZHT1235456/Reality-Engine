import {ComputeDevice,MeasureGPU} from '../gpu/device.ts'
import {intersections,TraceBuffers} from '../tracing/gpu-scene.ts'
import type {Layout} from '../tracing/scene.ts'
import {uniformWords,packedShot,packMaterials,type Quality,type Stage} from './stage.ts'
import {counterWords,checkQuality} from './frame.ts'
import light from './light.wgsl?raw'
import bsdf from './bsdf.wgsl?raw'
import path from './path.wgsl?raw'
import {studioProgram} from './source.ts'

export const capacity=131072
const logSize=80*128
export const program=studioProgram(intersections,light,bsdf,path)

/** Only one invocation owns each pixel. Queue at most one bounded tile
 * at a time. No overlapping reads/writes between samples or tool windows. */
export async function openStudio(s:Stage,scene:Layout){
 const t=performance.now()
 const gpu=await ComputeDevice.open('光线成像')
 try{
  const {device:d}=gpu
  const pipeline=await gpu.compute('多次散射',program)
  const geom=new TraceBuffers(gpu,scene,s.optics)
  const world=gpu.group(pipeline,0,geom.data)
  const materials=gpu.upload('materials',packMaterials(s.films))
  const camera=gpu.buffer('lens',uniformWords*4,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST)
  const usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST
  const deferred=gpu.buffer('second-camera',uniformWords*4,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST)
  const indirect=gpu.buffer('dispatch',12,GPUBufferUsage.INDIRECT|GPUBufferUsage.COPY_DST)
  d.queue.writeBuffer(indirect,0,new Uint32Array([0,1,1]))
  const warnings=gpu.buffer('warnings',logSize+4*capacity,usage)
  const counts=gpu.buffer('metrics',counterWords*4,usage)
  const timer=new MeasureGPU(gpu,'frame')
  const {size,maps}=s
  const texture=gpu.own(d.createTexture({size:[size,size,maps.length],format:'rgba8unorm-srgb',
   usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST}))
  for(let k=0;k<maps.length;k++)d.queue.writeTexture({texture,origin:[0,0,k]},maps[k],{bytesPerRow:size*4},[size,size,1])
  const labels=texture.createView({dimension:'2d-array'})
  const sampler=d.createSampler({addressModeU:'repeat',addressModeV:'repeat',minFilter:'linear',magFilter:'linear'})
  let pixels:GPUBuffer,settings:GPUBindGroup,retry:GPUBindGroup
  const reset=(p:Quality)=>{
   checkQuality(p)
   if(pixels)gpu.free(pixels)
   // WebGPU guarantees zero initialization before first use.
   pixels=gpu.buffer('linear',32*p.width*p.height,usage)
   const group=(uniform:GPUBuffer)=>d.createBindGroup({layout:pipeline.getBindGroupLayout(1),entries:[
    {binding:0,resource:{buffer:uniform}},{binding:1,resource:{buffer:materials}},{binding:2,resource:sampler},
    {binding:3,resource:labels},{binding:4,resource:{buffer:pixels}},{binding:5,resource:{buffer:counts}},{binding:6,resource:{buffer:warnings}}
   ]})
   settings=group(camera);retry=group(deferred)
   d.queue.writeBuffer(counts,0,new Uint32Array(counterWords))
   gpu.check()
  }
  const next=async(p:Quality,n:number,first:number,count:number,debug=false)=>{
   gpu.check()
   if(count>capacity||count<1||first<0||first+count>p.width*p.height)throw Error('无效采样区间。')
   const shot=packedShot(p,n,first,count,s),mode=new Uint32Array(shot.buffer)
   const split=p.segments>64&&!debug
   if(debug)mode[26]=2
   d.queue.writeBuffer(camera,0,shot)
   const encoder=d.createCommandEncoder()
   if(split){
    encoder.clearBuffer(counts,14*4,8)
    mode[26]=1
    d.queue.writeBuffer(deferred,0,shot)
   }
   const pass=timer.begin(encoder,split?'first':'only')
   pass.setPipeline(pipeline)
   pass.setBindGroup(0,world);pass.setBindGroup(1,settings)
   pass.dispatchWorkgroups(Math.ceil(count/64));pass.end()
   if(split){
    // Keep the indirect argument outside the writable storage bindings.
    // A zero group count is legal and skips work on short-path scenes.
    encoder.copyBufferToBuffer(counts,15*4,indirect,0,4)
    const second=timer.begin(encoder,'last')
    second.setPipeline(pipeline)
    second.setBindGroup(0,world);second.setBindGroup(1,retry)
    second.dispatchWorkgroupsIndirect(indirect,0)
    second.end()
   }
   timer.finish(encoder)
   d.queue.submit([encoder.finish()])
   const ms=await timer.milliseconds()
   if(ms===undefined)await d.queue.onSubmittedWorkDone()
   gpu.check()
   return ms
  }
  const download=async()=>{
   const [raw,stats,failures]=await Promise.all([gpu.read(pixels),gpu.read(counts),gpu.read(warnings,logSize)])
   d.queue.writeBuffer(counts,0,new Uint32Array(counterWords))
   return {raw:new Float32Array(raw),stats:new Uint32Array(stats),failures}
  }
  const reproduce=async(p:Quality,n:number,k:number)=>{
   d.queue.writeBuffer(warnings,0,new Uint32Array(128*20))
   await next(p,n,k,1,true)
   return gpu.read(warnings,logSize)
  }
  return {reset,next,reproduce,download,info:gpu.info,setup:performance.now()-t,timers:gpu.timers,
   get bytes(){return gpu.bytes+size*size*4*maps.length},dispose:()=>gpu.dispose()}
 }catch(e){gpu.dispose();throw e}
}
