import {clockText,hz} from './spec.ts'
import {chartModes} from './presentation.ts'
import type {StationFrame} from './run.ts'
import {el} from '../ui/layout.ts'
const series=[
 {tag:'前池水位',unit:'m',a:'前池',b:'泵井',top:2,target:.5,extra:'安全线',digits:3,read:(s:StationFrame)=>[s.fore,s.well]},
 {tag:'总排量',unit:'L/s',a:'总排量',b:'来水',top:150,target:-1,extra:'来水',digits:1,read:(s:StationFrame)=>[1000*(s.auxiliary+s.mains),s.inlet*1000]},
 {tag:'移动电源负载',unit:'kW',a:'直流端',b:'主泵',top:5,target:-1,extra:'主泵',digits:2,read:(s:StationFrame)=>[s.power*.001,s.gridPower*.001]},
 {tag:'故障回路温度',unit:'°C',a:'故障回路',b:'电池',top:95,target:43,extra:'复位上限',digits:1,read:(s:StationFrame)=>[s.hot,s.batteryC]}
]
const colors=['#67ead2','#819ffc']
export class Graph{
 canvas=el<HTMLCanvasElement>('graph');mode=0
 start=0;end=0
 x=-1;tick=0
 rows:StationFrame[]=[]
 constructor(seek:(tick:number)=>void){
  const c=this.canvas
  c.onpointermove=e=>{this.x=e.offsetX;this.draw()}
  c.onpointerleave=()=>{this.x=-1;this.draw()}
  c.onclick=e=>{if(this.rows.length)seek(this.index(e.offsetX))}
  el('curve').onclick=()=>{this.mode=(this.mode+1)%series.length;this.draw()}
  new ResizeObserver(()=>this.draw()).observe(c)
 }
 index(x:number){
  return Math.max(0,Math.min(this.rows.length-1,Math.round(this.start+(this.end-this.start)*x/this.canvas.clientWidth)))
 }
 draw(){
  const {rows,mode,tick,canvas:c}=this,s=rows[tick],w=c.clientWidth,h=c.clientHeight
  if(!s||!w||!h)return
  const ctx=c.getContext('2d')!,r=Math.min(devicePixelRatio,2)
  if(c.width!==Math.round(w*r)||c.height!==Math.round(h*r)){c.width=Math.round(w*r);c.height=Math.round(h*r)}
  ctx.setTransform(r,0,0,r,0,0)
  const item=series[mode],{top,target,extra,digits,unit,read}=item,[v,k]=read(s)
  const hi=rows.length-1
  this.end=Math.max(hi,30*hz);this.start=0
  const px=(t:number)=>w*t/this.end,y=(q:number)=>h-4-(h-9)*q/top
  ctx.clearRect(0,0,w,h)
  ctx.lineWidth=1
  ctx.strokeStyle='#c8e6ff19';ctx.beginPath()
  for(let j=0;j<=4;j++){const a=y(top*j/4);ctx.moveTo(0,a);ctx.lineTo(w,a)}
  for(let j=0;j<=8;j++){const x=w*j/8;ctx.moveTo(x,3);ctx.lineTo(x,h-3)}
  ctx.stroke()
  if(target>=0){
   ctx.strokeStyle='#9fb2c290';ctx.setLineDash([4,5]);ctx.beginPath()
   ctx.moveTo(0,y(target));ctx.lineTo(w,y(target));ctx.stroke();ctx.setLineDash([])
  }
  const stride=Math.max(1,Math.floor(hi/(w*2)))
  for(const i of [1,0]){
   ctx.beginPath()
   for(let j=0;j<=hi;j+=stride)ctx.lineTo(px(j),y(read(rows[j])[i]))
   ctx.lineTo(px(hi),y(read(rows[hi])[i]));ctx.lineWidth=1.7;ctx.strokeStyle=colors[i];ctx.stroke()
   if(!i){
    ctx.lineTo(px(hi),h-4);ctx.lineTo(0,h-4);ctx.closePath()
    const grad=ctx.createLinearGradient(0,0,0,h)
    grad.addColorStop(0,'#5be1cb4c');grad.addColorStop(1,'#5be1cb02');ctx.fillStyle=grad;ctx.fill()
   }
   ctx.fillStyle=colors[i];ctx.beginPath();ctx.arc(Math.max(3,Math.min(w-3,px(tick))),y(read(s)[i]),3,0,Math.PI*2);ctx.fill()
  }
  const hover=el('pointer')
  hover.hidden=this.x<0
  if(tick<hi||this.x>=0){
   const i=this.x<0?tick:this.index(this.x),x1=px(i)
   ctx.beginPath();ctx.lineWidth=1;ctx.strokeStyle='#bde3f8bb';ctx.moveTo(x1,0);ctx.lineTo(x1,h);ctx.stroke()
   if(this.x>=0)hover.textContent=clockText(rows[i].t,true)+'  ·  '+read(rows[i]).map(n=>n.toFixed(digits)).join(' / ')+' '+unit
  }
  el('number').textContent=v.toFixed(digits)
  el('levelLabel').textContent=item.tag
  el('dimension').textContent=unit
  el('benchmark').textContent=extra+' '+(target>=0?target.toFixed(mode===0?2:0):k.toFixed(digits))+' '+unit
  el('curve').querySelector('span')!.textContent=chartModes[mode]
  el('chartA').textContent=item.a;el('chartB').textContent=item.b
  el('plotRange').textContent='0 — '+clockText(this.end/hz)
 }
}
