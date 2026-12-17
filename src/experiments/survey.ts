import {type Values,type Rig,type Experiment,parameters,param,channel} from './lab.ts'
import {vehicle,VehicleSystem} from './vehicle.ts'
import {Weather,type AirParameters} from '../environment/air.ts'
import {rangeCourse} from '../environment/range.ts'
import {GroundNavigation} from '../sensors/navigation.ts'
import {type SensorOptions,roverInstruments,Perception} from '../sensors/rig.ts'
import {ScanDriver} from '../control/scanDrive.ts'
import {radius,wheelbase} from '../models/rover.ts'
import {bounds,worldShape} from '../geometry/shapes.ts'
import {sub,norm} from '../math/linear.ts'

const deg=Math.PI/180
export function atmosphere(p:Values):AirParameters{
 return {temperature:p.temp,pressure:p.pressure*1000,humidity:p.rh*.01,wind:p.wind,direction:p.bearing*deg,gust:p.gust,visibility:p.visibility,rain:p.rain}
}
export const sensorSettings=(p:Values):SensorOptions=>({
 seed:p.seed,noise:p.noise,loss:p.loss,mode:p.optics,quality:p.quality,resolution:p.pixels,rate:p.scanRate,columns:p.columns,latency:p.latency,exposure:p.exposure
})
export class Survey{
 car:VehicleSystem;pilot:ScanDriver;air:Weather;nav:GroundNavigation;eye:Perception;p:Values
 enabled=true;gap=0;minGap=Infinity;stopped=-1
 constructor(p:Values,dt:number){
  this.p=p
  if(dt>1/120+1e-9)throw Error('感知试验记录频率最低为 120 Hz，以分辨惯性测量。')
  const car=this.car=new VehicleSystem(parameters(vehicle,{bump:0,wall:p.wall,noise:p.noise,seed:p.seed,initial:p.initial,g:p.g}),dt)
  const {chassis:c,world:w,design}=car
  const center=design.model.props.center
  this.air=new Weather(p.seed+301,atmosphere(p),p.film*.001)
  const scene=rangeCourse(w,car.visuals,p.wall,p.reflectivity,p.targets)
  scene.medium.alpha=this.air.alpha;scene.medium.wet=this.air.wetOptics
  const spec=roverInstruments(center,sensorSettings(p))
  this.eye=new Perception('rover',spec,p.seed,scene,c)
  this.nav=new GroundNavigation({seed:p.seed+198,delay:p.gpsLatency*.001,noise:p.noise,drop:p.loss*.01,
    initial:p.initial,late:!!p.rewind,wheelRadius:radius-car.mass*p.g/(4*car.contacts[0].tire.stiffness)})
  this.pilot=new ScanDriver(wheelbase,.5255-.221,center[0])
  car.road.spec.style='range'
  car.navigation=()=>this.nav.filtered
  this.measure()
  for(const ax of car.driver.axles)ax.temperature=p.temp
 }
 before(h:number){
  const {p,car,nav,pilot,air,eye}=this
  const {chassis:b,world:w}=car
  const t=w.time
  const scan=this.enabled?eye.laser.stream.latest:undefined
  const request={speed:p.target,offset:p.offset,policy:p.policy,steer:p.angle*deg,stop:p.margin,deceleration:p.decel,caution:!!p.caution}
  const u=pilot.update(t,h,request,nav.filtered!,nav.measuredSteer,scan,eye.config.laser)
  car.p.target=u.target;car.p.brake=100*u.brake;car.p.steer=u.steer/deg
  air.step(h,atmosphere(p))
  car.windVelocity=air.windVelocity
  car.p.rho=air.rho;car.p.grip=p.grip*air.surface.grip
  car.p.g=p.g
  for(const a of car.driver.axles){
   a.ambient=p.temp;a.cooling=3+.6*Math.sqrt(norm(sub(b.v,car.windVelocity)))
  }
  car.before(h)
 }
 measure(){
  const {nav,car,p}=this
  const {world:w,chassis:b,guard}=car
  nav.sense(w.time,b,w.options.gravity,car.guides.map(v=>v.spin),car.driver.angle)
  this.gap=p.wall?p.wall-Math.max(...guard.colliders.map(x=>bounds(worldShape(guard,x)).hi[0])):-1
  this.minGap=Math.min(this.gap,this.minGap)
  if(this.pilot.firstBrake>=0&&this.stopped<0&&norm(b.v)<.035&&w.time>this.pilot.firstBrake+.15)this.stopped=w.time
 }
 after(){
  const {car,eye,air}=this
  car.after()
  eye.world.medium.alpha=air.alpha;eye.world.medium.wet=air.wetOptics
  eye.advance(car.world.time,car.chassis)
  this.measure()
 }
 read(){
  const {nav,car,air,eye,pilot}=this
  const film=air.surface
  return {...car.read(),...eye.diagnostics(),...nav.diagnostics(car.world.time,car.chassis),...pilot.read(),
   trueGap:this.gap,minGap:this.minGap,stopped:this.stopped,laserAvailable:Number(this.enabled),
   film:film.height*1000,rainSupply:film.supplied*1000,evaporation:film.evaporated*1000,runoff:film.drained*1000,filmBalance:film.balance*1000,
   grip:car.p.grip,rho:air.rho,windX:air.windVelocity[0],windY:air.windVelocity[1],windZ:air.windVelocity[2],extinction:air.alpha,
   driveTemp:Math.max(...car.driver.axles.map(x=>x.temperature)),driveLoss:car.driver.axles.reduce((a,x)=>a+x.loss,0),
   laneError:car.chassis.p[2]-this.p.offset,imuTime:nav.filtered!.imuTime,gpsTime:nav.gpsTime}
 }
 rig():Rig{
  const r=this.car.rig(),old=r.command
  r.before=h=>this.before(h);r.after=()=>this.after();r.read=()=>this.read()
  r.sensors=this.eye.rig()
  r.command=(id,arg)=>{
   if(id==='gnss')this.nav.inhibited=!arg
   else if(id==='outlier')this.nav.glitch=true
   else if(id==='ranging')this.enabled=!!arg
   else old?.(id,arg)
  }
  return r
 }
}
export const climateInputs=[
 param('visibility','气象光学距离','m',550,2,5000,1,true),
 param('rain','降雨强度','mm/h',0,0,220,1,true),
 param('film','初始路面积水','mm',0,0,3,.02),
 param('wind','平均风速','m/s',0,0,16,.25,true),param('bearing','风向 · 沿 +X 为零','°',90,-180,180,5,true),
 param('gust','阵风标准差','m/s',0,0,5,.1,true),param('temp','环境温度','°C',20,15,27,.1,true),
 param('pressure','大气压','kPa',101.325,60,110,.025,true),param('rh','相对湿度','%',50,0,100,1,true)
]
export const sensingInputs=[
 {...param('optics','深度成像','',0,0,2,1),choices:['主动测距','双目 · 4 路','双目 · 8 路']},
 {...param('quality','双目有效性','',1,0,2,1),choices:['原始','纹理','纹理 + 2 px'],active:(p:Values)=>p.optics>0},
 {...param('pixels','图像尺寸','',1,0,3,1),choices:['96 × 54','160 × 90','256 × 144','384 × 216']},
 param('exposure','线性曝光增益','×',1,.1,3,.05),param('scanRate','扫描圈频率','Hz',10,2,20,1),
 param('columns','每圈方位列数','',360,90,1440,90),param('latency','光学传输延迟','ms',32,0,500,1),
 param('noise','测量噪声倍率','×',1,0,4,.1),param('loss','帧丢失率','%',0,0,95,1),param('seed','随机种子','',129,0,65535,1)
]
export const sensorChannels=[
 channel('laserHits','雷达有效点','点',0),channel('laserCoverage','雷达有效覆盖','%',1),channel('laserMAE','量程 MAE','mm',2),channel('laserRMSE','量程 RMSE','mm',2),
 channel('laserAge','末次扫描延迟','s'),channel('laserDrops','扫描整帧丢失','帧',0),channel('depthCoverage','图像深度有效率','%',1),
 channel('depthPhantom','空背景误测','点',0),channel('depthPhantomRate','空背景误测率','%',2),
 channel('depthMAE','轴向深度 MAE','mm',1),channel('depthRMSE','轴向深度 RMSE','mm',1),channel('imageAge','图像当前时延','s'),
 channel('cameraDrops','图像丢失','帧',0)
]
export const survey:Experiment={
 id:'survey',minHz:120,sensors:true,stage:8,name:'感知与自主停车',category:'传感与控制',duration:8,hz:120,follow:true,
 description:'R-620 · 16 线激光扫描、深度相机、惯性与卫星导航融合。按测得的前方距离制动。',
 camera:()=>({eye:[-1.91,1.46,1.83],look:[.17,.25,0],span:2.45,followOffset:[.21,.045,0]}),
 inputs:[param('target','巡航速度','m/s',2.4,0,6,.1,true),param('offset','目标横向位置','m',.25,-.55,.55,.01,true),
  param('margin','预留间距','m',.65,.24,2,.01,true),
  {...param('policy','驾驶方式','',2,0,2,1),choices:['定转角','跟线','测距停车']},
  {...param('angle','等效转角','°',0,-22,22,.25,true),active:p=>p.policy===0},
  {...param('caution','观测距离限速','',1,0,1,1),choices:['关闭','开启'],active:p=>p.policy===2},
  param('decel','目标减速度','m/s²',1.65,.4,6,.05,true),
  param('wall','终端墙位置 · 0 关闭','m',8,0,16,.1),
  param('targets','沿途标定物','',7,0,14,1),param('reflectivity','终端墙红外反射率','',.51,.002,1,.01),
  param('initial','初始车速','m/s',0,0,5,.1),param('grip','干态附着倍率','×',1,.1,1.35,.01,true),
  ...sensingInputs,param('gpsLatency','GNSS 延迟','ms',135,0,475,5),
  {...param('rewind','测量融合时标','',1,0,1,1),choices:['抵达时刻','采样时刻']},
  ...climateInputs,param('g','重力加速度','m/s²',9.81,2,16,.01,true)],
 commands:[{id:'gnss',name:'屏蔽定位',arg:0},{id:'gnss',name:'恢复定位',arg:1},{id:'outlier',name:'异常定位',arg:1},
  {id:'ranging',name:'断开测距反馈',arg:0},{id:'ranging',name:'接通测距反馈',arg:1}],
 channels:[channel('vx','车体纵向速度','m/s'),channel('stopGap','估计间距','m'),channel('estError','定位误差','m'),channel('laserHits','雷达有效点','点',0),
  channel('trueGap','车头到墙真值','m'),channel('commandedSpeed','限速命令','m/s'),channel('rangeLimit','观测距离限速','m/s'),channel('roadSupport','前方路面可见距离','m'),channel('laneError','横向偏差','m'),
  channel('estV','估计车速','m/s'),channel('estYaw','估计航向','°',2),channel('estHeadingError','航向估计差','°',2),channel('yaw','车身航向','°',2),
  channel('gpsAge','GNSS 数据时延','s'),channel('gpsError','原始定位滞后误差','m'),channel('stdPosition','位置合成标准差','m',4),
  channel('ekfRejected','拒绝观测数','次',0),channel('rewinds','按时间重算','次',0),channel('gyroBias','估计零偏','rad/s',5),
  channel('imuGyro','角速率读数','rad/s',4),channel('imuAx','纵向比力','m/s²'),channel('imuAz','侧向比力','m/s²'),
  ...sensorChannels.slice(1),channel('ageAtDetection','前方测距时延','s'),channel('frontHits','识别障碍列数','列',0),
  channel('film','水膜厚度','mm',4),channel('rho','空气密度','kg/m³',5),channel('windZ','横风','m/s'),channel('grip','有效附着倍率','×'),
  channel('driveTemp','最高绕组温度','°C',3),channel('driveLoss','传动损耗','J',2),channel('power','电功率','W',1),
  channel('x','纵向位置','m'),channel('z','横向位置','m'),channel('steering','等效转角','°'),channel('normal','总轮载','N',1),
  channel('wallImpulse','碰壁法向冲量','N·s'),channel('crush','永久压溃','mm')],
 setup:(p,h)=>new Survey(p,h).rig()
}
