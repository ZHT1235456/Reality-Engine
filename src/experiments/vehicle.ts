import {Saltation,airViscosity} from '../vehicle/saltation.ts'
import {groundTrial} from './trials.ts'
import {install} from '../environment/installations.ts'
import {surveyObstacles,surveyMarkers} from '../environment/dune-course.ts'
import {sandCourse} from '../environment/sand.ts'
import {treadQuadrature} from '../vehicle/tread.ts'
import {referenceLength} from '../vehicle/sand-contact.ts'
import {HubBearing} from '../vehicle/carrier.ts'
import {bedContacts} from '../vehicle/sand-floor.ts'
import {channel,param,gravity,type Experiment,type Rig,type Values,type Visual} from './lab.ts'
import {scalar} from './fields.ts'
import {World} from '../dynamics/world.ts'
import type {Body} from '../dynamics/body.ts'
import {box,plane,combine} from '../geometry/shapes.ts'
import {bodyFromAssembly,type AssemblyModel} from '../geometry/assembly.ts'
import {buildRover,corners,corner,track,wheelbase,radius,hubHeight} from '../models/rover.ts'
import {Driver} from '../control/drive.ts'
import {Avionics,Sampled,gnssPredict,type Navigation} from '../sensors/sample.ts'
import {ackermann} from '../vehicle/tire.ts'
import {pneumatic,WheelContact} from '../vehicle/contact.ts'
import {bracket,WheelGuide,stroke} from '../vehicle/suspension.ts'
import {crushState,CrushRail} from '../vehicle/crash.ts'
import {Terrain,flatRoad,looseLayer} from '../environment/terrain.ts'
import {norm,dot,unit,mul,rotate,unrotate,sub,scale,add,plus,expQ,fromTo,clamp,conj,X,Y,type V,type Q} from '../math/linear.ts'
const DEG=Math.PI/180
const sum=(a:number[])=>a.reduce((s,x)=>s+x,0)
const max=(a:number[])=>Math.max(...a.map(Math.abs))
export class VehicleSystem{
 design:ReturnType<typeof buildRover>;driver=new Driver()
 navigation?:()=>Navigation|undefined;windVelocity?:V
 lastNav?:Navigation;reverse=false
 nav:Avionics;enc:Sampled;sample:number[]=[]
 markers:ReturnType<typeof surveyMarkers>=[]
 private forecast?:World['broad']['clearSweep']
 grains?:Saltation
 bearings:HubBearing[]=[]
 world:World;chassis:Body;guard:Body;rail:CrushRail;guides:WheelGuide[]=[];contacts:WheelContact[]=[]
 visuals:Visual[]=[];models:Record<string,AssemblyModel>={};road:Terrain
 p:Values;mass:number;steps:number;currentSteps:number;currentHz:number;peakHz:number;distance=0;old:V;tip=0;peakTip=0;wallImpulse=0;first=-1
 handbrake=false;off=false;windWork=0;externalWork=0;steerWork=0;initial=0;impactWork=0
 constructor(p:Values,dt:number){
  this.p=p;this.design=buildRover(p.payload,p.shift,!!p.outfit)
  const {model,wheels,guard,uprights}=this.design
  this.nav=new Avionics(p.seed,p.noise)
  this.enc=new Sampled(200,p.seed+7,{delay:.004,resolution:.005*p.noise,sigma:.023*p.noise})
  const tread=p.outfit&&p.site&&p.tread?treadQuadrature(p.tread):undefined
  this.steps=Math.ceil(dt*Math.max(tread?1920:0,p.rate)-1e-9)
  this.currentSteps=this.steps;this.peakHz=this.currentHz=this.steps/dt
  const w=this.world=new World({gravity:[0,-p.g,0],iterations:Math.round(p.iter),positionIterations:3,sweepBoxes:true,skin:.00018,slop:.00002})
  const road={...flatRoad(),grade:p.grade*.01,bank:p.bank*.01,grip:p.grip,height:p.bump*.001,halfWidth:p.width*.5,location:p.at,single:p.single>.5}
  const sand=p.site?{...sandCourse(),dx:.025/2**p.rutGrid,modulus:p.soil*1e3,relief:p.roughness*.01,K:p.shearK*.001,tau:p.soilTime*.001}:undefined
  this.road=new Terrain({road,sand,soil:!sand&&p.soil?{...looseLayer(),modulus:p.soil*1e3}:undefined,extent:96,style:p.soil?'gravel':'road'})
  const n=unit([-road.grade,1,-road.bank]),base=fromTo(Y,n),q=mul(base,expQ(X,p.roll*DEG))
  const sprung=combine([model.props,guard.props])
  this.mass=sprung.mass+sum(wheels.map(x=>x.props.mass))+sum(uprights.map(x=>x.props.mass))
  const g=p.g*n[1],stiff=pneumatic().stiffness,avg=this.mass*g/(4*stiff)
  const height=radius-avg-hubHeight
  const origin=scale(n,height+p.drop+Math.abs(Math.sin(p.roll*DEG))*track/2)
  const v=rotate(base,[p.initial,0,p.lateral] as V)
  const floor=w.add({id:'floor',mass:0,shape:plane(),q:base,surface:{restitution:.06,friction:.64}})
  this.visuals.push({id:'floor',label:sand?'干砂试验段':p.soil?'可压密路基':'试验路面',color:0x777777,style:'ground'})
  const body=(m:AssemblyModel,id:string,label:string,x:V,omega?:V)=>{
   const b=w.add({...bodyFromAssembly(m,id,x,q),v,w:omega,surface:{restitution:.035,staticFriction:.55,friction:.46}})
   this.visuals.push({id,label,color:0xc6c6c6});this.models[id]=m
   return b
  }
  const c=this.chassis=body(model,'rover','R-620 · 主车架',origin)
  this.old=c.p
  this.guard=body(guard,'guard','前部防护总成',origin)
  this.rail=new CrushRail(c,this.guard);w.disablePair(c,this.guard)
  if(sand){
   w.disablePair(c,floor);w.disablePair(this.guard,floor)
   this.markers=surveyMarkers(this.road.spec)
   w.options.coupledImpact=true;w.options.impactIterations=128;w.options.sweepHulls=true
   install(w,this.visuals,'survey','测距标杆与标牌',surveyObstacles(this.road.spec))
  }
  const shield=p.wall>0
  if(shield&&p.wall<.56)throw Error('碰撞壁距离需至少 0.56 m。输入 0 可移除碰撞壁。')
  if(shield){
   const wall=w.add({id:'barrier',mass:0,shape:box(.16,.95,2),p:rotate(base,[p.wall+.08,.475,0]),q:base,surface:{restitution:.018,friction:.32}})
   this.visuals.push({id:wall.id,label:'刚性碰撞壁',color:0x85878a})
  }
  wheels.forEach((m,i)=>{
   const hub=corner(i)
   const preload=sprung.mass*g/4*(1+2*Math.sign(hub[0])*sprung.center[0]/wheelbase)*(1+2*Math.sign(hub[2])*sprung.center[2]/track)
   const compression=(preload+(m.props.mass+(uprights[i]?.props.mass??0))*g)/stiff
   const anchor=plus(hub,Y,avg-compression)
   const b=body(m,'wheel'+i,corners[i]+'轮总成',add(origin,rotate(q,anchor)),rotate(q,[0,0,-p.initial/(radius-compression)]))
   w.disablePair(b,floor);w.disablePair(b,c);w.disablePair(b,this.guard)
   const guide=new WheelGuide(c,b,sub(anchor,model.props.center),bracket(p.tab/1000,preload,p.spring,p.damping))
   if(p.outfit){
    guide.hubLocal=scale(m.props.center,-1)
    const u=body(uprights[i],'upright'+i,corners[i]+'转向节与卡钳',guide.hub)
    w.disablePair(u,c);w.disablePair(u,this.guard);w.disablePair(u,b);w.disablePair(u,floor)
    const pin=add(guide.hub,rotate(q,[0,0,-Math.sign(hub[2])*.047]))
    this.bearings.push(new HubBearing(guide,u,pin))
   }
   const tire=new WheelContact(guide,this.road)
   tire.tread=tread
   if(sand)tire.nominal=referenceLength(radius,tire.tire.width,stiff,sand,compression*stiff)
   tire.tire.law={...tire.tire.law,rolling:p.rolling}
   tire.prepare(dt/this.steps)
   tire.compression=Math.max(0,-tire.gap)
   tire.load=tire.mode?.elasticForce??tire.tire.stiffness*tire.compression
   tire.force=scale(tire.normal,tire.load)
   tire.patch=tire.mode?tire.mode.width*tire.mode.length:tire.tire.width*2*Math.sqrt(Math.max(0,2*radius*tire.compression-tire.compression**2))
   tire.pressure=tire.patch?tire.load/tire.patch:0
   tire.peak=tire.load;tire.peakPressure=tire.pressure
   this.guides.push(guide);this.contacts.push(tire)
  })
  if(sand){
   if(p.dust)this.grains=new Saltation(this.road,p.dust*.001)
   w.broad.registerMechanism(w.bodies,w.disabled)
   this.forecast=w.broad.clearSweep
   w.surfaceContacts=bedContacts(this.road,floor,[c,this.guard,...this.bearings.map(b=>b.b)])
  }
  w.options.fastMixed=!!this.bearings.length
  w.constraints.push(this.rail,...this.guides,...this.bearings,...this.contacts)
  w.afterSubstep=h=>{
   this.grains?.collect(this.contacts)
   for(const a of this.bearings){this.steerWork+=a.work;a.work=0}
   for(const a of this.guides){a.steer+=h*a.steerRate;this.steerWork+=a.moment*a.steerRate*h}
  }
  this.initial=this.energy()
 }
 energy(){
  const wheels=sum(this.contacts.map(c=>.5*(c.mode?.stiffness??c.tire.stiffness)*c.compression**2+.5*180000*Math.max(0,c.compression-.27*c.tire.R)**2))
  const struts=sum(this.guides.map(g=>stroke(g.travel,g.offset,g.design).energy))
  const b=this.rail,frame=crushState(b.travel,b.offset,b.p).energy
  return this.world.diagnostics().total+wheels+struts+frame
 }
 before(h:number){
  const {driver:d,chassis:c,world:w,p}=this
  this.road.spec.road.grip=p.grip
  // Refine near a wall, during fast roll/pitch or over high-curvature bumps.
  // This decision is a deterministic function of physics state and is recorded.
  let target=p.rate
  if(this.markers.length&&p.refine){
   // Forecast only determines the rate. Per-substep hull CCD is always
   // enabled, including when manual fixed-rate mode is selected.
   const acc=new Map<Body,V>()
   for(const b of w.bodies)if(b.invMass)acc.set(b,plus(w.options.gravity,b.force,b.invMass))
   if(!this.forecast?.(w.bodies,w.disabled,acc,h,.089,true))target=Math.max(target,3840)
  }
  if(p.refine){
   const floor=w.get('floor'),bodyRate=unrotate(c.q,c.w),n=rotate(floor.q,Y)
   if(Math.hypot(bodyRate[0],bodyRate[2])>3.5||dot(n,rotate(c.q,Y))<.81&&norm(c.w)>1)
    target=Math.max(target,3840)
   if(p.wall){
    const dist=p.wall-dot(this.guard.p,rotate(floor.q,X))
    const approach=dist<.11+h*norm(this.guard.v)&&dist>-.25&&norm(this.guard.v)>.22
    if(approach||this.first>=0&&w.time-this.first<.1)target=Math.max(target,3840)
   }
   if(Math.abs(p.bump)>60&&this.guides.some(g=>Math.abs(g.wheel.p[0]-p.at)<p.width/2+.16+h*norm(g.wheel.v)))
    target=Math.max(target,1920)
  }
  this.currentSteps=Math.max(this.steps,Math.ceil(h*target-1e-9))
  this.currentHz=this.currentSteps/h;this.peakHz=Math.max(this.peakHz,this.currentHz)
  const nav=this.lastNav=this.navigation?this.navigation():this.nav.sense(w.time,c,w.options.gravity)
  const spin=this.guides.map(g=>g.spin)
  this.sample=this.enc.sample(w.time,spin)?.value??[]
  let steer=p.steer*DEG,spinTarget:number|undefined
  if(this.road.sand&&nav&&p.auto&&!this.off){
   const u=unrotate(nav.q,nav.v)[0]
   spinTarget=(Math.max(0,this.reverse?-u:u)*1.34+.48)/radius
   if(p.course&&!p.steer){
    // Pure pursuit of the instrumented centreline. Estimate current
    // antenna position from the delayed receiver and compensate yaw rate.
    const z=gnssPredict(nav,w.time)[2],dir=rotate(nav.q,X)
    const L=.8+.42*Math.abs(u)
    const cross=z*dir[0]+L*dir[2]
    steer=clamp(Math.atan2(2*wheelbase*cross,L*L+z*z)-.1*nav.w[1],-.41,.41)
   }
  }
  d.update(h,{target:p.target,steer,reverse:this.reverse,spinTarget,brake:this.handbrake?1:p.brake*.01,auto:!!p.auto&&!this.off,throttle:this.off?0:p.throttle*.01},nav,this.sample,spin)
  this.guides.forEach((g,i)=>{
   const target=i<2?ackermann(d.angle,wheelbase,corner(i)[2]):0
   g.steerRate=(target-g.steer)/h
   g.drive=d.axles[i>>1].torque
   g.brake=d.brake*(i<2?22:14)
  })
  const local=unrotate(c.q,sub(c.v,this.windVelocity??[0,0,p.wind]))
  const drag=rotate(c.q,local.map((x,i)=>-.5*p.rho*[.121,.292,.25][i]*Math.abs(x)*x) as V)
  c.applyForce(drag,c.world([.01,.047,0]));this.windWork+=h*dot(drag,c.velocityAt(c.world([.01,.047,0])))
 }
 after(){
  const c=this.chassis,s=this.grains
  if(s)s.step(this.contacts,{density:this.p.rho,viscosity:airViscosity,g:this.p.g,wind:this.windVelocity??[0,0,this.p.wind]},this.world.time-s.time)
  this.distance+=norm(sub(c.p,this.old));this.old=c.p
  this.tip=Math.acos(clamp(dot(rotate(c.q,Y),Y),-1,1))/DEG
  this.peakTip=Math.max(this.peakTip,this.tip)
  for(const e of this.world.events){
   this.impactWork+=e.work
   if(e.a==='barrier'||e.b==='barrier'){
    if(this.first<0)this.first=e.time
    this.wallImpulse+=e.jn
   }
  }
 }
 read(){
  const {chassis:c,contacts:t,guides:g,driver:d,rail:b}=this
  const v=unrotate(c.q,c.v),w=unrotate(c.q,c.w),f=rotate(c.q,X)
  const braking=sum(g.map(r=>r.brakeLoss)),sliding=sum(t.map(r=>r.slipLoss)),damping=sum(g.map(r=>r.damperLoss))+sum(t.map(r=>r.normalLoss))+b.damping
  const drive=sum(g.map(r=>r.driveWork)),plastic=sum(g.map(r=>r.yieldWork))+b.work
  const energy=this.energy(),bed=this.road.sand,soilWork=bed?.work??this.road.work
  const z:Values={bearingError:max([0,...this.bearings.map(b=>b.error)])*1000,compaction:0,shear:0,lugPeak:0,lane:c.p[2],vx:v[0],vz:v[2],distance:this.distance,measured:d.speed,power:d.power,current:d.pack.amps,voltage:d.pack.voltage,
   motorSpeed:d.axles[0].motorSpeed*30/Math.PI,driveTorque:2*sum(d.axles.map(r=>r.torque)),battery:d.pack.soc*100,draw:d.pack.joules,
   steering:d.angle/DEG,yaw:Math.atan2(-f[2],f[0])/DEG,yawRate:w[1]/DEG,tilt:this.tip,peakTilt:this.peakTip,
   mass:this.mass,normal:sum(t.map(r=>r.load)),peak:max(t.map(r=>r.peak)),gripCount:t.filter(r=>r.load>1e-4).length,fx:sum(t.map(r=>r.fx)),
   travel:max(g.map(r=>r.travel))*1000,peakTravel:max(g.map(r=>r.peakOffset))*1000,set:max(g.map(r=>r.offset))*1000,camber:max(g.map(r=>r.camber))/DEG,
   toe:max(g.map(r=>r.toe))/DEG,jointError:Math.max(b.error,max(g.map(r=>r.error)))*1000,peakStress:max(g.map(r=>r.peakStress))/1e6,
   tireFlat:max(t.map(r=>r.compression))*1e3,maxSlip:max(t.filter(r=>r.load>1).map(r=>r.slip).concat(0))*100,
   internalHz:this.currentHz,peakHz:this.peakHz,rut:(bed?.maxRut??this.road.maxSurface)*1000,maxCell:(bed?.maxNode??this.road.maxDepth)*1000,soilWork,railForce:b.peak,crush:b.offset*1e3,crushWork:b.work,wallImpulse:this.wallImpulse,first:this.first,
   driveWork:drive,steerWork:this.steerWork,brakeWork:braking,slipWork:sliding,plasticWork:plastic,damperWork:damping,total:energy,
   residual:energy-this.initial-this.externalWork-drive-this.steerWork-this.windWork-this.impactWork+plastic+braking+damping+sliding+soilWork}
  Object.assign(z,this.grains?.read()??{sandAir:0,sandFall:0,sandHeight:0,sandLaunch:0,sandEnergyError:0})
  if(bed){
   z.compaction=bed.volume*1e3;z.shear=max(t.map(k=>k.shear))*.001
   z.rutDx=bed.spec.dx;z.lugPeak=max(t.map(k=>k.lugs?.topPressure??0))*.001
   t.forEach((k,i)=>{
    z['activePads'+i]=k.lugs?.loaded??0;z['padPenetration'+i]=k.lugs?.largest??0
    z['sink'+i]=k.bed?.dz??0;z['flat'+i]=k.compression
    z['patch'+i]=k.patch;z['shear'+i]=k.shear;z['mobilized'+i]=k.mobilization
   })
  }
  g.forEach((r,i)=>{
   z['spin'+i]=r.spin;z['encoder'+i]=this.sample[i]??0;z['load'+i]=t[i].load;z['pressure'+i]=t[i].pressure
   z['slip'+i]=t[i].slip;z['angle'+i]=t[i].angle;z['fx'+i]=t[i].fx;z['fy'+i]=t[i].fy
   z['stroke'+i]=r.travel;z['set'+i]=r.offset;z['toe'+i]=r.toe;z['camber'+i]=r.camber;z['steer'+i]=r.steer
  })
  return z
 }
 rig():Rig{
  const {world,chassis,visuals,contacts:t,design}=this
  const bed=this.road.sand
  return {world,grains:this.grains?()=>this.grains!.snapshot():undefined,site:bed?'dunes':undefined,tracks:bed?()=>bed.snapshot():undefined,primary:chassis,visuals,assemblies:this.models,substeps:()=>this.currentSteps,
   impulseWork:work=>this.externalWork+=work,
   terrain:this.road.spec,depth:()=>this.road.depth?Float32Array.from(this.road.depth):undefined,
   before:h=>this.before(h),after:()=>this.after(),read:()=>this.read(),
   command:id=>{
    if(id==='stop'){this.off=true;this.handbrake=true}
    if(id==='coast'){this.off=true;this.handbrake=false}
    if(id==='resume'){this.off=false;this.handbrake=false}
   },
   grid:{type:'probes',count:4,radius:.028,scalars:[scalar('load','车轮载荷','N'),scalar('pression','胎印平均压力','kPa',.001),
     scalar('slip','纵向滑移率','%',100,undefined,true),scalar('offset','悬架永久变形','mm',1000),
     ...(bed?[scalar('sink','接地沉陷','mm',1e3),scalar('shear','胎底剪应力','kPa',1e-3)]:[])],glyphs:[{key:'reaction',label:'路面反力',unit:'N',scale:.006}]},
   field:()=>({x:Float64Array.from(t.flatMap(r=>r.point)),scalars:{load:Float64Array.from(t,r=>r.load),
     pression:Float64Array.from(t,r=>r.pressure),slip:Float64Array.from(t,r=>r.slip),offset:Float64Array.from(t,r=>r.guide.offset),
     ...bed?{sink:Float64Array.from(t,r=>r.bed?.dz??0),shear:Float64Array.from(t,r=>r.shear)}:{}},
     vectors:{reaction:Float64Array.from(t.flatMap(r=>r.force))}}),
   extra:()=>{
    const out:Values={rail:this.rail.travel}
    this.guides.forEach((g,i)=>{
     const x=sub(add(chassis.local(g.hub),design.model.props.center),corner(i))
     x.forEach((v,j)=>out['d'+i+j]=v)
     const bearing=this.bearings[i]
     if(bearing){
      const u=bearing.b,m=this.design.uprights[i]
      const d=sub(add(chassis.local(u.world(scale(m.props.center,-1))),design.model.props.center),corner(i))
      d.forEach((v,j)=>out['u'+i+j]=v)
      mul(conj(chassis.q),u.q).forEach((v,j)=>out['bq'+i+j]=v)
     }
    })
    return out
   },
   motion:(id,e)=>{
    const out:ReturnType<NonNullable<Rig['motion']>>={}
    if(id==='rover')for(const m of design.links){
     const d=sub(m.b,m.a),pivot=scale(add(m.a,m.b),.5)
     let delta=m.index===4?[-clamp(e.rail,-.012,.077),0,0] as V:[0,1,2].map(j=>e['d'+m.index+j]) as V
     if(m.index!==4&&this.bearings.length){
      const i=m.index,q=[0,1,2,3].map(j=>e['bq'+i+j]) as Q
      const r=sub(m.b,corner(i))
      delta=add([0,1,2].map(j=>e['u'+i+j]) as V,sub(rotate(q,r),r))
     }
     const length=norm(add(d,delta))/norm(d)
     const q=fromTo(d,add(d,delta))
     out[m.part]=m.fixedLength?{pivot:m.a,q}:{pivot,q,offset:scale(delta,.5),stretch:m.index===4?[length,1,1]:[1,length,1]}
    }
    return out
   }
  }
 }
}

