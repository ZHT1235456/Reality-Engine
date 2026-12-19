import {FleetChanges} from '../hydro/fleet-record.ts'
import {SandChanges} from '../environment/sand.ts'
import {getExperiment} from './catalog.ts'
import {Lab,type Recipe,type Frame,type AppliedImpulse} from './lab.ts'

export type Request={epoch:number} & ({op:'init';recipe:Recipe}|{op:'advance';n:number}|{op:'act';id:string;arg:number;impulse?:AppliedImpulse})
export type Response={epoch:number;frames:Frame[];ms:number;error?:string;recipe?:Recipe;init:boolean;replace?:boolean}

/** The worker owns its solver state. If a step or snapshot fails, the
 * next operation must reconstruct from a recorded, successful frame.
 * Never expose that step's partial values, even on a batched advance. */
export class SimulationStream{
 private lab?:Lab
 private epoch=0
 private fleet=new FleetChanges()
 private sand=new SandChanges()
 private fieldTime?:number
 execute(r:Request){
  const result:Response={epoch:r.epoch,frames:[],ms:0,init:r.op==='init'}
  const t=performance.now()
  const before=r.op==='init'?r.recipe:this.lab?.recipe()
  if(r.op!=='init'&&r.epoch!==this.epoch)return
  const transfer:Transferable[]=[]
  const capture=(f:Frame)=>{
   if(f.stern)transfer.push(this.fleet.encode(f))
   result.frames.push(f)
  }
  try{
   if(r.op==='init'){
    this.epoch=r.epoch;this.fieldTime=undefined;this.sand.clear();this.fleet.reset()
    this.lab=undefined
    this.lab=Lab.restore(getExperiment(r.recipe.scene,r.recipe.project),r.recipe,capture)
   }else{
    const l=this.lab
    if(!l)throw Error('求解已停止，请从有效帧恢复或重新加载实验。')
    if(r.op==='advance'){
     for(let i=0;i<r.n&&!l.rig.mission?.ended;i++){l.step();capture(l.frame())}
    }else{
     l.apply(r);capture(l.frame());result.replace=true
    }
   }
   result.recipe=this.lab!.recipe()
  }catch(err){
   this.lab=undefined
   result.error=String(err)
   const tick=result.frames.at(-1)?.tick??(r.op==='init'?undefined:before?.tick)
   if(before&&tick!==undefined)result.recipe={...before,tick,actions:before.actions.filter(a=>a.tick<=tick)}
  }
  if(result.recipe)delete result.recipe.project
  result.ms=performance.now()-t
  if(this.lab?.rig.grid?.volume)for(const frame of result.frames){
   // Clone each immutable thermal state once and hold until the next solve.
   if(frame.field?.time===this.fieldTime)frame.field=undefined
   else this.fieldTime=frame.field?.time
  }
  const g=this.lab?.rig.grid
  if(g?.liquid||g?.skin||g?.panels)for(const frame of result.frames){
   const a=frame.field!
   if(a.waterline)transfer.push(a.waterline.buffer)
   transfer.push(...[a.x,...Object.values(a.scalars),...Object.values(a.vectors??{})].map(x=>x.buffer as ArrayBuffer))
  }
  for(const frame of result.frames){
   if(frame.grains)transfer.push(frame.grains.buffer as ArrayBuffer)
   if(frame.wave)transfer.push(frame.wave.buffer as ArrayBuffer)
   if(frame.wash)transfer.push(frame.wash.buffer as ArrayBuffer)
   // Tile arrays are shared by future snapshots, never detach their buffers.
   if(frame.tracks)frame.tracks=this.sand.delta(frame.tracks)
   if(frame.depth)transfer.push(frame.depth.buffer as ArrayBuffer)
  }
  return {result,transfer}
 }
}
