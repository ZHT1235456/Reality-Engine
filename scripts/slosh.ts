import {mkdirSync,writeFileSync} from 'node:fs'
import source from '../data/liu-slosh.json' with {type:'json'}
import {capwave,waveCase} from '../src/experiments/capwave.ts'
import {parameters} from '../src/experiments/lab.ts'
import {WaveChannel,standingFrequency} from '../src/fluid/wave-channel.ts'
import {standingPeriod} from '../src/diagnostics/standing.ts'

const base=waveCase(parameters(capwave,{amplitude:1,harmonic:1,left:90,right:90,drag:0}))
const dt=1/60,time=10
const rows=[]
mkdirSync('.local',{recursive:true})
const control=process.argv.includes('--mirror')
for(const nx of [20,40,60,80])for(const amplitude of nx===40?[.0005,.001,.002]:[.001]){
 for(const sample of source.values){
  const p={...base,length:source.length_m,height:source.height_m,depth:sample.fill*source.height_m,nx,amplitude,advection:control?'youngs' as const:base.advection}
  const t0=performance.now(),w=new WaveChannel(p),s=w.flow,m=s.m
  let drift=0
  const pressure=[],mode=[]
  const probe=m.index(0,Math.floor(p.depth/(2*m.dx)),0)
  for(let i=0;i<=time*60;i++){
   if(i)w.step(dt)
   pressure.push(m.pressure[probe])
   mode.push(w.mode())
   drift=Math.max(drift,Math.abs(s.volume()/s.volume0-1))
  }
  const period=standingPeriod(dt,mode)
  if(!period.frequency)throw Error('Insufficient free oscillations')
  const theory=standingFrequency(p)
  const residual=period.frequency-sample.measured_Hz
  const r={p,sample,dt,time,theory,period,probe:m.center(probe),mode,pressure,drift,residual,ms:performance.now()-t0,
   steps:s.steps,inversion:w.maxInversion,peakCfl:s.transport.maxCfl,maxDiv:s.maxDivergence}
  console.log(nx,sample.fill,amplitude,period.frequency,theory,sample.measured_Hz,Math.round(r.ms))
  rows.push(r)
  writeFileSync(control?'.local/slosh-control-progress.json':'.local/slosh-progress.json',JSON.stringify(rows))
 }
}
const controls=rows.map(({pressure,mode,...metadata})=>{void pressure;void mode;return metadata})
writeFileSync(control?'reports/slosh-mirror.json':'reports/slosh.json',JSON.stringify({source,rows:control?controls:rows},null,2)+'\n')
