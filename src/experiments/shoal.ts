import {type Experiment,type Values,type Rig,parameters,param,channel} from './lab.ts'
import {marine,MarineSystem} from './marine.ts'
import {designPoint} from '../hydro/flood.ts'
import {type V,zero,rotate,unrotate,add,sub,scale,norm,dot,X,Y,Z,expQ,clamp} from '../math/linear.ts'
import {box,plane,worldShape,collider} from '../geometry/shapes.ts'
import {RayScene} from '../geometry/rays.ts'
import {type EchoFrame,type EchoSpec,Sounder} from '../sensors/sonar.ts'
import {antennaCenter,pingFace,bowLenses,sweepAxis} from '../models/vessel.ts'
import {type SensorBundle,Perception,sensorSpecs} from '../sensors/rig.ts'
import {frameOf,OpticalWorld} from '../sensors/optics.ts'
import {sensorSettings,atmosphere,sensorChannels,sensingInputs,climateInputs} from './survey.ts'
import {FeedMonitor,WaveAllowance} from '../sensors/marine.ts'
import {Weather} from '../environment/air.ts'
import {water} from '../environment/water.ts'
import {Passage,relativeMount,thrustDuty} from '../control/bathymetry.ts'

const rad=Math.PI/180
export function basin(v:MarineSystem){
 const w=v.world,light=new OpticalWorld(),bed=new RayScene()
 light.shape({...collider(plane()),...frameOf(zero())},{name:'静水光学边界',color:0x274660,infrared:0})
 // Fixed channel markers are present in optics, acoustics and rigid contacts.
 for(let i=0;i<8;i++){
  const s=i%2?1:-1,x=1.5+Math.floor(i/2)*2.25
  if(v.p.wall&&x>=v.p.wall-.15)continue
  const id='pole'+i,color=i%2?0x98ecf4:0xdcf86f,base=v.p.depth
  w.add({id,mass:0,p:[x,(.83-base)/2,s*1.55],shape:box(.072,.83+base,.072),surface:{restitution:.05,friction:.25}})
  w.add({id:id+'H',mass:0,p:[x,.89,s*1.55],shape:box(.145,.21,.2),surface:{restitution:.05}})
  v.visuals.push({id,color:0x60798c,label:'航道标杆 '+(i+1)},{id:id+'H',color,label:'侧标 '+(i+1),style:'band'})
 }
 for(const [i,b] of w.bodies.entries()){
  if(b===v.b)continue
  const a=v.visuals.find(q=>q.id===b.id)!
  for(const c of b.colliders){
   const g=worldShape(b,c)
   bed.add(i+1,g)
   if(b.id==='quay'||b.id.startsWith('pole'))light.shape(g,{name:a.label,color:a.color,infrared:.52,mark:a.style==='band'?'band':'plain',pose:g})
  }
 }
 light.scene.finish();bed.finish()
 return {light,bed}
}
export class Shoal{
 bus:FeedMonitor;allowance:WaveAllowance;emergency=false
 p:Values;vessel:MarineSystem;air:Weather;eye:Perception;sounder:Sounder;bed:RayScene;pilot:Passage
 observation?:EchoFrame;arrival=-1;packets=0;sq=0;count=0;bias=0;wind=zero();podForce=zero()
 constructor(p:Values){
  this.p=p
  const liquid=water(p.temperature,p.salinity)
  const inputs=parameters(marine)
  for(const k of Object.keys(inputs))if(k in p)inputs[k]=p[k]
  inputs.rho=liquid.rho;inputs.viscosity=liquid.nu*1e6
  const v=this.vessel=new MarineSystem(inputs,{antenna:antennaCenter,seed:p.seed+32})
  this.bus=new FeedMonitor(p.noise,p.seed+182)
  this.allowance=new WaveAllowance(v.helm.nav.gnss.spec.sigma)
  const air=this.air=new Weather(p.seed+22,atmosphere(p))
  const {light,bed}=basin(v)
  light.medium.alpha=air.alpha;this.bed=bed
  const spec=sensorSpecs(frameOf(bowLenses,expQ(Z,-.11)),frameOf(sweepAxis),.08,sensorSettings(p))
  const echo:EchoSpec={mount:pingFace,hz:p.pingHz,rows:15,columns:13,aft:-12*rad,front:72*rad,halfBeam:30*rad,
   minimum:.042,maximum:6,c:liquid.c,estimate:p.compensate?liquid.c:1500,flow:v.fluid.current,
   flowEstimate:p.compensate?v.fluid.current:zero(),noise:p.noise,latency:.001*p.echoLag,drop:p.dropout/100}
  this.eye=new Perception('ship',spec,p.seed,light,this.pose())
  this.eye.config.sonar=echo
  this.sounder=new Sounder(echo,p.seed+201)
  const model=v.vessel.model
  this.pilot=new Passage(model.colliders,antennaCenter,model.props.center,spec.laser)
  v.autopilot=(h,t)=>this.step(h,t)
 }
 pose(){
  const v=this.vessel
  return frameOf(designPoint(v.b,v.center,zero()),v.b.q)
 }
 /** Lumped windage plus hydrodynamic appendage corrections. The sensor
  * housing is fully sealed and is not part of the six hull station meshes. */
 environment(h:number,t:number){
  const {p,vessel:v,air}=this,{b,center}=v
  air.step(h,atmosphere(p))
  const x=designPoint(b,center,[-.035,.288,0]),relative=unrotate(b.q,sub(air.windVelocity,b.velocityAt(x)))
  const area=[.123,.025,.218]
  this.wind=rotate(b.q,relative.map((a,i)=>.5*air.rho*area[i]*a*Math.abs(a)) as V)
  b.applyForce(this.wind,x)
  this.podForce=zero()
  for(const [y,dy,dx,dz,cd,fill] of [[-.0415,.045,.088,.118,.84,.91],[.107,.252,.028,.028,1.14,Math.PI/4]]){
   const face=designPoint(b,center,[pingFace[0],y,0])
   const wet=clamp(.5+(v.incident.head(face,t)+v.wake.sample(face,true).eta)/dy,0,1)
   if(!wet)continue
   const q=add(face,rotate(b.q,[0,.5*dy*(wet-1),0]))
   const rho=v.fluid.rho
   const local=unrotate(b.q,sub(v.incident.velocity(q,t),b.velocityAt(q)))
   const projected=[dy*dz,dx*dz,dx*dy]
   const drag=rotate(b.q,local.map((u,i)=>.5*rho*cd*wet*projected[i]*Math.abs(u)*u) as V)
   const force=add(drag,scale(Y,fill*dx*dy*dz*rho*wet*p.g))
   this.podForce=add(this.podForce,force)
   b.applyForce(force,q)
  }
 }
 step(h:number,t:number){
  const {vessel:v,p,pilot:ctl,sounder:s}=this,{helm,b}=v,nav=helm.feedback
  this.environment(h,t)
  const point=designPoint(b,v.center,pingFace)
  const actual={p:point,q:b.q,v:b.velocityAt(point)}
  const wet=v.incident.head(point,t)+v.wake.sample(point,true).eta>.004
  s.advance(this.bed,t,actual,nav?relativeMount(nav,antennaCenter,pingFace,t):undefined,wet)
  const echo=s.stream.latest
  const supply=v.p.voltage
  const monitor=p.policy===4
  this.bus.observe(t,v.drives.active[0]?supply:0,v.drives.active[1]?supply:0)
  this.allowance.update(nav,h,s.spec.latency+1/s.spec.hz)
  ctl.update(t,h,{mode:monitor?3:p.policy,target:p.target,track:p.track,decel:p.decel,clearance:.001*p.reserve+(monitor?this.allowance.margin:0),
   delay:s.spec.latency+.5/s.spec.hz,hold:.001*p.timeout,front:.70-sweepAxis[0]},nav,{echo,laser:this.eye.laser.stream.latest})
  if(echo&&this.observation!==echo){
   this.observation=echo;this.arrival=v.world.tick+1;this.packets++
   this.sq+=echo.meanSquare*echo.valid;this.count+=echo.valid;this.bias+=echo.bias*echo.valid
  }
  helm.control(h,true,ctl.command,ctl.heading,0,0)
  if(p.policy>=2&&nav&&!helm.stop&&ctl.command<ctl.speed-.015&&ctl.command<p.target){
   // Preserve differential steering authority under an astern demand.
   const brake=clamp(1.26*(ctl.speed-ctl.command),0,.86)
   const turn=(helm.starboard-helm.port)*.5
   helm.port=clamp(-brake-turn,-1,1);helm.starboard=clamp(-brake+turn,-1,1)
   helm.integral=Math.min(0,helm.integral)
  }
  if(ctl.station&&!helm.stop){
   helm.port=thrustDuty(.5*ctl.force-ctl.moment/.516,v.p.voltage)
   helm.starboard=thrustDuty(.5*ctl.force+ctl.moment/.516,v.p.voltage)
   helm.rudder=0;helm.integral=0
  }
  this.emergency=monitor&&this.bus.out.some(Boolean)
  if(this.emergency){
   // Only request stopping. With a single shaft we cannot independently
   // command yaw moment and forward thrust. No claim of station keeping.
   ctl.command=0;helm.integral=0
   const order=nav&&!helm.stop?thrustDuty(clamp(-58*ctl.speed,-33,12),supply):0
   helm.port=this.bus.out[0]?0:order;helm.starboard=this.bus.out[1]?0:order
   helm.rudder=0
  }
 }
 after(){
  const {vessel:v,eye,air}=this
  v.finish()
  eye.world.medium.alpha=air.alpha;eye.world.medium.wet=air.wetOptics
  eye.advance(v.world.time,this.pose())
 }
 read(){
  const {vessel:v,pilot:u,observation:f,sounder:s}=this
  return {...v.read(),...this.eye.diagnostics(),cWater:s.spec.c,cUsed:s.spec.estimate,rhoWater:v.fluid.rho,
   nuWater:v.nu*1e6,pings:this.packets,soundings:this.count,rejects:s.stream.dropped,beams:f?.valid??0,
   portBus:this.bus.volts[0],otherBus:this.bus.volts[1],emergency:+this.emergency,lossTime:this.bus.first,
   adaptive:1000*(this.p.policy===4?this.allowance.margin:0),heaveBound:this.allowance.activity,
   ttl:f?v.world.time-f.start:-1,stale:+u.blind,interruptions:u.interruptions,
   cloudRMSE:this.count?1000*Math.sqrt(this.sq/this.count):0,cloudBias:this.count?1000*this.bias/this.count:0,
   pingRMSE:f?1000*Math.sqrt(f.meanSquare):0,planeRMSE:u.scatter*1000,
   bottom:u.gap,grade:100*u.slope,limit:u.standoff,laserGap:u.lidar,targetV:u.command,estV:u.speed,trackError:v.b.p[2]-this.p.track,
   heading:u.heading/rad,stopTime:u.trigger,stopCause:u.cause,headForce:this.podForce[1],headDrag:-dot(this.podForce,rotate(v.b.q,X)),
   windX:this.wind[0],windZ:this.wind[2],windForce:norm(this.wind),quayGap:this.p.wall?this.p.wall-designPoint(v.b,v.center,[.7,0,0])[0]:-1}
 }
 received():SensorBundle|undefined{
  const optical=this.eye.read()
  return this.vessel.world.tick===this.arrival?{...optical,echo:this.observation}:optical
 }
 rig(dt:number):Rig{
  const base=this.vessel.rig(dt)
  return {...base,read:()=>this.read(),after:()=>this.after(),sensors:{config:this.eye.config,read:()=>this.received()},
   command:(k,a)=>{
    if(k==='mute')this.sounder.off=!!a
    else this.vessel.command(k,a)
   }}
 }
}

