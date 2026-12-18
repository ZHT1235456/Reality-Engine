import {clamp,rotate,sub,norm,dot,type V} from '../math/linear.ts'
import {pointVelocity,worldPoint} from '../multibody/floating.ts'
import {RobotSystem} from '../experiments/legged.ts'
import {Sampled} from '../sensors/sample.ts'
import type {Values} from '../experiments/lab.ts'
import type {WrenchAt,Articulated} from '../robotics/dynamics.ts'
import {radiometer} from '../models/dog.ts'
import {type Director,type Work} from './director.ts'
import {panel,valveX} from './plans.ts'

/** A guided, low-inertia control plate. The hand pushes along +Z into
 * a Kelvin-Voigt spring. Route the opposing load through the wrist
 * Jacobian, distinct from the observed, delayed travel signal. */
export class RelayBank{
 link:number;shoulder:number;stations:number[];rest:number;angle:number
 pad:V=[0,-.052,0];radius=.041
 travel=0;load=0;hit=-1;peak=0;loss=0;work=0
 constructor(robot:RobotSystem,targets:number[]){
  this.link=robot.model.tree.links.findIndex(l=>l.name==='右腕回旋')
  this.shoulder=robot.model.joints.findIndex(j=>j.label==='右肩外展')
  if(this.link<1||this.shoulder<0)throw Error('未找到右手执行链')
  this.stations=targets
  this.angle=this.rest=robot.model.home[this.shoulder]
  const palm=robot.model.pads.find(p=>p.link===this.link)
  if(!palm)throw Error('右手触点缺失')
  this.pad=palm.center;this.radius=palm.r
 }
 force(d:Articulated,h:number):WrenchAt|undefined{
  const a=d.k[this.link],p=worldPoint(a,this.pad)
  this.hit=-1;this.travel=this.load=0
  if(p[2]+this.radius<=panel.z||p[2]>panel.z+.08)return
  const lateral=Math.max(0,Math.abs(p[1]-panel.y)-panel.halfY)
  for(const [i,x] of this.stations.entries()){
   const dx=Math.max(0,Math.abs(x-p[0])-panel.halfX)
   const span=this.radius**2-dx**2-lateral**2
   if(span<=0)continue
   const compression=p[2]+Math.sqrt(span)-panel.z
   if(compression<=0)continue
   const pt:V=[clamp(p[0],x-panel.halfX,x+panel.halfX),clamp(p[1],panel.y-panel.halfY,panel.y+panel.halfY),panel.z+compression]
   const v=pointVelocity(a,pt)[2]
   const elastic=panel.stiffness*compression+6000*Math.max(0,compression-panel.stroke)
   const f=Math.max(0,elastic+panel.damping*v)
   this.hit=i;this.travel=compression;this.load=f;this.peak=Math.max(this.peak,f)
   this.loss+=h*(f-elastic)*v;this.work+=h*f*v
   return {link:this.link,point:pt,force:[0,0,-f]}
  }
 }
}

/** Synthetic steady thermal loads. Solve net flux, including radiation,
 * by monotone bisection. No claim about an actual pipe or its contents. */
