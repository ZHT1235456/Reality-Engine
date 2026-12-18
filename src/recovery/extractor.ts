import {site} from './spec.ts'

/** Reduced, current-limited geared drive for a trapped object. Input
 * estimates for a virtual apparatus, not limits for a real mechanism. */
export const reverseDrive={
 stall:900,noLoad:.19,stroke:.18,effectiveArea:.85,preload:190,
 idleW:22,stallW:310,heatCapacity:80,conductance:1.9,cutoff:67,permitDrop:.043
} as const
export const opposingForce=(head:number)=>reverseDrive.preload+998*9.81*reverseDrive.effectiveArea*Math.abs(head)

export type RepairStage='waiting'|'choose'|'equalize'|'extract'|'wipe'|'recovered'
export class Extractor{
 stage:RepairStage='waiting'
 mode:'unload'|'pull'|undefined
 held=false;reported=false;peak:number=site.ambient
 T:number=site.ambient
 watts=0;force=0;distance=0;work=0;input=0;dissipated=0
 get free(){return this.distance>=reverseDrive.stroke-1e-9}
 // A thermal cutout stays latched until an external maintenance reset.
 get tripped(){return this.peak>=reverseDrive.cutoff}
 get asking(){return this.stage==='choose'}
 get offload(){return this.mode==='unload'&&(this.stage==='equalize'||this.stage==='extract')}
 request(mode:'unload'|'pull'){
  if(!this.asking)throw Error('当前没有待处置的卡滞')
  this.mode=mode;this.stage=mode==='unload'?'equalize':'extract'
 }
 /** At fixed voltage the reduced DC characteristic is linear in load.
  * Only reverse motion frees the obstruction. Never credit travel
  * during stall, on loss of palm contact, or without available power. */
 advance(h:number,head:number,forwardStall:boolean,available:number){
  const a=reverseDrive
  let dx=0
  this.force=this.watts=0
  if(!this.free&&!this.tripped&&available>=a.stallW){
   if(forwardStall){
    this.force=a.stall;this.watts=a.stallW
   }else if(this.stage==='extract'&&this.held){
    this.force=Math.min(a.stall,opposingForce(head))
    const ratio=this.force/a.stall
    const ds=h*a.noLoad*(1-ratio)
    dx=Math.min(ds,a.stroke-this.distance)
    this.distance+=dx
    const duty=ds>0?dx/ds:1
    this.watts=(a.idleW+(a.stallW-a.idleW)*ratio)*duty
   }
  }
  const mechanical=this.force*dx
  this.work+=mechanical;this.input+=this.watts*h
  const heating=this.watts-mechanical/h
  const old=this.T
  this.T+=(site.ambient+heating/a.conductance-old)*(-Math.expm1(-h*a.conductance/a.heatCapacity))
  this.dissipated+=h*heating-(this.T-old)*a.heatCapacity
  this.peak=Math.max(this.peak,this.T)
  return dx
 }
 view(){
  return {stage:this.stage,mode:this.mode,held:this.held,force:this.force,travel:this.distance,
   heat:this.T,peak:this.peak,work:this.work,input:this.input,free:this.free,tripped:this.tripped}
 }
}