export const vehicle:Experiment={
 id:'ugv',stage:5,category:'地面车辆',name:'四驱无人车',description:'R-620 · 开式差速 · 组合滑移 · 弹塑性悬架',duration:7,hz:240,follow:true,
 inputs:[
  groundTrial('干砂越野'),
  {...param('outfit','整车配置','',0,0,1,1),choices:['标准','越野巡检']},
  {...param('tread','接地模型','',0,0,2,1),choices:['连续胎印','胎齿积分 · 5 376 点','加密积分 · 21 504 点'],active:p=>!!p.site&&!!p.outfit},
  {...param('rutGrid','砂床网格','',0,0,3,1),choices:['25 mm','12.5 mm','6.25 mm','3.125 mm'],active:p=>!!p.site},
  {...param('course','巡航循中','',0,0,1,1,true),active:p=>!!p.site&&!!p.auto&&!p.steer},
  {...param('dust','扬砂动员上限 · 试验','‰',0,0,12,.1),active:p=>!!p.site},
  {...param('roughness','砂面起伏','%',100,0,250,1),active:p=>!!p.site},
  {...param('shearK','剪切位移尺度','mm',25,1,120,.5),active:p=>!!p.site},
  {...param('soilTime','压密时间常数','ms',16,2,120,1),active:p=>!!p.site},
  param('target','巡航速度','m/s',3,0,11,.1,true),param('steer','前轮等效转角','°',0,-32,32,.5,true),param('brake','制动指令','%',0,0,100,1,true),
  param('auto','闭环巡航','',1,0,1,1,true),param('throttle','手动油门','%',0,0,100,1,true),param('grip','路面附着倍率','',1,.02,1.6,.01,true),
  param('initial','起始车速','m/s',0,0,15,.1),param('lateral','初始侧速','m/s',0,-6,6,.1),param('bump','凸起或坑深','mm',44,-105,160,1),
  param('width','起伏全宽','m',.56,.28,1.5,.01),param('at','起伏中心','m',1.7,1.2,18,.1),param('single','仅左侧起伏','',0,0,1,1),
  param('grade','纵坡','%',0,-40,40,1),param('bank','横坡','%',0,-40,40,1),param('soil','松土模量系数','kN/mⁿ⁺²',0,0,3000,.001),
  param('wall','碰撞壁距离','m',0,0,16,.2),param('payload','平台载荷','kg',0,0,25,.5),param('shift','载荷前后偏置','m',-.055,-.175,.108,.001),
  param('spring','悬架弹簧刚度','N/m',3800,1600,12000,100),param('damping','减振器阻尼','Ns/m',105,0,600,5),
  param('tab','支耳厚度','mm',3.5,2.5,6,.1),param('rolling','滚阻系数','',.018,0,.1,.001),param('drop','释放净高度','m',0,0,.65,.005),
  param('roll','初始侧倾','°',0,-65,65,1),param('wind','侧风','m/s',0,-18,18,.5,true),param('rho','空气密度','kg/m³',1.225,0,1.6,.005,true),
  param('noise','传感噪声倍率','',0,0,8,.1),param('seed','随机种子','',43,0,99999,1),param('rate','内部频率下限','Hz',480,480,9600,240),param('refine','冲击自动加密','',1,0,1,1),param('iter','约束迭代','',10,4,48,1),gravity],
 channels:[channel('vx','车体纵向速度','m/s'),channel('distance','行驶弧长','m'),channel('measured','导航测量车速','m/s'),
  channel('yawRate','横摆角速度','°/s',2),channel('tilt','倾角','°',2),channel('peakTilt','最大倾角','°',2),
  channel('normal','总轮载','N',2),channel('peak','峰值单轮载荷','N',2),channel('travel','悬架行程幅值','mm',2),channel('set','支耳永久位移','mm',3),
  channel('toe','最大残余前束角','°'),channel('maxSlip','最大纵向滑移率','%',2),channel('rut','最大车辙深度','mm'),
  channel('power','总线功率','W',1),channel('driveTorque','轮端驱动转矩','N·m',2),channel('battery','电池荷电状态','%',3),
  channel('first','首次碰壁','s',5),channel('crush','吸能盒残余缩短','mm'),channel('wallImpulse','碰壁总法向冲量','N·s'),
  channel('plasticWork','塑性功','J'),channel('jointError','导轨最大偏差','mm',4),channel('total','机械能','J',2),channel('residual','能量账差额','J'),channel('internalHz','当前内部频率','Hz',0),channel('soilWork','压密功','J'),
  channel('bearingError','轴承中心约束误差','mm',5),channel('compaction','砂层压缩体积','L'),channel('shear','最大胎底剪应力','kPa'),channel('lane','距测线中心','m'),
  channel('lugPeak','胎齿峰值弹性压强','kPa'),channel('sandAir','空中颗粒质量','g'),channel('sandFall','累计回落质量','g'),
  channel('sandHeight','峰值离地高度','mm'),channel('sandLaunch','颗粒起飞能量','J',5),channel('sandEnergyError','颗粒能量收支差额','J',9),
  ...corners.map((name,i)=>channel('load'+i,name+'轮载','N',2))],
 commands:[{id:'stop',name:'紧急制动',arg:1},{id:'coast',name:'滑行',arg:1},{id:'resume',name:'恢复动力',arg:1}],
 camera:p=>p.site?{eye:[1.31,.489+p.drop,1.49],look:[.04,.235+p.drop,0],span:1.85,followOffset:[.035,.007,0]}:({eye:[1.31,1.04+p.drop,1.56],look:[0,.22+p.drop,0],span:1.85}),
 setup:(p,h)=>new VehicleSystem(p,h).rig()
}
