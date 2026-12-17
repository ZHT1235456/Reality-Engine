import type {History,Synthetic,Guard} from '../../scripts/hydro-summary.ts'
import {showStudies,type Study,type OpenTrial} from './studies.ts'
import {type Point,type PlotLine} from './bench-plot.ts'

const n=(v:number|null,k=3)=>v!==null?v.toFixed(k):'—'
const name=(d:History)=>['A1','A2','Yellowfish'][['a1','a2','yellow'].indexOf(d.key)]+'   '+d.id
const credit=(d:History)=>d.key==='yellow'?'Morel　/　Yellowfish　/　10.17632/zhct73r8bt.1　/　CC BY 4.0　·　时间分段及误差计算':
 'Neto 等　/　AERO4River　/　10.17632/'+(d.key==='a1'?'tf4ym6fsvc.1':'ypt9mwg5nt.1')+'　/　CC BY 4.0　·　去重与数值预测'
const ref='Reality Engine　/　M-140S　·　数值水槽　/　10 Hz 抽样显示　·　未做实艇验证'
function comparison(data:History[]):Study[]{
 const paths=data.filter(d=>d.route.length)
 const local=(j:number):Study=>({tab:j?'偏航角速度':'平移速度',name:'实航序列',options:data.map(name),render:i=>{
  const d=data[i],list=['主模型','保持初值','对角阻力'],unit=j?'rad/s':'m/s',e=d.errors
  const lines=list.map((name,k)=>({name,points:d.velocity.map(x=>[x[0],x[2*k+j+1]] as Point),digits:4,unit}))
  const note=d.key==='yellow'?'Yellowfish 同一航次后段，缺少位置真值。平移速度预测逊于保持组。':
   d.key==='a2'?'A2 按相同测量及输入去重。18 个文件仅 9 组，本组对应 '+d.files.join('、')+'。':'A1 使用全部 3 次验证记录，合并平移速度误差超过 0.35 m/s。'
  return {title:j?'两秒预测的偏航角速度绝对误差':'两秒预测的二维平移速度误差',sub:'留出试验　/　'+d.velocity.length+' 个重叠窗口　/　'+(d.wins?'两项均优于保持组':'存在逊于保持组的分量'),
   stats:[['主模型 RMSE',n(e[0][j])+' '+unit],['保持初值 RMSE',n(e[1][j])+' '+unit],['对角阻力 RMSE',n(e[2][j])+' '+unit],['主模型自由推进 RMSE',n(e[3][j])+' '+unit]],
   chart:{lines,range:[0,d.seconds],unit:'s',yLabel:'窗口终点误差 · '+unit,start:d.seconds*.56},
   note:note+' 每秒从实测状态重启并积分 2 s。自由推进只在航次开头初始化。这里的三自由度参数与 M-140S 分开估计。',ref:credit(d)}
 }})
 return [
  {tab:'实航轨迹',name:'实航序列',options:paths.map(name),render:i=>{
   const d=paths[i],e=d.errors,tail=d.route.at(-1)!
   return {title:'自由推进时的航迹漂移',sub:'试航留出　/　'+name(d)+'　·　只用初值和推进输入',
    stats:[['位置 RMSE',n(e[3][2],2)+' m'],['终点偏移',n(Math.hypot(tail[1]-tail[3],tail[2]-tail[4]),2)+' m'],['对角阻力 RMSE',n(e[4][2],2)+' m'],['记录长度',n(d.seconds,1)+' s']],
    route:{heading:'相对起点坐标 · X / Y · m',axis:['X','Y'],labels:[{name:'实航'},{name:'主模型'},{name:'对角阻力'}],rows:d.route,start:1},
    note:'把指针移到任一轨迹，或用时间条核对同一时刻的位置。两轴等比例，原点为首帧坐标，未旋转对齐。每 '+d.stride+' 个样本画一点，保留终点。统计覆盖原始采样频率。长时误差不能支持无修正导航。',ref:credit(d)}
  }},local(0),local(1)
 ]
}
function simulation(t: Synthetic[]):Study[]{
 const field=t.filter(q=>q.id==='工况'||q.id==='干预')
 const cases=t.filter(q=>q.id==='留出'),pairs=cases.filter((_,i)=>i%2===0)
 const fixed=t.filter(q=>q.id==='温盐')
 const cue=(d:Synthetic)=>d.stats.cause?d.stats.cause===1?'测深':'雷达':'未触发'
 const line=(d:Synthetic,k:number,name:string,unit='m',skip=false):PlotLine=>({
  name,unit,points:d.samples.filter(q=>!skip||q[k]!==-1).map(q=>[q[0],q[k]] as Point),digits:3,maxGap:.13
 })
 const score=(d:Synthetic)=>d.impact?'碰撞':d.min<d.reserveMM*.001?'低于预留':'达到预留'
 return [
  {tab:'浅滩净空',name:'设计工况',options:field.map(d=>d.label),render:i=>{
   const d=field[i],s=d.stats,lines=[line(d,5,'整船真值'),line(d,6,'测深估计','m',true)].filter(l=>l.points.length)
   lines.push({name:'预留',unit:'m',points:d.samples.map(a=>[a[0],d.reserveMM/1000])})
   return {title:'倾斜船体到水底的竖直净空',sub:'M-140S　/　'+score(d)+'　·　驻停 '+cue(d),
    stats:[['最低净空',n(d.min*1000,1)+' mm'],['估计 MAE',d.mae===null?'—':n(d.mae*1000,1)+' mm'],['水底冲量',n(s.jn,2)+' N·s'],['耗电',n(s.wh)+' Wh']],
    chart:{lines,range:[0,d.duration],yLabel:'竖直净空 · m',unit:'s',start:s.t>=0?s.t:s.hit>=0?s.hit:d.duration*.7},
    note:'真值按船体和附体的碰撞面求最低支点。测深使用收到的回波点集、带时延的导航读数和设计轮廓。局部坡面外推在坡脚及平台处可能偏小。'+(d.exogenous?'本航次还施加了外部开关事件。':'重置将打开这一组水槽设置。'),
    ref,open:d.exogenous?undefined:['shoal',d.params]}
  }},
  {tab:'避险对照',name:'相同扰动',options:pairs.map((d,i)=>'P'+(i+1)+'　/　'+n(d.params.target,2)+' m/s　/　'+d.params.echoLag+' ms'),render:i=>{
   const a=pairs[i],b=cases[2*i+1],u=a.stats,v=b.stats
   return {title:'保留工况下的航迹与触底',sub:'16 对数值试验　/　跟线 '+score(a)+'　·　避险 '+score(b),
    stats:[['跟线最低净空',n(a.min*1000,1)+' mm'],['避险最低净空',n(b.min*1000,1)+' mm'],['跟线触底冲量',n(u.jn,1)+' N·s'],['避险触底冲量',n(v.jn,1)+' N·s']],
    route:{heading:'航道坐标 · X / Z · m',axis:['X','Z'],labels:[{name:'仅跟线'},{name:'避险'}],rows:a.samples.map((q,i)=>[q[0],q[1],q[2],b.samples[i][1],b.samples[i][2]]),
     invert:true,origin:[0,0],start:1},
    note:'同一水槽输入与种子 '+b.params.seed+'，+X 沿航道向右，+Z 指向右舷，在图中向下。避险组末端横差 '+n(v.z)+' m，驻停信号为'+cue(b)+'。碰撞含标杆，触底冲量只统计水底接触。预留 '+b.reserveMM+' mm 是控制目标。',ref,open:['shoal',b.params]}
  }},
  {tab:'声速修正',name:'温度与实用盐度',options:fixed.filter((_,i)=>i%2===0).map(d=>d.params.temperature+' °C　/　'+d.params.salinity),render:i=>{
   const a=fixed[2*i],b=fixed[2*i+1]
   const lines=[line(b,7,'温盐修正','mm'),line(a,7,'固定声速','mm')]
   for(const l of lines)l.points=l.points.filter(v=>v[0]>.1)
   return {title:'水温与盐度对测高的影响',sub:'均匀水体　/　已知横流　/　无噪声、保留时延',
    stats:[['水中声速',n(b.stats.water,2)+' m/s'],['修正后 RMSE',n(b.stats.vertical,3)+' mm'],['定值 RMSE',n(a.stats.vertical,2)+' mm'],['修正后偏差',n(b.stats.bias,3)+' mm']],
    chart:{lines,range:[0,b.duration],unit:'s',yLabel:'最新有效扇面的测高 RMSE · mm',start:1.8},
    note:'定值组按 1500 m/s、无流速反算。修正组使用水槽设定的温盐和流速。两组传播介质相同。统计使用每个有效测点，图中每 100 ms 显示最近一帧。接收器按短时匀速移动，未模拟多径和剖面折射。',ref,open:['shoal',b.params]}
  }}
 ]
}
function transfer(group:Guard[]):Study{
 return {tab:'余量复验',name:'对照序列',options:group.filter((_,i)=>i%2===0).map(d=>d.set+'　·　'+d.label),render:i=>{
  const a=group[i*2],b=group[i*2+1],lost=b.trigger!==undefined
  const lines:PlotLine[]=[{name:'动态与失压保护',points:b.points,unit:'m'},{name:'固定预留',points:a.points,unit:'m'},
   {name:'预留',points:b.points.map(v=>[v[0],.11]),unit:'m'}]
  const summary=lost?'本次低压检出延迟 '+n((b.signal-b.trigger!)*1000,1)+' ms，固定 / 保护两组水底冲量 '+n(a.jn,2)+' / '+n(b.jn,2)+' N·s。':'新策略综合达标 16 / 16，上一版 12 / 16。'
  return {title:lost?'输入失压下的单桨减速':'动态预留对真实净空的影响',sub:b.set+'　/　'+summary,
   stats:[['固定预留最低净空',n(a.min*1000,1)+' mm'],['新策略最低净空',n(b.min*1000,1)+' mm'],['最大附加余量',n(b.extra,1)+' mm'],['新策略峰值横差',n(b.side)+' m']],
   chart:{lines,range:[0,b.points.at(-1)![0]],unit:'s',yLabel:'整船离底净空 · m',start:lost?b.trigger:5,
    highlight:lost?{start:b.trigger!,end:b.points.at(-1)![0],name:'左桨失压'}:undefined},
   note:'复验同时要求前进至少 3 m、触发测深驻停、无碰撞且不低于 110 mm。失压测试单列，单桨只能减速，某些工况横差会更大。已见组用于回归。额外预留基于观测速度包络与标称噪声，未标定覆盖概率。',
   ref,open:lost?undefined:['shoal',b.p]}
 }}
}
export async function showSailing(host:HTMLElement,id:string,open:OpenTrial){
 const raw=await import('../../reports/sailing.json?raw')
 if(!host.isConnected)return
 const data=JSON.parse(raw.default) as {records:History[];design:Synthetic[];repeat:Guard[]}
 const tabs=[...comparison(data.records),...simulation(data.design),transfer(data.repeat)]
 showStudies(host,tabs,id==='shoal'?3:0,open)
}
