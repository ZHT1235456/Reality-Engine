import {lateralPreview,type BipedSupport} from './balance.ts'
import {zero,scale,sub,plus,add,clamp,rotate,type Q,type V} from '../math/linear.ts'
import {read3,type SystemPose} from '../multibody/floating.ts'
import type {Estimation} from '../sensors/legs.ts'
import {footPosition,type RobotModel} from '../robotics/anatomy.ts'

export type FootTarget={p:V;v:V;start:V;goal:V;swing:boolean;loaded:boolean;phase:number;touches:number}
export type Walking={speed:number;gait:number;lift:number;friction:number;gain:number;enabled:boolean;horizon:number;optimizer:number;stairs?:boolean;rockTrack?:boolean}
export type Jump='grounded'|'settle'|'lower'|'thrust'|'air'|'recover'
const wrap=(t:number)=>t-Math.floor(t)
/** Cyclic sequence is a support request. All body motion follows finite torques
 * and unilateral ground forces. No contact or body pose is imposed by the clock. */
export class FootPlanner{
 model:RobotModel;feet:FootTarget[];preload:number
 omega=3.55;balance={position:0,velocity:0,capture:0,zmp:0};previewWeight=.45
 period=.5;duty=.58;offsets=[0,.5,.5,0]
 fissure=Infinity
 start=Infinity;finish=Infinity;walking=false;speed=0;mode=-1
 jump:Jump='grounded';started=0;delta=0
 stepping=false
 safetyMargin=0;horizontalDelay=0;riseFraction=.38
 strideLimit=0;frontGuard=0;rearGuard=0;weightedStride=0;lockAfter=.23
 kneeFlexion=0;pelvisShift=0;pitchBias=0;reachReserve=-1;advanceGuard=0
 constructor(model:RobotModel){
  this.model=model
  this.preload=model.height-model.initial.p[1]
  this.feet=model.legs.map(leg=>{
   const p=add(model.initial.p,leg.stance)
   return {p,v:zero(),start:p,goal:p,swing:false,loaded:true,phase:-1,touches:0}
  })
 }
 requestJump(t:number){
  if(this.jump!=='grounded'||this.model.kind!=='dog')return false
  this.jump=this.walking||Math.abs(this.speed)>.02?'settle':'lower';this.started=t;return true
 }
 phase(t:number,i:number){
  if(t<this.start||!this.walking||t>=this.finish)return -1
  const u=wrap((t-this.start)/this.period-this.offsets[i])
  if(u>1-1e-10)return 0
  return u<1-this.duty-1e-10?u/(1-this.duty):-1
 }
 height(i:number,x:number,z:number,m:Estimation){
  const dog=this.model.kind==='dog'
  const pad=this.model.pads[this.model.legs[i].pads[0]]
  return m.range(x,z)+(dog?pad.r:0)-this.preload
 }
 get support():BipedSupport{return {start:this.start,finish:this.finish,period:this.period,duty:this.duty,halfWidth:.078}}
 landing(i:number,m:Estimation,q:Q,speed:number,extra=0){
  const l=this.model.legs[i],s=m.state,v=read3(s.u),offset=rotate(q,l.stance)
  let x=s.p[0]+offset[0]+speed*(extra+this.duty*this.period*.5)+clamp(.085*(v[0]-speed),-.078,.078)
  // Limit the corrective reach in the pelvis frame. A global bound would
  // strand both swing feet on the wrong side of a moving center of mass.
  const center=this.stepping?s.p[2]:0,radius=this.stepping?.124:.127
  const correction=clamp(.825*(s.p[2]+v[2]/this.omega-this.previewWeight*this.balance.capture),center-radius,center+radius)
  const z=this.model.kind==='human'?offset[2]+correction:s.p[2]+offset[2]+clamp(.14*v[2]+.12*s.p[2],-.075,.075)
  if(this.stepping){
   // Find a flat footprint by testing both edges of the sole against the
   // range channel. Each foot must clear a riser before loading the next tread.
   const r=(this.model.kind==='human'?.134:.034)+this.safetyMargin
   const flat=(u:number)=>Math.abs(m.range(u+r+this.frontGuard,z)-m.range(u-r-this.rearGuard,z))<.003
   if(this.strideLimit){
    const f=this.feet[i],start=f.swing?f.start[0]:f.p[0]
    const far=start+this.strideLimit
    const u=x=clamp(x+this.weightedStride*(start+speed*this.period-x),start-.048,far)
    for(let j=0;j<=66;j++){
     const d=j*.005
     if(u+d<=far&&flat(u+d)){x=u+d;break}
     if(u-d>=start-.048&&flat(u-d)){x=u-d;break}
    }
   }else{
    for(let j=0;j<=36;j++){
     const d=j*.005
     if(flat(x+d)){x+=d;break}
     if(flat(x-d)){x-=d;break}
    }
   }
  }
  if(Math.abs(x-this.fissure)<.049)x=this.fissure+(x<this.fissure?-.049:.049)
  return [x,this.height(i,x,z,m),z] as V
 }
 update(t:number,h:number,m:Estimation,k:SystemPose,cmd:Walking,q:Q){
  const biped=this.model.kind==='human',ground=this.jump==='grounded'
  this.stepping=!!cmd.stairs
  const demand=ground&&cmd.enabled?cmd.speed:0
  if(Math.abs(demand)>.015&&!this.walking){
   this.mode=cmd.gait
   this.start=t+(biped?.4:.255);this.walking=true;this.finish=Infinity
   const fast=this.mode>1
   this.period=biped?(fast?.48:.70):(fast?.46:.81)
   this.duty=biped?(fast?.475:.68):(fast?.58:.785)
   this.offsets=biped?[0,.5]:fast?[0,.5,.5,0]:[0,.5,.75,.25]
   if(this.stepping&&biped){this.period=.70;this.duty=.62}
  }
  if(this.walking&&Math.abs(demand)<.01&&!Number.isFinite(this.finish)){
   const elapsed=(t-this.start)/this.period
   const next=elapsed<0?0:Math.ceil(elapsed*(this.duty>.75?4:2))/(this.duty>.75?4:2)
   this.finish=this.start+next*this.period
  }
  if(t>=this.finish){this.walking=false;this.start=Infinity;this.finish=Infinity}
  if(biped)this.balance=lateralPreview(t,this.support,this.omega)
  const limit=biped?1.5:2.3
  this.speed+=clamp((t>this.start-.05?demand:0)-this.speed,-limit*h,limit*h)
  let grounded=0
  for(let i=0;i<this.feet.length;i++){
   const f=this.feet[i],l=this.model.legs[i],p=footPosition(l,k)
   const pressure=l.pads.reduce((v,id)=>v+m.forces[id][1],0)
   const loaded=pressure>(biped?15:5)
   if(loaded){grounded++;if(!f.loaded)f.touches++}
   f.loaded=loaded
   const phase=this.phase(t,i)
   if(phase>=0&&!f.swing){
    f.start=p;f.swing=true
    f.goal=this.landing(i,m,q,this.speed,(1-this.duty)*this.period)
   }
   if(phase<0&&f.swing){f.swing=false;f.p=loaded?p:f.goal;f.v=zero()}
   f.phase=phase
   if(!f.swing){
    if(t<1e-8||loaded&&this.jump!=='thrust'){
     f.p=[p[0],this.height(i,p[0],p[2],m),p[2]]
    }
    f.v=zero()
    continue
   }
   // Feedback placement with a zero-velocity lift/landing envelope, used for
   // commanded motor torque only. Ground elevation is probed along the span.
   const u=clamp(phase,0,1),T=(1-this.duty)*this.period
   if(u<.74){
    const aim=this.landing(i,m,q,this.speed,(1-u)*T)
    const locked=this.stepping&&u>this.lockAfter
    if(locked)f.goal[2]+=Math.min(1,h*28)*(aim[2]-f.goal[2])
    else f.goal=this.stepping?aim:plus(f.goal,sub(aim,f.goal),Math.min(1,h*28))
   }
   const delay=this.stepping?this.horizontalDelay:0
   const v=clamp((u-delay)/(1-2*delay),0,1)
   const delta=sub(f.goal,f.start),c=v*v*v*(10+v*(-15+6*v)),dc=30*v*v*(1-v)**2/(T*(1-2*delay))
   let clearance=cmd.lift
   for(const v of [.25,.5,.75]){
    const p=plus(f.start,delta,v)
    clearance=Math.max(clearance,this.height(i,p[0],p[2],m)-p[1]+cmd.lift)
   }
   f.p=plus(f.start,delta,c);f.v=scale(delta,dc)
   f.p[1]+=clearance*16*u*u*(1-u)**2
   f.v[1]+=clearance*32*u*(1-u)*(1-2*u)/T
   if(this.stepping){
    const peak=Math.max(f.start[1],f.goal[1])+cmd.lift
    const start=u<.5?f.start[1]:f.goal[1],a=Math.min(1,Math.min(u,1-u)/this.riseFraction)
    f.p[1]=start+(peak-start)*a*a*(3-2*a)
    f.v[1]=(peak-start)*6*a*(1-a)/(T*this.riseFraction)*(u<.5?1:-1)
   }
  }
  this.delta=0
  const change=(to:Jump)=>{this.jump=to;this.started=t}
  const elapsed=t-this.started
  if(this.jump==='settle'){
   // Finish the current transfer before lowering the trunk. Reject a jump if
   // there is no support or motion does not settle within the allotted window.
   const s=m.state.u
   if(!this.walking&&grounded===this.feet.length&&Math.hypot(s[0],s[1],s[2])<.075&&Math.hypot(s[3],s[4],s[5])<.3)change('lower')
   else if(elapsed>1.7)change('grounded')
  }else if(this.jump==='lower'){
   this.delta=-.062*clamp(elapsed/.2,0,1)
   if(elapsed>.26)change('thrust')
  }else if(this.jump==='thrust'){
   this.delta=.046
   const extending=this.model.legs.some(l=>m.state.j[l.knee-1]<.78)
   if(elapsed>.18||elapsed>.026&&(!grounded||extending||m.state.u[1]>1.14))change('air')
  }else if(this.jump==='air'){
   this.delta=-.04+.048*clamp((.65-m.state.u[1])/1.25,0,1)
   if((elapsed>.024&&grounded&&m.state.u[1]<0)||elapsed>.6)change('recover')
  }else if(this.jump==='recover'){
   this.delta=-.044*Math.max(0,1-elapsed/.26)
   if(elapsed>.38)change('grounded')
  }
 }
}
