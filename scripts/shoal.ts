import {writeFileSync} from 'node:fs'
import {batch} from './parallel.ts'
import {keelClearance} from '../reference/keel.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {shoal} from '../src/experiments/shoal.ts'
import {conditions} from '../src/experiments/conditions.ts'

export type Run={set:string;label:string;p:Values;duration:number;switches?:[number,string,number][]}
export const layout=['t','x','z','forward','demand','course','heading','keel','estimate','shotRMSE','jn','energy','stale','cause','draft','heightBias','echoCount','load','quay']
const field:Run[]=conditions.shoal.slice(0,9).map(([label,p])=>({set:'工况',label,p,duration:12}))
const trials=[171,627,914,2277,3401,4242,5503,6199,7721,9203,10339,17171,19333,20011,32321,40907]
const paired=trials.flatMap((seed,i):Run[]=>[1,3].map(policy=>({
 set:'留出',label:'P'+(i+1)+' / '+(policy===1?'跟线':'避险'),duration:10,
 p:{seed,policy,temperature:(3+7*i)%34,salinity:(5+11*i)%38,depth:.82+(i%4)*.265,
  shoal:.05+.013*((i+2)%4),echoLag:45+40*(i%4),noise:.65+.23*(i%4),target:.91+.145*(i%4),
  wind:1+i%3,gust:.2+.25*(i%3),bearing:i%2?-90:90,stream:.03+.032*(i%5),streamDir:i%3?90:-90,
  wave:.01+.009*(i%4),period:1.21+.28*(i%5),waveDir:i%2?145:70,payload:i%4,dropout:i%5*3}
})))
const faults:Run[]=[
 {set:'干预',label:'中断两秒',p:{},duration:12,switches:[[2,'mute',1],[4,'mute',0]]},
 {set:'干预',label:'航途中失联',p:{},duration:10,switches:[[2.8,'mute',1]]},
 {set:'干预',label:'启动无回波',p:{dropout:100},duration:5},
 {set:'干预',label:'断左推进器',p:{},duration:10,switches:[[3,'blackout',1]]},
 {set:'干预',label:'舱室失密',p:{hole:48},duration:10,switches:[[2,'breachPort',2]]},
 {set:'干预',label:'快速驶入',p:{target:2.28,initial:2.18,echoLag:265},duration:10},
 {set:'干预',label:'浅坡',p:{depth:.58,shoal:.12,target:1.45},duration:10},
 {set:'干预',label:'横浪',p:{wave:.085,waveDir:90,period:1.2,stream:.2},duration:10},
 {set:'干预',label:'雷达丢失 · 码头',p:{wall:4.9,shoal:0,loss:95},duration:8}
]
const temp=[0,6,15,21,28,34].flatMap((temperature,i):Run[]=>[0,1].map(compensate=>({
 set:'温盐',label:temperature+' °C / '+[0,8,26,35,40,24][i]+' / '+(compensate?'补偿':'定值'),duration:4,
 p:{temperature,salinity:[0,8,26,35,40,24][i],compensate,noise:0,wave:0,stream:.145,wind:0,shoal:0,target:.72}
})))
const jobs=[...field,...paired,...faults,...temp]

export function run(q:Run){
 const l=new Lab(shoal,q.p),{depth,shoal:r,target,policy,reserve}=l.p
 const b=l.rig.primary
 let k=0,min=Infinity,side=0,mae=0,sq=0,n=0,stale=0,first=-1,pings=0,peak=0,rail=0,extra=0
 const samples:number[][]=[]
 const fixed=(v:number)=>+v.toFixed(6)
 const t0=performance.now()
 for(let i=0;i<120*q.duration;i++){
  if(q.switches&&q.switches[k]?.[0]*120===i){
   const [,id,val]=q.switches[k++];l.act(id,val)
  }
  l.step()
  for(const e of l.w.events)if([e.a,e.b].some(key=>key.startsWith('pole')))rail+=e.jn
  const echo=l.rig.sensors?.read()?.echo
  if(echo)pings++
  if((i+1)%4!==0&&!echo)continue
  const a=l.read(),keel=keelClearance(b,depth,r)
  peak=Math.max(peak,a.peak);extra=Math.max(extra,a.adaptive)
  if(first<0&&a.targetV<target-.02&&l.w.time>.6)first=l.w.time
  min=Math.min(min,keel)
  if(echo&&a.bottom!==-1){
   const e=a.bottom-keel
   mae+=Math.abs(e);sq+=e*e;n++
  }
  if((i+1)%4===0){
   side=Math.max(side,Math.abs(a.trackError))
   if(a.stale&&l.w.time>.325)stale+=1/30
  }
  if((i+1)%12===0)samples.push([l.w.time,a.x,a.z,a.surge,a.targetV,a.course,a.heading,keel,a.bottom,a.pingRMSE,a.bedImpulse,a.energy,a.stale,a.stopCause,a.draft,a.cloudBias,a.beams,a.quayLoad,a.quayGap].map(fixed))
 }
 const f=l.read()
 if(f.pings!==pings)throw Error('Packet count mismatch')
 return {...q,policy,reserve,peak,rail,min,side,stale,first,pings,extra,detected:f.lossTime,estimate:{n,mae:n?mae/n:null,rmse:n?Math.sqrt(sq/n):null},
  impact:f.bedImpulse>1e-6||peak>1e-6||rail>1e-6,stats:{x:f.x,z:f.z,t:f.stopTime,cause:f.stopCause,liters:f.liters,wh:f.energy,vertical:f.cloudRMSE,
   water:f.cWater,bias:f.cloudBias,beamCount:f.soundings,jn:f.bedImpulse,hit:f.bedTime,quay:f.quayGap,peakRoll:f.maxRoll},
  ms:performance.now()-t0,samples}
}
export type Voyage=ReturnType<typeof run>
if(import.meta.main){
 const dev=process.argv.includes('--dev')
 const plan:Run[]=dev?[field[0],faults[3],faults[7],paired[9]].map(t=>({...t,p:{...t.p,policy:4}})):jobs
 const runs=await batch(import.meta.url,plan,run,Number(process.env.RE_WORKERS??3))
 if(runs)writeFileSync(dev?'.local/pilot.json':'reports/shoal.json',JSON.stringify({layout,runs})+'\n')
}
