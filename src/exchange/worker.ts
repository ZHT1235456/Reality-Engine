import {readEngineering} from './import.ts'
import {compile} from './physical.ts'
import type {Source,ReadOptions} from './model.ts'

self.onmessage=async(e:MessageEvent<{files:Source[];options:ReadOptions}>)=>{
 try{
  const design=await readEngineering(e.data.files,e.data.options)
  compile(design)
  self.postMessage({design})
 }catch(err){
  self.postMessage({error:err instanceof Error?err.message:String(err)})
 }
}
