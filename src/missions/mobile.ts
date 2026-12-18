import {worstGate,extreme} from './survey.ts'
import {clamp,sub,rotate,norm,X,Y,type V} from '../math/linear.ts'
import {checkpoints,parkX,gate} from '../environment/apron.ts'
import {barrier,install} from '../environment/installations.ts'
import {ApronGuidance} from '../control/apron.ts'
import {FlightSystem} from '../experiments/flight.ts'
import {MarineSystem} from '../experiments/marine.ts'
import {VehicleSystem} from '../experiments/vehicle.ts'
import type {Values} from '../experiments/lab.ts'
import {mappingMount} from '../models/quad.ts'
import {wheelbase} from '../models/rover.ts'
import {gnssPredict,Sampled,type Navigation} from '../sensors/sample.ts'
import {lens,projectWorld} from '../sensors/camera.ts'
import type {Director,Work} from './director.ts'
import {chart} from './plans.ts'

function fix(d:Director,nav:Navigation,t:number){
 const p=gnssPredict(nav,t)
 d.navigate(p,nav.v,nav.positionTime)
 return p
}
export const boardLens=lens(chart.width,chart.height,chart.fov)
/** A geometric corner detector, not RGB image synthesis. The known
 * square is the same object drawn and registered as a solid fixture. */
export function boardObservation(s:FlightSystem){
 const b=s.primary,c=boardLens,pose={p:b.world(sub(mappingMount.camera,s.design.model.props.center)),q:b.q}
 const corners=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([a,z])=>
  projectWorld(c,pose,[chart.x,chart.y+a*.5*chart.side,chart.z+z*.5*chart.side]))
 if(corners.some(p=>!p||p.u<0||p.v<0||p.u>=c.width||p.v>=c.height))return [0,0]
 const x=corners.map(p=>p!.u)
 return [Math.max(...x)-Math.min(...x),1]
}
export function airborne(d:Director,p:Values,gauge?:(s:FlightSystem,t:number,ready:boolean)=>boolean):Work{
 const s=new FlightSystem(p),rig=s.rig()
 install(s.world,rig.visuals,'chart','摄影标板',[barrier([.04,chart.side,chart.side],[chart.x+.02,chart.y,chart.z],'标板'),
  barrier([.055,chart.y,.055],[chart.x+.055,chart.y/2,chart.z],'立柱')])
 const detector=new Sampled(12,321,{delay:.085,resolution:.25,sigma:p.noise*.55,dropout:p.lossRate*.01})
 let hold:V|undefined,valid=false,pass=0
 s.destination=(nav,t)=>{
  const position=fix(d,nav,t),[x,y]=position
  if(!d.active||t-d.lastFix>.25)return hold??=[...position]
  hold=undefined
  if(d.round!==pass){pass=d.round;s.apron=new ApronGuidance()}
  if(d.local<checkpoints.length){
   const point=s.apron!.target(nav,t,p.pace,1.13,0,0)
   if(x>d.stepX+.36)d.complete()
   return point
  }
  const arch=p.survey&&d.local>=6&&d.local<=10
  if(p.survey&&d.local===10){
   const g=checkpoints[worstGate(d.events)]
   d.stepX=g.x-4.6;d.stepZ=g.z
  }
  const height=d.goal.y!,distance=Math.hypot(d.dx,d.dz),steady=distance<.16&&Math.abs(y-height)<.11&&norm(nav.v)<.16
  if(d.goal.work){
   let image=boardObservation(s)
   if(arch){
    const g=checkpoints[d.local===10?worstGate(d.events):9-d.local]
    const b=s.primary,pose={p:b.world(sub(mappingMount.camera,s.design.model.props.center)),q:b.q}
    const ends=[-1,1].map(k=>projectWorld(boardLens,pose,[g.x-gate.depth/2,gate.height+gate.post/2,g.z+k*(gate.half+gate.post)]))
    image=ends.every(q=>q&&q.u>=0&&q.u<chart.width&&q.v>=0&&q.v<chart.height)?[Math.abs(ends[0]!.u-ends[1]!.u),1]:[0,0]
   }
   const packet=detector.sample(t,image,1)
   valid=!!packet&&!!packet.value[1]&&packet.value[0]>130&&t-packet.time<.25
   d.atWork=distance<.35
   const readable=gauge?.(s,t,valid&&steady)??true
   if(d.sample(packet,valid&&steady,10,.8)&&readable)d.complete()
  }else if(d.dwell(steady,.45))d.complete()
  const lead=clamp(d.dx,-p.pace*2.85/3.4,p.pace*2.85/3.4)
  return [x+lead,d.goal.y!,d.stepZ]
 }
 return {rig,lastSample:()=>detector.last?.time??-1,guide:()=>{},audit:()=>({p:s.primary.p,watts:s.power,
  fault:s.impulse>0||rotate(s.primary.q,Y)[1]<.34?5:s.rotors.some(r=>!r.enabled)||s.cutoff||!s.battery.soc?7:
   s.primary.p[0]>parkX-.5&&s.apron!.cleared<checkpoints.length?5:0}),
  extra:()=>({opGates:pass*checkpoints.length+s.apron!.cleared,opAligned:+valid,opAltitude:d.goal.y!,opSensorTime:detector.last?.time??-1})}
}

