import {restoreSand} from '../environment/sand.ts'
import type {Frame} from '../experiments/lab.ts'
import {hz,outlets,type IncidentLog,type Unit,type Command} from './spec.ts'
import type {Trial} from './compare.ts'
import type {RecoveryFile,RecordFrame,StationFrame} from './run.ts'

export type Request={kind:'init';archive:RecoveryFile}|{kind:'advance';steps:number}|{kind:'act';id:Command}
export type Response={frames:RecordFrame[];events:IncidentLog[];archive:RecoveryFile;target:number;ms:number;error?:string;rejected?:boolean}
export type Channel={ticks:number[];frames:Frame[]}
/** Archive samples only once. A station can spend minutes settling
 * without producing a single redundant vehicle geometry update. */
export class Tape{
 rows:StationFrame[]=[];logs:IncidentLog[]=[]
 byUnit:Partial<Record<Unit,Channel>>={}
 file?:RecoveryFile
 get end(){return this.rows.length-1}
 get live(){return this.rows[this.end]}
 receive(msg:Response){
  for(const {state,vehicles} of msg.frames){
   if(state.tick>this.rows.length||state.tick<this.end)throw Error('仿真记录不连续')
   this.rows[state.tick]=state
   for(const [key,frame] of Object.entries(vehicles)){
    const c:Channel=this.byUnit[key as Unit]??={ticks:[],frames:[]}
    if(frame.tracks)frame.tracks=restoreSand(c.frames.at(-1)?.tracks,frame.tracks)
    if(c.ticks.at(-1)===state.tick)c.frames[c.frames.length-1]=frame
    else{c.ticks.push(state.tick);c.frames.push(frame)}
   }
  }
  this.logs.push(...msg.events);this.file=msg.archive
 }
 at(tick:number,u:Unit){
  const a=this.byUnit[u]
  if(!a||tick<a.ticks[0])return
  let i=0,hi=a.ticks.length
  while(hi-i>1){
   const mid=(hi+i)>>1
   if(a.ticks[mid]<=tick)i=mid;else hi=mid
  }
  return {f:a.frames[i],index:i,frames:a.frames,tick:a.ticks[i]}
 }
 /** Short, non-extrapolated trace for operator comparisons. The full
  * replay still goes through the deterministic simulation session. */
 trial():Trial{
  const s=this.live,file=this.snapshot(this.end)
  const first=(fn:(v:StationFrame)=>boolean)=>this.rows.find(fn)?.t??-1
  const data=this.rows.filter((r,i)=>i===this.end||i%hz===0||r.entries!==this.rows[i-1].entries)
   .map(v=>[v.t,v.fore,100*v.soc,1000*(v.mains+v.auxiliary),v.hot,(v.fore-v.well)*1000,...v.repair?[v.repair.heat,1000*v.repair.travel]:[]])
  const route=s.awaiting?'未派车':outlets[s.route?.branch??0]
  const rescue=file.events.find(e=>e.id==='unload'||e.id==='pull')
  const shed=rescue&&file.events.some(e=>e.id==='pauseAux'&&e.tick<=rescue.tick)
  const strategy=rescue?.id==='unload'?'均压':rescue?.id==='pull'?shed?'手动停泵后反转':'直接反转':s.repair?.mode==='unload'?'自动均压':''
  const label=strategy||((100*file.spec.charge).toFixed(0)+'%')
  return {id:'',title:route+' · '+label,route,file,
   end:s.why||'人工中止',success:s.phase==='success',time:s.t,water:s.dcVolume+s.acVolume,pack:s.soc*100,use:s.wh,
   dock:first(v=>v.dock>=0),reset:first(v=>v.reset),home:first(v=>(v.units.ugv?.stop??-1)>=0),peak:s.crest,
   error:this.rows.reduce((a,v)=>Math.max(a,Math.abs(v.massError)),0),obs:[s.sight?.fore??0,s.sight?.inlet??0,s.tail??0,s.secondC],data}
 }
 intervention():RecoveryFile|undefined{
  const tick=this.logs.find(s=>s.title==='格栅卡堵，等待抢修')?.tick
  if(!tick||!this.file)return
  return {...this.file,spec:{...this.file.spec,rescue:2},events:this.file.events.filter(e=>e.tick<tick),tick}
 }
 decision():RecoveryFile|undefined{
  const tick=this.rows.find(s=>s.tail!==undefined)?.tick
  if(!tick||!this.file)return
  return {...this.file,spec:{...this.file.spec,branch:3},events:this.file.events.filter(e=>e.tick<tick),tick}
 }
 snapshot(tick:number):RecoveryFile{
  if(!this.file||!this.rows[tick])throw Error('暂无存档')
  return {...this.file,tick,events:this.file.events.filter(e=>e.tick<=tick)}
 }
}
