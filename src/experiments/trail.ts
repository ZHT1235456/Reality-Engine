import {type Experiment,type Values,type Rig,channel,param} from './lab.ts'
import {humanoid,quadruped,RobotSystem} from './legged.ts'
import {atmosphere,climateInputs,sensorChannels} from './survey.ts'
import {type Estimation} from '../sensors/legs.ts'
import {Perception,sensorSpecs,type SensorBundle,type SensorOptions} from '../sensors/rig.ts'
import {TerrainNavigator} from '../sensors/terrain-nav.ts'
import {Weather} from '../environment/air.ts'
import {WalkingGround} from '../environment/walking-ground.ts'
import {stereoFov,terrainInstruments} from '../models/terrain-head.ts'
import {type V,sub,scale,norm,rotate,Y} from '../math/linear.ts'
import type {ElevationFrame} from '../sensors/elevation.ts'
import {read3} from '../multibody/floating.ts'
import {lens} from '../sensors/camera.ts'

const DEG=Math.PI/180
const empty=()=>({mapN:0,mapMAE:0,mapRMSE:0,mapPeak:0,mapBias:0,mapIn2:0,planError:0,forecast:0,known:0})
export class Trail{
 p:Values;robot:RobotSystem;env:WalkingGround;air:Weather;eye:Perception;nav:TerrainNavigator
 host:number;latest?:SensorBundle;error=empty()
 allowed=0;limiting=false;crossSpeed=.22;carry=.20
 constructor(human:boolean,p:Values,h:number){
  const r=this.robot=new RobotSystem(human,p,h,true),m=r.model
  this.p=p
  r.walking.stairs=!!p.policy
  if(p.odometry)r.sense.installOdometry(m.initial.p[1]+p.drop,p.start,p.odometry===1)
  if(human){
   const g=r.brain.gait
   g.kneeFlexion=p.lower*.001
   if(p.guarded&&p.policy){
    g.strideLimit=.39;g.frontGuard=.009;g.rearGuard=-.005
   }
  }
  const index=this.host=human?m.tree.links.length-1:0
  const settings:SensorOptions={seed:p.seed,mode:p.optics,resolution:p.pixels,noise:p.depthNoise,
   rate:p.scanRate,loss:p.loss,latency:p.latency,columns:p.columns,exposure:1}
  const unit=terrainInstruments(human,m.tree.links[index].center,p.eyeTrim)
  const spec=sensorSpecs(unit.camera,unit.laser,unit.baseline,settings)
  const c=spec.camera,laser=spec.laser
  c.intrinsics=lens(c.intrinsics.width,c.intrinsics.height,stereoFov(human))
  c.range.far=laser.range.far=5
  c.range.threshold=.0015;laser.range.threshold=.001
  c.range.sigma=.0017*p.depthNoise;laser.range.sigma=.0028*p.depthNoise
  laser.sector=120*DEG
  laser.angles=Array.from({length:16},(_,i)=>((human?-78:-71)+i*3.6)*DEG)
  this.env=new WalkingGround(r.env.spec)
  const air=this.air=new Weather(p.seed+507,atmosphere(p),p.film*.001)
  this.env.medium.alpha=air.alpha;this.env.medium.wet=air.wetOptics
  this.env.occlude(r.plant.k,m.pads,index)
  this.eye=new Perception(r.ids[index],spec,p.seed,this.env,r.plant.k[index])
  this.eye.config.mapSpacing=p.spacing*.001
  const nav=this.nav=new TerrainNavigator(this.eye.config,{
   spacing:p.spacing*.001,stairs:!!p.policy,feedback:!!p.vision,source:p.source,noise:p.noise,deskew:!!p.deskew
  })
  const map=nav.map
  r.attachFeedback({
   waypoints:{range:(x,z)=>map.height(x,z),normal:(x,z)=>map.normal(x,z)},
   observe:(s,t,v)=>this.observe(s,t,v),
   get wetGrip(){return air.surface.grip},
   load:state=>{
    const v=sub(air.windVelocity,state.k[m.torso].vc)
    return scale(v,.5*air.rho*(human?.43:.13)*norm(v))
   }
  })
 }
 observe(s:Estimation,t:number,speed:number){
  if(!s.ready)return 0
  const {nav,robot}=this
  const k=nav.history.samples
  if(!k.length||s.time>k.at(-1)!.time+1e-9){
   if(!k.length&&!nav.map.treads){
    const n=rotate(s.state.q,Y)
    if(n[1]>.94)nav.map.pitchPrior=-n[0]/n[1]
   }
   const head=robot.model.tree.pose(s.state)[this.host]
   nav.history.append(s.time,head)
  }
  this.limiting=!!(this.p.guarded&&nav.map.enabled&&nav.map.treads?.transition(s.state.p[0],this.carry))
  this.allowed=nav.safeSpeed(t,this.limiting?Math.min(speed,this.crossSpeed):speed,!!this.p.caution)
  return this.allowed
 }
 /** Reference heights enter diagnostics only. All feedback was already
  * produced from the measured packet and delivered encoder history. */
 score(f:ElevationFrame,at:V){
  const r=this.robot,stats=this.error=empty(),d=f.spacing
  for(let i=0;i<f.mean.length;i++)if(f.sigma[i]){
   const x=f.x0+Math.floor(i/f.nz)*d,z=f.z0+(i%f.nz)*d
   if(Math.abs(z-at[2])>.24||x<at[0]-.24||x>at[0]+.86)continue
   const e=f.mean[i]-r.env.height(x,z)
   stats.mapN++;stats.mapMAE+=Math.abs(e);stats.mapBias+=e
   stats.mapRMSE+=e*e;stats.mapPeak=Math.max(stats.mapPeak,Math.abs(e))
   if(Math.abs(e)<=2*f.sigma[i])stats.mapIn2++
  }
  const n=Math.max(1,stats.mapN)
  stats.mapMAE*=1000/n;stats.mapBias*=1000/n;stats.mapRMSE=1e3*Math.sqrt(stats.mapRMSE/n)
  stats.mapIn2*=100/n;stats.mapPeak*=1e3
  for(let i=0;i<40;i++)for(const side of [-1,1]){
   const x=at[0]+.15+.015*i,z=at[2]+side*(r.model.kind==='human'?.08:.15)
   const gt=r.env.height(x,z)
   const map=this.nav.map
   stats.planError+=Math.abs(map.height(x,z)-gt)*1000/80
   stats.forecast+=Math.abs(gt)*1000/80
   if(map.sample(x,z)!==undefined)stats.known+=100/80
  }
 }
 step(h:number){
  const {robot:r,nav,p,env,air}=this
  air.step(h,atmosphere(p))
  env.medium.alpha=air.alpha;env.medium.wet=air.wetOptics
  r.step(h)
  const d=r.plant,t=d.time
  env.occlude(d.k,r.model.pads,this.host)
  this.eye.advance(t,d.k[this.host])
  const packet:SensorBundle|undefined=this.eye.read()
  this.latest=packet
  const at=r.sense.estimate.state.p
  // Strip reference depths, object IDs and true sensor poses.
  const f=packet?.image,s=packet?.sweep
  const estimate=nav.receive(t,at,f?{start:f.start,depth:f.depth,confidence:f.confidence}:undefined,
   s?{start:s.start,end:s.end,id:s.id,available:s.available,range:s.range,intensity:s.intensity}:undefined)
  if(estimate&&packet){
   packet.elevation=estimate
   this.score(estimate,at)
  }
 }
 values(){
  const r=this.robot,q=this.nav.quality,nav=this.nav,t=r.plant.time
  const est=r.sense.estimate.state,od=r.sense.odometer
  const s:Values={...r.read(),...this.eye.diagnostics(),...this.error,placement:+r.sense.estimate.ready,
   estX:est.p[0],estY:est.p[1],estZ:est.p[2],estVX:est.u[0],estVY:est.u[1],estVZ:est.u[2],
   odoError:1000*norm(sub(est.p,r.plant.s.p)),speedError:norm(sub(read3(est.u),read3(r.plant.s.u))),
   odoDrift:1000*(est.p[1]-r.plant.s.p[1]),loadedPads:od?.loaded??0,odoScatter:od?.spread??0,
   horizonDistance:q.ahead,observed:100*q.observed,density:q.count,available:100*q.known,
   odometry:this.p.odometry,validAge:nav.lastValid>=0?t-nav.lastValid:-1,mapAge:nav.latest?t-nav.latest.start:-1,updateCount:nav.map.grid.updates,poseReject:nav.noPose,
   allowed:this.allowed,limited:+this.limiting,pelvisDrop:r.brain.gait.pelvisShift*1000,blind:+nav.frozen,skipped:nav.skipped,mapEnabled:+nav.map.enabled,
   windZ:this.air.windVelocity[2],rho:this.air.rho,film:1000*this.air.surface.height,wetGrip:r.env.spec.road.grip}
  for(const [j,f] of r.brain.gait.feet.entries()){
   const x=f.swing?f.goal:f.p
   s['aimX'+j]=x[0];s['aimY'+j]=x[1]-(r.model.kind==='dog'?r.model.pads[r.model.legs[j].pads[0]].r:0)+r.brain.gait.preload;s['aimZ'+j]=x[2];s['swing'+j]=+f.swing
  }
  return s
 }
 rig():Rig{
  const r=this.robot.rig()
  return {...r,before:h=>this.step(h),read:()=>this.values(),sensors:{config:this.eye.config,read:()=>this.latest},
   command:(k,arg)=>{
    if(k==='feed')this.nav.frozen=!arg
    else r.command?.(k,arg)
   }}
 }
}

