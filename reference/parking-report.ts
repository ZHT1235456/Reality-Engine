import {readFileSync,writeFileSync} from 'node:fs'
import type {trial} from './survey.ts'
const f=(x:number,n=4)=>x.toFixed(n)
const row=(cells:(number|string)[])=>'| '+cells.join(' | ')+' |'
export function publish(t:ReturnType<typeof trial>[]){
 const sweep=t.filter(x=>x.label.startsWith('噪声种子'))
 const error=sweep.map(x=>x.driving.miss),mean=error.reduce((a,b)=>a+b)/sweep.length
 const sd=Math.sqrt(error.reduce((s,x)=>s+(x-mean)**2,0)/(sweep.length-1))
 const lines=['# R-620 · 观测时延、定位与自主停车','',
 '复算命令 `node scripts/survey.ts`。共 '+t.length+' 项，包含 [输入与操作时标](../data/survey-batch.json) 和额外的 '+sweep.length+' 个种子，逐项完整初值与误差分母见 [机器可读结果](survey.json)。所有距离误差均相对模拟几何真值，独立实车实验待做。','',
 '## 闭环运动','',
 '纵向速度大于 0.5 m/s 时统计平面定位 RMSE。异步 GNSS 保留采样坐标与原始延迟，空缺时跳过。横向位置与速度取末帧，间距按防撞梁领先表面计算，未设墙的工况留空。碰撞列为累计法向冲量。停车指控制器进入保持状态。','',
 '| 工况 | s | 估计 RMSE m | 原始 GNSS RMSE m | 横向 m | 末速 m/s | 间距 m | 停车 | 冲量 N·s | 最大水膜 mm |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
 for(const r of t){
  if(r.label.startsWith('噪声种子'))continue
  const {nav:n,driving:d}=r
  lines.push(row([r.label,r.seconds,n.estimate.n?f(n.estimate.rmse):'—',n.raw.n?f(n.raw.rmse):'—',f(d.z),f(d.finalSpeed),r.recipe.values.wall?f(d.trueGap):'—',d.parked?'是':'否',f(d.wallImpulse,2),f(r.climate.maxFilm,3)]))
 }
 lines.push('','## 控制与传感器','',
 '车辆仅用未配准的原始测距点和传感器状态估计做跟线、观测距离限速、制动。没有地图、碰撞体 ID 或真值姿态输入。弱反射与浓雾可导致失去前方地面回波。限速工况的低速或提前停下仍然可能妨碍任务。未证明安全停车。','',
 '| 工况 | 图像帧 | 扫描圈 | 丢圈 | 有效点 % | 量程 MAE mm | RMSE mm | 最长 GNSS 数据龄 s | 拒绝更新 | 定位重算 | 每步墙钟 ms |',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
 for(const r of t){
  if(r.label.startsWith('噪声种子'))continue
  const l=r.laser,n=r.nav
  lines.push(row([r.label,r.camera.images,l.scans,l.drops,l.reference?f(l.n/l.reference*100,1):'—',l.n?f(1000*l.mae,2):'—',l.n?f(1000*l.rmse,2):'—',f(n.lag),n.rejects,n.rewinds,f(r.ms/r.steps,3)]))
 }
 lines.push('','扫描有效率的分母是 25 m 内命中参照几何的束数。抵达步数预测为向上取整的可用时刻，时钟浮点容差 1e−8 步。全部工况最大差 '+Math.max(...t.map(r=>r.arrival.max))+' 步，非因果包 '+t.reduce((a,r)=>a+r.bad,0)+' 个。路面水量收支最大残差 '+Math.max(...t.map(r=>r.climate.imbalance)).toExponential(4)+' mm。每步计时包括构建、传感、动力学及误差统计分摊。','',
 '## 双目测距的可用范围','',
 '六种成像配置的采集时间、路线和发动机设定一致。新起距使用另一面墙位置、横向偏移、速度、随机种子。焦距等于半幅宽，基线 94 mm。有效像素同时有几何参考和非零测量。有效率分母不含空背景。空背景误测率的分母为未击中参照几何的像素，按整段累加。MAE 仅含有效像素。','',
 '| 工况 | 空背景误测 % | 轴深 m | 参考像素 | 有效率 % | MAE mm | RMSE mm | 最大 m | 等效视差 MAE px | 超过 1 px % |',
 '|---|---:|---|---:|---:|---:|---:|---:|---:|---:|')
 for(const index of [15,11,16,18,17,19,22]){
  const r=t[index]
  for(const b of r.camera.bands){
   const d=b.depth
   lines.push(row([r.label,b===r.camera.bands[0]?f(r.camera.falseRate*100,2):'',b.range,b.reference,f(b.coverage*100,2),
    ...(!d.n?Array(5).fill('—'):[f(1000*d.mae,2),f(1000*d.rmse,2),f(d.max),f(b.px.mae,3),f(b.bad1*100,2)])]))
  }
 }
 lines.push('','距离超过双目相机基线与像素焦距之积所对应的一像素距离时，绝对深度对亚像素匹配极为敏感。筛选使用图像局部水平亮度差和估计视差，无法消除重复纹理、空白区域和遮挡边缘的误配。主动测距的等效视差仅用于同尺度比较。实景双目留出另见 [Middlebury 2003](stereo.md)。','',
 '## 种子敏感性与时间步','',
 '低分辨率主动相机，停车测距只使用激光雷达。'+sweep.length+' 个种子，7 s 时相对 0.65 m 目标的有符号误差均值 '+f(1000*mean,2)+' mm，样本标准差 '+f(1000*sd,2)+' mm，范围 ['+f(1000*Math.min(...error),2)+', '+f(1000*Math.max(...error),2)+'] mm。'+sweep.filter(r=>r.driving.parked).length+' 次进入保持，'+sweep.filter(r=>r.driving.wallImpulse>0).length+' 次碰壁。样本仅描述所设噪声模型的传播。','',
 '控制器使用有延迟的多速率观测，采样和阈值会造成非单调变化。相对 480 Hz 的末帧间距差，120 Hz 为 '+f(1000*Math.abs(t[0].driving.trueGap-t[21].driving.trueGap),2)+' mm，240 Hz 为 '+f(1000*Math.abs(t[20].driving.trueGap-t[21].driving.trueGap),2)+' mm。此处 120 Hz 使用较大主动图像，图像只用于观测，对控制输入没有影响。','')
 const old:{seed:number;error:number}[]=JSON.parse(readFileSync('data/parking-design.json','utf8')).misses
 const mae=(e:number[])=>e.reduce((a,b)=>a+Math.abs(b),0)/e.length
 const held=t.filter(x=>x.label.startsWith('留出组合'))
 lines.push('## 近端聚类与改动检验','',
  '开发集的旧版选择每列最靠近的相邻双回波，取跨列最小值，停车门槛 12 mm。新版按每列近端 75 mm 范围内的全部同簇回波做算术平均，再选最靠近的一列，停车门槛 6 mm。两个改动同时引入。对照为仿真开发记录，原始误差见 [JSON](../data/parking-design.json)。','',
  '固定 '+sweep.length+' 个种子的平均绝对停车偏差从 '+f(mae(old.map(v=>v.error))*1000,2)+' mm 变为 '+f(mae(error)*1000,2)+' mm。','',
  '新增 '+held.length+' 组种子、墙距、目标速度、横向偏移、噪声与测距延迟组合，在以上改动后运行。末帧间距 MAE '+f(mae(held.map(v=>v.driving.miss))*1000,2)+' mm，最大绝对偏差 '+f(Math.max(...held.map(v=>Math.abs(v.driving.miss)))*1000,2)+' mm，'+held.filter(v=>v.driving.parked).length+' 组进入保持，'+held.filter(v=>v.driving.wallImpulse>0).length+' 组碰壁。所有末帧均纳入统计，包含未进入保持的情况。','')
 writeFileSync('reports/survey.md',lines.join('\n'))
}
