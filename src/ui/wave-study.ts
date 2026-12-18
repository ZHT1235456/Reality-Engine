import {showStudies,type Study,type OpenTrial} from './studies.ts'
import type {Point,PlotLine} from './bench-plot.ts'
import type {WaveArchive} from '../../scripts/capwave.ts'
import waves from '../../reports/capwave.json?raw'
import normals from '../../reports/wave-normals.json?raw'
import slosh from '../../reports/slosh-analysis.json?raw'

type Series={advection:'youngs'|'edge'|'height';name:string;sample:number[][];max:number;rms:number;line:number}
type Large={level:number;nx:number;amplitude_mm:number;measured:number;crossing:number;pressure:number;analytic:number}
const fmt=(v:number,n=3)=>v.toFixed(n)
const mm=(v:number)=>fmt(1e3*v)+' mm'
const hz=(v:number)=>fmt(v,5)+' Hz'
const bench='离线计算　/　36 × 24 × 12 mm　/　自由滑移　/　沿前后方向均匀'
const lab='Liu 等　·　Water 16, 1551　·　表 1　/　10.3390/w16111551　/　CC BY 4.0'
const slope=['镜像梯度','水柱斜率','端壁角度']
export function showWaveStudies(host:HTMLElement,open:OpenTrial){
 const {runs,modes,batch}:WaveArchive=JSON.parse(waves)
 const flow:Series[]=JSON.parse(normals).runs
 const trials:Large[]=JSON.parse(slosh).rows.filter((s:Large)=>s.amplitude_mm===1)
 const series=(s:Series,name:string,k:number,unit:string,factor=1,bias=0):PlotLine=>({
  name,unit,digits:3,points:s.sample.map(r=>[r[0],factor*(r[k]-bias)])
 })
 const cases=runs.map(r=>r.name)
 const list:Study[]=[
  {tab:'接触线',name:'离线工况',options:cases,render:i=>{
   const c=runs[i],r=flow.find(v=>v.name===c.name&&v.advection==='height')!
   const a=c.recipe.values.height*.001
   return {title:'两端接触线相对平均面的高度',sub:'20 °C　/　'+r.name+'　/　水柱斜率',
    stats:[['左壁末值',mm(r.sample.at(-1)![1]-a)],['右壁末值',mm(r.sample.at(-1)![2]-a)],['动态角范围',fmt(c.minAngle,1)+'–'+fmt(c.maxAngle,1)+'°'],['接触线耗散',fmt(r.line,4)+' µJ']],
    chart:{lines:[series(r,'左壁',1,'mm',1000,a),series(r,'右壁',2,'mm',1000,a)],unit:'s',range:[0,.8],start:.12,yLabel:'相对液位 · mm'},
    note:'曲线来自标注的完整预设，按每秒 240 帧记录。接触线速度用最外水柱深度变化率估计。阻尼是待标定参数，平衡角由壁面条件给定。',ref:bench,open:['capwave',c.recipe.values]}
  }},
  {tab:'壁面几何',name:'离线工况',options:cases,render:i=>{
   const c=runs[i],g=flow.filter(v=>v.name===c.name)
   return {title:'左端水线与逐格切面的高差',sub:'同一列水量　/　3 种法线　/　每帧独立求交',
    stats:[...g.map((v,j):[string,string]=>[slope[j]+' · 两端 RMS',fmt(v.rms,2)+' µm']),['当前方法两端峰值',fmt(g[1].max,2)+' µm']],
    chart:{lines:g.map((s,j)=>series(s,slope[j],3,'µm')),unit:'s',range:[0,.8],start:.15,yLabel:'连续水线减逐格湿润长度 · µm'},
    note:'连续曲线逐列守恒，分片平面逐格守恒。镜像梯度配合中心斜面初始化，另两种以连续水线积分初始化，端壁处取平均斜率或接触斜率。差值衡量几何一致性，实际接触线未测。',ref:bench,open:['capwave',c.recipe.values]}
  }},
  {tab:'驻波',name:'阶数',options:modes.map(t=>t.p.mode+' 阶驻波'),render:j=>{
   const r=modes[j],a=r.p.amplitude
   const values={...runs.find(v=>v.recipe.values.inviscid)!.recipe.values,harmonic:r.p.mode}
   const line=(name:string,fun:(t:number,y:number)=>number):PlotLine=>({name,unit:'µm',digits:3,
    points:r.mode.map((v,i)=>[i*r.dt,1e6*fun(i*r.dt,v)])})
   return {title:'驻波振幅与无黏解析解',sub:'20 µm 初幅　/　36 × 24　/　480 Hz　/　中性壁',
    stats:[['解析频率',hz(r.exact)],['过零识别',hz(r.computed)],['频率相对差',fmt(100*r.error)+'%'],['末帧机械能占比',fmt(r.end*100,2)+'%']],
    chart:{lines:[line('体积分数',(_,y)=>y),line('线性解析',t=>a*Math.cos(t*2*Math.PI*r.exact))],unit:'s',range:[0,.8],start:.6,yLabel:'模态幅值 · µm'},
    note:'从每列水量投影得到余弦模态，使用同向过零间隔识别周期。解析解包括空气惯性、重力和表面张力。高阶更容易受离散耗散影响。打开三维实验时采用同一 480 Hz 步频。',ref:bench,open:['capwave',values,480]}
  }},
  {tab:'网格收敛',name:'深度',options:['10.00 mm','10.47 mm'],render:i=>{
   const group=batch.filter(t=>t.p.depth===(i?.01047:.01))
   const point=(v:(typeof group)[number]):Point=>[v.p.nx,100*v.error]
   const stats=group.filter(a=>[18,36,72,108].includes(a.p.nx))
   return {title:'二阶驻波频率的相对差',sub:'20 µm 初幅　/　中性壁　/　无黏性　/　480 Hz',
    stats:stats.map((v):[string,string]=>[v.p.nx+' 格',fmt(100*v.error,4)+'%']),
    chart:{lines:[{name:'相对差',unit:'%',digits:4,points:group.map(point),markers:true}],unit:'格',range:[18,108],start:36,yLabel:'数值减解析 · %'},
    note:'每个点都重新积分 0.5 s。水深 10.47 mm 用于改变气液界面在竖向单元内的位置。小网格中的误差并非只由时间步长决定。',ref:bench}
  }},
  {tab:'实测对照',name:'水深',options:['0.20 m','0.30 m','0.70 m'],render:i=>{
   const g=trials.filter(v=>v.level===[.2,.3,.7][i]),r=g.at(-1)!
   const line=(key:'crossing'|'pressure'|'analytic',name:string):PlotLine=>({name,markers:true,unit:'mHz',digits:3,
    points:g.map(a=>[a.nx,1e3*(a[key]-a.measured)])})
   return {title:'一米槽的自由衰减频率',sub:'独立实测　/　1.0 × 0.5 × 1.0 m　/　80 格主结果',
    stats:[['压力谱实测',fmt(r.measured,3)+' Hz'],['计算压力谱',hz(r.pressure)],['液位过零',hz(r.crossing)],['过零相对差',fmt(100*(r.crossing/r.measured-1))+'%']],
    chart:{lines:[line('crossing','位移过零'),line('pressure','压力谱'),line('analytic','两层解析')],unit:'格',range:[20,80],start:80,yLabel:'频率减实测 · mHz'},
    note:'三种水深都未用于拟合。论文给出自由衰减后识别的一阶频率。本地用 1 mm 扰动、20 °C、90° 接触角和自由滑移近似。该试验检验米级水槽频率，不足以检验小槽的动态接触角。',ref:lab}
  }}
 ]
 showStudies(host,list,0,open)
}
