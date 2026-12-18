import {groundTrial} from './trials.ts'
import {ApronGuidance} from '../control/apron.ts'
import {apronColliders} from '../environment/apron.ts'
import {install,pillar} from '../environment/installations.ts'
import {World} from '../dynamics/world.ts'
import type {Body} from '../dynamics/body.ts'
import {Battery,Rotor,type PropulsionBus} from '../dynamics/power.ts'
import {buildQuad,mappingMount,footY,armGroups,type QuadDesign} from '../models/quad.ts'
import {bodyFromAssembly} from '../geometry/assembly.ts'
import {FlightComputer} from '../control/flight.ts'
import {Avionics,type Navigation} from '../sensors/sample.ts'
import {add,sub,scale,norm,zero,identity,Y,rotate,unrotate,expQ,cross,mul,clamp,dot,type V,type Q} from '../math/linear.ts'
import {propeller,drag,radToRPM,bemt,effectivePolar} from '../aero/propeller.ts'
import {floor} from './rigid.ts'
import {param,gravity,channel,type Values,type Experiment,type Rig} from './lab.ts'

type Motion=NonNullable<Rig['motion']>
export class FlightSystem{
 world:World;primary:Body;design:QuadDesign;flight:FlightComputer;avionics:Avionics
 supply?:PropulsionBus
 battery=new Battery();rotors:Rotor[];nav?:Navigation;params:Values
 navigation?:()=>Navigation|undefined
 destination?:(nav:Navigation,time:number)=>V
 apron?:ApronGuidance
 windVelocity?:V
 mount?:(i:number)=>{body:Body;point:V;axis:V}
 running:boolean;cutoff=false;nextControl=0;controlTime=0
 lift=0;power=0;wind=0;commandWind=0;gustUntil=0;impulse=0;lastImpulse=0
 arms=Array.from({length:4},()=>({rotation:identity(),offset:zero(),detached:false}))
 thrusts=[0,0,0,0];loads:V[]=[zero(),zero(),zero(),zero()]
 induced=[0,0,0,0];actualRPM=[0,0,0,0];baseGoal:V
 constructor(p:Values,mode:'hover'|'takeoff'|'drop'='hover'){
  this.params=p
  this.world=new World({gravity:[0,-p.g,0],iterations:24,slop:2e-5})
  floor(this.world,.6)
  this.design=buildQuad(p.radius??.235,(p.shift??0)*.001,p.payload??0,!!p.mapping,!!p.site)
  const {model,rotors}=this.design
  if(p.site){
   this.apron=new ApronGuidance()
   for(const [i,rotor] of rotors.entries()){
    const [x,y,z]=sub(rotor.pivot,model.props.center)
    model.colliders.push(pillar(x,z,y-.008,y+.008,.127/Math.cos(Math.PI/20),'旋翼扫掠包络 '+(i+1),20))
   }
  }
  const q=expQ([0,0,1],(p.tilt??0)*Math.PI/180)
  const y=mode==='takeoff'?-footY:mode==='drop'?(p.height??1)-Math.min(...this.design.feet.map(f=>rotate(q,f.p)[1]-.009)):(p.initial??(p.site?1.13:.6))-model.props.center[1]
  const b=this.primary=this.world.add({...bodyFromAssembly(model,'quad',[0,y,0],q),surface:{restitution:.07,staticFriction:.78,friction:.59}})
  this.baseGoal=[b.p[0],p.altitude??.6,b.p[2]]
  this.avionics=new Avionics(271828,p.noise??0)
  this.flight=new FlightComputer(b.mass,b.inertia,rotors.map(r=>sub(r.pivot,model.props.center)),rotors.map(r=>r.hand),[...this.baseGoal])
  this.rotors=rotors.map(s=>new Rotor(s.inertia))
  this.running=mode!=='drop'
  if(mode==='hover'){
   const targets=this.flight.mix(b.mass*p.g,zero(),p.rho)
   this.flight.targets=targets
   this.rotors.forEach((r,i)=>{
    r.omega=targets[i]/radToRPM
    const U=propeller(r.omega,p.rho,0,b.world(sub(rotors[i].pivot,model.props.center))[1])
    this.thrusts[i]=U.thrust;this.lift+=U.thrust*rotate(q,Y)[1]
   })
  }
 }
 command(id:string,arg:number){
  if(id==='gust'){this.commandWind=arg;this.gustUntil=this.world.time+1.3}
  if(id==='impulse')this.primary.impulse([arg,0,0],this.primary.world([0,.06,.05]))
  if(id==='stop')this.cutoff=true
  if(id==='restart'){this.cutoff=false;this.running=true}
  if(id==='fail')this.rotors[arg].enabled=false
  if(id==='restore')this.rotors.forEach(r=>{r.enabled=true})
 }
 step(h:number){
  const b=this.primary,w=this.world,p=this.params,t=w.time
  this.nav=this.navigation?this.navigation():this.avionics.sense(t,b,w.options.gravity)
  this.flight.setpoint=this.destination&&this.nav?this.destination(this.nav,t):this.apron&&this.nav?this.apron.target(this.nav,t,p.cruise,p.altitude,p.trim,p.goalX):[this.baseGoal[0]+(p.goalX??0),p.altitude??this.baseGoal[1],this.baseGoal[2]]
  if(t+1e-10>=this.nextControl){
   if(this.running&&!this.cutoff)this.flight.update(t,t-this.controlTime,this.nav,p.g,p.rho)
   this.controlTime=t;this.nextControl=t+1/120
  }
  const gust=t<this.gustUntil?this.commandWind:0
  const air:V=this.windVelocity?[...this.windVelocity]:[p.wind??0,0,p.crosswind??0]
  this.wind=air[0]+=gust
  const rel=sub(b.v,air)
  const vb=unrotate(b.q,rel)
  b.applyForce(rotate(b.q,drag(vb,p.rho,.036)),b.world([0,.012,0]))
  b.applyTorque(scale(b.w,-.002-.001*norm(b.w)))
  this.lift=0
  const requested=(i:number)=>this.running&&!this.cutoff&&!this.arms[i].detached?this.flight.targets[i]:0
  const hotel=4.5+(p.mapping?mappingMount.power:0)
  const drives=this.supply?this.rotors.map((r,i)=>r.drive(requested(i),p.rho)):undefined
  const {gain,auxiliary}=this.supply?.allocate(h,drives!,hotel,p.ambient??25,norm(rel),this.induced.reduce((s,x)=>s+x,0)/4)??{gain:1,auxiliary:hotel}
  const voltage=this.supply?.voltage??(this.battery.soc>0?this.battery.voltage:0)
  let amps=voltage>0?auxiliary/voltage:0
  this.rotors.forEach((rotor,i)=>{
   const geo=this.design.rotors[i],arm=this.arms[i]
   const {body,point,axis}=this.mount?.(i)??{body:b,point:b.world(sub(add(geo.pivot,arm.offset),this.design.model.props.center)),axis:rotate(mul(b.q,arm.rotation),Y)}
   const axial=dot(axis,sub(body.velocityAt(point),air))
   const r=rotor.step(requested(i),h,voltage,p.rho,axial,point[1],p.ambient??25,gain,drives?.[i])
   amps+=r.busCurrent
   this.actualRPM[i]=rotor.omega*radToRPM
   this.induced[i]=r.induced;this.thrusts[i]=arm.detached?0:r.thrust
   const F=scale(axis,r.thrust)
   this.loads[i]=F
   if(!arm.detached||body!==b){
    body.applyForce(F,point)
    // Equal and opposite motor torque plus gyroscopic transport of rotor spin.
    const gyro=cross(body.w,scale(axis,geo.hand*rotor.inertia*rotor.omega))
    body.applyTorque(sub(scale(axis,-geo.hand*r.shaft),gyro))
    if(!arm.detached)this.lift+=F[1]
   }
  })
  if(this.supply){
   if(Math.abs(this.supply.amps-amps)>1e-7)throw Error('ESC bus current residual')
  }else this.battery.step(amps,h)
  this.power=amps*(this.supply??this.battery).voltage
 }
 after(){
  this.impulse=this.world.events.reduce((s,e)=>s+(e.impact?e.jn:0),0)
  if(this.impulse>0)this.lastImpulse=this.impulse
  this.apron?.observe(this.primary,this.design,this.impulse>0)
 }
 values():Values{
  const b=this.primary,up=rotate(b.q,Y),battery=this.supply??this.battery
  const data:Values={tilt:Math.acos(clamp(up[1],-1,1))*180/Math.PI,rpm:this.rotors.reduce((s,r)=>s+r.omega,0)*radToRPM/4,lift:this.lift,power:this.power,mass:b.mass,voltage:battery.voltage,current:battery.amps,soc:battery.soc*100,temperature:Math.max(...this.rotors.map(r=>r.temperature)),impulse:this.lastImpulse,
   error:norm(sub(b.p,this.flight.setpoint)),wind:this.wind,altError:b.p[1]-this.flight.setpoint[1],
   navError:this.nav?norm(sub(this.nav.p,b.p)):0,measuredHeight:this.nav?.p[1]??0,
   support:Math.min(...this.design.feet.map(f=>b.world(sub(f.p,this.design.model.props.center))[1]-.009))}
  if(!this.apron)Object.assign(data,{gates:0,passed:0,margin:0,targetZ:this.flight.setpoint[2]})
  if(this.apron){
   const a=this.apron
   Object.assign(data,{gates:a.cleared,passed:a.crossed,margin:Number.isFinite(a.min)?a.min:0,measuringGap:Number.isFinite(a.min)?1:0,targetZ:this.flight.setpoint[2],trimError:a.offset})
  }
  if(this.nav){
   for(const [name,val] of Object.entries(this.nav)){
    if(Array.isArray(val))val.forEach((v,i)=>data['nav_'+name+i]=v)
    else data['nav_'+name]=val
   }
  }
  this.rotors.forEach((r,i)=>{data['rpm'+i]=r.omega*radToRPM;data['thrust'+i]=this.thrusts[i];data['downwash'+i]=2*this.induced[i];data['current'+i]=r.current})
  return data
 }
 extra():Values{
  const e:Values={}
  this.rotors.forEach((r,i)=>{
   e['angle'+i]=this.design.rotors[i].hand*r.angle
   this.arms[i].rotation.forEach((v,j)=>e['rot'+i+j]=v)
   this.arms[i].offset.forEach((v,j)=>e['offset'+i+j]=v)
   e['detached'+i]=Number(this.arms[i].detached)
  })
  return e
 }
 motion:Motion=(_,e)=>{
  const out:ReturnType<Motion>={}
  this.design.rotors.forEach(({pivot},i)=>{
   const [arm,motor,bell,prop]=armGroups(i)
   const rot=[0,1,2,3].map(j=>e['rot'+i+j]) as Q,offset=[0,1,2].map(j=>e['offset'+i+j]) as V
   const visible=!e['detached'+i]
   const spin=mul(rot,expQ(Y,e['angle'+i]))
   out[bell]=out[prop]={q:spin,pivot,offset,visible};out[motor]={q:rot,pivot,offset,visible}
   out[arm]={q:rot,pivot,offset,visible}
  })
  return out
 }
 rig():Rig{
  const rig:Rig={world:this.world,primary:this.primary,shafts:this.design.rotors.map((r,i)=>({hand:r.hand,rpm:'rpm'+i,angle:'angle'+i})),assemblies:{quad:this.design.model},visuals:[
   {id:'floor',label:'基准地面',color:0,style:'ground'},
   {id:'quad',label:'Q-470 四旋翼',color:0x565656,style:'quad'}],
   before:h=>this.step(h),after:()=>this.after(),read:()=>this.values(),extra:()=>this.extra(),motion:this.motion,command:(id,arg)=>this.command(id,arg)}
  if(this.apron){
   rig.site='apron'
   install(this.world,rig.visuals,'gates','航门与机库',apronColliders())
  }
  return rig
 }
}
export const air=param('rho','空气密度','kg/m³',1.225,.8,1.5,.005,true)
export const flightInputs=[
 param('altitude','目标高度','m',.6,.06,3,.01,true),param('goalX','水平目标','m',0,-3,3,.1,true),param('wind','侧风速度','m/s',0,-10,10,.1,true),
 param('payload','附加载荷','kg',0,0,.8,.01),param('shift','电池偏置','mm',0,-25,25,1),
 param('tilt','初始倾角','°',0,-30,30,1),param('noise','传感噪声倍率','×',0,0,4,.1),
 param('radius','电机轴距半径','m',.235,.21,.3,.005),air,gravity]
