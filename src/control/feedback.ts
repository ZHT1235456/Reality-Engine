import {type V,type M,clamp,dot,diag,outer,transpose,times,madd,mm,mv,scale} from '../math/linear.ts'

/** Filtered derivative of measurement (no step kick), trapezoidal integration,
 * back calculation on saturation, optional feedforward in output units. */
export class PID{
 kp:number;ki:number;kd:number;filter:number;track:number
 I=0;D=0;out=0;previous?:{e:number;y:number}
 constructor(kp:number,ki:number,kd=0,filter=.04,track=.14){
  this.kp=kp;this.ki=ki;this.kd=kd;this.filter=filter;this.track=track
  if(!(filter>=0&&track>0&&[kp,ki,kd].every(Number.isFinite)))throw RangeError('Invalid PID gains')
 }
 reset(){this.I=this.D=this.out=0;this.previous=undefined}
 update(h:number,target:number,y:number,lo=-Infinity,hi=Infinity,feed=0){
  if(!(h>0&&lo<hi&&Number.isFinite(h+target+y+feed)))throw RangeError('Invalid PID input')
  const e=target-y,a=this.previous??{e,y}
  this.D=(this.filter*this.D+y-a.y)/(this.filter+h)
  this.I+=.5*h*this.ki*(a.e+e)
  const demand=feed+this.kp*e+this.I-this.kd*this.D
  this.out=clamp(demand,lo,hi)
  if(this.ki)this.I+=(this.out-demand)*(-Math.expm1(-h/this.track))
  this.previous={e,y}
  return this.out
 }
}
export type Linear3={A:M;B:V;Q:M;R:number}
export function riccatiStep(system:Linear3,P:M){
 const {A,B,Q,R}=system,At=transpose(A),PB=mv(P,B)
 const d=R+dot(B,PB)
 if(!(d>0))throw Error('Invalid input cost')
 const K=scale(mv(At,PB),1/d)
 const closed=madd(A,outer(B,K),-1)
 const W=madd(madd(Q,times(outer(K,K),R)),mm(mm(transpose(closed),P),closed))
 return {P:times(madd(W,transpose(W)),.5),K,closed}
}
/** Discrete infinite-horizon regulator, three states and one input. */
export function lqr(system:Linear3,tolerance=2e-12){
 let P=system.Q
 for(let i=1;i<=10000;i++){
  const x=riccatiStep(system,P)
  const gap=Math.hypot(...madd(x.P,P,-1))/Math.max(1,Math.hypot(...x.P))
  if(gap<tolerance)return {...x,iterations:i,gap}
  P=x.P
 }
 throw Error('Riccati iteration did not converge')
}
/** ZOH discretization of the small-angle kinematic bicycle plus actuator.
 * Coordinates [z offset, yaw about +Y, steering angle]. Positive yaw
 * turns towards -Z. State and input penalties apply at sample instants. */
export function bicycle(u:number,h:number,L:number,fraction=.5,rate=12):Linear3{
 if(!(u>0&&h>0&&L>0&&rate>0))throw Error('Bicycle model requires forward motion')
 const s=Math.exp(-rate*h),i1=-Math.expm1(-rate*h)/rate,i2=(h-i1)/rate
 const lateral=(a:number,b:number)=>-u*fraction*a-u*u*b/L
 return {A:[1,-u*h,lateral(i1,i2),0,1,u*i1/L,0,0,s],
 B:[lateral(h-i1,.5*h*h-i2),u*(h-i1)/L,1-s],Q:diag(3,3,.23),R:1}
}
export class LineTracker{
 cached=new Map<number,V>()
 gain:V=[0,0,0];h:number;L:number;fraction:number
 constructor(h:number,L:number,fraction=.5){this.h=h;this.L=L;this.fraction=fraction}
 command(speed:number,lateral:number,yaw:number,angle:number){
  const u=clamp(Math.round(speed*2)*.5,.5,12)
  if(!this.cached.has(u))this.cached.set(u,lqr(bicycle(u,this.h,this.L,this.fraction)).K)
  this.gain=this.cached.get(u)!
  return -dot(this.gain,[lateral,yaw,angle])
 }
}
