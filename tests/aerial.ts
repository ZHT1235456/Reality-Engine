import {experiment} from './harness.ts'
import {Lab,parameters,type Values} from '../src/experiments/lab.ts'
import {aerial,AerialSystem} from '../src/experiments/aerial.ts'
import {buildQuad,mappingMount} from '../src/models/quad.ts'
import {localReadings,imuToCenter,barometricPressure,barometricHeight,leverCovariance} from '../src/sensors/airborne.ts'
import {type V,rotate,identity,expQ,norm,sub,add,principal,zero} from '../src/math/linear.ts'
import {validField} from '../src/experiments/fields.ts'
import {estimateInitial,injectImu} from '../src/sensors/inertial.ts'

const low={pixels:0,columns:180,scanRate:4}
const run=(overrides:Values={},seconds=6,actions:[number,string,number][]=[],rate=240)=>{
 const lab=new Lab(aerial,{...low,...overrides},rate)
 let pos=0,att=0,vel=0,n=0,minY=Infinity,peakTilt=0,peakError=0,minP=Infinity,maxTracking=0
 for(let i=0;i<=rate*seconds;i++){
  for(const [t,id,value] of actions)if(i===Math.round(t*rate))lab.act(id,value)
  const v=lab.read()
  if(i>=rate){pos+=v.estError**2;att+=v.attError**2;vel+=v.velError**2;n++}
  if(i>=4*rate)maxTracking=Math.max(maxTracking,v.error)
  if(i%8===0)minP=Math.min(minP,...principal([v.C00,v.C01,v.C02,v.C10,v.C11,v.C12,v.C20,v.C21,v.C22]).values)
  peakError=Math.max(peakError,v.estError);minY=Math.min(minY,v.y);peakTilt=Math.max(peakTilt,v.tilt)
  if(i<rate*seconds)lab.step()
 }
 const b=lab.read()
 return {pos:Math.sqrt(pos/n),att:Math.sqrt(att/n),vel:Math.sqrt(vel/n),minP,minY,peakTilt,maxTracking,
  tracking:b.error,final:b.estError,peakError,impulse:b.impulse,rejects:b.ekfRejected,fixes:b.fixes,ranges:b.ranges,links:b.activeLinks}
}
export function testAerial(){
 experiment(8,'偏置安装的 IMU · 切向 / 向心、气压反演与位置协方差传输',check=>{
  const raw=localReadings({a:[.1,0,0],w:[0,0,4],alpha:[0,0,3],q:identity()},[0,-9.8,0],[.2,0,0])
  check('比力分量',norm(sub(raw.accel,[-3.1,10.4,0])),1e-12,'m/s²')
  const cg=imuToCenter({p:[1.2,1,1],v:[0,.8,0],q:identity()},raw.gyro,[.2,0,0])
  check('反演速度',norm(cg.v),1e-12,'m/s')
  check('反演位置',norm(sub(cg.p,[1,1,1])),1e-12,'m')
  let inversion=0
  for(const T of [288.15,300.15])for(const y of [-2,0,1.8,200])for(const p of [60100,101325,109900])inversion=Math.max(inversion,Math.abs(y-barometricHeight(p,barometricPressure(p,y,9.8,T),9.8,T)))
  check('等温公式往返',inversion,5e-11,'m')
  const x=estimateInitial({p:[2,3,4],q:expQ([1,-.3,.6]),v:zero(),ba:zero(),bg:zero()},1,[.021,.4,.063,.04,.02])
  x.P[7]=x.P[105]=.00031
  const arm:V=[.012,.055,.026],C=leverCovariance(x,arm)
  const eps=1e-5,move=(k:number,f:number)=>{
   const z=injectImu(x,Float64Array.from({length:15},(_,j)=>k===j?f:0))
   return add(z.p,rotate(z.q,arm))
  }
  const jac=Array.from({length:15},(_,i)=>sub(move(i,eps),move(i,-eps)).map(v=>v/(2*eps)))
  let err=0
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
   let q=0
   for(let a=0;a<15;a++)for(let b=0;b<15;b++)q+=jac[a][i]*x.P[a*15+b]*jac[b][j]
   err=Math.max(err,Math.abs(C[i*3+j]-q))
  }
  check('中心差分协方差',err,2e-12,'m²')
 })
 experiment(8,'Q-470 扫描套件 · 结构质量、天线视线、时标新息与信号过期',check=>{
  const sys=new AerialSystem(parameters(aerial,{...low,noise:0,bias:0}),1/240)
  const {aircraft:f,rig,pad,avionics:av}=sys,b=f.primary
  const plain=buildQuad(),kit=f.design.model
  const added=kit.parts.filter(c=>c.group==='扫描与定位套件').reduce((a,c)=>a+c.props.mass,0)
  check('附加部件质量差',Math.abs(b.mass-plain.model.props.mass-added),1e-12,'kg')
  check('套件进入刚体惯量',Number(!(added>.1&&b.inertia[0]>plain.model.props.inertia[0])),0)
  const arm=sub(mappingMount.tag,kit.props.center),point=b.world(arm),d=pad.anchors.map(a=>norm(sub(point,a)))
  check('六站无遮挡',pad.anchors.filter(a=>!pad.clear(point,a)).length,0)
  const x=pad.anchors[0],outside=add(x,[x[0],0,x[2]])
  check('遮挡背面',Number(pad.clear(outside,x)),0)
  const advance=(steps:number)=>{for(let k=0;k<steps;k++){rig.before!(1/240);f.world.step(1/240);rig.after!(1/240)}}
  advance(5)
  check('不得提前送达',sys.read().ranges,0)
  advance(1)
  const obs=sys.read()
  check('初次全站送达',Math.abs(obs.activeLinks-6),0)
  check('对齐采样位置',Math.max(...d.map((m,i)=>Math.abs(m-av.measurements[i]))),1e-12,'m')
  check('同一时刻的新息',Math.max(...av.links.map(m=>Math.abs(m!.innovation))),1e-11,'m')
  check('测距送达时刻',Math.abs(obs.uwbAge-.025),1e-12,'s')
  const field=rig.field!()
  validField(rig.grid!,field)
  for(const s of av.ranges)s.spec.dropout=1
  advance(33)
  check('丢帧后清除过期链接',sys.read().activeLinks,0)
  check('失效字段掩码',Math.max(...rig.field!().scalars.active),0)
  return {mass:b.mass,added,parts:kit.parts.length,distances:d}
 })
 experiment(8,'组合导航闭环 · 惯性与基站控制目标位置，真值仅用于评分',check=>{
  const nominal=run(),beacon=run({source:1}),ideal=run({noise:0,bias:0})
  for(const [k,r] of Object.entries({nominal,beacon,ideal})){
   check(k+' 位置估计 RMSE',r.pos,.022,'m')
   check(k+' 姿态 RMSE',r.att,1.2,'°')
   check(k+' 速度 RMSE',r.vel,.048,'m/s')
   check(k+' 末端偏差',r.tracking,.05,'m')
   check(k+' 质心协方差正定',Number(r.minP<=0),0)
   check(k+' 碰撞冲量',r.impulse,0,'N·s')
  }
  check('无卫星条件',beacon.fixes,0)
  check('理想仪表误差',ideal.pos,.001,'m')
  return {nominal,beacon,ideal}
 })
 experiment(8,'延迟 300 ms 与异常卫星定位 · 闭环受时标影响',check=>{
  const p={source:0,gpsLatency:300},rewind=run(p,8),latest=run({...p,rewind:0},8),fault=run({source:0},4,[[1,'outlier',1]])
  check('回溯 RMSE',rewind.pos,.065,'m')
  check('回溯与到达时刻比较',rewind.pos/latest.pos,.25)
  check('无基站条件',latest.ranges+rewind.ranges,0)
  check('门控异常定位',Math.abs(fault.rejects-1),0)
  check('单个异常后的误差',fault.final,.09,'m')
  return {rewind,latest,fault}
 })
 experiment(8,'外部定位中断后重获 · 传感回放、阵风脉冲与横移',check=>{
  const recovered=run({source:1},6,[[1,'beacons',0],[4,'beacons',1]])
  check('恢复后误差占峰值',recovered.final/recovered.peakError,.2)
  check('中断造成漂移',Number(recovered.peakError<.08),0)
  check('再次可用基站',Math.abs(recovered.links-6),0)
  const l=new Lab(aerial,{...low,goalZ:.45,wind:0,gust:0})
  l.act('pulse',5)
  for(let j=0;j<385;j++){
   l.step()
   if(j===48)check('脉冲峰值',Math.abs(l.read().windX-5),1e-10,'m/s')
  }
  const f=l.frame(),g=Lab.restore(aerial,l.recipe()).frame()
  check('阵风停止',Math.abs(f.values.windX)+l.p.gust,1e-10,'m/s')
  check('移向目标',Number(f.values.z<.25),0)
  check('测距成像均有读数',Number(f.values.depthCoverage<10||f.values.laserHits<30),0)
  check('回放差异',Math.max(...Object.keys(f.values).map(k=>Math.abs(f.values[k]-g.values[k]))),1e-13)
  return {recovered}
 })
}
