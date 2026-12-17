import {clamp} from '../math/linear.ts'

export type BipedSupport={start:number;finish:number;period:number;duty:number;halfWidth:number}
/** Desired CoP for a future sequence of supports. Transfer across two feet
 * occurs during double support; the flight phase is outside the LIPM model. */
export function lateralZmp(t:number,b:BipedSupport){
 const half=.5*b.period,single=(1-b.duty)*b.period,transfer=half-single
 if(transfer<=0||t<b.start-transfer||t>=b.finish)return 0
 const index=Math.floor((t-b.start)/half)
 const u=t-b.start-index*half
 const from=index<0?0:index%2?-b.halfWidth:b.halfWidth
 const to=t+half-u>=b.finish-1e-8?0:index<0?b.halfWidth:-from
 return from+(to-from)*clamp((u-single)/transfer,0,1)
}
/** Bounded solution of z'' = omega² (z − ZMP). Split the non-causal integral
 * into stable and divergent parts. The integration window decays by exp(-8). */
export function lateralPreview(t:number,b:BipedSupport,omega:number){
 if(!Number.isFinite(b.start)||omega<.2||b.duty<=.5)return {position:0,velocity:0,capture:0,zmp:0}
 const h=Math.min(1/72,b.period/48),alpha=Math.exp(-omega*h),n=Math.ceil(8/(omega*h))
 let a=0,c=0
 for(let i=n-1;i>=0;i--){
  const dt=(i+.5)*h
  a=alpha*a+(1-alpha)*lateralZmp(t-dt,b)
  c=alpha*c+(1-alpha)*lateralZmp(t+dt,b)
 }
 return {position:.5*(a+c),velocity:omega*.5*(c-a),capture:c,zmp:lateralZmp(t,b)}
}
