import {type V,type Q,type M,mm,rotation,diag,zero,Y,conj,rotate,unrotate,sub,add,scale,cross,norm,logQ,mul} from '../math/linear.ts'
import {mappingMount} from '../models/quad.ts'
import {Sampled,type Sample,type Navigation} from './sample.ts'
import {InertialFilter,estimateInitial,crossMatrix,type InertialState,type InertialPacket,type InertialReading} from './inertial.ts'
import type {Body} from '../dynamics/body.ts'

export type AircraftOptions={seed:number;noise:number;delay:number;loss:number;replay:boolean;bias:number;rate:number}
export type ReferenceLinks={satellite:boolean;beacons:boolean;baro:boolean;compass:boolean;pressure:number;temperature:number}
const field:V=[22,-42,1]
const triple=(x:number):V=>[x,x,x]
const tri=(v:number[],j=0):V=>[v[j],v[j+1],v[j+2]]
const lever=(p:V)=>sub(p,mappingMount.imu)
const rad=180/Math.PI
export const barometricPressure=(p0:number,y:number,g:number,kelvin:number)=>p0*Math.exp(-y*g/(287.05*kelvin))
export const barometricHeight=(p0:number,p:number,g:number,kelvin:number)=>-Math.log(p/p0)*287.05*kelvin/g

