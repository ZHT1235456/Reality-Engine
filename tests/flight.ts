import {writeFileSync,mkdirSync} from 'node:fs'
import {experiment,errorStats,relative} from './harness.ts'
import {staticTest,advanceTest} from './propeller-data.ts'
import {staticFit,diameter} from '../src/aero/apc.ts'
import {propeller,radToRPM,effectivePolar,bemt,trainPolar,rpmForThrust} from '../src/aero/propeller.ts'
import {Lab} from '../src/experiments/lab.ts'
import {flight,takeoff} from '../src/experiments/flight.ts'
import {buildQuad} from '../src/models/quad.ts'
import {Battery,Rotor,motor920} from '../src/dynamics/power.ts'
import {Sampled} from '../src/sensors/sample.ts'
import {principal,norm,sub} from '../src/math/linear.ts'
import {csv} from '../src/experiments/io.ts'

function propReport(){
 const rho=1.225
 const observations=staticTest.map(([rpm,ct,cp])=>{
  if(staticFit.some(a=>a[0]===rpm))throw Error('Validation data overlap')
  const n=rpm/60,w=rpm/radToRPM
  const t=ct*rho*n*n*diameter**4,p=cp*rho*n**3*diameter**5
  const table=propeller(w,rho),base=bemt(w,rho),fit=bemt(w,rho,0,effectivePolar(rpm))
  return {rpm,ct,cp,t,p,tableT:table.thrust,tableP:table.power,baseT:base.thrust,baseP:base.power,fitT:fit.thrust,fitP:fit.power,residual:fit.residual,extrapolated:table.extrapolated}
 })
 const axial=advanceTest.map(([j,ct,cp])=>{
  const n=6020/60,r=propeller(n*2*Math.PI,rho,j*n*diameter)
  return {j,ct,cp,ctHat:r.ct,cpHat:r.cp}
 })
 const stats=(k:'tableT'|'baseT'|'fitT'|'tableP'|'baseP'|'fitP')=>{
  const ref=k.endsWith('T')?'t':'p'
  return {...errorStats(observations.map(o=>o[k]),observations.map(o=>o[ref])),mape:observations.reduce((sum,o)=>sum+100*relative(o[k],o[ref]),0)/observations.length}
 }
 const summary={tableT:stats('tableT'),tableP:stats('tableP'),baseT:stats('baseT'),baseP:stats('baseP'),fitT:stats('fitT'),fitP:stats('fitP'),ct:errorStats(axial.map(o=>o.ctHat),axial.map(o=>o.ct)),cp:errorStats(axial.map(o=>o.cpHat),axial.map(o=>o.cp))}
 const fmt=(n:number)=>n.toFixed(5)
 const rows=[
  '# 桨叶台架数据对照','','[UIUC Propeller Database Vol. 1](https://m-selig.ae.illinois.edu/props/volume-1/propDB-volume-1.html) 的 APC 10×4.7 SF。静态记录奇数行拟合，偶数行留出。最后的 6528 rpm 属于训练区间外的系数外推，仅用于离线对照。相同试验系列的插值检验不能代替另一批实物的外部验证。',
  '','测得量为无量纲 CT、CP。表中 N 和 W 由 ρ = 1.225 kg/m³、D = 0.254 m 统一换算，未使用试验当日环境值。详见 [来源与假设](../data/UAV_SOURCES.md)。','',
  '| rpm | 参考 N | 系数 N | 叶素基线 N | 标定叶素 N | 参考 W | 系数 W | 叶素基线 W | 标定叶素 W |','|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...observations.map(o=>'| '+o.rpm+' | '+[o.t,o.tableT,o.baseT,o.fitT,o.p,o.tableP,o.baseP,o.fitP].map(fmt).join(' | ')+' |'),
  '','| 模型 / 物理量 | MAE | RMSE | 最大绝对误差 | MAPE % |','|---|---:|---:|---:|---:|',
  ...Object.entries(summary).map(([k,o])=>'| '+k+' | '+[o.mae,o.rmse,o.max].map(fmt).join(' | ')+' | '+('mape' in o?fmt(o.mape):'—')+' |'),
  '','table、base、fit 分别为系数插值、名义极曲线、标定有效极曲线。T、P 单位分别为 N、W。CT、CP 行对应下表轴向来流。','',
  '| J | 参考 CT | 系数 CT | 参考 CP | 系数 CP |','|---:|---:|---:|---:|---:|',
  ...axial.map(o=>'| '+[o.j,o.ct,o.ctHat,o.cp,o.cpHat].map(fmt).join(' | ')+' |')
 ]
 mkdirSync('reports',{recursive:true})
 writeFileSync('reports/propeller.md',rows.join('\n')+'\n')
 return {observations,axial,summary,fit:trainPolar()}
}
export function testFlight(){
 experiment(3,'公开台架数据 · 留出静推和轴向来流',check=>{
  const data=propReport(),s=data.summary
  check('推力系数插值 MAPE',s.tableT.mape,1,'%')
  check('轴功率系数插值 MAPE',s.tableP.mape,1,'%')
  check('已标定叶素推力 MAPE',s.fitT.mape,1.5,'%')
  check('已标定叶素功率 MAPE',s.fitP.mape,1.5,'%')
  check('逐环动量方程 L1 残差',Math.max(...data.observations.map(o=>o.residual)),1e-7,'N')
  check('轴向 CT RMSE',s.ct.rmse,.0015)
  check('轴向 CP RMSE',s.cp.rmse,.001)
  return data
 })
 experiment(3,'参数装配 · 质量、质心与推力分配',check=>{
  const a=buildQuad(),b=buildQuad(.235,.025,.4),p=a.model.props,q=b.model.props
  check('质量增量误差',Math.abs(q.mass-p.mass-.4),1e-12,'kg')
  // Battery cables move with the pack and their mass properties are integrated as line segments.
  const cables=[a,b].map(d=>d.model.parts.filter(c=>c.name.includes('主电源线')).reduce((s,c)=>s+c.props.mass*c.props.center[0],0))
  check('质心一阶矩误差',Math.abs(q.center[0]*q.mass-p.center[0]*p.mass-.025*.331-(cables[1]-cables[0])),1e-12,'kg m')
  check('非正惯性特征值',principal(p.inertia).values.filter(x=>x<=0).length,0)
  const l=new Lab(flight,{shift:25}),initial=l.read()
  check('初始偏心推力分配对称性',Math.abs(initial.rpm0-initial.rpm3),.1,'rpm')
  check('偏心配平缺失',Number(initial.rpm0<=initial.rpm1),0)
  check('推力逆解误差',Math.abs(propeller(rpmForThrust(3.4,1.225)/radToRPM,1.225).thrust-3.4),.00001,'N')
  return {parts:a.model.parts.length,mass:p.mass,center:p.center,inertia:p.inertia,polarInertia:a.rotors.map(r=>r.inertia)}
 })
 experiment(3,'电机功率与电池电量平衡',check=>{
  const motor=new Rotor(buildQuad().rotors[0].inertia)
  const battery=new Battery(),h=1/960,initial=battery.soc
  let maxA=0,ah=0,shaftBalance=0,heat=0,copperMechanical=0
  for(let i=0;i<4800;i++){
   const om=motor.omega,V=battery.voltage
   const r=motor.step(4650,h,V,1.225,0,Infinity,25)
   maxA=Math.max(maxA,motor.current)
   shaftBalance=Math.max(shaftBalance,Math.abs(motor.inertia*r.rotorAcceleration-r.shaft+r.torque))
   copperMechanical=Math.max(copperMechanical,Math.abs(r.busCurrent*V*.97-r.loss-r.shaft*om))
   ah+=r.busCurrent*h/3600;heat+=r.busCurrent**2*battery.spec.resistance*h
   battery.step(r.busCurrent,h)
  }
  check('超过相电流上限',Math.max(0,maxA-motor920.imax),0,'A')
  check('转子角动量方程残差',shaftBalance,1e-12,'N m')
  check('相侧功率残差',copperMechanical,1e-10,'W')
  check('库仑计量残差',Math.abs((initial-battery.soc)*battery.spec.capacityAh-ah),1e-11,'Ah')
  check('电池热量残差',Math.abs(heat-battery.heat),1e-10,'J')
  check('稳态转速误差',Math.abs(motor.omega*radToRPM-4650),.01,'rpm')
  return {maxA,ah,heat,voltage:battery.voltage,motorTemperature:motor.temperature}
 })
 experiment(3,'采样延时、量化、丢帧和可复现噪声',check=>{
  const s=new Sampled(10,1,{delay:.05,resolution:.1,bias:.01})
  check('提前返回样本',Number(!!s.sample(0,[.657])),0)
  check('量化后误差',Math.abs(s.sample(.05,[1.8])!.value[0]-.7),1e-14)
  const samples=[0,1].map(()=>new Sampled(60,1234,{sigma:.01,randomWalk:.001,dropout:.1}))
  let d=0
  for(let i=0;i<2400;i++){
   const [a,b]=samples.map(x=>x.sample(i/240,[1,2])?.value[0]??0);d=Math.max(d,Math.abs(a-b))
  }
  check('相同种子逐样本误差',d,0)
  check('丢帧率偏差',Math.abs(samples[0].dropped/600-.1),.04)
  const l=new Lab(flight),frames=[l.frame()]
  for(let i=0;i<20;i++){l.step();frames.push(l.frame())}
  check('CSV 缺失延迟测量通道',Number(!csv(frames).split('\n')[0].includes('nav_p0')),0)
  return {dropped:samples[0].dropped}
 })
 experiment(3,'60 秒悬停 · 传感闭环与电池耗能',check=>{
  const l=new Lab(flight)
  let peak=0,tilt=0,power=0,drift=0
  for(let i=0;i<60*480;i++){
   l.step()
   const v=l.read()
   peak=Math.max(peak,v.error);tilt=Math.max(tilt,v.tilt);power+=v.power*l.dt
   if(i>=50*480)drift=Math.max(drift,v.error)
  }
  const v=l.read()
  check('最大三维位置偏差',peak,.01,'m')
  check('末十秒位置偏差',drift,.0002,'m')
  check('最大倾角',tilt,.02,'°')
  check('竖直稳态力残差',Math.abs(v.mass*9.81-v.lift),.002,'N')
  check('电量未下降',Number(v.soc>=85),0)
  return {duration:l.w.time,averagePower:power/60,soc:v.soc,voltage:v.voltage,temperature:v.temperature,meanRPM:v.rpm}
 })
 experiment(3,'姿态恢复、悬停阵风与水平位置指令',check=>{
  const l=new Lab(flight,{tilt:25,noise:1,payload:.25,shift:-15})
  let peak=0,maxA=0,recover=0,displaced=0
  const start=l.rig.primary.p
  for(let i=0;i<16*480;i++){
   if(i===4*480)l.act('gust',6)
   if(i===9*480)l.act('goalX',1)
   l.step();const v=l.read()
   peak=Math.max(peak,v.tilt);maxA=Math.max(maxA,...[0,1,2,3].map(j=>v['current'+j]))
   if(i===3*480)check('倾斜恢复',v.tilt,2,'°')
   if(i>4*480&&i<9*480)displaced=Math.max(displaced,norm(sub(l.rig.primary.p,start)))
   if(i===9*480-1)recover=v.error
  }
  const v=l.read()
  check('阵风后位置偏差',recover,.09,'m')
  check('未产生扰动响应',Number(displaced<.04),0)
  check('目标点最终偏差',v.error,.06,'m')
  check('电流超限',Math.max(0,maxA-motor920.imax),0,'A')
  return {initialTilt:25,maxA,peak,recover,displaced,maxTargetErrorAtEnd:v.error,navError:v.navError}
 })
 experiment(3,'贴地冷启动、着陆、再起飞及断电',check=>{
  const l=new Lab(takeoff)
  let maxHeight=0,minGround=0,landingTime=-1,lastContact=-1,powerOffHeight=0
  for(let i=0;i<13*480;i++){
   if(i===4*480)l.act('land',1)
   if(i===8*480)l.act('takeoff',1)
   if(i===11*480)l.act('stop',1)
   l.step();const v=l.read()
   maxHeight=Math.max(maxHeight,v.y);minGround=Math.min(minGround,v.support)
   if(i>4*480&&i<8*480&&landingTime<0&&v.impulse>0)landingTime=l.w.time
   if(i>11*480&&l.w.events.some(e=>e.impact))lastContact=l.w.time
   if(i===7*480)check('落地静止速率',v.speed,.001,'m/s')
   if(i===10*480)check('再起飞高度误差',Math.abs(v.altError),.06,'m')
   if(i===11*480)powerOffHeight=v.y
  }
  check('起飞高度超调',Math.abs(maxHeight-.6),.06,'m')
  check('着陆接触缺失',Number(landingTime<4),0)
  check('切断动力后接触缺失',Number(lastContact<11),0)
  check('最大脚垫穿透',-minGround,.0005,'m')
  return {maxHeight,landingTime,lastContact,powerOffHeight}
 })
 experiment(3,'单电机故障与相同输入重演',check=>{
  const l=new Lab(flight,{noise:1})
  let contact=-1,tilt=0
  for(let i=0;i<3*480;i++){
   if(i===480)l.act('fail',0)
   l.step();const v=l.read();tilt=Math.max(tilt,v.tilt)
   if(contact<0&&v.impulse>0)contact=l.w.time
  }
  const r=Lab.restore(flight,l.recipe())
  check('发生故障后电流残留',l.read().current0,0,'A')
  check('失稳触地缺失',Number(contact<=1||tilt<45),0)
  check('逐字段重演不一致',Number(JSON.stringify(l.frame())!==JSON.stringify(r.frame())),0)
  return {contact,tilt}
 })
}
