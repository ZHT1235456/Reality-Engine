/** Small dense systems. Partial pivoting, non-destructive. */
export function solve(A:number[][],b:number[]){
 const n=b.length
 if(A.length!==n||A.some(r=>r.length!==n))throw Error('Matrix dimension mismatch')
 const a=A.map((r,i)=>[...r,b[i]])
 for(let j=0;j<n;j++){
   let p=j
   for(let i=j+1;i<n;i++)if(Math.abs(a[i][j])>Math.abs(a[p][j]))p=i
   if(Math.abs(a[p][j])<1e-30)throw Error('Singular linear system')
   ;[a[p],a[j]]=[a[j],a[p]]
   for(let i=j+1;i<n;i++){
     const f=a[i][j]/a[j][j]
     for(let k=j;k<=n;k++)a[i][k]-=f*a[j][k]
   }
 }
 const x=Array<number>(n)
 for(let i=n-1;i>=0;i--){
   let y=a[i][n]
   for(let k=i+1;k<n;k++)y-=a[i][k]*x[k]
   x[i]=y/a[i][i]
 }
 return x
}
export type ODE=(t:number,x:number[])=>number[]
const advance=(x:number[],s:number,d:number[])=>x.map((v,i)=>v+s*d[i])
export function rk4(f:ODE,t:number,x:number[],h:number){
 const a=f(t,x),b=f(t+h/2,advance(x,h/2,a)),c=f(t+h/2,advance(x,h/2,b)),d=f(t+h,advance(x,h,c))
 return x.map((v,i)=>v+h*(a[i]+2*b[i]+2*c[i]+d[i])/6)
}
export function backwardEuler(f:ODE,t:number,x:number[],h:number,tol=1e-11,maxIter=16){
 const residual=(y:number[])=>advance(y,-h,f(t+h,y)).map((v,i)=>v-x[i])
 let y=x.slice()
 for(let k=0;k<maxIter;k++){
   const r=residual(y)
   if(r.every((a,i)=>Math.abs(a)<tol*(1+Math.abs(y[i]))))return y
   const J=r.map(()=>[] as number[])
   y.forEach((v,j)=>{
    const z=y.slice(),d=1e-7*(1+Math.abs(v));z[j]+=d
    residual(z).forEach((a,i)=>J[i][j]=(a-r[i])/d)
   })
   y=advance(y,-1,solve(J,r))
 }
 throw Error('Implicit step failed to converge. Reduce step size.')
}
export function symplecticEuler(x:number[],v:number[],h:number,a:number[]){
 const w=advance(v,h,a)
 return [advance(x,h,w),w]
}
export function verlet(x:number[],v:number[],h:number,acc:(x:number[])=>number[]){
 const w=advance(v,h/2,acc(x)),y=advance(x,h,w)
 return [y,advance(w,h/2,acc(y))]
}
