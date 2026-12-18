import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {Recovery,type StationFrame} from '../src/recovery/run.ts'
import {situations,hz,site,stations,outlets,clockText,type Incident,type Intervention} from '../src/recovery/spec.ts'
import {recoveryCSV} from '../src/recovery/archive.ts'
import {weirHead,weirFlow} from '../src/recovery/gauge.ts'
import {drives,pumpPoint,speedFor} from '../src/recovery/hydraulics.ts'

const dir='reports/recovery'
mkdirSync(dir,{recursive:true})
const trials:{id:string;name:string;p:Partial<Incident>;expected:string;route?:number;actions?:Intervention[];strategy?:'unload'|'pull'|'supervised'}[]=[
 ...['storm','surge','clear','jam','reserve','signal'].map((id,i)=>({id,...situations[i],expected:['','','','清污','放电','测量'][i],route:i===1?2:1})),
 {id:'east54',name:'54% · 选东井',p:situations[6].p,expected:'放电',route:1,actions:[{tick:564,id:'east'}]},
 {id:'west54',name:'54% · 选西井',p:situations[6].p,expected:'',route:2,actions:[{tick:564,id:'west'}]},
 {id:'west',name:'同暴雨 · 选西井',p:{branch:3},expected:'',route:2,actions:[{tick:564,id:'west'}]},
 // Operator inputs captured in the UI. These are commands, never poses.
 {id:'interrupt',name:'西井 · 人工停泵后恢复',p:{branch:3},expected:'',route:2,actions:[{tick:564,id:'west'},{tick:976,id:'pauseAux'},{tick:1553,id:'resumeAux'}]},
 {id:'relief',name:'现场处置 · 东井均压',p:situations[7].p,expected:'',route:1,actions:[{tick:564,id:'east'}],strategy:'unload'},
 {id:'stall',name:'现场处置 · 东井直接反转',p:situations[7].p,expected:'热保护',route:1,actions:[{tick:564,id:'east'}],strategy:'pull'},
 {id:'reliefWest',name:'现场处置 · 西井均压',p:situations[7].p,expected:'',route:2,actions:[{tick:564,id:'west'}],strategy:'unload'},
 {id:'service',name:situations[8].name,p:situations[8].p,expected:'',route:1},
 {id:'lowHead',name:situations[9].name,p:situations[9].p,expected:'水头过低'},
 {id:'manual',name:'东井 · 人工减载后直接反转',p:situations[7].p,expected:'',route:1,actions:[{tick:564,id:'east'}],strategy:'supervised'}
]
const cases=trials.map(t=>t.id)
const args=process.argv.slice(2)
const checks:Record<string,boolean>={}
const assert=(k:string,test:boolean)=>{checks[k]=test;if(!test)process.exitCode=1}
for(const v of [.014,.031,.042,.068])assert('堰流反解 '+v,Math.abs(weirFlow(weirHead(v))-v)<1e-12)
for(const q of [.009,.02,.04]){
 const p=drives.main,op=pumpPoint(p,speedFor(p,q,2.65,405),2.65,405)
 assert('工作点反解 '+q,Math.abs(q-op.q)<1e-12&&op.watts>=op.hydraulic)
}
for(const id of args.length?args:cases){
 const idx=cases.indexOf(id)
 if(idx<0)throw Error('Unknown case '+id)
 const start=performance.now()
 const test=trials[idx],sim=new Recovery(test.p)
 let lines=0,queue=0,contact=false,nofalse=true,peak=0,returnOut=0,fieldTicks=0
 const samples:StationFrame[]=[]
 console.log(id,'start')
 const record=()=>{
  const {state:s,vehicles}=sim.record()
  if(Object.keys(vehicles).length)fieldTicks++
  if(s.tick%hz===0||lines<sim.logs.length||sim.ended)samples.push(s)
  if(s.ready&&(!s.reset||s.isolated!==sim.spec.fault))nofalse=false
  if(s.unplugged&&s.power>.001)nofalse=false
  if(s.unplugged&&s.units.ugv&&s.units.ugv.stop<0)returnOut++
  peak=Math.max(peak,Math.abs(s.massError))
  if(s.bus)contact=true
  if(s.permit&&!s.reset)queue++
  while(lines<sim.logs.length){
   const a=sim.logs[lines++]
   if(!a.title.includes('稳态'))console.log(a.tick/hz,a.title)
  }
 }
 record()
 while(!sim.ended){
  sim.step()
  for(const a of test.actions??[])if(sim.tick===a.tick)sim.apply(a.id)
  if(test.strategy==='supervised'){
   // The same direct reverse command can succeed when the operator
   // first reduces the measured hydraulic load. No forced contact.
   const m=sim.meters.last
   if(sim.awaitingRepair){
    if(!sim.regulator.manualOff)sim.apply('pauseAux')
    else if(m&&Math.abs(m.fore-m.well)<.043)sim.apply('pull')
   }
   if(sim.regulator.manualOff&&sim.plant.extractor?.stage==='wipe')sim.apply('resumeAux')
  }else if(sim.awaitingRepair&&test.strategy)sim.apply(test.strategy)
  record()
 }
 const s=sim.state(),p=sim.plant
 const expected=test.expected?'failed':'success'
 assert(id+' 终态',expected===s.phase)
 assert(id+' 质量与电量约束',peak<1e-7&&s.soc>=.035-1e-9&&s.soc<=sim.spec.charge&&p.minWet>=0)
 assert(id+' 送电联锁',nofalse)
 const water=site.base*s.t+(sim.spec.runoff*.001-site.base)*site.decay*(-Math.expm1(-s.t/site.decay))
 assert(id+' 来水积分',Math.abs(s.inVolume-water)<1e-8)
 assert(id+' 清污质量',Math.abs(p.intercepted+.016-s.removed-p.debris)<1e-8)
 if(!test.expected){
  const a=sim.orders.humanoid?.lab.rig.mission?.events
  assert(id+' 三次压板与许可',!!a&&a.mean0>=7&&a.mean1>=7&&a.mean2>=7&&queue>0&&contact)
  assert(id+' 传感决策',s.isolated===sim.spec.fault&&s.route?.branch===test.route&&Math.abs(s.tail!-p.tail)<.02)
  assert(id+' 五平台收尾',returnOut>0&&s.returned&&s.unplugged&&s.ready&&s.auxiliary===0&&s.proof>=29.999)
  assert(id+' 独立运行',s.fore<site.safe&&s.well<site.safe&&Math.abs(s.mains-s.inlet)<.003&&s.spilled===0)
 }else assert(id+' 失败原因',s.why.includes(test.expected))
 if(test.actions)assert(id+' 现场指令无遗漏',sim.actions.length===test.actions.length+(test.strategy==='supervised'?3:Number(!!test.strategy)))
 if(test.strategy==='supervised')assert(id+' 人工减载记录',sim.actions.map(e=>e.id).join(',')==='east,pauseAux,pull,resumeAux'&&s.repair?.mode==='pull')
 if(id==='lowHead')assert(id+' 越界保留原始观测并阻止后续派遣',!!s.sight&&Object.keys(s.units).length===1&&!s.bus&&!s.route)
 if(test.p.rescue){
  const a=p.extractor!
  assert(id+' 电机热账',Math.abs(a.input-a.work-a.dissipated-80*(a.T-site.ambient))<1e-7)
  if(test.expected)assert(id+' 过载停转',a.tripped&&!a.free&&a.distance<.18&&a.input>0)
  else assert(id+' 持续接触与实际解卡',a.stage==='recovered'&&a.work>0&&a.free&&s.removed>0&&sim.orders.humanoid!.lab.rig.mission!.events.mean3>=7)
 }
 const wall=(performance.now()-start)/1000
 const passed=Object.keys(checks).filter(k=>k.startsWith(id+' ')).every(k=>checks[k])
 console.log('END',id,s.phase,s.why,s.t,s.fore,s.soc,wall,passed)
 const result={id,title:test.name,passed,file:sim.file(),result:s,logs:sim.logs,maxResidual:p.maxResidual,peakDrop:p.peakDrop,
  fieldTicks,wall,checks:Object.fromEntries(Object.entries(checks).filter(([k])=>k.startsWith(id+' ')))}
 writeFileSync(dir+'/'+id+'.json',JSON.stringify(result,null,2)+'\n')
 writeFileSync(dir+'/'+id+'.csv',[...recoveryCSV(samples)].join(''))
}
const table=['# 南湾泵站 · 全流程数值实验','',
 '[打开决策对照实验](index.html) · 执行 `npm run recovery` 会从相同的五台设备初态重新求解。输入、状态、联锁、事件与验收结果见各行 JSON，CSV 记录每秒与事件帧。控制和运动积分保持原采样率。','',
 '| 初始工况 | 试验 | 结束 | 任务时长 | 隔离 | 接驳 | 外排 m³ | 余电 | 水量残差峰值 m³ | 墙钟 s |',
 '|---|---|---|---|---|---|---:|---:|---:|---:|']
