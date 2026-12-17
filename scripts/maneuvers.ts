import {readFileSync,writeFileSync} from 'node:fs'
import {type TrialModel,Maneuver} from '../src/hydro/maneuver.ts'
import {type V,sub} from '../src/math/linear.ts'
import {angleError} from '../src/control/course.ts'
import {type Series,series,type Run,readTracks,frames,forcing,init,simulate} from './maneuver-data.ts'

type ErrorCols={u:number[];v:number[];r:number[];uv:number[];heading:number[];pos:number[]}
const cols=():ErrorCols=>({u:[],v:[],r:[],uv:[],heading:[],pos:[]})
function stats(x:number[]){
 const n=x.length
 if(!n)return {n,mae:0,rmse:0,p95:0,max:0,end:0,bias:0}
 const a=x.map(Math.abs).sort((a,b)=>a-b)
 return {n,mae:a.reduce((t,v)=>t+v,0)/n,rmse:Math.sqrt(a.reduce((t,v)=>t+v*v,0)/n),
  p95:a[Math.ceil(n*.95)-1],max:a[n-1],end:x[n-1],bias:x.reduce((t,v)=>t+v,0)/n}
}
const summaries=(e:ErrorCols)=>({u:stats(e.u),v:stats(e.v),r:stats(e.r),uv:stats(e.uv),heading:stats(e.heading),pos:stats(e.pos)})
function combine(k:ErrorCols,a:ErrorCols){
 for(const key of Object.keys(a) as (keyof ErrorCols)[])k[key].push(...a[key])
}

function measure(e:ErrorCols,d:Run,i:number,v:V,p?:V){
 const r=sub(v,d.velocity[i])
 e.u.push(r[0]);e.v.push(r[1]);e.r.push(r[2]);e.uv.push(Math.hypot(r[0],r[1]))
 if(d.poses&&p){
  const x=sub(p,d.poses[i])
  e.pos.push(Math.hypot(x[0],x[1]));e.heading.push(angleError(x[2]))
 }
}
function measureKinematics(d:Run){
 if(!d.poses)return
 const x=d.poses,a:number[]=[],r:number[]=[]
 for(let i=0;i<x.length-1;i++){
  const [u,v,w]=d.velocity[i],c=Math.cos(x[i][2]),s=Math.sin(x[i][2])
  const dx=sub(x[i+1],x[i])
  a.push(Math.hypot(dx[0]/d.h-(u*c-v*s),dx[1]/d.h-(u*s+v*c)))
  r.push(angleError(dx[2])/d.h-w)
 }
 return {velocity:stats(a),yaw:stats(r)}
}
const compact=(v:number)=>Number(v.toFixed(6))

function evaluate(d:Run,s?:TrialModel){
 const local=cols(),free=cols()
 const length=Math.round(2/d.h),shift=Math.round(1/d.h)
 const n=d.velocity.length,solver=s&&new Maneuver(s),wave=s&&forcing(d,s,.025)
 const sampled:V[]=[]
 for(let i=0;i+length<n;i+=shift){
  if(solver&&wave){
   const a=init(d,i)
   solver.v=a.v;solver.p=a.p
   for(let j=i;j<i+length;j++)for(const f of wave.rates[j])solver.step(wave.dt,f)
   measure(local,d,i+length,solver.v,solver.p)
   sampled.push(solver.v)
  }else{
   measure(local,d,i+length,d.velocity[i])
   sampled.push(d.velocity[i])
  }
 }
 const long=s?simulate(s,d):undefined
 if(long){
  for(let i=1;i<n;i++)measure(free,d,i,long.v[i],long.p[i])
 }
 return {local,free,sampled,long}
}

type FitData={model:TrialModel;vars:{name:string;min:number;max:number}[];result:{active:string[];trace:number[];calls:number;reason:string}}
export function study(key:Series,test:boolean,data=readTracks(key,test)){
 const runs=data.map(frames)
 const trained=JSON.parse(readFileSync('data/maneuver/'+key+'.json','utf8')) as {baseline:FitData;full:FitData}
 const total={hold:cols(),diag:cols(),model:cols(),freeDiag:cols(),free:cols()}
 let clipped=0
 const traces=runs.map((d,i)=>{
  const base=evaluate(d),diag=evaluate(d,trained.baseline.model),m=evaluate(d,trained.full.model)
  combine(total.hold,base.local);combine(total.diag,diag.local);combine(total.model,m.local)
  combine(total.freeDiag,diag.free);combine(total.free,m.free)
  const n=d.velocity.length,local=summaries(m.local),hold=summaries(base.local)
  const free=summaries(m.free),a=m.long!,b=diag.long!
  const p=!!d.poses,kin=measureKinematics(d)
  if(key==='yellow')clipped+=[...data[i].left,...data[i].right].filter(x=>Math.abs(x)>1).length
  const shift=Math.round(1/d.h)
  const windows=m.sampled.map((v,j)=>{
   const k=(j+2)*shift
   return [k*d.h,...d.velocity[k],...base.sampled[j],...diag.sampled[j],...v].map(compact)
  })
  const traces=d.velocity.map((v,j)=>{
   const pos=p?[...d.poses![j],...b.p[j],...a.p[j]]:[]
   return [d.h*j,...v,...b.v[j],...a.v[j],...pos].map(compact)
  })
  // Keep the external test histories, not thousands of development samples.
  return {id:d.id,file:data[i].file,hash:data[i].sha,n,h:d.h,seconds:d.h*(n-1),kin,hold,local,diag:summaries(diag.local),
   free,freeDiag:summaries(diag.free),balance:{residual:a.residual,input:a.work,loss:a.loss,change:a.energy-a.initial},
   beats:local.uv.rmse<hold.uv.rmse&&local.r.rmse<hold.r.rmse,
   traces:test?traces:undefined,windows:test?windows:undefined}
 })
 const hold=summaries(total.hold),diag=summaries(total.diag),model=summaries(total.model)
 const free=summaries(total.free),freeDiag=summaries(total.freeDiag)
 const good=traces.filter(t=>t.beats).length
 return {key,test,runs:runs.length,samples:runs.reduce((n,r)=>n+r.velocity.length,0),
  clipped,hold,diag,model,free,freeDiag,good,beats:model.uv.rmse<hold.uv.rmse&&model.r.rmse<hold.r.rmse,
  absolute:model.uv.rmse<.35&&model.r.rmse<.35,active:trained.full.result.active,
  kinetic:Math.max(...traces.map(t=>Math.abs(t.balance.residual))),traces}
}

export type Campaign=ReturnType<typeof study>
const compare=(s:Campaign)=>[s.hold,s.diag,s.model].map(s=>[s.uv.rmse,s.r.rmse].map(compact))
if(import.meta.main){
 const test=process.argv.includes('--holdout')
 const records:Campaign[]=[]
 for(const key of series){
  for(const validation of (test?[false,true]:[false])){
   const s=study(key,validation)
   console.log(key,validation?'test':'train',s.samples,s.good+'/'+s.runs,'2s [hold,diag,model]',compare(s),'free [uv,r,pos,ψ]',[s.free.uv.rmse,s.free.r.rmse,s.free.pos.rmse,s.free.heading.rmse].map(compact))
   records.push(s)
  }
 }
 writeFileSync(test?'reports/maneuvers.json':'.local/marine/development.json',JSON.stringify(records)+'\n')
}
