import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {VolumeSurface} from '../geometry/water-fit.ts'
import {MeniscusSurface} from '../geometry/meniscus-surface.ts'
import {capillaryBench} from './capillary.ts'
import {PolyLiquid} from '../geometry/poly-liquid.ts'
import type {VolumeDisplay} from '../geometry/liquid-surface.ts'
import {tankFrame,tankSeat} from '../geometry/tank-frame.ts'
import {plateDimensions} from '../tracing/mesh.ts'
import {plateIndex} from '../tracing/interface.ts'
import {WaterLight} from './water-optics.ts'
import {WettedPatch} from '../geometry/wetted.ts'
import {mesh,texture,finish,bedInsert} from './resources.ts'
import type {GridArray,FieldFrame} from '../experiments/fields.ts'

function ruler(width:number,height:number,vertical:boolean,extent:number){
 const image=texture(width,height,c=>{
  c.fillStyle='#bce4f2'
  c.textBaseline='middle'
  const mm=extent*1000,step=vertical&&mm<500?5:10
  const majorStep=vertical&&mm<500?50:100
  if(vertical){
   c.font='500 '+(mm<500?55:38)+'px Consolas, monospace'
   for(let i=0;i<=mm;i+=step){
    const y=height-i*height/mm,major=i%majorStep===0
    c.fillRect(0,y-1,major?48:i%(majorStep/2)===0?31:17,major?5:3)
    if(major&&i>0&&i<mm-6)c.fillText(String(i),62,y)
   }
  }else{
   c.font='500 30px Consolas, monospace';c.textAlign='center'
   for(let i=0;i<=mm;i+=step){
    const x=i*width/mm,major=i%majorStep===0
    c.fillRect(x-1,0,major?4:2,major?27:i%50===0?18:10)
    if(major&&i>0&&i<mm-6)c.fillText(String(i),x,48)
   }
  }
 })
 return new T.MeshBasicMaterial({map:image,transparent:true,opacity:.9,depthWrite:false,toneMapped:false,side:T.DoubleSide})
}
/** Engraved matte plate at y=0 and a printed reference on the dry side
 * of the rear glass. Both are opaque and participate in the transmission
 * prepass, so the reticle moves optically only when viewed through water. */
