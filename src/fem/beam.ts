import {CSR,SparseBuilder,vec,seq,axpy,inner,cholesky,lowestModes,prescribe,type Vec} from '../math/sparse.ts'

export type Section={E:number;rho:number;area:number;I:number;fiber:number}
export type Support='cantilever'|'pinned'|'clamped'
export const rectangle=(width:number,height:number,E:number,rho:number):Section=>({E,rho,area:width*height,I:width*height**3/12,fiber:height/2})
export const pipeSection=(r:number,inner:number,E:number,rho:number):Section=>({E,rho,area:Math.PI*(r*r-inner*inner),I:Math.PI*(r**4-inner**4)/4,fiber:r})

/** Cubic Hermite interpolation with DOFs [u_i, theta_i, u_j, theta_j]. */
export function hermite(x:number,L:number){
 const t=x/L
 return {
  shape:[1-3*t*t+2*t**3,L*t*(1-t)**2,t*t*(3-2*t),L*t*t*(t-1)],
  slope:[6*t*(t-1)/L,1-4*t+3*t*t,6*t*(1-t)/L,3*t*t-2*t],
  curvature:[(12*t-6)/(L*L),(6*t-4)/L,(6-12*t)/(L*L),(6*t-2)/L]
 }
}
/** Exact Euler-Bernoulli element stiffness, consistent mass and unit compressive geometric stiffness. */
export function element(L:number,s:Section){
 if(!(L>0&&s.E>0&&s.I>0&&s.area>0&&s.rho>0&&s.fiber>0))throw Error('Nonpositive beam geometry')
 const r=L*L,scale=(rows:number[][],k:number)=>rows.map(row=>row.map(v=>v*k))
 return {
 K:scale([[12,6*L,-12,6*L],[6*L,4*r,-6*L,2*r],[-12,-6*L,12,-6*L],[6*L,2*r,-6*L,4*r]],s.E*s.I/L**3),
 M:scale([[156,22*L,54,-13*L],[22*L,4*r,13*L,-3*r],[54,13*L,156,-22*L],[-13*L,-3*r,-22*L,4*r]],s.rho*s.area*L/420),
 G:scale([[36,3*L,-36,3*L],[3*L,4*r,-3*L,-r],[-36,-3*L,36,-3*L],[3*L,-r,-3*L,4*r]],1/(30*L))}
}
export class Beam{
 L:number;n:number;h:number;size:number;sections:Section[]
 K:CSR;M:CSR;G:CSR;fixed:Map<number,number>;free:number[]
 constructor(L:number,n:number,s:Section|Section[],support:Support='cantilever',tipMass=0){
  if(!Number.isInteger(n)||n<1||!(tipMass>=0))throw Error('Invalid beam mesh')
  this.L=L;this.n=n;this.h=L/n;this.size=2*(n+1)
  this.sections=Array.isArray(s)?s:Array(n).fill(s)
  if(this.sections.length!==n)throw Error('Section count mismatch')
  const K=new SparseBuilder(this.size),M=new SparseBuilder(this.size),G=new SparseBuilder(this.size)
  this.sections.forEach((c,i)=>{
   const a=element(this.h,c),d=[2*i,2*i+1,2*i+2,2*i+3]
   K.scatter(d,a.K);M.scatter(d,a.M);G.scatter(d,a.G)
  })
  if(tipMass)M.add(2*n,2*n,tipMass)
  this.K=K.build();this.M=M.build();this.G=G.build()
  const fixed=support==='cantilever'?[0,1]:support==='pinned'?[0,2*n]:[0,1,2*n,2*n+1]
  this.fixed=new Map(fixed.map(i=>[i,0]))
  this.free=seq(this.size).filter(i=>!this.fixed.has(i))
 }
 expand(x:Vec){const z=vec(this.size);this.free.forEach((i,j)=>z[i]=x[j]);return z}
 reduce(x:Vec){return Float64Array.from(this.free,i=>x[i])}
 at(x:number){
  if(!(x>=0&&x<=this.L+1e-12))throw Error('Beam query outside span')
  const i=Math.min(this.n-1,Math.floor(x/this.h))
  return {i,...hermite(x-i*this.h,this.h)}
 }
 pointLoad(force:number,x=this.L,moment=0){
  const {i,shape,slope}=this.at(x),f=vec(this.size)
  for(let j=0;j<4;j++)f[2*i+j]=force*shape[j]+moment*slope[j]
  return f
 }
 uniformLoad(q:number){
  const h=this.h,f=vec(this.size)
  for(let i=0;i<this.n;i++){
   f[2*i]+=q*h/2;f[2*i+1]+=q*h*h/12;f[2*i+2]+=q*h/2;f[2*i+3]-=q*h*h/12
  }
  return f
 }
 static(f:Vec,axialForce=0){
  const K=axialForce?new SparseBuilder(this.size).plus(this.K).plus(this.G,-axialForce).build():this.K
  return prescribe(K,f,this.fixed,'direct')
 }
 section(u:Vec,x:number){
  const {i,shape,slope,curvature}=this.at(x),v=u.subarray(2*i,2*i+4),s=this.sections[i]
  const k=inner(curvature,v),e=-k*s.fiber
  return {u:inner(shape,v),slope:inner(slope,v),curvature:k,strain:e,stress:s.E*e,moment:s.E*s.I*k}
 }
 modes(count=1,buckling=false){
  const A=this.K.submatrix(this.free),B=(buckling?this.G:this.M).submatrix(this.free)
  return lowestModes(A,B,count,Math.max(1e-8,this.n**4*3e-14)).map(e=>({...e,shape:this.expand(e.shape),hz:buckling?undefined:Math.sqrt(e.value)/(2*Math.PI)}))
 }
}
/** Average-acceleration Newmark with proportional damping and a reusable factorization. */
export class Newmark{
 M:CSR;K:CSR;C:CSR;h:number;u:Vec;v:Vec;a:Vec;solve:(b:Vec)=>Vec
 factorM:(b:Vec)=>Vec
 dissipation=0;work=0;lastLoad:Vec
 constructor(M:CSR,K:CSR,h:number,alpha=0,beta=0){
  if(!(M.n===K.n&&h>0&&alpha>=0&&beta>=0))throw Error('Invalid dynamic system')
  this.h=h;this.M=M;this.K=K
  this.C=new SparseBuilder(M.n).plus(M,alpha).plus(K,beta).build()
  this.solve=cholesky(new SparseBuilder(M.n).plus(M).plus(this.C,h/2).plus(K,h*h/4).build())
  this.factorM=cholesky(M)
  this.u=vec(M.n);this.v=vec(M.n);this.a=vec(M.n);this.lastLoad=vec(M.n)
 }
 reset(u:Vec,v:Vec=vec(this.M.n),force:Vec=vec(this.M.n)){
  this.u=u.slice();this.v=v.slice()
  this.a=this.factorM(axpy(axpy(force.slice(),-1,this.K.mul(u)),-1,this.C.mul(v)))
  this.lastLoad=force.slice();this.work=0;this.dissipation=0
 }
 step(force:Vec){
  const h=this.h,up=axpy(axpy(this.u.slice(),h,this.v),h*h/4,this.a),vp=axpy(this.v.slice(),h/2,this.a)
  const a=this.solve(axpy(axpy(force.slice(),-1,this.K.mul(up)),-1,this.C.mul(vp)))
  const u=axpy(up,h*h/4,a),v=axpy(vp,h/2,a)
  const dv=axpy(v.slice(),1,this.v)
  this.dissipation+=.25*h*inner(dv,this.C.mul(dv))
  this.work+=.25*h*inner(dv,axpy(force.slice(),1,this.lastLoad))
  this.u=u;this.v=v;this.a=a;this.lastLoad=force.slice()
 }
 energy(){return .5*(inner(this.u,this.K.mul(this.u))+inner(this.v,this.M.mul(this.v)))}
}
export function beamDynamics(b:Beam,dt:number,alpha=0,beta=0){return new Newmark(b.M.submatrix(b.free),b.K.submatrix(b.free),dt,alpha,beta)}
/** Mass-normalized modal truncation. Damping is inherited from the full Rayleigh model. */
export class ModalBeam{
 beam:Beam;modes:ReturnType<Beam['modes']>;state:Newmark
 constructor(beam:Beam,num:number,dt:number,alpha=0,beta=0){
  this.beam=beam;this.modes=beam.modes(num)
  const M=new SparseBuilder(num),K=new SparseBuilder(num)
  this.modes.forEach((m,i)=>{M.add(i,i,1);K.add(i,i,m.value)})
  this.state=new Newmark(M.build(),K.build(),dt,alpha,beta)
 }
 project(x:Vec){return Float64Array.from(this.modes,m=>inner(m.shape,x))}
 expand(x:Vec){return this.modes.reduce<Vec>((sum,m,i)=>axpy(sum,x[i],m.shape),vec(this.beam.size))}
 reset(u:Vec,v=vec(this.beam.size)){this.state.reset(this.project(this.beam.M.mul(u)),this.project(this.beam.M.mul(v)))}
 step(f:Vec){this.state.step(this.project(f));return this.expand(this.state.u)}
}