export function sounding(d:Director,p:Values,h:number):Work{
 const s=new MarineSystem(p),rig=s.rig(h),helm=s.helm
 helm.depth.spec.dropout=p.lossRate*.01
 let target=0,course=0
 s.autopilot=(dt,time)=>{
  const state=helm.feedback
  if(state)fix(d,state,time)
  const enable=d.active&&!!state&&time-d.lastFix<.23
  if(p.survey&&d.index>=2&&d.index<=6){
   let lo=d.events.arrivalX0,hi=d.events.arrivalX1
   const mid=(d.events.mean0+d.events.mean1)/2
   for(let i=2;i<d.index;i++){
    if(d.events['mean'+i]>mid)lo=d.events['arrivalX'+i]
    else hi=d.events['arrivalX'+i]
   }
   d.stepX=(lo+hi)/2
  }
  const reverse=p.survey?d.dx<0:d.local>=2
  // The bow stays upstream during the reverse transect. Invert the
  // cross-track correction with thrust, not the orientation of the hull.
  // PD station keeping around a velocity-regulated plant. Damping
  // uses GNSS velocity so that the return is not sampled in a coast.
  target=enable?clamp(.92*d.dx-.66*d.vx,-Math.min(.79,p.pace),p.pace):0
  course=clamp((reverse?-1:1)*.24*d.z+.25*d.vz,-.32,.32)
  helm.control(dt,true,target,course,0,0)
  if(!enable)return
  const near=Math.abs(d.dx)<.075&&Math.abs(d.dz)<.26
  const settled=near&&d.speed<.12
  d.atWork=near&&!!d.goal.work
  if(d.goal.work){
   if(d.sample(helm.depth.last,settled&&helm.clearance>.09,13,1.1))d.complete()
  }else if(d.dwell(settled,.75))d.complete()
 }
 return {rig,lastSample:()=>helm.depth.last?.time??-1,guide:()=>{},audit:()=>({p:s.b.p,watts:s.drives.power,
  fault:s.berthImpulse>.1||s.contactImpulse>.1||s.maxRoll>60?5:helm.stop?7:0}),
  extra:()=>({opReverse:+(target<-.01),opRequest:target,opHeading:course*180/Math.PI,
   opSensorTime:helm.depth.last?.time??-1,opRepeat:p.survey?d.events.done7>=0?Math.abs(d.events.mean0-d.events.mean7)*1000:-1:d.events['done'+(d.origin+2)]>=0?Math.abs(d.events['mean'+d.origin]-d.events['mean'+(d.origin+2)])*1000:-1})}
}

