/** Real vector and SPD-system tools. All linear algebra here accumulates in Float64. */
export type Vec=Float64Array
export const vec=(n:number)=>new Float64Array(n)
export const makeDense=(n:number)=>Array.from({length:n},()=>vec(n))
export const seq=(n:number)=>Array.from({length:n},(_,i)=>i)
export function inner(x:ArrayLike<number>,y:ArrayLike<number>){
 if(x.length!==y.length)throw Error('Inner product size mismatch')
 let q=0
 for(let i=0;i<x.length;i++)q+=x[i]*y[i]
 return q
}
export const length2=(x:ArrayLike<number>)=>Math.sqrt(inner(x,x))
export function axpy(y:Vec,a:number,x:ArrayLike<number>){
 for(let i=0;i<y.length;i++)y[i]+=a*x[i]
 return y
}
export interface Operator{n:number;mul:(x:ArrayLike<number>,out?:Vec)=>Vec}
export class CSR implements Operator{
 n:number;start:Int32Array;col:Int32Array;val:Vec;diagonal:Vec
 constructor(rows:Map<number,number>[]){
  this.n=rows.length;this.start=new Int32Array(this.n+1)
  this.diagonal=vec(this.n)
  let k=0
  rows.forEach((r,i)=>{this.start[i]=k;k+=r.size})
  this.start[this.n]=k
  this.col=new Int32Array(k);this.val=vec(k)
  rows.forEach((r,i)=>{
   let j=this.start[i]
   for(const c of [...r.keys()].sort((a,b)=>a-b)){
    const v=r.get(c)!
    this.col[j]=c;this.val[j]=v;j++
    if(c===i)this.diagonal[i]=v
   }
  })
 }
 mul(x:ArrayLike<number>,out:Vec=vec(this.n)){
  if(x.length!==this.n||out.length!==this.n||x===out)throw Error('Invalid sparse product')
  for(let i=0;i<this.n;i++){
   let sum=0
   for(let k=this.start[i];k<this.start[i+1];k++)sum+=this.val[k]*x[this.col[k]]
   out[i]=sum
  }
  return out
 }
 each(f:(i:number,j:number,v:number)=>void){
  for(let i=0;i<this.n;i++)for(let k=this.start[i];k<this.start[i+1];k++)f(i,this.col[k],this.val[k])
 }
 dense(){
  const a=makeDense(this.n);this.each((i,j,v)=>a[i][j]=v);return a
 }
 submatrix(indices:number[]){
  const rev=new Int32Array(this.n).fill(-1),m=new SparseBuilder(indices.length)
  indices.forEach((i,j)=>{if(i<0||i>=this.n||rev[i]!==-1)throw Error('Invalid submatrix');rev[i]=j})
  this.each((i,j,v)=>{if(rev[i]>=0&&rev[j]>=0)m.add(rev[i],rev[j],v)})
  return m.build()
 }
}
export class SparseBuilder{
 rows:Map<number,number>[]
 constructor(n:number){this.rows=Array.from({length:n},()=>new Map())}
 add(i:number,j:number,value:number){
  if(!Number.isFinite(value)||!this.rows[i]||!this.rows[j])throw Error('Invalid entry in matrix assembly')
  if(value===0)return
  const r=this.rows[i];r.set(j,(r.get(j)??0)+value)
 }
 scatter(dof:number[],ke:ArrayLike<ArrayLike<number>>,factor=1){
  for(let i=0;i<dof.length;i++)for(let j=0;j<dof.length;j++)this.add(dof[i],dof[j],factor*ke[i][j])
 }
 plus(A:CSR,k=1){
  if(this.rows.length!==A.n)throw Error('Matrix size mismatch')
  A.each((i,j,v)=>this.add(i,j,v*k));return this
 }
 build(){return new CSR(this.rows)}
}
/** Jacobi-preconditioned conjugate gradient. Throws on negative curvature or nonconvergence. */
export function pcg(A:CSR,b:ArrayLike<number>,tol=1e-10,maxIter=4*A.n+20,start?:Vec){
 if(b.length!==A.n)throw Error('Right hand side length mismatch')
 const x=start?start.slice():vec(A.n),v=vec(A.n),r=axpy(Float64Array.from(b),-1,A.mul(x)),z=vec(A.n),p=vec(A.n)
 const norm=Math.max(length2(b),1e-30)
 let rz=0
 for(let step=0;step<=maxIter;step++){
  const err=length2(r)/norm
  if(err<=tol){
   const actual=length2(axpy(A.mul(x),-1,b))/norm
   if(actual>Math.max(10*tol,1e-8))throw Error('PCG estimated residual lost accuracy: '+actual)
   return {x,iterations:step,residual:actual}
  }
  for(let j=0;j<A.n;j++){
   if(!(A.diagonal[j]>0))throw Error('Nonpositive diagonal')
   z[j]=r[j]/A.diagonal[j]
  }
  const d=inner(z,r),beta=step?d/rz:0
  rz=d
  for(let j=0;j<A.n;j++)p[j]=z[j]+beta*p[j]
  A.mul(p,v)
  const curvature=inner(p,v)
  if(!(curvature>0))throw Error('Nonpositive curvature in PCG')
  const alpha=rz/curvature
  axpy(x,alpha,p);axpy(r,-alpha,v)
 }
 throw Error('PCG convergence limit')
}
/** Dense Cholesky factorization for repeated small-system solves. */
export function cholesky(A:CSR){
 const L=A.dense(),n=A.n
 for(let i=0;i<n;i++){
  for(let j=0;j<=i;j++){
   let v=L[i][j]
   if(Math.abs(L[j][i]-v)>1e-10*Math.max(1,Math.abs(v)))throw Error('Nonsymmetric matrix')
   for(let k=0;k<j;k++)v-=L[i][k]*L[j][k]
   if(i===j&&!(v>0))throw Error('Not positive definite')
   L[i][j]=i===j?Math.sqrt(v):v/L[j][j]
  }
 }
 return (b:ArrayLike<number>)=>{
  if(b.length!==n)throw Error('Cholesky right hand side length mismatch')
  const x=Float64Array.from(b)
  for(let i=0;i<n;i++){
   for(let j=0;j<i;j++)x[i]-=L[i][j]*x[j]
   x[i]/=L[i][i]
  }
  for(let i=n-1;i>=0;i--){
   for(let j=i+1;j<n;j++)x[i]-=L[j][i]*x[j]
   x[i]/=L[i][i]
  }
  return x
 }
}
export function prescribe(K:CSR,f:ArrayLike<number>,fixed:Map<number,number>,solver:'pcg'|'direct'='pcg'){
 const free=seq(K.n).filter(i=>!fixed.has(i)),x=vec(K.n)
 for(const [i,u] of fixed){if(!Number.isInteger(i)||i<0||i>=x.length)throw Error('Invalid prescribed index');x[i]=u}
 const rhs=axpy(Float64Array.from(f),-1,K.mul(x)),Kr=K.submatrix(free),b=Float64Array.from(free,i=>rhs[i])
 const solution=solver==='pcg'?pcg(Kr,b):{x:cholesky(Kr)(b),iterations:1,residual:0}
 free.forEach((i,j)=>x[i]=solution.x[j])
 const reactions=axpy(K.mul(x),-1,f)
 return {x,reactions,free,iterations:solution.iterations,residual:length2(free.map(i=>reactions[i]))/Math.max(length2(b),1e-30)}
}
export type Eigenpair={value:number;shape:Vec;relative:number;iterations:number}
/** Lowest K u = lambda B u modes by inverse iteration with two-pass B-orthogonalization. */
export function lowestModes(K:CSR,B:CSR,count=1,tol=1e-8){
 const solve=cholesky(K),out:Eigenpair[]=[]
 for(let m=0;m<count;m++){
  let u=Float64Array.from(seq(K.n),i=>Math.sin((i+1)*(m+1)*1.312)+Math.cos((i+1)*.557))
  for(let step=0;step<320;step++){
   const q=solve(B.mul(u))
   for(let k=0;k<2;k++)for(const prev of out)axpy(q,-inner(B.mul(prev.shape),q),prev.shape)
   const len=Math.sqrt(inner(B.mul(q),q))
   if(!(len>1e-30))throw Error('Eigenproblem lost rank')
   for(let i=0;i<u.length;i++)u[i]=q[i]/len
   const k=K.mul(u),b=B.mul(u),value=inner(u,k)/inner(u,b)
   const relative=length2(axpy(k,-value,b))/(value*length2(b))
   if(relative<tol){out.push({value,relative,shape:u,iterations:step+1});break}
   if(step===319)throw Error('Eigenpair accuracy not reached. Relative residual '+relative)
  }
 }
 return out
}
