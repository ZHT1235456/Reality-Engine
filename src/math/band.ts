import {vec,type Vec} from './sparse.ts'

/** Symmetric lower band, row-major by distance from the diagonal.
 * Solves a Dirichlet-reduced system in place in O(n b²) without pivoting.
 * Failed pivots are explicit, no diagonal regularization is introduced. */
export class SymmetricBand{
 n:number;stride:number;values:Vec;scratch:Vec
 constructor(n:number,bandwidth:number){
  if(!Number.isInteger(n)||n<1||!Number.isInteger(bandwidth)||bandwidth<0)throw Error('Invalid band storage')
  this.n=n;this.stride=bandwidth+1
  this.values=vec(n*this.stride);this.scratch=this.values.slice()
 }
 clear(){this.values.fill(0)}
 addLower(i:number,j:number,v:number){
  if(i<j||i-j>=this.stride||i>=this.n||j<0)throw Error('Index outside lower band')
  this.values[i*this.stride+i-j]+=v
 }
 mul(x:ArrayLike<number>){
  const out=vec(this.n),s=this.stride,a=this.values
  for(let i=0;i<this.n;i++){
   const offset=i*s
   out[i]+=a[offset]*x[i]
   for(let j=1;j<Math.min(i+1,s);j++){
    const v=a[offset+j]
    out[i]+=v*x[i-j];out[i-j]+=v*x[i]
   }
  }
  return out
 }
 solve(f:ArrayLike<number>,fixed:Map<number,number>){
  const n=this.n,s=this.stride,a=this.scratch,x=Float64Array.from(f),locks=new Uint8Array(n)
  if(f.length!==n)throw Error('Right hand side mismatch')
  a.set(this.values)
  for(const [i,u] of fixed){
   if(!Number.isInteger(i)||i<0||i>=n||!Number.isFinite(u))throw Error('Invalid fixed value')
   for(let d=1;d<s;d++){
    if(i>=d){x[i-d]-=u*a[i*s+d];a[i*s+d]=0}
    if(i+d<n){x[i+d]-=u*a[(i+d)*s+d];a[(i+d)*s+d]=0}
   }
   locks[i]=1;a[s*i]=1;x[i]=u
  }
  const rhs=x.slice()
  for(let i=0;i<n;i++){
   const start=Math.max(0,i+1-s),row=i*s
   for(let j=start;j<=i;j++){
    const r=j*s,off=row+i-j
    let v=a[off]
    for(let d=1;d<=j-start;d++)v-=a[off+d]*a[r+d]
    if(i===j){
     if(!(v>0&&Number.isFinite(v)))throw Error('Nonpositive band pivot at '+i)
     a[row]=Math.sqrt(v)
    }else{
     a[off]=v/a[r];x[i]-=a[off]*x[j]
    }
   }
   x[i]/=a[row]
  }
  for(let i=n-1;i>=0;i--){
   const end=Math.min(n,i+s)
   for(let j=i+1;j<end;j++)x[i]-=a[j*s+j-i]*x[j]
   x[i]/=a[i*s]
  }
  const reactions=this.mul(x)
  let err=0,ref=0
  for(let i=0;i<n;i++){
   reactions[i]-=f[i]
   if(!locks[i]){err+=reactions[i]**2;ref+=rhs[i]**2}
  }
  return {x,reactions,residual:Math.sqrt(err/Math.max(ref,1e-60)),iterations:1}
 }
}
