import {TrailPilot} from '../missions/trail-pilot.ts'
import {eyeMount} from '../models/terrain-head.ts'
import {LedgeScanner} from '../sensors/ledge.ts'
import {LedgeGuard} from '../control/ledge.ts'
import {groundTrial} from './trials.ts'
import {platform,inset} from '../environment/catwalk.ts'
import {buildDog} from '../models/dog.ts'
import {buildHuman} from '../models/human.ts'
import {zero,unit,scale,add,sub,plus,norm,expQ,rotate,mv,clamp,logQ,Y,Z,type V} from '../math/linear.ts'
import {Factor} from '../math/dense.ts'
import {inner} from '../math/sparse.ts'
import {World} from '../dynamics/world.ts'
import {plane} from '../geometry/shapes.ts'
import type {AssemblyModel} from '../geometry/assembly.ts'
import {flatRoad,Terrain} from '../environment/terrain.ts'
import {configuration,worldPoint,read3} from '../multibody/floating.ts'
import {footPosition,kneeReserve,type RobotModel} from '../robotics/anatomy.ts'
import {Articulated} from '../robotics/dynamics.ts'
import {LegSensors,type Estimation} from '../sensors/legs.ts'
import {WholeBody} from '../control/wholeBody.ts'
import type {Walking} from '../control/gait.ts'
import {scalar,type FieldFrame} from './fields.ts'
import {channel,param,gravity,type Values,type Rig,type Visual,type Frame,type BodyFrame,type Experiment,type AppliedImpulse} from './lab.ts'

