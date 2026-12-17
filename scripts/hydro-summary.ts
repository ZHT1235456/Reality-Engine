import {readFileSync,writeFileSync} from 'node:fs'
import type {Audited} from './maneuver-audit.ts'
import type {Campaign} from './maneuvers.ts'
import type {Voyage} from './shoal.ts'

function histories(){
 const audited=JSON.parse(readFileSync('reports/maneuver-audit.json','utf8')) as Audited[]
 const data=JSON.parse(readFileSync('reports/maneuvers.json','utf8')) as Campaign[]
 return audited.flatMap(a=>{
  const all=data.find(c=>c.key===a.key&&c.test)!
  return a.groups.map(({files})=>{
   const q=all.traces.find(x=>x.id===files[0])!
   const {seconds,id,hold,local,diag,free,freeDiag,windows,traces}=q
   const stride=Math.max(1,Math.ceil(traces!.length/640))
   const route=a.key==='yellow'?[]:traces!.filter((_,i)=>i%stride===0||i===traces!.length-1)
    .map(row=>[0,10,11,16,17,13,14].map(k=>+row[k].toFixed(4)))
   const velocity=windows!.map(row=>[row[0],...([10,4,7].flatMap(k=>[Math.hypot(row[1]-row[k],row[2]-row[k+1]),Math.abs(row[3]-row[k+2])]))].map(u=>+u.toFixed(5)))
   const score=(r:typeof hold)=>[r.uv.rmse,r.r.rmse,r.pos.n?r.pos.rmse:null]
   return {key:a.key,files,id,seconds,route,velocity,errors:[local,hold,diag,free,freeDiag].map(score),
    wins:q.beats,stride,dt:q.h,rmse:a.distinct.model.uv.rmse}
  })
 })
}
function synthetic(){
 const data=JSON.parse(readFileSync('reports/shoal.json','utf8')) as {runs:Voyage[]}
 return data.runs.map(q=>({
  id:q.set,label:q.label,reserveMM:q.reserve,duration:q.duration,params:q.p,exogenous:!!q.switches,
  stats:q.stats,min:q.min,impact:q.impact,mae:q.estimate.mae,
  samples:q.samples.map(a=>[0,1,2,3,4,7,8,9,10,12].map(k=>a[k]))
 }))
}
function reserve(){
 const {runs}=JSON.parse(readFileSync('reports/reserve.json','utf8')) as {runs:Voyage[]}
 return runs.map(r=>({
  label:r.label,set:r.set,p:r.p,signal:r.detected,trigger:r.switches?.[0][0],jn:r.stats.jn,impact:r.impact,min:r.min,extra:r.extra,side:r.side,
  points:r.samples.map(x=>[x[0],x[7]] as [number,number])
 }))
}
export type Guard=ReturnType<typeof reserve>[number]
export type History=ReturnType<typeof histories>[number]
export type Synthetic=ReturnType<typeof synthetic>[number]
if(import.meta.main){
 const records=histories()
 if(records.length!==13||records.some(x=>!x.velocity.length||x.key!=='yellow'&&!x.route.length))throw Error('Missing vessel trace')
 writeFileSync('reports/sailing.json',JSON.stringify({records,design:synthetic(),repeat:reserve()})+'\n')
}
