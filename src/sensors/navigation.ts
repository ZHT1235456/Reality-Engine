import {type V,sub,unrotate,expQ,Y,zero} from '../math/linear.ts'
import {type Pose} from '../geometry/shapes.ts'
import {angleError,course} from '../control/course.ts'
import {Sampled,type Sample,type Navigation} from './sample.ts'
import {TimelineEKF,initialPlanar,type Update} from './ekf.ts'

export type GroundMotion=Pose&{a:V;w:V;v:V}
export type NavigatorSpec={noise:number;seed:number;delay:number;drop:number;wheelRadius:number;initial:number;late:boolean}
const sig=(noise:number)=>Math.max(.15,noise)
/** The controller only consumes delivered packets. The plant synthesizes
 * ground truth IMU, a level compass, encoders and GPS in separate streams. */
export class GroundNavigation{
 gyro:Sampled;accel:Sampled;compass:Sampled;position:Sampled;velocity:Sampled;wheel:Sampled;angle:Sampled
 spec:NavigatorSpec;filter:TimelineEKF;private last=new Map<string,number>()
 inhibited=false;glitch=false;gpsTime=-1;filtered?:Navigation;measuredSteer=0
 constructor(s:NavigatorSpec){
  this.spec=s
  const {noise:k,seed,delay,initial}=s
  this.gyro=new Sampled(120,seed+1,{sigma:.003*k,bias:.004*k,randomWalk:.00018*k,delay:.004,resolution:.0004*k})
  this.accel=new Sampled(120,seed+2,{sigma:.034*k,bias:.018*k,randomWalk:.0012*k,delay:.004,resolution:.003*k})
  this.compass=new Sampled(30,seed+3,{sigma:.2*k,randomWalk:.003*k,delay:.022,resolution:.01*k})
  this.position=new Sampled(10,seed+4,{sigma:.038*k,randomWalk:.001*k,resolution:.002*k,delay,dropout:s.drop})
  this.velocity=new Sampled(10,seed+5,{sigma:.027*k,randomWalk:.0015*k,resolution:.002*k,delay})
  this.wheel=new Sampled(60,seed+6,{sigma:.035*k,resolution:.006*k,delay:.006,dropout:s.drop*.25})
  this.angle=new Sampled(60,seed+7,{sigma:.0008*k,resolution:.00025*k,delay:.005})
  this.filter=new TimelineEKF(initialPlanar(0,0,0,initial))
 }
 get speed(){
  const x=this.filter.state.x
  return x[3]*Math.cos(x[2])-x[4]*Math.sin(x[2])
 }
 private emit(a:Update[],t:number,type:Update['type'],s:Sample|undefined,data:number[],sigma:number[]){
  if(!s||this.last.get(type)===s.time)return
  this.last.set(type,s.time)
  a.push({type,time:this.spec.late?s.time:t,data,sigma})
 }
 sense(t:number,b:GroundMotion,g:V,spin:number[],steering:number){
  const a:Update[]=[],k=sig(this.spec.noise)
  const omega=this.gyro.sample(t,unrotate(b.q,b.w))
  const accel=this.accel.sample(t,unrotate(b.q,sub(b.a,g)))
  const mag=this.compass.sample(t,unrotate(b.q,[22,0,1]))
  const enc=this.wheel.sample(t,spin)
  const angle=this.angle.sample(t,[steering])
  this.measuredSteer=angle?.value[0]??0
  if(omega&&accel)this.emit(a,t,'imu',omega,[omega.value[1],accel.value[0],accel.value[2]],[])
  if(mag)this.emit(a,t,'compass',mag,[angleError(Math.atan2(mag.value[2],mag.value[0])-Math.atan2(1,22))],[.011*k])
  if(enc){
   const u=.5*(enc.value[2]+enc.value[3])*this.spec.wheelRadius
   this.emit(a,t,'wheel',enc,[u],[.072+.025*Math.abs(u)])
  }
  // Freeze the availability flag at capture and preserve the original
  // measurement time. Do not leak a rejected fix through the velocity stream.
  const capture=t+1e-10>=this.position.next
  const gps=this.position.sample(t,[b.p[0]+(this.glitch?8:0),b.p[2],this.inhibited?0:1],2)
  if(capture)this.glitch=false
  const vel=this.velocity.sample(t,[b.v[0],b.v[2]])
  if(gps&&gps.value[2]&&vel&&gps.time===vel.time){
   this.gpsTime=gps.time
   this.emit(a,t,'gps',gps,[gps.value[0],gps.value[1],vel.value[0],vel.value[1]],[.04*k,.04*k,.031*k,.031*k])
  }
  const s=this.filter.update(t,a),x=s.x
  const estimate:Navigation={p:[x[0],0,x[1]],v:[x[3],0,x[4]],q:expQ(Y,x[2]),w:[0,s.input.omega-x[5],0],
   mag:mag?mag.value as V:zero(),accel:accel?accel.value as V:zero(),positionTime:this.gpsTime,imuTime:omega?.time??-1}
  this.filtered=estimate
  return estimate
 }
 diagnostics(t:number,b:GroundMotion){
  const s=this.filter.state,{x,P}=s,yaw=course(b.q)
  const a=this.position.last,age=this.gpsTime<0?-1:t-this.gpsTime
  const valid=!!a&&!!a.value[2]
  const mag=this.compass.last?.value,accel=this.accel.last?.value
  return {estX:x[0],estZ:x[1],estYaw:x[2]*180/Math.PI,estV:this.speed,
   gpsX:valid?a!.value[0]:0,gpsZ:valid?a!.value[1]:0,gpsValid:Number(valid),gpsAge:age,
   gpsError:valid?Math.hypot(b.p[0]-a!.value[0],b.p[2]-a!.value[1]):-1,
   estError:Math.hypot(b.p[0]-x[0],b.p[2]-x[1]),estHeadingError:angleError(yaw-x[2])*180/Math.PI,
   gyroBias:x[5],accelBias:x[6],stdPosition:Math.sqrt(P[0]+P[9]),stdHeading:Math.sqrt(P[18])*180/Math.PI,
   steeringReading:this.measuredSteer,imuGyro:this.gyro.last?.value[1]??0,imuAx:accel?.[0]??0,imuAz:accel?.[2]??0,
   magX:mag?.[0]??0,magZ:mag?.[2]??0,ekfRejected:s.rejected,ekfAccepted:s.accepted,rewinds:this.filter.rewound,
   nis:s.nis,dropGps:this.position.dropped,gpsEnabled:Number(!this.inhibited)}
 }
}