export function surfaceTemperature(heat:number,air=23,epsilon=.9,convection=12){
 const flux=(v:number)=>convection*(v-air)+epsilon*5.670374419e-8*((273.15+v)**4-(air+273.15)**4)
 let lo=air,hi=air+heat/convection
 for(let i=0;i<48;i++){const mid=(lo+hi)/2;if(flux(mid)<heat)lo=mid;else hi=mid}
 return (lo+hi)/2
}
export function apparentTemperature(celsius:number,air=23,emissivity=.9){
 return (emissivity*(celsius+273.15)**4+(1-emissivity)*(air+273.15)**4)**.25-273.15
}
export const valvePoint=(x:number,half:number):V=>[x,.49,-half-1.15+.52]
function hottest(v:Values,offset:number){
 let best=0
 for(let i=1;i<valveX.length;i++)if(v['mean'+(offset+i)]>v['mean'+(offset+best)])best=i
 return best
}
export type InstrumentPort={adjacent?:number[];thermal?:(index:number)=>number;permit?:(station:number,x:number)=>boolean;maintain?:(x:number)=>boolean}
export function industrial(d:Director,p:Values,h:number,port?:InstrumentPort):Work{
 const human=d.plan.platform==='humanoid',s=new RobotSystem(human,p,h)
 const rig=s.rig(),bank=human?new RelayBank(s,d.plan.steps.slice(0,d.period).filter(g=>g.work).map(g=>g.x).concat(port?.adjacent??[])):undefined
 if(bank)s.tooling=plant=>bank.force(plant,1/s.rate)
 const targets=valveX.map((x,i)=>({p:valvePoint(x,p.deck/2),temp:surfaceTemperature(p.hotValve===i+1?p.heatFlux:115+i*8)}))
 const meter=new Sampled(human?80:16,p.seed+104,{delay:human?.021:.075,resolution:human?.05:.1,
  sigma:(human?.08:.35)*p.noise,dropout:d.params.lossRate*.01})
 let interlockWait=0,stage=-1
 let angle=0,hot=-1,alert=0,aligned=false,valid=-1,maxReading=-1,back=false
 const guide=(time:number,dt:number)=>{
  const est=s.sense.estimate
  if(est.ready)d.navigate(est.state.p,est.state.u,est.time)
  const drive=d.active&&est.ready&&time-d.lastFix<.18
  p.target=0
  const retreat=d.local===d.period-1
  if(!bank&&d.local===0&&hot>=0){hot=-1;alert=0;maxReading=-1}
  if(!bank&&d.local===valveX.length){
   hot=hottest(d.events,d.origin);d.stepX=valveX[hot]
   maxReading=d.events['mean'+(d.origin+hot)]
   alert=+(maxReading>=p.threshold)
  }
  // A stop is requested ahead of the station. The foot planner still
  // finishes its current support transfer and decelerates the body.
  const radius=human?.116:.145,drift=human?.034:.055
  if(drive&&!d.atWork){
   if(Math.abs(d.dx)>drift){
    const limit=d.dx<0?Math.min(human?.255:.43,p.pace):p.pace
    p.target=Math.sign(d.dx)*Math.min(limit,Math.max(.10,(Math.abs(d.dx)-.008)*1.68))
   }else d.atWork=true
  }
  if(d.atWork&&drive&&Math.abs(d.dx)>radius&&!d.latched&&!s.brain.gait.walking)d.atWork=false
  const supported=s.model.legs.every(l=>l.pads.reduce((v,i)=>v+est.forces[i][1],0)>10)
  const settled=d.atWork&&drive&&supported&&Math.abs(d.dx)<=radius&&d.speed<.074&&!s.brain.gait.walking
  back=p.target<0
  if(drive&&s.guard?.stop&&!back&&!d.atWork)d.fail(6)
  if(drive&&s.guard?.hold&&time-Math.max(0,s.guard.last)>1.5)d.fail(13)
  if(!drive)p.target=0
  if(retreat){
   if(d.dwell(settled,.6))d.complete()
   return
  }
  const permitted=port?.permit?.(d.local,d.stepX)??true
  if(stage!==d.index){stage=d.index;interlockWait=0}
  // Keep the global deadline and all work/energy budgets running.
  // A supported wait or active hold is not an approach timeout.
  if(!permitted&&settled||bank&&d.mode===4&&d.latched&&settled&&bank.travel>=panel.trip)interlockWait+=dt
  if(bank){
   const m=meter.sample(time,[bank.travel*1000,bank.hit],1)
   const ok=!!m&&time-m.time<.1
   const index=bank.stations.indexOf(d.stepX)
   const stroke=ok&&index>=0&&m.value[1]===index?m.value[0]*.001:0
   if(ok)valid=m.time
   const joint=est.state.j[bank.shoulder]
   const maintain=port?.maintain?.(d.stepX)??false
   const enable=permitted&&settled&&(!d.latched||maintain)&&ok
   if(enable){
    // Approach until the travel transducer sees load. Then regulate
    // displacement about the switch operating stroke with rate limits.
    const step=stroke<.0005?(bank.angle>-.58?-.66:-.21):clamp(6*(stroke-.012),-.12,.19)
    bank.angle=clamp(bank.angle+step*dt,-.87,bank.rest)
   }else bank.angle=Math.min(bank.rest,bank.angle+.68*dt)
   s.brain.upper.set(bank.shoulder,bank.angle)
   angle=-joint*180/Math.PI
   if(!d.latched){
    d.mode=enable?1:!permitted&&settled?3:0
    const good=!!ok&&enable&&stroke>=panel.trip
    if(d.sample(m,good,12,.22)){d.latched=true;d.mode=2;d.since=-1}
   }else if(maintain){
    // Momentary switch. Keep regulating actual stroke while under load.
    d.mode=4
   }else if(d.dwell(!!ok&&settled&&stroke<panel.release&&Math.abs(joint-bank.rest)<.035,.22)){
    d.complete()
   }
  }else{
   const link=s.plant.k[0],position=worldPoint(link,radiometer)
   const axis=rotate(link.q,[0,.07,-1])
   const id=hot>=0?hot:d.local
   const target=targets[id],ray=sub(target.p,position),r=norm(ray)
   angle=180/Math.PI*Math.acos(clamp(dot(ray,axis)/(norm(axis)*r),-1,1))
   aligned=angle<8&&r<2.2
   const m=meter.sample(time,[apparentTemperature(port?.thermal?.(id)??target.temp),+aligned,id],1)
   if(m)valid=m.time
   const ready=!!m&&m.value[1]===1&&m.value[2]===id&&settled
   d.mode=ready?1:0
   if(d.sample(m,ready,12,.82)){
    if(hot>=0)alert=+(Math.min(maxReading,d.mean)>=p.threshold)
    d.complete()
   }
  }
  if(permitted&&d.active&&d.atWork&&d.t-d.started-interlockWait>Math.abs(d.stepX-(d.index?d.events['arrivalX'+(d.index-1)]:0))/Math.min(.21,p.pace)+14+d.windowSeconds)d.fail(8)
 }
 return {rig,guide,lastSample:()=>meter.last?.time??-1,audit:()=>({
  p:s.plant.s.p,watts:s.stepDrawJ/h+(human?0:1.2),
  fault:s.fallTime>=0?5:s.emergency||s.tripped||s.plant.motors.some(m=>!m.winding||m.state.broken)?7:
   bank&&bank.peak>32?11:0}),
  extra:()=>({opAngle:angle,opAligned:+aligned,opHot:hot,opAlarm:alert,opMaximum:maxReading,opReverse:+back,
   ...(port&&bank?{opSwitchX:bank.stations[bank.hit]??-1}:{}),opContact:bank?.hit??-1,opTravel:(bank?.travel??0)*1e3,opForce:bank?.load??0,opPeak:bank?.peak??0,
   opWork:bank?.work??0,opLoss:bank?.loss??0,opSensorTime:valid})}
}
