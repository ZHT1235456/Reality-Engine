import {el,icon} from './layout.ts'
import {format,sample} from './plot.ts'
import {traceIndices} from '../sensors/trace.ts'
import {theme} from './themes.ts'
import type {Channel,Frame,Experiment,Action} from '../experiments/lab.ts'

const preferred:Record<string,string[]>={
 clearance:['height','speed','forceTime','first'],
 workcell:['gap','effortPct','mass','kinetic'],
 shoal:['surge','bottom','beams','cloudRMSE'],trail:['comV','available','mapMAE','tilt'],stair:['distance','available','planError','tilt'],
 absorber:['dynamic','f1','f2','absorber'],spin:['rpm','tipZ','spectrum','modeHz'],thermal:['peak','current','voltage','weakest'],endurance:['y','lift','minV','driveGain'],aerial:['y','estError','attError','power'],survey:['vx','stopGap','estError','laserHits'],usv:['surge','roll','draft','liters'],
 quadruped:['comV','height','support','torque'],humanoid:['comV','distance','tilt','support'],
 uav:['y','rpm','lift','soc'],takeoff:['y','speed','rpm','soc'],ugv:['vx','distance','normal','tilt'],
 landing:['y','peak','armSet','fractures'],prop:['rpm','force','power','amps']
}
export const printSignal=(c:Channel,v:number)=>c.key==='navPhase'?['前出侦察','收拢','绕行','复阵','停航'][v]??'—':c.key==='pattern'?['矩形','楔形','斜列'][v]??'—':c.key==='maneuver'?['巡航','绕行','跨越','跳沟','停车'][v]??'—':c.key==='incidence'&&v===-181?'—':(c.key==='first'||c.key==='toi'||['lossTime','bottom','quayGap','ttl','limit','laserGap','stopTime','stopGap','trueGap','laserAge','imageAge','gpsAge','gpsError','ageAtDetection','mapAge','gnssAge','uwbAge','imuAge'].includes(c.key)&&v===-1)&&v<0?'—':format(v,c.digits)
// Reading layout after each signal write forced several full document
// style/layout passes per frame. Keep CSS-pixel sizes from the last
// ResizeObserver delivery. Rebind when telemetry replaces its canvases.
const sizes=new WeakMap<Element,{w:number;h:number}>()
let observer:ResizeObserver|undefined
export function instrumentSizes(invalidate:()=>void){
 observer?.disconnect()
 observer=new ResizeObserver(entries=>{
  for(const {target,contentRect:r} of entries)sizes.set(target,{w:Math.round(r.width),h:Math.round(r.height)})
  invalidate()
 })
 for(const canvas of document.querySelectorAll('#telemetry canvas, #rulerTrack'))observer.observe(canvas)
}
function context(el:HTMLCanvasElement){
 const {w,h}=sizes.get(el)??{w:0,h:0}
 if(!w||!h)return
 const dpr=devicePixelRatio
 if(el.width!==Math.round(w*dpr)||el.height!==Math.round(h*dpr)){
  el.width=Math.round(w*dpr);el.height=Math.round(h*dpr)
 }
 const c=el.getContext('2d')!
 c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h)
 return {c,w,h}
}
export function telemetry(d:Experiment,pick:(key:string)=>void,keys=preferred[d.id]??[]){
 const list=keys.map(k=>d.channels.find(c=>c.key===k)).filter((x):x is Channel=>!!x)
 const channels=[...new Set([...list,...d.channels])].slice(0,4)
 const loads=el('supportLoads')
 const energy=d.id==='thermal'||d.id==='endurance'
 const feet=energy?['01','02','03','04']:(d.id==='quadruped'||d.id==='trail')?['左前','右前','左后','右后']:(d.id==='humanoid'||d.id==='stair')?['左足','右足']:d.id==='ugv'?['左前','右前','左后','右后']:(d.id==='usv'||d.id==='shoal')?['左舷','右舷']:[]
 const base=energy?'cellV':(d.id==='usv'||d.id==='shoal')?'water':d.id==='ugv'?'load':'foot'
 loads.hidden=!feet.length
 loads.innerHTML=feet.length?'<div><span>'+(energy?'电芯电压':base==='water'?'舱内积水':base==='load'?'轮胎载荷':'足底载荷')+'</span><b></b><small>'+(energy?'V':base==='water'?'L':'N')+'</small></div>'+feet.map((l,i)=>'<button title="'+(energy?'查看片压':'查看载荷')+' · '+l+'"><span>'+l+'</span><i><i></i></i><strong>'+i+'</strong></button>').join(''):''
 const bars=Array.from(loads.querySelectorAll('button')).map((el,i)=>{
  const key=base==='water'?['port','starboard'][i]:base+i
  el.onclick=()=>pick(key)
  return {value:el.querySelector('strong')!,bar:el.querySelector('i i') as HTMLElement,key}
 })
 const status=loads.querySelector('b'),description=el('desc'),caption=description.textContent
 const panel=el('telemetry')
 panel.innerHTML=channels.map(c=>'<button title="查看曲线 · '+c.label+'"><span>'+c.label+'</span><div><strong></strong><small>'+c.unit+'</small></div><canvas aria-hidden="true"></canvas></button>').join('')+
 '<button class="moreSignals">'+icon('ChartSpline',15)+'全部测量 '+icon('ChevronRight',12)+'</button>'
 const rows=Array.from(panel.querySelectorAll('button'))
 rows.at(-1)!.onclick=()=>pick('')
 const entries=channels.map((c,i)=>{
  const row=rows[i]
  row.onclick=()=>pick(c.key)
  return {signal:c,value:row.querySelector('strong')!,trace:row.querySelector('canvas')!}
 })
 return (frames:Frame[],i:number)=>{
  const scheme=theme(),m=frames[i].values
  let subtitle=caption
  if(m.guardEnabled!==undefined&&m.scanCount>0){
   subtitle=m.observedEdge&&m.edgeRange>0?
    (m.guardEnabled?'测得前缘 ':'保护关闭 · 前缘 ')+m.edgeRange.toFixed(2)+' m · 停步阈值 '+m.brakeRange.toFixed(2)+' m':
    (m.guardEnabled?'扇扫 '+m.supportRays+' 束 · ':'保护关闭 · ')+(m.scanStale?'观测中断':Math.round(m.scanAge)+' ms 帧龄')
  }
  if(d.id==='shoal'){
   subtitle=m.emergency?'电调输入失压 · 单桨减速　/　检出于 '+m.lossTime.toFixed(3)+' s':m.bedImpulse>0?'水底接触 · 累积法向冲量 '+m.bedImpulse.toFixed(1)+' N·s':m.stopCause?(m.stopCause===1?'测深':'雷达')+'触发驻停 · 航线横差 '+m.trackError.toFixed(2)+' m':m.stale?'测深观测中断 · 已收 '+m.pings+' 帧':m.pings?'纵坡 '+m.grade.toFixed(1)+'%　/　发射至今 '+Math.round(m.ttl*1000)+' ms　/　'+m.soundings+' 测点':caption
  }
  if(d.id==='trail'||d.id==='stair'){
   subtitle=m.blind?'建图已暂停 · 保留传感器采集':!m.mapEnabled?'平面基准 · 高程不参与控制':m.mapAge<0&&i>0?'等待地形观测':m.mapAge>.5?'地形观测中断 · '+m.mapAge.toFixed(1)+' s':m.validAge<0&&i>0?'测量覆盖不足 · 等待建图':m.validAge>.55?'前方观测已过期':m.odometry?(m.odometry===1?'滚动接触':'点接触')+' · 机载定位偏差 '+m.odoError.toFixed(1)+' mm':m.limited?'探测到台阶 · 限速 '+m.allowed.toFixed(2)+' m/s':caption
  }
  if(d.id==='absorber'){
   const error=m.invalid?'超过小变形范围 · 结果仅供诊断':null
   const title=error??(!m.loadOn?'激励源已关闭':caption)
   if(description.textContent!==title)description.textContent=title
   description.classList.toggle('warning',!!error)
  }
  if(d.id==='spin'){
   const error=m.invalid?'已越过小挠度范围 · 结果仅供诊断':m.clips?'加速度计超量程 · 削顶 '+m.clips+' 次':null
   const title=error??(m.cutoff?'驱动断开 · 自由滑转':caption)
   if(description.textContent!==title)description.textContent=title
   description.classList.toggle('warning',!!error)
  }
  if(bars.length){
   const total=bars.reduce((s,b)=>s+Math.max(0,m[b.key]),0)
   const alert=energy?(m.trip?'热保护已断开':m.weakest<1e-8?'最低电量已耗尽':m.limited?'限流中 · 上限 '+m.limit.toFixed(2)+' A':m.connected===0?'负载已断开':null):base==='water'?(m.displaced>0&&m.mass>m.capacity?'排水容量不足':Math.abs(m.roll)>80?'大角度倾覆':m.quayLoad>0?'接触码头':m.bedImpulse>0&&m.contacts?'水底接触':m.holeArea>0?'开口 '+m.holeArea.toFixed(1)+' cm² · '+m.inflow.toFixed(2)+' L/s':null):m.tripped?'倾倒保护 · 驱动已停':m.ledgeStop?'临边停步 · 触发于 '+m.stopTime.toFixed(2)+' s':m.rangeHold&&m.scanStale?'扇扫不可用 · 暂停前行':m.broken?'传动轴断裂 × '+m.broken:m.offline?'局部断电':m.active===0?'驱动已停':null
   if(status){status.textContent=total.toFixed(energy?2:1);status.classList.toggle('muted',total<1)}
   if(description.textContent!==(alert??subtitle))description.textContent=alert??subtitle
   description.classList.toggle('warning',!!alert)
   for(const {value,bar,key} of bars){
    const f=Math.max(0,m[key])
    bar.style.transform='scaleX('+(energy?Math.min(1,Math.max(0,(f-3)/1.2)):total>=.001?f/total:0)+')'
    value.textContent=f.toFixed(energy?2:f<100?1:0)
   }
  }
  for(const {signal,value,trace} of entries){
   const v=(k:number)=>sample(signal,frames[k])
   const reading=printSignal(signal,v(i))
   if(value.textContent!==reading)value.textContent=reading
   const p=context(trace)
   if(!p||i<1)continue
   const {w,h,c}=p
   const seconds=d.id==='spin'&&['rpm','tipZ'].includes(signal.key)?.08:2*(d.speed??1)
   const span=Math.min(i,Math.max(1,Math.round(i/frames[i].time*seconds)))
   let lo=Infinity,hi=-Infinity
   const indices=traceIndices(i-span,i,w,v),values=indices.map(v),count=indices.length-1
   for(const x of values)if(Number.isFinite(x)){lo=Math.min(lo,x);hi=Math.max(hi,x)}
   if(!Number.isFinite(lo))continue
   const range=Math.max(2*10**-signal.digits,hi-lo)
   const y=(x:number)=>h*.5-(x-(hi+lo)*.5)*(h-6)/range
   const color=signal===channels[0]?scheme.chart:scheme.mark
   const g=c.createLinearGradient(0,0,w,0)
   g.addColorStop(0,color+'16');g.addColorStop(1,color+'d2')
   c.strokeStyle=g;c.lineWidth=1.25;c.beginPath()
   for(let j=0;j<=count;j++)if(Number.isFinite(values[j])){
    const x=(w-3)*(1-(i-indices[j])/span)
    if(!j||!Number.isFinite(values[j-1]))c.moveTo(x,y(values[j]))
    else c.lineTo(x,y(values[j]))
   }
   c.stroke()
   if(Number.isFinite(values[count])){c.fillStyle=color;c.beginPath();c.arc(w-3,y(values[count]),2,0,2*Math.PI);c.fill()}
  }
 }
}
export function timeline(index:number,last:number,total:number,dt:number,actions:Action[],impacts:import('../experiments/impacts.ts').Impact[]=[]){
 const canvas=el<HTMLCanvasElement>('rulerTrack'),p=context(canvas)
 if(!p)return
 const {w,h,c}=p,scheme=theme(),tmax=total*dt,at=index/total,recorded=last/total
 const span=w-7,x=(t:number)=>3.5+t*span
 const count=Math.round(w/7)
 c.lineWidth=1
 for(let i=0;i<=count;i++){
  const t=i/count,u=Math.round(x(t))+.5
  c.strokeStyle=t<=at?scheme.chart+'e0':t<=recorded?scheme.mark+'a0':scheme.label+'72'
  const tall=i%5===0||i===count
  c.beginPath();c.moveTo(u,h*.5-(tall?8:4));c.lineTo(u,h*.5+(tall?8:4));c.stroke()
 }
 if(at>0){c.fillStyle=scheme.chart+'30';c.fillRect(x(0),h*.5-1,x(at)-x(0),2)}
 if(recorded>at){c.fillStyle=scheme.chart+'8a';c.fillRect(x(at),h*.5-.5,x(recorded)-x(at),1)}
 c.fillStyle=scheme.chart
 for(const a of actions){
  const u=x(a.tick/total)
  c.beginPath();c.moveTo(u-2.75,2);c.lineTo(u+2.75,2);c.lineTo(u,6);c.fill()
 }
 if(impacts.length){
  c.fillStyle=scheme.compare
  let previous=-10
  for(const {event} of impacts){
   const u=x(event.time/tmax)
   if(u-previous<2)continue
   previous=u
   c.beginPath();c.moveTo(u-3,h-2);c.lineTo(u,h-7);c.lineTo(u+3,h-2);c.fill()
  }
 }
 const tip=el('seekTip'),seek=el<HTMLInputElement>('seek')
 seek.onpointermove=e=>{
  const a=Math.min(1,Math.max(0,(e.clientX-seek.getBoundingClientRect().left-3.5)/span))
  const time=a*tmax
  tip.hidden=false;tip.style.left=Math.min(w-42,Math.max(42,x(a)))+'px'
  const label=a>recorded?'求解至 ':'回放至 '
  const nearest=impacts.length?impacts.find(h=>Math.abs(h.event.time-time)*span<3.5*tmax):undefined
  tip.textContent=nearest?'冲击　'+(nearest.event.time*1000).toFixed(4)+' ms':label+time.toFixed(tmax<1?5:3)+' s'
 }
 seek.onpointerleave=()=>tip.hidden=true
}
