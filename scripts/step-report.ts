import {readFileSync,writeFileSync} from 'node:fs'
import type {trial} from './steps.ts'
type Run=ReturnType<typeof trial>
const file=(key:string)=>JSON.parse(readFileSync('reports/'+key+'.json','utf8')) as Run[]
const rows=file('stair'),search=file('step-search')
const pass=(d:Run[])=>d.filter(r=>r.success).length
const avg=(d:Run[],f:(q:Run)=>number,digits=3)=>d.length?(d.reduce((v,r)=>v+f(r),0)/d.length).toFixed(digits):'—'
const line=(d:Run[])=>[pass(d)+' / '+d.length,d.filter(r=>r.tripped).length,d.filter(r=>r.fall>=0).length,avg(d,q=>q.tilt,1),avg(d,q=>q.exchange,2),avg(d,q=>q.planError,2),avg(d,q=>q.Wh,4)].join(' | ')
const report=[
 '# H-24 · 测距反馈和双足跨阶',
 '',
 '本轮 [方案](../reference/STAIR_PROTOCOL.md) 在保留工况运行前已固定于 eb439a7。结果属于设计模型上的数值实验，未与 H-24 实体标定。完整数据见 [搜索记录](step-search.json) 和 [逐例结果](stair.json)。',
 '',
 '## 跨工况复核',
 '',
 '每例运行 8 s。通过条件为至少前进 1.65 m、无保护且无跌倒。骨盆 30 指将控制器目标降低 30 mm。均值包含后续跌倒，功耗与倾角不能单独用作通过判据。立面项为足垫附近法向满足 |nₓ| > 0.3 时水平力绝对值之和的时间积分，采用 240 Hz 输出步末采样，包含拐角处切向力。预瞄误差在 0.5–4 s 有高程新帧时取平均，按各自运动轨迹评分。',
 '',
 '|组别|反馈配置|通过|保护|跌倒|平均峰倾角 °|立面 N·s|预瞄 MAE mm|母线 Wh|',
 '|---|---|---:|---:|---:|---:|---:|---:|---:|',
]
for(const group of new Set(rows.map(r=>r.series))){
 const d=rows.filter(r=>r.series===group)
 for(const key of new Set(d.map(r=>r.group)))report.push('| '+group+' | '+key+' | '+line(d.filter(r=>r.group===key))+' |')
}
report.push('','## 配对明细','','|组别|位置 m|高度 mm|种子|前 / 后|通过|首次跌倒 s|末位移 m|母线 Wh|',
 '|---|---:|---:|---:|---|---|---|---|---|')
const pairs=(series:string)=>rows.filter(q=>q.series===series).reduce<Run[][]>((p,q,i)=>{
 if(!(i%2))p.push([])
 p.at(-1)!.push(q)
 return p
},[])
const tally:string[]=[]
for(const group of new Set(rows.map(r=>r.series))){
 const d=pairs(group),both=d.filter(a=>pass(a)===2)
 if(!d.length||d.some(p=>p.length!==2||p[0].params.seed!==p[1].params.seed||p[0].params.rise!==p[1].params.rise))throw Error('Bad pairs')
 for(const pair of d){
  const {params:p}=pair[0]
  const join=(f:(q:Run)=>string)=>pair.map(f).join(' / ')
  report.push('| '+[group,p.firstStep??.61,p.rise,p.seed??193,join(q=>q.group),join(q=>q.success?'通过':'未过'),
   join(q=>q.fall<0?'—':q.fall.toFixed(3)),join(q=>q.x.toFixed(3)),join(q=>q.Wh.toFixed(4))].join(' | ')+' |')
 }
 tally.push('| '+[group,both.length,d.filter(([a,b])=>!a.success&&b.success).length,d.filter(([a,b])=>a.success&&!b.success).length,
  d.filter(a=>pass(a)===0).length,avg(both.map(a=>a[0]),q=>q.Wh,4),avg(both.map(a=>a[1]),q=>q.Wh,4)].join(' | ')+' |')
}
report.push('','仅在同一配对均通过时比较平均耗电，缺失显示为横线。反馈组前项为固定平面、后项为测得的高程，二者均安装相同传感器并采用降低的目标。其余组依次为原站姿和降低目标。',
 '','|组别|均通过|后项改善|后项退化|均失败|同过前项 Wh|同过后项 Wh|','|---|---:|---:|---:|---:|---:|---:|',...tally,
 '','降低目标在开发组和两个 60 mm 外推工况改善，但新位置与种子组合的通过数下降。新组不支持其总体优越性。即使地形预瞄误差只有数毫米，躯干速度、落脚跨距和接触相位仍会导致失稳。这里的位置与种子成对改变，不能据此分离两者的因果贡献。','',
 '## 开发搜索记录','',
 '每例至多 6 s，跌倒时停止，不与 8 s 平均功耗混算。下面用相同通过阈值复核。参数均为控制器输入，长度 m，时间比无量纲，frequency 为角频率 rad/s。',
 '','|代号|变更|通过 / 5|最大不可达量 mm|','|---|---|---:|---:|')
for(const key of new Set(search.map(r=>r.group))){
 const d=search.filter(q=>q.group===key)
 report.push('| '+[key,'`'+JSON.stringify(d[0].variation)+'`',pass(d),Math.max(...d.map(q=>q.reach*1000)).toFixed(2)].join(' | ')+' |')
}
report.push('','运行 `node scripts/steps.ts --development`、`node scripts/steps.ts`、`node scripts/step-report.ts`。','')
writeFileSync('reports/stair.md',report.join('\n'))
