import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs'
import {basename} from 'node:path'
import {Session} from '../src/recovery/session.ts'
import type {StationFrame} from '../src/recovery/run.ts'
import {parseRecovery,recoveryCSV} from '../src/recovery/archive.ts'
import {clockText} from '../src/recovery/spec.ts'

const input=process.argv[2],reference=process.argv[3]
if(reference&&!reference.toLowerCase().endsWith('.csv'))throw Error('参考曲线须为 CSV 文件')
if(!input)throw Error('npm run recovery:replay -- reports/recovery/storm.json')
if(statSync(input).size>1048576)throw Error('档案超过 1 MiB')
const source=readFileSync(input,'utf8'),obj=JSON.parse(source)
const file=parseRecovery(obj?.file?JSON.stringify(obj.file):source)
const channel=new Session(),rows:StationFrame[]=[]
let batch=channel.respond({kind:'init',archive:file})
while(true){
 if(batch.error)throw Error(batch.error)
 for(const f of batch.frames)rows.push(f.state)
 if(!batch.target)break
 batch=channel.respond({kind:'advance',steps:200},Infinity)
}
const s=rows.at(-1)!
if(rows.length!==file.tick+1||JSON.stringify(file.events)!==JSON.stringify(batch.archive.events))throw Error('复算丢帧或指令不一致')
const channels=['t','fore','well','acVolume','dcVolume','inVolume','wh','gridWh','soc','hot','proof','spilled'] as const
const errors=obj?.result?Object.fromEntries(channels.map(k=>[k,Math.abs(s[k]-obj.result[k])])):null
const report=rows.filter((v,i)=>i===rows.length-1||i%10===0||v.entries!==rows[i-1].entries)
const output=[...recoveryCSV(reference?report:rows)]
function compareCSV(file:string){
 const [head,...a]=readFileSync(file,'utf8').trim().split(/\r?\n/)
 const [computed,...b]=output.map(line=>line.trim())
 const keys=computed.split(',')
 const columns=head.split(',').map(k=>keys.indexOf(k))
 if(columns.some(i=>i<0)||columns[0]!==0||columns.length<2||a.length!==b.length)throw Error('参考曲线的列或行数不符')
 let maxError=0,differences=0,checks=0
 for(let i=0;i<a.length;i++){
  const v=a[i].split(','),u=b[i].split(',')
  if(v.length!==columns.length)throw Error('参考曲线格式错误 '+(i+2)+' 行')
  columns.forEach((col,k)=>{
   checks++
   if(v[k]===u[col])return
   if(!v[k]||!u[col]||!Number.isFinite(Number(v[k])+Number(u[col]))){differences++;return}
   const error=Math.abs(Number(v[k])-Number(u[col]))
   maxError=Math.max(maxError,error)
   if(error>1e-8)differences++
  })
 }
 return {records:a.length,columns:columns.length,checks,differences,maxError}
}
const history=reference?compareCSV(reference):undefined
const eventMatch=Array.isArray(obj?.logs)?JSON.stringify(obj.logs)===JSON.stringify(channel.sim.logs):undefined
const match=errors?eventMatch!==false&&!history?.differences&&s.phase===obj.result.phase&&s.isolated===obj.result.isolated&&s.route?.branch===obj.result.route?.branch&&Object.values(errors).every(n=>n<1e-8):null
const out='reports/runs/replay-'+basename(input,'.json')+'-'+Date.now()
mkdirSync('reports/runs',{recursive:true})
writeFileSync(out+'.csv',output.join(''))
if(history)console.log(history)
writeFileSync(out+'.json',JSON.stringify({file:batch.archive,result:s,logs:channel.sim.logs,match,errors,eventMatch,history},null,2)+'\n')
console.log(out,s.phase,clockText(s.t,true),match===null?'无参考终值':match?'参考终值一致':'参考终值不一致')
if(match===false||history?.differences||eventMatch===false)process.exitCode=1
