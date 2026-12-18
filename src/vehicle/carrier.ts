import type {Body} from '../dynamics/body.ts'
import {Connection,Row} from '../multibody/joints.ts'
import {rotate,expQ,mul,conj,logQ,sub,scale,norm,dot,X,Y,Z,zero,type V} from '../math/linear.ts'
import type {WheelGuide} from './suspension.ts'

/** Hinge between the wheel and its spindle. The non-rotating brake carrier
 * takes the last angular reaction back to the chassis. It has its own
 * mass/inertia, and does not add a fictitious caliper to the spinning disk. */
export class HubBearing extends Connection{
 guide:WheelGuide
 work=0
 speed=0
 constructor(guide:WheelGuide,b:Body,pin:V){
  super(guide.wheel,b,{type:'hinge',anchor:pin,axis:rotate(b.q,Z),erp:.22})
  this.guide=guide;this.bodies.push(guide.chassis)
 }
 get error(){
  const [a,b]=this.anchors()
  return norm(sub(a,b))
 }
 override impactProjection(){
  const j=super.impactProjection()!
  const axis=rotate(this.b.q,Z)
  j.rows.push(new Row([{body:this.guide.chassis,v:zero(),w:scale(axis,-1)},{body:this.b,v:zero(),w:axis}],0))
  for(const row of j.rows)row.bias=-row.J.reduce((r,a)=>r+dot(a.v,a.body.v)+dot(a.w,a.body.w),0)
  return j
 }
 override build(){
  super.build()
  const g=this.guide,c=g.chassis,k=this.b
  const goal=mul(c.q,mul(expQ(Y,g.steer+g.toe),expQ(X,g.camber)))
  const axis=rotate(k.q,Z),err=dot(logQ(mul(k.q,conj(goal))),axis)
  this.speed=this.h>0?dot(axis,rotate(c.q,Y))*g.steerRate:0
  this.rows.push(new Row([{body:c,v:zero(),w:scale(axis,-1)},{body:k,v:zero(),w:axis}],
   (this.params.erp??0)*err/this.nominalH-this.speed))
 }
 complete(){this.work+=this.rows.at(-1)!.lambda*this.speed}
}
