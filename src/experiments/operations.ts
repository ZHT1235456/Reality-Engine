import {survey} from '../missions/survey.ts'
import {channel,param,parameters,type Input,type Values,type Experiment} from './lab.ts'
import {entryParameters} from './trials.ts'
import {flight} from './flight.ts'
import {vehicle} from './vehicle.ts'
import {marine} from './marine.ts'
import {humanoid,quadruped} from './legged.ts'
import {plans,maxRounds,type Plan} from '../missions/plans.ts'
import {Director,operationChannels} from '../missions/director.ts'
import {industrial} from '../missions/industrial.ts'
import {airborne,sounding,transect} from '../missions/mobile.ts'

const platforms={uav:flight,ugv:vehicle,usv:marine,humanoid,quadruped}
const fields={
 uav:['crosswind','wind','noise','payload'],
 usv:['wave','shortSea','depth','shoal','noise','payload','stream','streamDir'],
 ugv:['roughness','soil','grip','tread','noise','wind','payload','seed'],
 humanoid:['eyeTrim','noise','grip','wind','dropout','delay','seed'],
 quadruped:['eyeTrim','noise','grip','wind','stones','dropout','delay','seed']
}
function scenario(plan:Plan):Experiment{
 const id=plan.platform,base=platforms[id],p=parameters(base,entryParameters(id))
 const human=id==='humanoid',dog=id==='quadruped'
 if(human)p.wind=0
 if(dog)p.radiometer=1
 if(id==='ugv')Object.assign(p,{course:0,initial:0,noise:.18,dust:0})
 if(id==='usv')Object.assign(p,{course:0,initial:0,noise:.2,depth:1.55,shoal:.55})
 const environment=fields[id].map(k=>{
  const input=base.inputs.find(i=>i.key===k)!
  if(k==='dropout')return {...input,label:'本体传感丢包率',initial:p[k]}
  if(k==='depth')return {...input,min:.65,max:1.7,initial:p.depth}
  if(k==='shoal')return {...input,min:.24,max:.6,initial:p.shoal}
  return {...input,initial:p[k],active:undefined,live:false}
 })
 const extras:Input[]=dog?[{...param('hotValve','热负荷位置','',2,0,3,1),choices:['无附加热源','阀组 02','阀组 03','阀组 04']},
  param('heatFlux','阀体热负荷','W/m²',820,200,1800,10),param('threshold','复核阈值','°C',50,30,110,.5)]:[]
 const inputs=[param('pace','作业巡航速度','m/s',plan.speed,...plan.range,.01),
  {...param('survey','任务类型','',0,0,1,1),choices:['基础工况','独立诊断']},{...param('observation','每趟有效作业时长','s',0,0,180,5),active:(v:Values)=>!v.survey},...extras.slice(0,1),{...param('rounds','连续作业轮次','轮',1,1,maxRounds,1),active:(v:Values)=>!v.survey},
  ...(id==='ugv'?[{...param('retrace','复测定位','',0,0,1,1),choices:['按原测站','记忆停车点'],active:(v:Values)=>v.rounds>1}]:[]),
  param('allowance','任务能耗预算','Wh',plan.budget,.01,60,.01),
  param('deadline','每轮限时','s',plan.duration,2,plan.duration+240,1),
  param('lossRate','作业传感丢帧率','%',0,0,100,1),...extras.slice(1),
  ...(human||dog?[param('rangeDrop','临边测距丢帧率','%',p.dropout,0,100,1)]:[]),...environment]
 const admin=[{id:'opHold',name:'就地保持',arg:1},{id:'opHold',name:'继续任务',arg:0},{id:'opAbort',name:'中止任务',arg:1}]
 const intervention=({uav:'gust',usv:'blackout',ugv:'stop',quadruped:'kick',humanoid:'kick'})[id]
 const commands=[...admin,...(base.commands??[]).filter(a=>a.id===intervention).slice(0,1)]
 const extra=id==='uav'?[channel('opGates','累计无碰通过','道',0)]:human?[channel('opForce','触板反力','N'),channel('opTravel','触板瞬时行程','mm'),channel('opLeftPeak','左手峰值力','N'),channel('opRightPeak','右手峰值力','N'),channel('opAngle','作业肩外展角','°'),channel('opLoss','触板耗散','J',5)]:
  dog?[channel('opLane','规划横向位置','m',3),channel('opAngle','测温头偏角','°',1),channel('opAlarm','高温复核报警','',0)]:
  id==='usv'?[channel('opRepeat','往返斜距差','mm',1)]:[]
 return {id:plan.id,platform:id,stage:10,category:'单机长程任务',duration:(plan.duration+240)*maxRounds,name:survey(plan).title,description:plan.code+' · '+survey(plan).brief,
  inputs,commands,channels:[...operationChannels(plan),...extra,...base.channels],hz:30,rates:[10,15,30],follow:true,
  camera:v=>base.camera({...p,...v}),setup:(v:Values,dt:number)=>{
   const settings={...p,...v},task=new Director(v.survey?survey(plan):plan,v.survey?{...v,rounds:1,observation:0}:v),h=1/base.hz
   const work=id==='uav'?airborne(task,settings):id==='usv'?sounding(task,settings,h):
     id==='ugv'?transect(task,settings,h,v.survey?5:Infinity):industrial(task,settings,h)
   return task.mount(work,dt,h)
  }}
}
export const operations=plans.map(scenario)
