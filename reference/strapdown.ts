import {estimateInitial,imuRest,InertialFilter} from '../src/sensors/inertial.ts'
import {type V,sub,zero,mul,conj,expQ,logQ} from '../src/math/linear.ts'
export function imuSequence(){
 return [50,100,200,400].map(hz=>({hz,seconds:2,omega:1.1,acceleration:2.8}))
}
/** Closed-form double integral of Rz(ωt) [a,0,0]. */
export function advanceAirframe(c:ReturnType<typeof imuSequence>[number]){
 const {hz,seconds:T,omega:w,acceleration:a}=c
 const u={gyro:[0,0,w] as V,accel:[a,0,0] as V}
 const filter=new InertialFilter(estimateInitial(imuRest(),0,undefined,u),zero())
 for(let i=1;i<=T*hz;i++)filter.step(i/hz,[{type:'imu',time:i/hz,value:u}])
 const x=filter.state
 const p:V=[a*(1-Math.cos(w*T))/(w*w),a*(w*T-Math.sin(w*T))/(w*w),0]
 return {hz,position:sub(x.p,p),angle:logQ(mul(conj(expQ([0,0,w*T])),x.q))}
}
