import * as T from 'three'
import {dot,cross,unit,norm,scale,rotate,unrotate,transform,mv,type V} from '../math/linear.ts'
import type {AppliedImpulse,BodyFrame} from '../experiments/lab.ts'
import type {Viewport} from '../view/viewport.ts'
import {el} from './layout.ts'

type Drag={pointer:number;x:number;y:number;body:string;point:V;state:BodyFrame;playing:boolean}
export class ImpulseTool{
 view:Viewport;armed=false;drag?:Drag
 line=document.createElement('div');tip=document.createElement('div')
 preview?:AppliedImpulse
 onBegin:()=>boolean|undefined;onEnd:(hit:AppliedImpulse|undefined,playing:boolean)=>void
 status:(msg:string)=>void
 constructor(view:Viewport,begin:()=>boolean|undefined,finish:(hit:AppliedImpulse|undefined,playing:boolean)=>void,status:(msg:string)=>void){
  this.view=view;this.onBegin=begin;this.onEnd=finish;this.status=status
  this.line.className='impulseLine';this.tip.className='impulseTip'
  this.tip.hidden=this.line.hidden=true
  this.view.host.append(this.line,this.tip)
  const canvas=view.renderer.domElement
  canvas.addEventListener('pointerdown',e=>this.start(e),true)
  canvas.addEventListener('pointermove',e=>this.move(e),true)
  canvas.addEventListener('pointerup',e=>this.end(e,true),true)
  canvas.addEventListener('pointercancel',e=>this.end(e,false),true)
  canvas.addEventListener('lostpointercapture',e=>this.end(e,false),true)
  window.addEventListener('blur',()=>this.cancel())
 }
 bind(){
  this.reset(false)
  const v=this.view
  el('impulse').hidden=!v.lab.rig.impulse&&(!!v.lab.rig.bodyFrames||!v.lab.w.bodies.some(b=>b.mass&&v.objects.has(b.id)))
  this.arm(false)
 }
 arm(value:boolean){
  this.armed=value&&!el('impulse').hidden
  el('impulse').classList.toggle('active',this.armed)
  this.view.renderer.domElement.style.cursor=this.armed?'crosshair':''
 }
 reset(resume=true){
  this.tip.hidden=this.line.hidden=true
  const d=this.drag;this.drag=undefined;this.preview=undefined
  if(d){
   const canvas=this.view.renderer.domElement
   if(canvas.hasPointerCapture(d.pointer))canvas.releasePointerCapture(d.pointer)
   this.onEnd(undefined,resume&&d.playing)
  }
 }
 cancel(){this.reset();this.arm(false)}
 start(e:PointerEvent){
  if(this.drag||(!this.armed&&!e.shiftKey)||el('impulse').hidden||e.button!==0)return
  e.preventDefault();e.stopImmediatePropagation()
  const v=this.view,frame=v.lastFrame
  if(!frame)return
  if(v.explode){this.status('请先收拢爆炸装配，再选取实际受力点。');return}
  const rect=v.renderer.domElement.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top
  v.ray.setFromCamera(new T.Vector2(x/rect.width*2-1,1-2*y/rect.height),v.camera)
  const shells=v.mode==='collision'?v.colliders:v.shells
  const objects=Array.from(shells.values()).filter(o=>o.visible&&o.parent!.visible)
  const hit=v.ray.intersectObjects(objects,true).find(h=>h.object instanceof T.Mesh&&h.object.visible&&(!v.section||!h.object.userData.part||v.sectionPlane.distanceToPoint(h.point)>=0))
  let object=hit?.object
  while(object&&!object.userData.body)object=object.parent??undefined
  const body=object?.userData.body as string|undefined
  if(!hit||!body||!frame.bodies[body]?.mass){this.status('在运动刚体上按住左键，拖动设定冲量。');return}
  const state=frame.bodies[body],r=hit.point.clone().sub(new T.Vector3(...state.p)),point=unrotate(state.q,r.toArray())
  const playing=this.onBegin()
  if(playing===undefined)return
  v.renderer.domElement.setPointerCapture(e.pointerId)
  this.drag={pointer:e.pointerId,x,y,body,point,state,playing};this.preview=undefined
 }
 move(e:PointerEvent){
  const d=this.drag
  if(!d||d.pointer!==e.pointerId)return
  e.stopImmediatePropagation()
  const v=this.view,rect=v.renderer.domElement.getBoundingClientRect()
  const dx=e.clientX-rect.left-d.x,dy=e.clientY-rect.top-d.y,len=Math.hypot(dx,dy)
  this.tip.hidden=this.line.hidden=len<5
  if(len<5){this.preview=undefined;return}
  // Drag lies in the camera plane. 180 CSS pixels correspond to a normal
  // point-velocity increment of 1 m/s on the free body before constraints.
  const n=unit(new T.Vector3(dx,-dy,0).applyQuaternion(v.camera.quaternion).toArray())
  const arm=cross(rotate(d.state.q,d.point),n),body=v.lab.w.get(d.body)
  const invI=transform(body.localInv,d.state.q)
  const k=v.lab.rig.impulse?.inverseMass(v.lastFrame!,d.body,d.point,n)??(1/d.state.mass+dot(arm,mv(invI,arm)))
  const vector=scale(n,len/(180*k))
  this.preview={body:d.body,point:d.point,vector}
  this.line.style.transform='translate('+d.x+'px,'+d.y+'px) rotate('+Math.atan2(dy,dx)+'rad)'
  this.line.style.width=len+'px'
  this.tip.style.left=Math.max(4,Math.min(d.x+dx+10,rect.width-174))+'px'
  this.tip.style.top=Math.max(4,Math.min(d.y+dy-47,rect.height-50))+'px'
  this.tip.textContent=norm(vector).toPrecision(4)+' N·s   ↗ '+(len/180).toFixed(2)+' m/s'
 }
 end(e:PointerEvent,commit:boolean){
  if(!this.drag||this.drag.pointer!==e.pointerId)return
  if(commit)this.move(e)
  e.stopImmediatePropagation()
  const {playing}=this.drag,hit=this.preview
  this.drag=undefined;this.preview=undefined
  this.tip.hidden=this.line.hidden=true
  if(this.view.renderer.domElement.hasPointerCapture(e.pointerId))this.view.renderer.domElement.releasePointerCapture(e.pointerId)
  this.onEnd(commit?hit:undefined,playing)
 }
}
