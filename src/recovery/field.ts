import {Lab,parameters,type Values,type Experiment} from '../experiments/lab.ts'
import {entryParameters} from '../experiments/trials.ts'
import {flight} from '../experiments/flight.ts'
import {marine} from '../experiments/marine.ts'
import {vehicle} from '../experiments/vehicle.ts'
import {humanoid,quadruped} from '../experiments/legged.ts'
import {plans,type Plan} from '../missions/plans.ts'
import {Director} from '../missions/director.ts'
import {airborne,sounding,transect} from '../missions/mobile.ts'
import {industrial} from '../missions/industrial.ts'
import {hz,roles,site,stations,type Incident,type Unit} from './spec.ts'
import type {LiftStation} from './hydraulics.ts'
import {dressPack} from './pack.ts'
import {GaugeCamera} from './gauge.ts'

export type Dispatch={unit:Unit;branch:number;isolate:number}
export type Port={plant:LiftStation;gauge:GaugeCamera}
const bases={uav:flight,usv:marine,ugv:vehicle,quadruped,humanoid}
export function fieldPlan(job:Dispatch):Plan{
 const {unit,isolate,branch}=job,b=plans.find(p=>p.platform===unit)!
 const plan:Plan={...b,id:'flood-'+unit,title:roles[unit],steps:b.steps.map(s=>({...s}))}
 if(unit==='uav')Object.assign(plan.steps[4],{name:'双尺判读',detail:'读取前池水位和进水堰尺，估计来水'})
 if(unit==='usv'){
  plan.steps[0].name='坡面回声基准'
  plan.steps[1].name='排口尾水测量'
  plan.steps[2].name='声测漂移检查'
 }
 if(unit==='ugv'){
  if(!branch)throw Error('尚无接驳站')
  plan.steps=plan.steps.filter(s=>s.x<=(branch===1?site.nearX:site.farX))
  plan.steps.forEach((s,i)=>{
   s.name=i===plan.steps.length-1?'电源车就位':i===0?'带载测陷':'保持接地 · '+s.x+' m'
   s.detail=i===plan.steps.length-1?'制动驻车，确认耦合器偏差与承载':'确认承载后携带电源通过沙地'
  })
  // Stow the external pack before the station can be certified. Reverse
  // on the approach track, without further sampling stops along the way.
  const back=plan.steps.slice(0,-1).reverse().map(g=>({...g,work:false,name:'沿车辙撤离',detail:'避让接驳设施，倒车返回安全区'}))
  plan.steps.push(...back,{name:'电源回收',x:0,z:0,detail:'回到出发区，四轮制动并停车'})
 }
 if(unit==='humanoid'){
  if(!site.poleX[isolate-1])throw Error('尚无隔离位置')
  Object.assign(plan.steps[0],{x:site.poleX[isolate-1],name:'隔离 '+stations[isolate]+' 路',detail:'按下选定回路的隔离触板并收臂'})
  Object.assign(plan.steps[1],{x:site.enableX,name:'应急送电',detail:'移动电源到位后闭合应急母线'})
  plan.steps.splice(2,0,{x:site.resetX,z:0,work:true,name:'复位主泵',detail:'确认冷却和降水许可，再按下主泵复位板'})
 }
 return plan
}
/** Each site has its own mechanical coordinate frame. Shared field
 * devices exchange measurements and power through the recovery plant. */
export function makeField(p:Incident,job:Dispatch,port?:Port){
 const {unit:id}=job,base=bases[id],plan=fieldPlan(job)
 const overrides:Values=entryParameters(id)
 if(id==='usv')Object.assign(overrides,{course:0,initial:0,noise:.2,depth:1.05+p.tide,shoal:p.tide})
 if(id==='ugv')Object.assign(overrides,{course:0,initial:0,noise:.18,dust:0,payload:site.packMass})
 if(id==='humanoid')overrides.wind=0
 const input=parameters(base,overrides)
 const def:Experiment={...base,id:plan.id,platform:id,hz,rates:[hz],duration:150,
  setup:(v,dt)=>{
   const cfg:Values={...v,rescue:p.rescue,pace:plan.speed,allowance:plan.budget,deadline:150,rounds:1,lossRate:id==='uav'?100*p.instrumentLoss:0}
   if(id==='quadruped')Object.assign(cfg,{radiometer:1,threshold:49,heatFlux:820,hotValve:0})
   const d=new Director(plan,cfg),h=1/base.hz
   const work=id==='uav'?airborne(d,cfg,port?(s,t,ready)=>port.gauge.read(s,t,ready,port.plant):undefined):
    id==='usv'?sounding(d,cfg,h):id==='ugv'?transect(d,cfg,h,plan.steps.length/2,()=>port?.plant.unplugged??true):industrial(d,cfg,h,port?{
     adjacent:[...site.poleX.filter(x=>x!==plan.steps[0].x),...p.rescue?[site.releaseX]:[]],
     thermal:i=>port.plant.faultHeat[i],permit:(index,x)=>id!=='humanoid'||index===0||(index===1?port.plant.pod.coupling>.7:x===site.releaseX||port.plant.resetPermit),
     maintain:x=>x===site.releaseX&&!port.plant.extractor?.free
    }:undefined)
   if(id==='ugv')dressPack(work.rig.assemblies!.rover)
   return d.mount(work,dt,h)
  }}
 return new Lab(def,input,hz)
}
