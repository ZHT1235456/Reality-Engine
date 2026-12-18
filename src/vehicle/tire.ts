import {soilShear,type SandPatch} from './sand-contact.ts'
import {clamp} from '../math/linear.ts'

export type Magic={B:number;C:number;D:number;E:number}
export type TireLaw={long:Magic;side:Magic;minSpeed:number;rolling:number;envelope?:'ellipse'|'direction';coupling?:{bx:number;by:number;decay?:number}}
/** Published generic constant longitudinal B,C,D,E values for comparison only.
 * No measurements of the laboratory rover tires are available. */
export const pavement={
 dry:{B:10,C:1.9,D:1,E:.97},
 wet:{B:12,C:2.3,D:.82,E:1},
 snow:{B:5,C:2,D:.3,E:1},
 ice:{B:4,C:2,D:.1,E:1}
}
export const roverTire:TireLaw={long:pavement.dry,side:{B:8,C:1.37,D:.96,E:-.4},minSpeed:.22,rolling:.018,envelope:'direction'}
export function magic(x:number,c:Magic){
 const z=c.B*x
 return c.D*Math.sin(c.C*Math.atan(z-c.E*(z-Math.atan(z))))
}
export function wheelSlip(vx:number,slipX:number,slipY:number,floor:number){
 const speed=Math.max(Math.abs(vx),floor)
 return {kappa:-slipX/speed,angle:Math.atan2(-slipY,speed),speed}
}
/** Pure curves, rescaled to a common friction ellipse. The signs oppose local slip.
 * X points forward, Y up, and Z to the right. Contact coordinates are forward and right. */
export function tireForces(law:TireLaw,load:number,friction:number,vx:number,slipX:number,slipY:number){
 const u=wheelSlip(vx,slipX,slipY,law.minSpeed)
 const normal=Math.max(0,load),limit=normal*Math.max(0,friction)
 const {bx,by,decay=0}=law.coupling??{bx:0,by:0}
 const weightX=bx?Math.hypot(1,bx*u.angle/Math.hypot(1,decay*u.kappa)):1
 let long=Math.sign(u.kappa)*Math.max(0,magic(Math.min(2,Math.abs(u.kappa)),law.long))/weightX
 let side=Math.sign(u.angle)*Math.max(0,magic(Math.abs(u.angle),law.side))/Math.hypot(1,by*u.kappa)
 // Smooth directional weighting based on the inclination of the slip vector.
 const sx=Math.abs(Math.sin(u.angle)),k=Math.abs(u.kappa)
 const wx=law.envelope==='direction'?Math.hypot(1,(k>1e-12?long/k:law.long.B*law.long.C*law.long.D)*sx/law.side.D):1
 const wy=law.envelope==='direction'?Math.hypot(1,(sx>1e-12?side/sx:law.side.B*law.side.C*law.side.D)*k/law.long.D):1
 long/=wx;side/=wy
 const factor=limit/Math.max(1,Math.hypot(long/law.long.D,side/law.side.D))
 const fx=long*factor,fy=side*factor
 const cx=Math.abs(slipX)>1e-10?-fx/slipX:factor*law.long.B*law.long.C*law.long.D/u.speed/weightX/wx
 const cy=Math.abs(slipY)>1e-10?-fy/slipY:factor*law.side.B*law.side.C*law.side.D/u.speed/wy/Math.hypot(1,by*u.kappa)
 return {...u,fx,fy,cx,cy,loss:-(fx*slipX+fy*slipY)}
}
export type TangentMass={xx:number;yy:number;xy:number}
/** Secant step for the implicit tire law, with compliance of the wheel at its contact.
 * Re-evaluated inside the multibody constraint iterations. */
export function tangentImpulse(law:TireLaw,h:number,jn:number,mu:number,vx:number,x:number,y:number,A:TangentMass,jx:number,jy:number,sand?:SandPatch){
 if(!(jn>0&&mu>0))return {x:0,y:0}
 const freeX=x-A.xx*jx-A.xy*jy,freeY=y-A.xy*jx-A.yy*jy
 let {cx,cy}=tireForces(law,jn/h,mu,vx,x,y)
 let limit=Infinity
 if(sand){
  const soil=soilShear(sand,jn/h,mu,vx,x,y,law.minSpeed)
  if(soil.limit<=0)return {x:0,y:0}
  cx=Math.min(cx,soil.cx);cy=Math.min(cy,soil.cx)
  limit=h*soil.limit
 }
 const a=1+h*cx*A.xx,b=h*cx*A.xy,c=h*cy*A.xy,d=1+h*cy*A.yy
 const u=-h*cx*freeX,v=-h*cy*freeY,den=a*d-b*c
 const rx=(d*u-b*v)/den,ry=(a*v-c*u)/den
 const limiter=Math.max(1,Math.hypot(rx/law.long.D,ry/law.side.D)/(jn*mu),sand?Math.hypot(rx,ry)/limit:0)
 return {x:rx/limiter,y:ry/limiter}
}
export function ackermann(centerAngle:number,wheelbase:number,sideZ:number){
 if(!(wheelbase>0&&Math.abs(centerAngle)<Math.PI/2))throw Error('Invalid steering geometry')
 const t=Math.tan(centerAngle)
 return Math.atan2(wheelbase*t,wheelbase+sideZ*t)
}
export function smoothSign(x:number,width=.04){return clamp(x/width,-1,1)}
