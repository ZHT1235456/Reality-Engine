import {type V,type M,add,sub,dot,cross,unit,scale,norm2,rotation,transpose,row,rotate,plus,mv,Y} from '../math/linear.ts'
import {type Bounds,type Geometry,bounds} from './shapes.ts'

export type Hit={t:number;id:number;n:V}
export type Triangle={a:V;b:V;c:V}
type Face={n:V;d:number}
type SphereRay={type:'sphere';p:V;r2:number}
type BoxRay={type:'box';p:V;half:V;rot:M}
type ConvexRay={type:'convex';planes:Face[]}
type TriangleRay={type:'triangle';p:V;u:V;v:V;n:V}
type Primitive=Bounds&{id:number}&(SphereRay|BoxRay|ConvexRay|TriangleRay)
type Node=Bounds&{skip:number;primitive?:Primitive}
type Plane=Face&{id:number}
const epsilon=1e-8
/** Distance is positive and in metres when d is unit length. */
function intersect(s:Primitive,p:V,d:V,h:Hit){
 switch(s.type){
  case 'sphere':{
   const v=sub(p,s.p),a=dot(v,d),D=a*a+s.r2-norm2(v)
   if(D<0)return
   const r=Math.sqrt(D)
   const t=-a-r>epsilon?-a-r:-a+r
   if(t>epsilon&&t<h.t){h.t=t;h.id=s.id;h.n=unit(plus(v,d,t))}
   return
  }
  case 'box':{
   const x=mv(s.rot,sub(p,s.p)),u=mv(s.rot,d)
   let a=-Infinity,b=Infinity,enter=0,leave=0
   for(let i=0;i<3;i++){
    if(Math.abs(u[i])<1e-14){
     if(Math.abs(x[i])>s.half[i])return
     continue
    }
    const m=-x[i]/u[i],e=s.half[i]/Math.abs(u[i])
    if(m-e>a){a=m-e;enter=i}
    if(m+e<b){b=m+e;leave=i}
    if(b<a||a>=h.t||b<=epsilon)return
   }
   const k=a>epsilon?enter:leave,t=a>epsilon?a:b
   if(t<h.t){
    h.t=t;h.id=s.id;h.n=scale(row(s.rot,k),(a>epsilon?-1:1)*Math.sign(u[k]))
   }
   return
  }
  case 'convex':{
   let a=-Infinity,b=Infinity,n=Y,m=Y
   for(const f of s.planes){
    const v=dot(f.n,d),z=f.d-dot(f.n,p)
    if(Math.abs(v)<1e-14){if(z<0)return;continue}
    const t=z/v
    if(v<0&&t>a){a=t;n=f.n}
    if(v>0&&t<b){b=t;m=f.n}
    if(a>b||b<=epsilon||a>=h.t)return
   }
   const t=a>epsilon?a:b
   if(t<h.t){h.t=t;h.id=s.id;h.n=a>epsilon?n:m}
   return
  }
  case 'triangle':{
   const v=cross(d,s.v),det=dot(s.u,v)
   if(Math.abs(det)<1e-15)return
   const a=sub(p,s.p),x=dot(a,v)/det
   if(x< -1e-12||x>1+1e-12)return
   const c=cross(a,s.u),y=dot(d,c)/det
   if(y< -1e-12||x+y>1+1e-12)return
   const t=dot(s.v,c)/det
   if(t>epsilon&&t<h.t){h.t=t;h.id=s.id;h.n=det>0?s.n:scale(s.n,-1)}
  }
 }
}
function overlaps(s:Bounds,p:V,inv:V,t:number){
 let a=0
 for(let i=0;i<3;i++){
  if(!Number.isFinite(inv[i])){
   if(p[i]<s.lo[i]||p[i]>s.hi[i])return false
   continue
  }
  const u=(s.lo[i]-p[i])*inv[i],v=(s.hi[i]-p[i])*inv[i]
  a=Math.max(a,Math.min(u,v));t=Math.min(t,Math.max(u,v))
  if(t<a)return false
 }
 return true
}
function build(primitives:Primitive[],nodes:Node[]){
 const n:Node={lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],skip:0}
 nodes.push(n)
 let axis=0
 for(const p of primitives)for(let i=0;i<3;i++){
  n.lo[i]=Math.min(n.lo[i],p.lo[i]-1e-12);n.hi[i]=Math.max(n.hi[i],p.hi[i]+1e-12)
 }
 for(let i=1;i<3;i++)if(n.hi[i]-n.lo[i]>n.hi[axis]-n.lo[axis])axis=i
 if(primitives.length===1)n.primitive=primitives[0]
 else{
  const m=primitives.length>>1
  primitives.sort((a,b)=>a.lo[axis]+a.hi[axis]-b.lo[axis]-b.hi[axis])
  build(primitives.slice(0,m),nodes)
  build(primitives.slice(m),nodes)
 }
 n.skip=nodes.length
}
/** Stackless, read-only BVH for rays against a frozen scene.
 * IDs are caller-supplied positive integers. A miss always has ID 0.
 * Plane and rigid shape normals point outwards. Triangles are two-sided. */
