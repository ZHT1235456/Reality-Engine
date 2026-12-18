import {TwoPhase,type MixtureOptions} from './mixture.ts'
import {LiftGate} from './gate.ts'
import type {V} from '../math/linear.ts'

export type GateConfig={depth:number;dx:number;speed:number;length:number;height:number;vent:number;start:number;upstream:number;instant:boolean}
export const wetBed:GateConfig={depth:.018,dx:.005,speed:1.5,length:1.40,height:.24,vent:.18,start:.38,upstream:.15,instant:false}
/** A slice through the spanwise-uniform slab with a single fluid row in Z. */
export function sluice(parameters:Partial<GateConfig>,spec:Partial<MixtureOptions>={}){
 const {depth,dx,speed,length,height,vent,start,upstream}=Object.assign({},wetBed,parameters)
 if(!(Number.isFinite(dx+length+height+depth+start+upstream+speed+vent)&&depth>=0&&upstream>0&&
  length>start&&dx>0&&height>vent&&vent>Math.max(depth,upstream)&&start>dx&&speed>=0))throw Error('Invalid flume dimensions')
 const index=Math.round(start/dx)
 if(Math.abs(index*dx-start)>1e-9)throw Error('The gate must coincide with an X face')
 const cells:V=[Math.round(length/dx),Math.round(height/dx),1]
 const flow=new TwoPhase({lo:[0,0,-.5*dx],dx,cells},([x,y])=>Math.min(1,Math.max(0,.5+((x<start?upstream:depth)-y)/dx)),
   {iterations:Math.max(400,4*cells[0]),...spec})
 const gate=parameters.instant?undefined:new LiftGate(flow,index,vent,speed)
 return {flow,gate}
}
