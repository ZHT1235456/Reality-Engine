import {add,sub,scale,mv,mm,det,transpose,inverse,times,diag,rows,madd,row,outer,zero,axes,trace,principal,type V,type M,type Q} from '../math/linear.ts'
import {CSR,SparseBuilder,vec,seq,axpy,length2,inner,prescribe,type Vec} from '../math/sparse.ts'
import {symmetric,linearStress,mechanicalStrain,polar,contract,j2,virgin,mises,cauchy,neoHookean,mooneyRivlin,orthotropic,type Elastic,type Metal,type PlasticState,type Ortho} from '../materials/constitutive.ts'
import {isotropic} from '../materials/database.ts'
import {FastElastic} from './assembly.ts'

export type Tet=[number,number,number,number]
export type Triangle=[number,number,number]
export type TetMesh={nodes:V[];cells:Tet[]}
export type Element={nodes:Tet;volume:number;inv:M;grad:V[];dof:number[]}
export type Law=
 |({kind:'linear'|'corotated';alpha?:number}&Elastic)
 |({kind:'neo'}&Elastic)
 |({kind:'plastic';alpha?:number}&Metal)
 |{kind:'mooney';c1:number;c2:number;bulk:number}
 |{kind:'orthotropic';properties:Ortho;axes:Q}

const edges=(x:V[],[a,b,c,d]:Tet)=>transpose(rows(sub(x[b],x[a]),sub(x[c],x[a]),sub(x[d],x[a])))
export const dofs=(ids:number[])=>ids.flatMap(i=>[3*i,3*i+1,3*i+2])
export const flat=(x:V[])=>Float64Array.from(x.flat())
export const read3=(v:ArrayLike<number>,i:number):V=>[v[3*i],v[3*i+1],v[3*i+2]]
export function oriented(x:V[],ids:Tet):Tet{
 const [a,b,c,d]=ids
 if(new Set(ids).size!==4||ids.some(i=>i<0||!x[i]))throw Error('Invalid tetra connectivity')
 return det(edges(x,ids))<0?[a,c,b,d]:ids
}
export function element(x:V[],ids:Tet):Element{
 const nodes=oriented(x,ids),D=edges(x,nodes),volume=det(D)/6,inv=inverse(D)
 const a=row(inv,0),b=row(inv,1),c=row(inv,2)
 return {nodes,volume,inv,grad:[scale(add(add(a,b),c),-1),a,b,c],dof:dofs(nodes)}
}
export function regularBox(size:V,counts:V,origin:V=zero()):TetMesh{
 if(size.some(k=>!(k>0))||counts.some(k=>!(Number.isInteger(k)&&k>0)))throw Error('Invalid volume mesh size')
 const [a,b,c]=counts,nodes:V[]=[],cells:Tet[]=[]
 const id=(i:number,j:number,k:number)=>(i*(b+1)+j)*(c+1)+k
 for(let i=0;i<=a;i++)for(let j=0;j<=b;j++)for(let k=0;k<=c;k++)nodes.push(add(origin,[size[0]*i/a,size[1]*j/b,size[2]*k/c]))
 // Freudenthal subdivision sharing the same face diagonal across neighboring cells.
 for(let i=0;i<a;i++)for(let j=0;j<b;j++)for(let k=0;k<c;k++){
  const v=id(i,j,k),end=id(i+1,j+1,k+1),d=[(b+1)*(c+1),c+1,1]
  for(let p=0;p<3;p++)for(let q=0;q<3;q++)if(p!==q)cells.push(oriented(nodes,[v,v+d[p],end-d[q],end]))
 }
 return {nodes,cells}
}
const localFaces=[[1,2,3],[0,3,2],[0,1,3],[0,2,1]]
export function surface(mesh:TetMesh){
 const open=new Map<string,{face:Triangle;cell:number}>(),count=new Map<string,number>()
 mesh.cells.forEach((ids,cell)=>{
  const tet=oriented(mesh.nodes,ids)
  for(const f of localFaces){
   const face=f.map(i=>tet[i]) as Triangle,key=face.slice().sort((a,b)=>a-b).join('/')
   count.set(key,(count.get(key)??0)+1)
   if(count.get(key)!>2)throw Error('Non-manifold face '+key)
   if(open.has(key))open.delete(key)
   else open.set(key,{face,cell})
  }
 })
 return [...open.values()]
}
/** Refine marked cells by an interior node. Faces away from the interior node remain conforming. */
export function refineInterior(mesh:TetMesh,marked:Set<number>){
 const nodes=mesh.nodes.slice(),cells:Tet[]=[],parents:number[]=[]
 mesh.cells.forEach((ids,i)=>{
  if(!marked.has(i)){cells.push(ids);parents.push(i);return}
  const center=scale(ids.reduce((s,id)=>add(s,nodes[id]),zero()),.25),id=nodes.length
  nodes.push(center)
  for(const [a,b,c] of localFaces){
   cells.push(oriented(nodes,[id,ids[a],ids[b],ids[c]]));parents.push(i)
  }
 })
 return {nodes,cells,parents}
}
/** Pull back stress conjugate to U-I through C=U².
 * Anisotropic and history-dependent stresses need not commute with the stretch. */
