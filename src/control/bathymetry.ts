import {type Pose,type Collider,support} from '../geometry/shapes.ts'
import {type V,sub,add,unrotate,rotate,dot,clamp,mv,inverse,X,expQ,mul} from '../math/linear.ts'
import {type Navigation,gnssPredict} from '../sensors/sample.ts'
import {type MovingPose,transducer,type EchoFrame} from '../sensors/sonar.ts'
import {type MeasuredSweep,type LaserSpec} from '../sensors/lidar.ts'
import {bollard} from '../hydro/propulsion.ts'
import {angleError,course} from './course.ts'
import {frontRange} from './scanDrive.ts'
export type Ping=Pick<EchoFrame,'point'|'time'|'id'|'start'|'position'|'valid'>
export type PlaneFit={anchor:V;gradient:V;scatter:number;used:number}

/** Robust IRLS fit in a local frame. Offset and the two gradients are
 * re-estimated together, including when the port fan is partly missing. */
export function bedFit(frame:Ping,from=0,to=1):PlaneFit|undefined{
 if(frame.valid<20)return
 const cloud:V[]=[]
 for(let i=Math.floor(from*frame.time.length);i<Math.floor(to*frame.time.length);i++)if(frame.time[i]){
  const p=frame.point
  cloud.push(sub([p[3*i],p[3*i+1],p[3*i+2]],frame.position))
 }
 let a=0,b=0,c=0,scatter=0,used=0
 for(let j=0;j<5;j++){
  let xx=0,xz=0,zz=0,x0=0,z0=0,d=0,xy=0,zy=0,y0=0
  for(const [x,y,z] of cloud){
   const err=y-a*x-b*z-c
   const w=j===0?1:Math.min(1,.007/Math.max(1e-12,Math.abs(err)))
   xx+=x*x*w;xz+=x*z*w;zz+=z*z*w;x0+=x*w;z0+=z*w;d+=w;xy+=x*y*w;zy+=z*y*w;y0+=y*w
  }
  if(xx*d-x0*x0<1e-6||zz*d-z0*z0<1e-6)return
  try{[a,b,c]=mv(inverse([xx,xz,x0,xz,zz,z0,x0,z0,d]),[xy,zy,y0])}catch{return}
 }
 for(const [x,y,z] of cloud){
  const r=y-a*x-b*z-c
  if(Math.abs(r)<.034){scatter+=r*r;used++}
 }
 if(used<20||used<.52*cloud.length)return
 return {anchor:add(frame.position,[0,c,0]),gradient:[a,0,b],scatter:Math.sqrt(scatter/used),used}
}
/** Reject an isolated or nearly vertical return as a bed fit. If a
 * break in slope lies inside the swath, retain overlapping local patches.
 * On a single plane use the joint fit for its longer baseline. */
export function bedPatches(frame:Ping){
 const all=bedFit(frame)
 if(all&&all.used>=.91*frame.valid&&all.scatter<=.005)return [all]
 const fits:PlaneFit[]=[]
 for(const [i,j] of [[0,5],[4,9],[8,12],[11,15]]){
  const z=bedFit(frame,i/15,j/15)
  if(z&&dot(z.gradient,z.gradient)<.65**2&&z.scatter<.016)fits.push(z)
 }
 if(!fits.length&&all&&dot(all.gradient,all.gradient)<.65**2)fits.push(all)
 return fits
}
export function relativeMount(nav:Navigation,antenna:V,mount:V,t:number):MovingPose{
 const q=mul(nav.q,expQ(nav.w,t-nav.imuTime))
 return transducer({p:gnssPredict(nav,t),v:nav.v,q},sub(mount,antenna),rotate(q,nav.w))
}
/** Minimum vertical clearance of translated & inclined convex supports
 * above an infinite fitted plane, including the propulsor ducts. */
export function bottomGap(fit:PlaneFit,pose:Pose,shapes:Collider[]){
 const normal:V=[-fit.gradient[0],1,-fit.gradient[2]]
 const direction=unrotate(pose.q,normal.map(x=>-x) as V)
 let limit=-Infinity
 for(const {shape,q,offset} of shapes){
  if(shape.kind!=='plane'){
   const u=unrotate(q,direction)
   limit=Math.max(limit,dot(u,support(shape,u))+dot(direction,offset))
  }
 }
 return dot(normal,sub(pose.p,fit.anchor))-limit
}

export type MeasuredWater={echo?:Ping;laser?:MeasuredSweep}
export type Protection={mode:number;target:number;track:number;decel:number;clearance:number;delay:number;hold:number;front:number}
/** Invert the measured static thrust model. A small dead zone ensures
 * the nominal 300 rpm cutoff cannot generate rapid chatter at zero. */
