import type {Channel,Frame} from '../experiments/lab.ts'
import {theme} from './themes.ts'
import {el} from './layout.ts'
export function format(x:number,digits=3){
 if(!Number.isFinite(x))return '—'
 if(Math.abs(x)>=1e6||(Math.abs(x)<.0001&&x!==0&&digits>4))return x.toExponential(2)
 return (Math.abs(x)<.5*10**(-digits)?0:x).toFixed(digits)
}
/** Mask measurements without a physical definition instead of connecting the
 * curve through a fictitious zero (e.g. ZMP during flight). */
export function sample(signal:Channel,f:Frame){
 const k=signal.key,v=f.values[k]
 if((k==='zmpX'||k==='zmpZ')&&!f.values.zmpValid)return NaN
 if((k==='first'||k==='toi'||k==='fall')&&v<0)return NaN
 return v
}
export function drawPlot(canvas:HTMLCanvasElement,frames:Frame[],index:number,signal:Channel,duration:number,compare:Frame[]=[],hover=-1){
 const palette=theme()
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=devicePixelRatio
 if(!(w&&h&&frames.length))return
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
 const c=canvas.getContext('2d')!;c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h)
 const x0=54,x1=w-28,y0=9,y1=h-22
 let hi=-Infinity,lo=Infinity
 const val=(f:Frame)=>sample(signal,f)
 for(const arr of [frames,compare])for(const f of arr){const v=val(f);if(Number.isFinite(v)){hi=Math.max(hi,v);lo=Math.min(lo,v)}}
 const time=Math.max(.001,frames.at(-1)!.time,compare.at(-1)?.time??0,Math.min(duration*.55,1))
 if(!Number.isFinite(lo)){lo=-1;hi=1}
 const pad=Math.abs(hi-lo)<1e-8?Math.max(.1,Math.abs(hi)*.15):.08*(hi-lo)
 hi+=pad;lo-=pad
 const x=(t:number)=>x0+(x1-x0)*t/time,y=(v:number)=>y1-(v-lo)/(hi-lo)*(y1-y0)
 c.font='11px Consolas, monospace';c.fillStyle=palette.label;c.lineWidth=1
 function segment(a:number,b:number,x:number,y:number,color:string){
  c.strokeStyle=color;c.beginPath();c.moveTo(a,b);c.lineTo(x,y);c.stroke()
 }
 c.textAlign='right';c.textBaseline='middle'
 const ny=h<100?2:3
 for(let j=0;j<=ny;j++){
  const f=j/ny,v=hi-(hi-lo)*f
  c.fillText(format(v,hi-lo>100?0:hi-lo>1?2:3),x0-9,y(v));segment(x0,y(v),x1,y(v),palette.stroke)
 }
 c.textAlign='center'
 const nx=Math.max(2,Math.floor(w/100))
 for(let j=0;j<=nx;j++){
  const t=time*j/nx,u=x(t)
  c.fillText(t.toFixed(time<.1?3:2)+(j===nx?' s':''),u,y1+13)
  segment(u,y0,u,y1,palette.stroke)
 }
 function trace(data:Frame[],color:string,bg:boolean){
  if(!data.length)return
  const g=c.createLinearGradient(0,y0,0,y1)
  g.addColorStop(0,palette.chart+'36');g.addColorStop(1,palette.chart+'02')
  let start=-1,end=-1
  const flush=()=>{
   if(start<0)return
   c.strokeStyle=color;c.lineWidth=1.8;c.stroke()
   if(bg){
    c.lineTo(end,y1);c.lineTo(start,y1);c.closePath()
    c.fillStyle=g;c.fill()
   }
   start=-1
  }
  for(const f of data){
   const v=val(f)
   if(!Number.isFinite(v)){flush();continue}
   end=x(f.time)
   if(start<0){start=end;c.beginPath();c.moveTo(start,y(v))}
   else c.lineTo(end,y(v))
  }
  flush()
 }
 c.setLineDash([5,4]);trace(compare,palette.compare,false);c.setLineDash([]);trace(frames,palette.chart,true)
 const f=frames[index],px=x(f.time),py=y(val(f))
 c.lineWidth=1;segment(px,y0,px,y1,palette.chart)
 if(Number.isFinite(py)){c.fillStyle=palette.point;c.beginPath();c.arc(px,py,3,0,2*Math.PI);c.fill()}
 const tt=el('tooltip')
 tt.hidden=hover<x0||hover>x1
 if(!tt.hidden){
  const t=time*(hover-x0)/(x1-x0)
  const b=frames[Math.min(frames.length-1,Math.max(0,Math.round(t/(frames.at(-1)!.time||1)*(frames.length-1))))]
  segment(x(b.time),y0,x(b.time),y1,palette.label)
  tt.style.left=Math.max(2,Math.min(w-183,x(b.time)+8))+'px'
  tt.textContent=b.time.toFixed(4)+' s  ·  '+format(val(b),signal.digits)+' '+signal.unit
 }
 return {x0,x1,time}
}