const DEG=Math.PI/180
const sum=(a:number[])=>a.reduce((s,x)=>s+x,0)
const idFor=(i:number)=>i?'link'+i:'base'
export type WalkingFeedback={
 waypoints:Pick<Estimation,'range'|'normal'>
 observe:(obs:Estimation,time:number,request:number)=>number
 load:(state:Articulated)=>V
 wetGrip:number
}
export class RobotSystem{
 eyePitch:number
 scanner?:LedgeScanner;guard?:LedgeGuard
 stepDrawJ=0
 tooling?:(state:Articulated)=>import('../robotics/dynamics.ts').WrenchAt|undefined
 feedback?:WalkingFeedback
 model:RobotModel;p:Values;plant:Articulated;brain:WholeBody;sense:LegSensors;env:Terrain
 pilot?:TrailPilot
 walking:Walking;accelerations:V[];ids:string[];dt:number;initialEnergy:number;initialX:number
 controlTime=0;controlHz:number;rate=0;peakRate=0;airTime=0;longest=0;currentAir=0;minY=Infinity;maxY=-Infinity
 peakTilt=0;peakLoad=0;groundDistance=0;lastCom:V;interrupted=false;emergency=false;tripped=false;fallTime=-1;gaitCrossings=0
 constructor(human:boolean,p:Values,dt:number,scout=false){
  const field=!!p.site,trail=field&&!human
  const m=this.model=(human?buildHuman:buildDog)(p.payload,p.shaft,scout||field,field,p.eyeTrim,!!p.radiometer)
  this.eyePitch=eyeMount(human,scout||field,p.eyeTrim).pitch
  this.dt=dt;this.p=p
  const road={...flatRoad(),grip:p.grip,grade:p.grade/100,height:p.bump*.001,location:p.at,halfWidth:p.width/2}
  const stairs=p.rise?{first:p.firstStep,rise:p.rise/1000,pitch:p.tread,count:p.stairs}:undefined
  this.env=new Terrain({road,stairs,deck:field&&!trail?{...platform(human,p.deck),end:p.edgeAt}:undefined,stones:p.stones/1000,courseDog:trail&&!p.radiometer,rockTrack:trail,trail,thermal:!!p.radiometer,extent:30,style:'road'})
  if(field){
   this.scanner=new LedgeScanner(human,this.env,p.seed,p.noise,p.delay*.001,(p.rangeDrop??p.dropout)*.01)
   this.guard=new LedgeGuard(human)
  }
  const n=unit([-road.grade,1,0])
  m.initial.p[1]=m.height-(m.height-m.initial.p[1])*p.g/9.81*n[1]
  const plant=this.plant=new Articulated(m,{gravity:[0,-p.g,0],terrain:this.env,iterations:p.iter,self:!!p.self})
  plant.s.p=scale(n,m.initial.p[1]+p.drop)
  plant.s.q=expQ(Z,Math.atan(road.grade))
  plant.s.u[0]=p.start
  plant.k=m.tree.pose(plant.s);plant.senseAtRest()
  const preload=m.tree.inverse(plant.k,plant.env.gravity)
  plant.feet.forEach((f,i)=>m.tree.row(plant.k,m.pads[i].link,f.p,f.force,preload,-1))
  plant.motors.forEach((a,j)=>a.reset(plant.s.j[j],preload[j+6]))
  const stat=plant.diagnostics()
  this.lastCom=stat.com;this.initialEnergy=stat.ledger;this.initialX=stat.com[0]
  this.minY=this.maxY=plant.s.p[1]
  this.brain=new WholeBody(m)
  // On risers, protect the trailing leg from a nearly straight-knee
  // configuration. Only changes the height request in the WBC loop.
  if(human&&p.kneeMargin>0)this.brain.gait.reachReserve=kneeReserve(m.legs[0],p.kneeMargin*DEG)
  this.sense=new LegSensors(m,this.env,p.seed,p.noise,p.delay*.001,p.dropout*.01)
  if(this.env.spec.courseDog)this.pilot=new TrailPilot(this.sense.estimate.range)
  if(this.pilot)this.brain.gait.fissure=this.pilot.gap
  this.walking={rockTrack:this.env.spec.rockTrack,speed:p.target,gait:p.gait,lift:p.lift*.001,gain:p.gain,friction:p.mu,enabled:!!p.balance,horizon:p.horizon,optimizer:p.optimizer,stairs:!!p.rise}
  this.accelerations=m.tree.links.map(zero)
  this.ids=m.tree.links.map((_,i)=>idFor(i))
  this.controlHz=Math.ceil(480*dt-1e-8)/dt
  this.rate=this.peakRate=Math.ceil(dt*p.rate-1e-8)/dt
 }
 attachFeedback(f:WalkingFeedback){
  this.feedback=f
  Object.assign(this.sense.estimate,f.waypoints)
 }
 command(name:string){
  const {p,plant:d}=this
  if(name==='jump')this.brain.gait.requestJump(d.time)
  else if(name==='stop')this.interrupted=true
  else if(name==='resume'){this.interrupted=false;this.emergency=false;this.tripped=false}
  else if(name==='off')this.emergency=true
  else if(name==='fail'||name==='restore')d.motors[this.model.legs[0].knee-1].winding=name==='restore'
  else if(name==='push')d.kick(0,d.k[0].p,[0,0,p.push])
 }
 step(dt:number){
  const {p,plant:d,walking:cmd,brain,sense,model:m}=this
  const start=d.k,t0=d.time
  this.stepDrawJ=0
  d.env.gravity=[0,-p.g,0];this.env.spec.road.grip=p.grip*(this.feedback?.wetGrip??1)
  Object.assign(cmd,{speed:this.interrupted?0:p.target,friction:p.mu,gain:p.gain,enabled:!!p.balance&&!this.emergency&&!this.tripped,lift:p.lift*.001})
  let rate=p.rate
  // Resolve rapid loading and joint reversal with additional physical substeps.
  // Control sampling remains tied to simulated time.
  if(p.refine&&(brain.gait.jump!=='grounded'&&brain.gait.jump!=='settle'||Math.abs(d.s.u[1])>.78||norm(read3(d.s.u,3))>3.5))
    rate=Math.max(rate,3840)
  const count=Math.round(this.controlHz*dt)*Math.ceil(rate/this.controlHz-1e-8),h=dt/count
  this.rate=count/dt;this.peakRate=Math.max(this.peakRate,this.rate)
  for(let i=0;i<count;i++){
   const time=t0+i*h
   if(time>=this.controlTime-1e-9){
    const est=sense.observe(d)
    if(this.scanner&&this.guard){
     const packet=this.scanner.read(d.k[m.kind==='human'?d.k.length-1:0],time)
     cmd.speed=this.guard.step(packet,est,time,this.interrupted?0:p.target,!!p.protect,p.reserve)
    }
    if(this.pilot&&est.ready&&cmd.enabled)this.pilot.drive(brain,est,cmd,time,1/this.controlHz,p.lift*.001)
    if(this.feedback)cmd.speed=this.feedback.observe(est,time,this.interrupted?0:p.target)
    if(p.cut&&est.ready&&rotate(est.state.q,Y)[1]<Math.cos(p.cut*DEG)){
     this.tripped=true;cmd.enabled=false
    }
    brain.update(time,1/this.controlHz,est,cmd,d.env.gravity)
    this.controlTime+=1/this.controlHz
   }
   const wind=p.wind,drag=wind?.5*1.225*(m.kind==='dog'?.13:.43)*(wind-d.k[m.torso].vc[2])*Math.abs(wind-d.k[m.torso].vc[2]):0
   const load=this.feedback?.load(d)??(drag?[0,0,drag] as V:undefined)
   const forces=load?[{link:m.torso,point:d.k[m.torso].p,force:load}]:[]
   const tool=this.tooling?.(d)
   if(tool)forces.push(tool)
   d.step(h,brain.commands,forces)
   for(const m of d.motors)this.stepDrawJ+=h*Math.max(0,m.electrical.power)
   const tilt=Math.acos(clamp(rotate(d.s.q,Y)[1],-1,1))/DEG
   if(tilt>=62&&this.fallTime<0)this.fallTime=d.time
   this.peakTilt=Math.max(tilt,this.peakTilt)
   this.peakLoad=Math.max(this.peakLoad,d.support.force[1])
   this.minY=Math.min(this.minY,d.s.p[1]);this.maxY=Math.max(this.maxY,d.s.p[1])
   if(!d.contacts){this.airTime+=h;this.currentAir+=h;this.longest=Math.max(this.longest,this.currentAir)}
   else{
    if(this.currentAir>.004)this.gaitCrossings++
    this.currentAir=0
   }
  }
  d.time=t0+dt
  this.accelerations=d.k.map((v,i)=>scale(sub(v.vc,start[i].vc),1/dt))
  const com=d.diagnostics().com
  this.groundDistance+=Math.hypot(com[0]-this.lastCom[0],com[2]-this.lastCom[2]);this.lastCom=com
 }
 frame(){
  const {plant:d,model:m}=this
  const b:Record<string,BodyFrame>={}
  d.k.forEach((s,i)=>{
   b[this.ids[i]]={p:s.p,q:s.q,v:s.vc,w:s.w,L:mv(s.I,s.w),a:this.accelerations[i],mass:m.tree.links[i].mass}
  })
  return b
 }
 apply(hit:AppliedImpulse){
  const id=this.ids.indexOf(hit.body),d=this.plant
  if(id<0)throw Error('Unknown articulated body')
  return d.kick(id,add(d.k[id].p,rotate(d.k[id].q,hit.point)),hit.vector)
 }
 inverseMass(f:Frame,body:string,point:V,dir:V){
  const id=this.ids.indexOf(body),{tree}=this.model,s=configuration(tree.links.length)
  const b=f.bodies.base
  s.q=b.q;s.p=sub(b.p,rotate(b.q,tree.links[0].center))
  s.j.forEach((_,i)=>s.j[i]=f.values['q'+i])
  const k=tree.pose(s),j=tree.row(k,id,add(k[id].p,rotate(k[id].q,point)),dir)
  return inner(j,new Factor(tree.n).factor(tree.matrix(k)).solve(j))
 }

