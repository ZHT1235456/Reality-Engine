import {type V,zero,add,sub,scale,plus,rotate,unrotate,dot,expQ,identity,mul,X,Y,Z,unit,clamp} from '../math/linear.ts'
import {World} from '../dynamics/world.ts'
import {plane,box} from '../geometry/shapes.ts'
import type {Body} from '../dynamics/body.ts'
import {bodyFromAssembly} from '../geometry/assembly.ts'
import {catamaran,motorHand,fanGroup,motorPosition,rudderGroup,rudderPivot} from '../models/vessel.ts'
import {deck,foreFrame,sideName,sideZ} from '../models/hulls.ts'
import {equilibrium,metacentric,aggregate} from '../hydro/statics.ts'
import {type SurfaceSpec,type WaveSpec,calm,Incident,Wake} from '../hydro/sea.ts'
import {PropellerWash} from '../hydro/wash.ts'
import {PanelSource} from '../hydro/potential.ts'
import {type Station,Drives,stations,sheets,hullLoads,addedWrench,designAdded,exterior} from '../hydro/loads.ts'
import {Flooding,designPoint,rebase,outward,waterNormal,planeLevel} from '../hydro/flood.ts'
import {CrushZones} from '../hydro/crush.ts'
import {Helm,course} from '../control/course.ts'
import {type Experiment,type Values,type Rig,type Visual,param,channel} from './lab.ts'
import {harbourObstacles,install} from '../environment/installations.ts'
import {groundTrial} from './trials.ts'
import {type Grid,type FieldFrame,scalar} from './fields.ts'
const deg=180/Math.PI
const ship='ship'
const rad=(a:number)=>a/deg
const centerOffset=(id:string,s:Values):V=>id===ship?[s.dx,s.dy,s.dz]:zero()
export class MarineSystem{
 p:Values;world:World;b:Body;vessel:ReturnType<typeof catamaran>
 eq:ReturnType<typeof equilibrium>;flood:Flooding;crush?:CrushZones
 helm:Helm;drives=new Drives();incident:Incident;wake:Wake
 slices:Station[];loads:ReturnType<typeof hullLoads>;fluid:SurfaceSpec
 panels?:PanelSource;wash?:PropellerWash
 radiation:ReturnType<typeof designAdded>;addedEnergy=0;dragWork=0;wakeWork=0;dryCapacity=0
 wave:WaveSpec;visuals:Visual[];initialVolume=0;maxRoll=0;maxPitch=0;maxDraft=0;path=0;contactImpulse=0;firstContact=-1
 berthImpulse=0;firstBerth=-1;maxBerthDepth=0
 instrument?:{antenna:V;seed:number}
 autopilot?:(h:number,t:number)=>void
 constructor(p:Values,instrument?:{antenna:V;seed:number}){
  this.instrument=instrument
  this.p=p
  const vessel=this.vessel=catamaran(p.payload,p.trim,p.wallT*.001,!!instrument,!!p.outfit)
  const {model,cells}=vessel
  const u=rad(p.streamDir)
  const s=this.fluid={...calm,g:p.g,depth:p.depth,rho:p.rho,current:[p.stream*Math.cos(u),0,p.stream*Math.sin(u)],band:p.band,spread:p.spread*.001||(p.panels?.045:calm.spread)}
  const wave=this.wave={height:p.wave,period:p.period,direction:rad(p.waveDir),chop:(p.shortSea??0)*.001,windHeading:rad(p.windDir??p.waveDir)}
  this.incident=new Incident(s,wave)
  this.wake=new Wake(s)
  if(p.site)this.wash=new PropellerWash(s)
  if(p.panels)this.panels=new PanelSource(s,this.wake.m,p.panels===1?2:4)
  const eq=this.eq=equilibrium(cells.map(c=>c.outer),model.props,s.rho)
  this.dryCapacity=eq.capacity*s.rho
  const q=mul(expQ(Y,rad(p.yaw)),mul(eq.attitude,mul(expQ(Z,rad(p.pitch)),expQ(X,rad(p.roll)))))
  const world=this.world=new World({gravity:[0,-p.g,0],iterations:16,ccd:!!p.site,sweepHulls:!!p.site,sweepPlanes:!!p.site})
  const origin:V=[0,p.heave-eq.level,0]
  const b=this.b=world.add({...bodyFromAssembly(model,ship,origin,q),v:rotate(expQ(Y,rad(p.yaw)),[p.initial,0,0]),
    surface:{restitution:.04,friction:p.grip,staticFriction:p.grip*1.1}})
  world.add({id:'bed',mass:0,shape:plane(),p:[0,-p.depth,0],surface:{friction:p.grip,staticFriction:p.grip*1.1,restitution:.04}})
  this.visuals=[{id:'bed',label:'水底',color:0x273145,style:'ground'},{id:ship,label:'M-140 双体无人艇',color:0xc1ceda}]
  if(p.site)install(world,this.visuals,'moorings','固定导标与岸壁',harbourObstacles(p.depth))
  if(p.shoal>0){
   const length=4.8,grade=(p.depth-p.shoal)/length
   if(grade<0||grade>.36)throw Error('请将浅滩水深设在主水深以下，并将水深差限制在 1.72 m 以内')
   const angle=Math.atan(grade),q=expQ(Z,angle)
   const top:V=[1+length/2,-.5*(p.depth+p.shoal),0]
   const surf={restitution:.035,friction:p.grip,staticFriction:1.1*p.grip}
   world.add({id:'slope',mass:0,shape:box(length/Math.cos(angle),.18,12),p:sub(top,rotate(q,[0,.09,0])),q,surface:surf})
   world.add({id:'shelf',mass:0,shape:box(12,.18,12),p:[1+length+6,-p.shoal-.09,0],surface:surf})
   this.visuals.push({id:'slope',label:'浅滩坡面',color:0x778278},{id:'shelf',label:'浅滩平台',color:0x778278})
  }
  this.helm=new Helm(instrument?.seed??14120,p.noise)
  this.radiation=designAdded(model.props)
  const flood=this.flood=new Flooding(cells,model.props,s.rho,p.discharge?this.nu:undefined)
  if(p.breach>0)this.puncture(p.breach)
  if(p.wall>0){
   const x=p.wall
   if(x<.82)throw Error('码头需位于初始船体前方，位置至少为 0.82 m。填 0 可关闭。')
   world.add({id:'quay',mass:0,shape:box(.18,p.depth+.42,18),p:[x+.09,.21-.5*p.depth,0],surface:{restitution:.07}})
   this.visuals.push({id:'quay',label:'固定码头',color:0x617587,style:'quay'})
   const crush=this.crush=new CrushZones(b,model,flood,x,p.wallT*.001)
   world.constraints.push(...crush.contacts)
   world.contactFilter=p=>!crush.contacts.some(c=>c.captures(p))
  }
  this.slices=stations(b,this.center,cells)
  this.initialVolume=this.slices.reduce((v,x)=>v+x.cut.volume,0)
  this.wake.advance(this.slices.map(s=>s.patch),0,[],this.project(0))
  this.loads=this.pressure(0);b.clear()
  this.observe(0)
  world.beforeSubstep=(h,t)=>this.before(h,t)
  world.afterSubstep=(h,t)=>this.after(h,t)
 }
 get center(){return this.flood.props.center}
 get nu(){return this.p.viscosity*1e-6}
 project(t:number){return this.panels?.project(sheets(this.b,this.center,this.slices),this.b.p,t)}
 pressure(time:number){return hullLoads(this.b,this.center,this.slices,this.incident,this.wake,time,this.nu,this.panels?.reactions(this.wake.state))}
 puncture(zone:number){
  this.flood.chambers.forEach((c,i)=>{
   if(zone===7||zone===8&&i<3||i===zone-1)c.area=Math.max(c.area,this.p.hole*.0001)
  })
 }
 command(k:string,arg:number){
  if(k==='breachPort')this.puncture(arg)
  if(k==='patch')this.flood.chambers.forEach(c=>c.area=0)
  if(k==='blackout')this.drives.active[0]=!arg
  if(k==='cutoff')this.helm.stop=!!arg
 }
 observe(t:number){
  const b=this.b
  const x=designPoint(b,this.center,[0,0,sideZ(0)])
  const {depth,shoal}=this.p
  const height=x[1]+depth-(shoal?clamp((x[0]-1)/4.8,0,1)*(depth-shoal):0)
  const normal=waterNormal(b.q)
  const echo=normal[1]>1e-6?Math.max(0,height/normal[1]):0
  this.helm.sense(t,b,this.world.options.gravity,echo,this.instrument?designPoint(b,this.center,this.instrument.antenna):undefined)
  this.maxRoll=Math.max(this.maxRoll,Math.abs(deg*Math.atan2(-normal[2],normal[1])))
  this.maxPitch=Math.max(this.maxPitch,Math.abs(deg*Math.asin(clamp(normal[0],-1,1))))
  this.maxDraft=Math.max(this.maxDraft,planeLevel(b,this.center,normal))
 }
 before(h:number,t:number){
  const {b,helm,p,incident,drives,wake}=this
  b.clear()
  this.observe(t)
  if(this.autopilot)this.autopilot(h,t)
  else helm.control(h,!!p.auto,p.target,rad(p.course),.01*p.throttle,rad(p.rudder))
  drives.duty=[helm.port,helm.starboard]
  const r=this.loads=this.pressure(t)
  this.dragWork+=r.dragPower*h;this.wakeWork+=r.wavePower*h
  drives.step(h,b,this.center,incident,wake,t,helm.rudder,p.voltage,this.wash)
  this.wash?.trim(t+h)
  if(p.added){
   const {force,torque,metric,addedEnergy}=addedWrench(b,this.world.options.gravity,this.fluid.current,this.radiation)
   b.force=force;b.torque=torque;b.contactMetric=metric;this.addedEnergy=addedEnergy
  }
 }
 after(h:number,t:number){
  const {b,incident,wake,flood,fluid,crush,vessel:{model,cells}}=this
  this.path+=Math.hypot(b.v[0],b.v[2])*h
  crush?.update()
  const r=flood.step(h,b,fluid.g,({cell})=>{
   const x=designPoint(b,this.center,cell.opening)
   const d=wake.sample(x,true)
   return {p:x,head:incident.head(x,t)+d.eta,ambient:add(incident.velocity(x,t),d.velocity),direction:outward(cell,b.q)}
  })
  if(r.flow.length){
   b.impulse(scale(r.thrust,h));b.angularImpulse(scale(r.moment,h))
  }
  if(flood.props!==model.props)rebase(b.colliders,model.colliders,sub(model.props.center,this.center))
  const rudderQ=expQ(Y,this.drives.rudder)
  for(let i=0;i<model.colliders.length;i++){
   const c=model.colliders[i]
   if(!c.tag.endsWith('平衡舵'))continue
   const pivot=rudderPivot(c.tag.startsWith('左')?0:1),proxy=b.colliders[i]
   proxy.q=mul(rudderQ,c.q)
   proxy.offset=add(sub(pivot,this.center),rotate(rudderQ,sub(add(c.offset,model.props.center),pivot)))
  }
  this.slices=stations(b,this.center,cells)
  wake.advance(this.slices.map(s=>s.patch),t,r.flow.map(f=>({p:f.p,volume:f.mass/fluid.rho})),this.project(t))
 }
 finish(){
  for(const e of this.world.events)if(e.a==='moorings'||e.b==='moorings'){
   this.berthImpulse+=e.jn
   this.maxBerthDepth=Math.max(this.maxBerthDepth,e.depth)
   if(this.firstBerth<0)this.firstBerth=e.time
  }
  for(const e of this.world.events)if([e.a,e.b].some(k=>k==='bed'||k==='slope'||k==='shelf')){
   this.contactImpulse+=e.jn
   if(this.firstContact<0)this.firstContact=e.time
  }
 }
 read():Values{
  const {b,slices,flood,loads,wake,drives,fluid,helm,crush,world}=this
  const normal=waterNormal(b.q),forward=rotate(b.q,X),water=aggregate(slices.map(x=>x.cut))
  const axis=unit(plus(X,normal,-normal[0]),Z)
  const fsm=flood.freeMoment(axis)
  const draft=planeLevel(b,this.center,normal)
  const damaged=crush?.contacts??[]
  const pitch=deg*Math.asin(clamp(normal[0],-1,1)),roll=deg*Math.atan2(-normal[2],normal[1])
  const amount=flood.chambers.map(c=>c.volume)
  const port=amount[0]+amount[1]+amount[2],starboard=amount[3]+amount[4]+amount[5]
  const absoluteF=add(loads.feedback,loads.pressure)
  const freeboard=normal[1]*deck-draft-Math.abs(normal[2])*.34

  return {
    sourceSamples:this.panels?.q.length??this.slices.length,sourceWidth:this.fluid.spread,sourceBytes:this.panels?.cache.byteLength??0,
    frequency:this.frequency,dry:flood.dry.mass,mass:b.mass,waterMass:flood.total*fluid.rho,
    port:port*1000,starboard:starboard*1000,liters:flood.total*1000,inflow:1000*flood.rate,
    displaced:fluid.rho*water.volume,wdot:flood.rate*fluid.rho,
    massError:b.mass-flood.dry.mass-fluid.rho*(flood.inflow-flood.outflow),
    externalError:wake.massChange-fluid.rho*(water.volume-this.initialVolume-flood.total),
    buoyancy:absoluteF[1],wet:loads.wet,heave:b.p[1],draft:draft*1000,freeboard:freeboard*1000,
    GM:metacentric(water,normal,this.center,axis,fsm),freeCorrection:water.volume>0?fsm/water.volume:0,
    waterplane:water.area,roll,pitch,
    course:deg*course(b.q),yawRate:deg*unrotate(b.q,b.w)[1],surge:dot(b.v,forward),waterSpeed:dot(sub(b.v,fluid.current),forward),
    path:this.path,maxRoll:Math.max(this.maxRoll,Math.abs(roll)),maxPitch:Math.max(this.maxPitch,Math.abs(pitch)),maxDraft:Math.max(this.maxDraft,draft)*1000,
    power:drives.power,energy:drives.energy/3600,rpm:.5*(drives.motors[0].rpm+drives.motors[1].rpm),
    leftRpm:drives.motors[0].rpm,rightRpm:drives.motors[1].rpm,thrust:drives.thrust,
    jetP:drives.motors[0].jet,jetS:drives.motors[1].jet,
    jetWorkP:this.wash?.input[0]??0,jetWorkS:this.wash?.input[1]??0,entrained:(this.wash?.entrained??0)*1000,
    wetPort:drives.motors[0].fluidRatio,wetStarboard:drives.motors[1].fluidRatio,
    rudder:deg*drives.rudder,sideForce:drives.sideForce[0]+drives.sideForce[1],
    resistance:-dot(loads.resistance,forward)+drives.appendageDrag,dragW:loads.dragPower,dragLoss:this.dragWork,
    wakeForce:dot(loads.feedback,forward),wakeHeight:1000*wake.sample(b.p).eta,waveEnergy:wake.energy(),waveLoss:wake.loss,
    waveInput:wake.work,portWork:wake.portWork,hullWaveInput:wake.work-wake.portWork,feedbackWork:this.wakeWork,addedEnergy:this.addedEnergy,
    waveBalance:wake.energy()+wake.loss-wake.work,incident:this.incident.level(b.p[0],b.p[2],world.time),
    berthTime:this.firstBerth,berthImpulse:this.berthImpulse,berthDepth:1000*this.maxBerthDepth,
    sounder:helm.clearance,gnss:helm.speed,compass:deg*helm.heading,bedImpulse:this.contactImpulse,bedTime:this.firstContact,
    residual:Math.max(0,...damaged.map(c=>1000*c.plastic)),crushWork:damaged.reduce((a,c)=>a+c.work,0),
    peak:Math.max(0,...damaged.map(c=>c.peak)),quayLoad:damaged.reduce((a,c)=>a+c.load,0),
    ruptured:damaged.reduce((a,c)=>a+1e4*c.area,0),holeArea:flood.chambers.reduce((a,c)=>a+1e4*c.area,0),
    capacity:this.dryCapacity,rollInertia:b.inertia[0],cx:this.center[0],cy:this.center[1],cz:this.center[2],
    propulsionP:drives.motors[0].thrust,propulsionS:drives.motors[1].thrust
  }
 }
 extra(){
  const d=sub(this.vessel.model.props.center,this.center),r=this.drives,s=this.crush?.s??[1,1]
  const x:Values={dx:d[0],dy:d[1],dz:d[2],rudder:r.rudder,angle0:r.motors[0].angle,angle1:r.motors[1].angle,
    left:r.motors[0].thrust,right:r.motors[1].thrust,s0:s[0],s1:s[1]}
  for(const [i,c] of this.flood.chambers.entries()){
   x['fill'+i]=c.volume/this.flood.capacity(i);x['water'+i]=c.water.level
   x['area'+i]=c.area;x['flow'+i]=c.rate
   x['lift'+i]=this.loads.zones[i].pressure[1]+this.loads.zones[i].feedback[1]
  }
  return x
 }
 motion(id:string,a:Values){
  const r:ReturnType<NonNullable<Rig['motion']>>={}
  if(id!==ship)return r
  const q=expQ(Y,a.rudder)
  for(const i of [0,1]){
   r[fanGroup(i)]={pivot:motorPosition(i),q:expQ(X,motorHand(i)*a['angle'+i])}
   r[rudderGroup(i)]={pivot:rudderPivot(i),q}
   r[sideName[i]+'舵连杆']={pivot:rudderPivot(i),q:identity(),offset:scale(sub(rotate(q,Z),Z),.019)}
   if(a['s'+i]!==1)r[this.vessel.cells[3*i+2].name]={pivot:[foreFrame,0,0],q:identity(),scaleAtPivot:[a['s'+i],1,1]}
  }
  return r
 }
 grid():Grid{
  let count=0
  const faces:number[]=[]
  for(const c of this.vessel.cells){
   for(const f of exterior(c).faces)for(let j=1;j+1<f.length;j++)faces.push(f[0]+count,f[j]+count,f[j+1]+count)
   count+=c.outer.vertices.length
  }
  return {type:'surface',owner:ship,faces,count,overlay:true,scalars:[scalar('head','壳面表压','kPa',.001),
   scalar('wetFill','舱室充液率','%',100,[0,1]),scalar('plasticX','艏部残余压缩','%',100,[0,.2])],
   glyphs:[{key:'flow',label:'入射流速',scale:.22,unit:'m/s'}]}
 }
 field(n:number):FieldFrame{
  const x=new Float32Array(3*n),head=new Float32Array(n),wetFill=new Float32Array(n),plasticX=new Float32Array(n)
  const flow=new Float32Array(3*n),{b,incident,fluid}=this
  let j=0
  for(const [i,c] of this.flood.chambers.entries()){
   const fill=c.volume/this.flood.capacity(i),cell=c.cell
   const value=cell.zone===2?1-(this.crush?.s[cell.side]??1):0
   for(const v of cell.outer.vertices){
    x.set(sub(v,this.vessel.model.props.center),j*3)
    const p=designPoint(b,this.center,v)
    const d=incident.head(p,this.world.time)
    head[j]=Math.max(0,d)*fluid.rho*fluid.g
    if(d>0)flow.set(unrotate(b.q,incident.velocity(p,this.world.time)),j*3)
    wetFill[j]=fill;plasticX[j]=value
    j++
   }
  }
  return {x,scalars:{head,wetFill,plasticX},vectors:{flow}}
 }
 frequency=0
 subcycles(dt:number){
  let hz=240
  if(this.crush){
   const b=this.b
   // Bound the axial travel during the upcoming record interval.
   // Switch before the first compliant impulse, keep refining through unloading.
   const ahead=rotate(b.q,X)
   for(const c of this.crush.contacts){
    if(c.load>0){hz=this.p.impactHz;break}
    if(ahead[0]<=.62)continue
    for(const x of c.support){
     const p=designPoint(b,this.center,plus(x,X,-c.plastic))
     const buffer=.004+dt*(Math.max(0,b.velocityAt(p)[0])*1.5+.2)+18*dt*dt
     if(p[0]+buffer>=c.wall){hz=this.p.impactHz;break}
    }
   }
  }
  const n=Math.max(1,Math.ceil(dt*hz-1e-9))
  this.frequency=n/dt
  return n
 }
 rig(dt:number):Rig{
  const {model,cells}=this.vessel,grid=this.grid()
  return {world:this.world,visuals:this.visuals,primary:this.b,assemblies:{[ship]:model},
   motion:(id,a)=>this.motion(id,a),frameOffset:centerOffset,
   site:this.p.site?'harbour':undefined,
   wash:this.wash?()=>this.wash!.frame(this.world.time):undefined,
   ocean:{spec:this.fluid,wave:this.wave,cells,center:model.props.center},wave:()=>new Float32Array(this.wake.state),
   grid,field:()=>this.field(grid.count),read:()=>this.read(),extra:()=>this.extra(),
   command:(id,a)=>this.command(id,a),after:()=>this.finish(),
   substeps:()=>this.subcycles(dt)}
 }
}
export const marine:Experiment={
 id:'usv',follow:true,stage:7,name:'双体无人艇',category:'水动力学',duration:16,hz:120,
 description:'M-140 · 六个水密舱、双桨双舵、自由液面与辐射波。求解静浮平衡后施加初始扰动。',
 camera:p=>p.site?{eye:[1.59,.588,2.11],look:[-.02,.208,0],span:3.1,followOffset:[0,.125,0]}:({eye:[1.79,1.22,2.16],look:[-.04,.16,0],span:3.1,followOffset:[0,.075,0]}),
 inputs:[
  {...param('auto','驾驶模式','',1,0,1,1),choices:['手动开环','航速与航向']},
  {...param('target','目标航速','m/s',1,0,2.4,.05,true),active:p=>!!p.auto},
  {...param('course','目标航向','°',0,-180,180,1,true),active:p=>!!p.auto},
  {...param('throttle','双桨油门','%',0,-100,100,1,true),active:p=>!p.auto},
  {...param('rudder','舵角','°',0,-30,30,1,true),active:p=>!p.auto},
  param('voltage','端电压','V',16,10,20,.25,true),
  param('initial','初始航速','m/s',0,-2.5,4.5,.1),param('yaw','初始航向','°',0,-180,180,1),
  param('roll','初始横倾','°',0,-160,160,1),param('pitch','初始纵倾','°',0,-35,35,1),
  param('heave','初始升沉','m',0,-.125,.17,.005),
  param('wave','波高','m',0,0,.22,.005),param('period','波周期','s',1.7,.8,6,.05),param('waveDir','传播方向','°',180,-180,180,5),
  param('stream','水流速度','m/s',0,0,2.5,.05),param('streamDir','水流方向','°',90,-180,180,5),
  param('depth','水深','m',2,.22,12,.01),param('shoal','浅滩水深 · 0 关闭','m',0,0,.6,.005),param('wall','码头位置 · 0 关闭','m',0,0,8,.05),
  {...param('impactHz','艏部接触最低频率','Hz',2880,240,5760,240),active:p=>p.wall>0},
  param('payload','任务载荷','kg',0,0,15,.25),param('trim','载荷纵向偏置','m',0,-.19,.19,.005),
  {...param('breach','初始破损','',0,0,8,1),choices:['密封','左艉','左中','左艏','右艉','右中','右艏','全舱','左舷三舱']},
  {...param('discharge','排流系数','',1,0,1,1),choices:['固定 0.62','随雷诺数变化']},
  param('hole','单舱开口','cm²',15,.1,90,.1),param('wallT','铝板厚度','mm',1.45,.8,2,.05),
  param('rho','水密度','kg/m³',998.2,950,1060,.1),param('viscosity','运动黏度','mm²/s',1.004,.6,2,.001),
  param('grip','水底动摩擦','',.48,0,1.2,.01),param('g','重力加速度','m/s²',9.81,2,20,.01),
  param('noise','传感器噪声倍率','×',0,0,4,.1),
  {...param('added','附加惯量','',1,0,1,1),choices:['关闭','常系数']},
  {...param('panels','双向波源','',0,0,2,1),choices:['六段体积','船壳面元','四阶面元 · 离线']},
  param('band','辐射波截断阶数','',10,0,24,1),
  param('spread','波源平滑 · 0 自动','mm',0,0,340,5),
  groundTrial('近岸'),
  {...param('outfit','甲板配置','',0,0,1,1),choices:['标准','近岸巡检']},
  param('shortSea','风浪有效波高','mm',0,0,50,1),
  {...param('windDir','风浪传播方向','°',165,-180,180,1),active:p=>p.shortSea>0}
 ],
 commands:[{id:'breachPort',name:'左中舱破损',arg:2},{id:'breachPort',name:'六舱破损',arg:7},{id:'patch',name:'封堵破口',arg:1},
  {id:'blackout',name:'左桨断电',arg:1},{id:'blackout',name:'左桨恢复',arg:0},
  {id:'cutoff',name:'停车',arg:1},{id:'cutoff',name:'恢复动力',arg:0}],
 channels:[
  channel('surge','纵向航速','m/s'),channel('roll','横倾角','°',2),channel('pitch','纵倾角','°',2),channel('draft','中部吃水','mm',1),
  channel('liters','总进水量','L',2),channel('thrust','推进力','N',2),channel('course','航向','°',2),channel('path','航程','m',2),
  channel('GM','瞬时横稳心高','m'),channel('freeboard','中部干舷近似','mm',1),channel('freeCorrection','自由液面修正','m'),
  channel('buoyancy','垂向压力合力','N',2),channel('displaced','静水面下排水质量','kg'),channel('mass','总质量','kg'),
  channel('cy','质心纵高','m'),channel('cz','质心横移','m'),channel('rollInertia','横摇惯量','kg·m²'),
  channel('inflow','净进水流量','L/s'),channel('port','左舷进水量','L',2),channel('starboard','右舷进水量','L',2),
  channel('holeArea','总破口面积','cm²',2),channel('residual','永久压短量','mm',2),channel('crushWork','塑性耗散','J'),
  channel('peak','单艏峰值接触力','N',1),channel('quayLoad','艏部接触合力','N',1),channel('bedImpulse','水底累计法向冲量','N·s',2),
  channel('jetP','左舷射流增速','m/s'),channel('jetS','右舷射流增速','m/s'),
  channel('jetWorkP','外场左桨射流能','J',2),channel('jetWorkS','外场右桨射流能','J',2),
  channel('wetPort','左桨浸没比例',''),channel('wetStarboard','右桨浸没比例',''),
  channel('entrained','外场累计卷气估计','L',4),
  channel('berthImpulse','航道设施累计法向冲量','N·s',2),channel('berthDepth','设施接触最大穿入','mm',4),
  channel('leftRpm','左桨转速','rpm',0),channel('rightRpm','右桨转速','rpm',0),channel('rudder','舵角','°',1),
  channel('sideForce','双舵法向力','N',2),channel('power','推进器电功率','W',1),channel('energy','推进与舵耗电','Wh'),
  channel('resistance','纵向阻力','N',2),channel('dragLoss','壳面阻尼耗散','J',2),channel('waveEnergy','辐射波能','J'),
  channel('wakeHeight','中心辐射波高程','mm',2),channel('incident','入射水面高程','m'),channel('waveInput','波源功','J'),
  channel('portWork','孔口波源功','J'),channel('waveLoss','辐射波损失','J'),channel('feedbackWork','波场反馈功','J'),
  channel('sounder','左舷龙骨净空读数','m'),channel('gnss','测速读数','m/s'),channel('compass','航向读数','°',2),
  channel('sourceSamples','波源积分点','',0),channel('frequency','实际子步频率','Hz',0),channel('x','质心 X','m'),channel('y','质心 Y','m'),channel('z','质心 Z','m')
 ],
 setup:(p,dt)=>new MarineSystem(p).rig(dt)
}
