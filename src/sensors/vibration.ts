import {Sampled} from './sample.ts'
import {clamp} from '../math/linear.ts'
import {band,Welch} from './spectrum.ts'

/** Bilinear transform of a low-pass section with prewarped corner. */
class LowPass {
 b:number;a1:number;a2:number
 x=0;xx=0;y=0;yy=0
 constructor(fs:number,cut:number,q:number){
  const k=Math.tan(Math.PI*cut/fs),a0=1+k/q+k*k
  this.b=k*k/a0;this.a1=2*(k*k-1)/a0;this.a2=(1-k/q+k*k)/a0
 }
 next(x:number){
  const y=this.b*(x+2*this.x+this.xx)-this.a1*this.y-this.a2*this.yy
  this.xx=this.x;this.x=x;this.yy=this.y;this.y=y
  return y
 }
}
export class VibrationPickup{
 private chain:LowPass[]
 private adc:Sampled
 private limit:number
 private buffer:Float64Array
 private window:Welch
 private lastTime=-Infinity
 private received=0
 filtered=0;value=0;clipped=0;count=0;age=0;valid=false
 peakHz=0;rms=0;centroid=0
 constructor(fast:number,fs=1000,cut=310,rangeG=100,sigma=.1){
  if(!(cut>0&&cut<fs/2&&fast>=fs&&rangeG>0&&sigma>=0))throw RangeError('Bad pickup')
  this.chain=[.541196100146197,1.30656296487638].map(q=>new LowPass(fast,cut,q))
  this.limit=rangeG*9.80665
  this.adc=new Sampled(fs,63023,{sigma,resolution:this.limit/32767,delay:.002})
  this.window=new Welch(fs,1024)
  this.buffer=new Float64Array(2048)
 }
 filter(x:number){
  this.filtered=this.chain.reduce((y,p)=>p.next(y),x)
 }
 sample(t:number){
  const x=this.filtered
  const s=this.adc.sample(t,[x,Math.abs(x)>this.limit?1:0],1)
  this.valid=!!s&&s.time>this.lastTime
  if(!s)return
  this.age=t-s.time
  if(!this.valid)return
  this.lastTime=s.time
  const raw=s.value[0]
  this.value=clamp(raw,-this.limit,this.limit)
  this.clipped+=Number(s.value[1]>0||Math.abs(raw)>this.limit)
  const i=this.count++%this.buffer.length
  this.buffer[i]=this.value
  if(this.count>=this.buffer.length&&this.count-this.received>=128){
   this.received=this.count
   const ordered=this.buffer.map((_,j)=>this.buffer[(i+1+j)%this.buffer.length])
   const result=band(this.window.reset().append(ordered).read(),20,480)
   this.peakHz=result.peak;this.rms=result.rms;this.centroid=result.centroid
  }
 }
}
