import {add,plus,cross,mul,rotate,X,Z,scale,expQ,type V,type Q} from '../math/linear.ts'
import type {ContactSample} from './odometry.ts'

/** Reference kinematics only. Dimensions from Unitree's Go2 URDF. Inputs are
 * in the servo channel convention FR, FL, RR, RL. ROS coordinates transform
 * via (x,y,z) -> (x,z,-y). Angles and angular rates retain their signs. */
export function go2Foot(leg:number,j:ArrayLike<number>,dj:ArrayLike<number>,attitude:Q,gyro:V,load:number):ContactSample{
 const i=leg*3
 if(!(Number.isInteger(leg)&&leg>=0&&leg<4&&j.length>i+2&&dj.length>i+2))throw Error('Invalid go2 servo index')
 const s=leg%2?-1:1,axis=scale(Z,-1)
 const hip=mul(attitude,expQ(X,j[i])),roll=rotate(attitude,X),pitch=rotate(hip,axis)
 const r=rotate(attitude,[leg<2?.1934:-.1934,0,s*.0465])
 const d=rotate(hip,[0,0,s*.0955])
 const upper=mul(hip,expQ(axis,j[i+1])),lower=mul(upper,expQ(axis,j[i+2]))
 const a=rotate(upper,[0,-.213,0]),b=rotate(lower,[-.002,-.213,0])
 const omega=rotate(attitude,gyro)
 const w1=plus(omega,roll,dj[i]),w2=plus(w1,pitch,dj[i+1]),w=plus(w2,pitch,dj[i+2])
 const p=add(add(r,d),add(a,b)),v=add(add(cross(omega,r),cross(w1,d)),add(cross(w2,a),cross(w,b)))
 return {p,v,w,r:.022,load}
}
