import {type Vec,vec} from '../math/sparse.ts'
import {angleError} from '../control/course.ts'
export const nState=8
const N=nState
/** State order x, z, heading(+Y), vx, vz, gyro bias, specific force biases X,Z.
 * Valid near level. Units m, s, rad. Row-major covariance. */
export type Inertial2={omega:number;ax:number;az:number}
export type NoisePSD={accel:number;gyro:number;biasGyro:number;biasAccel:number}
export type Planar={time:number;x:Vec;P:Vec;input:Inertial2;rejected:number;accepted:number;nis:number}
export type Update={time:number;type:'imu'|'gps'|'wheel'|'compass';data:number[];sigma:number[]}
export const white:NoisePSD={accel:.42,gyro:.016,biasGyro:.0008,biasAccel:.12}

export function initialPlanar(x=0,z=0,yaw=0,v=0):Planar{
 const P=vec(N*N)
 for(const [j,sigma] of [.18,.18,.056,.3,.3,.024,.24,.24].entries())P[j*N+j]=sigma*sigma
 return {time:0,x:Float64Array.of(x,z,yaw,v*Math.cos(yaw),-v*Math.sin(yaw),0,0,0),
  P,input:{ax:0,az:0,omega:0},accepted:0,rejected:0,nis:0}
}
export function copyState(s:Planar):Planar{
 return {...s,x:s.x.slice(),P:s.P.slice(),input:{...s.input}}
}
function identity(){
 const m=vec(N*N)
 for(let i=0;i<N;i++)m[i*N+i]=1
 return m
}
/** y ← F P Fᵀ. The input is symmetric. Preserve bitwise symmetry. */
function sandwich(P:Vec,F:Vec){
 const m=vec(N*N)
 for(let i=0;i<N;i++)for(let j=0;j<N;j++){
  const f=F[i*N+j]
  if(f)for(let k=0;k<N;k++)m[i*N+k]+=f*P[j*N+k]
 }
 for(let i=0;i<N;i++)for(let j=0;j<=i;j++){
  let v=0
  for(let k=0;k<N;k++)v+=m[i*N+k]*F[j*N+k]
  P[i*N+j]=P[j*N+i]=v
 }
}
/** Midpoint rotation of the held acceleration and its full linearization. */
export function transition(x:Vec,u:Inertial2,h:number){
 const rate=u.omega-x[5],a=x[2]+.5*h*rate,c=Math.cos(a),s=Math.sin(a)
 const ax=u.ax-x[6],az=u.az-x[7]
 const f=[ax*c+az*s,az*c-ax*s],F=identity()
 for(let j=0;j<2;j++){
  x[j]+=h*(x[j+3]+.5*h*f[j]);x[j+3]+=h*f[j]
  F[j*N+j+3]=h
  const r=j?-f[0]:f[1],m=j?[r,-.5*h*r,s,-c]:[r,-.5*h*r,-c,-s]
  for(let k=0;k<4;k++){
   const i=k?4+k:2
   F[j*N+i]=.5*h*h*m[k];F[(j+3)*N+i]=h*m[k]
  }
 }
 x[2]=angleError(x[2]+rate*h)
 F[2*N+5]=-h
 return F
}
export function advance(s:Planar,t:number,Q:NoisePSD=white){
 const h=t-s.time
 if(h< -1e-10||!Number.isFinite(t))throw Error('Estimator clock reversed')
 if(h<=0)return
 const F=transition(s.x,s.input,h),P=s.P
 sandwich(P,F)
 // Integrated white horizontal acceleration; held heading over a short IMU interval.
 const z=Q.accel**2*h
 for(let j=0;j<2;j++){
  const v=j+3
  P[j*N+j]+=h*h*z/3;P[v*N+v]+=z
  P[j*N+v]+=.5*h*z;P[v*N+j]+=.5*h*z
  P[(6+j)*(N+1)]+=h*Q.biasAccel**2
 }
 P[2*(N+1)]+=h*Q.gyro**2;P[5*(N+1)]+=h*Q.biasGyro**2
 s.time=t
}
/** Scalar Joseph update with independent measurement errors. The innovation
 * test is per scalar channel, not the dimension of a full GPS observation. */
