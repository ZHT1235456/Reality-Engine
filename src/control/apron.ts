import {type V,rotate,Y,sub} from '../math/linear.ts'
import {gnssPredict,type Navigation} from '../sensors/sample.ts'
import {checkpoints,gate,parkX} from '../environment/apron.ts'
import type {Body} from '../dynamics/body.ts'
import type {QuadDesign} from '../models/quad.ts'

/** Guidance receives the same delayed navigation data as the autopilot.
 * Switch destinations only after the rear rotor has cleared a gate.
 * The terminal braking envelope and lateral sightline depend on the
 * measured state. No position, speed or attitude is prescribed. */
export class ApronGuidance{
 next=0;crossed=0;cleared=0;contact=false;min=Infinity;gap=Infinity;offset=0
 hold?:V
 target(state:Navigation,time:number,speed:number,height:number,trim:number,dx:number):V{
  const [x,,z]=gnssPredict(state,time)
  if(speed<=0){
   this.hold??=[x,height,z]
   return [this.hold[0]+dx,height,this.hold[2]]
  }
  this.hold=undefined
  while(this.next<checkpoints.length&&x>checkpoints[this.next].x+.36)this.next++
  const end=parkX+dx,d=end-x,stop=Math.sqrt(2*2.1*Math.abs(d))
  // Moving proportional target for an interior velocity loop. Near
  // the pad, smoothly revert to position capture with zero velocity.
  const lead=Math.sign(d)*Math.min(Math.abs(d),2.85/3.4*Math.min(speed,stop))
  return [x+lead,height,(checkpoints[this.next]?.z??0)+trim]
 }
 /** Independent truth-side aperture audit. Rotor cylinders are the
  * conservative projected bounds of a full revolution, at body pose. */
 observe(b:Body,model:QuadDesign,impacted:boolean){
  const cp=checkpoints[this.crossed]
  if(!cp)return
  if(impacted)this.contact=true
  const up=rotate(b.q,Y),extent=(k:number)=>.127*Math.sqrt(Math.max(0,1-up[k]**2))+.008*Math.abs(up[k])
  const rx=extent(0),ry=extent(1),rz=extent(2),ctr=model.model.props.center
  let back=Infinity
  for(const r of model.rotors){
   const [x,y,z]=b.world(sub(r.pivot,ctr))
   back=Math.min(back,x-rx)
   if(Math.abs(x-cp.x)<=rx+gate.depth/2){
    this.gap=Math.min(this.gap,gate.half-Math.abs(z-cp.z)-rz,gate.height-y-ry,y-ry)
    this.min=Math.min(this.min,this.gap)
   }
  }
  if(back>cp.x+gate.depth/2){
   this.offset=b.p[2]-cp.z
   if(!this.contact&&this.gap>0&&Number.isFinite(this.gap))this.cleared++
   this.crossed++;this.gap=Infinity;this.contact=false
  }
 }
}
