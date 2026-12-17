import {readFileSync,writeFileSync} from 'node:fs'
import type {Voyage} from './shoal.ts'
const {runs}=JSON.parse(readFileSync('reports/shoal.json','utf8')) as {runs:Voyage[]}
const at=(set:string)=>runs.filter(q=>q.set===set)
const pairs=at('留出'),field=at('工况'),bad=at('干预'),temp=at('温盐')
const n=(v:number,k=3)=>v.toFixed(k)
const mean=(a:number[])=>a.reduce((q,v)=>q+v,0)/a.length
const count=(a:Voyage[],f:(q:Voyage)=>boolean)=>a.filter(f).length
const approach=(q:Voyage)=>q.samples.some(r=>r[1]>=3)&&q.stats.cause===1&&!q.impact
const centered=(q:Voyage)=>!q.impact&&q.min>=q.reserve*.001
const row=(a:(number|string)[])=>'| '+a.join(' | ')+' |'
function sections(q:Voyage[]){
 return ['| 工况 | 末端 X / Z m | 最低净空 mm | 估计 MAE mm | 测高 RMSE mm | 触底 N·s | 标杆 N·s | 驻停信号 s | Wh |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...q.map(t=>{
   const s=t.stats
   return row([t.label,n(s.x)+' / '+n(s.z),n(t.min*1000,2),t.estimate.mae===null?'—':n(t.estimate.mae*1000,2),
    s.beamCount?n(s.vertical,2):'—',n(s.jn,2),n(t.rail,2),s.t<0?'—':n(s.t)+(s.cause===1?' 声':' 光'),n(s.wh)])
  })].join('\n')
}
const header=['# M-140S 数值水槽 · 浅滩与泊位','',
 '按 [7703305 中的独立方案](../reference/SHOAL_PROTOCOL.md)运行 62 个航次。第八阶段的设计比较，尚无对应双体艇和测深阵列的实艇数据。查看[逐航次输入与曲线](shoal.json)、[温盐物性](water.md)和[不同船型的实航对照](maneuvers.md)。','',
 '## 16 对此前未试跑的设置','',
 '| 闭环 | 触底 | 发生碰撞 | 触发测深并接近成功 | 无碰撞且净空达标 | 平均最低净空 mm | 平均末端横差绝对值 m | 平均电耗 Wh |',
 '|---|---:|---:|---:|---:|---:|---:|---:|']
for(const p of [1,3]){
 const a=pairs.filter(t=>t.policy===p)
 if(a.length!==16)throw Error('Expected 16 matched records')
 header.push(row([p===1?'仅跟线':'测深与雷达',count(a,q=>q.stats.jn>1e-6),count(a,q=>q.impact),p===1?'不适用':count(a,approach),
  count(a,centered),n(mean(a.map(q=>q.min*1000)),2),n(mean(a.map(q=>Math.abs(q.stats.z)))),n(mean(a.map(q=>q.stats.wh)))]))
}
const z=field[0],f=bad[3]
const lines=[...header,'',
 '技术目标是竖直净空至少 110 mm。未触底仍可能低于目标。仅跟线时也计算每一帧回波，但控制器不使用它。故障试验单列。航次使用组合变化，不能据表中相关性反推单个因素的因果效应。','',
 '## 可在界面重建的工况','',sections(field),'',
 '默认风浪工况共收到 '+z.pings+' 帧、'+z.stats.beamCount+' 束。位置和姿态来自模拟 GNSS 天线中点与姿态仪。单束测高比较发射点投射的对应回波，净空误差还包含导航外推、局部平面近似、整船支点变化和接收延迟。','',
 '## 故障和边界试验','',sections(bad),'',
 '在 t = 3 s 切断左推进支路后，虽然 '+n(f.stats.t)+' s 发出测深驻停信号，仍于 '+n(f.stats.hit)+' s 触底。横浪算例最低净空仅 '+n(bad[7].min*1000,1)+' mm。雷达丢包试验只对应单一种子，期间仍可能有有效帧。无有效测量时不报告零误差。','',
 '## 均匀水柱中的理想温盐和横流补偿','',
 '| 温度 °C | 实用盐度 | 真实声速 m/s | 固定 1500 m/s 的测高 RMSE mm | 已知温盐、流速 RMSE mm | 修正后高程偏差 mm |',
 '|---:|---:|---:|---:|---:|---:|',
 ...temp.filter((_,i)=>i%2===0).map((a,i)=>{
  const b=temp[2*i+1]
  return row([a.p.temperature,a.p.salinity,n(a.stats.water),n(a.stats.vertical),n(b.stats.vertical,4),n(b.stats.bias,4)])
 }),'',
 '传播和修正共享水槽真值参数。这一结果检验时间、坐标及反算一致性，不能作为仪器精度声明。关闭噪声后还保留 GNSS 与姿态仪时延。浅滩形状没有反馈到入射波色散，水体没有声线折射、海床散射强度标定、多径和含气衰减。','',
 '## 配对明细','',sections(pairs),'',
 '通过 node scripts/shoal.ts、node scripts/shoal-report.ts、node scripts/hydro-summary.ts 重建。第一项默认三个工作线程。报告按 10 Hz 存图，完整测量可通过重放指定参数与命令后导出。']
writeFileSync('reports/shoal.md',lines.join('\n')+'\n')
