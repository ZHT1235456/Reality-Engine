import type {Sample} from '../sensors/sample.ts'
import {channel,type Rig,type Values} from '../experiments/lab.ts'
import {itinerary,type Plan,type Destination} from './plans.ts'
import type {V} from '../math/linear.ts'

export type Work={rig:Rig;guide:(time:number,h:number)=>void;audit:(time:number)=>{p:V;watts:number;fault?:number};lastSample:()=>number;extra?:()=>Values}
export class Director{
 plan:Plan;params:Values;index=0;started=0;t=0;finished=-1;fault=0;hold=false
 x=0;z=0;vx=0;vz=0;lastFix=-1;path=0;energy=0;lastPoint?:V
 stepX=0;stepZ=0;mode=0;atWork=false;latched=false
 fresh=-1;count=0;total=0;mean=0;m2=0;latest=0;startSample=-1
 roundStart=0;roundEnergy=0;period:number
 since=-1;workSince=-1;events:Values={}
 constructor(plan:Plan,p:Values){
  this.periodWork=plan.steps.filter(g=>g.work).length;this.period=plan.steps.length;this.plan=itinerary(plan,p.rounds??1);this.params=p
  this.stepX=this.goal.x;this.stepZ=this.goal.z
  for(const [i] of this.plan.steps.entries())Object.assign(this.events,{['done'+i]:-1,['mean'+i]:0,['std'+i]:0,['samples'+i]:0,['arrivalX'+i]:0,['arrivalZ'+i]:0,['path'+i]:0,['used'+i]:0})
 }
 /** Insert a new duty at a supported interlock. Retain all earlier
  * observations, local time, energy, navigation and mechanical state. */
 divert(target:Destination){
  if(this.plan.rounds!==undefined&&this.plan.rounds!==1||this.ended||this.latched||this.mode!==3||!this.atWork)
   throw Error('只可在未动作的支承工位改派')
  const last=this.plan.steps.length
  this.plan.steps.splice(this.index,0,target)
  this.period++
  Object.assign(this.events,{['done'+last]:-1,['mean'+last]:0,['std'+last]:0,['samples'+last]:0,
   ['arrivalX'+last]:0,['arrivalZ'+last]:0,['path'+last]:0,['used'+last]:0})
  this.stepX=target.x;this.stepZ=target.z
  this.started=this.t;this.workSince=-1;this.mode=0;this.atWork=false;this.resetWindow()
 }
 get round(){return Math.floor(this.index/this.period)}
 get local(){return this.index%this.period}
 get origin(){return this.round*this.period}
 get windowSeconds(){return (this.params.observation??0)/Math.max(1,this.periodWork)}
 route?:number[]
 validTime=0
 periodWork=1
 get limit(){return this.params.deadline*(this.plan.rounds??1)}
 get goal(){return this.plan.steps[this.index]}
 get dx(){return this.stepX-this.x}
 get dz(){return this.stepZ-this.z}
 get speed(){return Math.hypot(this.vx,this.vz)}
 get ended(){return this.finished>=0}
 get active(){return !this.hold&&!this.ended}
 get reached(){return this.index+Number(this.ended&&!this.fault)}
 get status(){return this.ended?(this.fault===1?4:this.fault?5:3):this.hold?2:this.atWork?1:0}
 navigate(p:V,v:ArrayLike<number>,stamp:number){
  if(stamp<this.lastFix||![p[0],p[2],v[0],v[2],stamp].every(Number.isFinite))return
  this.lastFix=stamp;this.x=p[0];this.z=p[2];this.vx=v[0];this.vz=v[2]
 }
 resetWindow(){
  this.count=this.mean=this.m2=0;this.startSample=this.since=-1
 }
 /** A dwell must be continuous. Repeated timeline reads and delayed
  * samples acquired before entry cannot satisfy a measurement goal. */
 dwell(ok:boolean,duration:number){
  if(!ok||!this.active){this.since=-1;return false}
  if(this.since<0)this.since=this.t
  return this.t-this.since>=duration-1e-9
 }
 sample(packet:Sample|undefined,ready:boolean,minimum:number,span:number){
  if(!ready||!this.active){this.resetWindow();return false}
  if(this.since<0)this.since=this.t
  if(!packet||!Number.isFinite(packet.time)||packet.time<this.since-1e-9||packet.time<=this.fresh||packet.time>this.t+1e-8)return false
  if(packet.time-this.fresh>.32||this.t-packet.time>.32){
   this.resetWindow();this.since=this.t
   if(this.t-packet.time>.32)return false
  }
  const v=packet.value[0]
  if(!Number.isFinite(v)){this.resetWindow();return false}
  if(!this.count)this.startSample=packet.time
  if(this.count)this.validTime+=packet.time-this.fresh
  this.fresh=packet.time;this.count++;this.total++;this.latest=v
  const dv=v-this.mean
  this.mean+=dv/this.count;this.m2+=dv*(v-this.mean)
  return this.count>=minimum&&this.fresh-this.startSample>=span-1e-9&&this.validTime>=this.windowSeconds-1e-9
 }
 complete(){
  if(!this.active)return
  const i=this.index
  Object.assign(this.events,{['done'+i]:this.t,['mean'+i]:this.mean,['std'+i]:this.count>1?Math.sqrt(this.m2/(this.count-1)):0,
   ...(this.params.observation?{['valid'+i]:this.validTime}:{}),['samples'+i]:this.count,['arrivalX'+i]:this.x,['arrivalZ'+i]:this.z,['path'+i]:this.path,['used'+i]:this.energy})
  if(i+1===this.plan.steps.length){this.finished=this.t;this.atWork=false;return}
  this.validTime=0;this.index++;this.started=this.t;this.stepX=this.goal.x;this.stepZ=this.goal.z
  this.workSince=-1;this.mode=0;this.atWork=this.latched=false;this.resetWindow()
  if(this.local===0){
   const spent=this.energy-this.roundEnergy
   this.roundStart=this.t;this.roundEnergy=this.energy
   // A fresh sortie is optional. A completed one is never erased.
   if(this.params.allowance-this.energy<spent)this.fail(12)
  }
 }
 fail(code:number){
  if(this.ended||!code)return
  this.fault=code;this.finished=this.t
 }
 read():Values{
  return {...this.events,opIndex:this.index,opLocal:this.local,opRound:this.round+1,opRounds:this.plan.rounds??1,
   opRoundTime:this.t-this.roundStart,opRoundWh:this.energy-this.roundEnergy,opLimit:this.limit,opDone:this.reached,opState:this.status,opFault:this.fault,opFinished:this.finished,
   opPercent:100*this.reached/this.plan.steps.length,opStageTime:Math.max(0,this.t-this.started),opMode:this.mode,
   opX:this.x,opZ:this.z,opSpeed:this.speed,opTargetX:this.stepX,opTargetZ:this.stepZ,opError:Math.hypot(this.dx,this.dz),
   opWorkAge:this.workSince<0?0:this.t-this.workSince,opAge:this.lastFix<0?-1:this.t-this.lastFix,opDistance:this.path,opEnergy:this.energy,opBudget:this.params.allowance-this.energy,
   ...(this.params.observation?{opWindow:this.windowSeconds,opValid:this.validTime}:{}),opSamples:this.count,opTotal:this.total,opValue:this.latest,opMean:this.mean,opElapsed:this.t}
 }
 mount(work:Work,outer:number,inner:number):Rig{
  const {rig}=work,periods=Math.round(outer/inner)
  if(periods<1||Math.abs(periods*inner-outer)>1e-9)throw Error('任务记录周期必须是物理周期的整数倍')
  this.lastPoint=[...work.audit(0).p]
  return {...rig,cycles:periods,mission:this,
   before:h=>{
    this.t=rig.world.time
    if(!this.ended&&this.t-Math.max(0,this.lastFix)>1)this.fail(4)
    work.guide(this.t,h);rig.before?.(h)
   },
   after:h=>{
    rig.after?.(h);this.t=rig.world.time
    const {p,watts,fault}=work.audit(this.t),prev=this.lastPoint!
    this.path+=Math.hypot(p[0]-prev[0],p[2]-prev[2]);this.lastPoint=[...p]
    this.energy+=Math.max(0,watts)*h/3600
    if(!Number.isFinite(this.path+this.energy))throw Error('任务状态非有限')
    // Only supervise an instrument while its station requires it.
    // Start a fresh grace period after a hold or a lost approach.
    if(this.active&&this.atWork&&this.goal.work){
     if(this.workSince<0)this.workSince=this.t
     const received=work.lastSample()
     const last=Number.isFinite(received)&&received<=this.t?received:-1
     if(this.t-Math.max(this.workSince,last)>1.5)this.fail(10)
    }else this.workSince=-1
    if(fault)this.fail(fault)
    if(this.energy>this.params.allowance)this.fail(3)
    if(!this.ended&&this.t-this.roundStart>=this.params.deadline-1e-8)this.fail(2)
   },
   read:()=>({...rig.read?.(),...this.read(),...work.extra?.()}),
   command:(id,arg)=>{
    if(this.ended)return
    if(id==='opHold'){this.hold=!!arg;this.workSince=this.since=-1;if(!this.latched)this.resetWindow()}
    else if(id==='opAbort')this.fail(1)
    else rig.command?.(id,arg)
   }
  }
 }
}
export function operationChannels(plan:Plan){
 return [channel('opPercent','任务完成度','%',1),channel('opDistance','水平航程','m',2),channel('opError','测站水平距离','m',2),
  channel('opValue',plan.measure,plan.unit,plan.digits),channel('opMean','当前窗口均值',plan.unit,plan.digits),channel('opEnergy','累计正向耗电','Wh',3),
  channel('opBudget','任务剩余预算','Wh',3),channel('opTotal','累计接收样本','次',0),channel('opSamples','当前窗口样本','次',0),
  channel('opSpeed','观测水平速度','m/s'),channel('opAge','定位帧龄','s'),channel('opRound','当前轮次','轮',0),channel('opRoundTime','本轮耗时','s',2),channel('opRoundWh','本轮耗电','Wh',3),channel('opDone','完成节点','个',0),channel('opStageTime','本段耗时','s',1)]
}
