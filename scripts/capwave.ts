import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {capwave,waveCase} from '../src/experiments/capwave.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {Lab,parameters} from '../src/experiments/lab.ts'
import {Meniscus,capillaryWater,type WetLoad} from '../src/fluid/meniscus.ts'
import {standingFrequency,WaveChannel,type WaveCase} from '../src/fluid/wave-channel.ts'
import {standingPeriod} from '../src/diagnostics/standing.ts'
import {sectionSources} from '../src/experiments/cross-section.ts'
import {probeColumn,sectionOfWater} from '../src/geometry/water-section.ts'

const baseline=waveCase(parameters(capwave,{left:90,right:90,drag:0,inviscid:1,amplitude:.02}))
function run(p:WaveCase,duration=.5,rate=480){
 const t=performance.now(),w=new WaveChannel(p),s=w.flow
 const e0=w.energy().total
 let low=Infinity,high=-Infinity,drift=0,maxDiv=0
 const mode=[]
 for(let i=0;i<=Math.round(rate*duration);i++){
  if(i)w.step(1/rate)
  const e=w.energy().total/e0
  low=Math.min(low,e);high=Math.max(high,e)
  drift=Math.max(drift,Math.abs(s.volume()/s.volume0-1))
  maxDiv=Math.max(maxDiv,s.maxDivergence)
  mode.push(w.mode())
 }
 const series=standingPeriod(1/rate,mode),computed=series.frequency
 if(!computed)throw Error('Too few crossings')
 const exact=standingFrequency(p),error=computed/exact-1
 const row={p,dt:1/rate,dx:w.dx,substep:w.limit(),rate,duration,stepCount:s.steps,series,mode,
  low,high,drift,maxDiv,inversion:w.maxInversion,end:w.energy().total/e0,exact,computed,error,ms:performance.now()-t}
 console.log('wave',p.nx,p.depth,p.mode,p.safety,Math.round(row.ms),error,drift)
 return row
}

function equilibrium(){
 const p:WetLoad={...capillaryWater(20),angles:[55,125,90,90]}
 const m=new Meniscus({L:.036,D:.0015,nx:720,nz:1})
 m.solve(p)
 return [18,27,36,54,72,108,144,288,576].map(nx=>{
  const cs={...baseline,nx,left:55,right:125,amplitude:0}
  const w=new WaveChannel(cs),s=w.flow,h=w.profile(3)
  const m0=s.volume()
  for(let j=0;j<16;j++)w.step(w.limit()*.8)
  const left=h[0]-cs.depth,right=h[h.length-1]-cs.depth
  const e=1e6*(left-m.y[0])
  const out={nx,left,right,ref:m.y[0],um:e,drift:s.volume()/m0-1,residualSpeed:s.maxSpeed,
    maxDivergence:s.maxDivergence}
  console.log('equilibrium',nx,e,s.maxSpeed)
  return out
 })
}

function scenes(){
 return conditions.capwave.map(([name,params])=>{
  const t=performance.now()
  const l=new Lab(capwave,params)
  const dt=l.dt,first=l.read()
  let low=Infinity,high=-Infinity,maxColumn=0,peak=0,open=0,maxVolume=0,maxDiff=0,maxWall=0,drift=0,diss=0
  let minAngle=Infinity,maxAngle=0
  for(let i=0;i<=192;i++){
   if(i)l.step()
   const {values:v,field}=l.frame()
   low=Math.min(low,v.bottom);high=Math.max(high,v.crest)
   peak=Math.max(peak,v.speed)
   maxColumn=Math.max(maxColumn,v.columnError)
   drift=Math.max(drift,Math.abs(v.drift))
   assert.ok(v.lineLoss>=diss)
   diss=v.lineLoss
   minAngle=Math.min(minAngle,v.actualLeft,v.actualRight)
   maxAngle=Math.max(maxAngle,v.actualLeft,v.actualRight)
   const sections=sectionSources({display:l.rig.grid!.liquid!,sample:field!,recipe:l.recipe()}).map(a=>{
    maxVolume=Math.max(maxVolume,Math.abs(1e6*a.volume-v.volume)*1000)
    return sectionOfWater(a,.006)
   })
   for(let j=0;j<=360;j++){
    const x=sections[0].width*j/360
    const heights=sections.map(b=>{
     const r=probeColumn(b,x)
     if(!r.closed||r.crest===null||r.gap!==0)open++
     return r.crest??NaN
    })
    const d=1e6*Math.abs(heights[0]-heights[1])
    if(j===0||j===360)maxWall=Math.max(maxWall,d)
    maxDiff=Math.max(maxDiff,d)
   }
  }
  const end=l.read(),recipe=l.recipe()
  console.log('preset',name,maxDiff,maxWall,maxVolume,open)
  return {name,recipe,dt,first,end,low,high,peak,maxColumn,drift,maxVolume,maxDiff,maxWall,minAngle,maxAngle,open,ms:performance.now()-t}
 })
}
mkdirSync('.local',{recursive:true})
const dst='reports/capwave'
const statics=equilibrium()
writeFileSync('.local/wave-static.json',JSON.stringify(statics))
const runs=scenes()
writeFileSync('.local/wave-scenes.json',JSON.stringify(runs))
const temporal=[.78,.48,.24,.12,.06].map(safety=>run({...baseline,safety},.5,240))
const modes=[1,2,3,4].map(mode=>run({...baseline,mode},.8,480))
const batch=[18,27,36,54,72,108].flatMap(nx=>[.01,.01047].map(depth=>run({...baseline,nx,depth})))
export type WaveArchive={baseline:WaveCase;batch:typeof batch;temporal:typeof temporal;modes:typeof modes;statics:typeof statics;runs:typeof runs}
writeFileSync(dst+'.json',JSON.stringify({node:process.version,baseline,batch,temporal,modes,statics,runs},null,2)+'\n')
await import('./wave-report.ts')