export function correct(s:Planar,e:number,H:Vec,sigma:number,gate=25){
 const {P,x}=s,R=sigma*sigma
 if(!(R>0&&Number.isFinite(R+e)))throw RangeError('Unusable observation')
 const K=vec(N)
 let S=R
 for(let j=0;j<N;j++){
  let y=0
  for(let k=0;k<N;k++)y+=P[j*N+k]*H[k]
  K[j]=y
  S+=H[j]*y
 }
 if(!(S>0))throw Error('Non-positive innovation covariance')
 s.nis=e*e/S
 if(s.nis>gate){s.rejected++;return false}
 s.accepted++
 const A=identity()
 for(let j=0;j<N;j++){
  K[j]/=S;x[j]+=K[j]*e
  for(let k=0;k<N;k++)A[j*N+k]-=K[j]*H[k]
 }
 x[2]=angleError(x[2])
 sandwich(P,A)
 for(let i=0;i<N;i++)for(let j=0;j<=i;j++)P[j*N+i]=P[i*N+j]+=K[i]*K[j]*R
 return true
}
function apply(s:Planar,m:Update,Q:NoisePSD){
 advance(s,m.time,Q)
 const {data:z,sigma:d}=m,{x}=s
 switch(m.type){
  case 'imu':s.input={omega:z[0],ax:z[1],az:z[2]};break
  case 'gps':
   for(const [k,i] of [0,1,3,4].entries()){
    const H=vec(N);H[i]=1
    correct(s,z[k]-x[i],H,d[k])
   }
   break
  case 'compass':{
   const H=vec(N);H[2]=1
   correct(s,angleError(z[0]-x[2]),H,d[0]);break
  }
  case 'wheel':{
   const c=Math.cos(x[2]),r=Math.sin(x[2]),H=vec(N)
   H[2]=-r*x[3]-c*x[4];H[3]=c;H[4]=-r
   correct(s,z[0]-(c*x[3]-r*x[4]),H,d[0]);break
  }
 }
}

const priority={imu:0,wheel:1,compass:2,gps:3}
function later(a:Update,b:Update){return a.time>b.time||a.time===b.time&&priority[a.type]>priority[b.type]}
/** Rewind only within the retained measurement window. Every replay starts
 * at a posterior and reuses stamped observations, never physical truth. */
export class TimelineEKF{
 private base:Planar
 private events:Update[]=[]
 private states:Planar[]=[]
 private Q:NoisePSD
 state:Planar;horizon:number;stale=0;rewound=0;duplicates=0
 constructor(first=initialPlanar(),Q:NoisePSD=white,horizon=.8){
  this.base=copyState(first);this.state=copyState(first);this.horizon=horizon;this.Q={...Q}
  if(!(horizon>0))throw RangeError('Invalid history window')
 }
 update(t:number,packets:Update[]){
  if(t<this.state.time-1e-10)throw Error('Arrival clock reversed')
  // Count only insertions that invalidate a previously computed posterior.
  // Sorting a simultaneous batch before the first evaluation is not a replay.
  const previous=this.events.at(-1)
  let start=this.events.length
  for(const v of packets){
   if(!(v.time<=t+1e-10&&Number.isFinite(v.time)&&v.data.every(Number.isFinite)))throw Error('A future or invalid packet was passed to the estimator')
   if(v.time<this.base.time-1e-10||v.time<t-this.horizon-1e-10){this.stale++;continue}
   let j=this.events.length
   while(j&&later(this.events[j-1],v))j--
   if(j&&this.events[j-1].time===v.time&&this.events[j-1].type===v.type){this.duplicates++;continue}
   if(previous&&later(previous,v))this.rewound++
   this.events.splice(j,0,{...v,data:v.data.slice(),sigma:v.sigma.slice()})
   start=Math.min(j,start)
  }
  for(let k=start;k<this.events.length;k++){
   const a=copyState(k?this.states[k-1]:this.base)
   apply(a,this.events[k],this.Q)
   this.states[k]=a
  }
  const s=this.state=copyState(this.states.at(-1)??this.base)
  advance(s,t,this.Q)
  let j=0
  while(j<this.events.length&&this.events[j].time<t-this.horizon-1e-10)j++
  if(j){
   this.base=this.states[j-1]
   this.events.splice(0,j);this.states.splice(0,j)
  }
  return s
 }
 get stored(){return this.events.length}
}
