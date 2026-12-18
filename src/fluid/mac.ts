import {vec,type Vec} from '../math/sparse.ts'
import type {V} from '../math/linear.ts'

export const AIR=0,WET=1,WALL=2
export type Region={lo:V;cells:V;dx:number}
export type Faces=[Vec,Vec,Vec]
export type Projection={iterations:number;relative:number;initial:number;after:number;max:number;work:number;reduction:number}
export const faces=(n:number):Faces=>[vec(n),vec(n),vec(n)]
/**
 * Uniform staggered grid with two ghost layers. The face v[d][i] is the lower
 * face of cell i along d. A one-cell extrusion (nz=1) is plane strain flow.
 * Solids are stationary slip walls in the tank frame. Pressure is gauge Pa.
 */
export class MAC{
 spec:Region;nx:number;ny:number;nz:number;dim:number;dx:number
 pitch:V;n:number;first:number;cells:Int32Array;kind:Uint8Array
 v:Faces;jump?:Faces;pressure:Vec;phi:Vec;wet:Int32Array;count=0;diag:Vec;ic:Vec
 /** Optional internal zero-thickness faces in the two-fluid solver. */
 barrierX?:Uint8Array
 rhs:Vec;r:Vec;q:Vec;d:Vec;s:Vec
 constructor(spec:Region){
  const {cells,dx}=spec
  if(!Number.isFinite(dx)||dx<=0||!cells.every(x=>Number.isInteger(x)&&x>0)||cells[0]*cells[1]*cells[2]>8000000)throw Error('Invalid MAC domain')
  this.spec=spec;this.dx=dx
  const [nx,ny,nz]=cells
  this.nx=nx;this.ny=ny;this.nz=nz;this.dim=nz===1?2:3
  const pitch=this.pitch=[1,nx+4,(nx+4)*(ny+4)]
  const n=this.n=(nz+4)*pitch[2]
  this.first=2*(1+pitch[1]+pitch[2])
  const count=nx*ny*nz
  this.kind=new Uint8Array(n).fill(WALL)
  this.cells=new Int32Array(count);this.wet=new Int32Array(count)
  this.pressure=vec(n);this.phi=vec(n).fill(.5)
  this.diag=vec(n);this.ic=vec(n)
  this.v=faces(n)
  this.rhs=vec(n);this.r=vec(n);this.q=vec(n);this.d=vec(n);this.s=vec(n)
  let j=0
  for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
   const i=this.index(x,y,z)
   this.kind[i]=AIR;this.cells[j++]=i
  }
 }
 index(x:number,y:number,z:number){return this.first+x+this.pitch[1]*y+this.pitch[2]*z}
 coords(i:number):V{
  const a=i-this.first
  return [a%this.pitch[1],Math.floor(a/this.pitch[1])%(this.ny+4),Math.floor(a/this.pitch[2])]
 }
 center(i:number):V{
  const [x,y,z]=this.coords(i),p=this.spec.lo,h=this.dx
  return [p[0]+(x+.5)*h,p[1]+(y+.5)*h,p[2]+(z+.5)*h]
 }
 setLiquid(level:(x:number,y:number,z:number)=>number){
  for(const i of this.cells){
   if(this.kind[i]===WALL)continue
   this.phi[i]=level(...this.center(i))/this.dx
   this.kind[i]=this.phi[i]<0?WET:AIR
  }
  this.prepare()
 }
 /** Inverse distance from a wet center to the air interface, in cells. */
 weight(i:number,j:number){
  const {kind,phi}=this
  if(kind[j]===WALL)return 0
  if(kind[j]===WET)return 1
  return Math.min(10,1+Math.max(0,phi[j])/Math.max(1e-7,-phi[i]))
 }
 prepare(regularization=0){
  const {dim,pitch,kind,wet,ic,diag}=this
  this.count=0
  // LDLᵀ incomplete Cholesky on the five/seven point stencil, no fill.
  // Non-fluid entries stay zero, avoiding per-neighbor adjacency structures.
  ic.fill(0)
  for(let u=0;u<this.cells.length;u++){
   const i=this.cells[u]
   if(kind[i]!==WET)continue
   wet[this.count++]=i
   let a=0,l=0
   for(let d=0;d<dim;d++){
    const j=pitch[d]
    a+=this.weight(i,i-j)+this.weight(i,i+j);l+=ic[i-j]
   }
   a+=regularization
   diag[i]=a
   ic[i]=a>0?1/Math.max(.1*a,a-l):1
  }
 }
 /** Boundaries enforced before divergence is measured. */
 boundaries(){
  const {dim,v,kind,pitch,count,wet}=this
  for(let i=0;i<count;i++){
   const t=wet[i]
   for(let d=0;d<dim;d++){
    const j=pitch[d]
    if(kind[t-j]===WALL)v[d][t]=0
    if(kind[t+j]===WALL)v[d][t+j]=0
   }
  }
 }
 divergence(i:number){
  const [u,v,w]=this.v,p=this.pitch
  return (u[i+1]-u[i]+v[i+p[1]]-v[i]+(this.dim===3?w[i+p[2]]-w[i]:0))/this.dx
 }
 apply(x:Vec,y:Vec){
  const {wet,count,diag,pitch,dim}=this,A=pitch[1],B=pitch[2]
  for(let j=0;j<count;j++){
   const i=wet[j]
   y[i]=diag[i]*x[i]-x[i-1]-x[i+1]-x[i-A]-x[i+A]-(dim===3?x[i-B]+x[i+B]:0)
  }
 }
 precondition(){
  const {wet,count,ic,r,s,pitch,dim}=this,A=pitch[1],B=pitch[2]
  for(let j=0;j<count;j++){
   const i=wet[j]
   s[i]=(r[i]+s[i-1]+s[i-A]+(dim===3?s[i-B]:0))*ic[i]
  }
  let sigma=0
  for(let j=count-1;j>=0;j--){
   const i=wet[j]
   s[i]+=ic[i]*(s[i+1]+s[i+A]+(dim===3?s[i+B]:0))
   sigma+=s[i]*r[i]
  }
  return sigma
 }
 solve(tolerance:number,maxIt:number){
  const {wet,count,d,q,r,pressure:p,rhs,s}=this
  // Zero start selects a consistent gauge in closed liquid components. The
  // pressure gradient is unique on the range of the Neumann operator.
  d.fill(0);s.fill(0);p.fill(0)
  let norm2=0
  for(let j=0;j<count;j++){
   const i=wet[j];r[i]=rhs[i];norm2+=r[i]*r[i]
  }
  if(norm2<1e-24)return {iterations:0,relative:0}
  let sigma=this.precondition(),res=norm2
  d.set(s)
  let iter=0
  while(iter<maxIt&&res>norm2*tolerance*tolerance){
   this.apply(d,q)
   let den=0
   for(let j=0;j<count;j++){const i=wet[j];den+=d[i]*q[i]}
   if(den<=1e-30)break
   const alpha=sigma/den
   res=0
   for(let j=0;j<count;j++){
    const i=wet[j]
    p[i]+=alpha*d[i];r[i]-=alpha*q[i]
    res+=r[i]*r[i]
   }
   iter++
   if(res<=tolerance*tolerance*norm2)break
   const next=this.precondition(),beta=next/sigma
   sigma=next
   for(let j=0;j<count;j++){const i=wet[j];d[i]=s[i]+beta*d[i]}
  }
  const relative=Math.sqrt(res/norm2)
  if(!Number.isFinite(relative))throw Error('Pressure projection diverged')
  return {iterations:iter,relative}
 }
 project(dt:number,rho:number,tolerance=1e-7,maxIt=120,preserveBoundary=false):Projection{
  if(!(dt>0&&rho>0&&tolerance>0&&maxIt>0))throw Error('Invalid projection controls')
  const {dim,v,kind,pitch,count,wet,rhs,dx,pressure:p}=this
  if(!preserveBoundary)this.boundaries()
  let initial=0
  for(let j=0;j<count;j++){
   const i=wet[j],q=this.divergence(i)
   rhs[i]=-rho*dx*dx*q/dt;initial+=q*q
   if(this.jump)for(let d=0;d<dim;d++){
    const a=pitch[d],v=this.jump[d]
    if(kind[i-a]===AIR)rhs[i]+=this.weight(i,i-a)*v[i]
    if(kind[i+a]===AIR)rhs[i]+=this.weight(i,i+a)*v[i+a]
   }
  }
  const out=this.solve(tolerance,maxIt)
  let work=0,after=0,max=0,reduction=0
  const a=dt/(rho*dx)
  for(let u=0;u<count;u++){
   const i=wet[u]
   for(let d=0;d<dim;d++){
    const stride=pitch[d],l=i-stride,r=i+stride,row=v[d]
    if(kind[l]!==WALL){
     const inv=this.weight(i,l),du=a*((this.jump&&kind[l]===AIR?this.jump[d][i]:p[l])-p[i])*inv
     work+=du*(row[i]+.5*du)/inv;reduction+=du*du/inv
     row[i]+=du
    }
    if(kind[r]===AIR){
     const inv=this.weight(i,r),du=a*(p[i]-(this.jump?.[d][r]??0))*inv
     work+=du*(row[r]+.5*du)/inv;reduction+=du*du/inv
     row[r]+=du
    }
   }
  }
  for(let j=0;j<count;j++){
   const d=this.divergence(wet[j])
   after+=d*d;max=Math.max(max,Math.abs(d))
  }
  const n=Math.max(count,1),mass=rho*dx**dim
  return {...out,initial:Math.sqrt(initial/n),after:Math.sqrt(after/n),max,work:mass*work,reduction:.5*mass*reduction}
 }
 /** Traverse unique liquid faces, including open free-surface faces. */
 forFaces(visit:(d:number,index:number,left:number,right:number)=>void){
  const {kind,pitch,dim,count,wet}=this
  for(let j=0;j<count;j++){
   const i=wet[j]
   for(let d=0;d<dim;d++){
    const s=pitch[d]
    if(kind[i-s]!==WALL)visit(d,i,i-s,i)
    if(kind[i+s]===AIR)visit(d,i+s,i,i+s)
   }
  }
 }
 force(dt:number,accel:V){
  this.forFaces((d,i)=>{this.v[d][i]+=dt*accel[d]})
 }
}
