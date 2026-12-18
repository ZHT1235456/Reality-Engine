import * as T from 'three'
import {type V,sub,norm,fromTo,Y,type Q,identity,zero} from '../../math/linear.ts'
import {type Cover,surfacing} from './fabric.ts'
import {mesh} from '../resources.ts'

export type Coating=Cover|'steel'|'paint'|'dark'|'mortar'|'window'|'lamp'|'earth'
const specs={
 steel:[.84,.34],paint:[.14,.48],dark:[.02,.87],mortar:[0,.86],window:[.38,.12],lamp:[.02,.32],earth:[0,1]
} as const
const unit:V=[1,1,1]
const reset=identity()
const box=new T.BoxGeometry()
const rounds=new Map<string,T.CylinderGeometry>()
export const turn=(x:number,y:number,z:number)=>new T.Quaternion().setFromEuler(new T.Euler(x,y,z)).toArray() as Q
export const vertical=turn(Math.PI/2,0,0)
export const across=turn(0,0,-Math.PI/2)
export function noiseSource(seed:number){
 let s=seed|0
 return ()=>{
  s=Math.imul(1664525,s)+1013904223|0
  return (s>>>0)/4294967296
 }
}
type Batch={p:number[];n:number[];uv:number[];tint:number[];index:number[]}
/** Bake static members by finish. World geometry, vertex tints and metric
 * UVs are retained for both WebGL passes and our independent ray tracer. */
export class Yard{
 parent:T.Object3D
 shadow:boolean
 change:()=>void
 private buckets=new Map<Coating,Batch>()
 private rgb=new T.Color()
 private m=new T.Matrix4()
 private n=new T.Matrix3()
 private a=new T.Vector3()
 private b=new T.Vector3()
 private q=new T.Quaternion()
 constructor(parent:T.Object3D,change:()=>void,shadow=true){
  this.parent=parent;this.change=change;this.shadow=shadow
 }
 part(g:T.BufferGeometry,p:V,color:number,kind:Coating='paint',size:V=unit,rot:Q=reset,tile=0){
  if(!this.buckets.has(kind))this.buckets.set(kind,{p:[],n:[],uv:[],tint:[],index:[]})
  const dst=this.buckets.get(kind)!,base=dst.p.length/3
  const {a,b,q,m,n,rgb}=this
  m.compose(a.set(...p),q.set(...rot),b.set(...size));n.getNormalMatrix(m)
  const pos=g.getAttribute('position'),norm=g.getAttribute('normal')
  const uv=g.getAttribute('uv'),col=g.getAttribute('color')
  rgb.setHex(color)
  for(let j=0;j<pos.count;j++){
   a.fromBufferAttribute(pos,j).applyMatrix4(m)
   b.fromBufferAttribute(norm,j).applyNormalMatrix(n)
   dst.p.push(a.x,a.y,a.z);dst.n.push(b.x,b.y,b.z)
   if(tile){
    // Dominant axis mapping is used only on hard-sided plates.
    const side=Math.abs(b.x)>Math.abs(b.z)
    if(Math.abs(b.y)>.7)dst.uv.push(a.x/tile,-a.z/tile)
    else dst.uv.push((side?-a.z*Math.sign(b.x):a.x*Math.sign(b.z))/tile,a.y/tile)
   }else dst.uv.push(uv?.getX(j)??0,uv?.getY(j)??0)
   if(col)dst.tint.push(rgb.r*col.getX(j),rgb.g*col.getY(j),rgb.b*col.getZ(j))
   else dst.tint.push(rgb.r,rgb.g,rgb.b)
  }
  if(g.index)for(let k=0;k<g.index.count;k++)dst.index.push(base+g.index.getX(k))
  else for(let k=0;k<pos.count;k++)dst.index.push(base+k)
 }
 box(p:V,size:V,color:number,kind:Coating='paint',rot:Q=reset,tile=0){
  this.part(box,p,color,kind,size,rot,tile)
 }
 rod(p:V,r:number,h:number,color:number,kind:Coating='paint',rot:Q=reset,sides=12,taper=1){
  const id=sides+'/'+taper
  if(!rounds.has(id))rounds.set(id,new T.CylinderGeometry(taper,1,1,sides))
  this.part(rounds.get(id)!,p,color,kind,[r,h,r],rot)
 }
 pipe(a:V,b:V,r:number,color:number,kind:Coating='steel',sides=8){
  const d=sub(b,a),length=norm(d)
  if(length<1e-8)return
  this.rod([(b[0]+a[0])/2,(b[1]+a[1])/2,(b[2]+a[2])/2],r,length,color,kind,fromTo(Y,d),sides)
 }
 ring(p:V,r:number,w:number,color:number,kind:Coating='steel',q:Q=vertical,n=32){
  this.part(new T.TorusGeometry(r,w,6,n),p,color,kind,unit,q)
 }
 path(points:V[],r:number,color:number,kind:Coating='steel',steps=12,sides=6){
  const line=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
  this.part(new T.TubeGeometry(line,steps,r,sides),zero(),color,kind)
 }
 finish(name:string){
  for(const [kind,d] of this.buckets){
   const geo=new T.BufferGeometry()
   for(const [k,v,m] of [['position',d.p,3],['normal',d.n,3],['color',d.tint,3],['uv',d.uv,2]] as const)
    geo.setAttribute(k,new T.Float32BufferAttribute(v,m))
   geo.setIndex(d.index)
   const preset=specs[kind as keyof typeof specs]
   const mat=preset?new T.MeshStandardMaterial({roughness:preset[1],metalness:preset[0]}):surfacing(kind as Cover,this.change)
   mat.vertexColors=true
   if(kind==='lamp'){mat.emissive.setHex(0xffdc99);mat.emissiveIntensity=.6}
   const obj=mesh(this.parent,geo,mat)
   obj.name=name+' · '+kind;obj.castShadow=this.shadow;obj.receiveShadow=this.shadow
  }
  this.buckets.clear()
 }
}
