import {seq,inner,axpy,cholesky,length2,vec,type CSR,type Eigenpair,type Vec} from './sparse.ts'

/** Orthogonal Jacobi rotations on a small, symmetric projected matrix.
 * Output vectors are columns, returned from largest eigenvalue down. */
export function jacobiEigen(matrix:Vec[]){
 const a=matrix.map(r=>r.slice()),n=a.length
 if(!n||a.some(r=>r.length!==n))throw Error('Expected square projection')
 const V=seq(n).map(i=>Float64Array.from(seq(n),j=>Number(i===j)))
 for(let sweep=0;sweep<64;sweep++){
  let changes=0
  for(let p=0;p<n;p++)for(let q=p+1;q<n;q++){
   const x=a[p][q],b=a[p][p],d=a[q][q]
   if(Math.abs(x)<=4*Number.EPSILON*Math.max(Math.abs(b),Math.abs(d)))continue
   const tau=(d-b)/(2*x),t=(tau<0?-1:1)/(Math.abs(tau)+Math.hypot(tau,1))
   const c=1/Math.hypot(1,t),s=c*t
   a[p][p]=b-t*x;a[q][q]=d+t*x
   a[p][q]=a[q][p]=0
   for(let k=0;k<n;k++){
    if(k!==p&&k!==q){
     const u=a[k][p],v=a[k][q]
     a[p][k]=a[k][p]=c*u-s*v
     a[q][k]=a[k][q]=s*u+c*v
    }
    const u=V[p][k],v=V[q][k]
    V[p][k]=c*u-s*v;V[q][k]=s*u+c*v
   }
   changes++
  }
  if(!changes)return V.map((vector,i)=>({vector,value:a[i][i]})).sort((i,j)=>j.value-i.value)
 }
 throw Error('Projected eigensolver did not converge')
}

/** Inverse subspace iteration with a Rayleigh–Ritz step for SPD K and M.
 * No mode is locked before all retained modes satisfy the residual check. */
export function blockModes(K:CSR,M:CSR,count:number,tol=1e-8){
 const n=K.n,r=Math.min(n,count+3)
 if(n!==M.n||!(count>=1&&count<=n&&Number.isInteger(count)&&tol>0))throw Error('Invalid eigenproblem')
 const solve=cholesky(K)
 const normalize=(basis:Vec[])=>{
  const dual:Vec[]=[]
  for(const q of basis){
   for(let pass=0;pass<2;pass++)for(let i=0;i<dual.length;i++)axpy(q,-inner(q,dual[i]),basis[i])
   const m=M.mul(q),norm=Math.sqrt(inner(q,m))
   if(!(norm>1e-30&&Number.isFinite(norm)))throw Error('Eigenbasis lost rank')
   for(let k=0;k<n;k++){q[k]/=norm;m[k]/=norm}
   dual.push(m)
  }
  return dual
 }
 let X:Vec[]=seq(r).map(i=>Float64Array.from(seq(n),j=>Math.sin(2.357*(i+1)*(j+.5))+Math.cos(1.73*j+i)))
 let B=normalize(X),res=Infinity
 for(let it=1;it<=180;it++){
  const Y=B.map(b=>solve(b))
  const H=B.map((v,i)=>Float64Array.from(B,(w,j)=>.5*(inner(v,Y[j])+inner(w,Y[i]))))
  const eig=jacobiEigen(H)
  X=eig.map(e=>e.vector.reduce<Vec>((s,x,i)=>axpy(s,x,Y[i]),vec(n)))
  B=normalize(X)
  const modes=X.slice(0,count).map((shape,i):Eigenpair=>{
   const k=K.mul(shape),m=B[i]
   const value=1/eig[i].value
   const relative=length2(axpy(k,-value,m))/(value*length2(m))
   return {value,relative,shape,iterations:it}
  })
  res=Math.max(...modes.map(a=>a.relative))
  if(res<=tol)return modes
 }
 throw Error('Block eigenproblem residual above tolerance '+res)
}
