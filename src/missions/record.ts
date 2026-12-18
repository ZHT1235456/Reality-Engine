import type {Values} from '../experiments/lab.ts'
import {chart,faults,statusText,type Plan} from './plans.ts'

export type Finding={round:number;title:string;summary:string;values:Record<string,number|boolean>}
type Accepted={station:string;mean:number;round:number;work:boolean;samples:number}
function summarize(plan:Plan,p:Values,samples:Accepted[]):Finding[]{
 const out:Finding[]=[]
 for(let j=1;j<=(plan.rounds??1);j++){
  const rows=samples.filter(s=>s.round===j&&s.work)
  if(!rows.length)continue
  const add=(title:string,summary:string,values:Finding['values'])=>out.push({round:j,title,summary,values})
  if(plan.platform==='uav'){
   const px=rows[0].mean,range=chart.side*chart.width/(2*Math.tan(chart.fov*.5)*px)
   add('标板测距',px.toFixed(1)+' px，正视近似距离 '+range.toFixed(2)+' m',{width_px:px,frontoparallel_m:range})
  }else if(plan.platform==='usv'){
   if(rows.length<3)continue
   const slope=(rows[0].mean+rows[2].mean)/2,top=rows[1].mean,difference=1000*Math.abs(rows[0].mean-rows[2].mean)
   add('水下剖面','滩顶斜距 '+top.toFixed(3)+' m，坡段复测差 '+difference.toFixed(1)+' mm',
    {repeatDifference_mm:difference,shelfSlant_m:top,slopeSlant_m:slope})
  }else if(plan.platform==='ugv'){
   const high=rows.reduce((a,b)=>a.mean>=b.mean?a:b)
   const id=Number(high.station.slice(-2))
   const values:Finding['values']={station:id,sinkage_mm:high.mean}
   const prior=samples.find(s=>s.round===j-1&&s.station.slice(-2)===high.station.slice(-2))
   let note=''
   if(prior){
    const change=values.delta_mm=high.mean-prior.mean
    note='，较上轮同站 '+(change>=0?'+':'')+change.toFixed(2)+' mm'
   }
   add('已测最大沉陷',high.station+' · '+high.mean.toFixed(2)+' mm'+note,values)
  }else if(plan.platform==='quadruped'){
   if(rows.length<4)continue
   const high=rows.slice(0,3).reduce((a,b)=>a.mean>=b.mean?a:b),second=rows[3].mean
   const alarm=high.mean>=p.threshold&&second>=p.threshold
   add(alarm?'高温复核报警':'未达双次报警条件',high.station+' · '+high.mean.toFixed(2)+' → '+second.toFixed(2)+' °C，阈值 '+p.threshold+' °C',
    {valve:Number(high.station.slice(-2)),first_C:high.mean,second_C:second,threshold_C:p.threshold,alarm})
  }else{
   const min=Math.min(...rows.map(s=>s.mean))
   add('联锁复位',rows.length+' / 2 处已复位，最小站均行程 '+min.toFixed(2)+' mm',
    {released:rows.length,minMeanTravel_mm:min})
  }
 }
 return out
}
export function workRecord(plan:Plan,p:Values,v:Values){
 const rounds=plan.rounds??1,period=plan.steps.length/rounds
 const steps=plan.steps.map((g,i)=>{
  const n=v['samples'+i],done=v['done'+i]
  return {round:Math.floor(i/period)+1,station:g.name,objective:g.detail,work:!!g.work,arrived:done>=0,
   time:done<0?null:done,x:done<0?null:v['arrivalX'+i],z:done<0?null:v['arrivalZ'+i],
   distance_m:done<0?null:v['path'+i],energy_Wh:done<0?null:v['used'+i],
   samples:n,mean:n?v['mean'+i]:null,std:n>1?v['std'+i]:null}
 })
 const tours=Array.from({length:rounds},(_,j)=>{
  const prev=steps[j*period-1],last=steps[(j+1)*period-1]
  return {round:j+1,completed:last.arrived,duration_s:last.arrived?last.time!-(prev?.time??0):null,
   energy_Wh:last.arrived?last.energy_Wh!-(prev?.energy_Wh??0):null,
   distance_m:last.arrived?last.distance_m!-(prev?.distance_m??0):null}
 })
 return {task:plan.id,platform:plan.code,title:plan.title,status:statusText[v.opState],fault:faults[v.opFault],
  elapsed_s:v.opElapsed,distance_m:v.opDistance,positiveEnergy_Wh:v.opEnergy,allowance_Wh:p.allowance,
  limit_s:p.deadline*rounds,roundLimit_s:p.deadline,tours,completed:v.opDone,expected:steps.length,measure:plan.measure,unit:plan.unit,
  findings:summarize(plan,p,steps.filter((s):s is typeof s&Accepted=>s.arrived&&s.mean!==null)),
  acceptedSamples:steps.reduce((s,r)=>s+r.samples,0),steps}
}
export function workCsv(plan:Plan,p:Values,v:Values){
 const data=workRecord(plan,p,v)
 const lines=['task,status,fault,round,station,completed,time_s,nav_x_m,nav_z_m,path_m,energy_Wh,measure,unit,accepted_samples,mean,sample_std']
 for(const row of data.steps)lines.push([data.task,data.status,data.fault,row.round,row.station,+row.arrived,row.time,row.x,row.z,row.distance_m,row.energy_Wh,
  row.work?data.measure:'',row.work?data.unit:'',row.samples,row.mean,row.std].join(','))
 return '\ufeff'+lines.join('\r\n')+'\r\n'
}
