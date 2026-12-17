import {add,plus,zero,norm,sub,cross,clamp,scale,Y,type V} from '../math/linear.ts'
import type {SystemPose} from '../multibody/floating.ts'
import {worldPoint,pointVelocity} from '../multibody/floating.ts'
import type {RobotModel} from './anatomy.ts'

/** All vectors use fixed axes. p and v are relative to a translating base
 * origin, w includes the gyro rate. Raw load offsets are removed upstream. */
export type ContactSample={p:V;v:V;w:V;load:number;r:number;n?:V}
export function padSamples(m:RobotModel,k:SystemPose,loads:V[],normal?:(p:V)=>V):ContactSample[]{
 const root=k[0]
 return m.legs.flatMap(l=>l.pads.map(id=>{
  const pad=m.pads[id],a=k[pad.link],p=worldPoint(a,pad.center)
  return {p:sub(p,root.x),v:sub(pointVelocity(a,p),root.v),w:a.w,r:pad.r,n:normal?.(p),load:loads[id][1]}
 }))
}
export function stanceVelocity(foot:ContactSample,rolling:boolean){
 // Velocity of the material point currently in contact is zero in stick.
 // Differentiating the moving geometrical minimum on a sphere would miss w×r.
 const u=rolling?plus(foot.v,cross(foot.w,foot.n??Y),-foot.r):foot.v
 return scale(u,-1)
}
export type ContactOptions={
 rolling:boolean;threshold:number;release:number;rise:number;fusion:number;huber:number
 onset:number;weighted:boolean;all:boolean;inertial:number;biasTime:number;anchorTime:number
}
export const odometerSettings:ContactOptions={
 rolling:true,threshold:15,release:8,rise:24,fusion:.035,huber:.22,onset:.012,
 weighted:true,all:false,inertial:1,biasTime:0,anchorTime:0,
}
export class ContactOdometer{
 config:ContactOptions
 p:V;v=zero();time=-Infinity;observed=-Infinity;steps=0;updates=0;accel=zero()
 private start:number[]=[]
 private previous:ContactSample[]=[];private deltaAnchor=zero()
 anchorCount=0
 bias=zero();mask=0;loaded=0;confidence=0;spread=0;residual=0
 constructor(options:Partial<ContactOptions>={},p:V=zero()){
  this.config={...odometerSettings,...options}
  const c=this.config
  if(!(c.threshold>=c.release&&c.fusion>=0&&c.huber>0&&c.rise>0&&c.onset>=0&&c.inertial>=0&&c.inertial<=1&&c.biasTime>=0&&c.anchorTime>=0))throw Error('Invalid leg odometry options')
  this.p=[...p]
 }
 /** Causal complementary filter. Integrate specific force after attitude
  * and gravity correction. Each loaded pad independently proposes a base
  * velocity and a robust weight. No contact means an inertial prediction. */
 push(t:number,feet:ContactSample[],acceleration:V){
  if(!(t>this.time&&Number.isFinite(t)&&feet.length>0&&feet.length<=30&&(!this.steps||this.start.length===feet.length)))throw Error('Invalid leg measurement sequence')
  const c=this.config,dt=this.steps?t-this.time:0
  const prediction=plus(this.v,plus(add(this.accel,acceleration),this.bias,-2),.5*dt*c.inertial)
  const proposals:V[]=[],weights:number[]=[]
  this.mask=0;this.loaded=0
  let anchor=zero(),total=0
  for(let i=0;i<feet.length;i++){
   const f=feet[i],latched=Number.isFinite(this.start[i])
   if(!c.all&&!(f.load>=(latched?c.release:c.threshold))){this.start[i]=NaN;continue}
   if(!latched)this.start[i]=t
   this.mask|=1<<i;this.loaded++
   const w=c.weighted?clamp((f.load-c.release)/c.rise,.04,1):1
   const maturity=c.onset>0?clamp((t-this.start[i])/c.onset,.04,1):1
   const v=stanceVelocity(f,c.rolling),e=norm(sub(v,prediction))
   const wt=w*maturity*Math.min(1,c.huber/Math.max(1e-12,e))
   proposals.push(v);weights.push(wt)
   if(c.anchorTime&&latched){
    const a=this.previous[i]
    let d=sub(a.p,f.p)
    if(c.rolling){
     const u=cross(a.w,a.n??Y),v=cross(f.w,f.n??Y)
     d=plus(plus(d,u,.5*a.r*dt),v,.5*f.r*dt)
    }
    anchor=plus(anchor,d,wt);total+=wt
   }
  }
  let estimate=zero(),W=0
  for(let i=0;i<proposals.length;i++){
   W+=weights[i];estimate=plus(estimate,proposals[i],weights[i])
  }
  this.confidence=clamp(W,0,1)
  this.spread=this.residual=0
  let next=prediction
  if(W>0){
   estimate=scale(estimate,1/W)
   let e=0
   for(let i=0;i<proposals.length;i++)e+=weights[i]*norm(sub(estimate,proposals[i]))**2
   this.spread=Math.sqrt(e/W);this.residual=norm(sub(estimate,prediction))
   const gain=!this.updates||!c.fusion?1:-Math.expm1(-this.confidence*dt/c.fusion)
   const innovation=sub(estimate,prediction)
   if(c.biasTime&&this.updates){
    // Integral feedback estimates a slowly varying apparent acceleration
    // in navigation axes. Bounded during severe slip and impacts.
    this.bias=plus(this.bias,innovation,-gain/c.biasTime)
    const size=norm(this.bias)
    if(size>2)this.bias=scale(this.bias,2/size)
   }
   next=plus(prediction,innovation,gain)
   this.observed=t;this.updates++
  }
  const dp=scale(add(this.v,next),.5*dt)
  this.p=add(this.p,dp);this.v=next
  if(c.anchorTime){
   this.previous=feet
   if(total){
    // Displacement from the change in rolling contact geometry. Fuse
    // low-frequency displacement without differentiating encoder noise.
    this.deltaAnchor=add(this.deltaAnchor,sub(scale(anchor,1/total),dp))
    const gain=-Math.expm1(-dt*Math.min(total,1)/c.anchorTime)
    this.p=plus(this.p,this.deltaAnchor,gain)
    this.deltaAnchor=scale(this.deltaAnchor,1-gain)
    this.anchorCount++
   }
  }
  this.time=t;this.accel=[...acceleration];this.steps++
  return this.v
 }
}

