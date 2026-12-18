import {band,Welch,type Spectrum} from './spectrum.ts'
import type {Frame,Channel} from '../experiments/lab.ts'

export type Trace=Pick<Frame,'time'|'tick'|'values'>
/** Mask undefined measurements. Zero may be a valid, observed value. */
export function sample(signal:Channel,f:Trace){
 const k=signal.key,v=f.values[k]
 if(f.values.mapAge!==undefined){
  if((k==='mapAge'&&v<0)||(k==='validAge'&&v<0))return NaN
  if(!f.values.mapN&&['mapMAE','mapRMSE','mapPeak','mapIn2','mapBias'].includes(k))return NaN
  if(f.values.mapAge<0&&['planError','forecast','known'].includes(k))return NaN
  if(!f.values.placement&&['odoError','odoDrift','speedError'].includes(k))return NaN
  if((!f.values.odometry&&(k==='loadedPads'||k==='odoScatter'))||(k==='odoScatter'&&f.values.loadedPads<2))return NaN
 }
 if((k==='zmpX'||k==='zmpZ')&&!f.values.zmpValid)return NaN
 if(f.values.samples!==undefined&&['spectrum','rms','centroid'].includes(k)&&v<0)return NaN
 if(k==='measured'&&f.values.samples===0)return NaN
 if(k==='incidence'&&v===-181)return NaN
 if((k==='first'||k==='toi'||k==='fall')&&v<0)return NaN
 if(v===-1&&['stopGap','trueGap','laserAge','imageAge','gpsAge','gpsError','ageAtDetection','gnssAge','uwbAge','imuAge'].includes(k))return NaN
 return v
}
export type Capture={key:string;unit:string;lo:number;hi:number;time0:number;time1:number;stats:ReturnType<typeof band>;raw:Spectrum;clips:number}
/** Rebuild the instrument spectrum at this historical tick, with no
 * future data. For ordinary channels use the latest 2 complete lengths of
 * regularly spaced output, including held samples if present in output. */
export function spectrumAt(frames:Trace[],end:number,signal:Channel,truth=false):Capture|undefined{
 if(end<1||end>=frames.length)return
 const last=frames[end],v=last.values
 const adc=v.samples!==undefined&&signal.key==='measured'
 const upto=adc?v.samples-v.samples%128:Infinity
 const target=2048
 if(adc&&upto<target)return
 const samples:number[]=[],timestamps:number[]=[]
 let clips=0,previous=0
 for(let i=end;i>=0&&samples.length<target;i--){
  const f=frames[i]
  if(adc&&(!f.values.sample||f.values.samples>upto))continue
  let x=sample(signal,f),t=f.time
  if(adc){
   t-=f.values.signalAge
   if(!samples.length)clips=f.values.clips
   previous=frames[i-1]?.values.clips??0
   if(truth){
    const idx=Math.round(t*last.tick/last.time)
    if(!frames[idx]||Math.abs(frames[idx].time-t)>1e-8)return
    x=frames[idx].values.signal
   }
  }
  if(!Number.isFinite(x))break
  samples.push(x);timestamps.push(t)
 }
 if(samples.length<(adc?target:128))return
 const width=2**Math.floor(Math.log2(samples.length/2)),n=2*width
 const time0=timestamps[n-1],time1=timestamps[0]
 const hz=adc?1000:Math.round((n-1)/(time1-time0))
 if(!(hz>0&&Number.isFinite(hz)))return
 for(let i=0;i<n;i++)if(Math.abs(timestamps[i]-time1+i/hz)>1e-7)return
 samples.length=n
 const raw=new Welch(hz,width).append(samples.reverse()).read()
 const lo=adc?20:hz/width,hi=adc?480:hz/2
 return {key:truth?'signal':signal.key,unit:signal.unit,lo,hi,time0,time1,raw,stats:band(raw,lo,hi),clips:truth?0:clips-previous}
}
export function spectrumCSV(groups:{name:string;data:Capture}[]){
 const lines=['group,signal,signal_unit,start_s,end_s,sample_Hz,window,segments,lower_Hz,upper_Hz,clips,Hz,PSD_signal_unit_squared_per_Hz']
 for(const {name,data:d} of groups){
  const {raw:s}=d
  const spec=[name,d.key,d.unit,d.time0,d.time1,s.hz,s.length,s.windows,d.lo,d.hi,d.clips]
  s.density.forEach((x,i)=>lines.push([...spec,i*d.stats.df,x].join(',')))
 }
 return lines.join('\r\n')+'\r\n'
}

/** Preserve local extrema in each display column, in chronological order.
 * Discontinuities remain open across missing samples. */
export function traceIndices(start:number,end:number,width:number,value:(i:number)=>number){
 const out:number[]=[]
 if(!(end>=start&&width>0))return out
 if(end-start<width*3){
  for(let i=start;i<=end;i++)out.push(i)
  return out
 }
 const span=(end+1-start)/Math.floor(width)
 for(let j=0;j<Math.floor(width);j++){
  const left=start+Math.floor(j*span),right=j+1===Math.floor(width)?end+1:start+Math.floor((j+1)*span)
  let a=left
  while(a<right){
   if(!Number.isFinite(value(a))){
    out.push(a++)
    while(a<right&&!Number.isFinite(value(a)))a++
    continue
   }
   let lo=a,hi=a,b=a+1
   for(;b<right;b++){
    const x=value(b)
    if(!Number.isFinite(x))break
    if(x<value(lo))lo=b
    if(x>value(hi))hi=b
   }
   out.push(a)
   if(lo!==a&&lo<hi)out.push(lo)
   if(hi!==a)out.push(hi)
   if(lo!==a&&lo>hi)out.push(lo)
   if(out.at(-1)!==b-1)out.push(b-1)
   a=b
  }
 }
 return out
}