function fieldTest(human:boolean):Experiment{
 const base=human?humanoid:quadruped
 const initial:Values={target:human?.34:.46,rise:human?30:0,bump:human?0:38,noise:.35,delay:2,firstStep:.61}
 const inputs=base.inputs.filter(f=>!['wind','site','deck','edgeAt','protect','reserve','kneeMargin'].includes(f.key)).map(f=>({...f,initial:initial[f.key]??f.initial}))
 const primary=human?'rise':'bump'
 const p=(key:string)=>inputs.find(f=>f.key===key)!
 return {...base,id:human?'stair':'trail',name:human?'台阶感知':'落足感知',stage:8,
  description:human?'H-24  /  双足跨阶 · 随动测距与落点规划':'K-12  /  近地测绘 · 测距反馈与步态控制',
  sensors:true,hz:240,rates:[240,480],duration:8,
  inputs:[p('target'),p(primary),p('eyeTrim'),param('vision','使用高程反馈','',1,0,1,1),
   {...param('source','建图来源','',0,0,2,1),choices:['相机 + 雷达','仅相机','仅雷达']},
   {...param('policy','地形先验','',human?1:0,0,1,1),choices:['局部曲面','横向等高踏面']},
   ...(human?[{...param('guarded','踏面限速与跨距','',0,0,1,1),active:(p:Values)=>!!p.policy},
   {...param('lower','骨盆目标下调','mm',30,0,55,1),active:(p:Values)=>!!p.policy}]:[]),
   {...param('odometry','机身定位','',0,0,2,1),choices:['光学跟踪','足垫滚动 + IMU','足端点接触 + IMU']},
   param('caution','观测失效时停步','',1,0,1,1,true),
   param('spacing','高程格距','mm',16,10,32,1),
   param('deskew','逐列姿态校正','',1,0,1,1),
   {...param('optics','深度测量','',0,0,1,1),choices:['主动测距','双目 · 4 路']},
   {...param('pixels','图像尺寸','',0,0,1,1),choices:['96 × 54','160 × 90']},
   param('depthNoise','光学噪声倍率','×',.8,0,5,.1),param('scanRate','光学采样频率','Hz',12,4,15,1),
   param('columns','扇扫列数','',120,64,384,8),param('latency','光学传输延迟','ms',36,16,500,1),
   param('loss','光学丢帧率','%',0,0,100,1),
   ...climateInputs.map(f=>f.key==='visibility'?{...f,min:.3,step:.1}:f),
   ...inputs.filter(f=>f.key!=='target'&&f.key!==primary&&f.key!=='eyeTrim')],
  channels:[channel('available','前方可估覆盖','%',1),channel('observed','直接观测覆盖','%',1),
   channel('mapMAE','已测格高程 MAE','mm',2),channel('mapRMSE','已测格高程 RMSE','mm',2),channel('mapIn2','两倍标准差覆盖','%',1),
   channel('mapPeak','格点最大偏差','mm',1),channel('mapN','参与评分的格点','个',0),
   channel('planError','预瞄高度 MAE','mm',2),channel('forecast','平面基准 MAE','mm',2),
   channel('known','预瞄位置可估','%',1),channel('allowed','限速后目标','m/s',2),
   channel('odoError','在线位置误差','mm',2),channel('odoDrift','竖向位置偏差','mm',2),channel('speedError','在线速度误差','m/s',3),
   channel('loadedPads','里程计承重垫数','个',0),channel('odoScatter','接触速度离散','m/s',3),
   channel('mapAge','距上次更新','s',3),channel('validAge','距充分观测','s',3),channel('updateCount','建图累计更新','次',0),channel('poseReject','无姿态配准','次',0),
   channel('windZ','横向风速','m/s',2),channel('film','地面积水','mm',4),channel('wetGrip','实际摩擦系数','',3),
   ...(human?[channel('limited','踏面限速中','',0),channel('pelvisDrop','控制器目标下调','mm',1)]:[]),...sensorChannels,...base.channels.filter(c=>c.key!=='pelvisShiftMm')],
  commands:[{id:'feed',name:'暂停建图',arg:0},{id:'feed',name:'恢复建图',arg:1},...base.commands!.filter(x=>['kick','stop','resume','fail','restore'].includes(x.id))],
  setup:(p,h)=>new Trail(human,p,h).rig()
 }
}
export const trail=fieldTest(false),stair=fieldTest(true)
