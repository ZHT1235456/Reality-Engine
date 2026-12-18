import type {RecoveryFile} from './run.ts'
export type Trial={
 id:string;title:string;file:RecoveryFile;route:string;end:string;success:boolean
 water:number;pack:number;use:number;time:number;dock:number;reset:number;home:number;peak:number;error:number
 obs:number[];data:number[][]
}
/** 1 Hz reports + event frames. The cursor never extrapolates beyond a
 * terminated experiment. No solver state is populated by these plots. */
export function comparison(host:HTMLElement,results:Trial[],launch?:(f:RecoveryFile)=>void){
 const groups=[
  ['recentA','recentB','本次会话 · 最近两次任务','最近两次','显示最近两次结束的任务，包含失败或中止的记录。对比时请留意初态和干预操作是否一致。'],
  ['east54','west54','54% 电量 · 东井与西井','选择接驳点','同一批测量、同一电量，只有电源车的目的地不同。东井距离近，管网损失较高。西井路程更长，水泵所需扬程较低。'],
  ['relief','stall','抢修 · 均压与直接反转','减载与牵引力','两次均选东井，卡堵时的水位、压差和余电相同。A 停下应急泵回补泵井。B 在继续排水时尝试反转。切换至电机温度、反向行程查看差别。'],
  ['manual','stall','同一反转指令 · 不同水头','指令与工况','A 先手动停泵，观察压差变小后下达直接反转指令，成功后恢复排水。B 在原负载下直接反转。两次反转使用相同的驱动模型。'],
  ['relief','reliefWest','抢修 · 不同接驳位置','运输与抢修','同为 78% 初始电量，两组都在感知卡堵后停泵均压。早期的接驳井选择会影响故障被发现的时间和抢修期间可用的电量。'],
  ['jam','service','卡堵 · 保护停机与自主抢修','保护策略','相同的故障和来水。A 检测到卡堵后保护停机，B 允许控制器自动减载，改派 H-24 持续压住反转触板。'],
  ['storm','west','暴雨 · 自动与改派','自动派车与人工改派','同为暴雨，移动电源初始荷电 92%。自动调度优先采用能满足余量的近端路线，人工选择更远的旁通。'],
  ['west','interrupt','西井 · 供电中断','中断供电的代价','两次均选西井。第二次在 97.6 s 发出停应急泵指令，在 155.3 s 恢复，水量和惯量继续演化。'],
  ['storm','jam','暴雨 · 格栅污堵','清污能力与水头差','第二次同时提高含污量并锁死清污耙。电机高负载、检测不到行程时，任务中止。'],
  ['clear','surge','不同雨量和尾水','负荷改变后的调度','两组来水、尾水、污物和故障位置不同。这是两种总体工况，无法从中分离单个参数的影响。'],
  ['signal','lowHead','双尺 · 信号中断与量程不足','观测可信度','A 无法收到有效观测。B 能够读出双尺，但堰流水头过低。两种情况都会阻止后续派遣。'],
  ['signal','reserve','观测失效与电量不足','不同的失败机制','水尺丢帧会阻止后续调度，移动电量不足则可能在送电后才暴露。两种失败发生在不同的环节。']
 ].filter(pair=>pair.slice(0,2).every(key=>results.some(t=>t.id===key)))
 if(!groups.length){host.textContent='暂无成对试验记录';return}
 let current=0,variable=0,t=0,zoom=false,from=0,to=1
 let windows:number[]=[]
 const byId=(q:string)=>host.querySelector<HTMLElement>('[data-bind="'+q+'"]')!
 const ff=(n:number,d=1)=>n.toFixed(d)
 const clock=(n:number)=>{
  const t=Math.round(n*10)
  return n<0?'未到达':String(Math.floor(t/600)).padStart(2,'0')+':'+String(Math.floor(t/10)%60).padStart(2,'0')+'.'+t%10
 }
 const metrics=[
  ['前池水位','m',1.04,'复位线 1.04 m',3],['剩余电量','%',3.5,'放电下限 3.5%',1],['合计排量','L/s',0,'',1],
  ['故障回路温度','°C',43,'复位线 43 °C',1],['格栅水头差','mm',122,'清污请求 122 mm',1],
  ['解卡电机温度','°C',67,'热保护 67 °C',1],['反向行程','mm',180,'退出导槽 180 mm',1]
 ] as const
 host.innerHTML='<div class="study"><div class="compareTools"><select data-bind="pair" aria-label="选择对照试验">'+groups.map((g,i)=>'<option value="'+i+'">'+g[2]+'</option>').join('')+'</select><select data-bind="variable" aria-label="指标">'+metrics.map((m,i)=>'<option value="'+i+'">'+m[0]+'</option>').join('')+'</select></div><p data-bind="why"></p><div class="studyRow"><div data-bind="legend"></div><button type="button" data-bind="scale" hidden></button></div><div data-bind="trace"></div><input data-bind="cursor" aria-label="对照时刻" type="range" min="0" step=".1"><div data-bind="tip"></div><div data-bind="table"></div><div data-bind="launch"></div><small>来自固定步长重算的数值记录。每秒与事件帧保留读数，游标显示不晚于该时刻的最近样本，终止后不外推。尚无实站实验标定。</small></div>'
 const get=(k:number)=>results.find(a=>a.id===groups[current][k])!
 const cursor=byId('cursor') as HTMLInputElement
 const trace=byId('trace')
 const color=['#82acff','#6be6c9']
 const height=196,width=720,start=48,end=706,top=17,bottom=164
 const ceiling=()=>Math.max(.1,get(0).time,get(1).time)
 const px=(n:number)=>start+(end-start)*(n-from)/(to-from)
 function scale(on:boolean){
  zoom=on&&windows.length>0
  from=zoom?Math.max(0,Math.min(...windows)-10):0
  to=zoom?Math.min(ceiling(),Math.max(...windows)+64):ceiling()
  if(to<=from){from=0;to=ceiling()}
  byId('scale').textContent=zoom?'查看全程':'放大抢修时段'
  byId('scale').hidden=!windows.length
  cursor.min=String(from);cursor.max=String(to)
  t=Math.min(to,Math.max(from,t))
  if(zoom&&t===to)t=Math.min(...windows)
 }
 function tip(){
  const [,unit,,,digits]=metrics[variable]
  cursor.value=String(t)
  const text=[0,1].map(i=>{
   const r=get(i),p=r.data.findLast(row=>row[0]<=t+.00001)
   return '<b style="color:'+color[i]+'">'+(i?'B　':'A　')+(p&&t<=r.time+.00001?ff(p[1+variable],digits)+' '+unit:'已终止')+'</b>'
  })
  byId('tip').innerHTML='<time>'+clock(t)+'</time>'+text.join('')
  byId('cross').setAttribute('x1',String(px(t)));byId('cross').setAttribute('x2',String(px(t)))
 }
 function graph(){
  const [,unit,mark,label]=metrics[variable]
  const runs=[get(0),get(1)]
  const value=(p:number[])=>p[1+variable]
  const view=runs.map(r=>r.data.filter(p=>p[0]>=from&&p[0]<=to))
  const high=Math.max(mark,...view.flatMap(v=>v.map(value)))
  const lo=Math.min(mark,...view.flatMap(v=>v.map(value)))
  const gap=[.1,10,15,10,25,10,40][variable]
  const max=Math.ceil((high+.16*gap)/gap)*gap,min=Math.max(0,Math.floor((lo-gap*.3)/gap)*gap)
  const yy=(n:number)=>bottom-(bottom-top)*(n-min)/(max-min)
  let svg='<svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="对照曲线"><g font-size="12" font-family="Consolas,monospace" fill="#a2b4c8">'
  for(let i=0;i<=4;i++){
   const v=min+(max-min)*i/4,h=yy(v)
   const label=Number(v.toFixed(variable===0?2:1))
   svg+='<path stroke="#2a4051" d="M'+start+','+h+'H'+end+'"/><text x="41" y="'+(h+4)+'" text-anchor="end">'+label+'</text>'
  }
  for(let i=0;i<=4;i++){
   const tick=from+(to-from)*i/4,x=px(tick)
   svg+='<text x="'+x+'" y="187" text-anchor="'+(i===4?'end':i===0?'start':'middle')+'">'+clock(tick).slice(0,5)+'</text>'
  }
  svg+='<text x="2" y="12">'+unit+'</text>'
  if(label)svg+='<path stroke="#aec6d4" stroke-dasharray="4 5" d="M'+start+','+yy(mark)+'H'+end+'"/><text x="700" y="'+(yy(mark)-4)+'" text-anchor="end">'+label+'</text>'
  for(const [k,r] of runs.entries()){
   const points=view[k].map(p=>ff(px(p[0]))+','+ff(yy(value(p)))).join(' ')
   if(points)svg+='<polyline fill="none" stroke-width="2.3" stroke-linejoin="round" stroke="'+color[k]+'" points="'+points+'"/>'
   if(r.time>=from&&r.time<=to)svg+='<circle fill="'+color[k]+'" r="4" cx="'+px(r.time)+'" cy="'+yy(value(r.data.at(-1)!))+'"/>'
  }
  trace.innerHTML=svg+'<line data-bind="cross" y1="12" y2="'+bottom+'" stroke="#dbf1ff" opacity=".75"/></g></svg>'
  tip()
 }
 function render(){
  const [a,b]=[get(0),get(1)],r=[a,b]
  const choices=byId('variable') as HTMLSelectElement
  for(const [i,option] of Array.from(choices.options).entries())option.disabled=r.some(s=>s.data[0].length<=i+1)
  if(choices.options[variable].disabled){variable=0;choices.value='0'}
  windows=r.flatMap(trial=>trial.file.events.filter(e=>e.id==='unload'||e.id==='pull').map(e=>e.tick/10))
  if((a.id==='relief'||a.id==='manual')&&b.id==='stall'&&!choices.options[5].disabled){
   variable=5;choices.value='5'
  }
  t=Math.min(a.time,b.time);scale(variable>=5)
  byId('why').textContent=groups[current][4]
  byId('legend').innerHTML=r.map((q,i)=>'<span style="color:'+color[i]+'">'+(i?'B':'A')+'　'+q.title+'</span>').join('')
  const command=(trial:Trial)=>{
   const e=trial.file.events.find(v=>v.id==='unload'||v.id==='pull')
   if(!e)return trial.file.spec.rescue===1?'自动均压':'—'
   return clock(e.tick/10)+'　'+(e.id==='unload'?'停泵均压':'直接反转')
  }
  const lines:[string,(s:Trial)=>string][]=[
   ['初态',q=>ff(q.file.spec.runoff)+' L/s · '+ff(q.file.spec.charge*100)+'%'],['人工操作',q=>q.file.events.length+' 次'],
   ['结果',q=>q.success?'已恢复独立排涝':q.end],['任务耗时',q=>clock(q.time)],['接驳点',q=>q.route],
   ['电源车到位',q=>clock(q.dock)],['主泵复位',q=>clock(q.reset)],['电源车回收',q=>clock(q.home)],
   ['前池峰值',q=>ff(q.peak,3)+' m'],['累计外排',q=>ff(q.water,2)+' m³'],['移动电源输出',q=>ff(q.use)+' Wh'],['剩余电量',q=>ff(q.pack)+'%']
  ]
  if(!choices.options[5].disabled)lines.push(['抢修指令',command],['解卡电机采样峰值',q=>ff(Math.max(...q.data.map(p=>p[6])))+' °C'],['反向行程',q=>ff(q.data.at(-1)![7])+' mm'])
  byId('table').innerHTML=lines.map(([key,fn])=>'<div><span>'+key+'</span>'+r.map(q=>'<b>'+fn(q)+'</b>').join('')+'</div>').join('')
  if(launch){
   byId('launch').innerHTML='<button data-bind="a">按 A 记录复算</button><button data-bind="b">按 B 记录复算</button>'
   byId('a').onclick=()=>launch(a.file);byId('b').onclick=()=>launch(b.file)
  }
  graph()
 }
 byId('pair').onchange=e=>{current=Number((e.target as HTMLSelectElement).value);render()}
 byId('variable').onchange=e=>{variable=Number((e.target as HTMLSelectElement).value);if(variable>=5)scale(true);graph()}
 byId('scale').onclick=()=>{scale(!zoom);graph()}
 cursor.oninput=()=>{t=Number(cursor.value);tip()}
 trace.onpointermove=trace.onclick=e=>{
  const box=trace.getBoundingClientRect()
  t=Math.max(from,Math.min(to,from+((e.clientX-box.x)/box.width*width-start)/(end-start)*(to-from)))
  t=Math.round(t*10)/10;tip()
 }
 render()
}
