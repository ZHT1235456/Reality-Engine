import {routePlot,type RoutePlot} from './route-plot.ts'
import {benchPlot,type Point,type BenchPlot} from './bench-plot.ts'
import './studies.css'
import type {Values} from '../experiments/lab.ts'
import type {modalTrial,curve,ringdown,observed} from '../../reference/absorber.ts'
import type {SpinBench} from '../experiments/spin.ts'

type Modal=ReturnType<typeof modalTrial>
type AbsorberReport={plain:Modal;frozen:Modal;sensitivity:Modal[];observed:typeof observed;frf:ReturnType<typeof curve>[];decay:ReturnType<typeof ringdown>}
type Stats={rmse:number;mae:number;max:number;n:number;mape:number}
type ThrustPoint={curve:string;pct:number;observed:number;predicted:number;reference:number}
type MotorReport={thrust:{settings:{curve:string;held:Stats;heldReference:Stats;ratio:number}[];summary:{held:Stats};held:ThrustPoint[]};
 signals:{scores:{id:string;quality:string;timestamp:string;run:string;measured:{df:number;peak:number;rms:number;centroid:number};bins:number[]}[]}}
type SpinReport={results:{input:Values;rpm:number;zAC:number;final:ReturnType<SpinBench['values']>}[]}
type Sheet={title:string;sub:string;stats:[string,string][];note:string;ref:string;open?:[string,Values,number?]}&({chart:BenchPlot}|{route:RoutePlot}|{draw:(node:HTMLElement)=>()=>void})
export type Study={tab:string;name:string;options:string[];render:(i:number)=>Sheet}
const paper='Özer 等　·　Shock and Vibration　2015　/　10.1155/2015/154892　/　CC BY　图线读数'
const rig='Albaraj 等　·　Zenodo　/　10.5281/zenodo.24144742　/　CC BY 4.0　换算及频谱处理'
const f=(x:number,n=2)=>x.toFixed(n)
function analyses(a:AbsorberReport,p:MotorReport,s:SpinReport):Study[]{
 const available=p.signals.scores,thrust=p.thrust
 return [
  {tab:'分裂峰',name:'支承设计',options:['固定预测 · 双臂','参照 · 单梁','探索 · 接头内移 80 mm'],render:i=>{
   const single=i===1
   const m=i===0?a.frozen:single?a.plain:a.sensitivity.find(x=>x.inset===80&&x.k===0)!
   const src=single?a.observed.primary:a.observed.twin
   const raw=src.curve.filter(r=>r[0]>=2&&r[0]<=13)
   const f0=Math.max(...a.frf[[1,0,2][i]].samples.map(x=>x.amplitude)),s0=Math.max(...raw.map(t=>t[1]))
   const model:Point[]=a.frf[[1,0,2][i]].samples.map(x=>[x.hz,x.amplitude/f0])
   const readings:Point[]=raw.map(t=>[t[0],t[1]/s0])
   const pair=(values:number[],n:number)=>values.map(x=>f(x,n)).join(' / ')
   return {title:single?'无附件单梁的共振频率':'双臂吸振器的共振频率',sub:single?'已知单峰 · 用于几何核查':i===0?'固定预测 · 两峰偏差均超过 5%':'后验探索 · 安装位置未实测',
    stats:[['试验峰位 · Hz',pair(m.target,1)],['模型固有频率 · Hz',pair(m.hz,3)],['相对差 · %',pair(m.percent,2)],['峰频 RMSE · Hz',f(m.metrics.rmse,4)]],
    chart:{lines:[{name:'模型柔度',points:model},{name:'试验电压',points:readings,markers:true}],range:[2,13],log:true,unit:'Hz',yLabel:'各自归一化幅度 · 对数',
     peaks:[...m.hz.map(x=>({x,line:0})),...m.target.filter(()=>!single).map(x=>({x,line:1}))],start:m.hz[0]},
    note:'曲线分别来源于单位谐波力下的端点柔度和脉冲试验电压。只比较峰频。原论文记录 5 s，比较基准按 0.2 Hz 分箱。模型忽略非对称振型和端部转动惯量。图线归一化不表示位移量纲相同。',
    ref:paper,open:['absorber',{twin:single?0:1,inset:m.inset}]}
  }},
  {tab:'自由衰减',name:'时间分组',options:['同次记录 · 40 个周期'],render:()=>{
   const {decay:d}=a
   const series=(y:number[]):Point[]=>y.map((v,i)=>[(i+.5)/8,1000*v])
   return {title:'单梁卸载后的振动包络',sub:'同一记录 · 先拟合 2 s，再比较后 3 s',
    stats:[['拟合阻尼比',f(a.observed.ringdown.estimatedDamping*100,4)+' %'],['后段 MAE',f(1000*d.holdout.mae)+' mV'],['后段 RMSE',f(1000*d.holdout.rmse)+' mV'],['恒幅基准 RMSE',f(d.constant.rmse*1000)+' mV']],
    chart:{lines:[{name:'模型包络',points:series(d.predicted),digits:2,unit:'mV'},{name:'试验包络',points:series(d.observed),unit:'mV',digits:2,markers:true}],
    range:[0,5],unit:'s',yLabel:'电压半极差 · mV',highlight:{start:0,end:2,name:'拟合区间'},start:3.6},
    note:'论文图线的顶点间隔不均匀。每 1/8 秒只读取一次电压极差的一半。前 16 段估计衰减和幅标，后 24 段单独评分。该对照不提供电压到位移或加速度的绝对标定。',ref:paper,
    open:['absorber',{twin:0,amplitude:0,pull:1,damping:a.observed.ringdown.estimatedDamping*100}]}
  }},
  {tab:'调速扫描',name:'输出量',options:['横向位移 · AC','加速度计 · RMS','管根峰值应力'],render:i=>{
   const units=['mm','m/s²','MPa'],unit=units[i]
   const groups=[1,4,8].map(offset=>s.results.slice(8,50).filter(r=>r.input.offset===offset))
   const values=groups.map(g=>g.map(r=>[r.input.rpm,[r.zAC,r.final.rms,r.final.maxStress][i]] as Point))
   const peak=groups[1].reduce((a,b)=>a.zAC>b.zAC?a:b)
   const average=groups[1].find(r=>r.input.rpm===5100)!
   return {title:'延长臂转子响应',sub:'42 次设计计算 · 尚无同件实测',
    stats:[['自由跨','250 mm'],['一阶固有频率',f(average.final.modeHz)+' Hz'],['4 g·mm 横移最大工况',peak.input.rpm+' rpm'],['该工况平均转速',f(peak.rpm,1)+' rpm']],
    chart:{lines:values.map((points,j)=>({name:[1,4,8][j]+' g·mm',points,markers:true,unit,digits:i===0?5:2})),range:[2400,6400],unit:'rpm',yLabel:['端部横移','加速度计','根部弯曲应力'][i]+' · '+unit,start:5100},
    note:'横轴为目标转速，每个点独立从静止启动并运行 8 s。位移以最后 2 s 去均值后计算有效值，加速度计取最后完整窗口，应力取过程峰值。峰位取决于扫描间距，连线仅便于查阅。',ref:'Reality Engine　/　Q-470　/　16 kHz 机械积分　/　1 kHz 采集',
    open:['spin',{rpm:peak.input.rpm,offset:4}]}
  }},
  {tab:'静推力',name:'留出组',options:thrust.settings.map(g=>g.curve.split('/')[0]+(g.curve.endsWith('/post_prop')?' · 桨叶':' · 电机和桨叶')),render:i=>{
   const t=thrust.settings[i],d=thrust.held.filter(x=>x.curve===t.curve).sort((a,b)=>a.pct-b.pct)
   const signal=(key:'predicted'|'observed'|'reference'):Point[]=>d.map(r=>[r.pct,r[key]])
   return {title:'9450 动力台架的静推力',sub:'R1 拟合 · 整组留出 R2 至 R5',
    stats:[['预测比例',f(t.ratio,4)],['该组 RMSE',f(t.held.rmse,3)+' N'],['健康参照 RMSE',f(t.heldReference.rmse,3)+' N'],['全部 40 点 RMSE',f(thrust.summary.held.rmse,3)+' N']],
    chart:{lines:[{name:'R1 比例预测',points:signal('predicted'),markers:true,unit:'N'},{name:'实测',points:signal('observed'),markers:true,unit:'N'},{name:'健康参照',points:signal('reference'),unit:'N'}],range:[20,100],unit:'%',yLabel:'静推力 · N',start:80},
    note:'同一配置仅使用第一组估计输出比例。其余整组用来检验迁移能力，各组共享健康参照。数据有多种负载与采样条件，不能从静推力差直接推断某个零件损伤。此处桨叶与 Q-470 型号不同。',ref:rig}
  }},
  {tab:'振动实测',name:'采集段',options:available.map(t=>t.id+'　'+t.timestamp.slice(5,16).replace('T',' ')),render:i=>{
   const a=available[i],ref=available.find(c=>c.run===a.run)!
   const points=(s:typeof a):Point[]=>s.bins.map((u,j)=>[(8*j+3.5)*s.measured.df,u*1000])
   const lines=[{name:'采集段',points:points(a),unit:'mV',digits:3}]
   if(a!==ref)lines.push({name:ref.id,points:points(ref),unit:'mV',digits:3})
   return {title:'台架加速度计的原始电压谱',sub:'1 kHz · 87 份间歇记录 · '+a.id,
    stats:[['主峰',f(a.measured.peak)+' Hz'],['带内 RMS',f(a.measured.rms*1000)+' mV'],['谱质心',f(a.measured.centroid)+' Hz'],['频率分辨率',f(a.measured.df,4)+' Hz']],
    chart:{lines,range:[0,500],unit:'Hz',yLabel:'频带电压有效值 · mV · 对数',log:true,start:a.measured.peak},
    note:'原始质量标记 '+a.quality+'。按完整采集块计算功率谱，统计频带 20 ～ 480 Hz。绘图把相邻 8 个频率格合为一组，末组包含奈奎斯特频点。参照为该轮首份记录，未把电压换算成加速度。',ref:rig}
  }}
 ]
}
export type OpenTrial=(id:string,params:Values,hz?:number)=>void
export async function showBenchmarks(host:HTMLElement,start:string,open:OpenTrial){
 const [a,p,s]=await Promise.all([import('../../reports/absorber.json?raw'),import('../../reports/propulsion.json?raw'),import('../../reports/spin.json?raw')])
 if(!host.isConnected)return
 const list=analyses(JSON.parse(a.default),JSON.parse(p.default),JSON.parse(s.default))
 showStudies(host,list,start==='spin'?2:0,open)
}
export function showStudies(host:HTMLElement,list:Study[],initial:number,open:OpenTrial){
 const state=list.map(()=>0)
 host.className='bx'
 host.innerHTML='<nav aria-label="对照项目"></nav><div class="bx-heading"><div><small></small><h3></h3></div><label><span></span><select aria-label="对照工况"></select></label></div><div class="bx-stats"></div><div class="bx-view"></div><p></p><section class="bx-source"><small></small><button>重置并打开此实验 ↗</button></section>'
 const tabs=host.querySelector('nav')!,select=host.querySelector('select')!,launch=host.querySelector('.bx-source button') as HTMLButtonElement
 const buttons=list.map((t,k)=>{
  const b=document.createElement('button');b.textContent=t.tab;b.onclick=()=>change(k);tabs.append(b);return b
 })
 let dispose:(()=>void)|undefined
 host.closest('dialog')?.addEventListener('close',()=>dispose?.(),{once:true})
 function change(k:number){
  const study=list[k],d=study.render(state[k])
  buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===k)))
  host.querySelector('h3')!.textContent=d.title;host.querySelector('small')!.textContent=d.sub
  host.querySelector('label span')!.textContent=study.name
  select.replaceChildren(...study.options.map((name,i)=>new Option(name,String(i))))
  select.value=String(state[k]);select.disabled=study.options.length===1
  select.onchange=()=>{state[k]=Number(select.value);change(k)}
  host.querySelector('.bx-stats')!.innerHTML=d.stats.map(([k,v])=>'<div>'+k+'<strong>'+v+'</strong></div>').join('')
  host.querySelector('p')!.textContent=d.note;host.querySelector('.bx-source small')!.textContent=d.ref
  launch.hidden=!d.open
  launch.onclick=()=>{if(d.open)open(...d.open)}
  dispose?.()
  const node=host.querySelector<HTMLElement>('.bx-view')!
  dispose='draw' in d?d.draw(node):'route' in d?routePlot(node,d.route):benchPlot(node,d.chart)
 }
 change(initial)
}