 read(){
  const {plant:d,model:m,sense,brain}=this,stats=d.diagnostics(),s=d.s,est=sense.estimate
  const motor=d.motors
  const deck=this.env.spec.deck
  const status:Values={...(this.pilot?.read()??{maneuver:0,laneGoal:0,jumpClear:0}),...(deck?{edge:inset(deck,stats.com[0],stats.com[2])}:{edge:0}),x:s.p[0],y:s.p[1],z:s.p[2],vx:s.u[0],vy:s.u[1],vz:s.u[2],speed:norm(read3(s.u)),
   mass:m.tree.mass,comX:stats.com[0],comY:stats.com[1],comZ:stats.com[2],comV:stats.velocity[0],
   distance:stats.com[0]-this.initialX,path:this.groundDistance,height:s.p[1]-this.env.height(s.p[0],s.p[2]),peakY:this.maxY,minY:this.minY,
   tilt:Math.acos(clamp(rotate(s.q,Y)[1],-1,1))/DEG,peakTilt:this.peakTilt,fall:this.fallTime,heading:logQ(s.q)[1]/DEG,
   power:sum(motor.map(x=>x.electrical.power)),bus:stats.bus,heat:stats.heat,maxTemp:Math.max(...motor.map(x=>x.temperature)),
   kinetic:stats.kinetic,potential:stats.potential,total:stats.total,mechanical:stats.work,actuatorLoss:stats.loss,shaftEnergy:stats.stored,
   plasticWork:stats.plastic,load:d.support.force[1],peakLoad:this.peakLoad,peakPad:d.peakPad,compression:d.peakCompression*1e3,
   slipWork:d.totalSlip,damping:d.normalDissipation,release:d.separation,stopWork:d.stopLoss,external:d.externalWork,
   residual:stats.ledger-this.initialEnergy,numerical:stats.numerical,unexplained:stats.ledger+stats.numerical-this.initialEnergy,
   torque:Math.max(...motor.map(a=>Math.abs(a.torque))),peakTorque:Math.max(...motor.map(a=>a.peak)),
   permanent:Math.max(...motor.map(a=>Math.abs(a.state.plastic)))/DEG,
   peakStress:Math.max(...motor.map(a=>a.peakStress))/1e6,
   tripped:+this.tripped,active:+(!!this.p.balance&&!this.emergency&&!this.tripped),broken:motor.filter(x=>x.state.broken).length,offline:motor.filter(x=>!x.winding).length,
   support:0,contacts:d.contacts,self:d.selfContacts,zmpX:d.support.zmp[0],zmpZ:d.support.zmp[2],zmpValid:Number(d.support.valid),
   referenceZMP:brain.gait.balance.zmp,measuredZ:sense.estimate.state.p[2],probeAge:d.time-est.time,
   air:this.airTime,longestAir:this.longest,flightCount:this.gaitCrossings,internalHz:this.rate,maxHz:this.peakRate,qp:brain.planner.cost,
   stationarity:brain.planner.projected,controlSpeed:brain.gait.speed,reach:brain.unreachable,
   pelvisShiftMm:brain.gait.pelvisShift*1000,eyePitch:this.eyePitch,
   contactResidual:d.maxResidual,driveResidual:d.maxShaftError}
  motor.forEach((a,i)=>{
   status['q'+i]=s.j[i];status['qd'+i]=s.u[i+6];status['qref'+i]=brain.reference[i]
   status['encoder'+i]=est.state.j[i];status['measTau'+i]=est.torques[i]
   status['tau'+i]=a.torque;status['cmd'+i]=a.command;status['wind'+i]=a.electrical.amps
   status['shaft'+i]=a.state.plastic;status['limit'+i]=a.strength;status['travel'+i]=a.limit.hi-a.limit.lo
  })
  m.legs.forEach((l,i)=>{
   const force=sum(l.pads.map(j=>d.feet[j].force[1]))
   if(force>1)status.support++
   const p=footPosition(l,d.k)
   status['foot'+i]=force;status['footSensor'+i]=sum(l.pads.map(j=>est.forces[j][1]))
   status['fx'+i]=p[0];status['fy'+i]=p[1];status['fz'+i]=p[2]
   status['knee'+i]=motor[l.knee-1].torque;status['contact'+i]=brain.gait.feet[i].touches
  })
  if(this.guard)Object.assign(status,this.guard.read(d.time),{endDistance:this.p.edgeAt-stats.com[0],guardEnabled:this.p.protect})
  else Object.assign(status,{edgeRange:-1,brakeRange:0,endDistance:0,ledgeStop:0,scanAge:-1,supportRays:0,scanLost:0,rangeHold:0})
  return status
 }
 field():FieldFrame{
  const {plant:d,brain}=this,n=d.motors.length,count=n+brain.contacts.length
  const x=new Float64Array(count*3),torque=new Float64Array(count*3),force=new Float64Array(count*3)
  const tau=new Float64Array(count),load=new Float64Array(count),set=new Float64Array(count),pressure=new Float64Array(count)
  d.motors.forEach((m,i)=>{
   const a=d.k[i+1]
   x.set(a.x,3*i);tau[i]=m.torque;set[i]=m.state.plastic
   torque.set(scale(a.axis,m.torque),3*i)
  })
  brain.contacts.forEach((id,j)=>{
   const f=d.feet[id],r=d.pads[id],i=n+j
   const p=worldPoint(d.k[r.link],r.center)
   x.set(plus(p,Y,-r.r),3*i)
   pressure[i]=f.pressure;load[i]=f.force[1];force.set(f.force,3*i)
  })
  return {x,scalars:{tau,load,set,pressure},vectors:{force,torque}}
 }
 rig():Rig{
  const d=this.plant,m=this.model,human=m.kind==='human'
  const joints:[number,number]=[0,m.joints.length],feet:[number,number]=[joints[1],joints[1]+this.brain.contacts.length]
  const world=new World({gravity:d.env.gravity})
  world.add({id:'floor',mass:0,shape:plane()})
  const visuals:Visual[]=[{id:'floor',label:'试验地形',color:0x505660,style:'ground'}],assemblies:Record<string,AssemblyModel>={}
  this.ids.forEach((id,i)=>{
   const model=assemblies[id]=m.assemblies[i]
   world.add({id,mass:0,colliders:model.colliders,p:d.k[i].p,q:d.k[i].q})
   visuals.push({id,label:m.tree.links[i].name,color:0x93a5b6})
  })
  return {world,site:this.env.spec.trail?'plant':this.env.spec.deck?'viaduct':undefined,primary:world.get('base'),visuals,assemblies,terrain:this.env.spec,before:dt=>this.step(dt),
   extra:this.guard?()=>this.guard!.extra():undefined,bodyFrames:()=>this.frame(),read:()=>this.read(),field:()=>this.field(),command:(k)=>this.command(k==='kick'?'push':k),
   impulse:{apply:hit=>this.apply(hit),inverseMass:(f,b,p,n)=>this.inverseMass(f,b,p,n)},
   grid:{type:'probes',count:m.joints.length+this.brain.contacts.length,radius:human?.021:.013,scalars:[
    {...scalar('tau','关节输出力矩','N·m',1,undefined,true),domain:joints},{...scalar('load','足底竖向力','N'),domain:feet},
    {...scalar('pressure','足垫平均压力','kPa',.001),domain:feet},{...scalar('set','永久扭转角','°',1/DEG,undefined,true),domain:joints}],
    glyphs:[{key:'force',label:'足底反力',unit:'N',scale:human?.007:.012},
     {key:'torque',label:'关节力矩矢量',unit:'N·m',scale:human?.026:.1}]}}
 }
}

