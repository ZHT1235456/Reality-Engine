import {Recovery,type RecordFrame,type RecoveryFile} from './run.ts'
import type {Request,Response} from './stream.ts'
import {parseRecovery} from './archive.ts'

/** Identical scheduling for the desktop worker and batch playback. The
 * wall-clock deadline only determines when to send the next group of frames. */
export class Session{
 sim!:Recovery
 goal?:RecoveryFile
 logIndex=0;actionIndex=0
 private restoreActions(){
  const goal=this.goal
  if(!goal)return
  while(goal.events[this.actionIndex]?.tick===this.sim.tick)this.sim.apply(goal.events[this.actionIndex++].id)
  if(this.sim.ended&&this.sim.tick<goal.tick)throw Error('存档在当前版本中提前终止')
  if(this.sim.tick===goal.tick)this.goal=undefined
 }
 respond(data:Request,budget=65):Response{
  const start=performance.now(),frames:RecordFrame[]=[]
  let error:string|undefined
  try{
   if(data.kind==='init'){
    this.goal=parseRecovery(JSON.stringify(data.archive))
    this.sim=new Recovery(this.goal.spec);this.logIndex=this.actionIndex=0
    this.restoreActions()
    frames.push(this.sim.record())
   }else if(data.kind==='act'){
    if(this.goal)throw Error('复算中暂不可干预')
    this.sim.apply(data.id)
    // A dispatch allocates one new frame. Never replace an existing
    // chassis or terrain sample by an unrelated soil delta.
    const vehicles=data.id==='east'||data.id==='west'?{ugv:this.sim.fields().ugv}:{}
    frames.push({state:this.sim.state(),vehicles})
   }else{
    const sim=this.sim
    const end=sim.tick+Math.max(1,Math.min(240,Math.floor(data.steps),this.goal?this.goal.tick-sim.tick:Infinity))
    while(!sim.ended&&sim.tick<end){
     const active=sim.active,awaiting=sim.awaiting||sim.awaitingRepair
     sim.step();this.restoreActions()
     frames.push(sim.record())
     if(((sim.awaiting||sim.awaitingRepair)&&!awaiting&&!this.goal)||(!active&&sim.active)||performance.now()-start>budget)break
    }
   }
  }catch(e){error=e instanceof Error?e.message:String(e);this.goal=undefined}
  if(!this.sim)throw Error(error)
  const reply:Response={frames,events:this.sim.logs.slice(this.logIndex),archive:this.sim.file(),target:this.goal?.tick??0,rejected:!!error&&data.kind==='act',ms:performance.now()-start,error}
  this.logIndex=this.sim.logs.length
  return reply
 }
}
