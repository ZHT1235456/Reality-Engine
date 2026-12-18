import {ComputeDevice,MeasureGPU} from '../gpu/device.ts'
import {beamLimit,detailedLimit} from '../diagnostics/glass.ts'
import type {Layout} from './scene.ts'
import {intersections,TraceBuffers} from './gpu-scene.ts'
import type {Optics} from './interface.ts'
import primary from './primary.wgsl?raw'

/** The caller serializes dispatch and readback. Retain geometry, program
 * and query until the optical study closes. */
export async function openPrimary(layout:Layout,opt:Optics){
 const t=performance.now()
 const gpu=await ComputeDevice.open('多界面光路')
 try{
  const scene=new TraceBuffers(gpu,layout,opt)
  const timer=new MeasureGPU(gpu,'primary')
  const {device:d}=gpu
  async function program(limit:number,start:number){
   const pipe=await gpu.compute('玻璃与水',intersections+'\nconst MAX_PATH='+limit+'u;\n'+primary)
   const geom=gpu.group(pipe,0,scene.data)
   return {pipe,geom,setup:performance.now()-start}
  }
  const standard=await program(beamLimit,t)
  let extended:typeof standard|undefined
  let busy=false
  async function run(input:Float32Array,detail=false){
   if(busy)throw Error('前一组射线仍在计算。')
   const n=input.length/8
   if(!Number.isInteger(n)||n<=0||n>1024*1024)throw Error('光线数量超出范围。')
   gpu.check()
   busy=true
   try{
    const {pipe,geom,setup}=detail?(extended??=await program(detailedLimit,performance.now())):standard
    const t0=performance.now()
    const data=input.slice()
   for(let i=0;i<data.length;i+=8)for(let j=0;j<3;j++)data[i+j]-=layout.origin[j]
   const rays=gpu.upload('rays',data)
   const paths=gpu.buffer('computed',64*n,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC)
   try{
    const io=gpu.group(pipe,1,[rays,paths])
    const encoder=d.createCommandEncoder()
    const pass=timer.begin(encoder)
    pass.setPipeline(pipe);pass.setBindGroup(0,geom);pass.setBindGroup(1,io)
    pass.dispatchWorkgroups(Math.ceil(n/64));pass.end()
    timer.finish(encoder)
    d.queue.submit([encoder.finish()])
    const [pixels,ms]=await Promise.all([gpu.read(paths),timer.milliseconds()])
    const elapsed=performance.now()-t0
    gpu.check()
    return {setup,elapsed,ms,adapter:gpu.info,bytes:gpu.bytes,raw:new Float32Array(pixels)}
   }finally{gpu.free(rays);gpu.free(paths)}
   }finally{busy=false}
  }
  return {run,dispose:()=>gpu.dispose(),info:gpu.info,setup:standard.setup}
 }catch(e){gpu.dispose();throw e}
}
