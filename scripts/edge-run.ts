import {mkdirSync,writeFileSync} from 'node:fs'
import {Lab} from '../src/experiments/lab.ts'
import {quadruped,humanoid} from '../src/experiments/legged.ts'
import {buildDog} from '../src/models/dog.ts'
import {buildHuman} from '../src/models/human.ts'
import {sub,rotate} from '../src/math/linear.ts'
import {conditions} from '../src/experiments/conditions.ts'

const dir='reports/edge'
mkdirSync(dir,{recursive:true})
const fixed=(x:number)=>+x.toFixed(6)
const columns=['time','x','y','comX','comY','comV','fy0','fy1','fx0','fx1','tilt','peakTilt','support','load','edgeRange','brakeRange','endDistance','observedEdge','ledgeStop','scanAge','scanLost','rangeHold','power','fall']
export function edgeRun(human:boolean,protect:boolean){
 const def=human?humanoid:quadruped
 const key=def.id+'-'+(protect?'on':'off')
 const condition=conditions[def.id].find(([name])=>name==='外场 · 临边'+(protect?'停步':'无保护'))!
 const l=new Lab(def,condition[1])
 const model=(human?buildHuman:buildDog)(l.p.payload,l.p.shaft,true,true,l.p.eyeTrim)
 const links=model.tree.links
 const rows=[columns.join(',')]
 const history=[]
 const n=Math.round(def.duration/l.dt)
 let maxX=-Infinity,minMargin=Infinity,first=-1,maxTravel=0,edgeHit=-1
 let lastScan=-1,reads=0,err=0,err2=0,maximum=0
 for(let i=0;i<=n;i++){
  if(i)l.step()
  const z=l.read(),time=l.w.time
  if(!Object.values(z).every(Number.isFinite))throw Error('Non-finite sample '+key+' / '+i)
  const x=z.x
  maxX=Math.max(maxX,x)
  minMargin=Math.min(minMargin,z.endDistance)
  if(first<0&&z.observedEdge)first=time
  if(edgeHit<0&&z.endDistance<0)edgeHit=time
  if(z.ledgeStop)maxTravel=Math.max(maxTravel,x-z.stopX)
  // Avoid counting the held reading more than once. Compare at receipt
  // to base distance, since estimated range uses the tracked base frame.
  if(z.observedEdge&&z.scanCount!==lastScan&&z.edgeRange>=0&&z.fall<0){
   const e=Math.abs(z.edgeRange-(l.p.edgeAt-x))
   err+=e;err2+=e*e;maximum=Math.max(maximum,e);lastScan=z.scanCount;reads++
  }
  rows.push(columns.map(k=>fixed(k==='time'?time:z[k])).join(','))
  if(i%8!==0)continue
  const f=l.frame()
  const joints=links.map((a,j)=>{
   const b=f.bodies[j?'link'+j:'base']
   const o=sub(b.p,rotate(b.q,a.center))
   return [fixed(o[0]),fixed(o[1])]
  })
  const feet=model.legs.map((_,i)=>[fixed(z['fx'+i]),fixed(z['fy'+i])])
  const e=f.extra
  const beams=Array.from({length:e.fanPoints??0},(_,j)=>[fixed(e['echo'+j+'X']),fixed(e['echo'+j+'Y'])])
  history.push({t:fixed(time),x:fixed(x),y:fixed(z.y),cx:fixed(z.comX),cy:fixed(z.comY),v:fixed(z.comV),
   tilt:fixed(z.tilt),load:fixed(z.load),feet,joints,beams,origin:[fixed(e.fanX),fixed(e.fanY)],
   range:fixed(z.edgeRange),brake:fixed(z.brakeRange),margin:fixed(z.endDistance),
   stop:z.ledgeStop,fall:z.fall,seen:z.observedEdge,n:z.support,wait:z.rangeHold})
 }
 const end=l.read(),deck=l.rig.terrain!.deck!
 const summary={machine:def.id,protect,edge:deck.end,depth:-deck.pit,firstSeen_s:first,trigger_s:end.stopTime,atTrigger_m:end.stopX,
  furthestBase_m:maxX,finalBase_m:end.x,afterStop_m:maxTravel,smallestComMargin_m:minMargin,finalComMargin_m:end.endDistance,
  comCrossing_s:edgeHit,fall_s:end.fall,maxTilt_deg:end.peakTilt,finalSpeed_m_s:end.comV,energy_J:end.bus,
  scans:end.scanCount,lost:end.scanLost,rangeCount:reads,rangeAbsoluteSum_m:err,rangeSquaredSum_m2:err2,maxAbsolute_m:maximum}
 writeFileSync(dir+'/'+key+'.csv',rows.join('\n')+'\n')
 writeFileSync(dir+'/'+key+'.json',JSON.stringify({schema:'reality-engine/1',units:'SI',recipe:l.recipe()},null,2)+'\n')
 const out={summary,links:links.map(a=>a.parent),knees:model.legs.map(a=>a.knee),history}
 writeFileSync(dir+'/'+key+'.trace.json',JSON.stringify(out)+'\n')
 console.log(key,JSON.stringify(summary))
 return out
}
for(const human of [false,true])for(const protect of [true,false])edgeRun(human,protect)
