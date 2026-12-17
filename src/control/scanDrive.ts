import {type LaserSpec,type MeasuredSweep,laserRay,sampleTime} from '../sensors/lidar.ts'
import {type Navigation} from '../sensors/sample.ts'
import {clamp,unrotate} from '../math/linear.ts'
import {course} from './course.ts'
import {LineTracker} from './feedback.ts'
/** Use only raw on-board ranges in a front corridor above the pavement.
 * Each obstacle column needs several simultaneous returns. Compensate
 * longitudinal age with the current estimated speed. No world hit IDs. */
export function frontRange(f:MeasuredSweep,s:LaserSpec,bumper:number,now:number,speed:number){
 let min=Infinity,count=0,age=-1
 const road:number[]=[]
 for(let j=Math.ceil(s.columns*.25);j<=s.columns*.75;j++){
  const hits:number[]=[]
  let lane=0
  for(let i=0;i<s.angles.length;i++){
   const k=j*s.angles.length+i,r=f.range[k]
   if(r<=0)continue
   const [x,y,z]=laserRay(s,k)
   if(x>0&&Math.abs(z*r)<.95&&y*r<-.285&&y*r>-.68)lane=Math.max(lane,x*r)
   if(Math.abs(z*r)>.405||y*r<-.24||y*r>.4||x<=0)continue
   hits.push(x*r)
  }
  if(lane>0)road.push(lane)
  if(hits.length<2)continue
  hits.sort((a,b)=>a-b)
  const t=now-sampleTime(f,s,j*s.angles.length)
  for(let k=1;k<hits.length;k++){
   if(hits[k]-hits[k-1]>.075)continue
   // Average the contiguous near cluster within a column before taking
   // the minimum across columns. Using just the closest two noisy rays
   // would bias the stopping range as the visible vertical extent grows.
   let end=k+1,sum=hits[k-1]+hits[k]
   while(end<hits.length&&hits[end]-hits[k-1]<=.075)sum+=hits[end++]
   const z=sum/(end-k+1)-speed*t-bumper
   if(z<min){min=z;age=t}
   count++
   break
  }
 }
 road.sort((a,b)=>b-a)
 // Reject a lone ground return. A motion allowance is subtracted from
 // the conservative support distance since the first firing in this scan.
 const support=Math.max(0,(road[2]??0)-bumper-speed*(now-f.start))
 return {gap:min,count,age,support}
}
export type DriveRequest={speed:number;offset:number;stop:number;policy:number;steer:number;deceleration:number;caution:boolean}
export class ScanDriver{
 regulator:LineTracker;bumper:number;steer=0;velocity=0;range=-1;age=-1;count=0;timeout=false
 parked=false;supported=0;rangeLimit=0;clearScans=0;released=0;next=0;lastScan=-1;limit=Infinity;firstBrake=-1
 constructor(L:number,mountOffset:number,center:number){
  this.regulator=new LineTracker(1/60,L,.5+center/L)
  this.bumper=mountOffset
 }
 update(now:number,h:number,p:DriveRequest,nav:Navigation,angle:number,f:MeasuredSweep|undefined,s:LaserSpec){
  const speed=unrotate(nav.q,nav.v)[0]
  if(now+1e-10>=this.next){
   this.next+=1/60
   this.steer=p.policy?clamp(this.regulator.command(speed,nav.p[2]-p.offset,course(nav.q),angle),-.38,.38):p.steer
  }
  if(f&&this.lastScan!==f.id){
   const measurement=frontRange(f,s,this.bumper,now,speed)
   this.lastScan=f.id;this.supported=measurement.support
   this.range=Number.isFinite(measurement.gap)?measurement.gap:-1
   this.count=measurement.count;this.age=measurement.age
   if(this.count){
    this.limit=measurement.gap;this.clearScans=0
   }else if(Number.isFinite(this.limit)){
    this.limit-=h*speed
    // Correct a stale corridor track only when successive scans see
    // traversable ground beyond the predicted occluder.
    this.clearScans=this.supported>this.limit+.25?this.clearScans+1:0
    if(this.clearScans>=2){this.limit=Infinity;this.clearScans=0;this.released++}
   }
  }else{
   if(Number.isFinite(this.limit))this.limit-=speed*h
   this.supported=Math.max(0,this.supported-h*Math.max(0,speed))
  }
  this.timeout=now-(f?.end??0)>Math.max(.28,2.5/s.hz)+s.latency
  const distance=Math.max(0,this.limit-p.stop)
  const cap=Math.min(Math.sqrt(2*distance*p.deceleration),2.3*distance)
  // Brake latch suppresses command chatter when the front returns straddle
  // the threshold. The actuator still supplies all holding force.
  if(p.policy!==2||distance>.12)this.parked=false
  else if(distance<.006)this.parked=true
  if(this.parked&&Math.abs(speed)<.05)this.steer=0
  // Optional stopping-sight limit. Inputs are acquired from the scanner,
  // never the fog parameter, map, vehicle truth or object identities.
  const vis=Math.max(this.supported,Number.isFinite(this.limit)?this.limit:0)
  const a=p.deceleration,penalty=a*(.19+s.latency+.5/s.hz)
  this.rangeLimit=Math.sqrt(penalty**2+2*a*Math.max(0,vis-.16))-penalty
  const blind=p.caution&&this.rangeLimit<.03
  const target=p.policy===2?this.parked||this.timeout||!f||blind?0:Math.min(p.speed,cap,p.caution?this.rangeLimit:Infinity):p.speed
  this.velocity=target
  if(this.firstBrake===-1&&f&&target<p.speed&&p.policy===2&&!this.timeout)this.firstBrake=now
  return {target,steer:this.steer,brake:p.policy===2&&(this.timeout||this.parked||blind)?1:0}
 }
 read(){
  return {releasedTracks:this.released,roadSupport:this.supported,rangeLimit:this.rangeLimit,parked:Number(this.parked),range:this.range,stopGap:Number.isFinite(this.limit)?this.limit:-1,frontHits:this.count,ageAtDetection:this.age,
   commandedSpeed:this.velocity,commandedAngle:this.steer*180/Math.PI,timeout:Number(this.timeout),firstBrake:this.firstBrake}
 }
}