export function transect(d:Director,p:Values,h:number,returnStart=Infinity,allowReturn=()=>true):Work{
 const s=new VehicleSystem(p,h),rig=s.rig()
 const previous=d.plan.steps.map((g,i)=>d.plan.steps.findIndex((s,k)=>k<i&&s.work&&s.x===g.x&&s.z===g.z))
 const gauge=new Sampled(24,p.seed+71,{delay:.04,sigma:.12*p.noise,resolution:.01,dropout:p.lossRate*.01})
 const guide=(t:number)=>{
  const nav=s.lastNav
  if(nav)fix(d,nav,t)
  const enabled=d.active&&!!nav&&t-d.lastFix<.23&&(d.index<returnStart||allowReturn())
  // Separate entry and exit thresholds so receiver noise cannot
  // repeatedly release the parking brake at the edge of a station.
  if(p.survey&&d.index>=5&&d.index<7){
   const peak=extreme(d.events,5,1)
   d.stepX=d.events['arrivalX'+peak]-2*(d.index-4)
   d.stepZ=d.index===6?d.events.arrivalZ5:d.events['arrivalZ'+peak]
  }
  const sign=d.round%2||d.index>=returnStart?-1:1
  s.reverse=sign<0&&(d.index<returnStart||allowReturn())
  const prior=previous[d.index],revisit=p.retrace&&prior>=0
  if(revisit){
   // Observed arrival, never body truth. In reverse, lead the pursuit
   // target beyond this remembered location by the capture radius.
   d.stepX=d.events['arrivalX'+prior]
   d.stepZ=d.events['arrivalZ'+prior]
  }
  const distance=Math.max(0,sign*d.dx+(revisit?.13:0)),near=distance<(d.atWork?.245:.13)
  const pass=!p.survey&&d.index>=returnStart&&d.index+1<d.plan.steps.length
  const request=pass?Math.min(p.pace,1.74):Math.min(s.reverse?Math.min(p.pace,2.05):p.pace,Math.sqrt(2*1.55*distance),Math.max(.19,1.48*distance))
  p.target=enabled&&(!near||pass)?request:0
  p.brake=enabled&&(!near||pass)?0:60
  if(nav){
   const dir=rotate(nav.q,X),L=Math.min(Math.max(.5,distance),1.26+.61*d.speed)
   const prev=p.survey&&d.index>=5?{x:d.events["arrivalX"+(d.index-1)],z:d.events["arrivalZ"+(d.index-1)]}:revisit?{x:d.events['arrivalX'+(d.index-1)],z:d.events['arrivalZ'+(d.index-1)]}:d.plan.steps[d.index-1]
   const a=clamp((d.x+sign*L-(prev?.x??0))/(d.stepX-(prev?.x??0)),0,1)
   const z=d.z-(prev?.z??0)*(1-a)-d.stepZ*a
   const across=z*dir[0]+sign*L*dir[2]
   p.steer=near?0:clamp(Math.atan2(2*wheelbase*across,L*L+z*z)-sign*.12*nav.w[1],-.34,.34)*180/Math.PI
  }
  const dz=s.contacts.map(g=>g.bed?.dz??0)
  const loaded=s.contacts.every(g=>g.load>4&&!!g.bed)
  const sample=gauge.sample(t,[250*dz.reduce((a,b)=>a+b,0),+loaded],1)
  if(!enabled)return
  if(pass&&distance<=.19&&Math.abs(d.dz)<.38){d.complete();return}
  if(sign*d.dx<-.42){d.fail(9);return}
  d.atWork=near
  const ready=near&&Math.abs(d.dz)<.34&&d.speed<.076&&sample?.value[1]===1
  if(d.goal.work?d.sample(sample,ready,16,.85):d.dwell(ready,.6))d.complete()
  else if(near&&t-d.started>32+d.windowSeconds)d.fail(8)
 }
 return {rig,lastSample:()=>gauge.last?.time??-1,guide,audit:()=>({p:s.chassis.p,watts:s.driver.power,
  fault:s.tip>58||s.wallImpulse>.1?5:s.off||s.driver.pack.soc<=0?7:0}),
  extra:()=>({opSensorTime:gauge.last?.time??-1,opReverse:+s.reverse,opRequest:s.reverse?-p.target:p.target,opBrake:p.brake})}
}
