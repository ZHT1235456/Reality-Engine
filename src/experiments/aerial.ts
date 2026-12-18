import {type V,identity,sub} from '../math/linear.ts'
import {Weather} from '../environment/air.ts'
import {flightPad} from '../environment/flightpad.ts'
import {mappingMount} from '../models/quad.ts'
import {Airborne} from '../sensors/airborne.ts'
import {frameOf} from '../sensors/optics.ts'
import {sensorSpecs,Perception} from '../sensors/rig.ts'
import {FlightSystem,flight} from './flight.ts'
import {param,channel,type Experiment,type Values,type Rig} from './lab.ts'
import {atmosphere,climateInputs,sensorChannels,sensorSettings,sensingInputs} from './survey.ts'
import {scalar} from './fields.ts'

export class AerialSystem{
 aircraft:FlightSystem;pad:ReturnType<typeof flightPad>;eye:Perception;avionics:Airborne;rig:Rig;p:Values;weather:Weather
 satellite:boolean;ranging:boolean;compass=true;peakError=0;peakAtt=0;dropouts=0
 constructor(p:Values,h:number){
  this.p=p
  const w=this.weather=new Weather(p.seed+811,atmosphere(p))
  const plane=this.aircraft=new FlightSystem({altitude:p.altitude,initial:p.initial,goalX:p.goalX,rho:w.rho,ambient:p.temp,g:p.g,radius:.235,mapping:1})
  const rig=this.rig=plane.rig(),b=plane.primary
  this.pad=flightPad(plane.world,rig.visuals)
  const {scene,anchors}=this.pad
  const c=plane.design.model.props.center
  scene.medium.alpha=this.weather.alpha
  const settings=sensorSettings(p)
  const spec=sensorSpecs(frameOf(sub(mappingMount.camera,c)),frameOf(sub(mappingMount.laser,c)),mappingMount.baseline,settings)
  this.eye=new Perception(b.id,spec,p.seed,scene,b)
  const start:V=[c[0],p.initial,c[2]]
  this.avionics=new Airborne(c,start,identity(),[0,-p.g,0],anchors,{seed:p.seed+100,noise:p.noise,delay:p.gpsLatency*.001,loss:p.loss*.01,
   replay:!!p.rewind,bias:p.bias*Math.PI/180,rate:Math.min(240,Math.round(1/h))})
  for(const r of plane.rotors)r.temperature=p.temp
  this.satellite=p.source===0||p.source===2
  this.ranging=p.source===1||p.source===2
  this.sense()
  plane.navigation=()=>this.avionics.current
  plane.flight.setpoint=[c[0]+p.goalX,p.altitude,c[2]+p.goalZ]
  const floor=plane.world.get('floor')
  rig.sensors=this.eye.rig()
  rig.before=dt=>{
   w.step(dt,atmosphere(p))
   plane.windVelocity=w.windVelocity
   floor.surface.friction=.6*w.surface.grip
   floor.surface.staticFriction=.72*w.surface.grip
   Object.assign(plane.params,{rho:w.rho,ambient:p.temp,altitude:p.altitude,goalX:p.goalX})
   plane.baseGoal[2]=c[2]+p.goalZ
   plane.step(dt)
  }
  rig.after=()=>{
   plane.after()
   scene.medium.alpha=w.alpha
   this.eye.advance(plane.world.time,b)
   this.sense()
  }
  rig.read=()=>this.read()
  rig.command=(id,arg)=>{
   if(id==='gnss')this.satellite=!!arg
   else if(id==='beacons')this.ranging=!!arg
   else if(id==='outlier')this.avionics.fault()
   else if(id==='mag')this.compass=!!arg
   else plane.command(id==='pulse'?'gust':id,arg)
  }
  rig.grid={type:'probes',count:anchors.length+1,radius:.039,
   scalars:[scalar('distance','基站测距','m'),scalar('residual','基站新息','mm',1000,undefined,true),
    scalar('active','测距有效标志','',1,[0,1])].map(m=>({...m,domain:[0,anchors.length] as [number,number]})),
   glyphs:[{key:'error',label:'估计偏差 · 5 倍',unit:'m',scale:5}]}
  rig.field=()=>{
   const s=this.avionics
   const d=Float64Array.from([...s.measurements.map(q=>q>0?q:0),0])
   const r=Float64Array.from([...s.links.map(l=>l?.innovation??0),0])
   const active=Float64Array.from([...s.links.map(l=>l?1:0),0])
   return {x:Float64Array.from([...anchors.flat(),...b.p]),scalars:{distance:d,residual:r,active},vectors:{error:Float64Array.from([...anchors.flat().map(()=>0),...sub(s.current.p,b.p)])}}
  }
 }
 sense(){
  const {aircraft:u,p}=this
  this.avionics.sample(u.world.time,u.primary,
   {satellite:this.satellite,beacons:this.ranging,compass:this.compass&&!!p.mag,baro:!!p.barometer,temperature:p.temp,pressure:p.pressure*1000},this.pad.clear)
  const s=this.avionics.diagnostics(u.world.time,u.primary)
  this.peakError=Math.max(this.peakError,s.estError)
  this.peakAtt=Math.max(this.peakAtt,s.attError)
  if(!this.satellite&&!this.ranging)this.dropouts++
 }
 read():Values{
  const {aircraft:u,weather:w,avionics:satellite,eye}=this
  const nav=satellite.diagnostics(u.world.time,u.primary)
  const v=u.values()
  return {...v,...nav,...eye.diagnostics(),navError:nav.estError,measuredHeight:nav.estY,sourceSat:+this.satellite,sourceBeacon:+this.ranging,
   peakNav:this.peakError,peakAtt:this.peakAtt,rotorHeat:Math.max(...u.rotors.map(r=>r.temperature)),rho:w.rho,
   windX:u.wind,windY:w.windVelocity[1],windZ:w.windVelocity[2],humidity:this.p.rh,airTemperature:this.p.temp}
 }
}
const sensorOptions=sensingInputs.map(p=>['pixels','scanRate','columns'].includes(p.key)?{...p,initial:p.key==='scanRate'?8:p.key==='columns'?270:1}:p)
export const aerial:Experiment={
 id:'aerial',category:'传感与控制',sensors:true,stage:8,follow:true,minHz:240,hz:240,duration:12,
 name:'飞行与组合导航',description:'Q-470 · 带杆臂的惯导、卫星与基站测距。观测延迟下的闭环飞行。',
 camera:p=>({eye:[1.09,p.initial+.59,.59],look:[.025,p.initial,0],span:1.35}),
 inputs:[param('altitude','目标高度','m',1.15,.25,2.8,.01,true),param('goalX','纵向目标','m',.85,-2.8,2.8,.05,true),
  param('goalZ','横向目标','m',0,-2.7,2.7,.05,true),param('initial','起始高度','m',.85,.24,2.3,.01),
  {...param('source','初始定位来源','',2,0,3,1),choices:['卫星','基站','联合','仅惯性与辅助']},
  param('gpsLatency','卫星定位延迟','ms',135,0,500,5),
  {...param('rewind','估计时标','',1,0,1,1),choices:['到达','采样']},
  param('barometer','气压辅助','',1,0,1,1),param('mag','磁场辅助','',1,0,1,1),
  param('bias','附加偏航零偏','°/s',.18,-3,3,.01),
  ...sensorOptions,...climateInputs.filter(f=>!['film','rain'].includes(f.key)),param('rain','地面降雨强度','mm/h',0,0,180,1,true),
  param('g','重力加速度','m/s²',9.81,8,12,.01)],
 commands:[{id:'gnss',name:'屏蔽定位',arg:0},{id:'gnss',name:'恢复定位',arg:1},
  {id:'beacons',name:'关闭基站',arg:0},{id:'beacons',name:'开启基站',arg:1},
  {id:'outlier',name:'异常定位',arg:1},{id:'pulse',name:'阵风 5 m/s',arg:5}],
 channels:[...flight.channels.filter(c=>!['gates','passed','margin','targetZ','navError'].includes(c.key)),
  channel('estError','定位误差','m',4),channel('velError','速度估计差','m/s'),channel('attError','姿态估计差','°'),
  channel('activeLinks','有效基站数','个',0),channel('rmsCG','质心位置标准差合成','m',4),channel('rmsP','IMU 位置标准差合成','m'),channel('rmsAtt','姿态标准差合成','°'),
  channel('estX','估计位置 X','m'),channel('estY','估计位置 Y','m'),channel('estZ','估计位置 Z','m'),
  channel('x','位置真值 X','m'),channel('z','位置真值 Z','m'),channel('baro','气压高度','m'),
  channel('gyroBias','陀螺偏置估计','rad/s',5),channel('gyroY','机体 Y 轴角速率','rad/s',5),channel('accelY','竖向比力','m/s²'),
  channel('gnssAge','定位数据时延','s'),channel('uwbAge','测距数据时延','s'),channel('imuAge','惯性数据时延','s'),
  channel('rewinds','迟到重算','次',0),channel('ekfRejected','拒绝更新','次',0),
  ...Array.from({length:6},(_,i)=>channel('range'+i,'基站 '+(i+1)+' 测距','m')),
  channel('rho','空气密度','kg/m³',5),channel('windX','风速 X','m/s'),channel('windY','风速 Y','m/s'),channel('windZ','风速 Z','m/s'),
  ...sensorChannels],
 setup:(p,h)=>new AerialSystem(p,h).rig
}
