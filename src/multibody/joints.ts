import {sub,dot,scale,plus,axes,cross,unit,tangent,norm,rotate,unrotate,conj,mul,logQ,clamp,mv,zero,type V,type Q} from '../math/linear.ts'
import type {Body} from '../dynamics/body.ts'
import type {Constraint} from '../constraints/contact.ts'

type Jacobian={body:Body;v:V;w:V}
const term=(body:Body,v:V,w:V)=>({body,v,w})
export class Row{
 J:Jacobian[];bias:number;softness:number;denom:number
 lo:number;hi:number;lambda=0
 constructor(J:Jacobian[],bias:number,lo=-Infinity,hi=Infinity,softness=0){
  this.J=J;this.bias=bias;this.lo=lo;this.hi=hi;this.softness=softness
  this.denom=softness+J.reduce((s,{body:b,v,w})=>s+dot(v,v)*b.invMass+dot(w,mv(b.invI,w)),0)
  if(!(this.denom>0))throw Error('Singular constraint')
 }
 solve(){
  let r=this.bias+this.softness*this.lambda
  for(const j of this.J)r+=dot(j.v,j.body.v)+dot(j.w,j.body.w)
  const next=clamp(this.lambda-r/this.denom,this.lo,this.hi)
  const step=next-this.lambda;this.lambda=next
  for(const j of this.J){
   const b=j.body
   if(!b.mass)continue
   b.v=plus(b.v,j.v,step*b.invMass)
   b.angularImpulse(scale(j.w,step))
  }
 }
}
export abstract class Joint implements Constraint{
 bodies:Body[];rows:Row[]=[];h=0;nominalH=0
 constructor(...bodies:Body[]){this.bodies=bodies}
 prepare(h:number,nominalH=h){this.h=h;this.nominalH=nominalH;this.rows.length=0;this.build()}
 abstract build():void
 solve(){for(const row of this.rows)row.solve()}
 reaction(row=0){return (this.rows[row]?.lambda??0)/this.h}
}
export type JointType='ball'|'hinge'|'fixed'|'universal'|'slider'|'distance'|'spring'
export type JointOptions={
 type:JointType;anchor:V;anchorB?:V;axis?:V;axisB?:V;reference?:Q
 gap?:number;erp?:number;rest?:number;stiffness?:number;damping?:number
 limits?:[number,number];friction?:number;motor?:{speed:number;limit:number}
}
const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a))
function clearance(error:number,gap=0){return Math.sign(error)*Math.max(Math.abs(error)-gap,0)}
export class Connection extends Joint{
 a:Body;b:Body;params:JointOptions
 la:V;lb:V;axisA:V;axisB:V;reference:Q;origin:number
 motor?:Row;limit?:Row
 constructor(a:Body,b:Body,params:JointOptions){
  super(a,b);this.a=a;this.b=b;this.params=params
  this.la=a.local(params.anchor);this.lb=b.local(params.anchorB??params.anchor)
  const axis=unit(params.axis??axes[2])
  this.axisA=unrotate(a.q,axis)
  this.axisB=unrotate(b.q,params.axisB??(params.type==='universal'?tangent(axis):axis))
  this.reference=params.reference??mul(conj(a.q),b.q)
  this.origin=params.rest??norm(sub(params.anchorB??params.anchor,params.anchor))
 }
 /** Instantaneous rigid constraints share the contact impulse. Actuator
  * torques, compliance and position correction cannot supply an impulse. */
 impactProjection(){
  if(this.params.type==='spring')return
  const impact=Object.assign(Object.create(Connection.prototype) as Connection,this)
  impact.rows=[]
  impact.params={...this.params,motor:undefined,friction:0,damping:0,stiffness:0,erp:0}
  impact.prepare(0,1)
  return impact
 }
 anchors(){return [this.a.world(this.la),this.b.world(this.lb)] as [V,V]}
 angle(){
  const q=mul(mul(conj(this.a.q),this.b.q),conj(this.reference))
  return wrap(2*Math.atan2(dot([q[0],q[1],q[2]],this.axisA),q[3]))
 }
 coordinate(){
  const [x,y]=this.anchors()
  return this.params.type==='hinge'?this.angle():this.params.type==='slider'?dot(sub(y,x),rotate(this.a.q,this.axisA)):norm(sub(y,x))
 }
 build(){
  const {a,b,params:p,h}=this,[x,y]=this.anchors(),e=sub(y,x)
  const axis=rotate(a.q,this.axisA),other=rotate(b.q,this.axisB),u=tangent(axis),v=cross(axis,u),gain=(p.erp??.18)/this.nominalH
  const angular=(d:V)=>[term(a,zero(),scale(d,-1)),term(b,zero(),d)]
  // For a rotating slider axis, differentiating d·(y−x) moves the A lever arm to y.
  const linear=(d:V,slider=false)=>[term(a,scale(d,-1),cross(d,sub(slider?y:x,a.p))),term(b,d,cross(sub(y,b.p),d))]
  const addRow=(J:Jacobian[],err:number)=>this.rows.push(new Row(J,gain*clearance(err,p.gap)))
  this.motor=this.limit=undefined
  if(p.type==='distance'||p.type==='spring'){
   const j=linear(unit(e,axis)),err=clearance(norm(e)-this.origin,p.gap)
   if(p.type==='distance')this.rows.push(new Row(j,err*gain))
   else this.spring(j,err,p.stiffness??100,p.damping??0)
   return
  }
  const slider=p.type==='slider'
  for(const d of slider?[u,v]:axes)addRow(linear(d,slider),dot(e,d))
  if(p.type==='ball')return
  if(p.type==='universal'){
   addRow(angular(cross(other,axis)),dot(axis,other));return
  }
  if(p.type==='hinge'){
   const c=cross(axis,other)
   for(const d of [u,v])addRow(angular(d),dot(c,d))
  }else{
   const error=logQ(mul(b.q,conj(mul(a.q,this.reference))))
   for(const d of axes)addRow(angular(d),dot(d,error))
   if(p.type==='fixed')return
  }
  const J=slider?linear(axis,true):angular(axis)
  const q=slider?dot(e,axis):this.angle()
  if(p.motor){
   const max=p.motor.limit*h
   this.motor=new Row(J,-p.motor.speed,-max,max);this.rows.push(this.motor)
  }
  if(p.stiffness||p.damping)this.spring(J,q-(p.rest??0),p.stiffness??0,p.damping??0)
  if(p.friction){
   const r=p.friction*h;this.rows.push(new Row(J,0,-r,r))
  }
  if(p.limits){
   const [lo,hi]=p.limits
   if(!h){
    if(q<=lo+1e-8)this.rows.push(new Row(J,0,0))
    if(q>=hi-1e-8)this.rows.push(new Row(J,0,-Infinity,0))
    return
   }
   const speed=J.reduce((s,j)=>s+dot(j.body.v,j.v)+dot(j.body.w,j.w),0)
   if(q<=lo||q+h*speed<lo)this.limit=new Row(J,(q-lo)*(q<lo?gain:1/h),0)
   if(q>=hi||q+h*speed>hi)this.limit=new Row(J,(q-hi)*(q>hi?gain:1/h),-Infinity,0)
   if(this.limit)this.rows.push(this.limit)
  }
 }
 spring(J:Jacobian[],err:number,k:number,c:number){
  const denom=this.h*k+c
  if(denom<=0)throw Error('Invalid spring stiffness/damping')
  this.rows.push(new Row(J,k*err/denom,-Infinity,Infinity,1/(this.h*denom)))
 }
}
export class Gear extends Joint{
 axisA:V;axisB:V;ratio:number;backlash:number;phase=0;limit:number
 constructor(a:Body,b:Body,axisA:V,axisB:V,ratio:number,backlash=0,limit=Infinity){
  super(a,b);this.axisA=unit(axisA);this.axisB=unit(axisB);this.ratio=ratio;this.backlash=backlash;this.limit=limit
 }
 build(){
  const [a,b]=this.bodies,ax=scale(this.axisA,this.ratio),bx=this.axisB
  const speed=dot(ax,a.w)+dot(bx,b.w)
  const gap=clearance(this.phase,this.backlash)
  if(this.backlash>0&&!gap&&Math.abs(this.phase+this.h*speed)<=this.backlash)return
  const j=this.limit*this.h
  this.rows.push(new Row([term(a,zero(),ax),term(b,zero(),bx)],.15*gap/this.nominalH,-j,j))
 }
 /** Call once after stepping to update the integrated gear phase when backlash is used. */
 advance(dt:number){
  const [a,b]=this.bodies
  this.phase+=dt*(this.ratio*dot(this.axisA,a.w)+dot(this.axisB,b.w))
 }
}
export function pointSpring(a:Body,b:Body,x:V,y:V,rest:number,k:number,c:number){
 const d=sub(y,x),dir=unit(d),v=dot(sub(b.velocityAt(y),a.velocityAt(x)),dir)
 const force=scale(dir,k*(norm(d)-rest)+c*v)
 a.applyForce(force,x);b.applyForce(scale(force,-1),y)
 return {force,energy:.5*k*(norm(d)-rest)**2,powerLoss:c*v*v}
}
