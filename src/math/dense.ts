/** Row-major square, double precision matrices for small dense systems. */
import {vec,type Vec} from './sparse.ts'

export function denseProduct(matrix:ArrayLike<number>,x:ArrayLike<number>,out:Vec=vec(x.length)){
 const n=x.length
 for(let i=0;i<n;i++){
  let s=0
  for(let j=0;j<n;j++)s+=matrix[i*n+j]*x[j]
  out[i]=s
 }
 return out
}
/** A = L Lᵀ. Reuse across changes of right hand side (articulated contact rows). */
export class Factor{
 n:number;L:Vec
 constructor(n:number){this.n=n;this.L=vec(n*n)}
 factor(A:ArrayLike<number>){
  const {L,n}=this
  if(A.length!==n*n)throw Error('Dense factor dimension')
  for(let i=0;i<n;i++){
   const row=i*n
   for(let j=0;j<=i;j++){
    let a=A[row+j]
    const r=j*n
    for(let k=0;k<j;k++)a-=L[row+k]*L[r+k]
    if(i===j){
     if(!(a>1e-16))throw Error('Non-positive pivot at '+i)
     L[row+i]=Math.sqrt(a)
    }else L[row+j]=a/L[r+j]
   }
  }
  return this
 }
 solve(b:ArrayLike<number>,x:Vec=vec(this.n)){
  const {L,n}=this
  if(b.length!==n||x.length!==n)throw Error('Dense solve dimension')
  for(let i=0;i<n;i++){
   let s=b[i]
   for(let k=0;k<i;k++)s-=L[i*n+k]*x[k]
   x[i]=s/L[i*n+i]
  }
  for(let i=n-1;i>=0;i--){
   let s=x[i]
   for(let k=i+1;k<n;k++)s-=L[k*n+i]*x[k]
   x[i]=s/L[i*n+i]
  }
  return x
 }
}
