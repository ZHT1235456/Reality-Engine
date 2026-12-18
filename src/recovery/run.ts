import type {Frame,Lab,Values} from '../experiments/lab.ts'
import {SandChanges} from '../environment/sand.ts'
import {faults,panel} from '../missions/plans.ts'
import {makeField,type Dispatch} from './field.ts'
import {GaugeCamera,weirHead,trustedWeir,minGaugeHead} from './gauge.ts'
import {LiftStation} from './hydraulics.ts'
import {reverseDrive} from './extractor.ts'
import {chooseRoute,Regulator,StationMeters} from './policy.ts'
import {incident,site,stations,outlets,codes,hz,roles,type Command,type Incident,type IncidentLog,type Intervention,type Unit,type Phase} from './spec.ts'

type Sortie={lab:Lab;job:Dispatch;start:number;stop:number;count:number;lock:number;idle:number;settle:number}
export type FieldSummary=Dispatch & {start:number;stop:number;locked:boolean;rest:number;current:string;next:string;step:number;nodes:number;state:number;distance:number;wh:number}
type FieldMap<T>=Partial<Record<Unit,T>>
export type RecoveryFile={version:1;type:'lift-station';spec:Incident;events:Intervention[];tick:number}
export type RecordFrame={state:StationFrame;vehicles:FieldMap<Frame>}
export type StationFrame=ReturnType<Recovery['state']>
export const lastStates:Phase[]=['success','failed','aborted']
const fmt=(n:number,d=2)=>n.toFixed(d)
/** Shared fixed clock. All dispatched platforms advance on every tick
 * until an observed handover or a verified return to their staging area.
 * Hydraulics and the plant's thermal state never pause between jobs. */
