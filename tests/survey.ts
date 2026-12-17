import {experiment} from './harness.ts'
import {trial} from '../reference/survey.ts'
import {Lab,type Frame} from '../src/experiments/lab.ts'
import {survey} from '../src/experiments/survey.ts'
import {json,jsonParts} from '../src/experiments/io.ts'
import {lastSensors,rgbPPM,depthPGM,sweepPLY} from '../src/sensors/export.ts'
import {lidarPoint,sampleTime} from '../src/sensors/lidar.ts'
import {matchStereo} from '../src/sensors/stereo.ts'

export function testSurvey(){
 experiment(8,'感知存档 · 稀疏采样、二进制、回读与带指令重演',check=>{
  const l=new Lab(survey,{pixels:0,noise:1.2,scanRate:9,latency:37,columns:180,seed:654})
  const c=l.rig.sensors!.config,frames:Frame[]=[l.frame()]
  for(let tick=1;tick<=52;tick++){
   l.step()
   if(tick===19)l.act('wind',3.75)
   if(tick===31)l.act('gnss',0)
   frames.push(l.frame())
  }
  const m=lastSensors(frames),s=m.sweep!,a=m.image!,k=c.camera.intrinsics
  const ppm=rgbPPM(k,a).trim().split('\n').slice(4).join(' ').split(' ').map(Number)
  const pgm=depthPGM(k,a).trim().split('\n').slice(4).join(' ').split(' ').map(Number)
  check('RGB P3 数组差',Math.abs(ppm.length-a.rgb.length)+ppm.filter((x,i)=>x!==a.rgb[i]).length,0)
  check('PGM 深度取整',Math.max(...pgm.map((x,i)=>Math.abs(x*.001-a.depth[i]))),.000501,'m')
  const lines=sweepPLY(c.laser,s).trim().split('\n')
  const vertices=lines.slice(lines.indexOf('end_header')+1)
  let residual=0
  for(const line of vertices){
   const row=line.split(' ').map(Number)
   if(row.length!==10)throw Error('Malformed PLY vertex')
   const i=row[7]*c.laser.angles.length+row[8],p=lidarPoint(s,c.laser,i)
   if(!p||s.objects[i]!==row[9])throw Error('Missing laser echo')
   residual=Math.max(residual,...p.map((x,j)=>Math.abs(row[j]-x)),Math.abs(sampleTime(s,c.laser,i)-row[6]))
  }
  check('PLY 有效顶点数差',Math.abs(vertices.length-l.read().laserHits),0)
  check('PLY 坐标与时标差',residual,1e-13)
  const restored:Frame[]=[]
  Lab.restore(survey,l.recipe(),f=>restored.push(f))
  const text=json(l.recipe(),frames,l.rig.grid,c)
  check('同一 Node 进程历史字节差异',Number(text!==json(l.recipe(),restored,l.rig.grid,c)),0)
  const keep=frames.filter((_,i)=>i%6===0),deltas=frames.filter((f,i)=>i%6!==0&&f.sensors).map(({tick,time,sensors})=>({tick,time,sensors}))
  const obj=JSON.parse(Array.from(jsonParts(l.recipe(),keep,l.rig.grid,c,deltas)).join(''))
  const packets=[...obj.frames,...obj.sensorArrivals].filter(f=>f.sensors)
  check('抽帧传感器丢包',Math.abs(packets.length-frames.filter(f=>f.sensors).length),0)
  let errors=0
  for(const f of packets){
   const original=frames[f.tick].sensors!
   for(const [kind,v] of Object.entries(original))if(v)for(const [key,data] of Object.entries(v)){
    if(!ArrayBuffer.isView(data))continue
    const raw=f.sensors[kind][key]
    const bytes=Buffer.from(raw.base64,'base64')
    if(!bytes.equals(Buffer.from(data.buffer,data.byteOffset,data.byteLength))||raw.dtype!==data.constructor.name)errors++
   }
  }
  check('回读类型与字节不匹配',errors,0)
  return {ticks:frames.length-1,packets:packets.length,vertices:vertices.length}
 })
 experiment(8,'前端分离 · 弱纹理误测、可用范围与重复计算',check=>{
  const l=new Lab(survey,{optics:1,pixels:1,latency:0})
  const c=l.rig.sensors!.config.camera,k=c.intrinsics
  const a=lastSensors([l.frame()]).image!
  const raw=matchStereo(a.rgb,a.right!,k.width,k.height,{...c.matcher!,minContrast:0})
  const pruned=matchStereo(a.rgb,a.right!,k.width,k.height,c.matcher!)
  const count=(d:Float32Array)=>d.reduce((n,x,i)=>n+Number(!a.truth[i]&&x!==0),0)
  const unfiltered=count(raw.disparity),filtered=count(pruned.disparity)
  check('分离重算差',Number(!pruned.disparity.every((d,i)=>d===a.disparity![i])),0)
  check('空背景误报比例相对原始',filtered/unfiltered,.16)
  check('几何命中区损失',100-l.read().depthCoverage,29,'%')
  check('匹配置信度与有效测距不符',Number(!pruned.confidence.every((x,i)=>!a.depth[i]||x===a.confidence[i])),0)
  return {unfiltered,filtered,valid:l.read().depthCoverage}
 })
 experiment(8,'R-620 · 原始激光与异步导航闭环停车',check=>{
  const t=trial({label:'基准',seconds:7,params:{pixels:0}})
  const {driving:v,nav:n}=t
  check('停车标志缺失',1-v.parked,0)
  check('末速',Math.abs(v.finalSpeed),.01,'m/s')
  check('间距偏差',Math.abs(v.miss),.055,'m')
  check('墙面冲量',v.wallImpulse,0,'N·s')
  check('定位 RMSE',n.estimate.rmse,.06,'m')
  check('最大接收步偏差',t.arrival.max,0)
  check('超前抵达',t.bad,0)
  check('激光量程 RMSE',t.laser.rmse,.009,'m')
  check('测距圈数差',Math.abs(69-t.laser.scans),0)
  return t
 })
 experiment(8,'R-620 · 相同种子异步重算与到达时刻融合对照',check=>{
  const run=(rewind:number)=>trial({label:'时标',seconds:2.5,params:{pixels:0,rewind,seed:863,gpsLatency:225}})
  const on=run(1),off=run(0)
  check('重算后定位 RMSE / 对照',on.nav.estimate.rmse/off.nav.estimate.rmse,.45)
  check('重算后定位 RMSE',on.nav.estimate.rmse,.095,'m')
  check('控制组误触重算',off.nav.rewinds,0)
  return {on:on.nav,off:off.nav}
 })
 experiment(8,'R-620 · 雨膜、侧风、断开测距与电驱热源',check=>{
  const r=trial({label:'断开',seconds:3.5,params:{film:1.4,rain:70,wind:4,gust:1,pixels:0},actions:[{tick:117,id:'ranging',arg:0}]})
  check('水量账误差',r.climate.imbalance,1e-10,'mm')
  check('断开反馈后末速',Math.abs(r.driving.finalSpeed),.01,'m/s')
  check('诊断未超时',Number(r.nav.stale<1),0)
  check('附着未衰减',Number(r.climate.grip>.57),0)
  check('电驱损耗未产热',Number(!(r.climate.maxTemp>20&&r.driving.drivetrainLoss>0)),0)
  check('碰撞',r.driving.wallImpulse,0,'N·s')
  return r
 })
 experiment(8,'R-620 · 浓雾弱反射与测距限速对照',check=>{
  const run=(caution:number)=>trial({label:'低可见度',seconds:3.4,params:{visibility:2.1,initial:3,reflectivity:.03,target:4,pixels:0,caution}})
  const on=run(1),off=run(0)
  check('启用限速碰壁',on.driving.wallImpulse,0,'N·s')
  check('限速最小间隔不足',Math.max(0,2-on.driving.minGap),0,'m')
  check('不限速时未观测到碰撞和压溃',Number(!(off.driving.wallImpulse>0&&off.driving.crush>0)),0)
  return {on:on.driving,off:off.driving}
 })
}