export function thrustDuty(force:number,voltage:number){
 if(Math.abs(force)<.19)return 0
 let lo=0,hi=1
 const sign=Math.sign(force)
 for(let i=0;i<15;i++){
  const u=(lo+hi)/2
  if(Math.abs(bollard(voltage,u*sign).thrust)<Math.abs(force))lo=u
  else hi=u
 }
 return sign*(lo+hi)*.5
}
export class Passage{
 shapes:Collider[];antenna:V;center:V;laser:LaserSpec
 slope=0;standoff=0;side=0;speed=0;command=0;goal=0;gap=-1;lidar=-1;fits:PlaneFit[]=[]
 reference=0;integral=0;trigger=-1;interruptions=0;blind=false;lastPing=-1;lastScan=-1
 force=0;moment=0;hx=0;hz=0;sumX=0;sumZ=0;station=false;desiredYaw=0
 cause=0;front=Infinity;frontTime=0;scatter=0
 constructor(shapes:Collider[],antenna:V,center:V,laser:LaserSpec){
  this.shapes=shapes;this.antenna=antenna;this.center=center;this.laser=laser
 }
 update(t:number,h:number,r:Protection,nav:Navigation|undefined,{echo,laser}:MeasuredWater){
  this.station=false
  if(!nav){this.command=0;return}
  const pose=relativeMount(nav,this.antenna,this.center,t),fx=rotate(pose.q,X)
  const speed=this.speed=dot(pose.v,fx)
  this.side=pose.p[2]-r.track
  if(Math.abs(speed)>.24)this.integral=clamp(this.integral+h*.38*this.side/(1+(this.side/1.8)**2),-1.1,1.1)
  this.goal=r.mode?Math.atan2(this.side+this.integral,1.4):0
  if(echo&&this.lastPing!==echo.id){
   this.lastPing=echo.id;this.fits=bedPatches(echo)
  }
  if(laser&&this.lastScan!==laser.id){
   this.lastScan=laser.id;this.frontTime=t
   this.front=frontRange(laser,this.laser,r.front,t,speed).gap
  }
  const bow=this.front-(t-this.frontTime)*speed
  this.lidar=Number.isFinite(bow)?bow:-1
  const missing=!echo||!this.fits.length||t-echo.start>r.hold
  if(!this.blind&&missing&&t>.35)this.interruptions++
  this.blind=missing;this.standoff=-1;this.gap=-1
  let danger=Infinity,cause=0
  this.slope=this.scatter=0
  if(!missing){
   this.gap=Infinity
   for(const p of this.fits){
    const slope=dot(p.gradient,fx)
    const gap=bottomGap(p,pose,this.shapes)
    const available=gap-r.clearance-2*p.scatter
    const distance=(slope>.025||available<0)?available/Math.max(.025,slope):Infinity
    if(gap<this.gap){
     this.gap=gap
     this.slope=slope
     this.scatter=p.scatter
    }
    if(distance<danger){danger=distance;this.standoff=danger;cause=1}
   }
  }
  if(r.mode===3&&bow-.58<danger){danger=bow-.58;cause=2}
  let v=r.target
  if(r.mode>=2){
   if(missing){
    // A missing packet cannot justify an assumption that the channel is clear.
    v=0
   }else{
    // Distance = v*tau + v²/2a. Latch a stop near the measured limit,
    // then regulate station using navigation samples and thrust only.
    const a=r.decel*tau(r.delay)
    v=Math.min(v,Math.sqrt(a*a+2*r.decel*Math.max(0,danger))-a)
    if(this.trigger<0&&danger<.29){
     this.trigger=t;this.reference=pose.p[0]+clamp(danger-.155,-.38,.14);this.cause=cause;this.desiredYaw=course(pose.q)
    }
   }
   if(this.trigger>=0){
    this.station=true
    const ex=this.reference-pose.p[0],ez=-this.side
    const blend=1-Math.exp(-h/.145)
    this.hx+=blend*(pose.v[0]-this.hx)
    this.hz+=blend*(pose.v[2]-this.hz)
    this.sumX=clamp(this.sumX+h*ex,-.42,.42)
    this.sumZ=clamp(this.sumZ+h*ez,-.72,.72)
    // Underactuated: direct the thrust axis across the current as the
    // hull slows down. Until it has yawed, only its axial projection is available.
    const goal=Math.atan2(-ez+.54*this.hz-.46*this.sumZ,.084+Math.max(0,ex))
    const turning=clamp(1.3-2*Math.abs(this.hx),.12,1)
    this.desiredYaw+=clamp(angleError(goal-this.desiredYaw),-h*.92*turning,h*.92*turning)
    this.goal=this.desiredYaw
    const fxPlan=clamp(1.33*ex+.27*this.sumX,-.51,missing?0:.31)
    const fzPlan=clamp(1.15*ez+.33*this.sumZ,-.41,.41)
    v=fxPlan*fx[0]+fzPlan*fx[2]
    this.force=clamp(41*(v-1.78*(this.hx*fx[0]+this.hz*fx[2])),-44,19)
    this.moment=clamp(15*angleError(this.goal-course(pose.q))-10.7*nav.w[1],-9.5,9.5)
   }
  }
  this.command=v
 }
 get heading(){return this.goal}
}
function tau(delay:number){return Math.max(0,delay)+.21}
