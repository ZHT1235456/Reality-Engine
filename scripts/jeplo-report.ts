import {readFileSync,writeFileSync} from 'node:fs'
import type {LegReport} from './jeplo.ts'
import type {evaluate} from './registration.ts'

const leg=JSON.parse(readFileSync('reports/jeplo.json','utf8')) as LegReport
const scans=JSON.parse(readFileSync('reports/registration.json','utf8')) as ReturnType<typeof evaluate>[]
const line=(d:(string|number)[])=>'| '+d.join(' | ')+' |'
const fmt=(x:number,n=4)=>x.toFixed(n)
const label=(x:string)=>x==='Mask2'?'开发':x==='Stairs'?'主验证':'扩展'
const verdict=(ok:boolean,key:string)=>key==='Mask2'?'开发':ok?'通过':'未过'
const notes=[
 '# Go2 · 接触里程计与真实雷达定位',
 '',
 '本工程的独立算法对照用到 [JEPLO 数据集](https://huggingface.co/datasets/ASIG-Lab/JEPLO-Dataset) 的 Go2 机载采样、Livox 扫描和 Qualisys 动捕。[腿部协议](../reference/JEPLO_PROTOCOL.md) 由 bd5284b 固定，[配准协议](../reference/REGISTRATION_PROTOCOL.md) 由 73e8c3e 固定。两个开发集都是 Mask2。评估雷达前已经得到 Stairs 的接触里程计误差，数据关联见协议。以下数值由本工程计算，既非原论文的结果，也不能代替 K-12 的机构标定。',
 '',
 '## 参考记录',
 '',
 '|用途|序列|机载状态|动捕帧|间断次数|最长缺口 s|速度参考帧|同步前 / 后角速度残差 rad/s|',
 '|---|---|---:|---:|---:|---:|---:|---:|']