const flightChannels=[channel('y','质心高度','m',4),channel('tilt','倾角','°'),channel('speed','质心速率','m/s'),
 channel('rpm','平均桨速','rpm',0),channel('lift','竖直推力','N'),channel('power','电池功率','W',1),channel('voltage','母线电压','V'),channel('soc','剩余电量','%',2),
 channel('temperature','最高电机温度','°C',1),channel('error','位置误差','m',4),channel('navError','定位误差','m',4),channel('mass','总质量','kg',4)]
for(let i=0;i<4;i++)flightChannels.push(channel('rpm'+i,'电机 '+(i+1),'rpm',0),channel('thrust'+i,'桨 '+(i+1)+' 推力','N'))
const category='四旋翼飞行'
export const flight:Experiment={
 id:'uav',name:'四旋翼悬停',stage:3,category,description:'Q-470  /  4S · 10 × 4.7 SF · 姿态闭环',duration:14,hz:480,
 follow:true,
 inputs:[groundTrial('低空航门'),...[
   param('cruise','巡航速度 · 0 保持','m/s',2.3,0,4,.05,true),
   param('trim','侧向偏置','m',0,-1.5,1.5,.01,true),param('crosswind','横风 Z','m/s',0,-10,10,.1,true)
  ].map(f=>({...f,active:(p:Values)=>!!p.site})),...flightInputs],channels:[...flightChannels,channel('gates','无碰通过','道',0),channel('passed','已越过','道',0),channel('margin','最小桨盘净距','m',3),channel('targetZ','横向目标','m',2)],
 camera:p=>p.site?{eye:[-1.135,1.294,-.104],look:[.078,1.194,0],span:1.26,followOffset:[.078,.064,0]}:({eye:[.82,1.22,.267],look:[0,.588,0],span:1.04}),
 commands:[{id:'gust',name:'阵风 6 m/s',arg:6},{id:'impulse',name:'横向冲量',arg:.24},{id:'fail',name:'1 号电机断电',arg:0},{id:'restore',name:'恢复供电',arg:1}],
 setup:p=>new FlightSystem(p).rig()
}
export const takeoff:Experiment={
 ...flight,follow:false,channels:flightChannels,id:'takeoff',name:'起飞与着陆',description:'地面静止起动 · 调整目标高度 · 接触自动收油',
 camera:()=>({eye:[1.34,1.06,.55],look:[0,.36,0],span:1.5}),
 inputs:flightInputs.filter(f=>f.key!=='tilt'),
 commands:[{id:'land',name:'降落',arg:1},{id:'takeoff',name:'再起飞',arg:1},{id:'stop',name:'切断动力',arg:1}],
 setup(p){
  const s=new FlightSystem(p,'takeoff'),rig=s.rig()
  let landing=false
  rig.command=(id,arg)=>{
   if(id==='land')landing=true
   else if(id==='takeoff'){landing=false;s.cutoff=false}
   else s.command(id,arg)
  }
  rig.before=h=>{
   const target=p.altitude
   if(landing)p.altitude=.055
   s.step(h)
   p.altitude=target
  }
  rig.after=()=>{
   s.after()
   if(landing&&s.world.events.some(e=>e.jn>0))s.cutoff=true
  }
  return rig
 }
}
export const propBench:Experiment={
 id:'prop',stage:3,name:'桨叶静推台',category,description:'单桨 · 系数插值与两组叶素参数',duration:2,hz:480,
 inputs:[param('rpm','目标转速','rpm',5200,400,6500,50,true),air],
 channels:[channel('rpm','实际转速','rpm',1),channel('force','系数模型推力','N'),channel('bem','叶素基线','N'),channel('fit','叶素标定','N'),channel('power','轴功率','W'),channel('amps','相电流估计','A')],
 camera:()=>({eye:[.22,.37,.38],look:[0,.16,0],span:.46}),
 setup(p){
  const d=buildQuad(),r=d.rotors[0],id='stand',world=new World({gravity:zero()})
  const groups=armGroups(0).slice(1),model=d.assembly.build(c=>groups.includes(c.group))
  const primary=world.add({id,mass:0,colliders:[],p:[0,.16,0]}),rotor=new Rotor(r.inertia)
  let bem=0,fit=0
  return {world,primary,shafts:[{hand:r.hand,angle:'angle',rpm:'rpm'}],assemblies:{stand:model},visuals:[{id,label:'单桨台架',color:0x35495a}],
   before(h){rotor.step(p.rpm,h,14.8,p.rho,0,Infinity,25);bem=bemt(rotor.omega,p.rho).thrust;fit=bemt(rotor.omega,p.rho,0,effectivePolar(rotor.omega*radToRPM)).thrust},
   read(){const u=propeller(rotor.omega,p.rho);return {rpm:u.rpm,force:u.thrust,power:u.power,bem,fit,amps:rotor.current}},
   extra:()=>({angle:r.hand*rotor.angle}),motion(_,e){const transform={pivot:r.pivot,q:expQ(Y,e.angle)};return {[groups[1]]:transform,[groups[2]]:transform}}}
 }
}
export const flightExperiments=[flight,takeoff,propBench]
