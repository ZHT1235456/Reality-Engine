import {writeFileSync} from 'node:fs'
import {Trail,trail} from '../src/experiments/trail.ts'
import {parameters,type Values} from '../src/experiments/lab.ts'
import {batch} from './parallel.ts'

type Job={name:string;params:Values;cut?:boolean}
const jobs:Job[]=[]
function add(name:string,params:Values={},cut=false){jobs.push({name,params,cut})}
add('双传感器');add('平面基准',{vision:0});add('仅相机',{source:1});add('仅雷达',{source:2})
add('雷达无逐列校正',{source:2,deskew:0});add('双传感器无校正',{deskew:0})
add('四路径双目与雷达',{optics:1});add('碎石 24 mm',{stones:24,bump:0})
add('三阶 30 mm',{policy:1,rise:30,bump:0});add('上坡 12%',{grade:12,bump:0})
add('横风与降水',{rain:40,film:.62,wind:4,gust:.8});add('衰减停步',{visibility:.42})
add('失去测距',{loss:100});add('建图中断 1.5 s',{},true);add('500 ms 延迟',{latency:500})
for(const seed of [193,7,1739,539,2901,4253,5117,8187]){
 for(const odometry of [0,1,2])add('定位对照',{seed,odometry})
 for(const deskew of [0,1])add('逐列校正',{seed,source:2,deskew})
}
const h=1/240
export function trial(job:Job){
 const d=new Trail(false,parameters(trail,job.params),h),r=d.robot
 const frames:Values[]=[]
 let n=0,k=0,plan=0,base=0,mae=0,sq=0,in2=0,weight=0,available=0,seen=0
 let pos=0,vel=0,y=0,peak=0,stall=0,blind=0,cap=0,first=-1
 for(let i=0;i<1920;i++){
  if(job.cut&&(i===480||i===840))d.nav.frozen=i===480
  d.step(h)
  const t=(i+1)*h
  if(d.latest?.elevation&&first<0)first=t
  if(d.allowed===0)stall+=h
  if(d.nav.lastValid<0||t-d.nav.lastValid>.55)blind+=h
  if(d.latest?.elevation&&t>.5&&t<=4.5){
   const f=d.error
   if(f.mapN){
    n++;plan+=f.planError;base+=f.forecast
    mae+=f.mapMAE*f.mapN;sq+=f.mapRMSE**2*f.mapN;in2+=f.mapIn2*f.mapN
    weight+=f.mapN;available+=d.nav.quality.known;seen+=d.nav.quality.observed
   }
  }
  if((i+1)%4!==0)continue
  const v=d.values()
  if(v.placement&&t>.5){
   k++;pos+=v.odoError**2;vel+=v.speedError**2;y+=v.odoDrift**2
   peak=Math.max(peak,v.odoError);cap=Math.max(cap,v.speedError)
  }
  if((i+1)%60===0)frames.push({t,x:v.distance,y:v.y,tilt:v.tilt,v:v.comV,allowed:v.allowed,position:v.odoError,observed:v.observed,validAge:v.validAge})
 }
 const f=d.values()
 return {...job,frames,x:f.distance,tilt:f.peakTilt,fall:f.fall,trip:f.tripped,Wh:f.bus/3600,slip:f.slipWork,peak:r.plant.peakPad,
  position:Math.sqrt(pos/k),speed:Math.sqrt(vel/k),vertical:Math.sqrt(y/k),last:f.odoError,cap,peakError:peak,stall,blind,first,
  map:n?{n,weight,plan:plan/n,baseline:base/n,mae:mae/weight,rmse:Math.sqrt(sq/weight),in2:in2/weight,observed:seen*100/n,known:available*100/n}:null,
  tracked:!!r.sense.tracker.last,delivered:f.updateCount,skipped:f.skipped}
}
const rows=await batch(import.meta.url,jobs,trial,Number(process.env.RE_WORKERS??2))
if(rows)writeFileSync('reports/trail.json',JSON.stringify(rows)+'\n')