const raw:string[]=[],conditions:string[]=[],plots:string[]=[],lidar:string[]=[],speed:string[]=[],estimate:string[]=[]
for(const {meta:m,runs} of leg.out){
 const k=m.key,a=runs.find(r=>r.name==='split')!,b=runs.find(r=>r.name==='noRoll')!
 const ok=a.velocity.rmse<.15&&a.rpe1.rmse<.08&&a.velocity.rmse<b.velocity.rmse&&a.rpe1.rmse<b.rpe1.rmse
 notes.push(line([label(k),k,m.sensors,m.mocap,m.gaps,fmt(m.maxGap),a.velocity.n,fmt(m.gyro['0'])+' / '+fmt(m.gyro['-2'])]))
 raw.push(line([k,fmt(a.seconds,2),fmt(a.path,2),fmt(a.lost,2),fmt(a.velocity.mae),fmt(a.velocity.rmse),fmt(a.velocity.p95),fmt(a.velocity.max),fmt(a.rpe1.rmse),fmt(a.position.rmse),fmt(a.final),verdict(ok,k)]))
 for(const r of runs)conditions.push(line([k,r.name,fmt(r.velocity.rmse),fmt(r.speed.rmse),fmt(r.vertical.rmse),fmt(r.rpe1.rmse),fmt(r.planar.rmse),fmt(r.height.rmse),fmt(r.final),fmt(r.attitude.rmse,2)]))
 const trials=scans.filter(s=>s.key===k)
 const v=trials.find(s=>s.deskew)!,f=trials.find(s=>!s.deskew)!
 if(!v||!f)throw Error('Missing lidar evaluation for '+k)
 const c=v.table.leveled,p=v.table.nominal,r=f.table.leveled
 const pass=c.position.rmse<.25&&c.body1.rmse<.05&&c.position.rmse<p.position.rmse&&c.body1.rmse<p.body1.rmse
 const compare=(x:number,y:number)=>fmt(x)+' / '+fmt(y)
 lidar.push(line([k,c.position.n,fmt(c.seconds,1),compare(p.position.rmse,c.position.rmse),compare(p.body1.rmse,c.body1.rmse),fmt(c.rpe1.rmse),fmt(c.final),fmt(c.attitude.rmse,3),verdict(pass,k)]))
 speed.push(line([k,v.raw,v.used,v.scans,v.skipped,v.rejected,v.voxels,v.patches,v.support,fmt(v.cost.mean,2),fmt(v.cost.p95,2)]))
 plots.push(line([k,compare(r.position.rmse,c.position.rmse),compare(r.body1.rmse,c.body1.rmse),compare(r.angle1.rmse,c.angle1.rmse),compare(f.fit.mean,v.fit.mean)]))
 for(const [mode,t] of Object.entries(v.table))estimate.push(line([k,mode,fmt(t.position.mae),fmt(t.position.rmse),fmt(t.position.p95),fmt(t.position.max),fmt(t.planar.rmse),fmt(t.height.rmse),fmt(t.final)]))
}
notes.push('','时间对齐统一为 −2 ms，角速度误差只用来核查，保留全部序列。时间间隔超过 24 ms 计为间断。真值速度由 100 Hz 重采样和 7 点三阶微分获得，不跨长时间间断。位姿校正只使用第一个重叠样本对齐平移与航向。原始轨迹与点云不随程序再分发。',
 '','## 仅用机载关节、载荷、姿态和惯性测量','','|序列|跨度 s|参考折线 m|无承重 %|速度 MAE|速度 RMSE|速度 P95|速度最大|1 s 位移 RMSE|位置 RMSE|末端误差|结果|',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|',...raw,
 '','速度使用机体系三维向量误差，单位 m/s。位置和位移用 m。预设门槛为速度 RMSE 小于 0.15 m/s，1 s 固定坐标系位移 RMSE 小于 0.08 m，两者都需优于点接触。累计漂移另列。无承重按动捕重叠时刻报告。窗口重叠，帧数不等于独立重复次数。','',
 '## 雷达点面配准','','仅在有效重合的扫描末端时刻打分，因而下表的纯机载数值与上表的采样稍有差别。成对的数值依次为仅腿里程计与雷达逐点校正后找平。以机身局部坐标的相对位姿比较 1 s 窗口起止位置差，另列同一窗口在航向对齐的固定坐标系中的位移差。预设门槛为找平位置 RMSE ≤ 0.25 m、1 s 局部相对平移 RMSE ≤ 0.05 m，且都优于仅腿里程计。','',
 '|序列|对齐帧|跨度 s|位置 RMSE m|1 s 局部 RMSE m|校正后固定系 1 s m|末端 m|姿态 RMSE °|结果|',
 '|---|---:|---:|---:|---:|---:|---:|---:|---|',...lidar,
 '','### 整帧假设与逐点校正','',
 '前项假设所有点均在扫描结束时曝光，后项逐点运动补偿。均使用前 20 帧对水平地面找平。点面残差为配准内部指标，不能替代动捕误差。','',
 '|序列|位置 RMSE m|1 s 局部 RMSE m|1 s 相对姿态 RMSE °|各帧点面 RMS 的平均值 m|',
 '|---|---:|---:|---:|---:|',...plots,'',
 '### 地图与计算开销','',
 '|序列|原始点|保留点|扫描|缺姿态跳过|注册拒绝|体素|平面|起步找平候选|平均 ms|P95 ms|',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',...speed,
 '','在本机 Node 中计时，单次运行，含逐点校正和地图更新，不含原始文件读取、腿部里程计或渲染。拒绝的扫描不写入地图。地图常驻内存，有界室内序列无需换页。','',
 '### 初始定向对测量的影响','',
 'nominal 为无雷达，aligned 为不找平，leveled 为依据初始地面法向找平，rigid 为用首个动捕姿态完整三轴校准的诊断项。除 rigid 外仅对齐初始航向与平移。没有全轨迹最小二乘对齐。水平地面假设不适用于未知斜坡。','',
 '|序列|配置|位置 MAE m|RMSE m|P95 m|最大 m|水平 RMSE m|竖向 RMSE m|末端 m|',
 '|---|---|---:|---:|---:|---:|---:|---:|---:|',...estimate,
 '','## 机载里程计各项消融','',
 'split 是双支路滚动足垫估计，noRoll 仅移除滚动。high 只用带偏置反馈的高频支路，all 不做接触判别，point 和 rolling 为无慢变偏置估计的单支路，kinematic 关闭线加速度项，unfiltered 不平滑速度观测。详见 [数值输出](jeplo.json) 和 [点云统计](registration.json)。','',
 '|序列|算法|机身速度 RMSE|速率 RMSE|竖向速度 RMSE|1 s 位移 RMSE|水平 RMSE|高度 RMSE|末端|姿态 RMSE °|',
 '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',...conditions,
 '','按上述两份协议准备输入后运行 `node scripts/jeplo-report.ts` 更新本报告。','')
writeFileSync('reports/jeplo.md',notes.join('\n'))
