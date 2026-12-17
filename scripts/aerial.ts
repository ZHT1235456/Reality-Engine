import {writeFileSync,readFileSync} from 'node:fs'
import {fly,type Case} from '../reference/navigation.ts'
const jobs:Case[]=JSON.parse(readFileSync('data/aerial-batch.json','utf8')),base=jobs.length
for(const seed of [7,11,19,23,31,43,59,71,83,109,137,163,193,229,311,347]){
 jobs.push({...jobs[0],label:'联合定位 · '+seed,params:{...jobs[0].params,seed}})
}
const path='reports/aerial.json',reuse=process.argv.includes('--reuse')
const table:ReturnType<typeof fly>[]=reuse?JSON.parse(readFileSync(path,'utf8')).table:jobs.map(j=>{
 const t=fly(j)
 console.log(j.label,t.position.rmse,t.endpoint,t.nees,t.ms.toFixed())
 return t
})
if(table.length!==jobs.length)throw Error('Unexpected row count')
if(!reuse)writeFileSync(path,JSON.stringify({node:process.version,jobs,table},null,1)+'\n')
const stats=(items:number[])=>{
 const n=items.length,mean=items.reduce((s,x)=>s+x,0)/n
 return {mean,sd:Math.sqrt(items.reduce((s,x)=>s+(x-mean)**2,0)/(n-1)),min:Math.min(...items),max:Math.max(...items)}
}
const ensemble=table.slice(base)
const pos=stats(ensemble.map(r=>r.position.rmse*1000)),end=stats(ensemble.map(r=>r.endpoint*1000))
const f=(x:number)=>x.toFixed(2)
const summary=(s:typeof pos)=>f(s.mean)+' ± '+f(s.sd)+' mm，范围 '+f(s.min)+' 至 '+f(s.max)+' mm'
const lines=['# Q-470 机载组合导航','','运行 `node scripts/aerial.ts`，按 [工况](../data/aerial-batch.json) 和 16 个额外种子重新计算。原始指标和 4 Hz 状态摘要见 [aerial.json](aerial.json)。位置估计相对数值质心，姿态用相对四元数的主旋角。计分从 1 s 起，统计至该组末帧。末偏为真值到当前飞控目标的三维距离。功耗积分包括机载套件和电调，不含内阻发热。','','| 工况 | s | 位置 RMSE / mm | 速度 RMSE / mm/s | 姿态 RMSE / ° | 末偏 / mm | 均值 NEES | 2σ 内 / % | 拒绝 | 电能 / Wh | 单步 / ms |','|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for(const r of table.slice(0,base))lines.push('| '+[r.label,r.seconds,f(r.position.rmse*1e3),f(r.velocity.rmse*1e3),f(r.attitude.rmse),f(r.endpoint*1e3),f(r.nees),f(100*r.inside2),r.rejected,f(r.energy/3600),(r.ms/r.steps).toFixed(3)].join(' | ')+' |')
const blackout=table.find(x=>x.label==='基站间歇')!
const delayed=table[4],late=table[5]
const fine=table.find(x=>x.hz===960)!.log
const rms=(idx:number)=>{
 const tr=table[idx].log
 return 1e3*Math.sqrt(tr.reduce((s,r,i)=>s+(r.x-fine[i].x)**2+(r.y-fine[i].y)**2+(r.z-fine[i].z)**2,0)/tr.length)
}
lines.push('','## 延迟、中断和重复性','',
 '卫星延迟 300 ms 时回溯与按抵达时刻融合的位置误差比为 '+(delayed.position.rmse/late.position.rmse).toFixed(4)+'。两次飞行使用相同噪声种子，估计反馈推动不同的真实运动，不能作为同一条轨迹的离线滤波器对比。',
 '',
 '仅用基站时在 1 s 关闭、4 s 恢复。估计峰差 '+f(blackout.position.max*1e3)+' mm，末帧 '+f(blackout.positionEnd*1e3)+' mm。中断命令只阻止未来采样，延迟中的样本继续传输。测距新息按各自融合前的标签位置计算，同时间按编号逐个校正。',
 '',
 '联合定位 16 次独立设种试算，位置 RMSE 的样本均值与样本标准差为 '+summary(pos)+'。末偏为 '+summary(end)+'。这些样本只表征所设仪表噪声，未包含模型偏差或现实世界分布。',
 '',
 '理想仪表下，以 960 Hz 数值轨迹为细步长参照，在 4 Hz 时标比较质心真值。240 与 480 Hz 三维位置均方根差为 '+f(rms(1))+' 和 '+f(rms(table.findIndex(r=>r.hz===480)))+' mm。离散采样和传输延迟量化也随步长变化，不能从这两个差值直接推断积分阶。',
 '',
 '位置 NEES 使用质心误差与含姿态交叉项的 3×3 协方差求马氏距离平方。2σ 栏统计马氏距离不超过 2 的帧占比。各帧高度相关，未做独立样本卡方假设或覆盖率保证。低 NEES 可能反映先验偏宽。成像与雷达只观察环境。未提供图像或真值给飞控。惯性与测距误差、气压基准、简化磁场、安装几何、飞行器气动和功耗未按该整机实测校准。单步耗时含观测与计分，未含图形、文件导出或完整回放复制。')
writeFileSync('reports/aerial.md',lines.join('\n')+'\n')
