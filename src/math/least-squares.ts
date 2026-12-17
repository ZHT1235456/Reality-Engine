import {Factor} from './dense.ts'
import {clamp} from './linear.ts'

export type Variable={name:string;min:number;start:number;max:number}
export type FitOptions={iterations:number;lambda:number;gradientStep:number;tol:number;huber:number}
type System={residual:Float64Array;cost:number}
const defaults:FitOptions={iterations:32,lambda:.05,gradientStep:1e-5,tol:1e-8,huber:Infinity}

/** Projected Levenberg-Marquardt on box-normalized variables. Tangents by
 * forward finite differences. Frozen Huber weights within each solve.
 * Components at a bound with outward gradient are removed from the solve. */
export function leastSquares(vars:Variable[],compute:(x:number[])=>Float64Array,opts:Partial<FitOptions>={}){
 const n=vars.length,{iterations,lambda,gradientStep:h,tol,huber}= {...defaults,...opts}
 if(!n||!(h>0&&h<.5&&lambda>0&&iterations>0&&huber>0)||vars.some(v=>!(v.min<=v.start&&v.start<=v.max&&v.min<v.max)))throw Error('Invalid least-squares bounds')
 let x=vars.map(v=>(v.start-v.min)/(v.max-v.min))
 const decode=(u:number[])=>u.map((a,i)=>vars[i].min+(vars[i].max-vars[i].min)*a)
 const evaluate=(u:number[]):System=>{
  const residual=compute(decode(u))
  let cost=0
  for(const r of residual){
   const a=Math.abs(r)
   cost+=a<=huber?r*r:huber*(2*a-huber)
  }
  if(!residual.length||!Number.isFinite(cost))throw Error('No finite residual at iterate')
  return {cost,residual}
 }
 let sys=evaluate(x),calls=1,mu=lambda
 const trace=[sys.cost]
 const F=new Factor(n),m=sys.residual.length
 const J=Array.from({length:n},()=>new Float64Array(m))
 const A=new Float64Array(n*n),rhs=new Float64Array(n)
 let reason='iterations'
 for(let iter=0;iter<iterations;iter++){
  A.fill(0);rhs.fill(0)
  const r=sys.residual
  for(let i=0;i<n;i++){
   const z=x.slice(),d=x[i]+h<=1?h:-h
   z[i]+=d
   const q=evaluate(z).residual
   calls++
   if(q.length!==m)throw Error('Variable residual size')
   const col=J[i]
   for(let j=0;j<m;j++)col[j]=(q[j]-r[j])/d
  }
  for(let k=0;k<m;k++){
   const a=Math.abs(r[k]),w=a<=huber?1:huber/a
   for(let i=0;i<n;i++){
    const g=w*J[i][k]
    rhs[i]-=g*r[k]
    for(let j=0;j<=i;j++)A[i*n+j]+=g*J[j][k]
   }
  }
  for(let i=0;i<n;i++){
   for(let j=0;j<i;j++)A[j*n+i]=A[i*n+j]
  }
  for(let i=0;i<n;i++)if(x[i]<=0&&rhs[i]<0||x[i]>=1&&rhs[i]>0){
   rhs[i]=0
   for(let j=0;j<n;j++)A[i*n+j]=A[j*n+i]=0
   A[i*n+i]=1
  }
  let success=false
  const last=sys.cost
  for(let back=0;back<16;back++){
   const B=A.slice()
   for(let i=0;i<n;i++)B[i*n+i]+=mu*Math.max(A[i*n+i],1e-7)
   const delta=F.factor(B).solve(rhs)
   const y=x.map((a,i)=>clamp(a+delta[i],0,1))
   if(y.every((v,i)=>Math.abs(v-x[i])<=1e-12))break
   calls++
   const trial=evaluate(y)
   if(trial.cost<last){
    success=true;x=y;sys=trial;trace.push(sys.cost)
    mu=Math.max(mu*.32,1e-11)
    break
   }
   mu=Math.min(mu*5,1e10)
  }
  if(!success){reason='stationary';break}
  if(last-sys.cost<=tol*Math.max(last,1e-14)){reason='relative';break}
 }
 const values=decode(x)
 return {values,cost:sys.cost,calls,trace,reason,active:vars.filter((_,i)=>x[i]===1||x[i]===0).map(v=>v.name)}
}