for(const id of cases)if(existsSync(dir+'/'+id+'.json')){
 const r=JSON.parse(readFileSync(dir+'/'+id+'.json','utf8')),s=r.result as StationFrame
 table.push('| ['+r.title+']('+id+'.json) · [曲线]('+id+'.csv) | '+(r.passed?'通过':'待修复')+' | '+(s.why||'独立排涝')+' | '+clockText(s.t,true)+' | '+(stations[s.isolated]||'—')+' | '+outlets[s.route?.branch??0]+' | '+(s.acVolume+s.dcVolume).toFixed(2)+' | '+(s.soc*100).toFixed(1)+'% | '+r.maxResidual.toExponential(2)+' | '+r.wall.toFixed(1)+' |')
}
table.push('','故障工况须由对应物理或观测条件触发失败才通过测试。墙钟含生成记录，受同时运行的程序影响。这些结果来自假设装置的数值验证，尚无实站标定。','')
writeFileSync(dir+'/README.md',table.join('\n'))
if(process.exitCode)console.error('不通过',Object.keys(checks).filter(k=>!checks[k]))
if(!process.exitCode&&cases.every(id=>!existsSync(dir+'/'+id+'.json')||JSON.parse(readFileSync(dir+'/'+id+'.json','utf8')).passed))await import('./recovery-study.ts')
