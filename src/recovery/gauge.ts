import {projectWorld} from '../sensors/camera.ts'
import {Sampled} from '../sensors/sample.ts'
import {sub} from '../math/linear.ts'
import type {FlightSystem} from '../experiments/flight.ts'
import {mappingMount} from '../models/quad.ts'
import {boardLens} from '../missions/mobile.ts'
import {chart} from '../missions/plans.ts'
import type {LiftStation} from './hydraulics.ts'

/** Francis contracted rectangular weir. USBR Water Measurement Manual
 * 7.9, eq. 7-4, converted from feet to SI. L = 2 ft. */
export const weirWidth=.6096,minGaugeHead=.2*.3048
/** USBR §7.5(j), §7.9. A numeric head may be recoverable below the
 * free-nappe range, yet be unsuitable as the basis of a dispatch. */
export const trustedWeir=(q:number)=>q>weirFlow(minGaugeHead)&&q<=weirFlow(weirWidth/3)
export function weirFlow(head:number){
 return 3.33*Math.sqrt(.3048)*head**1.5*(weirWidth-.2*head)
}
export function weirHead(q:number){
 let a=0,b=weirWidth/3
 if(q<0||q>weirFlow(b))throw Error('堰流水头不在量程内')
 for(let i=0;i<44;i++){const x=(a+b)/2;if(weirFlow(x)<q)a=x;else b=x}
 return (a+b)/2
}
export const gaugeLimits=[2,.2],gaugeHeight=.59,gaugeZ=[-.16,.16]
export class GaugeCamera{
 stream:Sampled;n=0;fore=0;inlet=0;first=-1;fresh=-1;span=0
 constructor(seed:number){
  this.stream=new Sampled(12,seed+51,{delay:.085,sigma:.24,resolution:.25})
 }
 read(s:FlightSystem,t:number,ready:boolean,station:LiftStation){
  const b=s.primary
  const pose={p:b.world(sub(mappingMount.camera,s.design.model.props.center)),q:b.q}
  const target=[station.fore,weirHead(station.inlet)]
  const pixels:number[]=[]
  let visible=true
  for(let j=0;j<2;j++){
   for(const fraction of [0,1,target[j]/gaugeLimits[j]]){
    const pt=projectWorld(boardLens,pose,[chart.x,chart.y+gaugeHeight*(fraction-.5),chart.z+gaugeZ[j]])
    if(!pt||pt.u<0||pt.u>=boardLens.width||pt.v<0||pt.v>=boardLens.height)visible=false
    pixels.push(pt?.v??0)
   }
  }
  const m=this.stream.sample(t,[...pixels,+(visible&&ready)],6)
  if(!ready){this.n=this.fore=this.inlet=this.span=0;this.first=-1;return false}
  if(!m||!m.value[6]||m.time<=this.fresh||t-m.time>.26)return false
  const y=m.value
  const level=(i:number)=>gaugeLimits[i/3]*(y[i]-y[i+2])/(y[i]-y[i+1])
  const a=level(0),h=level(3)
  if(y[0]-y[1]<100||y[3]-y[4]<100||a<0||a>2||h<=0||h>weirWidth/3)return false
  if(this.first<0||m.time-this.fresh>.32){this.first=m.time;this.n=this.fore=this.inlet=0}
  this.fresh=m.time;this.span=m.time-this.first;this.n++
  this.fore+=(a-this.fore)/this.n;this.inlet+=(weirFlow(h)-this.inlet)/this.n
  return this.n>=10&&this.span>.72
 }
}
