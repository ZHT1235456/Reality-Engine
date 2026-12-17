/** Local right-multiplicative attitude error. Nominal q maps body to world.
 * Error coordinates are [δp, δv, δθ, δbg, δba]. All vectors except p, v
 * and g are in the IMU axes unless a world measurement says otherwise.
 * See Solà (2017) §§5–6. Jacobian is for the midpoint map used below. */
import {type V,type M,type Q,zero,identity,rotation,rotate,unrotate,diag,mm,mv,madd,times,transpose,add,plus,scale,sub,norm,expQ,mul,conj,qnorm,logQ} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'
import {Factor} from '../math/dense.ts'

export type InertialCore={p:V;v:V;q:Q;bg:V;ba:V}
export type InertialReading={gyro:V;accel:V}
export type ImuNoise={gyro:number;accel:number;gyroWalk:number;accelWalk:number}
export type InertialState=InertialCore&{P:Vec;time:number;input:InertialReading;accepted:number;rejected:number;nis:number}
export type InertialFix=(
 |{type:'position';value:V;sigma:V;lever?:V}
 |{type:'velocity';value:V;sigma:V}
 |{type:'field';value:V;sigma:V;field:V}
 |{type:'height';value:number;sigma:number;axis:V;lever?:V}
 |{type:'distance';value:number;sigma:number;anchor:V;lever?:V}
 )&{gate?:number}
