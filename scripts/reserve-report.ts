import {readFileSync,writeFileSync} from 'node:fs'
import type {Voyage} from './shoal.ts'

const data=JSON.parse(readFileSync('reports/reserve.json','utf8')) as {runs:Voyage[]}
const pairs=data.runs.filter(q=>q.policy===3).map((a,i)=>{
 const b=data.runs[i*2+1]
 if(a.label!==b.label||b.policy!==4||b.p.seed!==a.p.seed)throw Error('Mismatched pairs')
 return {a,b}
})
const rows=pairs.slice(0,16)
const ok=(q:Voyage)=>q.samples.some(x=>x[1]>=3)&&q.stats.cause===1&&!q.impact&&q.min>=.11
const n=(x:number,k=3)=>x.toFixed(k)
const mean=(a:number[])=>a.reduce((t,r)=>t+r,0)/a.length
const table=(a:(string|number)[])=>'| '+a.join(' | ')+' |'
const body=['# 动态预留与失压反馈复验','',
 '按[固定方案 6c05574](../reference/RESERVE_PROTOCOL.md)复算。策略 3 只用固定预留和局部拟合散布，策略 4 增加仪器噪声与实测竖直运动余量，并利用独立采样的电压做低压保护。所有航次均为合成水槽实验。见[原记录](shoal.md)和[第二批曲线及事件](reserve.json)。','',
 '## 独立的 16 组设计工况','',
 '| 策略 | 同时达标 | 碰撞 | 平均最小净空 mm | 平均末端 X m | 平均末端横差绝对值 m | 平均能耗 Wh |',
 '|---|---:|---:|---:|---:|---:|---:|']
for(const k of ['a','b'] as const){
 const set=rows.map(p=>p[k])
 body.push(table([set[0].policy,set.filter(ok).length+' / '+set.length,set.filter(x=>x.impact).length,
  n(1000*mean(set.map(q=>q.min)),2),n(mean(set.map(q=>q.stats.x))),n(mean(set.map(q=>Math.abs(q.stats.z)))),n(mean(set.map(q=>q.stats.wh)))]))
}
const positive=rows.filter(({a,b})=>!ok(a)&&ok(b)),negative=rows.filter(({a,b})=>ok(a)&&!ok(b))
body.push('','正向变化 '+positive.length+' 组，反向 '+negative.length+' 组。要求到过 X ≥ 3 m、测深触发驻停、无碰撞且实测最小净空 ≥ 110 mm。相对更早地驻停可能减少有效测区，故同时列出航程。','',
 '## 失压挑战与已见工况','')
const off=pairs.filter(q=>q.a.set==='失压')
body.push('六次左桨失压，按 3 / 4 排列。触底 '+off.filter(t=>t.a.stats.jn>1e-6).length+' / '+off.filter(t=>t.b.stats.jn>1e-6).length+
 ' 次，任意碰撞 '+off.filter(t=>t.a.impact).length+' / '+off.filter(t=>t.b.impact).length+' 次。最低净空可能差于原控制。故障时不再要求接近，只评估减速、触底和横漂。','',
 '| 组别 | 失压时刻 s | 检出延迟 ms | 触底冲量 N·s | 标杆冲量 N·s | 末端横差 m | 峰值横差 m |',
 '|---|---:|---:|---:|---:|---:|---:|')
for(const {a,b} of pairs.slice(16)){
 const loss=b.switches?.[0]?.[0]
 const pair=(f:(q:Voyage)=>number)=>n(f(a))+' / '+n(f(b))
 body.push(table([a.label,loss??'—',loss&&b.detected>=0?n(1000*(b.detected-loss),1):'—',pair(t=>t.stats.jn),pair(t=>t.rail),pair(t=>t.stats.z),pair(t=>t.side)]))
}
body.push('','## 同步明细','',
 '| 序列 | 种子 | 最低净空 3 / 4 mm | 末端 X 3 / 4 m | 末端 Z 3 / 4 m | 最大额外余量 mm | 耗电 3 / 4 Wh | 同时达标 3 / 4 |',
 '|---|---:|---:|---:|---:|---:|---:|---|')
for(const {a,b} of pairs){
 const pair=(f:(q:Voyage)=>number,k=3)=>n(f(a),k)+' / '+n(f(b),k)
 body.push(table([a.label,a.p.seed??129,pair(q=>1000*q.min,2),pair(q=>q.stats.x),pair(q=>q.stats.z),n(b.extra,1),pair(q=>q.stats.wh),a.set==='复验'?(ok(a)?'✓':'×')+' / '+(ok(b)?'✓':'×'):'—']))
}
body.push('','本组统计没有给出外场适用概率。单桨不能同时控制纵向力与艏向，低压检测不能发现有电且转速失常的推进器。真实试航、强横浪、短时间内不可逆的触底仍需单独测量。')
writeFileSync('reports/reserve.md',body.join('\n')+'\n')
console.log(body.slice(5,15).join('\n'))
