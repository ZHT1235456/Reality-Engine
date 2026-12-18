import {readFileSync,writeFileSync} from 'node:fs'
import {plans,itinerary} from '../src/missions/plans.ts'
import {type Values,type Recipe} from '../src/experiments/lab.ts'
import {workRecord} from '../src/missions/record.ts'

const dir='reports/missions/'
const read=(f:string)=>readFileSync(dir+f,'utf8')
type Card={key:string;r:ReturnType<typeof workRecord>;recipe:Recipe;data:(number|null)[][];brief:string;name:string;kind:string;digits:number;note:string}
const cards:Card[]=[]
const lines=['# 单项作业记录','','[打开离线曲线与节点记录](index.html) · [验收明细](../stage-10.md) · [回访定位对照](revisit.md) · [假设与限制](../../MISSIONS.md)','',
 '| 平台 | 任务 | 节点 | 仿真秒数 | 水平航程 m | 正向耗电 Wh | 有效样本 | 下载 |','|---|---|---:|---:|---:|---:|---:|---|']
for(const plan of plans){
 for(const suffix of plan.platform==='quadruped'?['','-double','-alternate']:plan.platform==='ugv'?['','-double','-revisit']:['','-double']){
  const key=plan.id+suffix
  const {final:v}:{final:Values}=JSON.parse(read(key+'.result.json'))
  const recipe:Recipe=JSON.parse(read(key+'.json'))
  const r=workRecord(itinerary(plan,recipe.values.rounds??1),recipe.values,v)
  if(!r.fault&&(r.findings.length!==r.tours.length||r.findings.some(f=>Object.values(f.values).some(v=>typeof v==='number'&&!Number.isFinite(v)))))throw Error('任务结论不完整 '+key)
  if(plan.platform==='quadruped'&&!r.fault&&+r.findings.at(-1)!.values.alarm!==v.opAlarm)throw Error('复核报警不一致 '+key)
  writeFileSync(dir+key+'.result.json',JSON.stringify({receipt:r,final:v},null,2)+'\n')
  const [header,...rows]=read(key+'.csv').trim().split(/\r?\n/)
  if(recipe.scene!==r.task||r.task!==plan.id||recipe.tick!==rows.length-1)throw Error('档案与记录不匹配 '+key)
  const keys=header.split(','),fields=['opElapsed','opX','opZ','opEnergy','opSpeed','opIndex','opSamples','opValue','opState','opForce','opTravel','y','opTotal','opAge','opRound',plan.platform==='uav'?'temperature':'maxTemp',plan.platform==='uav'?'soc':'battery','compaction','waveEnergy']
  const cols=fields.map(k=>keys.indexOf(k))
  if(cols.includes(-1))throw Error('字段缺失 '+key)
  const data=rows.map(line=>{
   const cells=line.split(',')
   return cols.map(i=>cells[i]===''?null:+(+cells[i]).toFixed(5))
  })
  const double=suffix==='-double',name=plan.title+(double?' · 连续两轮':suffix==='-revisit'?' · 记忆停车点':suffix?' · 热源对照':'')
  const note=plan.platform==='quadruped'?'最高表观温度在阀组 0'+(2+v.opHot)+'，复测 '+v.mean3.toFixed(2)+' °C。阈值 '+recipe.values.threshold+' °C，'+(v.opAlarm?'两次均超限。':'未触发报警。'):
   plan.platform==='humanoid'?'按压峰值 '+v.opPeak.toFixed(2)+' N。触板行程达到 7 mm 并持续 0.22 s，回落到 2 mm 以内且收臂才计为复位。':
   plan.platform==='usv'?'坡段两次声测斜距相差 '+v.opRepeat.toFixed(1)+' mm，包含水面、船体姿态和测站偏移的影响。':
   plan.platform==='ugv'?(suffix==='-revisit'?'返程瞄准去程导航估计的停车点。相同停车点也不能保证四条轮迹完全重合。':'交替测线驻车，四轮均承重后才采样。读数由轮下土体模型计算，尚无实物校准。'):
   v.opGates+' 道航门均通过。投影宽度由标板四角的相机几何计算，返航从航门上方通过。'
  cards.push({key,r,recipe,data,brief:plan.brief,name,kind:plan.platform,digits:plan.digits,note:r.fault||note})
  lines.push('| '+[plan.code,name,r.completed+'/'+r.expected,r.elapsed_s.toFixed(2),r.distance_m.toFixed(2),r.positiveEnergy_Wh.toFixed(3),r.acceptedSamples,
   '[重演]('+key+'.json) · [全程]('+key+'.csv) · [节点]('+key+'.stations.csv) · [结果]('+key+'.result.json)'].join(' | ')+' |')
 }
}
lines.push('','四足对照将热负荷从阀组 03 移到 02，阈值由 50 °C 改为 75 °C。无人车对照使用去程的导航观测修正返程停车点。','',
 '用「读取实验 → 从文件读取」导入重演 JSON 后，引擎会从初值重新计算。单轮以 30 Hz 记录，两轮以 10 Hz 记录，节点时刻取自原控制周期。样本只统计验收窗口中的独立观测，能量统计范围因平台而异。','',
 '运行 `npm.cmd run missions` 重算案例并生成本页。这里的设计工况只检验程序行为，未进行现场标定。','')
writeFileSync(dir+'README.md',lines.join('\n'))
const template=readFileSync('scripts/mission-board.html','utf8')
writeFileSync(dir+'index.html',template.replace('/*RECORDS*/',()=>JSON.stringify(cards).replaceAll('<','\\u003c')))
console.log('Generated '+dir+'index.html with '+cards.length+' records')
