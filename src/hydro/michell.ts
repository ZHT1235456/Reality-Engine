import {type V,sub,cross,norm} from '../math/linear.ts'
import type {Skin} from '../geometry/loft.ts'
import {wetTriangles} from './section.ts'

type Complex=[number,number]
export type Transform=(kx:number,ky:number)=>Complex
export type ThinBody={transform:Transform;z:number}
type Vertex={x:number;y:number;r:number;i:number;c:number;s:number}
type Panel={v:Vertex[];nx:number}
const node=(v:V):Vertex=>({x:v[0],y:Math.min(0,v[1]),r:0,i:0,c:0,s:0})
/** First divided difference of the exponential. Use an exprel series
 * about either end for coincident points of the projected triangle. */
function edge(a:Vertex,b:Vertex,w:Complex){
 const x=b.r-a.r,y=b.i-a.i,q=x*x+y*y
 if(q<.0004){
  let u=1,v=0
  for(let i=7;i>1;i--){
   const t=1+(x*u-y*v)/i
   v=(x*v+y*u)/i;u=t
  }
  w[0]=a.c*u-a.s*v;w[1]=a.c*v+a.s*u
 }else{
  const u=b.c-a.c,v=b.s-a.s
  w[0]=(x*u+y*v)/q;w[1]=(x*v-y*u)/q
 }
}
/** Exact integration of exp(ky·y + i kx·x) on a planar facet in
 * barycentric coordinates, using the longest complex edge as denominator. */
function second(nodes:Vertex[],out:Complex,aux:Complex){
 let a=nodes[0],b=nodes[1],c=nodes[2]
 const ab=(a.r-b.r)**2+(a.i-b.i)**2,bc=(b.r-c.r)**2+(b.i-c.i)**2,ca=(c.r-a.r)**2+(c.i-a.i)**2
 if(ab>ca&&ab>bc){b=nodes[2];c=nodes[1]}
 else if(bc>ca){a=nodes[1];b=nodes[0]}
 const x=c.r-a.r,y=c.i-a.i,q=x*x+y*y
 if(q<1e-6){
  const v=b.r-a.r,w=b.i-a.i
  // Complete homogeneous polynomials h_k(v+iw,x+iy), k=0..4.
  let h=1,j=0,p=1,r=0,s=.5,t=0,f=.5
  for(let k=1;k<=4;k++){
   const z=p*x-r*y
   r=p*y+r*x;p=z
   const H=h*v-j*w+p
   j=h*w+j*v+r;h=H;f/=k+2;s+=f*h;t+=f*j
  }
  out[0]=a.c*s-a.s*t;out[1]=a.c*t+a.s*s
  return
 }
 edge(a,b,aux);edge(b,c,out)
 const u=out[0]-aux[0],v=out[1]-aux[1]
 out[0]=(x*u+y*v)/q;out[1]=(x*v-y*u)/q
}
/** eta is half-breadth. Integral of eta_x over the center plane equals
 * -1/2 times the integral of the outward x normal over both wet sides.
 * This also includes a jump in half-breadth at a submerged transom. */
export class ThinHull{
 vertices:Vertex[]=[];panels:Panel[]=[]
 area=0
 add(mesh:Skin){
  const graph=new Map<string,Vertex>()
  const at=(x:V)=>{
   const k=x[0]+','+x[1]
   const old=graph.get(k)
   if(old)return old
   const p=node(x)
   graph.set(k,p);this.vertices.push(p)
   return p
  }
  wetTriangles(mesh,mesh.vertices.map(p=>-p[1]),(a,b,c)=>{
   const n=cross(sub(b,a),sub(c,a))
   this.area+=.5*norm(n)
   if(Math.abs(n[0])>1e-20)this.panels.push({v:[at(a),at(b),at(c)],nx:-.5*n[0]})
  })
  return this
 }
 transform:Transform=(kx,ky)=>{
  for(const v of this.vertices){
   v.r=ky*v.y;v.i=kx*v.x
   const t=Math.exp(v.r)
   v.c=t*Math.cos(v.i);v.s=t*Math.sin(v.i)
  }
  const a:Complex=[0,0],b:Complex=[0,0]
  let I=0,J=0
  for(const p of this.panels){
   second(p.v,a,b)
   I+=a[0]*p.nx;J+=a[1]*p.nx
  }
  return [I,J]
 }
}

