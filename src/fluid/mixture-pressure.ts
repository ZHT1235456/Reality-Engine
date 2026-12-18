import {WALL,faces,type MAC,type Faces} from './mac.ts'
import {vec,type Vec} from '../math/sparse.ts'

/** Incompressible two-phase projection on a completely filled MAC domain.
 * beta is the reciprocal of the arithmetic density on each staggered face,
 * zero on the six stationary boundary planes. Solve for p* = dt p / dx
 * in the range of the symmetric Neumann operator. */
export class MixturePressure{
 readonly m:MAC
 readonly beta:Faces
 readonly diagonal:Vec
 readonly inverse:Vec
 readonly internal:Int32Array[]
 constructor(m:MAC){
  this.m=m
  this.beta=faces(m.n)
  this.diagonal=vec(m.n);this.inverse=vec(m.n)
  this.internal=m.pitch.map((s,d)=>d<m.dim?m.cells.filter(i=>m.kind[i-s]!==WALL):new Int32Array())
 }
 private prepare(rho:Vec){
  const {m,beta,diagonal,inverse}=this
  const {pitch:[,a,b],cells,dim}=m
  for(let d=0;d<dim;d++){
   const list=this.internal[d],s=m.pitch[d],h=beta[d]
   for(let j=0;j<list.length;j++){
    const i=list[j]
    h[i]=2/(rho[i]+rho[i-s])
   }
  }
  const [X,Y,Z]=beta
  for(let j=0;j<cells.length;j++){
   const i=cells[j]
   const t=diagonal[i]=X[i]+X[i+1]+Y[i]+Y[i+a]+Z[i]+Z[i+b]
   const prior=X[i]**2*inverse[i-1]+Y[i]**2*inverse[i-a]+Z[i]**2*inverse[i-b]
   inverse[i]=t>0?1/Math.max(.03*t,t-prior):1
  }
 }
 private precondition(){
  const {m,beta:[X,Y,Z],inverse:h}=this
  const {s:z,r,pitch:[,a,b],cells}=m
  for(let j=0;j<cells.length;j++){
   const i=cells[j]
   z[i]=(r[i]+X[i]*z[i-1]+Y[i]*z[i-a]+Z[i]*z[i-b])*h[i]
  }
  let inner=0
  for(let j=cells.length-1;j>=0;j--){
   const i=cells[j]
   z[i]+=h[i]*(X[i+1]*z[i+1]+Y[i+a]*z[i+a]+Z[i+b]*z[i+b])
   inner+=r[i]*z[i]
  }
  return inner
 }
 project(dt:number,rho:Vec,tolerance=2e-10,maxIt=220){
  if(!(dt>0&&Number.isFinite(dt)&&rho.length===this.m.n&&tolerance>0&&tolerance<1&&Number.isInteger(maxIt)&&maxIt>0))throw Error('Invalid mixture pressure solve')
  const {m,beta:[X,Y,Z],diagonal:D}=this
  const {r,s,d,q,pressure:p,cells,pitch:[,a,b],dx}=m
  this.prepare(rho)
  const n=cells.length
  let mean=0,initial=0
  p.fill(0);s.fill(0);d.fill(0)
  for(let j=0;j<n;j++){
   const i=cells[j]
   if(!(rho[i]>0&&Number.isFinite(rho[i])))throw Error('Invalid face density')
   mean+=r[i]=-dx*m.divergence(i)
  }
  mean/=n
  for(let j=0;j<n;j++){
   const i=cells[j]
   r[i]-=mean;initial+=r[i]**2
  }
  if(!Number.isFinite(initial)||Math.abs(mean)>2e-12)throw Error('Boundary flux incompatible with closed tank')
  const target=Math.max(1e-29,initial*tolerance*tolerance)
  let iterations=0,residual=initial
  let inner=this.precondition()
  d.set(s)
  while(iterations<maxIt&&residual>target){
   let den=0
   for(let j=0;j<n;j++){
    const i=cells[j]
    q[i]=D[i]*d[i]-X[i]*d[i-1]-X[i+1]*d[i+1]-Y[i]*d[i-a]-Y[i+a]*d[i+a]-Z[i]*d[i-b]-Z[i+b]*d[i+b]
    den+=q[i]*d[i]
   }
   if(!(den>0&&inner>0))throw Error('Variable pressure operator lost positive definiteness')
   const alpha=inner/den
   residual=0
   for(let j=0;j<n;j++){
    const i=cells[j]
    p[i]+=alpha*d[i];r[i]-=alpha*q[i]
    residual+=r[i]*r[i]
   }
   iterations++
   if(residual<=target)break
   const next=this.precondition(),ratio=next/inner
   for(let j=0;j<n;j++){const i=cells[j];d[i]=s[i]+ratio*d[i]}
   inner=next
  }
  if(!(residual<=target))throw Error('Variable pressure solve did not converge · '+iterations+' iterations')
  let work=0,reduction=0
  for(let k=0;k<m.dim;k++){
   const h=this.beta[k],stride=m.pitch[k],v=m.v[k],list=this.internal[k]
   for(let j=0;j<list.length;j++){
    const i=list[j],dp=p[i-stride]-p[i],dv=h[i]*dp
    work+=dp*(v[i]+.5*dv);reduction+=.5*dp*dv
    v[i]+=dv
   }
  }
  let after=0,max=0,surface=0
  const top=m.first+(m.ny-1)*a
  for(let z=0;z<m.nz;z++)for(let x=0;x<m.nx;x++)surface+=p[top+x+b*z]
  surface/=m.nx*m.nz
  for(let j=0;j<n;j++){
   const i=cells[j],div=m.divergence(i)
   after+=div*div;max=Math.max(max,Math.abs(div))
   p[i]=(p[i]-surface)*dx/dt
  }
  const relative=initial>1e-25?Math.sqrt(after/initial)*dx:0
  if(!(max*dt<1e-5&&Number.isFinite(work)))throw Error('Mixture divergence beyond step limit')
  return {initial:Math.sqrt(initial/n)/dx,after:Math.sqrt(after/n),max,iterations,relative,work:work*dx**m.dim,reduction:reduction*dx**m.dim}
 }
}
