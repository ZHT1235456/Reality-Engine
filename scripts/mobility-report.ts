import {readFileSync,writeFileSync} from 'node:fs'
import type {trial as track} from './trail.ts'
import type {trial as step} from './steps.ts'

type Trial=ReturnType<typeof track>
type Step=ReturnType<typeof step>
const rows=JSON.parse(readFileSync('reports/trail.json','utf8')) as Trial[]
const stairs=JSON.parse(readFileSync('reports/step-transfer.json','utf8')) as Step[]
if(rows.length!==55||stairs.length!==106)throw Error('Incomplete series')
const fmt=(v:number|undefined,n=2)=>v===undefined||!Number.isFinite(v)?'—':v.toFixed(n)
const mean=<T>(d:T[],f:(r:T)=>number)=>d.reduce((s,v)=>s+f(v),0)/d.length
const line=(d:(number|string)[])=>'| '+d.join(' | ')+' |'
const note=[
 '# K-12 · 随动光学高程与接触定位',
 '',
 '[55 个仿真结果及四分之一秒摘要](trail.json) 由 `node scripts/trail.ts` 生成。每组 8 s，240 Hz 输出。位置与速度误差在 0.5 s 后按 60 Hz 对当前真值计算，包含通信延迟和采样保持。光学跟踪用于常规控制和仅雷达对照。机载定位只在启动时使用已知站高和初速，姿态和角速度由仿真仪表给出，里程计不请求外部跟踪。',
 '',
 '## 各工况',
 '',
 '未指定时以 0.46 m/s 请求通过 38 mm 单段凸起。已测格误差在 0.5–4.5 s 的高程包到达时以格点数加权。预瞄值为每帧 80 个目标相对真实地面的平均绝对误差。所有指标按各次实际路径取样，停步、偏离或跌倒都会改变采样位置。无高程数据记为缺失。停步时长为请求速度降为零的时长，不等同于机构瞬时停止。耗电为当前执行器母线模型的能量，不含机载计算机和测距设备。',
 '',
 '|工况|前进 m|保护|首次跌倒 s|峰值倾角 °|停步 s|首帧 s|格点 MAE mm|预瞄 MAE mm|电耗 Wh|',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
 ...rows.slice(0,15).map(r=>line([r.name,fmt(r.x,3),r.trip,fmt(r.fall<0?undefined:r.fall,3),fmt(r.tilt),fmt(r.stall,3),fmt(r.first<0?undefined:r.first,3),fmt(r.map?.mae,3),fmt(r.map?.plan,3),fmt(r.Wh,4)])),
 '',
 '## 八个种子的成对仿真',
 '',
 '每列为每次统计量的算术均值，± 为跨种子样本标准差。使用 193、7、1739、539、2901、4253、5117、8187，硬件、环境与控制器其余输入一致。每例从头完整重算。定位组使用双传感器，校正组仅使用测距雷达。前 15 例中相同种子的重复计算不增加独立样本数。',
 '',
 '|配置|前进 m|保护次数|位置 RMSE mm|竖向 RMSE mm|末端误差 mm|速度 RMSE m/s|格点 MAE mm|预瞄 MAE mm|2σ 格点覆盖 %|',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
]
const labels=['外部跟踪','滚动 + IMU','点接触 + IMU','仅雷达未校正','仅雷达逐列校正']
for(const [i,name] of labels.entries()){
 const d=rows.slice(15).filter((_,j)=>j%5===i)
 if(d.length!==8||d.some(r=>!!r.params.odometry===r.tracked))throw Error('Tracking source mismatch')
 const stat=(f:(r:Trial)=>number,n=2)=>{
  const m=mean(d,f),s=Math.sqrt(d.reduce((s,r)=>s+(f(r)-m)**2,0)/(d.length-1))
  return fmt(m,n)+' ± '+fmt(s,n)
 }
 note.push(line([name,stat(r=>r.x,3),d.filter(q=>q.trip).length,stat(r=>r.position),stat(r=>r.vertical),stat(r=>r.last),stat(r=>r.speed,3),stat(r=>r.map!.mae),stat(r=>r.map!.plan),stat(r=>r.map!.in2)]))
}
note.push('','点接触假设会遗漏足垫绕球心转动的速度，导致对前进速度的估计偏差。里程计的竖直漂移也会整体平移高程估计。格点方差没有纳入里程计的累计漂移，必须与表中实际覆盖率一起判断。该模型仍使用已知的足垫半径、低偏差机身姿态和竖直法向假设。','',
 '地图采用环形栅格与每次测量的方差更新，方法背景见 [Fankhauser 等人的机器人高程图研究](https://doi.org/10.3929/ethz-b-000272110)。本实现不复现该论文的完整算法。真实平台不同，另见 [Go2 独立对照](jeplo.md)。','')
