import {FootPlanner,type Walking} from './gait.ts'
import {ForcePlanner,type ContactPlan} from './centroidal.ts'
import {combine} from '../geometry/shapes.ts'
import {inverseLeg,type RobotModel} from '../robotics/anatomy.ts'
import {worldPoint,read3,type SystemPose} from '../multibody/floating.ts'
import {scale,cross,mv,clamp,add,plus,sub,zero,expQ,conj,logQ,mul,inverse,rotate,unrotate,Y,Z,type V,type Q} from '../math/linear.ts'
import {vec,type Vec} from '../math/sparse.ts'
import type {Estimation} from '../sensors/legs.ts'

export const normalWalking:Walking={speed:0,gait:2,lift:.062,friction:.65,gain:1,enabled:true,horizon:10,optimizer:40}
/** Feedforward joint torques from recursive inverse dynamics with predicted
 * contact forces. Feedback uses only delivered pose, joint and tactile samples. */
export class WholeBody {
 model:RobotModel;planner=new ForcePlanner();gait:FootPlanner
 contacts:number[];request:V[];reference:Vec;commands:Vec;next=0;unreachable=0
 targetX=0;targetZ=0;neutral:V;lastActive=''
 /** Controlled upper-body joint targets, in radians. */
 upper=new Map<number,number>()
 swingFrequency=35
 constructor(m:RobotModel){
  this.model=m;this.gait=new FootPlanner(m)
  this.contacts=m.legs.flatMap(l=>l.pads);this.request=this.contacts.map(zero)
  this.reference=m.home.slice();this.commands=vec(m.home.length)
  const c=m.tree.diagnostics(m.tree.pose(m.initial),zero())
  this.neutral=sub(c.com,m.initial.p)
 }
 predict(t:number,obs:Estimation,cmd:Walking,k:SystemPose,body:V,q:Q,gravity:V,desiredV:V){
  const {model,gait}=this,{tree}=model,human=model.kind==='human'
  const current=tree.diagnostics(k,gravity)
  const {inertia}=combine(k.map((s,i)=>({mass:tree.links[i].mass,center:s.p,inertia:s.I})))
  const dt=human?.047:.033
  const indices=this.contacts,weight=tree.mass*Math.hypot(...gravity)
  const points=indices.map(j=>{
   const r=model.pads[j],i=r.foot!,f=gait.feet[i]
   const p=worldPoint(k[r.link],r.center)
   p[1]=obs.range(p[0],p[2])
   const next=gait.landing(i,obs,q,gait.speed)
   const corner=human?sub(r.center,model.legs[i].sole):zero()
   const goal=add(f.swing?f.goal:next,corner)
   goal[1]=obs.range(goal[0],goal[2])
   // Do not average normals across a discontinuity. The swing planner
   // targets horizontal treads. The plant still resolves vertical risers.
   return {i,p,n:cmd.stairs?Y:obs.normal(p[0],p[2]),goal,f}
  })
  const steps:ContactPlan[][]=[]
  const maxLoad=weight*(human?.78:1.3)
  const was=points.map(p=>p.f.swing)
  for(let step=0;step<cmd.horizon;step++){
   const time=t+dt*step
   steps.push(points.map(({p,i,goal,n},j)=>{
    const swing=gait.phase(time,i)>=0
    if(swing)was[j]=true
    return {active:!swing,p:was[j]?goal:p,n,friction:cmd.friction,maxLoad}
   }))
  }
  const goal=add(body,rotate(q,this.neutral))
  const velocityError=sub(current.velocity,desiredV)
  const angle=logQ(mul(obs.state.q,conj(q)))
  const error=sub(current.com,goal)
  const overallW=mv(inverse(inertia),sub(current.angular,cross(current.com,current.linear)))
  const weights=human?[1,1.9,1.2,.079,.084,.084]:[1,1.9,1,.013,.018,.021]
  const rates=human?[5,12,6.5,14,10,14]:[6,16,8,17,13,17]
  this.request=this.planner.solve({steps,dt,mass:tree.mass,inverseInertia:inverse(inertia),com:current.com,gravity,
    speed:desiredV,error,angle,velocityError,omega:human?overallW:read3(obs.state.u,3),weights,rates,regularization:human?.019:.012},cmd.optimizer)
  if(gait.jump==='air')this.request=indices.map(zero)
 }
 jumpSpeed=0
 thrust(k:SystemPose,g:V){
  const {tree,pads}=this.model,d=tree.diagnostics(k,g),m=tree.mass
  const momentum=sub(d.angular,cross(d.com,d.linear)),e=logQ(k[0].q)
  const arms=this.contacts.map(j=>{
   const p=pads[j]
   return sub(plus(worldPoint(k[p.link],p.center),Y,-p.r),d.com)
  })
  const center=scale(arms.reduce((a,r)=>add(a,r),zero()),1/arms.length)
  const force:V=[m*14*(this.jumpSpeed-d.velocity[0]),m*(-g[1]+clamp(43*(1.14-d.velocity[1]),-9,20)),-m*14*d.velocity[2]]
  const target=sub(plus(scale(momentum,-34),e,-32),cross(center,force))
  const ix=arms.reduce((q,r)=>q+(r[2]-center[2])**2,0)
  const iz=arms.reduce((q,r)=>q+(r[0]-center[0])**2,0)
  this.request=arms.map(r=>{
   const f=scale(force,1/arms.length)
   f[1]=clamp(f[1]+target[2]*(r[0]-center[0])/Math.max(.001,iz)-target[0]*(r[2]-center[2])/Math.max(.001,ix),0,m*13)
   return f
  })
 }
 update(t:number,h:number,obs:Estimation,cmd:Walking,gravity:V){
  const {model:m,gait}=this,{tree}=m,s=obs.state
  if(!cmd.enabled||!obs.ready){this.commands.fill(0);return this.commands}
  const pose=tree.pose(s),human=m.kind==='human'
  const n=obs.normal(s.p[0],s.p[2])
  // Estimate the support plane across the stance, not a single stone.
  const track=(dx:number)=>{
   const x=s.p[0]+dx
   const sample=(u:number)=>(obs.range(u,s.p[2]-.14)+obs.range(u,s.p[2]+.14))*.5
   return Math.abs(x-gait.fissure)<.04?(sample(x-.07)+sample(x+.07))*.5:sample(x)
  }
  const slope=cmd.rockTrack?Math.atan2(track(.22)-track(-.22),.44):cmd.stairs?0:Math.atan2(-n[0],n[1])
  const q=expQ(Z,clamp(slope,-.3,.3))
  gait.omega=clamp(Math.sqrt(Math.abs(gravity[1])/(m.height+this.neutral[1])),1,7)
  gait.update(t,h,obs,pose,cmd,q)
  const speed=gait.speed
  let z=cmd.rockTrack?(track(.22)+track(-.22))*.5:obs.range(s.p[0],s.p[2])
  if(cmd.stairs){
   z=0
   for(let j=-10;j<=10;j++)z+=obs.range(s.p[0]+j*.015+gait.pitchBias,s.p[2])/21
   if(human&&(gait.kneeFlexion||gait.reachReserve>=0)){
    // Restrict the target pelvis height, never the actual body. A load
    // transfer to a higher tread can exceed the trailing leg's reach.
    let drop=gait.kneeFlexion
    if(gait.reachReserve>=0)gait.feet.forEach((f,i)=>{
     const a=m.legs[i],r=a.a+a.b-gait.reachReserve
     const dx=f.p[0]-s.p[0]-a.hip[0]-gait.advanceGuard
     const dz=f.p[2]-s.p[2]-a.hip[2]
     const cap=f.p[1]-a.sole[1]+Math.sqrt(Math.max(0,r*r-dx*dx-dz*dz))
     drop=Math.max(drop,z+m.initial.p[1]-cap)
    })
    gait.pelvisShift+=clamp(Math.min(.065,drop)-gait.pelvisShift,-.29*h,.42*h)
    z-=gait.pelvisShift
   }
  }
  const desiredV:V=[speed,speed*Math.tan(slope),0]
  if(human)desiredV[2]=gait.balance.velocity*gait.previewWeight
  if(this.jumpSpeed&&gait.jump==='air')this.targetX=s.p[0]+.035
  this.targetX=clamp(this.targetX+h*speed,s.p[0]-.075,s.p[0]+.075)
  this.targetZ=clamp(this.targetZ,s.p[2]-.095,s.p[2]+.095)
  const body:V=[this.targetX,z+m.initial.p[1]+gait.delta,this.targetZ+gait.previewWeight*gait.balance.position]
  const active=gait.feet.map(f=>Number(f.swing)).join('')+gait.jump
  if(t>=this.next-1e-9||active!==this.lastActive){
   this.predict(t,obs,cmd,pose,body,q,gravity,desiredV)
   this.next=t+1/60;this.lastActive=active
  }
  if(gait.jump==='thrust')this.thrust(pose,gravity)
  const torque=tree.inverse(pose,gravity)
  for(let j=0;j<this.contacts.length;j++){
   const r=m.pads[this.contacts[j]],p=worldPoint(pose[r.link],r.center),f=this.request[j]
   const point=plus(p,Y,-r.r)
   tree.row(pose,r.link,point,f,torque,-1)
  }
  const ref=this.reference,delta=m.home.slice(),dv=.002
  const rates=vec(ref.length)
  ref.set(m.home)
  for(const [i,angle] of this.upper)ref[i]=delta[i]=angle
  const gain=cmd.gain,sta=human?340:42,sw=human?490:100
  const gains=ref.map(()=>human?196:68),damp=ref.map(()=>human?8:2.2)
  if(human)for(let i=0;i<ref.length;i++){
   const motor=m.joints[i]
   if(!motor.group)continue
   const small=motor.group==='distal',waist=motor.group==='waist'
   gains[i]=small?35:waist?570:137
   damp[i]=small?.85:waist?19:3.15
  }
  this.unreachable=0
  m.legs.forEach((leg,i)=>{
   const f=gait.feet[i]
   const aerial=gait.jump==='air'||gait.jump==='recover'||s.p[1]-z>m.height+.046
   const stanceBody=plus(s.p,sub(body,s.p),.68)
   const origin=f.swing?s.p:stanceBody,base=f.swing?s.q:q
   const p=aerial||gait.jump==='thrust'||gait.jump==='lower'?add(origin,rotate(base,plus(leg.stance,Y,-gait.delta))):f.p
   if(this.jumpSpeed&&aerial&&leg.hip[0]>0)p[0]+=.034
   const v=f.swing?add(read3(s.u),cross(read3(s.u,3),sub(p,origin))):desiredV
   const goal=unrotate(base,sub(p,origin)),target=unrotate(base,plus(sub(p,origin),sub(f.v,v),dv))
   const miss=inverseLeg(leg,goal,ref)
   inverseLeg(leg,target,delta)
   this.unreachable=Math.max(this.unreachable,miss)
   const kp=f.swing||aerial?sw:sta,kd=f.swing||aerial?(human?14:2.65):(human?12:1.5)
   for(let id=leg.yaw??leg.roll;id<=leg.end;id++){
    gains[id-1]=kp;damp[id-1]=kd
   }
  })
  for(let j=0;j<ref.length;j++){
   const {lo,hi}=m.joints[j]
   const v=rates[j]=clamp((delta[j]-ref[j])/dv,-12,12)
   const position=clamp(ref[j],lo+.016,hi-.016)
   const feedback=gains[j]*gain*(position-s.j[j])+damp[j]*Math.sqrt(gain)*(v-s.u[6+j])
   this.commands[j]=torque[6+j]+(gait.jump==='thrust'?-.16*s.u[6+j]:feedback)
  }
  if(human&&cmd.stairs&&this.swingFrequency&&gait.feet.some(f=>f.swing)){
   const M=tree.matrix(pose),n=tree.n,w=this.swingFrequency*Math.sqrt(gain)
   m.legs.forEach((l,i)=>{
    if(!gait.feet[i].swing)return
    for(let id=l.yaw!;id<=l.end;id++){
     const row=id+5
     let value=torque[row]
     for(let j=l.yaw!-1;j<l.end;j++){
      const effort=(ref[j]-s.j[j])*w*w+2*w*(rates[j]-s.u[6+j])
      const rotor=m.joints[j].drive.inertia
      value+=effort*(M[row*n+6+j]+(row===6+j?rotor:0))
     }
     this.commands[id-1]=value
    }
   })
  }
  return this.commands
 }
}
