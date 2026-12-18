import {sub,add,cross,scale,plus,mv,dot,axes,zero,type V} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'

/** Inverse effective mass of relative twist at two anchors. A 6x6 Cholesky solve avoids
 * splitting point and angular constraints for long, slender links with remote pivots. */
export class PairBlock{
 a:Body;b:Body;xa:V;xb:V;ra:V;rb:V;L=new Float64Array(36);work=new Float64Array(6)
 constructor(a:Body,b:Body,xa:V,xb:V){
  this.a=a;this.b=b;this.xa=xa;this.xb=xb;this.ra=sub(xa,a.p);this.rb=sub(xb,b.p)
  const {L,ra,rb}=this
  for(let j=0;j<6;j++){
   const impulse=j<3?axes[j]:zero(),couple=j<3?zero():axes[j-3]
   const A=mv(a.invI,add(cross(ra,impulse),couple)),B=mv(b.invI,add(cross(rb,impulse),couple))
   const v=add(scale(impulse,a.invMass+b.invMass),add(cross(A,ra),cross(B,rb)))
   for(let i=0;i<3;i++){
    L[6*i+j]=v[i];L[6*(i+3)+j]=A[i]+B[i]
   }
  }
  for(let i=0;i<6;i++)for(let j=0;j<=i;j++){
   let d=L[6*i+j]
   for(let k=0;k<j;k++)d-=L[6*i+k]*L[6*j+k]
   if(i===j&&!(d>0))throw Error('Singular coupled constraint block')
   L[6*i+j]=i===j?Math.sqrt(d):d/L[6*j+j]
  }
 }
 impulse(v:V,w:V){
  const L=this.L,x=this.work
  for(let i=0;i<6;i++){
   let s=i<3?v[i]:w[i-3]
   for(let j=0;j<i;j++)s-=L[6*i+j]*x[j]
   x[i]=s/L[6*i+i]
  }
  for(let i=5;i>=0;i--){
   let s=x[i]
   for(let j=i+1;j<6;j++)s-=L[6*j+i]*x[j]
   x[i]=s/L[6*i+i]
  }
  return {j:[x[0],x[1],x[2]] as V,m:[x[3],x[4],x[5]] as V}
 }
 needed(v:V,w:V){
  const {a,b,xa,xb}=this
  return this.impulse(sub(v,sub(b.velocityAt(xb),a.velocityAt(xa))),sub(w,sub(b.w,a.w)))
 }
 apply(j:V,m:V){
  const {a,b,ra,rb}=this
  a.v=plus(a.v,j,-a.invMass);b.v=plus(b.v,j,b.invMass)
  a.angularImpulse(scale(add(m,cross(ra,j)),-1));b.angularImpulse(add(m,cross(rb,j)))
 }
 axial(n:V){
  const {j,m}=this.impulse(zero(),n)
  return {j,m,effective:dot(n,m)}
 }
 /** Project a change of twist while preserving a free sliding mode
  * and, optionally, a free spin. The Schur complement removes exactly
  * those two impulse components. Initial rates, including a commanded
  * steering velocity, survive a zero-duration impact. */
 impact(slide:V,spin?:V){
  const {a,b,xa,xb}=this
  const v0=sub(b.velocityAt(xb),a.velocityAt(xa)),w0=sub(b.w,a.w)
  const u=this.impulse(slide,zero()),t=spin?this.impulse(zero(),spin):undefined
  const A=dot(slide,u.j),B=t?dot(slide,t.j):0,C=t?dot(spin!,t.m):1
  const det=A*C-B*B
  if(!(det>0))throw Error('冲量投影退化')
  return {solve:()=>{
   const d=this.needed(v0,w0),x=-dot(slide,d.j),y=spin?-dot(spin,d.m):0
   const r=(C*x-B*y)/det,s=(A*y-B*x)/det
   const j=plus(d.j,u.j,r),m=plus(d.m,u.m,r)
   this.apply(t?plus(j,t.j,s):j,t?plus(m,t.m,s):m)
  }}
 }
}
