import {experiment} from './harness.ts'
import {thermal,endurance} from '../src/experiments/energy.ts'
import {json,vtk} from '../src/experiments/io.ts'
import {Lab,type Values} from '../src/experiments/lab.ts'
import {gridVtk,validField} from '../src/experiments/fields.ts'
import {ThermalPack} from '../src/thermal/pack.ts'
import {cellVoltage,dcResistance,newCell,series,stored,rcFarads,resistance,type Load} from '../src/dynamics/series.ts'
import {inputPower,type Drive} from '../src/dynamics/power.ts'
import {Random} from '../src/sensors/sample.ts'
export function testEnergy(){
 experiment(8,'极化支路与化学功 · 直接时间积分',check=>{
  let q=0,work=0,meter=0,off=0,diff=0
  const currents=[-5.7,0,9,27.1]
  const c=newCell(.77,.82,1.25,.0015,11);c.vp=.056
  for(const i of currents)for(const h of [1/1920,.2,1,4]){
   const a=series([c],h,{type:'current',request:i}),s=a.steps[0],n=8192
   const r=resistance(c),p=r/4,vo=i*p
   let heat=0,out=0
   for(let j=0;j<n;j++){
    const t=h*(j+.5)/n,vp=vo+(c.vp-vo)*Math.exp(-t/(rcFarads*p))
    heat+=vp**2/p*h/n
    out+=i*(cellVoltage(c.soc-i*t/c.capacity)-vp-i*(.75*r+c.tab))*h/n
   }
   q=Math.max(q,Math.abs(heat-s.polarization))
   work=Math.max(work,Math.abs(out-s.work))
   diff=Math.max(diff,Math.abs(stored(c)-stored({...c,soc:s.soc,vp:s.vp})-out-heat-s.ohmic-s.tab))
   meter=Math.max(meter,Math.abs(a.power-i*s.voltage))
   if(!i)off=Math.max(off,Math.abs(.5*rcFarads*(c.vp*c.vp-s.vp*s.vp)-s.polarization))
  }
  check('极化耗散',q,1e-7,'J');check('端口电功',work,1e-7,'J')
  check('直接积分能量闭合',diff,2e-7,'J');check('断载 RC 放热',off,1e-12,'J')
  check('电表一致性',meter,1e-11,'W');check('零电量开路电压',Math.abs(cellVoltage(0)-3.4),1e-14,'V')
  check('满电开路电压',Math.abs(cellVoltage(1)-4.2),1e-14,'V')
  return {dcResistance,rcFarads,currents,q,work,meter,diff}
 })
 experiment(8,'变功率与电调分配 · 限流、单片电压及端口功率',check=>{
  let error=0,overshoot=0,soc=0,limited=0,esc=0,disconnected=0
  const rng=new Random(17455),u=()=>rng.uniform()
  for(let k=0;k<1200;k++){
   const states=Array.from({length:4},()=>newCell(u(),.36+.64*u(),.7+u()*12,.0002+u()*.032,60*u()-10))
   if(k%60===0)states[1].soc=0
   const drives:Drive[]=states.map(()=>({emf:16*u(),request:u()*29,resistance:.05+.15*u(),thermal:u()}))
   const load:Load=k%3===0?{type:'esc',drives,hotel:4.5}:k%3===1?{type:'power',request:-100+920*u()}:{type:'current',request:-10+78*u()}
   const h=.001+.999*u(),a=series(states,h,load)
   if(a.limited)limited++
   if(load.type==='esc'){
    const actual=a.auxiliary+drives.reduce((s,d)=>s+inputPower(d,a.voltage,a.gain),0)
    error=Math.max(error,Math.abs(a.power-actual))
    if(a.gain<.999)esc++
    if(a.auxiliary<4.5)disconnected++
   }else if(!a.limited)error=Math.max(error,Math.abs(load.request-(load.type==='power'?a.power:a.current)))
   for(let j=0;j<4;j++){
    const s=a.steps[j]
    overshoot=Math.max(overshoot,3.25-s.end,s.end-4.2,s.soc-1,-s.soc,-s.polarization)
    soc=Math.max(soc,Math.abs(states[j].capacity*(states[j].soc-s.soc)-h*a.current))
   }
  }
  check('负载与供电残差',error,1e-8,'W 或 A');check('片压与电量边界越限',overshoot,1e-10)
  check('串联电荷偏差',soc,1e-9,'C');check('限功率工况覆盖',Number(esc<60||!disconnected||limited<200),0)
  return {cases:1200,error,soc,overshoot,esc,disconnected,limited}
 })
 experiment(8,'变步长多速率热账本 · 静置恢复与故障拒绝',check=>{
  const pack=new ThermalPack({soc:.4,tab:.015,resistance:2,thermalPeriod:.47})
  let balance=0,minimum=Infinity
  for(let k=0;k<1800;k++){
   const prev=pack.heat
   pack.advance([.015,.032,.011,.004][k%4],{type:'current',request:k<800?18:k<1200?-5:0})
   minimum=Math.min(minimum,pack.heat-prev)
   balance=Math.max(balance,Math.abs(pack.residual))
  }
  pack.flush()
  const saved=JSON.stringify(pack.values())
  let rejected=0
  for(const bad of [NaN,Infinity]){
   try{pack.advance(.03,{type:'power',request:bad})}catch{rejected++}
  }
  check('热场与化学能残差',balance,2e-7,'J');check('非负热耗散',Math.max(0,-minimum),1e-14,'J')
  check('全部热源已入网',Math.abs(pack.unprocessed),1e-8,'J');check('温度场时刻',Math.abs(pack.grid.time-pack.time),1e-9,'s')
  check('拒绝无效请求且未提交',Number(rejected!==2||JSON.stringify(pack.values())!==saved),0)
  return {balance,minimum,end:pack.values()}
 })
 experiment(8,'局部电热反馈 · 极耳热点、热保护滞回与充电上界',check=>{
  const failed=new ThermalPack({tab:.016}),normal=new ThermalPack(),hot=new ThermalPack({initial:64,cooling:42}),charger=new ThermalPack({soc:.8})
  let peak=0,activated=0,reset=0,power=0,excess=0
  for(let j=0;j<540;j++){
   const load:Load={type:'current',request:28}
   failed.advance(1,load);normal.advance(1,load);hot.advance(1,load);charger.advance(1,{type:'current',request:-6})
   if(j===71){
    const x=failed.values()
    check('局部热点位置',Number(x.peakCell!==2||x.peakX> -50||Math.abs(x.peakZ)<3),0)
    check('局部异常发热可分辨',Number(failed.peak-normal.peak<10),0)
   }
   peak=Math.max(peak,failed.peak)
   if(hot.tripped){activated++;power=Math.max(power,hot.power)}
   else if(!reset)reset=hot.time
   excess=Math.max(excess,...charger.endV.map(v=>v-4.2))
  }
  check('限流持续时间非零',Number(failed.limitTime<10),0);check('热保护断电',power,0,'W')
  check('冷却后自动恢复',Number(activated===0||!reset||hot.power<=0),0)
  check('充电终压超限',excess,1e-10,'V');check('充电电量',Math.abs(charger.soc-1),.004)
  return {peak,activated,reset,charged:charger.soc,work:charger.work,delivered:failed.work}
 })
 experiment(8,'热场记录 · 单元顺序、三维导出和指令重放',check=>{
  const l=new Lab(thermal,{resolution:1},2),g=l.rig.grid!
  for(let j=0;j<45;j++){
   if(j===7)l.act('tab',14)
   if(j===20)l.act('cutoff',1)
   if(j===28)l.act('cutoff',0)
   if(j===40)l.act('amps',-4)
   l.step()
  }
  const f=l.frame().field!,restored=Lab.restore(thermal,l.recipe()).frame(),r=restored.field!
  validField(g,f)
  const vtk=gridVtk(g,f,l.w.time)
  check('结构化 VTK 体积',Number(!vtk.includes('DIMENSIONS 13 9 5')||!vtk.includes('CELL_DATA 384')||!vtk.includes('VECTORS flow double')),0)
  check('X 最快的单元顺序',Math.abs(f.x[3]-f.x[0]-.138/12),1e-8,'m')
  check('重演温度误差',Math.max(...r.scalars.temperature.map((v,i)=>Math.abs(v-f.scalars.temperature[i]))),0,'K')
  check('重演电功误差',Math.abs(restored.values.terminalWh-l.read().terminalWh),0,'Wh')
  check('CAD 质量',Math.abs(l.rig.assemblies!.pack.props.mass-.331),1e-12,'kg')
  let rejected=false
  try{new Lab(endurance,{},1)}catch{rejected=true}
  check('低频台架不能替代飞行频率',Number(!rejected),0)
  return {actions:l.actions,cells:g.count,parts:l.rig.assemblies!.pack.parts.length}
 })
 experiment(8,'热电多速率 · 同帧复用、同步重算与测点收敛',check=>{
  const l=new Lab(endurance)
  const frames=[l.frame()]
  for(let k=0;k<24;k++){l.step();frames.push(l.frame())}
  const times=frames.map(f=>f.field!.time!)
  const data=JSON.parse(json(l.recipe(),frames,l.rig.grid))
  check('20 Hz 热场解计数',Math.abs(new Set(times).size-3),0)
  check('缓存对象唯一数',Math.abs(new Set(frames.map(f=>f.field)).size-3),0)
  check('存档引用覆盖到上次热解',Number(data.frames[23].fieldTick!==12||data.frames[11].fieldTick!==0||data.frames[24].fieldTick!==undefined),0)
  check('VTK 时间为热场时刻',Number(!vtk(frames[19],l.rig.grid).includes('/ '+times[12]+' s')),0)
  const samples=[]
  for(const refine of [1,2]){
   const s=new ThermalPack({refine,tab:.016})
   for(let j=0;j<72;j++)s.advance(1,{type:'current',request:28})
   samples.push({refine,thermistor:s.probeMax,peak:s.peak,limit:s.limitTime})
  }
  check('同一界面测温网格差',Math.abs(samples[0].thermistor-samples[1].thermistor),1,'K')
  check('无提前限流',Math.max(...samples.map(s=>s.limit)),0,'s')
  return {samples,times}
 })
 experiment(8,'Q-470 供电到飞行的闭环 · 低电量与重载触地',check=>{
  const rows=[]
  const jobs:Values[]=[{},{initialSOC:4,unbalance:3},{payload:.42,tab:34,rFactor:4,initialSOC:25}]
  for(const p of jobs){
   const l=new Lab(endurance,p)
   let limited=-1,hit=-1,peak=0,balance=0
   for(let k=0;k<(p.initialSOC===4?13:3)*240;k++){
    l.step()
    const f=l.read()
    if(f.limited&&limited<0)limited=l.w.time
    if(l.w.events.length>0&&hit<0)hit=l.w.events[0].time
    peak=Math.max(peak,l.w.stats.splits)
    balance=Math.max(balance,Math.abs(f.balance))
   }
   const t=l.read()
   if(!p.initialSOC){
    check('额定悬停高度',Math.abs(t.y-.6),.002,'m');check('额定供电未限流',t.limitTime,0,'s')
   }else{
    check('限制先于接地',Number(limited<0||hit<=limited),0)
    check('受限后支撑',Math.abs(t.support),.003,'m')
    check('接触子步峰值',peak,10)
    if(p.initialSOC===4)check('弱片耗尽后无电机供能',Math.abs(t.power),1e-9,'W')
   }
   check('累计能量残差',balance,2e-7,'J')
   rows.push({p,limited,hit,peak,balance,y:t.y,voltage:t.voltage,power:t.power})
  }
  return {rows}
 })
}
