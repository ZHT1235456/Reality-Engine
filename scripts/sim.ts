import {mkdirSync,writeFileSync,readFileSync,openAsBlob} from 'node:fs'
import {projectFrom,save as saveParts,saveGeometry,type ModelArgs} from './models.ts'
import {readRecipe} from '../src/exchange/transfer.ts'
import {sensorFiles} from '../src/sensors/export.ts'
import type {SensorBundle} from '../src/sensors/rig.ts'
import {join} from 'node:path'
import {catalog,getExperiment} from '../src/experiments/catalog.ts'
import {fieldTrials,entryParameters} from '../src/experiments/trials.ts'
import {Lab,type Action,type Values,type Frame,type Recipe} from '../src/experiments/lab.ts'
import {particleVtk} from '../src/vehicle/saltation-io.ts'
import {sandVtk} from '../src/environment/sand-io.ts'
import {washVtk} from '../src/hydro/wash.ts'
import {type ContactFrame,contactRows,csv,bodyRows,jsonParts,vtk} from '../src/experiments/io.ts'

const [id='drop',...options]=process.argv.slice(2)
if(id==='list'){
 for(const d of catalog)console.log(d.id,d.name,d.hz+' Hz',Object.fromEntries(d.inputs.map(p=>[p.key,p.initial])))
 process.exit(0)
}
const args=Object.fromEntries(options.map(s=>{const i=s.indexOf('=')
 if(i<1)throw Error('Expected key=value, got '+s)
 return [s.slice(0,i),s.slice(i+1)]
}))
const record=args.sensors??'last'
if(!['last','all','none'].includes(record))throw Error('sensors must be last, all or none')
const out=args.out??'reports/runs'
const n=Number(args.repeat??1)
if(!Number.isSafeInteger(n)||n<1||n>10000)throw Error('Invalid repeat')
mkdirSync(out,{recursive:true})
type Job=ModelArgs&{id:string;params?:Values;hz?:number;seconds?:number;actions?:Action[];geometry?:string;body?:string;archive?:Recipe}
const commands=['file','out','seconds','hz','repeat','stride','actions','sensors','model','assets','unit','up','deflection','geometry','body','field']
const params=Object.fromEntries(Object.entries(args).filter(([k])=>!commands.includes(k)).map(([k,v])=>[k,Number(v)]))
async function plan():Promise<Job[]>{
 if(args.field!==undefined&&!(args.field==='1'&&Object.hasOwn(fieldTrials,id)))throw Error('field=1 requires a platform with an outdoor trial')
 if(id==='field'){
  if(Object.keys(params).length||args.model||args.actions)throw Error('For input overrides run a single platform with field=1')
  return Object.keys(fieldTrials).map(id=>({id,params:entryParameters(id)}))
 }
 if(id==='batch')return JSON.parse(readFileSync(args.file,'utf8'))
 if(id==='all')return catalog.map(d=>({id:d.id}))
 if(id==='replay'){
  const record=JSON.parse(await readRecipe(await openAsBlob(args.file)))
  const r:Recipe=record.recipe??record
  if(r.version!==1||!Number.isSafeInteger(r.tick)||r.tick<0||r.tick>2e6||!Array.isArray(r.actions))throw Error('Invalid replay recipe')
  if(Object.keys(params).length||args.model||args.actions||args.hz||args.seconds)throw Error('Replay uses the archived inputs, step count and clock')
  return [{id:r.scene,archive:r,params:r.values,actions:r.actions,hz:r.hz}]
 }
 return [{id,params:args.field?{...entryParameters(id),...params}:params,model:args.model,assets:args.assets?.split(','),unit:args.unit,up:args.up,
  deflection:args.deflection?Number(args.deflection):undefined,actions:args.actions?JSON.parse(readFileSync(args.actions,'utf8')):[]}]
}
const jobs=await plan()
for(let i=0;i<jobs.length;i++)for(let j=0;j<n;j++){
 const job=jobs[i],project=job.archive?.project??await projectFrom(job)
 const d=getExperiment(job.id,project),l=new Lab(d,job.params,job.hz??Number(args.hz??d.hz))
 const steps=job.archive?.tick??Math.ceil((job.seconds??Number(args.seconds??d.duration))/l.dt),stride=Number(args.stride??1)
 if(!Number.isSafeInteger(steps)||steps<0||!Number.isSafeInteger(stride)||stride<1)throw Error('Invalid duration or stride')
 const contacts:ContactFrame[]=[],intermediate:ContactFrame[]=[]
 const arrivals:Pick<Frame,'sensors'|'tick'|'time'>[]=[],frames:Frame[]=[],actions=job.actions??[]
 if(!Array.isArray(actions)||actions.some((a,i)=>!Number.isSafeInteger(a.tick)||a.tick<0||a.tick>steps||i&&a.tick<actions[i-1].tick||typeof a.id!=='string'||!Number.isFinite(a.arg)))throw Error('Invalid actions for '+job.id)
 let jAction=0
 const seen:SensorBundle={},sensors=l.rig.sensors
 const base=join(out,d.id+(id==='field'||args.field?'-field':'')+(id==='batch'?'-'+i:'')+(n>1?'-'+j:''))
 const save=(name:string,text:string)=>writeFileSync(base+name,text)
 const start=performance.now()
 for(let t=0;t<=steps;t++){
  while(actions[jAction]?.tick===t){const a=actions[jAction++];l.apply(a)}
  const ended=!!l.rig.mission?.ended,keep=t%stride===0||t===steps||ended
  if(l.w.events.length){
   const row={tick:t,time:l.w.time,events:l.w.events}
   contacts.push(row)
   if(!keep)intermediate.push(row)
  }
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
  if(ended){
   if(job.archive&&t!==steps)throw Error('Archive extends beyond the end of the mission')
   break
  }
  if(t<steps)l.step()
 }
 const elapsed=performance.now()-start
 if(sensors&&record!=='none'){
  if(record==='last')sensorFiles(sensors.config,seen,save)
  save('-calibration.json',JSON.stringify(sensors.config,null,2)+'\n')
 }
 const end=frames.at(-1)!
 if(end.grains?.length)saveParts(base+'-grains.vtk',particleVtk(end.grains,end.time))
 if(end.tracks)saveParts(base+'-ruts.vtk',sandVtk(l.rig.terrain!,end.tracks,end.time))
 if(end.wash)saveParts(base+'-wash.vtk',washVtk(end.wash,end.bodies.ship.p,l.rig.ocean!.spec,end.time))
 saveParts(base+'.csv',csv(frames));saveParts(base+'-bodies.csv',bodyRows(frames));saveParts(base+'.vtk',vtk(frames.at(-1)!,l.rig.grid))
 if(contacts.length)saveParts(base+'-contacts.csv',contactRows(contacts))
 saveParts(base+'.json',jsonParts(l.recipe(),frames,l.rig.grid,sensors?.config,arrivals,intermediate))
 saveGeometry(base,l,frames.at(-1)!,job.geometry??args.geometry,job.body??args.body)
 console.log(base,l.w.tick+' steps',frames.length+' frames',elapsed.toFixed(2)+' ms',l.read())
}
