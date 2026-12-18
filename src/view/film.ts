import * as T from 'three'
import {FullScreenQuad} from 'three/examples/jsm/postprocessing/Pass.js'
import {aimSample,focalLength} from './lens.ts'
import {displayPass,integratePass} from './occlusion.ts'
import {RenderMeter} from './meter.ts'

export type ImageQuality='live'|'detail'|'camera'
export type Exposure={quality:ImageQuality;ev:number;aperture:number;focus:number;occlusion:number;count:number;shutter:number}
export function defaults():Exposure{return {quality:'detail',ev:0,aperture:5.6,focus:0,occlusion:1,count:64,shutter:0}}
export const MAX_FILM_PIXELS=9_000_000
class BufferSet{
 image:T.WebGLRenderTarget
 past:T.WebGLRenderTarget
 next:T.WebGLRenderTarget
 constructor(w:number,h:number,high:boolean){
  const options={type:T.HalfFloatType,depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter}
  this.image=new T.WebGLRenderTarget(w,h,{...options,depthBuffer:true,depthTexture:new T.DepthTexture(w,h,T.UnsignedIntType)})
  const history={...options,type:high?T.FloatType:T.HalfFloatType}
  this.past=new T.WebGLRenderTarget(w,h,history)
  this.next=new T.WebGLRenderTarget(w,h,history)
 }
 get high(){return this.past.texture.type===T.FloatType}
 get bytes(){return (this.high?44:28)*this.image.width*this.image.height}
 dispose(){
  this.image.dispose();this.past.dispose();this.next.dispose()
 }
}
export type Presenter={distance:number;span:number;changed:boolean;playing:boolean;solid:boolean}
export class Film{
 renderer:T.WebGLRenderer
 meter:RenderMeter
 exposure=defaults()
 private buffer?:BufferSet
 private blend=integratePass()
 private output=displayPass()
 private quad=new FullScreenQuad()
 private camera=new T.PerspectiveCamera()
 private lastMovement=0
 readonly size=new T.Vector2()
 count=0;goal=0;triangles=0;calls=0;frameId=0
 focus=1;focal=.035
 fallback=''
 exposurePose?:(k?:number)=>void
 preparing=false
 constructor(renderer:T.WebGLRenderer){
  this.renderer=renderer
  this.meter=new RenderMeter(renderer)
  this.check()
 }
 check(){
  const {renderer:r}=this
  const {x,y}=r.getDrawingBufferSize(this.size)
  this.fallback=!r.extensions.has('EXT_color_buffer_float')?'缺少浮点渲染支持':
   x*y>MAX_FILM_PIXELS?'视口超过 900 万像素':''
  return this.fallback
 }
 get bytes(){return this.buffer?.bytes??0}
 get source(){return this.buffer?.past}
 get finished(){return this.count>0&&this.count===this.goal}
 release(){this.buffer?.dispose();this.buffer=undefined;this.goal=this.count=0}
 /** Called every RAF. An invalidated frame is always drawn immediately.
  * Sampling starts only when the physics and camera have both stopped. */
 present(scene:T.Scene,src:T.PerspectiveCamera,state:Presenter){
  this.meter.poll()
  const {renderer:r,exposure:e}=this
  const {changed,solid,playing,distance,span}=state
  const cameraMode=e.quality==='camera'
  const now=performance.now()
  if(changed){
   this.check()
   this.count=0;this.lastMovement=now
   this.focus=Math.max(src.near*1.02,e.focus||distance)
   this.focal=focalLength(src,this.focus)
  }
  const work=solid&&!this.fallback&&e.quality!=='live'
  if(!work&&this.buffer)this.release()
  this.goal=work?(cameraMode?e.count:12):0
  const still=work&&!playing&&!this.preparing&&!changed&&this.count<this.goal&&now-this.lastMovement>=85
  if(!changed&&!still)return false
  const auto=r.shadowMap.autoUpdate
  this.frameId=this.meter.begin(still)
  try{
   // Numerical colour maps keep their original exposure and palette.
   r.toneMappingExposure=1.04*(solid?2**e.ev:1)
   if(still){
    // Integrate light and its cast shadows over the same exposure.
    r.shadowMap.autoUpdate=!!this.exposurePose
    try{
     this.exposurePose?.(this.count)
     this.sample(scene,src,span,cameraMode?e.aperture:0)
    }finally{this.exposurePose?.()}
   }else{
    this.scenePass(scene,src)
   }
  }finally{
   r.shadowMap.autoUpdate=auto
   r.setRenderTarget(null)
   this.meter.end()
  }
  return true
 }
 /** Preserve every shadow and nested reflector call for this scene.
  * Reset before the next external render as the renderer normally does. */
 private scenePass(scene:T.Scene,camera:T.Camera){
  const r=this.renderer,auto=r.info.autoReset
  r.info.reset();r.info.autoReset=false
  try{r.render(scene,camera);this.logGeometry()}finally{r.info.autoReset=auto}
 }
 private logGeometry(){
  const stats=this.renderer.info.render
  this.triangles=stats.triangles;this.calls=stats.calls
 }
 private sample(scene:T.Scene,src:T.PerspectiveCamera,span:number,aperture:number){
  const {renderer:r,camera:shot,blend}=this
  const {x:w,y:h}=this.size
  const high=this.exposure.quality==='camera'
  if(!this.buffer||this.buffer.high!==high||this.buffer.image.width!==w||this.buffer.image.height!==h){
   this.release()
   this.buffer=new BufferSet(w,h,high)
   this.goal=this.exposure.quality==='camera'?this.exposure.count:12
  }
  const b=this.buffer
  aimSample(src,shot,this.count,w,h,this.focus,aperture)
  r.setRenderTarget(b.image)
  this.scenePass(scene,shot)
  const u=blend.uniforms,p=shot.projectionMatrix.elements
  u.image.value=b.image.texture;u.previous.value=b.past.texture;u.depth.value=b.image.depthTexture
  u.scaleOffset.value.set(1/p[0],1/p[5],p[8],p[9])
  u.clip.value.set(shot.near,shot.far);u.extent.value.set(w,h)
  u.sampleIndex.value=this.count
  u.amount.value=this.exposure.occlusion;u.radius.value=span*.067
  r.setRenderTarget(b.next);this.quad.material=blend;this.quad.render(r)
  ;[b.next,b.past]=[b.past,b.next]
  this.count++
  this.display()
 }
 display(){
  this.renderer.setRenderTarget(null)
  this.output.uniforms.radiance.value=this.buffer!.past.texture
  this.quad.material=this.output;this.quad.render(this.renderer)
 }
 dispose(){
  this.release()
  this.blend.dispose();this.output.dispose();this.quad.dispose()
 }
}