function biotToPiola(F:M,R:M,S:M){
 const U=symmetric(mm(transpose(R),F)),{values,vectors}=principal(U)
 const vt=transpose(vectors),s=mm(mm(vt,S),vectors)
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)s[3*i+j]*=2/(values[i]+values[j])
 return mm(F,mm(mm(vectors,s),vt))
}
export function evaluate(F:M,law:Law,prior:PlasticState=virgin(),dT=0){
 const J=det(F)
 if(!(J>1e-8))throw Error('Inverted tetrahedron, reduce load increment')
 let P:M,energy=0,R=diag(1),state=prior
 let strain=symmetric(madd(F,R,-1))
 if(law.kind==='neo'||law.kind==='mooney'){
  const a=law.kind==='neo'?neoHookean(F,law):mooneyRivlin(F,law.c1,law.c2,law.bulk)
  P=a.P;energy=a.energy
  strain=times(madd(mm(transpose(F),F),diag(1),-1),.5)
 }else{
  if(law.kind!=='linear'){
   R=polar(F);strain=symmetric(madd(mm(transpose(R),F),diag(1),-1))
  }
  if('alpha' in law&&law.alpha)strain=mechanicalStrain(strain,law.alpha,dT)
  if(law.kind==='plastic'){
   const r=j2(strain,prior,law)
   P=biotToPiola(F,R,r.stress);state=r.state;energy=r.energy
  }else{
   const stress=law.kind==='orthotropic'?orthotropic(strain,law.properties,law.axes):linearStress(strain,law)
   P=law.kind==='orthotropic'?biotToPiola(F,R,stress):mm(R,stress);energy=contract(stress,strain)/2
  }
 }
 const stress=law.kind==='linear'?P:cauchy(F,P)
 return {P,energy,J,strain,stress,R,state,vm:mises(stress),volumetric:trace(strain)}
}
export type ElementResult=ReturnType<typeof evaluate>
function isotropicTangent(e:Element,law:Elastic,R:M=diag(1)){
 const {G,lambda}=isotropic(law.E,law.nu),rt=transpose(R)
 // K_ab = V R [G (g_a.g_b) I + G g_b g_a^T + lambda g_a g_b^T] R^T.
 return e.grad.map(a=>e.grad.map(b=>{
  const k=madd(madd(diag(G*inner(a,b)),outer(b,a),G),outer(a,b),lambda)
  return times(mm(mm(R,k),rt),e.volume)
 }))
}
export class Tetrahedra{
 mesh:TetMesh;elements:Element[];mass:Vec;volume:number;rho:number;size:number
 state:PlasticState[]
 constructor(mesh:TetMesh,rho:number){
  if(!(rho>0)||!mesh.cells.length)throw Error('Empty or massless solid')
  this.rho=rho;this.mesh=mesh;this.elements=mesh.cells.map(c=>element(mesh.nodes,c))
  this.volume=this.elements.reduce((s,c)=>s+c.volume,0)
  this.mass=vec(mesh.nodes.length);this.size=this.mass.length*3
  for(const e of this.elements)for(const i of e.nodes)this.mass[i]+=e.volume*rho/4
  if(this.mass.some(m=>!(m>0)))throw Error('Isolated volume node')
  this.state=this.elements.map(()=>virgin())
 }
 stiffness(law:Elastic,rotations?:M[],weights?:ArrayLike<number>){
  const K=new SparseBuilder(this.size)
  this.elements.forEach((e,idx)=>{
   const k=isotropicTangent(e,law,rotations?.[idx])
   for(let a=0;a<4;a++)for(let b=0;b<4;b++){
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)K.add(3*e.nodes[a]+i,3*e.nodes[b]+j,k[a][b][3*i+j]*(weights?.[idx]??1))
   }
  })
  return K.build()
 }
 lumpedMass(){
  const m=new SparseBuilder(this.size)
  for(let i=0;i<this.size;i++)m.add(i,i,this.mass[Math.floor(i/3)])
  return m.build()
 }
 coordinates(u:ArrayLike<number>){return this.mesh.nodes.map((x,i)=>add(x,read3(u,i)))}
 response(u:ArrayLike<number>,law:Law,dT=0){
  const displacements=this.mesh.nodes.map((_,i)=>read3(u,i))
  const x=this.mesh.nodes.map((p,i)=>add(p,displacements[i])),gradient=vec(this.size),results:ElementResult[]=[]
  let energy=0,heat=0,minJ=Infinity
  this.elements.forEach((e,i)=>{
   const F=madd(diag(1),mm(edges(displacements,e.nodes),e.inv)),r=evaluate(F,law,this.state[i],dT)
   results.push(r)
   energy+=r.energy*e.volume;heat+=r.state.heat*e.volume;minJ=Math.min(minJ,r.J)
   e.nodes.forEach((id,a)=>{
    const force=mv(r.P,e.grad[a])
    for(let j=0;j<3;j++)gradient[3*id+j]+=force[j]*e.volume
   })
  })
  return {x,energy,heat,gradient,results,minJ}
 }
 commit(r:ReturnType<Tetrahedra['response']>){this.state=r.results.map(s=>s.state)}
 recover(r:ReturnType<Tetrahedra['response']>){
  const data=this.mesh.nodes.map(()=>({vm:0,strain:0,p:0,stress:diag(0)}))
  this.elements.forEach((el,i)=>{
   const a=r.results[i]
   for(const j of el.nodes){
    const w=el.volume*this.rho/(4*this.mass[j])
    data[j].vm+=a.vm*w;data[j].strain+=Math.sqrt(contract(a.strain,a.strain))*w
    data[j].p+=a.state.p*w;data[j].stress=madd(data[j].stress,a.stress,w)
   }
  })
  return data.map(d=>{
   const {values,vectors}=principal(d.stress)
   const index=values.indexOf(Math.max(...values))
   return {...d,first:values[index],direction:mv(vectors,axes[index])}
  })
 }
 linear(f:Vec,fixed:Map<number,number>,law:Elastic){
  const result=prescribe(this.stiffness(law),f,fixed)
  return {...result,field:this.response(result.x,{...law,kind:'linear'})}
 }
 /** Variational quasi-Newton using a positive stiffness surrogate. Intended for mild strains. */
 equilibrium(f:Vec,fixed:Map<number,number>,law:Law,tangent:Elastic,start=vec(this.size),tol=1e-7,maxIter=120){
  const u=start.slice(),bc=new Map<number,number>()
  for(const [i,v] of fixed){u[i]=v;bc.set(i,0)}
  const free=seq(this.size).filter(i=>!bc.has(i))
  const K=this.stiffness(tangent)
  let r=this.response(u,law),ref=0
  const potential=(a:typeof r,x:Vec)=>a.energy+a.heat-inner(x,f)
  for(let it=0;it<=maxIter;it++){
   const residual=axpy(f.slice(),-1,r.gradient)
   const error=length2(free.map(i=>residual[i]))
   if(it===0)ref=Math.max(1e-8,error,length2(free.map(i=>f[i])))
   if(error<=tol*ref+1e-9)return {u,field:r,iterations:it,relative:error/ref}
   const du=prescribe(K,residual,bc).x
   let accepted=false
   for(let step=1;step>=1e-6;step*=.5){
    const v=axpy(u.slice(),step,du)
    if(!this.positive(v))continue
    const trial=this.response(v,law)
    if(potential(trial,v)<=potential(r,u)-.0001*step*inner(du,residual)+1e-14*Math.max(1,Math.abs(potential(r,u)))){
     u.set(v);r=trial;accepted=true;break
    }
   }
   if(!accepted)throw Error('Solid line search failed')
  }
  throw Error('Nonlinear equilibrium did not converge')
 }
 positive(u:Vec){const x=this.coordinates(u);return this.elements.every(e=>det(edges(x,e.nodes))>6*e.volume*1e-8)}
}
export class SolidDynamics{
 operator:FastElastic;solid:Tetrahedra;law:Law;tangent:Elastic;M:CSR;u:Vec;v:Vec;fixed:Map<number,number>
 field:ReturnType<Tetrahedra['response']>
 constructor(solid:Tetrahedra,law:Law,tangent:Elastic,fixed:Iterable<number>=[]){
  this.solid=solid;this.operator=new FastElastic(solid);this.law=law;this.tangent=tangent;this.M=solid.lumpedMass()
  this.u=vec(solid.size);this.v=vec(solid.size);this.fixed=new Map([...fixed].map(i=>[i,0]))
  this.field=solid.response(this.u,law)
 }
 /** Linearly implicit velocity update with frozen corotation, lumped mass and Rayleigh damping. */
 step(h:number,f:Vec,alpha=0,beta=0){
  if(!(h>0&&alpha>=0&&beta>=0))throw Error('Invalid solid step')
  const rhs=axpy(axpy(this.M.mul(this.v),h,f),-h,this.field.gradient)
  const next=this.operator.solve(this.tangent,rhs,this.fixed,this.field.results.map(r=>r.R),undefined,h*(h+beta),1+h*alpha)
  const u=axpy(this.u.slice(),h,next.x)
  const field=this.solid.response(u,this.law)
  this.solid.commit(field);this.u=u;this.v=next.x;this.field=field
  return {residual:next.residual,iterations:next.iterations,energy:field.energy+.5*inner(this.v,this.M.mul(this.v))}
 }
}

