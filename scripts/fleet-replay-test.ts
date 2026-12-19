import {cpus} from 'node:os'
import {strict as assert} from 'node:assert'
import {isDeepStrictEqual as equal} from 'node:util'
import {writeFileSync} from 'node:fs'
import {SimulationStream,type Request} from '../src/experiments/stream.ts'
import {Lab,type Frame} from '../src/experiments/lab.ts'
import {fleet} from '../src/experiments/fleet.ts'
import {restoreFleet} from '../src/hydro/fleet-record.ts'

const full=process.argv.includes('--long')
const stream=new SimulationStream()
const frames:Frame[]=[]
let epoch=1,work=0,intervals=0,coasts=0,bytes=0
const init=new Lab(fleet,{},60).recipe()
function execute(r:Request){
 const message=stream.execute(r)!
 const reply=structuredClone(message.result,{transfer:message.transfer})
 assert.equal(reply.error,undefined)
 if(reply.init)frames.length=0
 work+=reply.ms
 for(const f of reply.frames){
  intervals+=f.stern?.length??0
  coasts+=f.surf?.length?1:0
  for(const a of f.surf??[])bytes+=a.cells.byteLength+a.drops.byteLength
  for(const a of f.stern??[])bytes+=a.byteLength
  restoreFleet(frames.at(-1),f)
  if(reply.replace)frames.pop()
  frames.push(f)
 }
 return reply.recipe!
}
function memory(){
 global.gc?.()
 const {heapUsed,arrayBuffers,external,rss}=process.memoryUsage()
 return {heapUsed,arrayBuffers,external,rss}
}
execute({op:'init',epoch,recipe:init})
const first=memory()
const limit=60*(full?160:8)
let recipe=init
const cpuStart=process.cpuUsage(),start=performance.now()
for(let j=0;j<limit;){
 if(!full&&j===120)execute({op:'act',id:'gust',arg:1,epoch})
 const n=Math.min(j<12?1:j<120?6:full?30:5,limit-j)
 recipe=execute({op:'advance',n,epoch})
 j+=n
 if(full&&j%1200===0)console.log({j,seconds:(performance.now()-start)/1000,bytes})
}
assert.equal(intervals,Math.floor(limit/6))
assert.equal(coasts,limit/2)
assert.equal(frames.length,limit+1)
for(let i=1;i<=limit;i++){
 const f=frames[i]
 assert.equal(f.stern!.length,Math.min(50,Math.floor(i/6)))
 if(i%6)assert.equal(frames[i-1].stern,f.stern)
 if(i%2)assert.equal(frames[i-1].surf,f.surf)
 assert.ok(Math.abs(f.time-i/60)<1e-8)
}
const elapsed=(performance.now()-start)/1000,last=memory()
const cpu=process.cpuUsage(cpuStart)
const report={cpu:cpus()[0].model,node:process.version,platform:process.platform,arch:process.arch,
 userSeconds:cpu.user/1e6,kernelSeconds:cpu.system/1e6,duration:limit/60,hz:60,frames:frames.length,work,elapsed,rtf:limit/(60*elapsed),intervals,coasts,bytes,first,last,
 retainedMiB:(last.heapUsed-first.heapUsed+last.arrayBuffers-first.arrayBuffers)/2**20}
console.log(report)
if(!full){
 const copy=frames.slice()
 execute({op:'init',epoch:++epoch,recipe})
 for(let i=0;i<frames.length;i++)assert.ok(equal(frames[i],copy[i]),'restore '+i+' differs on '+Object.keys(frames[i]).filter(k=>!equal(frames[i][k as keyof Frame],copy[i]?.[k as keyof Frame])))
 const slow=new Lab(fleet,{},30)
 for(let i=0;i<limit/2;i++){
  if(i===60)slow.act('gust',1)
  slow.step()
  if(i%3===0||i+1===limit/2){
   const a=slow.frame(),b=frames[2*(i+1)]
   assert.ok(equal(a.stern,b.stern),'30Hz stern at '+(i+1))
   assert.ok(equal(a.surf,b.surf),'30Hz surf at '+(i+1))
   assert.ok(equal(a.bodies,b.bodies),'30Hz bodies at '+(i+1))
  }
 }
 console.log('Replay, action replacement and 30/60 Hz snapshots match.')
}else writeFileSync('reports/fleet-memory.json',JSON.stringify(report,null,2)+'\n')
