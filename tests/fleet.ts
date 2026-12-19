import {experiment} from './harness.ts'
import {fleet} from '../src/experiments/fleet.ts'
import {conditions,conditionIndex} from '../src/experiments/conditions.ts'
import {Lab,type Frame} from '../src/experiments/lab.ts'
import {SimulationStream} from '../src/experiments/stream.ts'
import {json} from '../src/experiments/io.ts'
import {ReefGrid} from '../src/hydro/reef.ts'
import {ReefWater,surfInterval as dt,dropStride} from '../src/hydro/coast.ts'
import {islands} from '../src/missions/passage.ts'
import {calm,Incident,still} from '../src/hydro/sea.ts'
import {FleetField,both,sourceDt,jetPath} from '../src/hydro/fleet-field.ts'
import {restoreFleet,tracePosition} from '../src/hydro/fleet-record.ts'
import {coastVtk,fleetVtk} from '../src/hydro/fleet-io.ts'
import {fieldCamera} from '../src/view/field-camera.ts'
import {isDeepStrictEqual} from 'node:util'

export function testFleetCoupling(){
 experiment(7,'艇间传播 · 释放时序、同艇屏蔽与冲量方向',check=>{
  const field=new FleetField()
  const t=1.2,U=1.35,T=7,src=new Float32Array([1,0,0,1,0,U,T,0,.16,.16,U,U,12,0,0,0,0])
  const {shift}=jetPath(T,U,t-1)
  field.rebuild([src],.95)
  check('读取未来时刻的源',field.count,0)
  field.rebuild([src],t)
  const own=field.sample(-shift,0,0,both,.16),other=field.sample(-shift,0,1,both,.16)
  check('自身直接尾流不为零',Math.hypot(...Object.values(own)),0)
  check('下游射流方向错误',+(other.jetX>=-.01||other.jetZ!==0),0)
  check('关闭耦合仍有负载',Math.hypot(...Object.values(field.sample(-shift,0,1,0,.16))),0)
  field.rebuild([src],6.2)
  check('过期源残留',field.count,0)
  return {shift,other,sourceImpulse:T*sourceDt}
 })
 experiment(7,'近岸干湿界面 · 静水平衡、飞溅回落与体积守恒',check=>{
  const w=new ReefWater(new ReefGrid(0,islands(1)[0])),s=w.tile
  const quiet=new Incident(calm,still)
  for(let i=0;i<30;i++)w.advance(dt,(i+.5)*dt,quiet)
  check('静水速度',s.maxSpeed,1e-12,'m/s')
  check('静水释放体积',s.released,0,'m³')
  const waves=new Incident({...calm,depth:6},{height:.14,period:2.6,direction:.83})
  let error=0,cfl=0,peak=0,saturation=0
  for(let i=0;i<120;i++){
   w.advance(dt,(i+.5)*dt,waves)
   error=Math.max(error,Math.abs(s.volume+s.airborne-s.influx-w.initial))
   cfl=Math.max(cfl,s.cfl);peak=Math.max(peak,s.drops);saturation+=s.saturated
  }
  check('水体加空中体积残差',error,1e-8,'m³')
  check('最大 CFL',cfl,.290001)
  check('缺少离水或回落',+(peak<=0||s.returned<=0||!s.launchEnergy),0)
  check('飞溅动力与表面能超过耗散预算',Math.max(0,s.launchEnergy-.045*s.work),1e-10,'J')
  check('水滴池饱和',saturation,0)
  const frame=w.snapshot(5)
  check('粒子快照遗漏',Math.abs(frame.drops.length-s.drops*dropStride),0)
  return {peak,release:s.released,returned:s.returned,airborne:s.airborne,work:s.work}
 })
 experiment(7,'静水跟航 · 后艇在实际控制下的纵摇与航速反应',check=>{
  const a=new Lab(fleet,{chart:0,shortSea:0,wave:0,interaction:3})
  const b=new Lab(fleet,{chart:0,shortSea:0,wave:0,interaction:0})
  let speed=0,pitch=0,signal=0,baseline=0
  for(let i=0;i<130;i++){
   a.step();b.step()
   const u=a.read(),v=b.read()
   speed=Math.max(speed,Math.abs(u.speed-v.speed))
   pitch=Math.max(pitch,Math.abs(u.shipPitch-v.shipPitch))
   signal=Math.max(signal,u.wakeForce);baseline=Math.max(baseline,v.wakeForce)
  }
  check('关闭反馈的艇间力',baseline,1e-10,'N')
  check('开启反馈后缺少航速、纵摇或附加载荷响应',+(speed<.001||pitch<.01||signal<.01),0)
  return {speed,pitch,signal,baseline}
 })
}
export function testFleetRecord(){
 experiment(9,'海空编队 · 跨批共享、定点回读、相机与科学数据导出',check=>{
  for(const [i,[,params]] of conditions.fleet.entries()){
   check('工况索引 '+i,Math.abs(conditionIndex(fleet,new Lab(fleet,params).p)-i),0)
  }
  const l=new Lab(fleet,{},60),stream=new SimulationStream(),frames:Frame[]=[]
  const capture=(r:ReturnType<SimulationStream['execute']>)=>{
   const batch=structuredClone(r!.result,{transfer:r!.transfer})
   for(const f of batch.frames){restoreFleet(frames.at(-1),f);frames.push(f)}
  }
  capture(stream.execute({op:'init',epoch:1,recipe:l.recipe()}))
  for(const n of [5,1,3]){
   capture(stream.execute({op:'advance',epoch:1,n}))
   for(let i=0;i<n;i++)l.step()
  }
  const tail=frames.at(-1)!,frame=l.frame()
  check('重放与原始帧差异',+!isDeepStrictEqual(frame,tail),0)
  check('跟踪点不一致',+!isDeepStrictEqual(tracePosition(tail,'ship'),frame.bodies.ship.p),0)
  check('重复源未共享',+(tail.stern!==frames[6].stern||tail.surf!==frames[8].surf),0)
  const exported=JSON.parse(json(l.recipe(),frames))
  check('JSON 重复或遗漏推进区间',Math.abs(exported.frames.reduce((n:number,r:Frame)=>n+r.stern!.length,0)-1),0)
  check('JSON 岸区未复用',+(exported.frames[9].surf!==undefined),0)
  const shore=[...coastVtk(tail,1)].join(''),field=[...fleetVtk(tail,1)].join('')
  const valid=shore.includes('POLYGONS ')&&field.includes('VECTORS jet_m_s')&&!/NaN|Infinity/.test(shore+field)
  check('VTK 非有限值或格式错误',+!valid,0)
  for(const mode of ['escort','surf'] as const){
   const lens=fieldCamera(l,tail,mode)
   check(mode+' 相机异常',+![...lens.eye,...lens.look,lens.fov].every(Number.isFinite),0)
  }
  check('视图或导出修改历史',+!isDeepStrictEqual(frame,tail),0)
  return {frames:frames.length,field:field.length,shore:shore.length}
 })
}
