import {separation,fractureEnergy} from './fracture.ts'
import {property} from '../materials/database.ts'
import {PairBlock} from '../multibody/pair.ts'
import {Connection} from '../multibody/joints.ts'
import {dot,cross,plus,sub,rotate,scale,norm,type V} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'

export type Flexure={
 stiffness:number;yieldMoment:number;ultimateMoment:number;plasticLimit:number
 fractureWork:number;sectionModulus:number;area:number;damping:number
}
export type HingeState={permanent:number;accumulated:number;opening:number;plasticDissipation:number;crackDissipation:number}
export const freshHinge=():HingeState=>({permanent:0,accumulated:0,opening:0,plasticDissipation:0,crackDissipation:0})
/** Equivalent end compliance, maximum-fiber stress and assumed localization length.
 * A coupon elongation and TL toughness are used as engineering proxies, not fitted joint data. */
export function aluminumFlexure(I:number,c:number,area:number,effectiveLength:number,localization:number,damping:number):Flexure{
 const E=property('al6061','E'),fy=property('al6061','yield'),fu=property('al6061','uts')
 const p=property('al6061','failureStrain')-fu/E,Z=I/c
 const Gc=fractureEnergy(property('al6061','Kic'),E,property('al6061','nu'))
 if(!(area>0&&Z>0&&c>0&&effectiveLength>0&&localization>0&&damping>=0))throw Error('Invalid flexure')
 return {stiffness:E*I/effectiveLength,yieldMoment:fy*Z,ultimateMoment:fu*Z,plasticLimit:p*localization/c,
  fractureWork:Gc*area,sectionModulus:Z,area,damping}
}
export function bending(theta:number,old:HingeState,m:Flexure){
 const k=m.stiffness,Y=m.yieldMoment,peak=m.ultimateMoment,H=(peak-Y)/m.plasticLimit
 const trial=k*(theta-old.permanent)
 const dp=Math.min(m.plasticLimit-old.accumulated,Math.max(0,(Math.abs(trial)-Y-H*old.accumulated)/(k+H)))
 const p=old.accumulated+dp
 const permanent=old.permanent+Math.sign(trial)*dp,delta=theta-permanent
 const cohesion={k,peak,work:.5*peak*peak/k+m.fractureWork}
 const crack=separation(Math.abs(delta),old.opening,cohesion)
 const moment=crack.stiffness*delta
 const tangent=crack.failed?0:crack.d&&Math.abs(delta)>old.opening?-peak/(crack.end-crack.init):dp>0?k*H/(k+H):crack.stiffness
 const state:HingeState={permanent,accumulated:p,opening:crack.history,plasticDissipation:Y*p+.5*H*p*p,crackDissipation:crack.spent}
 return {state,moment,tangent,energy:crack.energy,damage:crack.d,failed:crack.failed,
  stress:moment/m.sectionModulus,capacity:crack.stiffness*Math.max(crack.init,crack.history),stiffness:crack.stiffness}
}
/** Revolute connection with an additional local return-map row. Moments and impulses act on both bodies.
 * Failure releases the five kinematic rows and bending moment at the same substep boundary. */
export class DuctileJoint extends Connection{
 law:Flexure;state=freshHinge();result:ReturnType<typeof bending>
 axis:V;inv=0;theta=0;lambda=0;dampingLoss=0;peakStress=0;peakAngle=0;failedAt=-1;peakError=0
 constructor(a:Body,b:Body,anchor:V,axis:V,law:Flexure){
  super(a,b,{anchor,axis,type:'hinge',erp:.15})
  this.law=law;this.axis=axis;this.result=bending(0,this.state,law)
 }
 priorSpeed?:number
 beginMidpoint(){
  this.priorSpeed=dot(rotate(this.a.q,this.axisA),sub(this.b.w,this.a.w))
 }
 block!:PairBlock;unitTwist!:ReturnType<PairBlock['axial']>;vTarget!:V;wTarget!:V
 override build(){
  this.lambda=0
  if(this.result.failed)return
  const [x,y]=this.anchors(),gain=(this.params.erp??.15)/this.nominalH
  this.axis=rotate(this.a.q,this.axisA)
  this.theta=this.angle()
  this.vTarget=scale(sub(y,x),-gain)
  this.wTarget=scale(cross(this.axis,rotate(this.b.q,this.axisB)),-gain)
  this.block=new PairBlock(this.a,this.b,x,y)
  this.unitTwist=this.block.axial(this.axis)
  this.inv=1/this.unitTwist.effective
 }
 override solve(){
  if(this.result.failed)return
  const {j,m}=this.block.needed(this.vTarget,this.wTarget),ax=this.unitTwist
  const h=this.h,c=this.law.damping*(1-this.result.damage),f=this.priorSpeed===undefined?1:.5
  const locked=this.lambda+dot(this.axis,m),free=-locked*this.inv
  let updated=this.lambda
  for(let it=0;it<4;it++){
   const speed=f*(free+this.inv*updated+(this.priorSpeed??0))
   const trial=bending(this.theta+f*h*speed,this.state,this.law)
   const denom=1+f*h*(c+f*h*trial.tangent)*this.inv
   if(!(denom>.03))throw Error('Unresolved softening hinge. Increase the mechanical substeps.')
   const step=-(updated+h*(trial.moment+c*speed))/denom
   updated+=step
   if(Math.abs(step)<1e-13)break
  }
  const u=free+updated*this.inv
  this.block.apply(plus(j,ax.j,u),plus(m,ax.m,u))
  this.lambda=updated
 }
 complete(h:number,t:number){
  if(this.result.failed)return
  const end=dot(this.axis,sub(this.b.w,this.a.w))
  const omega=this.priorSpeed===undefined?end:.5*(end+this.priorSpeed)
  this.priorSpeed=undefined
  this.dampingLoss+=h*this.law.damping*(1-this.result.damage)*omega*omega
  const angle=this.angle()
  this.result=bending(angle,this.state,this.law);this.state=this.result.state
  this.peakStress=Math.max(this.peakStress,Math.abs(this.result.stress))
  this.peakAngle=Math.max(this.peakAngle,Math.abs(angle))
  const [x,y]=this.anchors();this.peakError=Math.max(this.peakError,norm(sub(x,y)))
  if(this.result.failed)this.failedAt=t
 }
 get dissipated(){return this.dampingLoss+this.state.plasticDissipation+this.state.crackDissipation}
}
