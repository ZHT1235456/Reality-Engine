import {expose,type ExposureJob,type ExposureResult} from './shutter.ts'
import {getExperiment} from './catalog.ts'
import {Lab,type Recipe,type Frame,type AppliedImpulse} from './lab.ts'
export type Request={epoch:number} & ({op:'init';recipe:Recipe}|{op:'advance';n:number}|{op:'act';id:string;arg:number;impulse?:AppliedImpulse})
export type Response={epoch:number;frames:Frame[];ms:number;error?:string;recipe?:Recipe;init:boolean;replace?:boolean}
let l:Lab,epoch=0,fieldTime:number|undefined
self.onmessage=(e:MessageEvent<Request|ExposureJob>)=>{
 const r=e.data
 if(r.op==='expose'){
  const start=performance.now(),result:ExposureResult={ms:0}
  try{result.interval=expose(getExperiment(r.recipe.scene),r)}catch(err){result.error=String(err)}
  result.ms=performance.now()-start
  self.postMessage(result);return
 }
 const result:Response={epoch:r.epoch,frames:[],ms:0,init:r.op==='init'}
 const t=performance.now()
 try{
  if(r.op==='init'){
   epoch=r.epoch;fieldTime=undefined
   l=Lab.restore(getExperiment(r.recipe.scene,r.recipe.project),r.recipe,f=>result.frames.push(f))
  }else if(epoch!==r.epoch)return
  else if(r.op==='advance'){
   for(let i=0;i<r.n;i++){l.step();result.frames.push(l.frame())}
  }else {l.apply(r);result.frames=[l.frame()];result.replace=true}
  result.recipe=l.recipe()
  delete result.recipe.project
 }catch(err){result.error=String(err)}
 result.ms=performance.now()-t
 const owned:Transferable[]=[]
 if(!result.error&&l?.rig.grid?.volume)for(const frame of result.frames){
  // Structured clone each new immutable thermal state once. Subsequent
  // physics ticks hold the latest state. Never detach the cached field.
  if(frame.field?.time===fieldTime)frame.field=undefined
  else fieldTime=frame.field?.time
 }
 if(!result.error&&(l?.rig.grid?.liquid||l?.rig.grid?.skin||l?.rig.grid?.panels))for(const frame of result.frames){
  // Liquid and beam skin snapshots are private Float32 copies. Never detach solver storage.
  const a=frame.field!
  owned.push(...[a.x,...Object.values(a.scalars),...Object.values(a.vectors??{})].map(x=>x.buffer as ArrayBuffer))
 }
 for(const frame of result.frames)if(frame.wave)owned.push(frame.wave.buffer as ArrayBuffer)
 self.postMessage(result,{transfer:owned})
}
