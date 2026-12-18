import {dot,add,sub} from '../math/linear.ts'
import {RayIndex} from '../tracing/ray.ts'
import {buildScene} from '../tracing/scene.ts'
import {capacity,openStudio} from './device.ts'
import {cameraRay,type Stage} from './stage.ts'
import {offshoreHit,type Offshore} from './exterior.ts'
import {counterWords,counters,resolve,type Progress,type Configuration,type Warning,type Request,type Response} from './frame.ts'

const send=(v:Response,transfer:Transferable[]=[])=>self.postMessage(v,{transfer})
let engine:Awaited<ReturnType<typeof openStudio>>|undefined
let index:RayIndex,offshore:Offshore|undefined
let config:Configuration|undefined
let running=false,stopped=false
let previous=0,preview=0,tile=32768,lastRead=0
let totals:number[]=[],live:Progress,traced=0
function decode(buffer:ArrayBuffer,count:number){
 const warnings:Warning[]=[],v=new Float32Array(buffer),u=new Uint32Array(buffer)
 const xyz=(i:number):[number,number,number]=>[v[i],v[i+1],v[i+2]]
 for(let i=0;i<Math.min(count,128)*20;i+=20){
  if(!v[i+4]&&!v[i+5]&&!v[i+6])break
  warnings.push({origin:xyz(i),iteration:u[i+3],dir:xyz(i+4),pixel:u[i+7],hit:xyz(i+8),medium:u[i+11],
   prior:Array.from(u.subarray(i+12,i+16)),current:Array.from(u.subarray(i+16,i+20))})
 }
 return warnings
}
function failure(e:unknown){
 stopped=true
 send({op:'error',message:e instanceof Error?e.message:String(e)})
 engine?.dispose()
}
async function start(s:Stage){
 const t0=performance.now()
 const scene=buildScene(s.placements,s.span,s.anchor)
 index=new RayIndex(scene);offshore=s.offshore
 const build=performance.now()-t0
 engine=await openStudio(s,scene)
 send({op:'ready',acceleration:scene.stats,build,adapter:engine.info,setup:engine.setup,clock:engine.timers,bytes:engine.bytes})
 await draw()
}
async function draw(){
 if(running||stopped||!engine)return
 running=true
 try{
  // Finish any in-flight sample before pausing. Exported statistics and
  // the last display must refer to exactly the same complete samples.
  while(config&&!stopped&&(!config.paused||live&&live.k>0&&live.generation===config.generation)){
   const {generation,quality:q,goal}=config
   if(!live||generation!==live.generation){
    engine.reset(q)
    tile=32768
    totals=new Array<number>(counterWords).fill(0)
    live={generation,k:0,n:0,bytes:engine.bytes,wallMs:0,gpuMs:0,timed:0,batches:0,maxTileMs:0,maxBatch:0,minBatch:capacity}
    lastRead=0;traced=0
   }
   if(live.n>=goal)break
   const t=performance.now(),N=q.width*q.height
   const count=Math.min(N-live.k,tile)
   const ms=await engine.next(q,live.n,live.k,count)
   live.batches++
   if(ms!==undefined){live.timed++;live.gpuMs+=ms}
   const spent=performance.now()-t
   live.maxTileMs=Math.max(spent,live.maxTileMs)
   live.maxBatch=Math.max(count,live.maxBatch)
   // The tail of a row block is shorter than the nominal tile and
   // should not drive growth. Keep enough independent long paths in
   // flight for the second dispatch to amortize fixed launch costs.
   if(count===tile||count===N){
    live.minBatch=Math.min(count,live.minBatch)
    const growth=Math.max(.25,Math.min(2,42/Math.max(1,ms??spent)))
    const floor=spent>420?2048:16384
    tile=Math.max(floor,Math.min(capacity,64*Math.round(tile*(.58+.42*growth)/64)))
   }
   live.k+=count;live.wallMs+=spent
   if(live.k===N){
    live.k=0;live.n++
    // Bound even a worst-case count of all-bounce hits to u32 per read.
    const maxUnread=Math.max(1,Math.min(16,Math.floor(0xffffffff/(N*q.segments))))
    if(generation===config.generation&&(live.n===config.goal||live.n<=4||(live.n&(live.n-1))===0||
      live.n-lastRead>=maxUnread||performance.now()-preview>350||config.paused)){
     const begin=performance.now()
     const {raw,stats:s,failures}=await engine.download()
     const warnings=decode(failures,s[13])
     let firstPath:Warning[]|undefined
     if(warnings.length&&traced<8){
      traced++
      const {iteration,pixel}=warnings[0]
      firstPath=decode(await engine.reproduce(q,iteration,pixel),Math.min(q.segments,128))
     }
     lastRead=live.n
     for(let i=0;i<s.length;i++)totals[i]=i===17?Math.max(totals[i],s[i]):totals[i]+s[i]
     const terminations=totals.slice(0,8).reduce((a,b)=>a+b,0)
     if(terminations!==live.n*N)throw Error('路径终态计数与像素不符。')
     if(totals[6]>0)throw Error('出现非有限或负的光强。')
     const {pixels,stats}=resolve(raw,live.n)
     live.wallMs+=performance.now()-begin
     send({op:'image',pixels,data:{...live,stats,counts:counters(totals),warnings,firstPath}},[pixels.buffer])
     previous=preview=performance.now()
    }
   }
   if(performance.now()-previous>140||config.paused){
    previous=performance.now()
    send({op:'live',data:live})
   }
  }
  if(config?.paused)send({op:'rest',generation:config.generation})
 }finally{running=false}
}

self.onmessage=({data:r}:MessageEvent<Request>)=>{
 if(stopped)return
 if(r.op==='create'){start(r.stage).catch(failure);return}
 if(r.op==='set'){
  config=r.data
  draw().catch(failure)
  return
 }
 if(config&&index&&r.generation===config.generation){
  const lens=config.quality.lens
  const ray=cameraRay(lens,r.u,r.v)
  ray.origin=add(ray.origin,index.scene.origin)
  const hit=index.hit(ray)
  const plane=offshore&&offshoreHit(offshore,ray,index.scene.span*5e-8,hit?.t)
  const target=plane??hit
  const depth=target?dot(sub(target.point,ray.origin),lens.forward):0
  send({op:'pick',generation:r.generation,depth,name:plane?.name??(hit?index.scene.names[hit.instance]:'')})
 }
}
