import {readFileSync} from 'node:fs'
import {errorStats} from '../tests/harness.ts'
import {band,Welch} from '../src/sensors/spectrum.ts'

type Pair=[number,number]
type Row={curve:string;pct:number;reference:number;observed:number;predicted:number;ratio:number}
const calc=(a:Row[],ref=false)=>{
 const y=a.map(t=>ref?t.reference:t.predicted),x=a.map(t=>t.observed)
 const avg=(f:(d:number,i:number)=>number)=>y.reduce((s,t,i)=>s+f(t-x[i],i),0)/y.length
 return {...errorStats(y,x),mape:avg((d,i)=>100*Math.abs(d/x[i])),bias:avg(d=>d)}
}
export function thrustTransfer(){
 const {curves}:{curves:Record<string,Pair[]>}=JSON.parse(readFileSync('data/thrust-9450.json','utf8'))
 const ref=curves['REF/healthy'].map(row=>row[1])
 const high=[1,2,3,4,5],calib=[2,4],rest=[1,3,5]
 const gain=(key:string,I:number[])=>I.reduce((s,i)=>s+ref[i]*curves[key][i][1],0)/I.reduce((s,i)=>s+ref[i]**2,0)
 const rows=(curve:string,ratio:number,I:number[]):Row[]=>I.map(i=>({curve,pct:curves[curve][i][0],reference:ref[i],observed:curves[curve][i][1],predicted:ref[i]*ratio,ratio}))
 const pilot:Row[]=[],held:Row[]=[],local:Row[]=[],settings=[]
 for(const name of ['post_prop','post_motor_prop']){
  const group='R1/'+name,ratio=gain(group,high)
  pilot.push(...rows(group,ratio,high))
  for(let k=2;k<=5;k++){
   const curve='R'+k+'/'+name,localGain=gain(curve,calib)
   const full=rows(curve,ratio,high),partial=rows(curve,localGain,rest)
   held.push(...full);local.push(...partial)
   settings.push({curve,ratio,localGain,held:calc(full),heldReference:calc(full,true),partial:calc(partial),partialReference:calc(partial,true)})
  }
 }
 return {settings,curves,summary:{pilot:calc(pilot),held:calc(held),sameReference:calc(held,true),sparse:calc(local),partialReference:calc(local,true)},pilot,held,local}
}
function doubles(path:string){
 const a=readFileSync('.local/albaraj/'+path+'.f64')
 return new Float64Array(a.buffer,a.byteOffset,a.byteLength/8)
}
type Capture={id:string;run:string;session:number;timestamp:string;quality:string;peakHz:number;bandVRMS:number}
export function compareWelch(){
 const {sampleRate,nfft,items}:{sampleRate:number;nfft:number;items:Capture[]}=JSON.parse(readFileSync('data/bench-welch.json','utf8'))
 const traces=doubles('vibration'),ref=doubles('scipy'),N=50000,m=nfft/2+1
 if(items.length*N!==traces.length||items.length*m!==ref.length)throw Error('Reference signal length mismatch')
 const plan=new Welch(sampleRate,nfft)
 let peakError=0,rmsError=0,psdError=0,power=0,worst=''
 const scores=items.map((item,i)=>{
  const x=traces.subarray(i*N,(i+1)*N)
  plan.reset().append(x.subarray(0,N/2)).append(x.subarray(N/2))
  const s=plan.read(),b=band(s,20,480)
  const bins=[]
  for(let j=0;j<m;j++){
   const dz=Math.abs(s.density[j]-ref[i*m+j])
   if(dz>psdError){worst=item.id;psdError=dz}
   power+=dz*dz
  }
  // 256 subbands for display. Preserve total squared voltage, including the Nyquist bin.
  for(let j=0;j<256;j++){
   const g=s.density.subarray(j*8,j===255?m:(j+1)*8)
   bins.push(+Math.sqrt(g.reduce((a,b)=>a+b,0)*b.df).toPrecision(5))
  }
  peakError=Math.max(peakError,Math.abs(item.peakHz-b.peak))
  rmsError=Math.max(rmsError,Math.abs(item.bandVRMS-b.rms))
  return {...item,measured:b,bins,windows:s.windows}
 })
 const groups=Array.from({length:5},(_,i)=>{
  const run='R'+(i+1),list=scores.filter(s=>s.run===run),hz=list.map(x=>x.measured.peak),rms=list.map(x=>x.measured.rms)
  return {run,n:list.length,flagged:list.filter(s=>s.quality!=='NONE').length,peak:[Math.min(...hz),Math.max(...hz)],rms:[Math.min(...rms),Math.max(...rms)]}
 })
 return {sampleRate,nfft,sourceSamples:traces.length,referenceBins:ref.length,scores,groups,psdError,psdRMSE:Math.sqrt(power/ref.length),rmsError,peakError,worst}
}
