import type {Constraint} from '../constraints/contact.ts'
import {PairBlock} from '../multibody/pair.ts'
import type {Body} from '../dynamics/body.ts'
import {add,plus,scale,dot,sub,rotate,logQ,mul,conj,norm,zero,clamp,type V} from '../math/linear.ts'
import {property} from '../materials/database.ts'

/** Serial equivalent of folding tabs. Designed thresholds, not a crash certification model. */
export function crushDesign(t=.0036,b=.021,l=.012,parallel=4,serial=6){
 const section=b*t*t/6,I=section*t/2
 return {k:parallel*3*property('al6061','E')*I/(l**3*serial),
  yield:parallel*property('al6061','yield')*section/l,
  hardening:parallel*(property('al6061','uts')-property('al6061','yield'))*section/(l*.066),
  max:.066,c:130}
}
export function crushState(d:number,old:number,p:ReturnType<typeof crushDesign>){
 const offset=clamp((p.k*d-p.yield)/(p.k+p.hardening),old,p.max)
 const force=p.k*(d-offset),tangent=offset>old&&offset<p.max?p.k*p.hardening/(p.k+p.hardening):p.k
 return {offset,force,tangent,loss:offset*p.yield,energy:.5*(p.k*(d-offset)**2+p.hardening*offset*offset)}
}
export class CrushRail implements Constraint{
 a:Body;b:Body;bodies:Body[];anchor:V;p=crushDesign()
 offset=0;peak=0;travel=0;d=0;h=0;work=0;damping=0;error=0
 J=zero();target=zero();spin=zero();n=zero()
 block!:PairBlock;along!:ReturnType<PairBlock['impulse']>
 constructor(a:Body,b:Body){
  this.a=a;this.b=b;this.bodies=[a,b];this.anchor=a.local(b.p)
 }
 position(){
  const n=rotate(this.a.q,[-1,0,0]),x=this.a.world(this.anchor),r=sub(this.b.p,x)
  const d=dot(n,r)
  return {n,d,gap:plus(r,n,-d),point:plus(x,n,d)}
 }
 impactProjection(){
  return new PairBlock(this.a,this.b,this.b.p,this.b.p).impact(rotate(this.a.q,[-1,0,0]))
 }
 prepare(h:number,nominalH=h){
  const {d,gap,point,n}=this.position()
  this.d=d;this.n=n;this.h=h
  this.target=scale(gap,-.23/nominalH)
  this.spin=scale(logQ(mul(this.b.q,conj(this.a.q))),-.23/nominalH)
  this.J=zero()
  this.block=new PairBlock(this.a,this.b,point,this.b.p);this.along=this.block.impulse(n,zero())
 }
 solve(){
  const {h,p,along,n,block,d}=this
  const correction=block.needed(this.target,this.spin)
  const impulse=dot(n,add(this.J,correction.j))
  const mass=dot(n,along.j)
  // Solve the continuous, piecewise-linear scalar momentum equation.
  const solveBranch=(k:number,b:number)=>(-impulse-h*(k*d+b))/(mass+h*(p.c+h*k))
  let u=solveBranch(p.k,-p.k*this.offset)
  if(p.k*(d+h*u-this.offset)>p.yield+p.hardening*this.offset){
   const r=p.k/(p.k+p.hardening)
   u=solveBranch(r*p.hardening,r*p.yield)
   if(r*(d+h*u-p.yield/p.k)>p.max)u=solveBranch(p.k,-p.k*p.max)
  }
  const j=plus(correction.j,along.j,u)
  block.apply(j,plus(correction.m,along.m,u));this.J=add(this.J,j)
 }
 complete(h:number){
  const {d,gap}=this.position(),s=crushState(d,this.offset,this.p)
  this.travel=d;this.offset=s.offset;this.work=s.loss
  this.damping+=this.p.c*(d-this.d)**2/h
  this.error=Math.max(this.error,norm(gap));this.peak=Math.max(this.peak,-dot(this.J,this.n)/h)
 }
}
