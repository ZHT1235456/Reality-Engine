import {buildScene} from '../tracing/scene.ts'
import {openStudio,program} from './device.ts'
import {counters,resolve} from './frame.ts'
import {standards,compare,type PhotonCheck,type Comparison,type Standard} from './standards.ts'

export type Notice={op:'measure';label:string;total:number}|{op:'result';result:Comparison}|
 {op:'done';data:PhotonCheck}|{op:'error';message:string}

const post=(m:Notice)=>self.postMessage(m)
async function run(s:Standard){
 const a=s.stage,t=performance.now()
 const scene=buildScene(a.placements,a.span,a.anchor)
 const engine=await openStudio(a,scene)
 try{
  engine.reset(s.q)
  const begin=performance.now()
  let gpu=0,measured=0
  for(let n=0;n<s.n;n++){
   const ms=await engine.next(s.q,n,0,s.q.width*s.q.height)
   if(ms!==undefined){gpu+=ms;measured++}
  }
  const {raw,stats:totals}=await engine.download()
  const {stats}=resolve(raw,s.n)
  return compare(s,{id:s.id,n:s.n,quality:s.q,stats,counts:counters(totals),
   ms:performance.now()-begin,setup:begin-t,gpuMs:measured===s.n?gpu:undefined,adapter:engine.info})
 }finally{engine.dispose()}
}
async function all(){
 const t=performance.now(),results:Comparison[]=[]
 const fixtures=standards()
 for(const f of fixtures){
  post({op:'measure',label:f.name,total:fixtures.length})
  const result=await run(f)
  post({op:'result',result})
  results.push(result)
 }
 const sha=crypto.subtle?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(program.replaceAll('\r\n','\n')))),x=>x.toString(16).padStart(2,'0')).join(''):undefined
 post({op:'done',data:{schema:'re.studio.1',elapsed:performance.now()-t,sha,results}})
}
all().catch(e=>post({op:'error',message:e instanceof Error?e.message:String(e)}))
