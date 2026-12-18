import {readFileSync,writeFileSync} from 'node:fs'
import {readRecipe} from '../src/exchange/transfer.ts'
import type {edgeRun} from './edge-run.ts'

type Trace=ReturnType<typeof edgeRun>
const data:Record<string,Trace>={}
const rows=['# 前缘感知与停步 · 仿真对照','','[打开交互回放](index.html) · 两机各 2 次、8 秒运行、输出 240 Hz、图示 30 Hz。两组对照只改变保护开关。启用时，在第一帧测距到达前会等待。停步判断只读取离散传感器数据。数值为特定初值与噪声种子的仿真输出。','',
'| 机型 | 保护 | 首次确认 s | 触发 s | 触发后最大基座前移 m | 最小质心前缘余量 m | 首次越界 s | 首次倾倒 s | 最大倾角 ° | 数据 |',
'|---|---|---:|---:|---:|---:|---:|---:|---:|---|']
const stamp=(x:number)=>x<0?'—':x.toFixed(4)
const range=['','## 测距输出误差','','| 机型及开关 | 纳入帧数 | MAE m | RMSE m | 最大绝对误差 m |','|---|---:|---:|---:|---:|']
for(const id of ['quadruped','humanoid']){
 const label=id==='humanoid'?'H-24':'K-12'
 let params=''
 for(const key of ['on','off']){
  const name=id+'-'+key,dir='reports/edge/'+name
  const trace:Trace=JSON.parse(readFileSync(dir+'.trace.json','utf8'))
  const r=JSON.parse(await readRecipe(new Blob([readFileSync(dir+'.json','utf8')]))) as import('../src/experiments/lab.ts').Recipe
  const {summary:s,history:h}=trace
  const ref=JSON.stringify({...r.values,protect:0})
  if(params&&params!==ref)throw Error(name+' 参数不一致')
  params=ref
  if(r.scene!==id||r.hz!==240||r.tick!==1920||!!r.values.protect!==(key==='on')||h.length!==241||readFileSync(dir+'.csv','utf8').trim().split('\n').length!==1922)throw Error('记录长度或工况错误 '+name)
  if(h.some((f,i)=>Math.abs(f.t-i/30)>1e-6||!Number.isFinite(f.cx+f.cy)||f.joints.length!==trace.links.length||f.beams.length>21))throw Error('投影状态错误 '+name)
  if(s.protect){
   if(s.trigger_s<=s.firstSeen_s||s.smallestComMargin_m<=0||s.fall_s>=0||Math.abs(s.finalSpeed_m_s)>.03)throw Error('临边保护工况超界 '+name)
  }else if(s.fall_s<=s.comCrossing_s||s.comCrossing_s<0||s.trigger_s>=0)throw Error('未保护工况未重现失稳 '+name)
  const status=s.protect?'开':'关'
  rows.push('| '+[label,status,stamp(s.firstSeen_s),stamp(s.trigger_s),s.protect?s.afterStop_m.toFixed(4):'—',s.smallestComMargin_m.toFixed(4),stamp(s.comCrossing_s),stamp(s.fall_s),s.maxTilt_deg.toFixed(2),'[重演]('+name+'.json) · [CSV]('+name+'.csv)'].join(' | ')+' |')
  const n=s.rangeCount
  range.push('| '+[label+' '+status,n,(s.rangeAbsoluteSum_m/n).toFixed(4),Math.sqrt(s.rangeSquaredSum_m2/n).toFixed(4),s.maxAbsolute_m.toFixed(4)].join(' | ')+' |')
  data[name]=trace
 }
}
rows.push('','余量为平台尽头 X 减质心 X，和侧向边距独立。正值表示尚未越过前缘。倾倒判据是基座相对竖直方向首次达到 62°。触发后前移量为触发后各时刻基座 X 相对触发时估计 X 的最大增量，含追踪误差与延迟。H-24 的末帧仍有较大速度，不能据此推断跌落后已静止。',...range,'','使用每个扇扫帧首次有确认值、尚未倾倒、前缘估计非负时的输出。比较同一输出时刻的基座真值余量。估计保留最后有支承的采样点并取历次确认值的下界，含有方向性保守偏差。协议未以实物校准，不应将这些距离作为安全限值。','','## 重演','','将相应 JSON 存档载入程序即可从初始条件复算。命令行执行 npm.cmd run edge 会重建四组数据与离线 HTML。报告按钮在本地打开 CSV 或存档。扇扫未模拟粉尘、多径、反射率或机体遮挡。缺测、迟到和姿态变化可能造成漏检或误停。')
const html=readFileSync('scripts/edge-view.html','utf8').replace('__EDGE_DATA__',()=>JSON.stringify(data))
writeFileSync('reports/edge/index.html',html)
writeFileSync('reports/edge/README.md',rows.join('\n')+'\n')
console.log('Wrote reports/edge/index.html and four matched records')