function reticle(root:T.Group,L:number,D:number,H:number){
 const W=2048,P=Math.round(W*D/L)
 const plate=texture(W,P,c=>{
  c.fillStyle='#8799a6';c.fillRect(0,0,W,P)
  const pitch=W*.05/L
  for(let i=0;i<=L*20+.001;i++){
   const x=i*pitch
   c.fillStyle=i%2?'#788998':'#556978';c.fillRect(x-1,0,2.4,P)
   for(let j=1;j<=D*20-.001;j++){
    const y=j*pitch
    if(i===0){c.fillStyle='#758897';c.fillRect(0,y-1,W,2)}
    if(i%2===0&&j%2===1){
     c.fillStyle='#253647';c.fillRect(x-12,y-2,24,4);c.fillRect(x-2,y-12,4,24)
    }
   }
  }
  for(let k=0;k<2;k++){
   for(let i=0;i<=L*100+.001;i++){
    const x=i*W*.01/L
    c.fillStyle=i%10?'#384e64':'#d9f5ff'
    c.fillRect(x-1,k*P,i%10?2.5:6,(k?-1:1)*(i%10===0?34:i%5===0?25:12))
   }
  }
 })
 const mat=new T.MeshStandardMaterial({map:plate,roughness:.69,metalness:.27,envMapIntensity:.32})
 const pad=mesh(root,new T.PlaneGeometry(L,D),mat)
 pad.rotation.x=-Math.PI/2;pad.castShadow=false;pad.userData.opticalBed=true
 const Q=Math.round(W*H/L)
 const guide=texture(W,Q,c=>{
  const s=.1*W/L
  c.fillStyle='#84a5bb'
  for(let i=1;i<L*10-1e-8;i++)for(let j=1;j<H*10-1e-8;j++){
   const x=i*s,y=Q-j*s
   c.fillRect(x-6,y-1,12,2);c.fillRect(x-1,y-6,2,12)
  }
 })
 const target=mesh(root,new T.PlaneGeometry(L,H),new T.MeshBasicMaterial({map:guide,alphaTest:.26,side:T.DoubleSide,toneMapped:false}),[0,H/2,-D/2-.0091])
 target.castShadow=target.receiveShadow=false
}
/** Fixed lab frame. The clear inner dimensions are the solver's wall planes. */
export function waterBench(parent:T.Object3D,spec:VolumeDisplay){
 const [L,H,D]=spec.size,[left,bottom,back]=spec.lo
 const root=new T.Group()
 parent.add(root)
 root.position.set(left+L/2,bottom,back+D/2)
 const cap=finish(0x99afc2,.76,.22),base=finish(0x304052,.75,.27),gasket=finish(0x0e1520,.15,.48)
 const {wall,top,overX,overZ,slot}=plateDimensions(spec)
 const panel=new T.MeshPhysicalMaterial({color:0x81bad1,transparent:true,opacity:.021,depthWrite:false,ior:plateIndex,
  roughness:.06,envMapIntensity:.4,side:T.FrontSide})
 panel.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
   float viewCosine=saturate(dot(normalize(vViewPosition),normal));
   diffuseColor.a+=(1.0-diffuseColor.a)*0.46*pow(1.0-viewCosine,5.);
   #include <opaque_fragment>`)
 }
 const line=new T.MeshBasicMaterial({color:0xa5d7ee,transparent:true,opacity:.48,depthWrite:false})
 const block=(m:T.Material,w:number,h:number,d:number,x:number,y:number,z:number,r=0)=>{
  const b=mesh(root,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),m,[x,y,z])
  // The edge accent is a screen aid, not another sheet in the glass.
  if(m===line)b.userData.guide=true
  if(m.transparent){b.castShadow=b.receiveShadow=false;b.renderOrder=2}
  return b
 }
 reticle(root,L,D,H)
 const fittings={base,cap,gasket}
 const seat=tankSeat(spec)
 bedInsert(root,L,D,seat.depth,cap)
 for(const f of [...seat.foundation,...seat.pad,...tankFrame(spec)]){
  const part=block(fittings[f.finish],...f.extent,...f.center,f.fillet)
  part.name=f.name
  if(seat.pad.includes(f))part.userData.opticalSeat=true
  else if(f.finish==='gasket'&&f.center[1]>=0)part.userData.bonded=true
 }
 const brace=new T.CylinderGeometry(.0058,.0058,.007,18)
 const nut=new T.CylinderGeometry(.0032,.0032,.0015,6)
 for(const i of [-1,1]){
  block(panel,wall,H,D,i*(L+wall)/2,H/2,0)
  block(panel,L+2*wall,H,wall,0,H/2,i*(D+wall)/2)
  block(line,L+.018,.004,.01,0,H-.002,i*(D/2+.0045))
  block(line,.009,.004,D,i*(L/2+.0045),H-.002,0)
  for(const k of [-1,1]){
   const x=i*(L/2+wall-.003),z=k*(D/2+wall+.018)
   const y0=Math.min(.0225,H*.1)
   for(const y of [y0,H-y0]){
    mesh(root,brace,cap,[x,y,z+.0035*k]).rotation.x=Math.PI/2
    mesh(root,nut,gasket,[x,y,z+.00775*k]).rotation.x=Math.PI/2
   }
  }
 }
 if(spec.gate){
  const a=spec.gate.x-L/2
  const start=-L/2-overX,end=L/2+overX
  block(panel,a-start-slot,top,D+2*overZ,.5*(start+a-slot),H+top/2,0)
  block(panel,end-a-slot,top,D+2*overZ,.5*(end+a+slot),H+top/2,0)
  for(const k of [-1,1]){
   block(base,.019,H+.153,.021,a,H/2+.0765,k*(D/2+.024),.002)
   block(cap,.008,H+.144,.024,a,H/2+.078,k*(D/2+.024),.001)
   block(gasket,.022,.042,.028,a,H+.023,k*(D/2+.024),.003)
   mesh(root,brace,cap,[a,H+.021,k*(D/2+.039)]).rotation.x=Math.PI/2
  }
  block(base,.026,.025,D+.08,a,H+.16,0,.003)
  block(cap,.016,.016,D+.075,a,H+.16,0,.002)
  block(gasket,.045,.053,.038,a,H+.184,0,.005)
 }else block(panel,L+2*overX,top,D+2*overZ,0,H+top/2,0)
 const rw=H<.5?.068:.094
 const scale=mesh(root,new T.PlaneGeometry(rw,H),ruler(192,H<.5?860:2048,true,H),[-L/2+rw/2+.015,H/2,D/2+.01])
 const tick=mesh(root,new T.PlaneGeometry(L,.044),ruler(3072,96,false,L),[0,-.029,D/2+.047])
 for(const s of [scale,tick]){s.renderOrder=5;s.castShadow=s.receiveShadow=false}
 return root
}

