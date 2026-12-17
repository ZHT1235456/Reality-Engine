import {el,icon} from './layout.ts'
import {format} from './plot.ts'
import {theme} from './themes.ts'
import type {Channel,Frame,Experiment,Action} from '../experiments/lab.ts'

const preferred:Record<string,string[]>={
 uav:['y','rpm','lift','soc'],takeoff:['y','speed','rpm','soc'],ugv:['vx','distance','normal','tilt'],
 landing:['y','peak','armSet','fractures'],prop:['rpm','force','power','amps']
}
export const printSignal=(c:Channel,v:number)=>(c.key==='first'||c.key==='toi')&&v<0?'—':format(v,c.digits)
function context(el:HTMLCanvasElement){
 const w=el.clientWidth,h=el.clientHeight
 if(!w||!h)return
 const dpr=devicePixelRatio
 if(el.width!==Math.round(w*dpr)||el.height!==Math.round(h*dpr)){
  el.width=Math.round(w*dpr);el.height=Math.round(h*dpr)
 }
 const c=el.getContext('2d')!
 c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h)
 return {c,w,h}
}
export function telemetry(d:Experiment,pick:(key:string)=>void){
 const list=(preferred[d.id]??[]).map(k=>d.channels.find(c=>c.key===k)).filter((x):x is Channel=>!!x)
 const channels=[...new Set([...list,...d.channels])].slice(0,4)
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
  const scheme=theme()
  for(const {signal,value,trace} of entries){
   const v=(k:number)=>frames[k].values[signal.key]
   value.textContent=printSignal(signal,v(i))
   const p=context(trace)
   if(!p||i<1)continue
   const {w,h,c}=p
   const count=Math.min(i,Math.ceil(w)),step=Math.min(i,Math.max(1,Math.round(i/frames[i].time*2)))/count
   let lo=Infinity,hi=-Infinity
   const values=Array.from({length:count+1},(_,j)=>v(Math.max(0,Math.round(i-(count-j)*step))))
   for(const x of values){lo=Math.min(lo,x);hi=Math.max(hi,x)}
   const range=Math.max(2*10**-signal.digits,hi-lo)
   const y=(x:number)=>h*.5-(x-(hi+lo)*.5)*(h-6)/range
   const color=signal===channels[0]?scheme.chart:scheme.mark
   const g=c.createLinearGradient(0,0,w,0)
   g.addColorStop(0,color+'16');g.addColorStop(1,color+'d2')
   c.strokeStyle=g;c.lineWidth=1.25;c.beginPath()
   for(let j=0;j<=count;j++)c.lineTo((w-3)*j/count,y(values[j]))
   c.stroke()
   c.fillStyle=color;c.beginPath();c.arc(w-3,y(values[count]),2,0,2*Math.PI);c.fill()
  }
 }
}
export function timeline(index:number,last:number,total:number,dt:number,actions:Action[]){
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
 const tip=el('seekTip'),seek=el<HTMLInputElement>('seek')
 seek.onpointermove=e=>{
  const a=Math.min(1,Math.max(0,(e.clientX-seek.getBoundingClientRect().left-3.5)/span))
  const time=a*tmax
  tip.hidden=false;tip.style.left=Math.min(w-42,Math.max(42,x(a)))+'px'
  const label=a>recorded?'求解至 ':'回放至 '
  tip.textContent=label+time.toFixed(tmax<1?5:3)+' s'
 }
 seek.onpointerleave=()=>tip.hidden=true
}
