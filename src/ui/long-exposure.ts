import {Vector3} from 'three'
import {canSample,type Interval,type ExposureJob,type ExposureResult} from '../experiments/shutter.ts'
import type {Frame,Recipe} from '../experiments/lab.ts'
import type {Viewport} from '../view/viewport.ts'

/** Isolate the replay from the running worker. No unverified samples can
 * enter the film. Discard the worker on any change in the source recording. */
export class LongExposure{
 private view:Viewport
 private recipe:()=>Recipe
 private frame?:Frame
 private count=0
 private seconds=0
 private worker?:Worker
 private error=''
 private ms=0
 private px=0
 private frameId=-1
 interval?:Interval
 constructor(view:Viewport,recipe:()=>Recipe){
  this.view=view;this.recipe=recipe
 }
 get supported(){
  const v=this.view
  return canSample(v.lab.def.id)&&v.canExpose&&!v.section&&!v.explode&&!v.film.fallback
 }
 /** Project arc length at hub depth. A sampling hint for small tip
  * markings, not an error bound on image values or rigid translation. */
 get spacing(){
  const v=this.view,i=this.interval
  if(!i||!i.maxAngle)return 0
  if(v.film.frameId===this.frameId)return this.px
  this.frameId=v.film.frameId
  const f=v.camera.projectionMatrix.elements[5]*v.film.size.y*.5
  const tmp=new Vector3()
  let max=0
  for(const cad of v.cad.values())for(const {mesh,part} of cad.entries){
   if(!mesh.visible||part.stock.kind!=='blade')continue
   const r=part.stock.sections.at(-1)![0]
   const z=-tmp.setFromMatrixPosition(mesh.matrixWorld).applyMatrix4(v.camera.matrixWorldInverse).z
   if(z>v.camera.near)max=Math.max(max,f*r*i.maxAngle/z)
  }
  return this.px=max
 }
 get suggested(){
  const n=this.count
  return this.spacing>2?Math.min(1024,2**Math.ceil(Math.log2(this.spacing*n/2))):0
 }
 get message(){
  if(this.error)return this.error
  if(!this.seconds)return ''
  if(this.worker)return '复算曝光区间…'
  const i=this.interval
  if(!i)return ''
  const info=(1000*i.duration).toFixed(2)+' ms · '+i.integrated+' 步'
  return this.spacing>2?info+' · 桨尖约 '+this.spacing.toFixed(1)+' px/次':info+' · 末态核对通过'
 }
 get description(){
  const i=this.interval
  if(!i)return ''
  return '复算 '+this.ms.toFixed(1)+' ms · 刚体运动段 '+i.segments+' · 最大桨叶转角间隔 '+(i.maxAngle*180/Math.PI).toFixed(2)+'° · 桨尖步距仅估计转动，建议 2 px 以内。已核对末态。'
 }
 update(active:boolean){
  const v=this.view,f=v.film,s=f.exposure,source=v.lastFrame
  const wanted=s.shutter>0&&s.quality==='camera'&&source&&source.tick>0&&!active&&this.supported
  if(!wanted){
   if(this.frame)this.stop()
   return
  }
  if(source===this.frame&&s.shutter===this.seconds&&this.count===s.count)return
  this.stop()
  this.count=s.count;this.seconds=s.shutter;this.frame=source
  v.dirty=true;f.preparing=true
  try{
   const job:ExposureJob={op:'expose',recipe:this.recipe(),count:s.count,seconds:s.shutter,
    target:{time:source.time,bodies:source.bodies,extra:source.extra}}
   const w=this.worker=new Worker(new URL('../experiments/worker.ts',import.meta.url),{type:'module'})
   w.onmessage=(event:MessageEvent<ExposureResult>)=>{
    if(w!==this.worker)return
    const reply=event.data
    w.terminate();this.worker=undefined
    if(!reply.interval){this.failed(reply.error??'未收到曝光记录');return}
    const interval=this.interval=reply.interval
    this.ms=reply.ms;this.frameId=-1
    if(v.lastFrame!==source||s.count!==interval.order.length||s.shutter!==this.seconds){
     this.stop();return
    }
    f.exposurePose=k=>v.poseForLight(k===undefined?source:interval.samples[interval.order[k]])
    f.preparing=false
    v.dirty=true
   }
   w.onerror=e=>{if(this.worker===w)this.failed(e.message)}
   w.onmessageerror=()=>{if(this.worker===w)this.failed('无法传递曝光记录')}
   w.postMessage(job)
  }catch(e){this.failed(String(e))}
 }
 private failed(reason:string){
  this.error='曝光失败，请改回瞬时 · '+reason
  this.worker?.terminate();this.worker=undefined
  this.view.film.preparing=true
 }
 private stop(){
  this.worker?.terminate()
  this.worker=this.frame=this.interval=undefined
  this.error='';this.seconds=0;this.ms=0
  const v=this.view
  v.film.preparing=false
  v.film.exposurePose=undefined
  v.dirty=true
 }
}