export class TankView{
 readonly optics:WaterLight
 net:VolumeSurface|PolyLiquid|MeniscusSurface;water:T.Mesh<T.BufferGeometry,T.MeshPhysicalMaterial>
 last?:GridArray
 face=0
 private previousFace=-1
 readonly glass:T.Mesh[]=[]
 private blade?:T.Group
 readonly wet=new WettedPatch()
 private readonly patch=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({
  color:0x25ecda,transparent:true,opacity:.52,depthWrite:false,toneMapped:false,side:T.DoubleSide,
  polygonOffset:true,polygonOffsetUnits:-2,polygonOffsetFactor:-1
 }))
 private readonly outline=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({
  color:0xe0ff74,transparent:true,opacity:.97,depthWrite:false,toneMapped:false
 }))
 constructor(parent:T.Object3D,spec:VolumeDisplay){
  const bench=spec.capillary?capillaryBench(parent,spec):waterBench(parent,spec)
  bench.traverse(o=>{if(o instanceof T.Mesh&&o.material instanceof T.MeshPhysicalMaterial&&o.material.transparent)this.glass.push(o)})
  if(spec.gate){
   const b=this.blade=new T.Group(),[L,,D]=spec.size,tip=spec.gate.tip
   b.position.x=spec.gate.x-L/2;bench.add(b)
   const dark=finish(0x345067,.67,.19),silver=finish(0xb3cbdf,.7,.24)
   mesh(b,new RoundedBoxGeometry(.003,tip,D-.0003,2,.0004),silver,[0,tip*.5,0])
   mesh(b,new RoundedBoxGeometry(.008,.014,D+.019,3,.002),dark,[0,tip+.005,0])
   mesh(b,new T.CylinderGeometry(.005,.005,.246,18),silver,[0,tip+.123,0])
   mesh(b,new T.BoxGeometry(.005,.006,D),dark,[0,.003,0])
   for(const k of [-1,1]){
    mesh(b,new RoundedBoxGeometry(.01,.02,.02,2,.002),silver,[0,tip+.005,k*D*.4])
   }
  }
  this.net=spec.capillary?new MeniscusSurface(spec):spec.plic?new PolyLiquid(spec):new VolumeSurface(spec,undefined,true)
  this.optics=new WaterLight(this.net)
  const water=this.water=new T.Mesh(new T.BufferGeometry(),this.optics.material)
  water.receiveShadow=true;water.castShadow=false
  water.frustumCulled=false;parent.add(water,this.patch,this.outline)
  this.patch.renderOrder=3;this.outline.renderOrder=4
  this.patch.frustumCulled=this.outline.frustumCulled=false
  this.patch.visible=this.outline.visible=false
 }
 get particles(){return this.net instanceof VolumeSurface?this.net:undefined}
 get reconstruction(){return this.net instanceof MeniscusSurface?'meniscus':!this.particles?'plic':this.particles.fit?'fit':'kernel'}
 fit(enabled:boolean){
  const n=this.particles
  if(!n||enabled===n.fit)return
  n.fit=enabled;this.last=undefined
 }
 update(frame:FieldFrame,mode:string){
  const x=frame.x
  if(this.blade)this.blade.position.y=frame.opening??0
  const {water:w,net:n}=this
  w.visible=['solid','pure','path','wire','xray'].includes(mode)
  if(w.visible)this.optics.select(mode)
  const inspect=mode==='wet'
  for(const o of this.glass)o.visible=mode!=='path'&&!inspect
  this.patch.visible=this.outline.visible=inspect
  if(!w.visible&&!inspect)return
  if(x!==this.last){
   this.last=x;this.previousFace=-1
   if(n instanceof PolyLiquid)n.update(frame.scalars.fraction,frame.vectors!.normal)
   else if(n instanceof MeniscusSurface&&frame.waterline)n.columns(frame.waterline)
   else n.update(x)
   this.optics.load(n,frame)
   this.sync()
  }
  if(!inspect||this.previousFace===this.face)return
  this.previousFace=this.face
  const wet=this.wet
  wet.update(n,this.face)
  const attach=(o:T.Mesh|T.LineSegments,ids:Uint32Array,len:number)=>{
   if(o.geometry.index?.array!==ids||o.geometry.getAttribute('position')!==w.geometry.getAttribute('position')){
    o.geometry.dispose()
    o.geometry=new T.BufferGeometry()
    o.geometry.setAttribute('position',w.geometry.getAttribute('position'))
    o.geometry.setIndex(new T.BufferAttribute(ids,1).setUsage(T.DynamicDrawUsage))
   }
   const a=o.geometry.index!
   a.clearUpdateRanges();if(len)a.addUpdateRange(0,len);a.needsUpdate=true
   o.geometry.setDrawRange(0,len)
  }
  attach(this.patch,wet.indices,wet.count);attach(this.outline,wet.boundary,wet.ends)
 }
 private sync(){
  const {water:w,net:n}=this
  if(w.geometry.index?.array!==n.drawIndices||w.geometry.getAttribute('position')?.array!==n.xyz){
   w.geometry.dispose()
   const geometry=w.geometry=new T.BufferGeometry()
   geometry.setAttribute('position',new T.BufferAttribute(n.xyz,3).setUsage(T.DynamicDrawUsage))
   geometry.setAttribute('normal',new T.BufferAttribute(n.normals,3).setUsage(T.DynamicDrawUsage))
   geometry.setIndex(new T.BufferAttribute(n.drawIndices,1).setUsage(T.DynamicDrawUsage))
   const s=n.spec
   geometry.boundingBox=new T.Box3(new T.Vector3(...s.lo),new T.Vector3(...s.lo).add(new T.Vector3(...s.size)))
   geometry.boundingSphere=geometry.boundingBox.getBoundingSphere(new T.Sphere())
  }
  const geom=w.geometry
  for(const attr of [geom.getAttribute('position'),geom.getAttribute('normal'),geom.index!] as T.BufferAttribute[]){
   attr.clearUpdateRanges();attr.addUpdateRange(0,attr===geom.index?n.length:n.drawVertices*3);attr.needsUpdate=true
  }
  geom.setDrawRange(0,n.length)
 }
}