/** Strapdown readings at the sensor location, not the center of gravity. */
export function localReadings(b:Pick<Body,'a'|'w'|'alpha'|'q'>,g:V,arm:V):InertialReading{
 const r=rotate(b.q,arm)
 const a=add(add(b.a,cross(b.alpha,r)),cross(b.w,cross(b.w,r)))
 return {gyro:unrotate(b.q,b.w),accel:unrotate(b.q,sub(a,g))}
}
export function imuToCenter(x:{p:V;q:Q;v:V},gyro:V,arm:V){
 return {p:sub(x.p,rotate(x.q,arm)),v:sub(x.v,rotate(x.q,cross(gyro,arm)))}
}
/** Transport a joint position / right-attitude uncertainty to a rigidly attached point. */
export function leverCovariance(x:Pick<InertialState,'P'|'q'>,arm:V):M{
 const B=mm(rotation(x.q),crossMatrix(arm)),C=diag(0),P=x.P
 for(let i=0;i<3;i++)for(let j=0;j<=i;j++){
  let sum=P[15*i+j]
  for(let a=0;a<3;a++){
   sum-=B[3*i+a]*P[(6+a)*15+j]+P[i*15+6+a]*B[3*j+a]
   for(let b=0;b<3;b++)sum+=B[3*i+a]*P[(6+a)*15+6+b]*B[3*j+b]
  }
  C[i*3+j]=C[j*3+i]=sum
 }
 return C
}
export type RangeDiagnostic={stamp:number;innovation:number;point:V;accepted:boolean}
export const rangeExpiry=.15
export class Airborne{
 filter:InertialFilter;imuArm:V;anchors:V[];spec:AircraftOptions
 gyro:Sampled;accel:Sampled;compass:Sampled;gnss:Sampled;pressure:Sampled;ranges:Sampled[]
 private delivered=new Map<string,number>()
 private nextFault=false
 current:Navigation
 gnssTime=-1;uwbTime=-1;imuTime=-1;lastBaro=0;lastPressure=0
 links:(RangeDiagnostic|undefined)[]=[];measurements:number[]=[];satelliteCount=0;rangeCount=0
 constructor(center:V,start:V,initial:Q,g:V,anchors:V[],options:AircraftOptions){
  const {seed,noise:n,delay,loss,rate}=this.spec=options
  const s=Math.max(.1,n)
  this.imuArm=sub(mappingMount.imu,center)
  this.anchors=anchors
  this.gyro=new Sampled(rate,seed+21,{sigma:.0015*n,bias:.0025*n,resolution:.0001*n,delay:.003,randomWalk:.00012*n})
  this.accel=new Sampled(rate,seed+22,{sigma:.032*n,bias:.022*n,resolution:.002*n,delay:.003,randomWalk:.0015*n})
  this.compass=new Sampled(40,seed+23,{sigma:.15*n,delay:.018,randomWalk:.003*n,resolution:.01*n})
  this.gnss=new Sampled(10,seed+24,{sigma:.032*n,delay,dropout:loss,resolution:.004*n,randomWalk:.001*n})
  this.pressure=new Sampled(40,seed+25,{sigma:.45*n,delay:.017,randomWalk:.02*n,resolution:.05*n})
  this.ranges=anchors.map((_,i)=>new Sampled(10,seed+30+i,{sigma:.014*n,delay:.023,dropout:loss,resolution:.002*n}))
  this.measurements=anchors.map(()=>-1);this.links=anchors.map(()=>undefined)
  const x={p:add(start,rotate(initial,this.imuArm)),q:initial,v:zero(),bg:zero(),ba:zero()}
  this.filter=new InertialFilter(estimateInitial(x,0,[.022,.055,.025,.007,.06],
   {gyro:zero(),accel:unrotate(initial,scale(g,-1))}),g,
   {gyro:.0008*s,accel:.04*s,gyroWalk:.00016*s,accelWalk:.0016*s},.65)
  this.current={p:start,v:zero(),q:initial,w:zero(),mag:zero(),accel:zero(),imuTime:-1,positionTime:0}
 }
 fault(){this.nextFault=true}
 private fresh(frame:Sample|undefined,id:string):frame is Sample{
  if(!frame||this.delivered.get(id)===frame.time)return false
  this.delivered.set(id,frame.time)
  return true
 }
 sample(t:number,b:Body,flags:ReferenceLinks,clear?:(from:V,to:V)=>boolean){
  const g=this.filter.g,s=Math.max(.1,this.spec.noise),events:InertialPacket[]=[]
  const when=(t0:number)=>this.spec.replay?t0:t
  const raw=localReadings(b,g,this.imuArm)
  const omega=this.gyro.sample(t,raw.gyro),f=this.accel.sample(t,raw.accel)
  if(f&&this.fresh(omega,'inertial')){
   const gyro=tri(omega.value)
   gyro[1]+=this.spec.bias
   this.imuTime=omega.time
   events.push({type:'imu',time:when(omega.time),value:{gyro,accel:tri(f.value)}})
  }
  const mag=this.compass.sample(t,[...unrotate(b.q,field),+flags.compass],3)
  if(this.fresh(mag,'compass')&&mag.value[3])events.push({type:'field',time:when(mag.time),value:tri(mag.value),field,sigma:triple(.22*s)})
  const p0=flags.pressure,T=flags.temperature+273.15
  const ambient=barometricPressure(p0,b.world(this.imuArm)[1],-g[1],T)
  const pressure=this.pressure.sample(t,[ambient,+flags.baro,p0,T],1)
  if(this.fresh(pressure,'pressure')){
   const [p,valid,base,temp]=pressure.value
   this.lastPressure=p
   this.lastBaro=barometricHeight(base,p,-g[1],temp)
   if(valid)events.push({type:'height',time:when(pressure.time),value:this.lastBaro,sigma:.045*s,axis:Y})
  }
  const gps=b.world(add(this.imuArm,lever(mappingMount.gnss)))
  if(this.nextFault&&t+1e-10>=this.gnss.next){gps[0]+=5;this.nextFault=false}
  const fix=this.gnss.sample(t,[...gps,+flags.satellite],3)
  if(this.fresh(fix,'gnss')&&fix.value[3]){
   this.gnssTime=fix.time;this.satelliteCount++
   events.push({type:'position',time:when(fix.time),value:tri(fix.value),lever:lever(mappingMount.gnss),sigma:triple(.034*s)})
  }
  const tag=lever(mappingMount.tag),sensor=b.world(add(this.imuArm,tag))
  for(const [j,anchor] of this.anchors.entries()){
   const scanner=this.ranges[j],last=this.links[j]
   if(last&&t-last.stamp>rangeExpiry){this.links[j]=undefined;this.measurements[j]=-1}
   const valid=flags.beacons&&(!clear||t+1e-10<scanner.next||clear(sensor,anchor))
   const fix=scanner.sample(t,[norm(sub(sensor,anchor)),+valid],1)
   if(!this.fresh(fix,'r'+j))continue
   this.measurements[j]=fix.value[1]?fix.value[0]:-1
   if(!fix.value[1]){this.links[j]=undefined;continue}
   this.uwbTime=fix.time;this.rangeCount++
   events.push({type:'distance',time:when(fix.time),channel:j,value:fix.value[0],anchor,lever:tag,sigma:.016*s})
  }
  const a=this.filter.step(t,events),w=sub(a.input.gyro,a.bg)
  // Store each incoming raw range against its own pre-correction tag estimate.
  // Measurements with equal timestamps use the same order as the Kalman updates.
  for(const m of events)if(m.type==='distance'){
   const j=m.channel!,pair=this.filter.observation(m.type,m.time,j)
   if(!pair)continue
   const {prior,posterior}=pair
   const point=add(prior.p,rotate(prior.q,tag))
   this.links[j]={stamp:this.ranges[j].last!.time,innovation:m.value-norm(sub(point,m.anchor)),point,accepted:posterior.accepted>prior.accepted}
  }
  this.current={...imuToCenter(a,w,this.imuArm),w,q:a.q,accel:sub(a.input.accel,a.ba),mag:mag?tri(mag.value):zero(),imuTime:this.imuTime,positionTime:t}
  return this.current
 }
 diagnostics(t:number,b:Body){
  const n=this.current,x=this.filter.state,P=x.P
  const angle=norm(logQ(mul(conj(b.q),x.q)))*rad
  const age=(v:number)=>v>=0?t-v:-1
  const values:Record<string,number>={estX:n.p[0],estY:n.p[1],estZ:n.p[2],estError:norm(sub(n.p,b.p)),velError:norm(sub(n.v,b.v)),attError:angle,
   rmsP:Math.sqrt(P[0]+P[16]+P[32]),rmsAtt:Math.sqrt(P[6*16]+P[7*16]+P[8*16])*rad,gyroBias:x.bg[1],baro:this.lastBaro,baroPressure:this.lastPressure,
   gnssAge:age(this.gnssTime),uwbAge:age(this.uwbTime),imuAge:age(this.imuTime),fixes:this.satelliteCount,ranges:this.rangeCount,dropGPS:this.gnss.dropped,
   rewinds:this.filter.replays,ekfRejected:x.rejected,ekfAccepted:x.accepted,nis:x.nis,stale:this.filter.stale,
   gyroX:x.input.gyro[0],gyroY:x.input.gyro[1],gyroZ:x.input.gyro[2],accelY:x.input.accel[1]}
  values.activeLinks=0
  for(const [j,r] of this.measurements.entries()){
   values['range'+j]=r
   const l=this.links[j]
   values['age'+j]=l?age(l.stamp):-1
   values['innovation'+j]=l?.innovation??0
   values['used'+j]=l?+l.accepted:-1
   if(l)values.activeLinks++
   for(let k=0;k<3;k++)values['tag'+j+k]=l?.point[k]??0
  }
  const C=leverCovariance(x,scale(this.imuArm,-1))
  values.rmsCG=Math.sqrt(Math.max(0,C[0]+C[4]+C[8]))
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
   values['P'+i+j]=P[i*15+j]
   values['C'+i+j]=C[i*3+j]
  }
  for(let j=0;j<4;j++)values['estQ'+j]=n.q[j]
  return values
 }
}