writeFileSync('reports/trail.md',note.join('\n'))

const detail:string[]=[]
const summary=['# H-24 · 台阶限速与跨距约束',
 '','[第二轮预先记录的方案](../reference/STAIR_TRANSFER.md) 提交于 c3bf898。每对均以光学跟踪和机载测距控制骨盆降低 30 mm 的 H-24。前者为原反馈，后者为检测到踏面高度差后将 0.34 m/s 请求限制到 0.22 m/s 的策略，同时限制相对抬脚点的跨距。每例 8 s，仍按无保护、未跌倒、前进至少 1.65 m 计数。未通过的案例完整保留。','',
 '|分组|对数|原通过|新通过|改善|退化|均失败|同过平均耗电 Wh/m，前 / 后|',
 '|---|---:|---:|---:|---:|---:|---:|---:|']
for(const group of new Set(stairs.map(s=>s.series))){
 const d=stairs.filter(r=>r.series===group)
 const pairs:Step[][]=[],counts=[0,0,0,0]
 for(let k=0;k<d.length;k+=2){
  const a=d[k],b=d[k+1]
  if(a.params.guarded!==0||b.params.guarded!==1||a.params.seed!==b.params.seed||a.params.rise!==b.params.rise||a.params.firstStep!==b.params.firstStep||a.params.tread!==b.params.tread)throw Error('Mismatched pair')
  counts[+a.success+2*+b.success]++
  const p=[a,b],input=a.params
  pairs.push(p)
  const join=(f:(r:Step)=>string)=>p.map(f).join(' / ')
  detail.push(line([group,input.seed,input.firstStep,input.rise,input.tread??.3,join(r=>r.success?'通过':r.tripped?'保护':r.fall>=0?'跌倒':'路程不足'),join(r=>fmt(r.fall<0?undefined:r.fall,3)),join(r=>fmt(r.x,3)),join(r=>fmt(r.tilt,1)),join(r=>fmt(r.Wh,4))]))
 }
 const common=pairs.filter(p=>p.every(q=>q.success))
 summary.push(line([group,pairs.length,counts[1]+counts[3],counts[2]+counts[3],counts[2],counts[1],counts[0],
   [0,1].map(j=>fmt(mean(common,r=>r[j].Wh/r[j].x),4)).join(' / ')]))
}
summary.push('','首次复核满足预设的两个门槛。进深改变组没有总体改善。较低的速度也会缩短 8 s 行走距离。新策略仍有失稳，不支持将通过率外推至实物或更大台阶。成对改善包括速度上限和跨距一起改变，无法只归因于某一项。已见工况以 [第一轮结果](stair.md) 为准，未并入新工况。','',
 '## 全部 53 对结果','',
 '|分组|种子|首阶 m|落差 mm|进深 m|结果|跌倒 s|位移 m|峰倾角 °|耗电 Wh|',
 '|---|---:|---:|---:|---:|---|---|---|---|---|',...detail,'',
 '复算时依次执行 `node scripts/steps.ts --phase`、`node scripts/trail.ts`、`node scripts/mobility-report.ts`。原始数值记录见 [106 次输出](step-transfer.json)。','')
writeFileSync('reports/step-transfer.md',summary.join('\n'))
