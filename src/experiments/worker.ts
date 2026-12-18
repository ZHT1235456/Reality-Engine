import {getExperiment} from './catalog.ts'
import {expose,type ExposureJob,type ExposureResult} from './shutter.ts'
import {SimulationStream,type Request} from './stream.ts'
export type {Request,Response} from './stream.ts'
const stream=new SimulationStream()
self.onmessage=(e:MessageEvent<Request|ExposureJob>)=>{
 const r=e.data
 if(r.op==='expose'){
  const start=performance.now(),result:ExposureResult={ms:0}
  try{result.interval=expose(getExperiment(r.recipe.scene),r)}catch(err){result.error=String(err)}
  result.ms=performance.now()-start
  self.postMessage(result);return
 }
 const out=stream.execute(r)
 if(out)self.postMessage(out.result,{transfer:out.transfer})
}
