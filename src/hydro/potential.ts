import {type V,zero,cross,sub,add,plus,scale,Y} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'
import type {Skin} from '../geometry/loft.ts'
import type {SurfaceSpec,Mode,Patch} from './sea.ts'

/** Pressure response of one group of external triangles. In the world frame. */
export type Sheet={mesh:Skin;patch:Patch}
export type Reaction={force:V;torque:V}
type Point={p:V;D:number[]}
/** D maps a six-vector of arbitrary translational and rotational velocity
 * to a vertex velocity. For cut edges the crossing slides to keep y=0. */
function node(p:V,origin:V,edge?:V):Point{
 const [x,y,z]=sub(p,origin)
 const D=[1,0,0,0,z,-y, 0,1,0,-z,0,x, 0,0,1,y,-x,0]
 if(edge){
  const u=-edge[0]/edge[1],v=-edge[2]/edge[1]
  for(let j=0;j<6;j++){
   D[j]+=D[6+j]*u;D[12+j]+=D[6+j]*v;D[6+j]=0
  }
 }
 return {p,D}
}
type SourceNode={p:V;D:number[];dArea:number[];area:number;r:number}
type Quad=[number,number,number,number]
const triple=(a:number,w:number):Quad[]=>{
 const b=.5*(1-a)
 return [[a,b,b,w],[b,a,b,w],[b,b,a,w]]
}
const rule2=triple(2/3,1/3)
const rule4=[...triple(.108103018168070,.223381589678011),...triple(.816847572980459,.109951743655322)]
/** Derivative of the signed projection of a triangle on the horizontal plane. */
function face(a:Point,b:Point,c:Point,r:number,rule:Quad[],out:SourceNode[]){
 const x=b.p[0]-a.p[0],z=b.p[2]-a.p[2],y=c.p[0]-a.p[0],t=c.p[2]-a.p[2]
 const S=.5*(z*y-x*t)
 const dA=new Array<number>(6)
 for(let j=0;j<6;j++){
  dA[j]=.5*((b.D[12+j]-a.D[12+j])*y+z*(c.D[j]-a.D[j])-(b.D[j]-a.D[j])*t-x*(c.D[12+j]-a.D[12+j]))
 }
 if(Math.abs(S)<1e-20&&dA.every(x=>Math.abs(x)<1e-18))return
 for(const [u,v,w,weight] of rule){
  const D=new Array<number>(18),p=plus(plus(scale(a.p,u),b.p,v),c.p,w)
  for(let j=0;j<18;j++)D[j]=u*a.D[j]+v*b.D[j]+w*c.D[j]
  out.push({p,D,dArea:dA.map(z=>z*weight),area:S*weight,r})
 }
}
function nodes(mesh:Skin,origin:V,r:number,rule:Quad[],out:SourceNode[]){
 const points=mesh.vertices.map(p=>node(p,origin))
 for(const f of mesh.faces)for(let j=1;j<f.length-1;j++){
  const triangle=[points[f[0]],points[f[j]],points[f[j+1]]]
  const wet:Point[]=[]
  for(let k=0;k<3;k++){
   const a=triangle[k],b=triangle[(k+1)%3],h=a.p[1],y=b.p[1]
   if(h<0)wet.push(a)
   if((h<0)!==(y<0)){
    const v=sub(b.p,a.p)
    const p=plus(a.p,v,h/(h-y))
    p[1]=0;wet.push(node(p,origin,v))
   }
  }
  for(let k=1;k<wet.length-1;k++)face(wet[0],wet[k],wet[k+1],r,rule,out)
 }
}
type Basis={k:number;bottom:number;weight:number;G:number;dG:number}
type Fourier={i:number;j:number;filter:number;b:Basis;kx:number;kz:number}
function series(x:number,b:number,c:Vec,s:Vec){
 const t=Math.cos(x),w=Math.sin(x)
 c[b]=1;s[b]=0
 let a=1,d=0
 for(let j=1;j<=b;j++){
  const r=a*t-d*w
  d=a*w+d*t;a=r
  c[b+j]=c[b-j]=a;s[b+j]=d;s[b-j]=-d
 }
}
/** Finite-depth incident-mode projection of the displaced volume.
 * D_k = ∫_V exp(i k·x) cosh(k(y+H))/cosh(kH) dV.
 * Use its vertical primitive G with G(0)=0 as a divergence-theorem flux
 * through only the wet hull. Store the sampled linear map for its exact
 * adjoint. All quantities are recomputed when the hull moves. */
