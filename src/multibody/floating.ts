import {vec,axpy,type Vec} from '../math/sparse.ts'
import {Factor} from '../math/dense.ts'
import {zero,axes,identity,expQ,unit,norm,norm2,qnorm,sub,add,plus,cross,mul,rotate,scale,dot,transform,mv,type V,type M,type Q} from '../math/linear.ts'
import {checkInertia} from '../dynamics/body.ts'
import type {MassPart} from '../geometry/shapes.ts'

/** Link 0 floats without a world joint. Every other entry has one local revolute joint.
 * Offset is from the parent pivot, measured in the parent's reference axes. */
export type Segment=MassPart & {name:string;parent:number;offset:V;axis:V;rest?:Q}
export type Configuration={p:V;q:Q;j:Vec}
export type ArticulatedState=Configuration & {u:Vec}
export type LinkState={
 x:V;q:Q;v:V;w:V;axis:V;a:V;alpha:V
 p:V;vc:V;ac:V;I:M
}
export type SystemPose=LinkState[]
export type Columns={ids:number[];linear:V[];angular:V[]}
export const read3=(x:ArrayLike<number>,i=0):V=>[x[i],x[i+1],x[i+2]]
export const worldPoint=(a:LinkState,x:V)=>add(a.x,rotate(a.q,x))
export const pointVelocity=(a:LinkState,p:V)=>add(a.v,cross(a.w,sub(p,a.x)))
const rAccel=(alpha:V,w:V,r:V)=>add(cross(alpha,r),cross(w,cross(w,r)))
export const configuration=(n:number):ArticulatedState=>({p:zero(),q:identity(),j:vec(n-1),u:vec(n+5)})
export const cloneState=(s:ArticulatedState):ArticulatedState=>({p:[...s.p],q:[...s.q],j:s.j.slice(),u:s.u.slice()})
export function advanceConfiguration(s:Configuration,u:ArrayLike<number>,h:number){
 s.p=plus(s.p,read3(u),h)
 s.q=qnorm(mul(expQ(read3(u,3),h),s.q))
 for(let i=0;i<s.j.length;i++)s.j[i]+=u[6+i]*h
}
/** Linear and angular components of the generalized speeds use inertial axes. */
export class FloatingTree{
 links:Segment[];n:number;paths:number[][];mass:number
 constructor(links:Segment[]){
  if(!links.length)throw Error('Missing floating root')
  this.paths=[]
  this.links=links.map((l,i)=>{
   if((i===0?l.parent!==-1:l.parent<0||l.parent>=i||norm(l.axis)<1e-12)||!Number.isInteger(l.parent)||!(l.mass>0))throw Error('Invalid articulated segment '+l.name)
   checkInertia(l.inertia)
   this.paths.push(i?[...this.paths[l.parent],i+5]:[0,1,2,3,4,5])
   return {...l,axis:i?unit(l.axis):zero()}
  })
  this.n=links.length+5
  this.mass=links.reduce((s,x)=>s+x.mass,0)
 }
 pose(s:ArticulatedState,du?:ArrayLike<number>):SystemPose{
  if(s.u.length!==this.n||s.j.length!==this.n-6||du&&du.length!==this.n)throw Error('Invalid floating tree dimensions')
  const k:SystemPose=[]
  for(let i=0;i<this.links.length;i++){
   const l=this.links[i]
   let x:V,q:Q,v:V,w:V,axis:V,a:V,alpha:V
   if(!i){
    x=s.p;q=s.q;v=read3(s.u);w=read3(s.u,3);axis=zero()
    a=du?read3(du):zero();alpha=du?read3(du,3):zero()
   }else{
    const parent=k[l.parent],r=rotate(parent.q,l.offset)
    x=add(parent.x,r)
    const base=l.rest?mul(parent.q,l.rest):parent.q
    q=mul(base,expQ(l.axis,s.j[i-1]));axis=rotate(base,l.axis)
    v=add(parent.v,cross(parent.w,r));w=plus(parent.w,axis,s.u[i+5])
    a=add(parent.a,rAccel(parent.alpha,parent.w,r))
    alpha=plus(plus(parent.alpha,cross(parent.w,axis),s.u[i+5]),axis,du?.[i+5]??0)
   }
   const d=rotate(q,l.center)
   k.push({x,q,v,w,axis,a,alpha,p:add(x,d),vc:add(v,cross(w,d)),ac:add(a,rAccel(alpha,w,d)),I:transform(l.inertia,q)})
  }
  return k
 }
 /** Sparse geometric Jacobian at a world point. */
 columns(k:SystemPose,id:number,p:V):Columns{
  const linear:V[]=[],angular:V[]=[],ids=this.paths[id]
  for(const j of ids){
   const a=j<6?axes[j%3]:k[j-5].axis
   if(j<3){linear.push(a);angular.push(zero())}
   else{
    linear.push(cross(a,sub(p,k[j<6?0:j-5].x)))
    angular.push(a)
   }
  }
  return {linear,angular,ids}
 }
 row(k:SystemPose,id:number,p:V,dir:V,out:Vec=vec(this.n),weight=1){
  const r=cross(sub(p,k[0].x),dir)
  for(let j=0;j<3;j++){out[j]+=weight*dir[j];out[j+3]+=weight*r[j]}
  for(let i=id;i>0;i=this.links[i].parent)out[i+5]+=weight*dot(k[i].axis,cross(sub(p,k[i].x),dir))
  return out
 }
 /** Hessian of kinetic energy. This construction uses only ancestors of each link. */
 matrix(k:SystemPose,out:Vec=vec(this.n*this.n)){
  out.fill(0)
  const n=this.n
  for(let i=0;i<k.length;i++){
   const {I,p}=k[i],m=this.links[i].mass
   const {linear:v,angular:w,ids}=this.columns(k,i,p)
   for(let a=0;a<ids.length;a++){
    const r=ids[a]*n,h=mv(I,w[a]),x=scale(v[a],m)
    for(let b=0;b<=a;b++)out[r+ids[b]]+=dot(x,v[b])+dot(h,w[b])
   }
  }
  for(let i=0;i<n;i++)for(let j=0;j<i;j++)out[j*n+i]=out[i*n+j]
  return out
 }
 /** Backward wrench recursion about the pivots. With no specified acceleration
  * in pose(), this gives the velocity/gravity bias. */
 inverse(k:SystemPose,gravity:V,out:Vec=vec(this.n)){
  const forces=k.map((s,i)=>scale(sub(s.ac,gravity),this.links[i].mass))
  const moments=k.map((s,i)=>add(add(mv(s.I,s.alpha),cross(s.w,mv(s.I,s.w))),cross(sub(s.p,s.x),forces[i])))
  for(let i=k.length-1;i>0;i--){
   const j=this.links[i].parent
   out[i+5]=dot(k[i].axis,moments[i])
   forces[j]=add(forces[j],forces[i])
   moments[j]=add(moments[j],add(moments[i],cross(sub(k[i].x,k[j].x),forces[i])))
  }
  out.set(forces[0]);out.set(moments[0],3)
  return out
 }
 forward(s:ArticulatedState,gravity:V,applied:Vec){
  const k=this.pose(s),r=applied.slice()
  axpy(r,-1,this.inverse(k,gravity))
  return new Factor(this.n).factor(this.matrix(k)).solve(r)
 }
 diagnostics(k:SystemPose,gravity:V){
  let kinetic=0,com=zero(),potential=0,linear=zero(),angular=zero()
  for(let i=0;i<k.length;i++){
   const a=k[i],m=this.links[i].mass,L=mv(a.I,a.w),p=scale(a.vc,m)
   com=plus(com,a.p,m/this.mass)
   kinetic+=.5*(m*norm2(a.vc)+dot(a.w,L))
   potential-=m*dot(a.p,gravity)
   linear=add(linear,p);angular=add(angular,add(L,cross(a.p,p)))
  }
  return {kinetic,potential,total:kinetic+potential,com,linear,angular,velocity:scale(linear,1/this.mass)}
 }
}
