import {writeFileSync,mkdirSync} from 'node:fs'
import {type V} from '../src/math/linear.ts'
import {leastSquares,type Variable} from '../src/math/least-squares.ts'
import {type TrialModel,Maneuver} from '../src/hydro/maneuver.ts'
import {type Series,type Run,series,readTracks,frames,forcing,init} from './maneuver-data.ts'

export function prior(key:Series):TrialModel{
 if(key==='yellow')return {inertia:[25.39,35.31,5.76],swayYaw:-.0196*24.39,damping:[4,30,4],
  quadratic:[16,30,14],resistance:[2,12,3],circulation:[0,0],lag:[.12,0,.12],thrust:[1,1,1]}
 if(key==='a1')return {inertia:[26,38,5.5],swayYaw:0,damping:[3,20,4],quadratic:[8,25,6],
  resistance:[1,12,3],circulation:[0,0],lag:[.12,.12,.12],thrust:[1,1,1]}
 return {inertia:[67.78,66.84,12.7],swayYaw:-.05*33.06,damping:[0,0,5.44],quadratic:[15.51,86.87,1.01],
  resistance:[2,12,3],circulation:[0,0],lag:[.24,.24,.24],thrust:[1,1,1]}
}

function specs(key:Series,reduced=false){
 const base=prior(key),yellow=key==='yellow'
 if(!reduced)base.keel=[8,8]
 const vars:Variable[]=[],set:((s:TrialModel,x:number)=>void)[]=[]
 const slot=(field:Exclude<keyof TrialModel,'swayYaw'>,i:number,min:number,max:number)=>{
  vars.push({name:field+i,start:base[field]![i],min,max});set.push((s,x)=>{s[field]![i]=x})
 }
 if(key==='a2'&&!reduced){
  // With three known inertial priors avoid fitting the same scale in both
  // effective inertia and applied load. Fit the actuator gains instead.
  for(let i=0;i<3;i++)slot('thrust',i,.20,1.3)
 }else if(!yellow&&!reduced){
  slot('inertia',0,25,60)
  slot('inertia',1,25,85)
  slot('inertia',2,2.5,14)
 }
 for(let i=0;i<3;i++){
  slot('damping',i,0,[32,120,40][i])
  slot('quadratic',i,0,[55,180,80][i])
 }
 if(reduced){
  base.resistance=[0,0,0];base.lag=[0,0,0]
 }else{
  for(let i=0;i<3;i++)slot('resistance',i,0,[20,85,45][i])
  for(let i=0;i<2;i++){
   slot('circulation',i,-95,50)
   slot('keel',i,0,110)
  }
  for(let i=0;i<3;i++)if(!yellow||i!==1)slot('lag',i,.001,1.2)
  if(yellow){slot('thrust',0,.25,1.55);slot('thrust',2,.35,1.55)}
 }
 return {vars,base,decode:(x:number[])=>{
  const s=structuredClone(base)
  for(let i=0;i<x.length;i++)set[i](s,x[i])
  return s
 }}
}

function calibrate(key:Series,runs:Run[],reduced=false){
 const {vars,base,decode}=specs(key,reduced)
 const scale:V=key==='yellow'?[.18,.1,.12]:key==='a1'?[.24,.21,.32]:[.23,.2,.2]
 const n=runs.reduce((n,r)=>n+r.loads.length-1,0)
 const segment=Number(process.env.SEGMENT??3)
 function errors(x:number[]){
  const s=decode(x),out=new Float64Array(3*n+vars.length)
  let j=0
  for(const d of runs){
   const {rates,dt}=forcing(d,s,.05),b=new Maneuver(s)
   const steps=Math.round(segment/d.h)
   for(let i=0;i<rates.length-1;i++){
    if(i%steps===0)b.v=init(d,i).v
    for(const f of rates[i])b.step(dt,f)
    for(let c=0;c<3;c++)out[j++]=(b.v[c]-d.velocity[i+1][c])/scale[c]
   }
  }
  // Weak priors in fractions of the admissible span. The loss is the
  // per-axis normalized Huber prediction loss plus a bounded penalty.
  for(let i=0;i<vars.length;i++){
   const a=vars[i]
   out[j++]=Math.sqrt(n*.012)*(x[i]-a.start)/(a.max-a.min)
  }
  return out
 }
 const r=leastSquares(vars,errors,{iterations:35,huber:2,tol:1e-7})
 const model=decode(r.values)
 console.log(key,reduced?'diag':'full',r.calls,r.reason,(r.trace[0]/n).toFixed(3),'→',(r.cost/n).toFixed(3),r.active,model)
 return {vars,base,scale,segment,model,result:r}
}

function run(key:Series){
 const trials=readTracks(key).map(frames)
 const n=trials.reduce((n,r)=>n+r.loads.length,0)
 const both={key,n,baseline:calibrate(key,trials,true),full:calibrate(key,trials)}
 mkdirSync('data/maneuver',{recursive:true})
 writeFileSync('data/maneuver/'+key+'.json',JSON.stringify(both,null,2)+'\n')
}
if(import.meta.main){
 const choice=process.argv[2] as Series
 for(const key of choice?[choice]:series)run(key)
}
