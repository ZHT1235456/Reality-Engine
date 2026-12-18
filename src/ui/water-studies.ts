import type {WetResult} from '../../scripts/wetbed.ts'
import {profilePlot,type WetProfile} from './profile-plot.ts'
import {showStudies,type Study,type OpenTrial} from './studies.ts'
import type {Point} from './bench-plot.ts'
type Test={method:string;n:number;hz:number;cfl?:number;rmsMesh:number;samples:number[][]}
type Column={aspect:number;predicted:number;aligned:number;apic:number;apicAligned:number;samples:number[][]}
type Curves={tank:Test[];cases:Column[]}
const f=(x:number,n=2)=>x.toFixed(n)
const ref='Reality Engine　/　54 L 单侧溃流　/　闭槽自由滑移　/　无表面张力'
const column='J. C. Martin & W. J. Moyce　/　1952　/　表 1 与 2　/　底边 57.15 mm'
const vars=['底板覆盖率','右端接触面积','顶盖接触面积','网格体积偏差','水体质心高','液面最高点','动能','前缘位置']
const units=['%','m²','m²','%','m','m','J','m']
const digits=[2,4,4,5,4,4,3,4]
type Section={stats:WetResult;snapshots:WetProfile[]}
function list(curves:Curves,display:Section[]):Study[]{
 const lookup=(n:number,method='PLIC',cfl=.32,hz=60)=>curves.tank.find(t=>t.n===n&&t.method===method&&t.hz===hz&&(method==='APIC'||t.cfl===cfl))!
 const apic=lookup(6,'APIC'),vof=lookup(6)
 const line=(t:Test,i:number,name:string)=>({name,unit:units[i],digits:digits[i],points:t.samples.map(s=>[s[0],s[i+1]] as Point)})
 const chart=(group:Test[],names:string[],i:number)=>({
  lines:group.map((t,j)=>line(t,i,names[j])),range:[0,2] as Point,unit:'s',yLimits:i===0?[0,100] as Point:undefined,yLabel:vars[i]+' · '+units[i],start:.9})
 return [
  {tab:'贴壁',name:'比较量',options:vars,render:i=>({
   title:vars[i]+'随时间变化',sub:'相同槽体和初始水柱 · 横向六格 · 60 Hz',
   stats:[['0.9 s 底板 · 两相',f(vof.samples[54][1])+' %'],['0.9 s 底板 · 粒子',f(apic.samples[54][1])+' %'],
     ['两相网格体积 RMS',f(vof.rmsMesh*1e6,3)+' ppm'],['粒子网格体积 RMS',f(apic.rmsMesh*100)+' %']],
   chart:chart([vof,apic],['两相 PLIC','粒子 APIC'],i),
   note:'两相法按单元内的平面与内壁求交，粒子法从重建表面估算接触面积。体积偏差比较显示网格与各自求解器的水量。动能分别统计两相交错面和水粒子。这里没有实测的接触面积。',ref,
   open:['vof',{n:6}]
  })},
  ...[false,true].map((time):Study=>({tab:time?'时间步长':'网格加密',name:'比较量',options:vars.filter((_,i)=>i!==3),render:j=>{
   const i=j>=3?j+1:j
   const group=time?[vof,lookup(6,'PLIC',.22),lookup(6,'PLIC',.12)]:[vof,lookup(8),lookup(12)]
   const names=group.map(x=>time?'CFL '+x.cfl:'N = '+x.n)
   const u=units[i],data=group.map(t=>t.samples[54][i+1])
   return {title:'两相水槽的'+vars[i],sub:time?'固定 50 mm 网格 · 限制单步输运距离':'固定 CFL 上限 0.32 · 加密三个方向',
    stats:[...data.map((v,j):[string,string]=>[names[j]+' · 0.9 s',f(v,digits[i])+' '+u]),['极差 · 0.9 s',f(Math.max(...data)-Math.min(...data),digits[i])+' '+u]],
    chart:chart(group,names,i),
    note:time?'每秒输出 60 帧，各帧之间按最大速度、黏性与重力自动划分子步。CFL 是每步跨过的格距上限。滑动曲线可逐帧核对变化。':'N 指 0.30 m 槽宽上的单元数。底板在同一帧完整覆盖，顶盖接触和回落后水层对网格更敏感。单个时刻的一致不能证明全程收敛。',
    ref,open:['vof',{n:time?6:8,cfl:time?.12:.32}]}
  }})),
  {tab:'开闸实测',name:'水深 · 网格 · 闸门',options:display.map(({stats:d})=>d.depth+' mm · '+d.dx*1000+' mm · '+(d.speed?'升闸':'瞬放')),render:i=>{
   const {stats:d,snapshots}=display[i]
   return {title:'湿底溃流的水面轮廓',sub:'双向轮廓距离 · '+d.direct.count+' 个标注点 · '+snapshots.length+' 帧',
    stats:[['实测到模拟 MAE',f(d.direct.mae)+' mm'],['实测到模拟 RMSE',f(d.direct.rmse)+' mm'],
     ['模拟到实测 RMSE',f(d.reverse.rmse)+' mm'],['实测到模拟 P95',f(d.direct.p95)+' mm']],
    draw:node=>profilePlot(node,snapshots),
    note:'拖动时间轴切换拍摄时刻。选中圆点可查看到最近液面的距离。统一比例保留卷浪和断开的水层。复测采用二维等厚流，忽略侧壁阻力和毛细力。重置后打开同几何实验，交互采样时刻与拍摄时刻有差别。',
    ref:'Jánosi 等　/　2004　·　Crespo 标注　/　SPHERIC Test 05',
    open:['gate',{bed:d.depth,mesh:d.dx===.005?1:0,release:d.speed?0:1}]}
  }},
  {tab:'水柱实测',name:'初始高宽比',options:curves.cases.map(c=>c.aspect===1?'1 · 开发组':'2 · 固定参数复测'),render:i=>{
   const r=curves.cases[i]
   const curve=(j:number,name:string)=>({name,unit:'ms',digits:2,markers:j===1,points:r.samples.map(q=>[q[0],q[j]] as Point)})
   return {title:'水流前缘首次到达时间',sub:'公开测点 · 高宽比 '+r.aspect+' · '+r.samples.length+' 个位置',
    stats:[['两相 RMSE',f(r.predicted)+' ms'],['粒子 RMSE',f(r.apic)+' ms'],['两相对齐后',f(r.aligned)+' ms'],['粒子对齐后',f(r.apicAligned)+' ms']],
    chart:{lines:[curve(2,'两相'),curve(1,'实测'),curve(3,'粒子')],range:[1,r.samples.at(-1)![0]],unit:'x/a',yLabel:'到达时间 · ms',start:3},
    note:'二维小水柱，底边 24 格，间隔 2.5 ms。原文按 x/a = 1.44 校时。对齐后误差将模拟时间移至该测点并排除该点。两种模型均略去闸门运动与表面张力。本图不用于验证大水槽的撞壁高度。',
    ref:column}
  }}
 ]
}
export async function showWaterStudies(host:HTMLElement,open:OpenTrial){
 const [raw,wet]=await Promise.all([import('../../reports/water-curves.json?raw'),import('../../reports/wetbed.json?raw')])
 if(host.isConnected)showStudies(host,list(JSON.parse(raw.default),JSON.parse(wet.default).display),0,open)
}
