import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {LiquidSurface,type VolumeDisplay} from '../geometry/liquid-surface.ts'
import {mesh,texture,finish} from './resources.ts'
import type {GridArray} from '../experiments/fields.ts'

function ruler(width:number,height:number,vertical:boolean){
 const image=texture(width,height,c=>{
  c.fillStyle='#bce4f2'
  c.textBaseline='middle'
  if(vertical){
   c.font='500 38px Consolas, monospace'
   for(let i=0;i<=90;i++){
    const y=height-i*height/90,major=i%10===0
    c.fillRect(0,y-1,major?48:i%5===0?31:17,major?5:3)
    if(major&&i>0&&i<90)c.fillText(String(10*i),62,y)
   }
  }else{
   c.font='500 30px Consolas, monospace';c.textAlign='center'
   for(let i=0;i<=150;i++){
    const x=i*width/150,major=i%10===0
    c.fillRect(x-1,0,major?4:2,major?27:i%5===0?18:10)
    if(major&&i>0&&i<150)c.fillText(String(10*i),x,48)
   }
  }
 })
 return new T.MeshBasicMaterial({map:image,transparent:true,opacity:.9,depthWrite:false,toneMapped:false,side:T.DoubleSide})
}
/** Fixed lab frame. The clear inner dimensions are the solver's wall planes. */
export function waterBench(parent:T.Object3D,spec:VolumeDisplay){
 const [L,H,D]=spec.size,[left,bottom,back]=spec.lo
 const root=new T.Group()
 parent.add(root)
 root.position.set(left+L/2,bottom,back+D/2)
 const cap=finish(0x99afc2,.76,.22),base=finish(0x304052,.75,.27),gasket=finish(0x0e1520,.15,.48)
 const panel=new T.MeshPhysicalMaterial({color:0x80c6ed,transparent:true,opacity:.045,depthWrite:false,ior:1.5,
  roughness:.07,envMapIntensity:.35,side:T.DoubleSide})
 const line=new T.MeshBasicMaterial({color:0xa5d7ee,transparent:true,opacity:.48,depthWrite:false})
 const block=(m:T.Material,w:number,h:number,d:number,x:number,y:number,z:number,r=0)=>{
  const b=mesh(root,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),m,[x,y,z])
  if(m.transparent){b.castShadow=b.receiveShadow=false;b.renderOrder=2}
  return b
 }
 block(base,L+.104,.05,D+.092,0,-.032,0,.008)
 block(gasket,L+.11,.009,D+.099,0,-.054,0,.004)
 block(cap,L+.045,.008,D+.03,0,-.004,0,.002)
 const brace=new T.CylinderGeometry(.0058,.0058,.007,18)
 const nut=new T.CylinderGeometry(.0032,.0032,.0015,6)
 for(const i of [-1,1]){
  block(panel,.009,H,D,i*(L/2+.0045),H/2,0)
  block(panel,L+.018,H,.009,0,H/2,i*(D/2+.0045))
  block(line,L+.018,.004,.01,0,H-.002,i*(D/2+.0045))
  block(line,.009,.004,D,i*(L/2+.0045),H-.002,0)
  block(base,.015,H+.012,.035,i*(L/2+.02),H/2,-D/2-.006,.004)
  for(const k of [-1,1]){
   const x=i*(L/2+.009),z=k*(D/2+.01)
   block(cap,.014,H,.012,x,.5*H,z,.002)
   block(gasket,.006,H,.014,x-.004*i,.5*H,z,.001)
   for(const y of [.019,H-.019]){
    block(base,.042,.05,.034,x,y,z,.005)
    block(cap,.007,.038,.035,x+i*.012,y,z,.001)
    mesh(root,brace,cap,[x-.003*i,y,z+.017*k]).rotation.x=Math.PI/2
    mesh(root,nut,gasket,[x-.003*i,y,z+.0205*k]).rotation.x=Math.PI/2
   }
  }
 }
 block(panel,L+.02,.008,D+.023,0,H+.004,0)
 const scale=mesh(root,new T.PlaneGeometry(.094,H),ruler(192,2048,true),[-L/2+.06,H/2,D/2+.01])
 const tick=mesh(root,new T.PlaneGeometry(L,.044),ruler(3072,96,false),[0,-.029,D/2+.047])
 for(const s of [scale,tick]){s.renderOrder=5;s.castShadow=s.receiveShadow=false}
 return root
}

export class TankView{
 net:LiquidSurface;water:T.Mesh<T.BufferGeometry,T.MeshPhysicalMaterial>
 last?:GridArray
 constructor(parent:T.Object3D,spec:VolumeDisplay){
  waterBench(parent,spec)
  this.net=new LiquidSurface(spec)
  const water=this.water=new T.Mesh(new T.BufferGeometry(),new T.MeshPhysicalMaterial({
   color:0x0075ac,roughness:.115,metalness:.025,transmission:.34,thickness:.21,
   ior:1.333,attenuationColor:0x29dae6,attenuationDistance:.31,envMapIntensity:1.3,clearcoat:.28,clearcoatRoughness:.07
  }))
  water.receiveShadow=true;water.castShadow=false
  water.frustumCulled=false;parent.add(water)
 }
 update(x:GridArray,mode:string){
  const {water:w,net:n}=this
  w.visible=mode==='solid'||mode==='wire'||mode==='xray'
  if(!w.visible||x===this.last)return
  this.last=x
  n.update(x)
  if(w.geometry.index?.array!==n.indices||w.geometry.getAttribute('position')?.array!==n.xyz){
   w.geometry.dispose()
   const geometry=w.geometry=new T.BufferGeometry()
   geometry.setAttribute('position',new T.BufferAttribute(n.xyz,3).setUsage(T.DynamicDrawUsage))
   geometry.setAttribute('normal',new T.BufferAttribute(n.normals,3).setUsage(T.DynamicDrawUsage))
   geometry.setIndex(new T.BufferAttribute(n.indices,1).setUsage(T.DynamicDrawUsage))
   const s=n.spec
   geometry.boundingBox=new T.Box3(new T.Vector3(...s.lo),new T.Vector3(...s.lo).add(new T.Vector3(...s.size)))
   geometry.boundingSphere=geometry.boundingBox.getBoundingSphere(new T.Sphere())
  }
  const geom=w.geometry
  for(const attr of [geom.getAttribute('position'),geom.getAttribute('normal'),geom.index!] as T.BufferAttribute[]){
   attr.clearUpdateRanges();attr.addUpdateRange(0,attr===geom.index?n.length:n.vertices*3);attr.needsUpdate=true
  }
  geom.setDrawRange(0,n.length)
 }
}