export class PanelSource{
 spec:SurfaceSpec
 basis:Basis[]=[];m:Fourier[]=[];q:SourceNode[]=[];S:Sheet[]=[]
 cache=vec(0);coefficients:Vec;cx:Vec;sx:Vec;cz:Vec;sz:Vec
 order:2|4;origin=zero()
 constructor(spec:SurfaceSpec,modes:Mode[],order:2|4=2){
  this.spec=spec;this.order=order
  this.coefficients=vec(1+2*modes.length)
  const n=2*spec.band+1
  this.cx=vec(n);this.sx=vec(n);this.cz=vec(n);this.sz=vec(n)
  const basis=new Map<number,Basis>()
  for(const q of modes){
   const d=q.i*q.i+q.j*q.j
   if(!basis.has(d)){
    const k=Math.hypot(q.kx,q.kz),bottom=Math.exp(-2*k*spec.depth)
    const b={k,bottom,weight:1/(1+bottom),G:0,dG:0}
    basis.set(d,b);this.basis.push(b)
   }
   this.m.push({i:q.i+spec.band,j:q.j+spec.band,kx:q.kx,kz:q.kz,filter:q.filter,b:basis.get(d)!})
  }
 }
 project(sheets:Sheet[],origin:V,time:number){
  const {spec:s,m,q,cx,sx,cz,sz,coefficients:c}=this
  const d=2*Math.PI/s.length,k0=1/(s.length*s.length)
  this.S=sheets;this.origin=origin
  c.fill(0);q.length=0
  for(const [r,x] of sheets.entries()){
   nodes(x.mesh,origin,r,this.order===4?rule4:rule2,q)
   c[0]+=k0*x.patch.volume
  }
  const size=4*q.length*m.length
  if(this.cache.length<size)this.cache=vec(Math.ceil(1.25*size))
  const buf=this.cache
  let at=0
  for(const a of q){
   const p=a.p
   const y=p[1]
   for(const b of this.basis){
    const u=Math.exp(b.k*y),v=u>1e-120?b.bottom/u:Math.exp(-b.k*(2*s.depth+y))
    b.dG=b.weight*(u+v)
    b.G=b.weight*(u-v-1+b.bottom)/b.k
   }
   series(d*(p[0]-s.current[0]*time),s.band,cx,sx)
   series(d*(p[2]-s.current[2]*time),s.band,cz,sz)
   let j=1
   const scale=2*k0*a.area
   for(const w of m){
    const t=w.filter*(cx[w.i]*cz[w.j]-sx[w.i]*sz[w.j])
    const u=w.filter*(sx[w.i]*cz[w.j]+cx[w.i]*sz[w.j])
    const a=w.b.G*t,b=w.b.G*u
    buf[at++]=a;buf[at++]=b;buf[at++]=w.b.dG*t;buf[at++]=w.b.dG*u
    c[j++]+=scale*a;c[j++]+=scale*b
   }
  }
  return c
 }
 /** Minus transpose of the displaced-volume derivative times ρgη.
  * The zero mode uses the exact area and flotation center. */
 reactions(state:ArrayLike<number>):Reaction[]{
  const {m,cache:v,q,spec:s,origin}=this,rg=s.rho*s.g
  if(state.length!==1+4*m.length)throw Error('Panel response and spectrum differ')
  const a=this.S.map(()=>[0,0,0,0,0,0])
  let at=0
  for(const p of q){
   let z=0,x=0,y=0,f=0,j=1
   for(const w of m){
    const c=state[j],t=state[j+1],u=v[at++],r=v[at++]
    f+=c*u+t*r
    y+=c*v[at++]+t*v[at++]
    const d=t*u-c*r
    x+=d*w.kx;z+=d*w.kz
    j+=4
   }
   const g=a[p.r],D=p.D
   for(let k=0;k<6;k++)g[k]-=rg*(p.dArea[k]*f+p.area*(D[k]*x+D[6+k]*y+D[12+k]*z))
  }
  return this.S.map(({patch},r)=>{
   const u=a[r],lift=scale(Y,rg*state[0]*patch.area)
   return {force:add([u[0],u[1],u[2]],lift),torque:add([u[3],u[4],u[5]],cross(sub(patch.flotation,origin),lift))}
  })
 }
 /** Scalar potential used to audit the virtual-work derivative. */
 potential(state:ArrayLike<number>){
  const {spec:s,coefficients:v}=this
  let f=v[0]*state[0]
  for(let i=1,j=1;i<v.length;i+=2,j+=4)f+=.5*(v[i]*state[j]+v[i+1]*state[j+1])
  return f*s.rho*s.g*s.length**2
 }
}