function legged(human:boolean):Experiment{
 const feet=human?['左足','右足']:['左前','右前','左后','右后']
 return {id:human?'humanoid':'quadruped',name:human?'人形机器人':'四足机器人',category:'足式机器人',stage:6,
  description:human?'H-24 · 浮动基座 · 足底测力 · 零力矩点预瞄':'K-12 · 惯性补偿 · 弹性传动 · 支撑力 MPC',
  duration:human?8:16,hz:240,follow:true,
  inputs:[
   groundTrial(human?'高架检修道':'山谷越野'),
   param('eyeTrim','双目俯角微调','°',0,-12,12,.5),
   {...param('protect','临边自动停步','',1,0,1,1,true),active:p=>human&&!!p.site},
   {...param('edgeAt','检修道尽头 X','m',human?9:15,.8,18,.05),active:p=>human&&!!p.site},
   {...param('reserve','停步附加余量','m',.14,.03,.6,.01,true),active:p=>human&&!!p.site&&!!p.protect},
   {...param('deck','作业面净宽','m',human?1.18:1.72,human?.36:.46,3,.02),active:p=>human&&!!p.site},
   param('target','目标速度','m/s',human?.26:.52,0,human?1.6:2,.01,true),
   {...param('gait','步态','',human?1:2,1,2,1),choices:human?['行走','跑步']:['慢走','小跑']},
   param('grip','地面摩擦系数','',.86,.03,1.6,.01,true),param('mu','控制器摩擦估计','',.65,.03,1.3,.01,true),
   param('lift','期望抬脚高度','mm',human?48:62,15,155,1,true),
   param('gain','关节反馈增益倍率','',1,.1,2,.01,true),param('balance','启用驱动','',1,0,1,1,true),
   param('cut','倾倒保护角（0 关闭）','°',52,0,180,1,true),param('payload',human?'双手负载总和':'背部配重','kg',0,0,human?10:6,.1),param('push','横向试验冲量','N·s',human?3:2,-30,30,.1,true),
   param('shaft',human?'左膝轴半径比':'左前膝轴半径比','',1,.45,1.26,.01),param('drop','释放高度增量','m',0,0,.7,.01),
   param('start','初始速度','m/s',0,-2,2,.1),param('grade','纵坡','%',0,-30,30,1),param('wind','横向风速','m/s',0,-20,20,.5,true),
   param('bump','单段起伏','mm',0,-85,120,1),param('at','起伏中心','m',.9,.6,7,.05),param('width','起伏全宽','m',.49,.24,.64,.01),
   param('stones','固定碎石等效起伏','mm',0,0,72,1),param('rise','阶梯高度差','mm',0,-130,130,1),
   ...(human?[{...param('kneeMargin','跨阶屈膝余量','°',20,0,32,1),active:(p:Values)=>!!p.rise}]:[]),
   param('tread','踏步进深','m',.3,.28,.6,.01),param('firstStep','第一阶位置','m',.49,.36,4,.01),param('stairs','台阶数量','',3,1,12,1),
   param('noise','传感噪声倍率','',0,0,5,.1),param('delay','传感延迟','ms',0,0,24,.5),
   param('dropout','传感丢包率','%',0,0,50,1),param('seed','测量种子','',193,0,100000,1),
   param('rate','求解频率下限','Hz',960,960,7680,480),param('iter','接触迭代','',10,5,48,1),param('refine','冲击步长加密','',1,0,1,1),
   param('self','跨肢自碰撞','',1,0,1,1),param('horizon','预瞄步数','',10,4,24,1),param('optimizer','预测控制迭代上限','',40,8,150,1),gravity],
  channels:[
   ...(!human?[channel('maneuver','地形决策','',0),channel('laneGoal','横向参考','m',3),channel('jumpClear','前足越沟','',0)]:[]),
   channel('comV','质心前进速度','m/s'),channel('distance','前进位移','m'),channel('height','基座离地','m'),
   channel('tilt','基座倾角','°',2),channel('support','支撑足数','',0),channel('load','地面竖向合力','N',1),
   channel('torque','关节力矩幅值','N·m',2),channel('peakTorque','最大关节力矩','N·m',2),
   ...(human?[channel('pelvisShiftMm','骨盆目标下调量','mm',2)]:[]),
   ...feet.map((name,i)=>channel('foot'+i,name+'承重','N',2)),...feet.map((name,i)=>channel('knee'+i,name+'膝力矩','N·m',2)),
   channel('peakTilt','最大倾角','°',2),channel('peakLoad','最大竖向合力','N',2),channel('zmpX','零力矩点 X','m'),
   channel('zmpZ','零力矩点 Z','m'),channel('zmpValid','ZMP 有效','',0),channel('comX','质心 X','m'),channel('comY','质心高度','m'),
   channel('comZ','质心 Z','m'),channel('referenceZMP','换重参考 Z','m'),channel('measuredZ','测量侧向位移','m'),
   channel('peakY','基座最高点','m'),channel('air','无支撑时长','s'),channel('longestAir','最长离地时长','s',4),
   channel('flightCount','腾空后着地次数','',0),channel('peakStress','轴最大剪应力','MPa',1),channel('permanent','轴最大残余扭转','°',2),
   channel('plasticWork','轴塑性耗散','J'),channel('broken','断轴数','',0),channel('offline','断电关节','',0),
   channel('tripped','倾倒保护已触发','',0),channel('active','反馈已启用','',0),channel('power','电机端净功率','W',1),channel('bus','电机净电能','J',1),channel('maxTemp','最高绕组温度','°C',2),
   channel('heat','绕组累计铜损','J'),channel('total','机械能','J',2),channel('mechanical','电磁转矩功','J'),channel('slipWork','滑移耗散','J'),
   channel('damping','接触阻尼损失','J'),channel('contactResidual','法向迭代最大残差','N'),channel('stationarity','优化投影梯度',''),
   channel('residual','原始能量差','J'),channel('numerical','离散耗散估计','J'),channel('unexplained','计入离散项的差额','J'),
   channel('internalHz','内部频率','Hz',0),channel('mass','总质量','kg'),channel('edge','质心投影距临边','m'),
   channel('eyePitch','双目安装俯角','°',1),channel('edgeRange','测得前缘距离','m'),channel('brakeRange','请求停步距离','m'),channel('endDistance','真值 · 质心到尽头','m'),
   channel('ledgeStop','临边停步已触发','',0),channel('scanAge','最新扇扫帧龄','ms',1),channel('supportRays','有效回波','束',0),
   channel('scanLost','扇扫累计丢帧','',0),channel('rangeHold','测距保护等待','',0)],
  commands:[{id:'kick',name:'横向冲量',arg:1},...(!human?[{id:'jump',name:'跳跃',arg:1}]:[]),
   {id:'stop',name:'停步',arg:1},{id:'resume',name:'恢复运动',arg:1},
   {id:'fail',name:human?'左膝断电':'左前膝断电',arg:1},{id:'restore',name:'膝部复电',arg:1},{id:'off',name:'全机关机',arg:1}],
  camera:p=>p.site?(human?{eye:[2.785,1.50+p.drop,2.107],look:[0,.773+p.drop,0],span:2.45,followOffset:[0,.04,0]}:
   {eye:[-1.92,.58+p.drop,2.06],look:[.4,.27+p.drop,0],span:2.5,followOffset:[.4,-.1,0]}):human?{eye:[2.42,1.52+p.drop,2.71],look:[0,.777+p.drop,0],span:2.44,followOffset:[0,-.043,0]}:
   {eye:[.942,.639+p.drop,1.22],look:[0,.219+p.drop,0],span:1.18,followOffset:[0,-.164,0]},
  setup:(p,h)=>new RobotSystem(human,p,h).rig()
 }
}
export const quadruped=legged(false),humanoid=legged(true)
