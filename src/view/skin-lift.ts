import * as T from 'three'
import type {V} from '../math/linear.ts'

/** Differential of a triangle's oriented double area. All displacements
 * in a single elastic foundation mode have the same direction d. Thus
 * (AB+d*u) × (AC+d*v) - AB×AC = d × (u*AC - v*AB) exactly, including
 * for finite lift. Accumulate only the incident changes at each vertex.
 * The static normal supplied by CAD may be analytic at a turned seam. */
class Stencil{
 pos:Float32Array
 normal:Float32Array
 idx:Uint32Array|Uint16Array|Uint8Array
 length:Float32Array
 constructor(g:T.BufferGeometry){
  const p=g.getAttribute('position'),n=g.getAttribute('normal')
  if(!(p instanceof T.BufferAttribute&&n instanceof T.BufferAttribute&&
    p.array instanceof Float32Array&&n.array instanceof Float32Array&&p.itemSize===3&&n.itemSize===3))
   throw Error('胎面网格应含三维浮点位置和法线')
  const x=this.pos=p.array
  this.normal=n.array
  const idx=this.idx=g.index?.array as Uint32Array|Uint16Array|Uint8Array??Uint32Array.from({length:p.count},(_,i)=>i)
  const temp=new Float64Array(x.length)
  for(let i=0;i<idx.length;i+=3){
   const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2]
   const bx=x[b]-x[a],by=x[b+1]-x[a+1],bz=x[b+2]-x[a+2]
   const cx=x[c]-x[a],cy=x[c+1]-x[a+1],cz=x[c+2]-x[a+2]
   const u=by*cz-bz*cy,v=bz*cx-bx*cz,w=bx*cy-by*cx
   for(let j=i;j<i+3;j++){
    const k=3*idx[j]
    temp[k]+=u;temp[k+1]+=v;temp[k+2]+=w
   }
  }
  this.length=new Float32Array(p.count)
  for(let i=0;i<p.count;i++){
   const k=3*i
   this.length[i]=Math.hypot(temp[k],temp[k+1],temp[k+2])
  }
  if(!g.boundingSphere)g.computeBoundingSphere()
 }
}
const reference=new WeakMap<T.BufferGeometry,Stencil>()

export class LiftSurface{
 private ref:Stencil
 private u:Float32Array
 private change:Float64Array
 private sphere:T.Sphere
 flex:T.BufferGeometry
 constructor(g:T.BufferGeometry){
  if(!reference.has(g))reference.set(g,new Stencil(g))
  this.ref=reference.get(g)!
  this.u=new Float32Array(this.ref.length.length)
  this.change=new Float64Array(this.ref.pos.length)
  this.sphere=g.boundingSphere!
  this.flex=g.clone()
  for(const name of ['position','normal'])(this.flex.getAttribute(name) as T.BufferAttribute).setUsage(T.DynamicDrawUsage)
 }
 update(D:Float64Array,id:Uint32Array,w:Float32Array,d:V){
  const {flex:g,u,change:a}=this
  const {pos:x,normal:n,idx,length}=this.ref
  const p=g.getAttribute('position'),t=g.getAttribute('normal')
  const y=p.array,m=t.array
  y.set(x);m.set(n);a.fill(0)
  const [dx,dy,dz]=d
  let reach=0
  for(let i=0;i<id.length;i++){
   const h=u[i]=D[id[i]]*w[i]
   if(!h)continue
   reach=Math.max(reach,h)
   const k=3*i
   y[k]=x[k]+dx*h;y[k+1]=x[k+1]+dy*h;y[k+2]=x[k+2]+dz*h
  }
  for(let k=0;k<idx.length;k+=3){
   const i=idx[k],j=idx[k+1],l=idx[k+2]
   const b=u[j]-u[i],c=u[l]-u[i]
   if(!b&&!c)continue
   const A=i*3,B=j*3,C=l*3
   const ex=b*(x[C]-x[A])-c*(x[B]-x[A])
   const ey=b*(x[C+1]-x[A+1])-c*(x[B+1]-x[A+1])
   const ez=b*(x[C+2]-x[A+2])-c*(x[B+2]-x[A+2])
   const U=dy*ez-dz*ey,V=dz*ex-dx*ez,W=dx*ey-dy*ex
   a[A]+=U;a[A+1]+=V;a[A+2]+=W
   a[B]+=U;a[B+1]+=V;a[B+2]+=W
   a[C]+=U;a[C+1]+=V;a[C+2]+=W
  }
  for(let i=0;i<id.length;i++){
   const k=3*i
   if(!(a[k]||a[k+1]||a[k+2]))continue
   const f=length[i],x=n[k]*f+a[k],y=n[k+1]*f+a[k+1],z=n[k+2]*f+a[k+2]
   const inv=1/Math.sqrt(x*x+y*y+z*z)
   if(Number.isFinite(inv)){m[k]=x*inv;m[k+1]=y*inv;m[k+2]=z*inv}
  }
  p.needsUpdate=t.needsUpdate=true
  // A norm bound remains conservative without rescanning the whole mesh.
  g.boundingSphere!.radius=this.sphere.radius+reach+1e-7
  g.boundingBox=null
 }
}
