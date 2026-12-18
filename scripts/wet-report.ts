import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import type {WetResult} from './wetbed.ts'
const {groups,sha256}=JSON.parse(readFileSync('.local/wetbed.json','utf8')) as {groups:{depth:number;frames:{time:number;sample:number[][]}[]}[];sha256:string}
const jobs=Array.from({length:6},(_,i)=>JSON.parse(readFileSync('reports/runs/wetbed/'+i+'.json','utf8')) as WetResult)
const fmt=(x:number)=>x.toFixed(3)
const summary=jobs.map(({frames,...meta})=>{
 assert.equal(meta.source,sha256)
 return {...meta,frames:frames.map(f=>({...f,lines:undefined}))}
})
const display=[2,5,0,3].map(i=>{
 const m=jobs[i]
 const g=groups.find(g=>g.depth===m.depth)!
 return {stats:summary[i],snapshots:m.frames.map((f,j)=>{
  const ref=g.frames[j]
  assert.equal(ref.time,f.time);assert.equal(ref.sample.length,f.direct.count)
  return {time:f.time,segments:f.lines.map(l=>l.map(x=>Math.round(1e5*x)/100)),points:ref.sample.map(p=>p.map(x=>Math.round(1e5*x)/100))}
 })}
})
writeFileSync('reports/wetbed.json',JSON.stringify({sha256,summary,display})+'\n')
const doc=['# 湿底闸门试验 · 二维水面截线','',
 '[SPHERIC Test 05](https://www.spheric-sph.org/tests/test-05)，Jánosi 等物理试验，Crespo 公开标注。见[对照前写定的协议](../reference/WETBED_PROTOCOL.md)，[核算摘要及绘图数据](wetbed.json)。18 mm 共 7 帧 490 点，38 mm 共 8 帧 495 点。用于绘图的坐标保留至 0.01 mm，评分使用输入坐标和未作文本舍入的截面。','',
 '以 1.5 m/s 匀速提升闸门，零厚、无剪切。瞬放工况在初始时不设闸门。二维不可压缩水和气体，初始重力柱静止，假定空气可越过 0.18 m 高的闸门上方连通口。封闭外边界，格距 7.6 mm 情况将域长、域高、连通口的离散位置取最接近的整格。','',
 '## 合并全部时刻','',
 '正向距离取标注点到最近计算截线，反向距离按预测轮廓弧长加权，仅统计拍摄窗口内的可见部分。形状可多值，距离是二维欧氏距离。各列长度以 mm 表示，闸门速度以 m/s 表示。每个测点权重相同。','',
 '| 水深 | 闸门 | Δx | 槽长 m | 正 MAE | 正 RMSE | 正 P95 | 正最大 | 反 MAE | 反 RMSE | 反 P95 | 反最大 | 步数 | 体积漂移 | 总计 s |',
 '|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...summary.map(s=>'| '+[s.depth,s.speed||'瞬放',s.dx*1000,fmt(s.dx*s.dimensions[0]),...[s.direct,s.reverse].flatMap(a=>[a.mae,a.rmse,a.p95,a.max].map(fmt)),s.steps,s.drift.toExponential(2),fmt(s.ms*.001)].join(' | ')+' |'),'',
 '在 18 mm 组，网格加密后正向 RMSE 下降，但反向 RMSE 略升。5 mm 计算在瞬放和指定开闸下的正向 RMSE 接近，反向 RMSE 有差异。延长截断区几乎不改变当前观测窗口内的合并距离。38 mm 组没有调参。卷浪位置及厚度仍有可见差异。该比较不能给出壁面接触面积的实测误差。','',
 '## 固定设置的逐帧结果','',
 '| 水深 mm | t s | 点数 | 正 MAE | 正 RMSE | 正最大 | 反 RMSE | 反最大 | 底面接触长度 m |',
 '|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...[summary[2],summary[5]].flatMap(s=>s.frames.map(q=>'| '+[s.depth,q.time,q.direct.count,...[q.direct.mae,q.direct.rmse,q.direct.max,q.reverse.rmse,q.reverse.max,q.bottom].map(fmt)].join(' | ')+' |')),'',
 '用 Python 运行 `reference/wetbed.py` 校验本地原始包或下载后核验。执行 `node scripts/wetbed.ts` 积分 6 组，最后 `node scripts/wet-report.ts` 写出本报告。脚本可传 0 至 5 的工况编号分段复算。计时不含数据提取与报告生成，不能作为实时帧率。','']
writeFileSync('reports/wetbed.md',doc.join('\n'))
