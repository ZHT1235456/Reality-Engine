import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {experiment} from './harness.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {conditions} from '../src/experiments/conditions.ts'
import {Lab,parameters,type Values} from '../src/experiments/lab.ts'
import {SimulationStream} from '../src/experiments/stream.ts'
import {Director} from '../src/missions/director.ts'
import {surfaceTemperature,apparentTemperature} from '../src/missions/industrial.ts'
import {plans,panel,valveX,type Plan} from '../src/missions/plans.ts'
import {workRecord,workCsv} from '../src/missions/record.ts'

const folder='reports/missions'
const fields=['opElapsed','opRound','opRoundTime','opRoundWh','opState','opDone','opIndex','x','y','z','opX','opZ','opTargetX','opTargetZ','opSpeed','opError','opDistance','opEnergy','opAge','opSensorTime','opTotal','opSamples','opValue','opMean','opForce','opTravel','opAngle','opAligned','opHot','opAlarm','opRepeat','opPeak','opFault','opReverse','opGates','opMode','temperature','soc','maxTemp','battery','compaction','power','waveEnergy']
const line=(v:Values)=>fields.map(k=>v[k]===undefined?'':+v[k].toFixed(7)).join(',')
const firstRound=new Map<string,Values>()
export function fieldRun(plan:Plan,params:Values={},variant=''){
 experiment(10,plan.code+' · '+plan.title+(params.rounds===2?' · 连续两轮':variant?' · 改变热源与报警阈值':''),check=>{
  const twin=params.rounds===2,rounds=params.rounds??1
  const l=new Lab(getExperiment(plan.id),params,twin?10:30),d=l.rig.mission!,f=folder+'/'+plan.id+variant
  let endFirst:Values|undefined
  const trace=[fields.join(','),line(l.read())]
  let last=-1,count=0,minY=Infinity,maxX=-Infinity,rev=0,backwards=0,bad=0
  while(!d.ended&&l.w.tick<d.limit/l.dt){
   l.step()
   const v=l.read()
   trace.push(line(v))
   if(!endFirst&&v.opDone>=d.period)endFirst=v
   if(v.opEnergy<last||v.opDone<count||v.opDone>count+1||v.opElapsed<v.opSensorTime||!Object.values(v).every(Number.isFinite))bad++
   if(v.opLocal===6&&v.x>3&&v.x<22)minY=Math.min(v.y,minY)
   if(maxX-v.x>.02)rev=Math.max(rev,maxX-v.x)
   if(v.opReverse)backwards++
   last=v.opEnergy;count=v.opDone;maxX=Math.max(maxX,v.x)
  }
  const v=l.read(),receipt=workRecord(d.plan,l.p,v)
  writeFileSync(f+'.csv',trace.join('\n')+'\n')
  writeFileSync(f+'.stations.csv',workCsv(d.plan,l.p,v))
  writeFileSync(f+'.json',JSON.stringify(l.recipe(),null,2)+'\n')
  writeFileSync(f+'.result.json',JSON.stringify({receipt,final:v},null,2)+'\n')
  check('非成功终态',+(v.opState!==3),0)
  check('未验收节点',d.plan.steps.length-v.opDone,0)
  check('计数、时间戳、能量或有限值异常',bad,0)
  check('时钟与帧号偏差',Math.abs(v.opElapsed-l.w.tick*l.dt),1e-7,'s')
  check('耗电',v.opEnergy,l.p.allowance,'Wh')
  check('末站平面定位偏差',v.opError,.3,'m')
  check('未观测或时间倒序的作业',receipt.steps.filter((s,i)=>!s.arrived||s.time!<=(receipt.steps[i-1]?.time??0)||s.work&&s.samples<10).length,0)
  if(!variant)firstRound.set(plan.id,v)
  if(twin){
   const prev=firstRound.get(plan.id)??JSON.parse(readFileSync(folder+'/'+plan.id+'.result.json','utf8')).final as Values
   const mismatch=['done','mean','std','samples','arrivalX','arrivalZ','path','used'].flatMap(prefix=>
    plan.steps.map((_,i)=>Math.abs(prev[prefix+i]-v[prefix+i])))
   check('10 与 30 Hz 记录下首轮节点最大数值差',Math.max(...mismatch),1e-8)
   check('重复作业无新增能耗、航程或用时',receipt.tours.filter(t=>!t.completed||t.energy_Wh!<=0||t.distance_m!<=0||t.duration_s!<=0).length,0)
   check('第二轮错误使用第一轮样本',+(v.opSensorTime<=v['done'+(d.period-1)]),0)
   if(plan.platform==='ugv'){
    check('无倒车回测',+(rev<55||!backwards),0)
    check('压密历史或电池状态回滚',+(v.compaction<endFirst!.compaction||v.battery>=endFirst!.battery),0)
   }else if(plan.platform==='uav')check('下一轮未继承电池消耗',+(v.soc>=endFirst!.soc),0)
   else if(['humanoid','quadruped'].includes(plan.platform))check('交界帧电机温度异常重置',+(endFirst!.maxTemp<=24||v.maxTemp<=24),0)
  }
  if(plan.platform==='uav'){
   check('未净空穿越航门数',Math.abs(v.opGates-4*rounds),0)
   check('标板有效投影不足',receipt.steps.filter(s=>s.work&&(!(s.mean!>130)||s.mean!>=960)).length,0)
   check('返航段质心高度低于 2.8 m 或无返航',+(!Number.isFinite(minY)||minY<2.8),0)
   check('返抵悬停高度偏差',Math.abs(v.y-1.13),.11,'m')
  }else if(plan.platform==='usv'){
   for(let j=0;j<rounds;j++){
    const i=j*d.period,k=i+2
    check('第 '+(j+1)+' 轮去回测站纵向偏差',Math.abs(v['arrivalX'+i]-v['arrivalX'+k]),.15,'m')
    check('第 '+(j+1)+' 轮去回测站斜距差',1000*Math.abs(v['mean'+i]-v['mean'+k]),60,'mm')
    check('第 '+(j+1)+' 轮浅滩未分辨',+(Math.min(v['mean'+i],v['mean'+k])-v['mean'+(i+1)]<.30),0)
   }
   check('未实际倒航',+(rev<9||!backwards),0)
  }else if(plan.platform==='ugv'){
   check('交替测线横向最大偏差',Math.max(...d.plan.steps.map((s,i)=>Math.abs(s.z-v['arrivalZ'+i]))),.34,'m')
   check('非正沉陷测站数',receipt.steps.filter(s=>s.work&&!(s.mean!>0)).length,0)
   check('末站观测车速',v.opSpeed,.076,'m/s')
   check('末站未驻车',+!(v.opBrake>0),0)
  }else if(plan.platform==='quadruped'){
   const i=params.hotValve??2
   check('复核热源选择错误',+(v.opHot!==i-1),0)
   for(let j=0;j<rounds;j++){
    const k=j*d.period
    check('第 '+(j+1)+' 轮复测站位置偏差',Math.abs(v['arrivalX'+(k+3)]-valveX[i-1]),.145,'m')
    check('第 '+(j+1)+' 轮复测温差',Math.abs(v['mean'+(k+3)]-v['mean'+(k+i-1)]),.6,'°C')
   }
   check('复测报警不符',+(v.opAlarm!==+(apparentTemperature(surfaceTemperature(l.p.heatFlux))>=l.p.threshold)),0)
   check('未实际退回',+(rev<9||!backwards),0)
  }else{
   check('未达到触发阈值',receipt.steps.filter(s=>s.work&&s.mean!<panel.trip*1e3).length,0)
   check('未解除接触',Math.abs(v.opForce)+Math.abs(v.opTravel),0)
   check('触板峰值力',v.opPeak,32,'N')
   check('无接触功或负耗散',+(v.opPeak<=0||v.opWork<=0||v.opLoss<0),0)
   check('未实际退回',+(rev<3||!backwards),0)
  }
  return {receipt,reverseDistance_m:rev,frames:l.w.tick+1,cycles:l.rig.cycles,finalSensorTime:v.opSensorTime}
 })
}
export function testOperations(){
 mkdirSync(folder,{recursive:true})
 experiment(10,'测量窗口 · 拒收重复、过时及未来报文',check=>{
  const d=new Director(plans[0],{})
  const packet=(time:number,value=10)=>({time,value:[value]})
  d.t=2
  for(const t of [-1,1.96,2,2,3,NaN])d.sample(packet(t),true,3,.1)
  check('非唯一报文被计入',Math.abs(d.count-1),0)
  d.t=2.6;d.sample(packet(2.6),true,3,.1)
  check('中断后沿用旧窗口',Math.abs(d.count-1),0)
  d.t+=.05;d.sample(packet(d.t,11),true,3,.1)
  d.t+=.05;check('连续窗口未就绪',+!d.sample(packet(d.t,12),true,3,.1),0)
  d.complete()
  check('窗口平均误差',Math.abs(d.events.mean0-11),1e-12)
  check('无偏标准差误差',Math.abs(d.events.std0-1),1e-12)
  d.sample(packet(d.t),true,3,.1);check('跨节点重复使用',d.count,0)
 })
 experiment(10,'单项作业记录 · 人工保持、恢复、中止与重演',check=>{
  const def=getExperiment('airPatrol'),l=new Lab(def),s=new SimulationStream(),epoch=9
  s.execute({op:'init',recipe:l.recipe(),epoch})
  const step=(n:number)=>s.execute({op:'advance',n,epoch})!.result.frames
  const command=(id:string,arg:number)=>s.execute({op:'act',id,arg,epoch})!.result
  command('opHold',1)
  const v=step(18).at(-1)!.values
  check('保持未耗电或误达站',+(v.opEnergy<=0||v.opState!==2||v.opDone>0),0)
  command('opHold',0)
  check('恢复未离开保持',+(step(22).at(-1)!.values.opState===2),0)
  const r=command('opAbort',1),final=r.frames[0].values
  check('主动中止状态异常',+(final.opFault!==1||final.opState!==4),0)
  check('终态后多余帧',step(5).length,0)
  const replay=Lab.restore(def,r.recipe!).read()
  check('同一环境重算差异字段数',Object.keys(final).filter(k=>replay[k]!==final[k]).length,0)
  let overrun=false
  try{Lab.restore(def,{...r.recipe!,tick:r.recipe!.tick+1})}catch{overrun=true}
  check('接受超长档案',+!overrun,0)
  return {hold_Wh:v.opEnergy,actionHistory:r.recipe!.actions}
 })
 experiment(10,'保护 · 限时、耗电和作业传感器失联',check=>{
  const cases:[string,Values,number,number][]=[['airPatrol',{allowance:.01},3,2],['airPatrol',{deadline:2},2,3],['valveRun',{lossRate:100},10,7]]
  const faults=[]
  for(const [id,p,code,limit] of cases){
   const l=new Lab(getExperiment(id),p)
   if(code===2)l.act('opHold',1)
   while(!l.rig.mission!.ended&&l.w.time<limit)l.step()
   const v=l.read()
   check(id+' 保护代码 '+code+' 偏差',Math.abs(v.opFault-code),0)
   check(id+' 故障误报成功',+(v.opState!==5||v.opDone>0),0)
   faults.push({id,time:v.opElapsed,fault:v.opFault})
  }
  return {faults}
 })
 experiment(10,'阀组热平衡 · 对流与灰体长波辐射',check=>{
  for(const q of [0,115,820,1800]){
   const t=surfaceTemperature(q)
   const net=12*(t-23)+.9*5.670374419e-8*((t+273.15)**4-296.15**4)
   check(q+' W/m² 平衡残差',Math.abs(net-q),1e-8,'W/m²')
   check('黑体反算误差 '+q,Math.abs(apparentTemperature(t,23,1)-t),1e-10,'°C')
  }
 })
 experiment(10,'续航 · 轮次交界预算保护与换向条件',check=>{
  for(const p of plans)for(const [,values] of conditions[p.id])parameters(getExperiment(p.id),values)
  const rover=plans.find(p=>p.platform==='ugv')!
  const d=new Director(rover,{allowance:1,rounds:3,deadline:90})
  for(let i=0;i<rover.steps.length;i++){d.t++;d.energy+=.12;d.complete()}
  check('未在轮次边界拒绝超预算再出发',+(d.fault!==12||d.status!==5||d.reached!==rover.steps.length),0)
  check('已完成轮次时间被覆盖',Math.abs(d.events.done4-5),0)
  check('倒车与第三轮起点错位',+(d.plan.steps[5].x!==43||d.plan.steps[9].x!==0||d.plan.steps[10].x!==8),0)
  const l=new Lab(getExperiment('relayRun'),{rangeDrop:100})
  while(!l.rig.mission!.ended&&l.w.time<3)l.step()
  check('临边测距丢失未停步',+(l.read().opFault!==13||Math.abs(l.read().x)>.08),0)
 })
 for(const p of [...plans].sort((a,b)=>+(a.platform==='usv')-+(b.platform==='usv'))){
  fieldRun(p)
  fieldRun(p,{rounds:2},'-double')
 }
 fieldRun(plans.find(p=>p.platform==='quadruped')!,{hotValve:1,threshold:75},'-alternate')
}