const variable=(key:string,initial?:number)=>{
 const s=marine.inputs.find(f=>f.key===key)!
 return {...s,initial:initial??s.initial,active:undefined}
}
export const shoal:Experiment={
 id:'shoal',stage:8,name:'浅滩测绘与避险',category:'水下测量',description:'M-140S  /  195 束前视测深 · 双体船跟线、限速与倒车制动',
 sensors:true,hz:120,rates:[120,240],duration:12,follow:true,
 camera:()=>({eye:[1.65,1.14,2.89],look:[.12,-.08,0],span:3.9,followOffset:[.16,-.2,0]}),
 inputs:[
  {...param('policy','导航反馈','',3,0,4,1),choices:['航向保持','航线跟踪','跟线与测深','测深与雷达避险','动态余量与断电保护']},
  variable('target',1.15),param('track','航线横向偏移','m',0,-.7,.7,.025,true),
  param('reserve','船底预留净空','mm',110,25,300,5),param('decel','规划减速度','m/s²',.74,.2,2,.02),
  {...variable('depth',1.35),max:1.7,min:.36},variable('shoal',.085),variable('wall'),
  param('temperature','水温','°C',17,0,35,.5),param('salinity','实用盐度','',32,0,40,.25),
  {...param('compensate','声学修正','',1,0,1,1),choices:['固定 1500 m/s · 静水','温盐与已知流速']},
  param('pingHz','发射频率','Hz',12,4,24,1),param('echoLag','回波传输延迟','ms',65,0,550,5),
  param('dropout','测深丢包率','%',0,0,100,1),param('timeout','超时制动阈值','ms',360,75,950,5),
  variable('stream',.075),variable('streamDir'),variable('wave',.018),variable('period'),variable('waveDir'),
  variable('initial'),variable('yaw'),variable('payload'),variable('trim'),variable('breach'),variable('hole'),variable('g'),
  ...sensingInputs.map(f=>f.key==='pixels'?{...f,initial:0}:f.key==='columns'?{...f,initial:180}:f),
  ...climateInputs.filter(f=>f.key!=='film').map(f=>f.key==='wind'?{...f,initial:1.25}:f)
 ],
 commands:[{id:'mute',name:'切断回波',arg:1},{id:'mute',name:'恢复测深',arg:0},...marine.commands!],
 channels:[channel('surge','纵向航速','m/s'),channel('bottom','估计船底净空','m'),channel('beams','有效波束','束',0),channel('cloudRMSE','累计测高 RMSE','mm',2),
  channel('grade','实测纵坡','%',1),channel('planeRMSE','平面拟合 RMS','mm',1),channel('targetV','速度指令','m/s'),channel('estV','航速读数','m/s'),
  channel('trackError','横向偏差','m'),channel('limit','测深余距','m'),channel('heading','航向指令','°',1),
  channel('laserGap','雷达余距','m'),channel('quayGap','艏尖到码头真值','m'),channel('ttl','最近回波龄','s'),
  channel('stopTime','驻停触发时刻','s'),channel('stopCause','驻停原因编码','',0),channel('stale','无可用拟合','',0),
  channel('adaptive','附加净空余量','mm',2),channel('heaveBound','估计竖直速度包络','m/s'),
  channel('portBus','左侧电调电压','V',2),channel('otherBus','右侧电调电压','V',2),
  channel('emergency','单桨减速保护','',0),channel('lossTime','断电检出时刻','s'),
  channel('pings','接收扇面','帧',0),channel('soundings','有效测点','个',0),channel('rejects','测深丢包','帧',0),
  channel('cloudBias','累计高程偏差','mm',1),channel('pingRMSE','单帧测高 RMSE','mm',1),
  channel('cWater','实际声速','m/s'),channel('cUsed','反算声速','m/s'),channel('rhoWater','水密度','kg/m³'),channel('nuWater','运动黏度','mm²/s',4),
  channel('windForce','风载合力','N'),channel('headDrag','声呐附体阻力','N'),channel('headForce','声呐垂向力','N'),
  ...marine.channels.filter(c=>c.key!=='surge'&&c.key!=='sounder'),...sensorChannels],
 setup:(p,dt)=>new Shoal(p).rig(dt)
}
