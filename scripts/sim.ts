import {mkdirSync,writeFileSync,readFileSync,openSync,closeSync} from 'node:fs'
import {sensorFiles} from '../src/sensors/export.ts'
import type {SensorBundle} from '../src/sensors/rig.ts'
import {join} from 'node:path'
import {catalog,getExperiment} from '../src/experiments/catalog.ts'
import {Lab,type Action,type Values,type Frame} from '../src/experiments/lab.ts'
import {csv,bodyCsv,jsonParts,vtk} from '../src/experiments/io.ts'

const [id='drop',...options]=process.argv.slice(2)
if(id==='list'){
 for(const d of catalog)console.log(d.id,d.name,d.hz+' Hz',Object.fromEntries(d.inputs.map(p=>[p.key,p.initial])))
 process.exit(0)
}
const args=Object.fromEntries(options.map(s=>s.split('=')))
const record=args.sensors??'last'
if(!['last','all','none'].includes(record))throw Error('sensors must be last, all or none')
const out=args.out??'reports/runs'
const n=Number(args.repeat??1)
if(!Number.isSafeInteger(n)||n<1||n>10000)throw Error('Invalid repeat')
mkdirSync(out,{recursive:true})
const jobs:{id:string;params?:Values;hz?:number;seconds?:number;actions?:Action[]}[]=id==='batch'?JSON.parse(readFileSync(args.file,'utf8')):id==='all'?catalog.map(d=>({id:d.id})):[{id,actions:args.actions?JSON.parse(readFileSync(args.actions,'utf8')):[],params:Object.fromEntries(Object.entries(args).filter(([k])=>!['out','seconds','hz','repeat','stride','actions','sensors'].includes(k)).map(([k,v])=>[k,Number(v)]))}]
for(let i=0;i<jobs.length;i++)for(let j=0;j<n;j++){
 const job=jobs[i],d=getExperiment(job.id),l=new Lab(d,job.params,job.hz??Number(args.hz??d.hz))
 const steps=Math.ceil((job.seconds??Number(args.seconds??d.duration))/l.dt),stride=Number(args.stride??1)
 if(!Number.isSafeInteger(steps)||steps<1||!Number.isSafeInteger(stride)||stride<1)throw Error('Invalid duration or stride')
 const arrivals:Pick<Frame,'sensors'|'tick'|'time'>[]=[],frames:Frame[]=[],actions=job.actions??[]
 if(!Array.isArray(actions)||actions.some((a,i)=>!Number.isSafeInteger(a.tick)||a.tick<0||a.tick>steps||i&&a.tick<actions[i-1].tick||typeof a.id!=='string'||!Number.isFinite(a.arg)))throw Error('Invalid actions for '+job.id)
 let jAction=0
 const seen:SensorBundle={},sensors=l.rig.sensors
 const base=join(out,d.id+(id==='batch'?'-'+i:'')+(n>1?'-'+j:''))
 const save=(name:string,text:string)=>writeFileSync(base+name,text)
 const start=performance.now()
 for(let t=0;t<=steps;t++){
  while(actions[jAction]?.tick===t){const a=actions[jAction++];l.apply(a)}
  const keep=t%stride===0||t===steps
  if(sensors&&record!=='none'){
   const incoming=sensors.read()
   if(incoming){
    if(!keep)arrivals.push({tick:t,time:l.w.time,sensors:incoming})
    if(incoming.echo)seen.echo=incoming.echo
    if(incoming.image)seen.image=incoming.image
    if(incoming.elevation)seen.elevation=incoming.elevation
    if(incoming.sweep)seen.sweep=incoming.sweep
    if(record==='all')sensorFiles(sensors.config,incoming,save)
   }
  }
  if(keep){
   const f=l.frame()
   if(record==='none')delete f.sensors
   frames.push(f)
  }
  if(t<steps)l.step()
 }
 const elapsed=performance.now()-start
 if(sensors&&record!=='none'){
  if(record==='last')sensorFiles(sensors.config,seen,save)
  save('-calibration.json',JSON.stringify(sensors.config,null,2)+'\n')
 }
 writeFileSync(base+'.csv',csv(frames));writeFileSync(base+'-bodies.csv',bodyCsv(frames));writeFileSync(base+'.vtk',vtk(frames.at(-1)!,l.rig.grid))
 const file=openSync(base+'.json','w')
 try{for(const text of jsonParts(l.recipe(),frames,l.rig.grid,sensors?.config,arrivals))writeFileSync(file,text)}
 finally{closeSync(file)}
 console.log(base,steps+' steps',frames.length+' frames',elapsed.toFixed(2)+' ms',l.read())
}
