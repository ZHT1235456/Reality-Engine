import {Extractor,opposingForce,reverseDrive} from '../src/recovery/extractor.ts'
import {experiment} from './harness.ts'
import {Session} from '../src/recovery/session.ts'
import {Tape} from '../src/recovery/stream.ts'
import {Recovery} from '../src/recovery/run.ts'
import {incident,site} from '../src/recovery/spec.ts'
import {drives,none,LiftStation,PowerPod,RotatingPump,pumpPoint,speedFor} from '../src/recovery/hydraulics.ts'
import {weirHead,weirFlow} from '../src/recovery/gauge.ts'
import {parseRecovery} from '../src/recovery/archive.ts'
import {chooseRoute,Regulator,type Instruments} from '../src/recovery/policy.ts'

export function testRecovery(){
 experiment(10,'泵站 · 流量反算、量程与泵曲线',check=>{
  for(const q of [.014,.031,.042,.068]){
   const h=weirHead(q)
   const cfs=3.33*(2-.2*h/.3048)*(h/.3048)**1.5
   check('英制堰流转换 '+q,Math.abs(cfs*.3048**3-q),1e-12,'m³/s')
   check('流量反算 '+q,Math.abs(weirFlow(h)-q),1e-12,'m³/s')
  }
  for(const [k,p] of [[225,drives.portable],[610,drives.portable],[405,drives.main]] as const){
   const n=speedFor(p,.035,2.67,k),q=pumpPoint(p,n,2.67,k)
   check('泵曲线与管网交点 '+k,Math.abs(p.shut*n*n-p.k*q.q*q.q-q.head),1e-12,'m')
   check('停转止回 '+k,pumpPoint(p,0,2.67,k).q,0,'m³/s')
   check('有用功超限 '+k,Math.max(q.hydraulic-q.watts,0),0,'W')
  }
 })
 experiment(10,'泵站 · 断电积水、冷却解析解与时间步敏感性',check=>{
  const p=incident({initial:1.54,silt:65,runoff:51})
  const runs=[.1,.05,.025,.0125].map(h=>{
   const s=new LiftStation(p);s.isolated=p.fault
   for(let j=0;j<600/h;j++)s.advance(h,none,false)
   const net=site.base*600+(.001*p.runoff-site.base)*site.decay*(1-Math.exp(-600/site.decay))
   const heat=site.ambient+(78-site.ambient)*Math.exp(-600/256)
   check('来水与库存复核 '+h,Math.abs(s.volume+s.overflow-s.startVolume-net),1e-8,'m³')
   check('未经送电发生抽排 '+h,s.aux.volume+s.main.volume,0,'m³')
   check('隔离后冷却 '+h,Math.abs(s.hot-heat),1e-9,'°C')
   check('污物平衡 '+h,Math.abs(s.intercepted+.016-s.cleared-s.debris),1e-8,'kg')
   return {h,well:s.well,overflow:s.overflow,peak:s.maxResidual}
  })
  check('未出现边界溢流',+(runs[1].overflow<=0),0)
  check('0.05 → 0.0125 s 溢流差',Math.abs(runs[1].overflow-runs[3].overflow),.004,'m³')
  return {runs}
 })
 experiment(10,'泵站 · 带负载运行的时间步敏感性',check=>{
  // Prescribe the same drive commands, not the motion or pump flow.
  // Nonlinear shutoff changes make observed order non-monotone.
  const runs=[.2,.1,.05,.025,.0125,.00625].map(h=>{
   const p=incident({silt:50,runoff:31,charge:.85})
   const s=new LiftStation(p);s.isolated=p.fault;s.bus=true;s.branch=1;s.pod.coupling=.94
   for(let i=0;i<300/h;i++)s.advance(h,{aux:i<230/h?1:.6,grid:0,clean:false},false)
   return {h,fore:s.fore,well:s.well,water:s.aux.volume,delivery:s.pod.wh,peak:s.maxResidual}
  })
  const reference=runs.at(-1)!,v=runs[2]
  check('相对细步长的液位差',Math.max(Math.abs(v.fore-reference.fore),Math.abs(v.well-reference.well)),2e-5,'m')
  check('相对细步长的累计外排差',Math.abs(v.water-reference.water),1e-3,'m³')
  check('相对细步长的端口能量差',Math.abs(v.delivery-reference.delivery),.02,'Wh')
  check('各步长水量账',Math.max(...runs.map(u=>u.peak)),1e-8,'m³')
  return {runs}
 })
 experiment(10,'泵站 · 功率限幅、停转和电源守恒',check=>{
  const pump=new RotatingPump(drives.portable),pod=new PowerPod(.22),h=.05
  pod.coupling=.87
  let peak=0,conservation=0,emfWh=0,ramp=-1
  for(let i=0;i<9000;i++){
   const limit=pod.limit(h)
   pump.run(h,1,2.412,225,limit)
   const emf=pod.emf
   pod.draw(h,pump.power)
   emfWh+=emf*pod.amps*h/3600
   peak=Math.max(peak,pump.power-limit)
   conservation=Math.max(conservation,Math.abs(pod.amps*pod.voltage*.87-pump.power))
   if(pump.flow>0&&ramp<0)ramp=i*h
  }
  check('随转速爬升后才排水',+(ramp<=0),0)
  check('功率超限',peak,2e-6,'W')
  check('端口功率闭合',conservation,1e-7,'W')
  check('端口与电阻热',Math.abs(emfWh-pod.heatWh-pod.wh),1e-7,'Wh')
  check('放电保护余量',Math.abs(pod.soc-.035),1e-7)
  check('耗尽后仍排水',pump.flow,1e-9,'m³/s')
  check('轴能与水力功',Math.max(0,pump.hydraulicWh-pump.electricWh),1e-7,'Wh')
 })
 experiment(10,'泵站 · 观测选路、复位许可与连续稳态',check=>{
  for(const [inlet,tail,branch] of [[.031,3.551,1],[.042,3.646,2]]){
   const r={time:13.8,fore:1.187,inlet,tail}
   const planned=chooseRoute(r,56.4,.92)
   check('按测量与余量选路 '+inlet,+(planned.branch!==branch),0)
   check('操作员可指定路径 '+inlet,+(chooseRoute(r,56.4,.92,3-branch).branch===branch),0)
   check('延迟派车未抬高预计液位 '+inlet,+(chooseRoute(r,90,.92).east.arrivalLevel<=planned.east.arrivalLevel),0)
  }
  const r=new Regulator()
  const m:Instruments={t:0,fore:.45,well:.435,incoming:.018,grid:.018,aux:0,hot:32,soc:.35,rake:0,position:0,power:0}
  for(let k=0;k<12;k++)r.update({...m,t:k*.2},3.55,false)
  check('收到主泵触板前越权',+(!r.permit||r.gridReady||r.control.grid>0),0)
  r.update({...m,grid:.034,t:2.4},3.55,true)
  check('复位后未接管',+(!r.gridReady||!r.separated||r.control.aux!==0),0)
  for(let k=13;k<47;k++)r.update({...m,t:k*.2},3.55,true)
  check('稳态积分窗口',Math.abs(r.proof-6.8),1e-8,'s')
  r.update({...m,t:9.2},3.55,true)
  check('旧样本重复计时',Math.abs(r.proof-6.8),1e-8,'s')
  r.update({...m,grid:.01,t:9.4},3.55,true)
  check('流量突变未清空窗口',r.proof,0)
 })
 experiment(10,'泵站 · 带载反转的接触条件、温升与机械功',check=>{
  const a=reverseDrive,h=.05,r=new Extractor()
  r.stage='choose';r.request('pull')
  for(let i=0;i<100;i++)r.advance(h,.02,false,500)
  check('手掌未接触时产生行程',r.distance,0,'m')
  r.held=true
  for(let i=0;i<100;i++)r.advance(h,.02,false,0)
  check('缺电时产生行程',r.distance,0,'m')
  for(let i=0;i<120;i++)r.advance(h,.124,false,500)
  const reference=site.ambient+a.stallW/a.conductance*(1-Math.exp(-6*a.conductance/a.heatCapacity))
  check('高水头差仍然反转',r.distance,0,'m')
  check('堵转升温解析解',Math.abs(reference-r.T),1e-9,'°C')
  for(let i=0;i<8;i++)r.advance(h,.02,false,500)
  const travel=r.distance
  r.held=false
  for(let i=0;i<27;i++)r.advance(h,.02,false,500)
  check('接触中断仍在移动',Math.abs(r.distance-travel),0,'m')
  check('反转稳态行程',Math.abs(travel-.4*a.noLoad*(1-opposingForce(.02)/a.stall)),1e-10,'m')
  r.held=true
  for(let i=0;i<100;i++)r.advance(h,.02,false,500)
  check('未退出卡槽',Math.abs(r.distance-a.stroke),1e-12,'m')
  check('反转克服阻力做功',Math.abs(opposingForce(.02)*a.stroke-r.work),1e-9,'J')
  check('热平衡',Math.abs(r.input-r.work-r.dissipated-a.heatCapacity*(r.T-site.ambient)),1e-8,'J')
  const b=new Extractor()
  b.stage='choose';b.request('pull');b.held=true
  for(let i=0;i<400;i++)b.advance(h,.124,false,500)
  check('堵转热保护未锁定',+(!b.tripped||b.free||b.watts!==0),0)
  return {reverse:r.view(),stall:b.view()}
 })
 experiment(10,'泵站 · 复算存档、未授权动作与输入边界',check=>{
  const run=new Recovery({seed:215,branch:3})
  const invalid=(fn:()=>void)=>{try{fn();return false}catch{return true}}
  for(const id of ['west','clear','pauseAux','pull','unload'] as const)check('前置条件未满足仍执行 '+id,+!invalid(()=>run.apply(id)),0)
  for(let i=0;i<12;i++)run.step()
  run.apply('abort')
  const f=run.file()
  check('在已结束时仍推进',+!invalid(()=>run.step()),0)
  let i=0
  for(const v of [{...f,tick:-1},{...f,tick:13},{...f,spec:{...f.spec,initial:null}},
   {...f,events:[{tick:4,id:'east'},{tick:1,id:'abort'}]},{...f,events:[{tick:2,id:'invalid'}]}]){
   check('异常存档未拒绝 '+i++,+!invalid(()=>parseRecovery(JSON.stringify(v))),0)
  }
  const restored=parseRecovery(JSON.stringify(f)),again=new Recovery(restored.spec)
  while(again.tick<restored.tick)again.step()
  for(const a of restored.events)again.apply(a.id)
  check('干预后复算记录分歧',+(JSON.stringify(run.record())!==JSON.stringify(again.record())),0)
  const session=new Session(),tape=new Tape()
  tape.receive(session.respond({kind:'init',archive:restored}))
  while(session.goal)tape.receive(session.respond({kind:'advance',steps:5},Infinity))
  check('分批回放遗漏',+(tape.end!==f.tick||tape.live.phase!=='aborted'||tape.logs.length!==run.logs.length),0)
  check('回看早期帧包含未来操作',tape.snapshot(2).events.length,0)
  check('时间索引错误',+(tape.at(5,'uav')?.tick!==5),0)
  check('错误操作推进了时间',+(!session.respond({kind:'act',id:'clear'}).rejected||session.sim.tick!==f.tick),0)
 })
}