export class RayScene{
 private objects:Primitive[]=[]
 private planes:Plane[]=[]
 private nodes:Node[]=[]
 clear(){this.objects.length=this.planes.length=this.nodes.length=0}
 add(id:number,g:Geometry){
  if(!Number.isSafeInteger(id)||id<=0)throw Error('Missing surface ID')
  const s=g.shape
  this.nodes.length=0
  if(s.kind==='plane'){
   const n=rotate(g.q,Y)
   this.planes.push({n,d:dot(n,g.p),id})
   return
  }
  const base={...bounds(g),p:g.p,id}
  if(s.kind==='sphere')this.objects.push({...base,type:'sphere',r2:s.r**2})
  if(s.kind==='box')this.objects.push({...base,type:'box',half:s.half,rot:transpose(rotation(g.q))})
  if(s.kind==='hull'){
   const p=s.vertices.map(v=>add(g.p,rotate(g.q,v)))
   const planes=s.faces.map(f=>{
    const a=p[f[0]],n=unit(cross(sub(p[f[1]],a),sub(p[f[2]],a)))
    return {n,d:dot(a,n)}
   })
   this.objects.push({...base,type:'convex',planes})
  }
 }
 triangle(id:number,t:Triangle){
  const {a:p,b,c}=t,u=sub(b,p),v=sub(c,p),r=cross(u,v)
  if(norm2(r)<1e-26)throw RangeError('Degenerate optical surface')
  const lo=[0,1,2].map(i=>Math.min(p[i],b[i],c[i])) as V
  const hi=[0,1,2].map(i=>Math.max(p[i],b[i],c[i])) as V
  if(!Number.isSafeInteger(id)||id<=0)throw Error('Missing surface ID')
  this.nodes.length=0
  this.objects.push({id,type:'triangle',lo,hi,p,u,v,n:unit(r)})
 }
 finish(){
  if(!this.nodes.length&&this.objects.length)build(this.objects.slice(),this.nodes)
  return this
 }
 query(p:V,d:V,limit=Infinity,simple=false):Hit{
  if(!this.nodes.length&&this.objects.length)this.finish()
  const h:Hit={t:limit,id:0,n:Y}
  for(const plane of this.planes){
   const a=dot(plane.n,d)
   if(Math.abs(a)<1e-14)continue
   const z=(plane.d-dot(plane.n,p))/a
   if(z>epsilon&&z<h.t){h.t=z;h.n=plane.n;h.id=plane.id}
  }
  if(simple){for(const s of this.objects)intersect(s,p,d,h);return h}
  const inv:V=[1/d[0],1/d[1],1/d[2]]
  for(let i=0;i<this.nodes.length;){
   const n=this.nodes[i]
   if(!overlaps(n,p,inv,h.t))i=n.skip
   else{if(n.primitive)intersect(n.primitive,p,d,h);i++}
  }
  return h
 }
 get size(){return this.planes.length+this.objects.length}
}
