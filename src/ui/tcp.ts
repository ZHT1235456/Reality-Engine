import * as T from 'three'
import {type V,clamp} from '../math/linear.ts'
import type {Viewport} from '../view/viewport.ts'
import type {Values} from '../experiments/lab.ts'

type Drag={id:number;plane:T.Plane;offset:T.Vector3;target:T.Vector3;resume:boolean;delta:number;x:number;y:number}
const keys=['xGoal','yGoal','zGoal']
const point=(a:Values)=>new T.Vector3(a.aimX,a.aimY,a.aimZ)
type Handlers={begin:()=>boolean|undefined;end:(delta:Values|undefined,resume:boolean)=>void}

/** Screen-space target attached to a metric point. Dragging changes command
 * values only. All actual motion and all reach failures remain observable. */
export class ToolTarget{
 view:Viewport;handlers:Handlers
 layer=document.createElement('div');drag?:Drag;button:HTMLButtonElement;hint:HTMLElement;line:SVGPathElement;post:SVGPathElement
 ray=new T.Raycaster()
 constructor(v:Viewport,h:Handlers){
  this.view=v;this.handlers=h
  const root=this.layer
  root.className='tcp';root.hidden=true
  root.innerHTML='<svg aria-hidden="true"><path/><path/></svg><button type="button" aria-label="拖动工具目标" title="拖动定位 · 按住 Shift 沿水平面移动"><i></i><span>目标</span><output hidden></output></button>'
  this.button=root.querySelector('button')!
  this.hint=root.querySelector('output')!
  ;[this.line,this.post]=root.querySelectorAll('path')
  v.host.append(root)
  this.button.onpointerdown=e=>this.start(e)
  this.button.onpointermove=e=>this.move(e)
  this.button.onpointerup=e=>this.end(e.pointerId,true)
  this.button.onpointercancel=e=>this.end(e.pointerId,false)
  this.button.onlostpointercapture=e=>this.end(e.pointerId,false)
  this.button.onkeydown=e=>{
   if(e.key==='Escape'){this.cancel();e.stopPropagation();return}
   const index=e.key==='ArrowLeft'||e.key==='ArrowRight'?0:e.key==='ArrowDown'||e.key==='ArrowUp'?e.shiftKey?2:1:-1
   if(index<0)return
   e.stopPropagation();e.preventDefault()
   const resume=h.begin()
   if(resume===undefined)return
   const key=keys[index],f=v.lab.def.inputs.find(q=>q.key===key)!
   h.end({[key]:clamp(v.lab.p[key]+(e.key==='ArrowUp'||e.key==='ArrowRight'?1:-1)*(e.ctrlKey?.1:1),f.min,f.max)},resume)
  }
  window.addEventListener('blur',()=>this.cancel())
 }
 bind(){
  this.drag=undefined;this.layer.hidden=true
  this.button.classList.remove('moving')
  this.hint.hidden=true
 }
 hit(e:PointerEvent,plane:T.Plane){
  const rect=this.view.host.getBoundingClientRect()
  this.ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-2*(e.clientY-rect.top)/rect.height),this.view.camera)
  return this.ray.ray.intersectPlane(plane,new T.Vector3())
 }
 start(e:PointerEvent){
  const data=this.view.lastFrame?.extra
  if(this.drag||e.button!==0||!data?.targeting)return
  const target=point(data)
  const normal=e.shiftKey?new T.Vector3(0,1,0):this.view.camera.getWorldDirection(new T.Vector3())
  const plane=new T.Plane().setFromNormalAndCoplanarPoint(normal,target)
  const first=this.hit(e,plane)
  if(!first)return
  const resume=this.handlers.begin()
  if(resume===undefined)return
  this.drag={id:e.pointerId,target,offset:target.clone().sub(first),plane,resume,delta:0,x:e.clientX,y:e.clientY}
  this.button.setPointerCapture(e.pointerId)
  this.button.classList.add('moving')
  this.draw()
 }
 move(e:PointerEvent){
  const d=this.drag
  if(!d||e.pointerId!==d.id)return
  const next=this.hit(e,d.plane)
  if(!next)return
  d.delta=Math.max(d.delta,Math.hypot(e.clientX-d.x,e.clientY-d.y))
  const v=next.add(d.offset),o=this.view.lab.rig.engineering!.shift
  v.fromArray(this.bounded(v).map((n,i)=>n*.001+o[i]))
  d.target=v
  this.draw()
 }
 bounded(v:T.Vector3){
  const l=this.view.lab,o=l.rig.engineering!.shift
  return v.toArray().map((x,i)=>{
   const input=l.def.inputs.find(f=>f.key===keys[i])!
   return clamp(Math.round((x-o[i])*1e4)*.1,input.min,input.max)
  }) as V
 }
 cancel(){if(this.drag)this.end(this.drag.id,false)}
 end(id:number,commit:boolean){
  const d=this.drag
  if(d?.id!==id)return
  this.drag=undefined
  this.button.classList.remove('moving')
  if(this.button.hasPointerCapture(id))this.button.releasePointerCapture(id)
  const values=this.bounded(d.target)
  this.handlers.end(commit&&d.delta>2?Object.fromEntries(keys.map((k,i)=>[k,Number(values[i].toFixed(1))])):undefined,d.resume)
  this.draw()
 }
 draw(){
  const v=this.view,a=v.lastFrame?.extra,root=v.host.parentElement!
  if(!a?.targeting||root.dataset.space!=='sim'||v.explode||v.measuring||v.selected||v.mode==='collision'){
   this.layer.hidden=true;return
  }
  const w=v.host.clientWidth,h=v.host.clientHeight
  const goal=this.drag?.target??point(a),actual=new T.Vector3(a.tcpX,a.tcpY,a.tcpZ)
  const project=(p:T.Vector3)=>{
   const u=p.clone().project(v.camera)
   return [(1+u.x)*w/2,(1-u.y)*h/2,u.z]
  }
  const [x,y,z]=project(goal)
  if(Math.abs(z)>1&&!this.drag){this.layer.hidden=true;return}
  this.layer.hidden=false
  const [a0,b]=project(actual),[fx,fy]=project(new T.Vector3(goal.x,0,goal.z))
  const arrow='M'+x+' '+y+' L'
  this.line.setAttribute('d',arrow+a0+' '+b)
  this.post.setAttribute('d',arrow+fx+' '+fy+' m-6 0 h12 m-6 -3 v6')
  this.button.style.transform='translate3d('+(x-20)+'px,'+(y-20)+'px,0)'
  this.button.classList.toggle('near',Math.hypot(a0-x,b-y)<32)
  this.hint.hidden=!this.drag
  if(this.drag)this.hint.textContent=this.bounded(goal).map(x=>x.toFixed(1)).join('  /  ')+' mm'
 }
}
