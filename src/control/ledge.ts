import type {V} from '../math/linear.ts'
import type {Estimation} from '../sensors/legs.ts'
import {type LedgePacket,fanCount,fanRays,samplePoint} from '../sensors/ledge.ts'
import type {Values} from '../experiments/lab.ts'

/** Independent of the terrain object. Route convention is world +X.
 * Use the last supported return as a conservative lower bound on the
 * leading edge. Stop by requesting gait deceleration, never by locking
 * the floating base or overwriting a joint. */
export class LedgeGuard{
 biped:boolean;last=-1;scans=0;valid=0;hits=0;lost=0
 stop=false;trip=-1;stopX=0;hold=false;stale=false
 reach=0;brake=0;distance=-1;line=Infinity;observed=false
 private confirmed=Infinity
 private recent=-1
 points:V[]=[]
 origin:V=[0,0,0]
 constructor(human:boolean){this.biped=human}
 detect(p:LedgePacket){
  if(p.time===this.last)return
  this.last=p.time;this.scans++;this.lost=p.lost;this.origin=p.origin
  const edges:number[]=[]
  this.valid=0;this.points=[]
  for(let j=0;j<fanCount;j++){
   let prev:V|undefined,seen=false
   for(let k=0;k<fanRays;k++){
    const i=j*fanRays+k
    const q=p.ranges[i]>0?samplePoint(p,i):undefined
    if(q)this.valid++
    if(q&&k%4===0)this.points.push(q)
    if(!seen&&prev&&(!q||prev[1]-q[1]>.185)){
     if(prev[0]>p.origin[0]-.01)edges.push(prev[0])
     seen=true
    }
    prev=q
   }
  }
  this.hits=edges.length
  if(edges.length>=2){
   edges.sort((a,b)=>a-b)
   const candidate=edges[edges.length-2]
   if(!this.stop&&this.recent>=0&&p.time-this.recent<.17&&Math.abs(candidate-this.line)<.26){
    this.confirmed=Math.min(this.confirmed,this.line,candidate)
    this.observed=true
   }
   this.line=candidate;this.recent=p.time
  }
  if(p.time-this.recent>.24&&!this.stop){this.confirmed=Infinity;this.observed=false}
 }
 step(packet:LedgePacket|undefined,s:Estimation,t:number,request:number,armed:boolean,reserve:number){
  if(packet)this.detect(packet)
  const x=s.state.p[0],v=Math.max(s.state.u[0],0)
  const age=this.last<0?t:Math.max(0,t-this.last)
  const lag=this.biped?.46:.34,a=this.biped?1.1:1.72
  const toe=this.biped?.232:.305
  this.brake=toe+reserve+(lag+Math.min(.28,age))*v+v*v/(2*a)
  this.distance=this.observed?this.confirmed-x:-1
  this.reach=this.observed?this.distance:Math.max(0,...this.points.map(p=>p[0]-x))
  this.stale=age>.20||this.last>=0&&this.valid<fanCount*2
  this.hold=armed&&(this.stale||this.last<0||!s.ready)
  if(!armed){this.stop=false;this.trip=-1;this.stopX=0}
  else if(!this.stop&&s.ready&&this.observed&&this.distance<=this.brake){
   this.stop=true;this.trip=t;this.stopX=x
  }
  return this.hold||this.stop?0:request
 }
 read(t:number):Values{
  return {observedEdge:+this.observed,edgeRange:this.distance,brakeRange:this.brake,rangeLimit:this.reach,
   ledgeStop:+this.stop,rangeHold:+this.hold,stopTime:this.trip,stopX:this.stopX,scanCount:this.scans,scanLost:this.lost,
   scanAge:this.last<0?-1:(t-this.last)*1e3,scanStale:+this.stale,supportRays:this.valid,edgeFans:this.hits}
 }
 extra():Values{
  const out:Values={fanPoints:this.points.length,fanTime:this.last,limitX:this.observed?this.confirmed:0}
  const put=(k:string,p:V)=>{out[k+'X']=p[0];out[k+'Y']=p[1];out[k+'Z']=p[2]}
  put('fan',this.origin)
  this.points.forEach((p,j)=>put('echo'+j,p))
  return out
 }
}
