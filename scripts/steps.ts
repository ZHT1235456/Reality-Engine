import {writeFileSync} from 'node:fs'
import {batch} from './parallel.ts'
import {worldPoint} from '../src/multibody/floating.ts'
import {parameters,type Values} from '../src/experiments/lab.ts'
import {Trail,stair} from '../src/experiments/trail.ts'

export type StepCase={series:string;group:string;params:Values;duration:number;variation?:Values}
const setup=(firstStep:number,rise:number,seed=193)=>({firstStep,rise,seed})
const examples=[setup(.49,40),setup(.61,40),setup(.61,-40),setup(.61,30),setup(.49,-40)]
export const holdout=[781,1923,6671].flatMap((seed,i)=>[25,-25,35,-35,45].map(h=>setup([.53,.58,.64][i],h,seed)))
function pairs(series:string,list:Values[]):StepCase[]{
 return list.flatMap(params=>[0,30].map(lower=>({series,group:'骨盆 '+lower,params:{...params,lower},duration:8})))
}
const jobs:StepCase[]=[...pairs('开发',examples),...pairs('新工况',holdout),...pairs('高阶',[setup(.61,60),setup(.61,-60)]),
 ...[30,-30,40,-40].flatMap(rise=>[0,1].map(vision=>({series:'反馈',group:vision?'高程':'平面',params:{vision,rise},duration:8})))]
const variations:Record<string,Values>={
 old:{},m5:{safetyMargin:.005},m9:{safetyMargin:.009},d:{horizontalDelay:.08},r33:{riseFraction:.33},r28:{riseFraction:.28},
 md:{horizontalDelay:.06,safetyMargin:.006},mr:{riseFraction:.31,safetyMargin:.006},rd:{riseFraction:.32,horizontalDelay:.05},
 fast:{frequency:43},drop10:{kneeFlexion:.01},drop20:{kneeFlexion:.02},drop30:{kneeFlexion:.03},
 cap0:{reachReserve:0},cap1:{reachReserve:.01},cap2:{reachReserve:.02},cap3:{reachReserve:.012,advanceGuard:.02},
 back:{pitchBias:-.03},forth:{pitchBias:.03},fastdrop:{frequency:43,kneeFlexion:.012},fastcap:{frequency:43,reachReserve:.012},
 higher:{frequency:50},medium:{frequency:39}
}
export function trial(job:StepCase){
 const p=parameters(stair,{guarded:0,...job.params}),h=1/240
 const sys=new Trail(true,p,h),r=sys.robot
 if(job.variation){
  const {frequency,...tuning}=job.variation
  Object.assign(r.brain.gait,tuning)
  if(frequency)r.brain.swingFrequency=frequency
 }
 const series:Values[]=[]
 let corner=0,exchange=0,lateral=0,reach=0,mae=0,baseline=0,count=0,energy=0
 const d=r.plant
 for(let i=0;i<240*job.duration;i++){
  sys.step(h)
  reach=Math.max(reach,r.brain.unreachable)
  lateral=Math.max(lateral,Math.abs(d.s.p[2]))
  let edge=0
  for(const l of r.model.legs)for(const id of l.pads){
   const f=d.feet[id],q=worldPoint(d.k[l.end],r.model.pads[id].center)
   const nx=r.env.near(q,.022).n[0]
   if(Math.abs(nx)>.3)edge+=Math.abs(f.force[0])
  }
  corner=Math.max(corner,edge)
  exchange+=edge*h
  energy+=d.motors.reduce((sum,m)=>sum+m.electrical.power,0)*h
  if(sys.latest?.elevation&&d.time<4&&d.time>.5){
   mae+=sys.error.planError;baseline+=sys.error.forecast;count++
  }
  if(i%48===47){
   const a=sys.values()
   series.push({t:d.time,x:a.distance,y:a.y,tilt:a.tilt,power:a.power,aimX:a.aimX0,aimY:a.aimY0,footX:a.fx0,footY:a.fy0,pelvis:a.pelvisDrop})
  }
  if(job.variation&&r.fallTime>=0)break
 }
 const v=sys.values()
 return {...job,x:v.distance,y:v.y,tilt:v.peakTilt,fall:v.fall,tripped:v.tripped,loss:v.slipWork,Wh:v.bus/3600,integrated:energy/3600,
  peakPad:d.peakPad,lateral,reach,corner,exchange,planError:mae/Math.max(1,count),baseline:baseline/Math.max(1,count),count,
  success:v.distance>=1.65&&!v.tripped&&v.fall<0,trace:job.variation?undefined:series}
}
const develop=process.argv.includes('--development')
const scan=Object.entries(variations).flatMap(([group,variation])=>examples.map(params=>({series:'搜索',group,variation,params:{...params,lower:0},duration:6})))
const phase=process.argv.includes('--phase')
const transfer=[.46,.55,.60,.68].flatMap(firstStep=>[-42,-32,32,42].flatMap(rise=>[7,1739].map(seed=>({firstStep,rise,seed}))))
const extension=[.29,.32,.36].flatMap(tread=>[-40,40].map(rise=>({firstStep:.56,rise,seed:2309,tread})))
const both=(series:string,list:Values[])=>list.flatMap(params=>[0,1].map(guarded=>({series,group:guarded?'跨距限速':'原反馈',params:{...params,guarded,lower:30},duration:8})))
const phaseJobs=[...both('复核',transfer),...both('踏面变化',extension),...both('已见工况',holdout)]
const results=await batch(import.meta.url,phase?phaseJobs:develop?scan:jobs,trial,Number(process.env.RE_WORKERS??3))
if(results)writeFileSync('reports/'+(phase?'step-transfer':develop?'step-search':'stair')+'.json',JSON.stringify(results)+'\n')
