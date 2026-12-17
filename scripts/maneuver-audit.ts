import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {Random} from '../src/sensors/sample.ts'
import {sub,norm} from '../src/math/linear.ts'
import {type Series,type Track,frames,readTracks,series,simulate} from './maneuver-data.ts'
import {study,type Campaign} from './maneuvers.ts'

function fingerprint(d:Track){
 const keys=[d.t,d.x,d.y,d.yaw,d.u,d.v,d.r,d.fx,d.fy,d.tn,d.left,d.right].filter(Boolean)
 const f=createHash('sha256')
 const buf=Buffer.alloc(d.t.length*8)
 for(const col of keys){
  for(let j=0;j<col.length;j++)buf.writeDoubleLE(col[j],8*j)
  f.update(buf)
 }
 return f.digest('hex')
}
function overlaps(train:Track[],test:Track[]){
 // Exact matches of 10 consecutive tuples independent of timestamps.
 const table=new Map<string,string>()
 for(const a of train)walk(a,true)
 return test.map(d=>({id:d.name,matches:walk(d,false)}))
 function walk(d:Track,add:boolean){
  const {loads,velocity}=frames(d)
  const encoded=velocity.map((v,i)=>JSON.stringify([v,loads[i]]))
  let n=0
  for(let i=0;i+10<=encoded.length;i++){
   const k=createHash('sha256').update(encoded.slice(i,i+10).join()).digest('hex')
   if(add)table.set(k,d.name)
   else if(table.has(k))n++
  }
  return n
 }
}
type Score={n:number;u:number;r:number;altU:number;altR:number}
function bootstrapPool(s:Campaign){
 const rows:Score[]=[]
 for(const v of s.traces){
  if(s.key==='yellow'){
   // No independent runs, so group consecutive 40 s forecasting blocks.
   const windows=v.windows!
   for(let i=0;i<windows.length;i+=40){
    const group=windows.slice(i,i+40)
    const a={n:group.length,u:0,altU:0,r:0,altR:0}
    for(const row of group){
     const e=(k:number)=>Math.hypot(row[k]-row[1],row[k+1]-row[2])**2
     a.u+=e(10);a.altU+=e(4)
     a.r+=(row[12]-row[3])**2;a.altR+=(row[6]-row[3])**2
    }
    rows.push(a)
   }
  }else{
   const n=v.local.uv.n
   rows.push({n,u:n*v.local.uv.rmse**2,r:n*v.local.r.rmse**2,altU:n*v.hold.uv.rmse**2,altR:n*v.hold.r.rmse**2})
  }
 }
 const rng=new Random(971173),n=rows.length
 const estimates=Array.from({length:4000},()=>{
  const s={n:0,u:0,r:0,altU:0,altR:0}
  for(let j=0;j<n;j++){
   const m=rows[Math.floor(rng.uniform()*n)]
   for(const k of ['n','u','r','altU','altR'] as const)s[k]+=m[k]
  }
  return [Math.sqrt(s.u/s.n),Math.sqrt(s.r/s.n),Math.sqrt(s.u/s.n)-Math.sqrt(s.altU/s.n),Math.sqrt(s.r/s.n)-Math.sqrt(s.altR/s.n)]
 })
 const intervals=[0,1,2,3].map(j=>{
  const a=estimates.map(e=>e[j]).sort((a,b)=>a-b)
  return [a[99],a[1999],a[3899]]
 })
 return {groups:n,uv:intervals[0],r:intervals[1],duv:intervals[2],dr:intervals[3]}
}
function analyze(key:Series){
 const train=readTracks(key),test=readTracks(key,true)
 const groups=new Map<string,Track[]>()
 const compare=(x:Track,y:Track)=>Number(x.name.replace(/\D/g,''))-Number(y.name.replace(/\D/g,''))
 for(const d of test.sort(compare)){
  const k=fingerprint(d)
  if(!groups.has(k))groups.set(k,[])
  groups.get(k)!.push(d)
 }
 const distinct=Array.from(groups.values(),k=>k[0])
 const fitted=JSON.parse(readFileSync('data/maneuver/'+key+'.json','utf8')).full.model
 const step=distinct.map(d=>{
  const row=frames(d)
  const a=simulate(fitted,row,.025),b=simulate(fitted,row,.00625)
  const distance=b.v.map((q,i)=>norm(sub(q,a.v[i])))
  return {id:d.name,maxDifference:Math.max(...distance),rmse:Math.sqrt(distance.reduce((s,x)=>s+x*x,0)/distance.length),
   first:a.v[0],end:a.v.at(-1)}
 })
 const g=study(key,true,distinct)
 const result={...g,traces:g.traces.map(({traces,windows,...x})=>x)}
 return {key,groups:[...groups.entries()].map(([digest,members])=>({digest,files:members.map(t=>t.name)})),
  nTrain:new Set(train.map(fingerprint)).size,trainingOverlap:overlaps(train,distinct),step,
  interval:bootstrapPool(g),distinct:result}
}
export type Audited=ReturnType<typeof analyze>
if(import.meta.main){
 const records=series.map(analyze)
 for(const {key,interval,distinct:d} of records){
  console.log(key,'distinct',d.runs,d.samples,d.model.u.n,'beats',d.good,'uv r pos',
   ...[d.hold,d.diag,d.model,d.free].map(g=>[g.uv.rmse,g.r.rmse,g.pos.rmse]))
  console.log(interval)
 }
 writeFileSync('reports/maneuver-audit.json',JSON.stringify(records)+'\n')
}
