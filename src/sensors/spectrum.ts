import {FourierPlan} from '../math/fft.ts'
import {vec} from '../math/sparse.ts'

export type Spectrum={hz:number;length:number;windows:number;density:Float64Array}
/** One-sided periodograms of real signals with segment-wise DC removal.
 * Independent calls to append() represent disjoint captures. */
export class Welch{
 plan:FourierPlan
 hz:number;hop:number;width:number;windows=0
 private weight:Float64Array;private re:Float64Array;private im:Float64Array
 private gain:number;private power:Float64Array
 constructor(hz:number,width:number,hop=width/2){
  if(!(hz>0&&Number.isFinite(hz)&&width>=4&&hop>=1&&hop<=width&&Number.isInteger(hop)))throw Error('Invalid spectral window')
  this.plan=new FourierPlan(width)
  this.hz=hz;this.width=width;this.hop=hop
  this.re=vec(width);this.im=vec(width)
  this.weight=Float64Array.from({length:width},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/width))
  this.gain=1/(hz*this.weight.reduce((s,x)=>s+x*x,0))
  this.power=vec(width/2+1)
 }
 reset(){
  this.power.fill(0);this.windows=0
  return this
 }
 append(y:ArrayLike<number>){
  const {re,im,weight,width,hop,plan,power}=this
  if(y.length<width)throw Error('Capture is shorter than a single window')
  for(let i=0;i<y.length;i++)if(!Number.isFinite(y[i]))throw Error('Nonfinite signal')
  for(let start=0;start<=y.length-width;start+=hop){
   let mean=0
   for(let k=0;k<width;k++)mean+=y[start+k]/width
   for(let k=0;k<width;k++)re[k]=(y[start+k]-mean)*weight[k]
   im.fill(0);plan.line(re,im,0,1,true)
   for(let k=0;k<power.length;k++)power[k]+=(re[k]*re[k]+im[k]*im[k])*(k===0||k===width/2?1:2)
   this.windows++
  }
  return this
 }
 read():Spectrum{
  if(!this.windows)throw Error('No complete windows')
  return {hz:this.hz,length:this.width,windows:this.windows,density:this.power.map(x=>x*this.gain/this.windows)}
 }
}
export function band(s:Spectrum,lo=0,hi=s.hz/2){
 const df=s.hz/s.length,min=Math.ceil(lo/df),max=Math.floor(hi/df)
 if(!(min>=0&&max<=s.length/2&&min<=max))throw Error('Invalid spectral band')
 let k=min,sum=0,moment=0
 for(let j=min;j<=max;j++){
  const x=s.density[j]
  if(x>s.density[k])k=j
  sum+=x;moment+=x*j
 }
 return {df,peak:sum?k*df:0,maximum:s.density[k],rms:Math.sqrt(sum*df),centroid:sum?moment/sum*df:0}
}
