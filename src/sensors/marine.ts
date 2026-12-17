import {Sampled,type Navigation} from './sample.ts'
import {clamp} from '../math/linear.ts'

/** Independently digitised supply at the two ESC inputs. The observer
 * sees delayed measurements only. The main navigation bus stays up. */
export class FeedMonitor{
 adc:Sampled;volts=[0,0];out=[false,false];score=[0,0];stamp=-1;first=-1;changes=0
 constructor(noise:number,seed:number){
  this.adc=new Sampled(50,seed,{sigma:.025*noise,delay:.021,resolution:.0125,dropout:.006*noise})
 }
 observe(t:number,port:number,starboard:number){
  const r=this.adc.sample(t,[port,starboard])
  if(!r||r.time===this.stamp)return
  this.stamp=r.time
  for(const i of [0,1]){
   this.volts[i]=r.value[i]
   const sign=this.volts[i]<4?1:this.volts[i]>8?-1:0
   this.score[i]=clamp(this.score[i]+sign,0,3)
   const v=this.score[i]===3||this.out[i]&&this.score[i]>0
   if(v!==this.out[i]){
    this.changes++;this.out[i]=v
    if(this.first<0)this.first=t
   }
  }
 }
}

/** One-step envelopes on the lowest appendage. This is a deterministic
 * planning allowance, not a confidence interval or a safety guarantee. */
export class WaveAllowance{
 margin=0;activity=0;noiseStd:number
 constructor(gnssNoise:number){this.noiseStd=gnssNoise}
 update(nav:Navigation|undefined,h:number,delay:number){
  if(!nav)return
  const rise=Math.abs(nav.v[1])+.343*Math.abs(nav.w[0])+.777*Math.abs(nav.w[2])
  this.activity=Math.max(rise,this.activity*Math.exp(-h/.95))
  this.margin=clamp(1.6*this.noiseStd+(.08+.34*delay)*this.activity,.012,.125)
 }
}