export type InertialPacket=({type:'imu';value:InertialReading}|InertialFix)&{time:number;channel?:number}
export const inertialSize=15
const N=inertialSize,S=N*N
export const inertialNoise:ImuNoise={gyro:.001,accel:.035,gyroWalk:.00012,accelWalk:.0018}
export function crossMatrix([x,y,z]:V):M{return [0,-z,y,z,0,-x,-y,x,0]}
export function rightJacobian(phi:V){
 const a=norm(phi),b=a*a,K=crossMatrix(phi)
 const c=a<.002?.5-b/24+b*b/720:(1-Math.cos(a))/b
 const d=a<.002?1/6-b/120+b*b/5040:(a-Math.sin(a))/(a*b)
 return madd(madd(diag(1),K,-c),mm(K,K),d)
}
export const imuRest=():InertialCore=>({p:zero(),v:zero(),q:identity(),bg:zero(),ba:zero()})
export function estimateInitial(x:InertialCore,time=0,sigma=[.05,.12,.04,.01,.1],input:InertialReading={gyro:zero(),accel:zero()}):InertialState{
 if(sigma.length!==5||sigma.some(q=>!(q>0&&Number.isFinite(q))))throw RangeError('Expected five positive standard deviations')
 const P=vec(S)
 for(let i=0;i<N;i++)P[(N+1)*i]=sigma[Math.floor(i/3)]**2
 return {...x,q:qnorm(x.q),time,P,input,accepted:0,rejected:0,nis:0}
}
export function differenceImu(a:InertialCore,b:InertialCore){
 return Float64Array.from([...sub(a.p,b.p),...sub(a.v,b.v),...logQ(mul(conj(b.q),a.q)),...sub(a.bg,b.bg),...sub(a.ba,b.ba)])
}
const at=(a:ArrayLike<number>,i:number):V=>[a[i],a[i+1],a[i+2]]
export function injectImu(s:InertialCore,e:ArrayLike<number>):InertialCore{
 return {p:add(s.p,at(e,0)),v:add(s.v,at(e,3)),q:qnorm(mul(s.q,expQ(at(e,6)))),bg:add(s.bg,at(e,9)),ba:add(s.ba,at(e,12))}
}
function block(F:Vec,r:number,c:number,a:M,s=1){
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)F[(r+i)*N+c+j]=s*a[3*i+j]
}
function eye(){
 const a=vec(S)
 for(let i=0;i<N;i++)a[(N+1)*i]=1
 return a
}
function covariance(A:Vec,P:Vec){
 const B=vec(S),R=vec(S)
 for(let i=0;i<S;i+=N){
  for(let k=0;k<N;k++)if(A[i+k]){
   const v=A[i+k]
   for(let j=0;j<N;j++)B[i+j]+=v*P[k*N+j]
  }
 }
 for(let i=0;i<N;i++)for(let j=0;j<=i;j++){
  let s=0
  for(let k=0;k<N;k++)s+=B[i*N+k]*A[j*N+k]
  R[i*N+j]=R[j*N+i]=s
 }
 return R
}
/** Hold body rate / specific force, evaluate world acceleration at mid-step. */
export function inertialMap(x:InertialCore,u:InertialReading,g:V,h:number){
 const f=sub(u.accel,x.ba),phi=scale(sub(u.gyro,x.bg),h)
 const mid=expQ(phi,.5),dq=expQ(phi),R=rotation(mul(x.q,mid)),a=add(mv(R,f),g)
 const next={p:plus(plus(x.p,x.v,h),a,h*h*.5),v:plus(x.v,a,h),q:qnorm(mul(x.q,dq)),bg:x.bg,ba:x.ba}
 const F=eye(),D=mm(R,crossMatrix(f)),A=mm(D,transpose(rotation(mid))),B=mm(D,rightJacobian(scale(phi,.5)))
 block(F,0,3,diag(h))
 block(F,6,6,transpose(rotation(dq)))
 block(F,6,9,rightJacobian(phi),-h)
 for(const r of [0,3]){
  const k=r===3?h:.5*h*h
  block(F,r,6,A,-k)
  block(F,r,9,B,k*h/2)
  block(F,r,12,R,-k)
 }
 return {next,F}
}
export function propagateInertial(s:InertialState,t:number,g:V,n:ImuNoise=inertialNoise):InertialState{
 const h=t-s.time
 if(!Number.isFinite(t)||h< -1e-10)throw RangeError('Inertial clock reversed')
 if(h<=0)return s
 const {next,F}=inertialMap(s,s.input,g,h),P=covariance(F,s.P)
 // The same sampled gyro noise drives velocity and angle. The first nine
 // rows of F's bias columns encode minus the input Jacobians.
 const g2=n.gyro*n.gyro/h,a2=n.accel*n.accel/h
 for(let i=0;i<9;i++)for(let j=0;j<=i;j++){
  let q=0
  for(let k=9;k<12;k++)q+=F[i*N+k]*F[j*N+k]*g2+F[i*N+k+3]*F[j*N+k+3]*a2
  P[j*N+i]=P[i*N+j]+=q
 }
 for(let j=0;j<3;j++){
  // Position variance of the stochastic acceleration integral is h³/3.
  P[j*(N+1)]+=h**3*n.accel**2/12
  P[(9+j)*(N+1)]+=h*n.gyroWalk**2
  P[(12+j)*(N+1)]+=h*n.accelWalk**2
 }
 return {...s,...next,time:t,P}
}
export function observeInertial(s:InertialCore,f:InertialFix){
 const H=vec(3*N)
 if(f.type==='field'){
  const m=unrotate(s.q,f.field)
  block(H,0,6,crossMatrix(m))
  return {H,residual:sub(f.value,m),sigma:f.sigma}
 }
 if(f.type==='velocity'){
  block(H,0,3,diag(1))
  return {H,residual:sub(f.value,s.v),sigma:f.sigma}
 }
 const arm=f.lever??zero(),point=add(s.p,rotate(s.q,arm)),D=times(mm(rotation(s.q),crossMatrix(arm)),-1)
 if(f.type==='position'){
  block(H,0,0,diag(1));block(H,0,6,D)
  return {H,residual:sub(f.value,point),sigma:f.sigma}
 }
 const delta=f.type==='height'?point:sub(point,f.anchor),r=norm(delta)
 if(f.type==='distance'&&r<1e-10)throw RangeError('Observation at anchor')
 const axis=f.type==='height'?f.axis:scale(delta,1/r)
 H.set(axis);H.set(mv(transpose(D),axis),6)
 const prediction=f.type==='height'?axis[0]*delta[0]+axis[1]*delta[1]+axis[2]*delta[2]:r
 return {H,residual:[f.value-prediction],sigma:[f.sigma]}
}
export function correctInertial(s:InertialState,f:InertialFix):InertialState{
 const {H,residual:e,sigma}=observeInertial(s,f),m=e.length
 if(sigma.some(x=>!(x>0&&Number.isFinite(x)))||e.some(x=>!Number.isFinite(x)))throw RangeError('Invalid measurement')
 const B=vec(N*m),W=vec(m*m)
 for(let i=0;i<N;i++)for(let j=0;j<m;j++){
  let a=0
  for(let k=0;k<N;k++)a+=s.P[i*N+k]*H[j*N+k]
  B[i*m+j]=a
 }
 for(let i=0;i<m;i++)for(let j=0;j<=i;j++){
  let a=i===j?sigma[i]**2:0
  for(let k=0;k<N;k++)a+=H[i*N+k]*B[k*m+j]
  W[i*m+j]=W[j*m+i]=a
 }
 const chol=new Factor(m).factor(W),u=chol.solve(e)
 let nis=0
 for(let j=0;j<m;j++)nis+=e[j]*u[j]
 if(nis>(f.gate??(m===1?25:36)))return {...s,nis,rejected:s.rejected+1}
 const K=vec(m*N),dx=vec(N),A=eye()
 for(let i=0;i<N;i++){
  const ki=chol.solve(B.subarray(i*m,(i+1)*m))
  K.set(ki,i*m)
  for(let j=0;j<m;j++){
   dx[i]+=ki[j]*e[j]
   for(let k=0;k<N;k++)A[i*N+k]-=ki[j]*H[j*N+k]
  }
 }
 // Joseph form, then transport the tangent covariance to the reset frame.
 const P=covariance(A,s.P)
 for(let i=0;i<N;i++)for(let j=0;j<=i;j++){
  let a=0
  for(let k=0;k<m;k++)a+=K[i*m+k]*K[j*m+k]*sigma[k]**2
  P[j*N+i]=P[i*N+j]+=a
 }
 const G=eye()
 block(G,6,6,rightJacobian(at(dx,6)))
 return {...s,...injectImu(s,dx),nis,P:covariance(G,P),accepted:s.accepted+1}
}
function order(a:InertialPacket,b:InertialPacket){
 const rank={imu:0,position:1,velocity:2,field:3,height:4,distance:5}
 return a.time-b.time||rank[a.type]-rank[b.type]||(a.channel??0)-(b.channel??0)
}
export class InertialFilter{
 state:InertialState;initial:InertialState;g:V;noise:ImuNoise;horizon:number
 private packets:InertialPacket[]=[];private posteriors:InertialState[]=[]
 stale=0;replays=0;duplicates=0
 constructor(s:InertialState,g:V,n:ImuNoise=inertialNoise,horizon=.5){
  if(!(horizon>0&&g.every(Number.isFinite)&&Object.values(n).every(v=>Number.isFinite(v)&&v>=0)))throw RangeError('Invalid navigation parameters')
  this.initial=this.state=s;this.g=[...g];this.noise={...n};this.horizon=horizon
 }
 step(now:number,incoming:InertialPacket[]){
  if(now<this.state.time-1e-10)throw Error('Arrival clock reversed')
  const p=this.packets,a=this.posteriors,latest=p.at(-1)
  let changed=p.length
  for(const m of incoming){
   if(!Number.isFinite(m.time)||m.time>now+1e-10)throw Error('Invalid sample time')
   if(m.time<this.initial.time-1e-10||now-m.time>this.horizon+1e-10){this.stale++;continue}
   if(m.type==='imu'&&![...m.value.gyro,...m.value.accel].every(Number.isFinite))throw Error('Invalid IMU')
   let j=p.length
   while(j&&order(p[j-1],m)>0)j--
   if(j&&order(p[j-1],m)===0){this.duplicates++;continue}
   if(latest&&order(latest,m)>0)this.replays++
   p.splice(j,0,structuredClone(m));changed=Math.min(changed,j)
  }
  for(let i=changed;i<p.length;i++){
   const m=p[i]
   const s=propagateInertial(i?a[i-1]:this.initial,m.time,this.g,this.noise)
   a[i]=m.type==='imu'?{...s,input:m.value}:correctInertial(s,m)
  }
  this.state=propagateInertial(a.at(-1)??this.initial,now,this.g,this.noise)
  let remove=0
  while(remove<p.length&&p[remove].time<now-this.horizon-1e-10)remove++
  if(remove){
   this.initial=a[remove-1]
   p.splice(0,remove);a.splice(0,remove)
  }
  return this.state
 }
 /** Diagnostic pair at the filter's sample epoch, after any rewinds so far.
  * The states are immutable references into this filter's finite history. */
 observation(type:InertialFix['type'],time:number,channel=0){
  for(let i=this.packets.length-1;i>=0;i--){
   const m=this.packets[i]
   if(m.time<time)break
   if(m.time===time&&m.type===type&&(m.channel??0)===channel){
    const prior=propagateInertial(i?this.posteriors[i-1]:this.initial,time,this.g,this.noise)
    return {prior,posterior:this.posteriors[i]}
   }
  }
 }
 get stored(){return this.packets.length}
}
