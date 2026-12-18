import type {Layout} from './scene.ts'
import {RayIndex} from './ray.ts'
import {openPrimary} from './gpu-primary.ts'
import type {VolumeDisplay} from '../geometry/liquid-surface.ts'
import {indices} from './interface.ts'
import {beamRays,compareBeams,detectorCPU,detectorGPU,detectorRays,detailedLimit,longPaths,referenceRays,retryDetector,unpack,
 type BeamResult,type Detector,type MapSettings} from '../diagnostics/glass.ts'

export type OptRequest={op:'init';scene:Layout;volume:VolumeDisplay}|
 {op:'map';id:number;settings:MapSettings;cpu:boolean}|{op:'audit'}
type Timing={elapsed:number;setup:number;adapter:string;bytes:number;ms?:number}
export type Batch={
 summary:ReturnType<typeof compareBeams>['summary']
 cpuMs:number;gpu:Timing
 a:BeamResult[];b:BeamResult[]
}
export type Audit=Batch&{
 extended?:Batch&{ids:number[];limit:number}
 rays:Float32Array
}
export type OptResponse=
 {op:'ready';gpu:boolean;message:string}|
 {op:'map';id:number;map:Detector;gpu:boolean;elapsed:number;ms?:number}|
 {op:'audit';value:Audit}|
 {op:'error';message:string;source:OptRequest['op']}

let idx:RayIndex,volume:VolumeDisplay
let engine:Awaited<ReturnType<typeof openPrimary>>|undefined
const send=(p:OptResponse,transfer:Transferable[]=[])=>postMessage(p,{transfer})
async function execute(r:OptRequest){
 if(r.op==='init'){
  idx=new RayIndex(r.scene);volume=r.volume
  let message=''
  try{
   engine=await openPrimary(idx.scene,indices(volume))
   message=engine.info
  }catch(e){message=e instanceof Error?e.message:String(e)}
  send({op:'ready',gpu:!!engine,message})
  return
 }
 const opt=indices(volume)
 if(r.op==='map'){
  const rays=detectorRays(volume,r.settings)
  const t=performance.now()
  let map:Detector,ms:number|undefined
  if(engine&&!r.cpu){
   const out=await engine.run(rays)
   map=detectorGPU(out.raw);ms=out.ms
   if(map.truncated||map.mismatch)retryDetector(map,rays,idx,opt)
  }else map=detectorCPU(rays,idx,opt)
  send({op:'map',id:r.id,map,elapsed:performance.now()-t,ms,gpu:!!engine&&!r.cpu},[map.values.buffer])
  return
 }
 if(!engine)throw Error('显卡对照需要 WebGPU。')
 const rays=beamRays(volume)
 const runner=engine
 const measure=async(input:Float32Array,limit?:number):Promise<Batch>=>{
  const cpu=referenceRays(idx.scene,input,opt,limit)
  const {raw,...gpu}=await runner.run(input,!!limit)
  const b=unpack(raw,idx.scene.origin)
  const {summary}=compareBeams(cpu.data,b,idx.scene.span*1e-4)
  return {summary,cpuMs:cpu.ms,gpu,a:cpu.data,b}
 }
 const base=await measure(rays)
 const {ids,data}=longPaths(base.a,base.b,rays)
 const extended=ids.length?{...await measure(data,detailedLimit),ids,limit:detailedLimit}:undefined
 send({op:'audit',value:{...base,extended,rays}},[rays.buffer])
}
let work=Promise.resolve()
self.onmessage=({data}:MessageEvent<OptRequest>)=>{
 work=work.then(()=>execute(data)).catch(e=>{
  if(engine){engine.dispose();engine=undefined}
  send({op:'error',message:String(e),source:data.op})
 })
}
