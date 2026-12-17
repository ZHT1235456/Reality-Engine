import {thermal,endurance} from '../src/experiments/energy.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
export type EnergyJob={label:string;scene:'thermal'|'endurance';seconds:number;hz?:number;params?:Values;untilContact?:boolean}
export function testPack(job:EnergyJob){
 const def=job.scene==='thermal'?thermal:endurance,hz=job.hz??def.hz,l=new Lab(def,job.params,hz)
 const log:Values[]=[]
 let peak=-Infinity,balance=0,minV=Infinity,maxV=0,restricted=-1,contact=-1,empty=-1,rise=-1,limitCount=0,hotspot:Values={}
 let minHeight=Infinity,rms=0,maximum=0,count=0,maxT=0
 let f=l.read()
 const t0=performance.now()
 for(let k=1;k<=Math.round(hz*job.seconds);k++){
  l.step();f=l.read()
  const t=l.w.time
  if(f.limited){
   if(restricted<0)restricted=t
   limitCount++
  }
  if(contact<0&&l.w.events.length)contact=l.w.events[0].time
  if(empty<0&&f.weakest<1e-8)empty=t
  if(rise<0&&f.peak>=48)rise=t
  if(f.peak>peak){
   peak=f.peak;hotspot={time:t,cell:f.peakCell,x:f.peakX,y:f.peakY,z:f.peakZ,temperature:peak}
  }
  if(def===endurance){
   minHeight=Math.min(minHeight,f.y)
   if(restricted<0){
    rms+=f.altError**2;count++
    maximum=Math.max(maximum,Math.abs(f.altError))
   }
   maxT=Math.max(maxT,f.temperature)
  }
  balance=Math.max(balance,Math.abs(f.balance))
  minV=Math.min(minV,f.minV);maxV=Math.max(maxV,f.maxV)
  if(k%hz===0||k===1||t===restricted||t===empty)log.push(Object.fromEntries([...Object.entries(f).filter(([key])=>[
   'peak','probeT','power','voltage','current','generated','weakest','minV','soc','y','rpm','lift','driveGain','meanT','terminalWh','temperature','heat','exported'].includes(key)),['time',t]].map(([k,v])=>[String(k),Number(Number(v).toPrecision(8))])))
  if(job.untilContact&&contact>=0&&t-contact>1)break
 }
 return {label:job.label,scene:def.id,hz,elapsed:l.w.time,steps:l.w.tick,ms:performance.now()-t0,recipe:l.recipe(),peak,hotspot,minV,maxV,
  restricted,contact,empty,rise,limited:limitCount/hz,Wh:f.terminalWh,remaining:f.soc,weakest:f.weakest,heat:f.heat,exported:f.exported,stored:f.storedHeat,pending:f.heatPending,balance,
  flight:def===endurance?{minHeight,maximum,altitudeRMSE:count?Math.sqrt(rms/count):null,maxMotorT:maxT}:null,log}
}
