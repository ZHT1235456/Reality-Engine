import {readFileSync} from 'node:fs'
import {type V,had,zero} from '../src/math/linear.ts'
import {type TrialModel,LoadResponse,Maneuver,twinLoad} from '../src/hydro/maneuver.ts'
export type Series='a1'|'a2'|'yellow'
export const series:Series[]=['a1','a2','yellow']
export type Track={name:string;sha:string;file:string;key:Series;t:number[];u:number[];v:number[];r:number[];x:number[];y:number[];yaw:number[];fx:number[];fy:number[];tn:number[];left:number[];right:number[]}
export const readTracks=(key:Series,holdout=false)=>JSON.parse(readFileSync('.local/marine/'+key+(holdout?'-test':'-train')+'.json','utf8')) as Track[]
export function frames(d:Track){
 const a=d.t,n=a.length
 const h=a[1]-a[0]
 if(!(n>1&&h>0&&h<=.25&&a.slice(1).every((t,i)=>Math.abs(t-a[i]-h)<1e-7)))throw Error('Unsupported record timing in '+d.name)
 return {id:d.name,key:d.key,h,
  velocity:a.map((_,i):V=>[d.u[i],d.v[i],d.r[i]]),
  poses:d.x?a.map((_,i):V=>[d.x[i],d.y[i],d.yaw[i]]):undefined,
  loads:a.map((_,i):V=>d.left?twinLoad(d.left[i],d.right[i]):[d.fx[i],d.fy[i],d.tn[i]])}
}
export type Run=ReturnType<typeof frames>

/** Advance the drive with all preceding inputs, without position or velocity. */
export function forcing(d:Run,s:TrialModel,step=.05){
 const m=Math.ceil(d.h/step-1e-8),dt=d.h/m
 const response=new LoadResponse(s.lag)
 const rates=d.loads.map(f=>{
  const command=had(f,s.thrust)
  const out:V[]=[]
  for(let j=0;j<m;j++)out.push(response.step(dt,command))
  return out
 })
 return {rates,dt}
}
export function init(d:Run,i=0){return {p:d.poses?.[i]??zero(),v:d.velocity[i]}}
export function simulate(s:TrialModel,d:Run,dt=.025){
 const {rates,dt:h}=forcing(d,s,dt)
 const b=new Maneuver(s,init(d))
 const p=[b.p],v=[b.v]
 for(let i=0;i<rates.length-1;i++){
  for(const f of rates[i])b.step(h,f)
  p.push(b.p);v.push(b.v)
 }
 return {p,v,residual:b.residual,loss:b.loss,work:b.work,energy:b.energy,initial:b.initial}
}
