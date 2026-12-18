import {baseline,hz,incident,site,unitKeys,type Command,type Intervention} from './spec.ts'
import type {StationFrame,RecoveryFile} from './run.ts'

const known:Command[]=['east','west','pauseAux','resumeAux','clear','unload','pull','abort']
export function parseRecovery(source:string):RecoveryFile{
 if(source.length>512000)throw Error('任务档案过大')
 const f:RecoveryFile=JSON.parse(source)
 if(f?.type!=='lift-station'||f.version!==1||!f.spec||!Array.isArray(f.events)||f.events.length>8192||
    !Number.isInteger(f.tick)||f.tick<0||f.tick>site.limit*hz)throw Error('无法读取泵站任务档案')
 for(const k of Object.keys(baseline))if(k!=='rescue'&&!Object.hasOwn(f.spec,k))throw Error('缺少任务参数 '+k)
 let tick=0,done=false
 const events=f.events.map((e):Intervention=>{
  if(!e||!known.includes(e.id)||!Number.isInteger(e.tick)||e.tick<tick||e.tick>f.tick||done)throw Error('指令顺序或内容无效')
  tick=e.tick;done=e.id==='abort'
  if(done&&tick!==f.tick)throw Error('中止后不应有进度')
  return {tick,id:e.id}
 })
 return {version:1,type:'lift-station',spec:incident(f.spec),tick:f.tick,events}
}
const toCSV=(n:number|boolean|string|undefined)=>n===undefined?'':typeof n==='number'?String(+n.toPrecision(10)):typeof n==='string'?n:String(+n)
export function* recoveryCSV(rows:Iterable<StationFrame>){
 yield '\uFEFFtime_s,phase,fore_m,well_m,in_m3s,screen_m3s,aux_m3s,main_m3s,in_m3,dc_m3,ac_m3,spill_m3,inventory_m3,residual_m3,cabinet_C,screen_blocked,removed_kg,route,fault_sample,isolated,bus,reset,commissioned,pod_detached,soc,pod_W,pod_Wh,grid_pump_W,grid_Wh,measured_at_s,fore_obs_m,well_obs_m,proof_s,'+unitKeys.flatMap(k=>[k+'_step',k+'_locked',k+'_path_m',k+'_Wh']).join(',')+',repair,reverse_held,reverse_N,reverse_m,reverse_C,reverse_work_J,jam_input_J\r\n'
 for(const s of rows)yield [s.t,s.phase,s.fore,s.well,s.inlet,s.link,s.auxiliary,s.mains,s.inVolume,s.dcVolume,s.acVolume,s.spilled,s.volume,s.massError,s.hot,s.blocked,s.removed,
  s.route?.branch,s.hotId,s.isolated,s.bus,s.reset,s.ready,s.unplugged,s.soc,s.power,s.wh,s.gridPower,s.gridWh,
  s.measured?.t,s.measured?.fore,s.measured?.well,s.proof,...unitKeys.flatMap(k=>{
   const u=s.units[k];return [u?.step,u?.locked,u?.distance,u?.wh]
  }),s.repair?.stage,s.repair?.held,s.repair?.force,s.repair?.travel,s.repair?.heat,s.repair?.work,s.repair?.input].map(toCSV).join(',')+'\r\n'
}
