import type {TwoPhase} from './mixture.ts'
import type {V} from '../math/linear.ts'

/**
 * A vertically withdrawn, negligible-thickness, free-slip gate.
 * No liquid or gas can cross a closed X face. The upper vent curves
 * around its stationary housing so that the reference pressure is common.
 * Open a row exactly when the gate edge passes its face centre.
 */
export class LiftGate{
 readonly flow:TwoPhase
 readonly index:number
 readonly height:number
 readonly speed:number
 private all:Int32Array
 private blocked:Uint8Array
 private openRows=0
 private tip:number
 constructor(flow:TwoPhase,index:number,height:number,speed:number){
  const {m}=flow
  if(flow.steps||m.barrierX||m.v[0].some(v=>v!==0)||!Number.isInteger(index)||index<=0||index>=m.nx||
     !Number.isFinite(height+speed)||height<=0||speed<0||height>(m.ny-1)*m.dx)throw Error('Invalid gate or nonzero initial normal flow')
  this.flow=flow;this.index=index;this.height=height;this.speed=speed
  this.all=flow.solver.internal[0]
  this.blocked=m.barrierX=new Uint8Array(m.n)
  this.tip=Math.round(height/m.dx)
  if(!this.tip)throw RangeError('Unresolved gate height')
  for(let k=0;k<m.nz;k++)for(let y=0;y<this.tip;y++)this.blocked[m.index(index,y,k)]=1
  this.sync()
 }
 private sync(){
  const {flow,blocked,all}=this
  // GeometricTransport and MixturePressure share this list. Zero the
  // pressure coefficients for inactive faces before the next solve.
  flow.solver.internal[0]=this.openRows===this.tip?all:all.filter(i=>!blocked[i])
  flow.solver.beta[0].fill(0)
 }
 get aperture(){return Math.min(this.height,this.speed*this.flow.time)}
 get resolved(){return this.flow.m.dx*this.openRows}
 get reaction(){
  const {m}=this.flow
  let jump=0
  for(let k=0;k<m.nz;k++)for(let j=this.openRows;j<this.tip;j++){
   const i=m.index(this.index,j,k)
   jump+=m.pressure[i-1]-m.pressure[i]
  }
  return jump*m.dx**(m.dim-1)
 }
 advance(dt:number,g:V){
  const {flow:s,speed}=this,{m}=s
  const time=s.time+dt
  if(!(dt>0&&Number.isFinite(time)))throw Error('Invalid gate interval')
  while(speed&&this.openRows<this.tip){
   const crossing=(this.openRows+.5)*m.dx/speed
   if(time<crossing-1e-14)break
   if(crossing-s.time>1e-14)s.advance(crossing-s.time,g)
   for(let z=0;z<m.nz;z++)this.blocked[m.index(this.index,this.openRows,z)]=0
   this.openRows++
   this.sync()
  }
  if(time-s.time>1e-14)s.advance(time-s.time,g)
  if(this.openRows===this.tip)m.barrierX=undefined
 }
}
