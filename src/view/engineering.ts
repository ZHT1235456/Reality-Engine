import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import type {Compiled} from '../exchange/physical.ts'
import type {Selection} from '../exchange/history.ts'
import {stockGeometry,skinGeometry} from './cad.ts'
import {dispose,primitive} from './resources.ts'
import {theme} from '../ui/themes.ts'
import {add,scale,sub,rotate} from '../math/linear.ts'

/** Demand-rendered model viewer. Isolated from the live lab so previewing
 * or cancelling an edit cannot mutate its run or reset the timeline. */
export class Preview{
 scene=new T.Scene();camera=new T.PerspectiveCamera(35,1,.0001,50)
 render=new T.WebGLRenderer({antialias:true,alpha:true})
 content=new T.Group()
 bounds=new T.Box3Helper(new T.Box3(),new T.Color(theme().accent))
 controls=new OrbitControls(this.camera,this.render.domElement)
 parts:T.Mesh[]=[];collisions:T.Mesh[]=[]
 env:T.WebGLRenderTarget;host:HTMLElement;observer:ResizeObserver;pending=0
 visible=false;span=1;selected?:Selection;targets=new Map<T.Mesh,Selection>()
 constructor(host:HTMLElement,pick:(at:Selection)=>void){
  this.host=host
  const {scene,render:r,controls}=this
  r.setPixelRatio(Math.min(devicePixelRatio,1.65));r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.13
  host.append(r.domElement)
  const env=new RoomEnvironment(),pm=new T.PMREMGenerator(r)
  this.env=pm.fromScene(env,.04);env.dispose();pm.dispose()
  scene.environment=this.env.texture;scene.environmentIntensity=.7
  const key=new T.DirectionalLight(0xf4fcff,2.45),rim=new T.DirectionalLight(0xb4d6ff,2.7),fill=new T.DirectionalLight(0xd8f8ff,1)
  key.position.set(3,5,2);rim.position.set(-4,4,-6);fill.position.set(-4,2,3)
  this.bounds.visible=false
  scene.add(key,rim,fill,this.bounds)
  controls.addEventListener('change',this.draw)
  this.observer=new ResizeObserver(()=>this.resize())
  this.observer.observe(host)
  const mouse=new T.Vector2(),ray=new T.Raycaster()
  r.domElement.addEventListener('pointerdown',e=>mouse.set(e.clientX,e.clientY))
  r.domElement.addEventListener('pointerup',e=>{
   if(e.button||mouse.distanceTo(new T.Vector2(e.clientX,e.clientY))>4)return
   const rect=r.domElement.getBoundingClientRect()
   ray.setFromCamera(new T.Vector2(2*e.offsetX/rect.width-1,1-2*e.offsetY/rect.height),this.camera)
   const hit=ray.intersectObjects(this.visible?this.collisions:this.parts,false)[0]
   if(hit){const item=this.targets.get(hit.object as T.Mesh);if(item)pick(item)}
  })
 }
 draw=()=>{
  if(!this.pending)this.pending=requestAnimationFrame(()=>{this.pending=0;this.render.render(this.scene,this.camera)})
 }
 resize(){
  const w=this.host.clientWidth,h=this.host.clientHeight
  if(!w||!h)return
  this.render.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.draw()
 }
 load(compiled:Compiled,reset=true){
  const {frames,models,report:r}=compiled
  dispose(this.content);this.content=new T.Group();this.scene.add(this.content)
  this.span=r.span
  const center=scale(add(r.bounds.hi,r.bounds.lo),.5)
  this.parts=[];this.collisions=[];this.targets.clear()
  const shapes=new Map<object,T.BufferGeometry>()
  const colors=new Map<string,T.Material>()
  for(const [i,m] of models.entries()){
   const frame=frames[i]
   const root=new T.Group()
   // Position around the actual bound center in FP64 before composing FP32 transforms.
   root.position.set(...add(sub(frame.p,center),rotate(frame.q,m.props.center)))
   root.quaternion.set(...frame.q)
   this.content.add(root)
   for(const [j,p] of m.parts.entries()){
    if(!shapes.has(p.stock))shapes.set(p.stock,stockGeometry(p.stock))
    const key=p.color+' / '+JSON.stringify(p.pbr)
    if(!colors.has(key))colors.set(key,new T.MeshStandardMaterial({color:p.color,metalness:p.pbr?.metal??.3,roughness:p.pbr?.roughness??.4,side:p.pbr?.twoSided?T.DoubleSide:T.FrontSide}))
    const mesh=new T.Mesh(shapes.get(p.stock),colors.get(key))
    mesh.position.set(...sub(p.p,m.props.center));mesh.quaternion.set(...p.q)
    root.add(mesh);this.parts.push(mesh)
    this.targets.set(mesh,{link:i,side:r.links[i].parts[j]?.source??'visual',index:j})
   }
   for(const c of m.colliders){
    const mesh=new T.Mesh(c.refinement?skinGeometry(c.refinement):primitive(c.shape,false),new T.MeshBasicMaterial({color:theme().compare,transparent:true,opacity:.54,wireframe:true}))
    mesh.position.set(...c.offset);mesh.quaternion.set(...c.q)
    root.add(mesh);this.collisions.push(mesh)
    const reports=r.links[i].parts
    const coll=reports.filter(p=>p.source==='collision'),side=coll.length?'collision':'visual'
    this.targets.set(mesh,{link:i,side,index:Math.max(0,(coll.length?coll:reports).findIndex(v=>v.name===c.tag))})
   }
  }
  this.content.updateMatrixWorld()
  if(reset)this.home()
  this.overlay(this.visible)
  this.resize()
 }
 home(){
  const h=this.span
  this.camera.position.set(.86*h,.56*h,1.59*h)
  this.controls.target.set(0,0,0);this.controls.minDistance=h*.012;this.controls.maxDistance=h*20
  this.camera.near=.0001*h;this.camera.far=50*h;this.camera.updateProjectionMatrix()
  this.controls.update();this.draw()
 }
 overlay(show:boolean){
  this.visible=show
  for(const mesh of this.collisions)mesh.visible=show
  for(const mesh of this.parts){
   const m=mesh.material as T.Material
   m.opacity=show?.15:1;m.transparent=show;m.depthWrite=!show;m.needsUpdate=true
  }
  this.draw()
 }
 select(s?:Selection){
  this.selected=s
  const box=this.bounds.box.makeEmpty()
  if(s)for(const [mesh,t] of this.targets)if(t.link===s.link&&s.index===t.index&&s.side===t.side)box.expandByObject(mesh)
  this.bounds.visible=!box.isEmpty()
  if(this.bounds.visible)box.expandByScalar(.002*this.span)
  this.draw()
 }
 dispose(){
  this.observer.disconnect()
  this.controls.dispose()
  if(this.pending)cancelAnimationFrame(this.pending)
  this.env.dispose();dispose(this.scene)
  this.render.dispose();this.render.forceContextLoss();this.render.domElement.remove()
 }
}
