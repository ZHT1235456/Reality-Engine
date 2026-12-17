import {vec,inner,axpy,length2,SparseBuilder,type Vec} from '../math/sparse.ts'
import {principal,trace,clamp,mv,type M} from '../math/linear.ts'
import {FastElastic} from '../fem/assembly.ts'
import type {Tetrahedra} from '../fem/tetra.ts'
import {isotropic} from '../materials/database.ts'
import type {Elastic} from '../materials/constitutive.ts'

export function positiveEnergy(e:M,law:Elastic){
 const {G,lambda}=isotropic(law.E,law.nu)
 const positive=(x:number)=>Math.max(x,0)**2
 return .5*lambda*positive(trace(e))+G*principal(e).values.reduce((s,l)=>s+positive(l),0)
}
/** Small-strain hybrid AT2 on tetrahedra. Positive principal strains drive the history field.
 * The displacement solve degrades both tension and compression and cannot close a crack under contact. */
export class PhaseField{
 operator:FastElastic;solid:Tetrahedra;law:Elastic;length:number;gc:Vec;residual:number
 d:Vec;history:Vec;u:Vec
 constructor(solid:Tetrahedra,law:Elastic,ell:number,gc:number|Vec,residual=1e-6){
  this.operator=new FastElastic(solid);this.solid=solid;this.law=law;this.length=ell;this.residual=residual
  this.d=vec(solid.mass.length);this.history=vec(solid.elements.length);this.u=vec(solid.size)
  this.gc=typeof gc==='number'?this.history.map(()=>gc):gc.slice()
  if(!(ell>0&&residual>0&&residual<1&&law.nu>=0&&this.gc.length===this.history.length&&this.gc.every(x=>x>0)))throw Error('Invalid AT2 parameters')
 }
 weights(d:Vec=this.d){
  const k=this.residual
  return Float64Array.from(this.solid.elements,e=>k+(1-k)*e.nodes.reduce((s,i)=>s+(1-d[i])**2,0)/4)
 }
 matrices(H:Vec){
  const n=this.d.length,K=new SparseBuilder(n),f=vec(n),ell=this.length
  this.solid.elements.forEach((e,el)=>{
   const G=this.gc[el],h=2*H[el]*(1-this.residual),V=e.volume
   e.nodes.forEach((i,a)=>{
    f[i]+=V*h/4;K.add(i,i,V*(G/ell+h)/4)
    e.nodes.forEach((j,b)=>K.add(i,j,V*G*ell*inner(e.grad[a],e.grad[b])))
   })
  })
  return {K:K.build(),f}
 }
 damage(H:Vec,previous:Vec=this.d){
  const {K,f}=this.matrices(H),d=previous.slice()
  let delta=0
  for(let it=0;it<5000;it++){
   delta=0
   for(let i=0;i<d.length;i++){
    let row=f[i]
    for(let j=K.start[i];j<K.start[i+1];j++)row-=d[K.col[j]]*K.val[j]
    const next=clamp(d[i]+row/K.diagonal[i],previous[i],1)
    delta=Math.max(delta,Math.abs(d[i]-next));d[i]=next
   }
   if(delta<=1e-10)return {d,iterations:it+1}
  }
  throw Error('AT2 bounded solve did not converge, increment '+delta)
 }
 crackEnergy(d:Vec=this.d){
  return .5*inner(d,this.matrices(vec(this.history.length)).K.mul(d))
 }
 /** Commit only after both the damage field and the displacement subproblem converge. */
 step(f:Vec,prescribed:Map<number,number>,tol=1e-6){
  let d=this.d.slice(),u=this.u.slice()
  for(let it=0;it<250;it++){
   const r=this.operator.solve(this.law,f,prescribed,undefined,this.weights(d))
   const material=this.solid.response(r.x,{kind:'linear',...this.law})
   const H=this.history.map((h,i)=>Math.max(h,positiveEnergy(material.results[i].strain,this.law)))
   const next=this.damage(H)
   const change=length2(axpy(next.d.slice(),-1,d))/Math.sqrt(d.length)
   const motion=length2(axpy(r.x.slice(),-1,u))/Math.max(length2(r.x),1e-14)
   d=next.d.slice();u=r.x.slice()
   if(change<=tol&&motion<=tol){
    this.d=d;this.u=u;this.history=H
    const gradient=vec(u.length),factors=this.weights()
    this.solid.elements.forEach((e,i)=>e.nodes.forEach((id,j)=>{
     const t=mv(material.results[i].P,e.grad[j])
     for(let k=0;k<3;k++)gradient[3*id+k]+=e.volume*factors[i]*t[k]
    }))
    return {u,d,history:H,change,motion,iterations:it+1,material,elastic:.5*inner(u,gradient),fracture:this.crackEnergy(),reactions:axpy(gradient,-1,f)}
   }
  }
  throw Error('AT2 staggered solve did not converge. Reduce the prescribed increment.')
 }
}
