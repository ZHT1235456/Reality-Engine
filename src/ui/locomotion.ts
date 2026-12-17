import {showStudies,type Study,type OpenTrial} from './studies.ts'
import type {Point,PlotLine} from './bench-plot.ts'
import type {LegReport} from '../../scripts/jeplo.ts'
import type {evaluate} from '../../scripts/registration.ts'
import type {trial as climb} from '../../scripts/steps.ts'
import type {trial as walk} from '../../scripts/trail.ts'

type Lidar=ReturnType<typeof evaluate>
type Analysis=ReturnType<typeof climb>
type Track=ReturnType<typeof walk>
const f=(v:number,d=2)=>v.toFixed(d)
const source='ASIG-Lab　/　JEPLO　·　Go2　/　Qualisys 机身参考　·　离线误差统计'
const scenarios=['Stairs','Box','Mix','Mask2']
const options=['主验证　·　楼梯','扩展　·　箱体','扩展　·　混合地形','开发　·　Mask2']
function observed(name:string,series:number[][],index:number,scale:number,unit:string,maxGap=.33):PlotLine{
 return {name,unit,digits:2,maxGap,points:series.filter(r=>r[index]>=0).map(r=>[r[0],r[index]*scale])}
}
function comparisons(data:LegReport,lidar:Lidar[]):Study[]{
 const get=(i:number)=>{
  const key=scenarios[i]
  const a=lidar.find(r=>r.key===key&&r.deskew)!,b=lidar.find(r=>r.key===key&&!r.deskew)!
  return {a,b,level:a.table.leveled,raw:a.table.nominal,seq:data.out.find(r=>r.meta.key===key)!,label:'Go2　/　'+options[i]}
 }
 return [
  {tab:'位置漂移',name:'实测序列',options,render:i=>{
   const {a,level:g,raw:r,label}=get(i)
   const lines=[observed('点云 + 足端',g.series,1,100,'cm'),observed('仅足端与 IMU',r.series,1,100,'cm')]
   return {title:'整段位置误差',sub:label+'　/　'+g.position.n+' 个对齐时刻',
    stats:[['仅足端 RMSE',f(r.position.rmse*100)+' cm'],['联合 RMSE',f(g.position.rmse*100)+' cm'],['不找平 RMSE',f(a.table.aligned.position.rmse*100)+' cm'],['联合末端误差',f(g.final*100)+' cm']],
    chart:{lines,range:[0,Math.ceil(g.seconds)],unit:'s',yLabel:'机身位置误差 · cm',start:g.seconds*.72},
    note:'同一批扫描末时刻对比。前 20 帧假设室内地面水平，随后仅用首个重叠时刻对齐位置和航向。动捕用于评分，算法没有获得后续位置修正。图线每四个有效时刻取一点，统计使用全部有效时刻。',ref:source}
  }},
  {tab:'扫描运动',name:'实测序列',options,render:i=>{
   const {a,b,level:g,label}=get(i),n=b.table.leveled
   const lines=[observed('逐点校正',g.series,3,1,'°'),observed('整帧假设',n.series,3,1,'°')]
   return {title:'扫描期间的运动补偿',sub:label+'　/　'+a.scans.toLocaleString()+' 帧',
    stats:[['整帧姿态 RMSE',f(n.attitude.rmse,3)+'°'],['逐点姿态 RMSE',f(g.attitude.rmse,3)+'°'],['1 s 相对位移 RMSE',f(g.body1.rmse*1000,1)+' mm'],['点面解算 P95',f(a.cost.p95)+' ms']],
    chart:{lines,range:[0,Math.ceil(g.seconds)],unit:'s',yLabel:'机身姿态误差 · °',start:g.seconds*.48},
    note:'逐点校正按每个回波自己的时刻，将运动中的点投到帧末。整帧假设统一使用帧末姿态。两者都做地面找平。位置和角度并非总是同步改善。计时为本机单次离线测量，不含读盘、腿部估计和渲染。',ref:source}
  }},
  {tab:'足垫滚动',name:'实测序列',options,render:i=>{
   const {seq,label}=get(i),r=seq.runs.find(a=>a.name==='split')!,p=seq.runs.find(a=>a.name==='noRoll')!
   const lines=[observed('球形足垫',r.series!,5,1,'m/s',.17),observed('点接触',p.series!,5,1,'m/s',.17)]
   return {title:'接触里程计的速度误差',sub:label+'　/　'+(i===3?'开发集':r.rpe1.rmse>=.08?'1 s 位移超出 8 cm 目标':'通过本次速度与位移指标'),
    stats:[['点接触 RMSE',f(p.velocity.rmse,4)+' m/s'],['滚动足垫 RMSE',f(r.velocity.rmse,4)+' m/s'],['滚动 1 s 位移 RMSE',f(r.rpe1.rmse*100)+' cm'],['无承重观测',f(r.lost)+' %']],
    chart:{lines,range:[0,Math.ceil(r.seconds)],unit:'s',yLabel:'机身速度向量误差 · m/s',start:r.seconds*.61},
    note:'从关节角度、速度、原始载荷和机载惯性读数估计，未使用激光点云。速度参考由独立动捕位置求导。剔除跨越缺口与边界的导数。图线每十个动捕时刻取一点，统计包含全部有效样本。',ref:source}
  }}
 ]
}
function simulated(steps:Analysis[],walks:Track[]):Study[]{
 const seeds=walks.filter(q=>q.name==='定位对照'&&q.params.odometry===0).map(q=>q.params.seed)
 const pairs=steps.filter((r,i)=>i%2===0&&r.series==='复核')
 pairs.sort((a,b)=>+a.success-+b.success)
 return [
  {tab:'测距行走',name:'仿真种子',options:seeds.map(s=>'K-12　·　'+s),render:i=>{
   const d=walks.filter(r=>r.name==='定位对照'&&r.params.seed===seeds[i])
   const lines=d.map((r,j)=>({name:['光学跟踪','滚动 + IMU','点接触 + IMU'][j],points:r.frames.map(v=>[v.t,v.position] as Point),digits:2,unit:'mm'}))
   return {title:'机载里程计闭环行走',sub:'K-12　/　设计仿真　·　38 mm 凸起',
    stats:[['点接触末端误差',f(d[2].last,1)+' mm'],['滚动末端误差',f(d[1].last,1)+' mm'],['滚动峰值倾角',f(d[1].tilt)+'°'],['滚动实际前进',f(d[1].x,3)+' m']],
    chart:{lines,range:[0,8],unit:'s',yLabel:'相对当前真值的位置偏差 · mm',start:6.25},
    note:'三次仿真分别闭环运行，控制器只能看到该次定位和测量结果，机体实际路径会发生变化。本页为仿真真值对照，不能用 Go2 的实测误差推断 K-12 的实物精度。',ref:'Reality Engine　/　K-12　·　8 组种子　/　仿真 240 Hz　·　图线 4 Hz',open:['trail',d[1].params]}
  }},
  {tab:'跨阶对照',name:'仿真工况',options:pairs.map(a=>Math.round(100*a.params.firstStep)+' cm　·　'+(a.params.rise>0?'+':'')+a.params.rise+' mm　·　'+a.params.seed),render:i=>{
   const a=pairs[i],b=steps[steps.indexOf(a)+1]
   const result=(s:Analysis)=>s.success?'通过':s.fall>=0?f(s.fall,2)+' s 跌倒':s.tripped?'倾倒保护':'路程不足'
   const lines=[b,a].map((r,j)=>({name:j?'原反馈':'限速与跨距',points:r.trace!.map(v=>[v.t,v.tilt] as Point),digits:2,unit:'°'}))
   return {title:'双足上、下阶时的稳定性',sub:'H-24　/　32 对独立数值试验　·　原反馈 23 对通过　/　新反馈 29 对通过',
    stats:[['原反馈',result(a)],['限速与跨距',result(b)],['新反馈前进',f(b.x,3)+' m'],['新反馈电耗',f(b.Wh,3)+' Wh']],
    chart:{lines,range:[0,8],unit:'s',yLabel:'基座倾角 · °',start:b.fall>0?b.fall:a.fall>0?a.fall:4},
    note:'每次从同一初态积分 8 s。前进至少 1.65 m 且无保护、无跌倒才通过。改变踏面进深的另一组试验，两套配置均只通过 3 / 6。重置时载入新反馈与本组种子。',ref:'Reality Engine　/　H-24　·　0.30 m 进深　/　曲线 5 Hz　·　默认保护 52°',open:['stair',b.params]}
  }}
 ]
}
export async function showLocomotion(host:HTMLElement,id:string,open:OpenTrial){
 const [a,b,c,d]=await Promise.all([import('../../reports/jeplo.json?raw'),import('../../reports/registration.json?raw'),import('../../reports/step-transfer.json?raw'),import('../../reports/trail.json?raw')])
 if(!host.isConnected)return
 const tabs=[...comparisons(JSON.parse(a.default),JSON.parse(b.default)),...simulated(JSON.parse(c.default),JSON.parse(d.default))]
 showStudies(host,tabs,id==='stair'?4:id==='trail'?3:0,open)
}
