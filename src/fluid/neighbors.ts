import {type V} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'
import type {Region} from './mac.ts'

export function wendland(q:number){return q>=1?0:(1-q)**4*(1+4*q)}
/** The coefficients multiply a kernel of support R, not a smoothing length R/2.
 * Report both continuum and lattice values to separate quadrature error. */
export function kernelNormalization(ratio:number){
 let sum=0
 const n=Math.floor(ratio)
 for(let i=-n;i<=n;i++)for(let j=-n;j<=n;j++)for(let k=-n;k<=n;k++)sum+=wendland(Math.hypot(i,j,k)/ratio)
 const continuum=21/(2*Math.PI*ratio**3)
 return {scale:1/sum,continuum,raw:sum*continuum}
}
/**
 * Sparse gradient of the dimensionless SPH summation density η = ρ / ρ₀.
 * A static wall contributes a reflected kernel, including the derivative of
 * the image w.r.t. the true particle. Edge/corner images use the same rule.
 * Each row has one 3-vector per DISTINCT particle, with the diagonal last.
 */
export class Neighbors{
 n:number;R:number;scale:number;lo:V;hi:V;dims:V
 heads:Int32Array;links:Int32Array;start:Int32Array;col:Int32Array
 eta:Vec;coeff:Vec;diag:Vec;radial:Vec
 constructor(domain:Region,n:number,ratio=2.4){
  const {lo,dx,cells}=domain
  if(!(ratio>=1.5&&ratio<=4&&dx>0&&cells.every(x=>Number.isInteger(x)&&x>=2*ratio)))throw Error('SPH needs at least two support radii per tank dimension')
  this.R=ratio*dx;this.scale=kernelNormalization(ratio).scale
  this.n=n;this.lo=lo;this.hi=lo.map((x,i)=>x+cells[i]*dx) as V
  const dim=this.dims=cells.map(c=>Math.ceil(c/ratio)+2) as V
  this.heads=new Int32Array(dim[0]*dim[1]*dim[2]);this.links=new Int32Array(n)
  this.eta=vec(n);this.diag=vec(n);this.start=new Int32Array(n+1)
  const c=Math.ceil(5*ratio**3*n)
  this.col=new Int32Array(c);this.coeff=vec(3*c);this.radial=vec(c)
 }
 grow(){
  const a=new Int32Array(2*this.col.length),b=vec(2*this.coeff.length),c=vec(a.length)
  a.set(this.col);b.set(this.coeff);c.set(this.radial)
  this.col=a;this.coeff=b;this.radial=c
 }
 build(x:Vec){
  const {heads,links,n,R,lo,hi,eta,diag,start,scale,dims}=this
  const sy=dims[0],sz=sy*dims[1],R2=R*R,inv=1/R
  heads.fill(-1)
  const key=(p:number)=>1+sy+sz+Math.floor((x[p]-lo[0])*inv)+sy*Math.floor((x[p+1]-lo[1])*inv)+sz*Math.floor((x[p+2]-lo[2])*inv)
  for(let i=0;i<n;i++){
   const cell=key(3*i)
   links[i]=heads[cell];heads[cell]=i
  }
  let at=0
  for(let i=0;i<n;i++){
   start[i]=at
   const p=i*3,a=x[p],b=x[p+1],c=x[p+2],cell=key(p)
   const A=a-lo[0]<R?lo[0]:hi[0],B=b-lo[1]<R?lo[1]:hi[1],C=c-lo[2]<R?lo[2]:hi[2]
   const mask=(Math.abs(a-A)<R?1:0)|(Math.abs(b-B)<R?2:0)|(Math.abs(c-C)<R?4:0)
   let ux=0,uy=0,uz=0,d=0,s=0
   for(let z=-sz;z<=sz;z+=sz)for(let y=-sy;y<=sy;y+=sy)for(let cx=cell+y+z-1;cx<=cell+y+z+1;cx++){
    for(let j=heads[cx];j>=0;j=links[j]){
     const r=3*j,X=x[r],Y=x[r+1],Z=x[r+2],dx=a-X,dy=b-Y,dz=c-Z
     if(dx*dx+dy*dy+dz*dz>=R2)continue
     let u=0,v=0,w=0,radial=0
     for(let m=mask;;m=(m-1)&mask){
      const bx=m&1?a+X-2*A:dx,by=m&2?b+Y-2*B:dy,bz=m&4?c+Z-2*C:dz
      const r2=bx*bx+by*by+bz*bz
      if(r2<R2){
       const q=Math.sqrt(r2)*inv,t=1-q,t3=scale*t*t*t,g=-20*t3/R2
       s+=t3*t*(1+4*q)
       ux+=g*bx;uy+=g*by;uz+=g*bz
       u+=(m&1?g:-g)*bx;v+=(m&2?g:-g)*by;w+=(m&4?g:-g)*bz
       if(!m)radial=g
      }
      if(!m)break
     }
     if(i===j){ux+=u;uy+=v;uz+=w;continue}
     if(at>=this.col.length)this.grow()
     this.col[at]=r;this.radial[at]=radial
     this.coeff[at*3]=u;this.coeff[at*3+1]=v;this.coeff[at*3+2]=w
     d+=u*u+v*v+w*w;at++
    }
   }
   if(at>=this.col.length)this.grow()
   this.col[at]=p;this.radial[at]=0
   this.coeff[at*3]=ux;this.coeff[at*3+1]=uy;this.coeff[at*3+2]=uz;at++
   eta[i]=s;diag[i]=d+ux*ux+uy*uy+uz*uz
  }
  start[n]=at
 }
 rate(i:number,v:Vec){
  const {start,col,coeff:g}=this
  let d=0
  for(let a=start[i];a<start[i+1];a++){
   const r=col[a],b=3*a
   d+=g[b]*v[r]+g[b+1]*v[r+1]+g[b+2]*v[r+2]
  }
  return d
 }
 accumulate(i:number,weight:number,out:Vec){
  const {start,col,coeff:g}=this
  for(let a=start[i];a<start[i+1];a++){
   const r=col[a],b=3*a
   out[r]+=g[b]*weight;out[r+1]+=g[b+1]*weight;out[r+2]+=g[b+2]*weight
  }
 }
 /** Central viscous pairs exchange equal/opposite impulses. Stationary slip
  * walls do no tangential work. The curl estimate uses true neighbors only. */
 transport(x:Vec,v:Vec,nu:number,acc:Vec,curl:Vec){
  const {n,col,radial,start,R}=this
  acc.fill(0);curl.fill(0)
  for(let i=0;i<n;i++){
   const p=3*i,a=x[p],b=x[p+1],c=x[p+2],u=v[p],w=v[p+1],z=v[p+2]
   let r=0,s=0,t=0
   for(let j=start[i];j<start[i+1]-1;j++){
    const q=col[j],dx=a-x[q],dy=b-x[q+1],dz=c-x[q+2],du=u-v[q],dv=w-v[q+1],dw=z-v[q+2]
    const g=radial[j]
    r+=g*(dv*dz-dw*dy);s+=g*(dw*dx-du*dz);t+=g*(du*dy-dv*dx)
    if(q>p&&nu){
     const F=10*nu*g*(du*dx+dv*dy+dw*dz)/(dx*dx+dy*dy+dz*dz+.0025*R*R)
     acc[p]+=F*dx;acc[p+1]+=F*dy;acc[p+2]+=F*dz
     acc[q]-=F*dx;acc[q+1]-=F*dy;acc[q+2]-=F*dz
    }
   }
   curl[i]=Math.sqrt(r*r+s*s+t*t)
  }
 }
}