/** Split-band estimate. The high-frequency branch tracks acceleration.
 * Subtract its low-frequency discrepancy with the contact-only branch.
 * Both branches read identical causal samples, no truth or global fixes. */
export class SplitLegOdometry{
 high:ContactOdometer;low:ContactOdometer;cutoff:number
 p:V;v=zero();offset=zero();time=-Infinity
 constructor(fast:Partial<ContactOptions>={},slow:Partial<ContactOptions>={},cutoff=.8,p:V=zero()){
  if(!(cutoff>0&&Number.isFinite(cutoff)))throw Error('Invalid complementary time constant')
  this.high=new ContactOdometer({inertial:1,biasTime:.6,huber:.08,...fast})
  this.low=new ContactOdometer({inertial:0,...slow})
  this.cutoff=cutoff;this.p=[...p]
 }
 push(t:number,feet:ContactSample[],acceleration:V){
  const dt=this.high.steps?t-this.time:0
  const hi=this.high.push(t,feet,acceleration),lo=this.low.push(t,feet,acceleration)
  const gain=-Math.expm1(-dt/this.cutoff)
  this.offset=plus(this.offset,sub(sub(hi,lo),this.offset),gain)
  const v=sub(hi,this.offset)
  this.p=plus(this.p,add(v,this.v),.5*dt)
  this.time=t;this.v=v
  return this.v
 }
 get config(){return {high:this.high.config,low:this.low.config,time:this.cutoff}}
 get observed(){return this.high.observed}
 get loaded(){return this.high.loaded}
 get spread(){return this.high.spread}
}