const nodes=[.1834346424956498,.525532409916329,.7966664774136267,.9602898564975363]
const weights=[.362683783378362,.3137066458778873,.2223810344533745,.1012285362903763]
function gauss(f:(x:number)=>number,a:number,b:number){
 const mid=.5*(a+b),half=.5*(b-a)
 let r=0
 for(let j=0;j<4;j++)r+=weights[j]*(f(mid-half*nodes[j])+f(mid+half*nodes[j]))
 return half*r
}
export function integrate(f:(x:number)=>number,a:number,b:number,n:number){
 let total=0
 for(let i=0;i<n;i++)total+=gauss(f,a+(b-a)*i/n,a+(b-a)*(i+1)/n)
 return total
}
/** Deep water Michell wave resistance for steady, slender, aligned demihulls.
 * lambda=sqrt(1+s²) removes the integrable endpoint singularity.
 * kz=±k0 s lambda produces interference from transverse separation. */
export function michell(bodies:ThinBody[],length:number,speed:number,rho:number,g:number,end=20,phaseSpan=6){
 if(!(bodies.length&&length>0&&speed>0&&rho>0&&g>0&&end>0&&phaseSpan>0))throw Error('Invalid steady resistance parameters')
 const k0=g/speed**2
 const positions=bodies.map(b=>b.z),spread=Math.max(...positions)-Math.min(...positions)
 const intensity=(u:number)=>{
  const w=Math.sqrt(1+u*u),k=k0*w
  let A=0,B=0,C=0,D=0,alone=0
  for(const b of bodies){
   const [I,J]=b.transform(k,k*w),q=k*u*b.z,c=Math.cos(q),s=Math.sin(q)
   A+=I*c;B+=J*c;C+=I*s;D+=J*s;alone+=I*I+J*J
  }
  // Average of the two symmetric wave directions, including interference.
  return [w*(A*A+B*B+C*C+D*D),w*alone]
 }
 let a=0,wave=0,isolated=0,evaluations=0
 while(a<end){
  const rate=k0*(length+spread*(2*a+1))
  const b=Math.min(end,a+Math.min(.5,phaseSpan/rate))
  const mid=.5*(a+b),h=.5*(b-a)
  for(let i=0;i<4;i++){
   const x=h*nodes[i],r=intensity(mid-x),s=intensity(mid+x)
   wave+=h*weights[i]*(s[0]+r[0]);isolated+=h*weights[i]*(s[1]+r[1])
  }
  if((evaluations+=8)>2e6)throw Error('Quadrature budget exceeded at low speed')
  a=b
 }
 const k=4*rho*g*k0/Math.PI
 return {resistance:k*wave,isolated:k*isolated,interference:k*(wave-isolated),evaluations,end}
}
/** Parabolic Wigley hull, half-breadth = B/2 (1−(2x/L)²)(1−(y/T)²). */
export function wigley(L=1,B=.1,T=.0625){
 const transform:Transform=(kx,ky)=>{
  const a=.5*kx*L,p=ky*T
  const i=Math.abs(a)<.01?a*(1/3-a*a*(1/30-a*a/840)):(Math.sin(a)-a*Math.cos(a))/(a*a)
  const j=Math.abs(p)<.01?2/3+p*(-1/4+p*(1/15+p*(-1/72+p/420))):(p*p-2+2*(p+1)*Math.exp(-p))/p**3
  return [0,-2*B*T*i*j]
 }
 const area=2*L*T*integrate(x=>integrate(y=>Math.hypot(1,2*B/L*x*(1-y*y),B/T*y*(1-x*x)),0,1,4),0,1,4)
 return {area,transform}
}
export function wigleyMesh(nx:number,ny:number,L=1,B=.1,T=.0625):Skin{
 if(nx<3||ny<2)throw Error('Too few panels')
 const vertices:V[]=[],faces:number[][]=[]
 for(const side of [-1,1]){
  const base=vertices.length
  for(let i=0;i<=nx;i++)for(let j=0;j<=ny;j++){
   const u=2*i/nx-1,v=j/ny-1,a=base+i*(ny+1)+j,b=a+ny+1
   vertices.push([u*.5*L,v*T,side*.5*B*(1-u*u)*(1-v*v)])
   if(i<nx&&j<ny){
    const f=[a,b,b+1,a+1]
    if(side===-1)f.reverse()
    // Alternate diagonal to keep reflection symmetry on even grids.
    if((i+j)%2)f.push(f.shift()!)
    faces.push([f[0],f[1],f[2]],[f[0],f[2],f[3]])
   }
  }
 }
 return {vertices,faces}
}
