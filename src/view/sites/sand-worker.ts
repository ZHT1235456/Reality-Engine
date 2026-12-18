import {survey} from './sand-survey.ts'
import type {Patch} from './sand-grid.ts'
import type {TerrainSpec} from '../../environment/terrain.ts'

self.onmessage=({data}:{data:{t:TerrainSpec;queue:Patch[]}})=>{
 for(const q of data.queue){
  const a=survey(data.t,q)
  self.postMessage(a,{transfer:[a.positions.buffer,a.y.buffer,a.uv.buffer,a.base.buffer]})
 }
}
