import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {ConvexGeometry} from 'three/examples/jsm/geometries/ConvexGeometry.js'
import type {Shape} from '../geometry/shapes.ts'
import type {V} from '../math/linear.ts'

export function texture(w:number,h:number,paint:(ctx:CanvasRenderingContext2D)=>void){
 const c=document.createElement('canvas');c.width=w;c.height=h
 const ctx=c.getContext('2d')!;paint(ctx)
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8
 return t
}
export function finish(color:number,metalness=.34,roughness=.38){
 return new T.MeshStandardMaterial({color,metalness,roughness})
}
export function mesh(parent:T.Object3D,geometry:T.BufferGeometry,material:T.Material,pos:V=[0,0,0]){
 const m=new T.Mesh(geometry,material);m.position.set(...pos);m.castShadow=m.receiveShadow=true;parent.add(m);return m
}
/** Bottom and four edges of a coated plate. The engraved face is
 * already rendered by the measured plane. Retain every other triangle. */
export function bedInsert(parent:T.Object3D,L:number,D:number,thickness:number,m:T.Material){
 const g=new T.BoxGeometry(L,thickness,D)
 const ids=g.index!,norm=g.getAttribute('normal')
 const sides:number[]=[]
 for(let j=0;j<ids.count;j+=3){
  if(norm.getY(ids.getX(j))>.5)continue
  sides.push(ids.getX(j),ids.getX(j+1),ids.getX(j+2))
 }
 g.clearGroups();g.setIndex(sides)
 const core=mesh(parent,g,m,[0,-thickness/2,0])
 core.name='刻度底板'
 return core
}
export function primitive(s:Shape,detailed=true):T.BufferGeometry{
 switch(s.kind){
 case 'sphere':return new T.SphereGeometry(s.r,detailed?64:24,detailed?40:16)
 case 'box':{
  const [x,y,z]=s.half
  return detailed?new RoundedBoxGeometry(2*x,2*y,2*z,3,Math.min(x,y,z)*.065):new T.BoxGeometry(2*x,2*y,2*z)
 }
 case 'hull':return new ConvexGeometry(s.vertices.map(p=>new T.Vector3(...p)))
 case 'plane':return new T.PlaneGeometry(100,100)
 }
}
export function dispose(root:T.Object3D){
 const geometries=new Set<T.BufferGeometry>(),mats=new Set<T.Material>(),maps=new Set<T.Texture>()
 root.traverse(o=>{
  if(o instanceof T.InstancedMesh)o.dispose()
  if(o instanceof T.Mesh||o instanceof T.Line||o instanceof T.Points||o instanceof T.Sprite){
   if(o.geometry&&!(o instanceof T.Sprite))geometries.add(o.geometry)
   const m=Array.isArray(o.material)?o.material:[o.material]
   for(const mat of m){mats.add(mat);for(const val of Object.values(mat))if(val instanceof T.Texture)maps.add(val)}
  }
 })
 for(const x of [...geometries,...maps,...mats])x.dispose()
 root.removeFromParent();root.clear()
}
export function line(parent:T.Object3D,points:V[],color:number,opacity=1,dash=0){
 const g=new T.BufferGeometry().setFromPoints(points.map(p=>new T.Vector3(...p)))
 const opts={color,transparent:opacity<1,opacity}
 const m=dash?new T.LineDashedMaterial({...opts,dashSize:dash,gapSize:dash}):new T.LineBasicMaterial(opts)
 const l=new T.Line(g,m);l.computeLineDistances();parent.add(l);return l
}
export function label3D(parent:T.Object3D,text:string,pos:V,size:number,color='#a4e9e0'){
 const t=texture(512,112,c=>{
  c.fillStyle='rgba(13,23,31,.84)';c.beginPath();c.roundRect(0,0,512,112,18);c.fill()
  c.font='bold 62px Consolas, monospace';c.fillStyle=color;c.textAlign='center';c.textBaseline='middle';c.fillText(text,256,59)
 })
 const s=new T.Sprite(new T.SpriteMaterial({map:t,depthTest:false,depthWrite:false,toneMapped:false,transparent:true}))
 s.renderOrder=5;s.position.set(...pos);s.scale.set(4.57*size,size,1);parent.add(s);return s
}
export function testBall(color:number){
 const t=texture(1024,512,c=>{
  c.fillStyle='#'+color.toString(16).padStart(6,'0');c.fillRect(0,0,1024,512)
  c.fillStyle='#17282e';c.fillRect(0,236,1024,40)
  c.fillStyle='#f7f6e7';c.fillRect(0,227,1024,4);c.fillRect(0,281,1024,4)
  c.fillStyle='#dde7e8'
  for(let i=0;i<64;i++){c.fillRect(i*16,236,2,i%4===0?12:6)}
  c.font='bold 19px Consolas';for(let i=0;i<4;i++)c.fillText('RE    /    01      +      +      +',i*256+10,268)
 })
 return new T.MeshPhysicalMaterial({map:t,clearcoat:.55,clearcoatRoughness:.25,roughness:.27,metalness:.29})
}