export class Recovery{
 spec:Incident;tick=0;phase:Phase='survey';plant:LiftStation;gauge:GaugeCamera
 regulator=new Regulator();meters:StationMeters;logs:IncidentLog[]=[];actions:Intervention[]=[]
 orders:FieldMap<Sortie>={};sand=new SandChanges()
 observed?:{time:number;fore:number;inlet:number};tide?:number;echoDrift?:number;chosen=0
 routes?:ReturnType<typeof chooseRoute>;dockDistance=-1;hotSample=0;verifiedTemp=0;contactPeak=0
 proof=0;gridWh=0;failedReason='';attempts=0
 constructor(values:Partial<Incident>={}){
  const p=this.spec=incident(values)
  this.plant=new LiftStation(p);this.gauge=new GaugeCamera(p.seed);this.meters=new StationMeters(p.seed)
  this.log('station','泵站跳闸','主回路断开，前池仍在进水。先取得水位与流量观测。','warn')
  this.send('uav')
 }
 get time(){return this.tick/hz}
 get ended(){return lastStates.includes(this.phase)}
 get active(){return Object.values(this.orders).some(f=>f.stop<0&&f.lock<0)}
 get accounted(){return Object.values(this.orders).length===5&&Object.values(this.orders).every(f=>f.stop>=0)}
 log(tag:IncidentLog['tag'],title:string,detail:string,severity:IncidentLog['severity']='info'){
  this.logs.push({tick:this.tick,tag,title,detail,severity})
 }
 send(unit:Unit){
  if(this.orders[unit])throw Error('同一设备重复出动')
  const job={unit,branch:this.routes?.branch??0,isolate:this.chosen}
  const lab=makeField(this.spec,job,this)
  this.orders[unit]={job,lab,start:this.tick,stop:-1,count:0,lock:-1,idle:0,settle:0}
  this.log(unit,codes[unit]+' 出动',roles[unit]+(unit==='humanoid'?'，前往 '+stations[this.chosen]+' 路':''))
 }
 fail(reason:string,tag:IncidentLog['tag']='station'){
  if(this.ended)return
  this.failedReason=reason;this.phase='failed'
  this.log(tag,'处置失败',reason,'error')
 }
 get awaitingRepair(){return !!this.plant.extractor?.asking&&!this.ended}
 private resolve(mode:'unload'|'pull'){
  const a=this.plant.extractor!
  a.request(mode)
  this.log('station',mode==='unload'?'停泵均压':'直接尝试反转',mode==='unload'?
   '切断应急泵驱动，待格栅实测水头差低于 '+fmt(1000*reverseDrive.permitDrop,0)+' mm 后再解卡。':
   '维持当前排水指令，检查清污电机温度与反向行程。','warn')
 }
 private handleJam(){
  const s=this.plant,a=s.extractor,h=this.orders.humanoid,d=h?.lab.rig.mission
  if(!a){this.fail('清污电机高负载且行程不足，格栅堵塞未解除。');return}
  if(a.tripped){
   this.fail('清污电机达到热保护上限，反转未完成，保护器已锁定。');return
  }
  if(a.stage==='waiting'){
   if(!d||!h||h.lock<0||d.goal.x!==site.resetX||s.reset){
    this.fail('检测到卡堵时 H-24 已离开复位待命工位，无法就地解卡。');return
   }
   a.stage='choose'
   this.log('station','格栅卡堵，等待抢修','清污电机高负载而链条无行程。H-24 尚在值守，可转到手动解卡工位。','warn')
   if(this.spec.rescue===1)this.resolve('unload')
  }
  if((a.stage==='equalize'&&this.meters.last&&Math.abs(this.meters.last.fore-this.meters.last.well)<reverseDrive.permitDrop)||
    a.stage==='extract'&&d?.goal.x===site.resetX){
   if(!h||!d||h.lock<0)throw Error('解卡调度缺少支承工位')
   a.stage='extract'
   d.divert({name:'保持反转手柄',x:site.releaseX,z:0,work:true,detail:'站稳后持续压住反转板，待链条脱困再收臂'})
   h.lock=-1;h.settle=0
   this.log('humanoid','H-24 改派解卡','测得水头差 '+fmt(1000*(this.meters.last!.fore-this.meters.last!.well))+' mm。转至保持式反转触板。')
  }
  if(a.stage==='extract'&&a.free&&!a.reported){
   a.reported=true
   this.log('station','卡物退出导槽','反向有效行程 '+fmt(a.distance*1000,0)+' mm，克服阻力做功 '+fmt(a.work,1)+' J。等待收臂。','ok')
  }
 }
 get awaiting(){return !!this.routes&&!this.orders.ugv&&!this.ended}
 private dispatch(branch:number){
  const s=this.plant
  this.routes=chooseRoute({...this.observed!,tail:this.tide!},this.time,s.pod.soc,branch)
  s.branch=this.routes.branch
  const {east,west}=this.routes,feasible=s.branch===1?east.feasible:west.feasible
  this.log('station',(this.spec.branch===3?'手动':'')+'调度至'+outlets[s.branch],'预计东井需 '+fmt(east.needWh,0)+' Wh，西井需 '+fmt(west.needWh,0)+' Wh。'+
    (feasible?'保留计划能量余量。':'余量不足，记录极限工况。'),feasible?'info':'warn')
  this.phase='deploy';this.send('ugv')
 }
 apply(id:Command){
  if(this.ended)throw Error('任务已结束')
  if(this.actions.length>=8192)throw Error('指令记录已满')
  const r=this.regulator
  if(id==='abort'){this.phase='aborted';this.log('station','人工中止','保存中止时刻前的全部读数。','warn')}
  else if(id==='east'||id==='west'){
   if(!this.awaiting)throw Error('当前不能手动调度')
   this.dispatch(id==='east'?1:2)
  }else if(id==='unload'||id==='pull'){
   if(!this.awaitingRepair)throw Error('当前没有待处置的卡滞')
   this.resolve(id)
  }else if(id==='clear'){
   if(!this.plant.bus||r.jam||r.control.clean||r.commandedClean)throw Error('清污机构不可用')
   r.commandedClean=true;this.log('station','手动请求清污','由下一帧控制指令驱动清污耙。')
  }else if(id==='pauseAux'||id==='resumeAux'){
   if(!this.plant.bus||r.separated||this.plant.extractor?.offload||r.manualOff===(id==='pauseAux'))throw Error('无效的应急泵操作')
   r.manualOff=id==='pauseAux'
   this.log('station',r.manualOff?'人工停应急泵':'恢复应急泵','设备按驱动和转动惯量响应，水量平衡继续求解。',r.manualOff?'warn':'info')
  }else throw Error('未知指令')
  this.actions.push({tick:this.tick,id})
 }
 file():RecoveryFile{return {version:1,type:'lift-station',spec:{...this.spec},tick:this.tick,events:this.actions.map(a=>({...a}))}}
 step(){
  if(this.ended)throw Error('重复推进已完成任务')
  const s=this.plant,r=this.regulator
  // Staggered coupling. Field actions become available at the next
  // controller boundary and cannot affect the preceding 100 milliseconds.
  for(const entry of Object.values(this.orders))if(entry.stop<0){
   if(entry.lock>=0){
    const unit=entry.job.unit,d=entry.lab.rig.mission!
    const release=unit==='ugv'?s.unplugged:d.index===1?s.pod.coupling>.7:s.resetPermit
    if(!release){
     // Reduced stationary mode. A mechanical clamp bears the load and
     // the standby electronics remain powered. No motion is prescribed.
     entry.idle++
     d.energy+=(unit==='ugv'?2.2:3.7)/hz/3600
     if(d.energy>d.params.allowance){this.fail(codes[unit]+' 待机电量耗尽。',unit);return}
     continue
    }
    entry.lock=-1;entry.settle=0
   }
   entry.lab.step()
  }
  const ready=r.gridReady,permit=r.permit,separated=r.separated,clean=r.control.clean
  if(s.bus){
   const m=this.meters.acquire(this.time,s)
   if(m)r.update(m,this.tide!,s.reset)
   if(s.extractor?.offload)r.control.aux=0
   s.resetPermit=r.permit
  }
  const gridWh=s.main.electricWh
  for(let j=0;j<2;j++){
   const gridWorks=r.gridReady&&s.reset&&s.isolatedCorrectly&&s.fore<site.trip&&s.hot<site.hotLimit+3
   s.advance(.5/hz,r.control,r.gridReady)
   if(gridWorks)this.gridWh+=s.rakePower*.5/hz/3600
  }
  this.gridWh+=s.main.electricWh-gridWh
  this.tick++
  if(s.overflow>1e-9){this.fail('前池水位越过溢流堰，未能保护站房。');return}
  if(this.time>=site.limit){this.fail('达到试验时限，尚未证实独立排涝。');return}
  for(const entry of Object.values(this.orders))if(entry.stop<0&&entry.lock<0){
   this.receive(entry)
   if(this.ended)return
  }
  if(this.awaiting&&this.tick%hz===0)this.routes=chooseRoute({...this.observed!,tail:this.tide!},this.time,s.pod.soc)
  if(!s.bus)return
  if(!permit&&r.permit)this.log('station','主泵复位条件满足','前池与柜温均已回到许可区，等待 H-24 复位触板。','ok')
  if(!ready&&r.gridReady){
   this.phase='recover'
   this.log('station','主泵获得启动许可','前池降至 '+fmt(s.fore,3)+' m，隔离回路冷却到 '+fmt(s.hot,1)+' °C。开始变频接管。','ok')
  }
  if(ready&&!r.gridReady){
   this.phase='prime'
   this.log('station','主泵退出','控制柜液位重新超限，应急回路接管。','warn')
  }
  if(!separated&&r.separated){
   this.phase='regulate'
   this.log('station','撤去外接泵负载','固定泵流量达到 '+fmt(s.main.flow*1000,1)+' L/s，转入独立调节。','ok')
  }
  if(r.separated&&!s.unplugged&&s.aux.n<1e-8&&s.pod.amps<1e-6){
   s.unplugged=true
   this.log('ugv','接驳断开，电源回收','应急泵轴已停，端口电流归零。解除驻车，沿车辙倒车撤离。','ok')
  }
  if(!clean&&r.control.clean)this.log('station','清污耙投入','两池水位差 '+fmt(1000*(s.fore-s.well),1)+' mm，清除格栅积污。','warn')
  if(r.jam){this.handleJam();if(this.ended)return}
  if(clean&&!r.control.clean&&!r.jam){
   if(s.extractor?.stage==='wipe')s.extractor.stage='recovered'
   this.log('station','清污完成','累计清除 '+fmt(s.cleared,2)+' kg，重新核对过流能力。','ok')
  }
  if(s.pod.soc<=.035001&&!r.gridReady){this.fail('移动电源到达放电下限，固定泵尚未获得送电许可。');return}
  if(r.proof>=1&&this.phase==='regulate'){
   this.phase='prove';this.attempts++;this.log('station','开始独立稳态验收','核对流入与排出、水位、备用电源负载及格栅压差。')
  }
  if(r.proof===0&&this.phase==='prove'){
   this.phase='regulate';this.log('station','稳态窗口重置','工况超出允许范围，重新调节。','warn')
  }
  // Acceptance is independent of the noisy supervisory sensors.
  const valid=r.separated&&r.gridReady&&s.isolatedCorrectly&&s.fore<site.safe&&s.well<site.safe&&
   s.well>site.min&&s.main.flow>0&&s.aux.flow<1e-8&&s.pod.amps<1e-5&&Math.abs(s.main.flow-s.inlet)<.003&&
   s.fore-s.well<.07&&s.maxResidual<1e-7&&this.accounted&&s.unplugged
  this.proof=valid?this.proof+1/hz:0
  if(this.proof>=site.holdProof-1e-7&&r.proof>=site.holdProof-1e-7){
   this.phase='success'
   this.log('station','固定泵独立排涝通过','累计外排 '+fmt(s.main.volume+s.aux.volume)+' m³，连续 '+site.holdProof+' s 未取用移动电源。','ok')
  }
 }
 private receive(entry:Sortie){
  const s=this.plant,d=entry.lab.rig.mission!,unit=entry.job.unit,e=d.events
  if(d.fault){this.fail(codes[unit]+' · '+faults[d.fault],unit);return}
  if(unit==='humanoid'){
   const a=s.extractor
   if(a?.stage==='extract'){
    const v=entry.lab.read(),held=d.mode===4&&d.goal.x===site.releaseX&&v.opSwitchX===site.releaseX&&v.opTravel>=1000*panel.trip
    if(held&&!a.held&&!a.free)this.log(unit,'反转触板受压','手掌行程 '+fmt(v.opTravel)+' mm，保持接触以持续反转。')
    a.held=held&&!a.free
   }
   // Lock at a supported, stationary service point, never in mid-step.
   entry.settle=d.mode===3&&d.speed<.035?entry.settle+1:0
   const hold=d.index===1?!(s.pod.coupling>.7):d.goal.x===site.resetX&&!s.resetPermit
   if(hold&&entry.settle>=6){
    entry.lock=this.tick
    this.log(unit,d.index===1?'静候接驳':'就地等待复位许可','双足支撑、收臂静止，进入工位支承模式，继续计入待机能耗。')
   }
  }
  if(entry.count<d.reached){
   entry.count=d.reached
   const i=d.reached-1
   if(unit==='uav'&&i===4){
    const g=this.gauge
    if(g.n<10||!Number.isFinite(g.fore+g.inlet)){this.fail('未获得连续水尺读数。',unit);return}
    this.observed={time:g.fresh,fore:g.fore,inlet:g.inlet}
    if(!trustedWeir(g.inlet)){
     const head=weirHead(g.inlet)
     this.fail('进水堰水头过低，估计 '+fmt(1000*head,2)+' mm，未超过 '+fmt(1000*minGaugeHead,2)+' mm。保留观测，停止派遣。',unit)
     return
    }
    this.phase='diagnose'
    this.log(unit,'水尺解算完成',g.n+' 帧有效投影，水位 '+fmt(g.fore,3)+' m，来水 '+fmt(1000*g.inlet,1)+' L/s。','ok')
    this.send('usv');this.send('quadruped')
   }
   if(unit==='usv'&&i===2){
    this.echoDrift=Math.abs(e.mean0-e.mean2)
    if(this.echoDrift>.085){this.fail('坡段两次斜距差超过 85 mm，拒绝据此派车。',unit);return}
    this.tide=site.tideDatum+e.mean1+site.sounderCorrection
    this.log(unit,'排口测深可信','尾水高程估计 '+fmt(this.tide,3)+' m，坡段回测差 '+fmt(1000*this.echoDrift,1)+' mm。','ok')
    if(this.spec.branch===3){
     this.routes=chooseRoute({...this.observed!,tail:this.tide},this.time,s.pod.soc)
     this.log('station','请求调度电源车','请选定接驳点。继续推进期间，雨水将持续流入。','warn')
    }else this.dispatch(this.spec.branch)
   }
   if(unit==='quadruped'&&i===3){
    const v:Values=entry.lab.read()
    const sorted=[e.mean0,e.mean1,e.mean2].sort((a,b)=>b-a)
    if(!v.opAlarm||sorted[0]-sorted[1]<6||Math.abs(sorted[0]-e.mean3)>8){
     this.fail('热源辨识置信度不足，禁止操作隔离器。',unit);return
    }
    this.chosen=1+v.opHot;this.hotSample=sorted[0];this.verifiedTemp=e.mean3
    this.log(unit,'锁定 '+stations[this.chosen]+' 路热故障','初测 '+fmt(this.hotSample,1)+' °C，回访 '+fmt(this.verifiedTemp,1)+' °C，远离其他回路。','ok')
    this.send('humanoid')
   }
   if(unit==='ugv'){
    if(i===0){
     entry.lab.rig.mission!.params.pace=e.mean0>15?1.85:2.65
     this.log(unit,'带载通过性评估','四轮沉陷 '+fmt(e.mean0,1)+' mm，后续限速 '+fmt(d.params.pace)+' m/s。')
    }
    if(i===d.plan.steps.length/2-1){
     const v=entry.lab.read(),a=d.plan.steps[i]
     const error=Math.hypot(v.x-(a.x-.13),v.z-a.z)
     const coupling=.95*Math.exp(-.5*(error/.24)**2)*Math.cos(v.yaw*Math.PI/180)**2
     if(v.gripCount!==4||v.speed>.1||coupling<.7){
      this.fail('接驳偏差或车身速度超限，供电口未闭合。',unit);return
     }
     s.pod.coupling=coupling;this.dockDistance=error;entry.lock=this.tick
     this.log(unit,'供电车接驳完成','耦合偏差 '+fmt(1000*error,1)+' mm，可用效率 '+fmt(coupling*100,1)+'%。','ok')
    }
   }
   if(unit==='humanoid'){
    this.contactPeak=entry.lab.read().opPeak
    if(i===0){
     s.isolated=this.chosen
     if(!s.isolatedCorrectly){this.fail('热保护未解除，隔离位置与故障回路不符。',unit);return}
     this.log(unit,stations[s.isolated]+' 路已隔离','触板稳态均值 '+fmt(e.mean0)+' mm，收臂复位后切断故障热源。','ok')
    }
    if(i===1){
     if(!s.pod.coupling||!s.isolatedCorrectly||!this.tide){this.fail('开关联锁拒绝送电。',unit);return}
     s.bus=true;this.phase='prime'
     this.log(unit,'应急母线闭合','第二触板行程 '+fmt(e.mean1)+' mm，移动电源接入排水系统。','ok')
    }
    if(d.plan.steps[i].x===site.releaseX){
     const a=s.extractor
     if(!a?.free){this.fail('反转不足，卡物未退出导槽。',unit);return}
     a.held=false;a.stage='wipe'
     this.regulator.jam=false;this.regulator.commandedClean=true
     this.log(unit,'解除手动反转','H-24 返回复位工位。清污机恢复正向清理，重新核对水头差。','ok')
    }
    if(d.plan.steps[i].x===site.resetX){
     if(!s.resetPermit||!s.gridAllowed){this.fail('复位时实测液位或柜温不再允许合闸。',unit);return}
     s.reset=true
     this.log(unit,'主泵复位触板释放','第三触板行程 '+fmt(e.mean2)+' mm，允许固定泵试车。','ok')
    }
   }
  }
  if(d.ended){
   entry.stop=this.tick
   this.log(unit,codes[unit]+' 撤回完成','本次水平航程 '+fmt(d.path)+' m，驱动耗电 '+fmt(d.energy,3)+' Wh。')
  }
 }
 fields(){
  const out:FieldMap<Frame>={}
  for(const a of Object.values(this.orders)){
   if(a.stop>=0&&a.stop!==this.tick||a.lock>=0&&a.lock!==this.tick)continue
   const f=a.lab.frame()
   if(f.tracks)f.tracks=this.sand.delta(f.tracks)
   if(a.job.unit==='uav'){
    f.values.foreSight=this.plant.fore;f.values.weirSight=weirHead(this.plant.inlet)
   }
   if(a.job.unit==='humanoid'){
    f.values.pole=a.job.isolate;f.values.diverted=+(a.lab.rig.mission!.period===5)
   }
   out[a.job.unit]=f
  }
  return out
 }
 state(){
  const s=this.plant,r=this.regulator,m=this.meters.last
  const units:FieldMap<FieldSummary>={}
  for(const a of Object.values(this.orders)){
   const d=a.lab.rig.mission!
   units[a.job.unit]={...a.job,start:a.start,stop:a.stop,locked:a.lock>=0,rest:a.idle/hz,current:d.ended&&d.fault?faults[d.fault]:
    d.ended?'已归位':a.lock>=0&&a.job.unit==='ugv'?'驻车供电':d.mode===3?d.index===1?'等待电源就位':'等待复位许可':d.goal.name,next:d.goal.detail,
    state:d.status,step:d.reached,nodes:d.plan.steps.length,distance:d.path,wh:d.energy}
  }
  return {tick:this.tick,t:this.time,phase:this.phase,entries:this.logs.length,units,why:this.failedReason,
   sight:this.observed,tail:this.tide,check:this.echoDrift,hotId:this.chosen,firstC:this.hotSample,secondC:this.verifiedTemp,
   awaiting:this.awaiting,repair:s.extractor?.view(),route:this.routes,dock:this.dockDistance,coupling:s.pod.coupling,isolated:s.isolated,relay:this.contactPeak,bus:s.bus,
   proof:Math.min(this.proof,r.proof),attempts:this.attempts,measured:m,fore:s.fore,well:s.well,inlet:s.inlet,link:s.link,crest:s.peakFore,
   auxiliary:s.aux.flow,mains:s.main.flow,auxN:s.aux.n,mainN:s.main.n,auxAngle:s.aux.angle,mainAngle:s.main.angle,
   wh:s.pod.wh,gridWh:this.gridWh,soc:s.pod.soc,power:s.pod.voltage*s.pod.amps,gridPower:s.main.power,
   hot:s.hot,batteryC:s.pod.temperature,driveC:s.main.heat,blocked:s.blocked,removed:s.cleared,clean:r.control.clean,cleanPending:r.commandedClean,
   rake:s.rakeTravel,cycles:r.cleanCycles,permit:r.permit,reset:s.reset,unplugged:s.unplugged,returned:this.accounted,ready:r.gridReady,solo:r.separated,manual:r.manualOff,
   massError:s.massError,volume:s.volume,inVolume:s.inVolume,spilled:s.overflow,dcVolume:s.aux.volume,acVolume:s.main.volume}
 }
 record():RecordFrame{return {state:this.state(),vehicles:this.fields()}}
}
