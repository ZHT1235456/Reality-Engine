import {theme} from './themes.ts'
import {clamp} from '../math/linear.ts'

export type RouteSeries={name:string;color?:string}
export type RoutePlot={labels:RouteSeries[];rows:number[][];heading:string;axis:[string,string];start?:number;origin?:[number,number];invert?:boolean}

/** Plan view. A common metric scale preserves turn geometry. Spatial
 * selection snaps to the closest recorded point on either track. */
export function routePlot(host:HTMLElement,p:RoutePlot){
 host.innerHTML='<div class="bx-caption"><b></b><div class="bx-legend"></div></div><div class="bx-graph bx-map"><svg></svg></div><div class="bx-track"><span></span><input type="range" aria-label="航迹时刻" step="1" min="0"></div><div class="bx-cursor"></div>'
 const board=host.querySelector<HTMLElement>('.bx-map')!,svg=board.querySelector('svg')!
 const bar=host.querySelector('input')!,output=host.querySelector<HTMLElement>('.bx-cursor')!
 const stamp=host.querySelector<HTMLElement>('.bx-track span')!,sign=p.invert?-1:1
 const {labels,rows}=p
 host.querySelector('b')!.textContent=p.heading
 const colors=labels.map((q,i)=>q.color??[theme().compare,theme().chart,theme().label][i])
 host.querySelector('.bx-legend')!.innerHTML=labels.map((s,i)=>'<span><i style="background:'+colors[i]+'"></i>'+s.name+'</span>').join('')
 const [x0,y0]=p.origin??[rows[0][1],rows[0][2]]
 const data=rows.map(r=>labels.map((_,i)=>({x:r[2*i+1]-x0,y:(r[2*i+2]-y0)*sign})))
 const xx=data.flat().map(r=>r.x),yy=data.flat().map(r=>r.y)
 const a=Math.min(...xx),b=Math.max(...xx),c=Math.min(...yy),d=Math.max(...yy)
 let cursor=clamp(Math.round((p.start??.75)*(data.length-1)),0,data.length-1),cx=0,cy=0,s=1
 const toX=(x:number)=>cx+(x-(a+b)/2)*s
 const toY=(y:number)=>cy-(y-(c+d)/2)*s
 const fmt=(x:number)=>Math.abs(x)<1e-8?'0':String(+x.toPrecision(5))
 const place=()=>{
  const t=rows[cursor][0],samples=data[cursor]
  bar.value=String(cursor);stamp.textContent=fmt(t)+' s'
  const dots:string[]=[]
  output.innerHTML=samples.map(({x,y},i)=>{
   const u=toX(x),v=toY(y),color=colors[i]
   dots.push('<circle cx="'+u+'" cy="'+v+'" r="8" fill="'+color+'" opacity=".17"/><circle cx="'+u+'" cy="'+v+'" r="4" fill="'+color+'" stroke="var(--chart)" stroke-width="1.3"/>')
   return '<span style="color:'+color+'">'+labels[i].name+'　'+x.toFixed(2)+' , '+(sign*y).toFixed(2)+'</span>'
  }).join('')
  bar.setAttribute('aria-valuetext',stamp.textContent+' '+output.textContent)
  const p0=samples[0],p1=samples[1]
  if(p1){
   dots.unshift('<path d="M'+toX(p0.x)+' '+toY(p0.y)+'L'+toX(p1.x)+' '+toY(p1.y)+'" stroke="var(--ink)" opacity=".48" stroke-dasharray="3 4"/>')
   output.innerHTML+='<b>间距 '+Math.hypot(p1.x-p0.x,p1.y-p0.y).toFixed(3)+' m</b>'
  }
  const g=svg.querySelector('g:last-child')
  if(g)g.innerHTML=dots.join('')
 }
 const draw=()=>{
  const w=board.clientWidth,h=board.clientHeight
  if(w<155||h<76)return
  const l=56,r=22,top=12,bot=26
  cx=.5*(l+w-r);cy=.5*(top+h-bot)
  s=Math.min((w-l-r-28)/Math.max(.05,b-a),(h-top-bot-25)/Math.max(.05,d-c))
  svg.setAttribute('viewBox','0 0 '+w+' '+h)
  const delta=59/s,tick=10**Math.floor(Math.log10(delta))
  const unit=tick*[1,2,5,10].find(t=>t*tick>=delta)!
  let out=''
  for(const dir of [0,1]){
   const pos=dir?toY:toX
   const count=Math.ceil(Math.max(w,h)/(s*unit))+2
   const start=Math.floor((dir?(c+d):(a+b))/(2*unit))
   for(let i=-count;i<=count;i++){
    const value=(start+i)*unit,u=pos(value)
    if(dir?(u<top||u>h-bot):(u<l||u>w-r))continue
    const path=dir?'M'+l+' '+u+'H'+(w-r):'M'+u+' '+top+'V'+(h-bot)
    out+='<path d="'+path+'" stroke="var(--muted)" opacity="'+(value===0?'.35':'.12')+'"/>'
    out+='<text x="'+(dir?l-9:u)+'" y="'+(dir?u+3:h-6)+'" text-anchor="'+(dir?'end':'middle')+'">'+fmt(dir?value*sign:value)+'</text>'
   }
  }
  for(let j=labels.length-1;j>=0;j--){
   const path=data.map((row,k)=>(k?'L':'M')+toX(row[j].x).toFixed(2)+' '+toY(row[j].y).toFixed(2)).join('')
   out+='<path stroke="'+colors[j]+'" d="'+path+'" fill="none" stroke-width="'+(j===2?1.15:1.9)+'" stroke-linejoin="round" opacity=".92" '+(j===2?'stroke-dasharray="4 3"':'')+'/>'
  }
  svg.innerHTML=out+'<text x="'+l+'" y="12">'+p.axis[1]+'</text><text x="'+(w-4)+'" y="'+(h-6)+'" text-anchor="end">'+p.axis[0]+'</text><g/>'
  place()
 }
 const select=(e:PointerEvent)=>{
  const rect=board.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top
  let best=Infinity
  for(let j=0;j<data.length;j++)for(const point of data[j]){
   const dist=(x-toX(point.x))**2+(y-toY(point.y))**2
   if(dist<best){cursor=j;best=dist}
  }
  place()
 }
 board.onpointerdown=board.onpointermove=select
 bar.max=String(data.length-1)
 bar.oninput=()=>{cursor=+bar.value;place()}
 bar.onkeydown=e=>{if(e.key.startsWith('Arrow'))e.stopPropagation()}
 const observer=new ResizeObserver(draw)
 observer.observe(board);draw()
 return ()=>observer.disconnect()
}
