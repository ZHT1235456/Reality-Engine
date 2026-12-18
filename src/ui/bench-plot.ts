import {theme} from './themes.ts'
import {clamp} from '../math/linear.ts'

export type Point=[number,number]
export type PlotLine={maxGap?:number;name:string;points:Point[];markers?:boolean;unit?:string;digits?:number}
export type BenchPlot={lines:PlotLine[];range:[number,number];unit:string;yLabel:string;log?:boolean;
 highlight?:{start:number;end:number;name:string};peaks?:{x:number;line:number}[];start?:number;yLimits?:[number,number]}

/** All comparisons are between recorded samples. Cursor inspection uses
 * nearest measured abscissae, not an interpolated "observation". */
export function benchPlot(root:HTMLElement,p:BenchPlot){
 root.innerHTML='<div class="bx-caption"><b></b><div class="bx-legend"></div></div><div class="bx-graph" tabindex="0" role="slider"><svg></svg></div><div class="bx-cursor"></div>'
 const board=root.querySelector<HTMLElement>('.bx-graph')!,legend=root.querySelector<HTMLElement>('.bx-legend')!,svg=root.querySelector('svg')!
 const output=root.querySelector<HTMLElement>('.bx-cursor')!
 const colors=[theme().chart,theme().compare,theme().label],all=p.lines.flatMap(l=>l.points)
 const [a,b]=p.range,log=p.log
 const t=(u:number)=>log?Math.log10(Math.max(1e-15,u)):u
 const points=all.filter(v=>v[0]>=a&&v[0]<=b)
 let min=log?Math.floor(Math.min(...points.map(v=>t(v[1])))):Math.min(0,...points.map(v=>v[1]))
 let max=log?Math.ceil(Math.max(...points.map(v=>t(v[1])))):Math.max(0,...points.map(v=>v[1]))*1.07
 if(p.yLimits&&!log)[min,max]=p.yLimits
 if(max===min){max++;min--}
 const f=(u:number)=>String(+u.toPrecision(4))
 let w=0,h=0
 const left=57,right=37,top=20,bottom=28
 const x=(v:number)=>left+(v-a)*(w-left-right)/(b-a),y=(v:number)=>h-bottom-(v-min)*(h-bottom-top)/(max-min)
 const nearest=(s:Point[],v:number)=>s.reduce((q,r)=>Math.abs(r[0]-v)<Math.abs(q[0]-v)?r:q)
 const at=(s:PlotLine,v:number)=>{
  if(v<s.points[0][0]||v>s.points.at(-1)![0])return
  const t=nearest(s.points,v)
  return s.maxGap&&Math.abs(t[0]-v)>s.maxGap*.5?undefined:t
 }
 const current=p.lines[0].points.filter(row=>row[0]>=a&&row[0]<=b)
 let cursor=current.indexOf(nearest(current,p.start??a))
 const position=()=>{
  const v=current[cursor][0]
  board.setAttribute('aria-valuenow',String(v))
  const g=svg.querySelector('g:last-child')
  const dots:string[]=[]
  const label=p.lines.map((s,j)=>{
   const k=at(s,v)
   if(!k)return ''
   dots.push('<circle cx="'+x(k[0])+'" cy="'+y(t(k[1]))+'" r="4.2" stroke="var(--panel)" stroke-width="2" fill="'+colors[j]+'"/>')
   const value=s.digits===undefined?f(k[1]):k[1].toFixed(s.digits)
   return '<span style="color:'+colors[j]+'">'+s.name+(Math.abs(k[0]-v)>.00001?' ('+f(k[0])+' '+p.unit+')':'')+'　'+value+' '+(s.unit??'')+'</span>'
  })
  output.innerHTML='<b>'+f(v)+' '+p.unit+'</b>'+label.join('')
  board.setAttribute('aria-valuetext',output.innerText)
  if(g)g.innerHTML='<line x1="'+x(v)+'" x2="'+x(v)+'" y1="'+top+'" y2="'+(h-bottom)+'" stroke="currentColor" opacity=".4"/>'+dots.join('')
 }
 const resize=()=>{
  w=board.clientWidth;h=board.clientHeight
  if(!w||!h)return
  svg.setAttribute('viewBox','0 0 '+w+' '+h)
  let result='<defs><clipPath id="bxCurveMask"><rect x="'+left+'" y="'+(top-4)+'" width="'+(w-left-right)+'" height="'+(h-bottom-top+9)+'"/></clipPath><linearGradient id="bxTint" x2="0" y2="1"><stop stop-color="'+colors[0]+'" stop-opacity=".19"/><stop offset="1" stop-color="'+colors[0]+'" stop-opacity=".01"/></linearGradient></defs>'
  if(p.highlight){
   const q=p.highlight
   result+='<rect x="'+x(q.start)+'" y="'+top+'" width="'+(x(q.end)-x(q.start))+'" height="'+(h-top-bottom)+'" fill="var(--tile)"/><text x="'+(x(q.start)+9)+'" y="'+(h-bottom-10)+'">'+q.name+'</text>'
  }
  const desired=(b-a)/Math.max(3,w/101)
  const pow=10**Math.floor(Math.log10(desired))
  const step=[1,2,2.5,5,10].map(u=>u*pow).reduce((x,y)=>Math.abs(x-desired)<Math.abs(y-desired)?x:y)
  const ticks=[a]
  for(let k=Math.ceil(a/step); k*step<b; k++)if((k*step-a)>.55*step&&(b-k*step)>.55*step)ticks.push(k*step)
  ticks.push(b)
  const ny=log?Math.ceil(max-min):4
  for(const v of ticks){
   const u=x(v)
   result+='<path d="M'+u+' '+top+'V'+(h-bottom)+'" stroke="var(--rim)"/><text x="'+u+'" y="'+(h-8)+'" text-anchor="middle">'+f(v)+(v===b?' '+p.unit:'')+'</text>'
  }
  for(let i=0;i<=ny;i++){
   const v=min+(max-min)*i/ny,u=y(v)
   result+='<path d="M'+left+' '+u+'H'+(w-right)+'" stroke="var(--rim)"/><text x="'+(left-10)+'" y="'+(u+3)+'" text-anchor="end">'+(log?'1e'+Math.round(v):f(v))+'</text>'
  }
  result+='<g clip-path="url(#bxCurveMask)">'
  for(const [j,s] of p.lines.entries()){
   const segments:Point[][]=[]
   for(const q of s.points){
    if(!segments.length||s.maxGap&&q[0]-segments.at(-1)!.at(-1)![0]>s.maxGap)segments.push([])
    segments.at(-1)!.push(q)
   }
   for(const seg of segments){
    const d=seg.map((q,k)=>(k?'L':'M')+x(q[0])+' '+y(t(q[1]))).join('')
    const a=seg[0],b=seg.at(-1)!
    if(j===0)result+='<path d="'+d+'L'+x(b[0])+' '+(h-bottom)+'H'+x(a[0])+'Z" fill="url(#bxTint)"/>'
    result+='<path d="'+d+'" stroke="'+colors[j]+'" stroke-width="'+(j===0?2.15:1.75)+'" stroke-linejoin="round" fill="none" '+(j===2?'stroke-dasharray="5 4"':'')+'/>'
   }
  }
  result+='</g>'
  p.lines.forEach((s,j)=>{
   if(s.markers)for(const q of s.points)if(q[0]>=a&&q[0]<=b)result+='<circle cx="'+x(q[0])+'" cy="'+y(t(q[1]))+'" r="3" fill="'+colors[j]+'" stroke="var(--panel)"/>'
  })
  for(const peak of p.peaks??[]){
   const q=nearest(p.lines[peak.line].points,peak.x)
   const pos=x(peak.x),z=y(t(q[1])),color=colors[peak.line]
   result+='<path d="M'+pos+' '+z+'V'+(h-bottom)+'" stroke="'+color+'" stroke-dasharray="2 3" opacity=".55"/><text x="'+pos+'" y="'+Math.max(11,z-9)+'" text-anchor="middle" style="fill:'+color+'">'+f(peak.x)+'</text>'
  }
  svg.innerHTML=result+'<g/>'
  position()
 }
 root.querySelector('b')!.textContent=p.yLabel
 legend.innerHTML=p.lines.map((s,i)=>'<span><i style="background:'+colors[i]+'"></i>'+s.name+'</span>').join('')
 board.setAttribute('aria-label',p.yLabel+' · 左右键选择测点')
 board.setAttribute('aria-valuemin',String(a));board.setAttribute('aria-valuemax',String(b))
 const inspect=(e:PointerEvent)=>{
  const u=e.clientX-board.getBoundingClientRect().left
  cursor=current.indexOf(nearest(current,a+(b-a)*(u-left)/(w-left-right)))
  position()
 }
 board.onpointermove=board.onpointerdown=inspect
 board.onkeydown=e=>{
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
   e.preventDefault();e.stopPropagation()
   cursor=clamp(cursor+(e.key==='ArrowLeft'?-1:1),0,current.length-1);position()
  }
 }
 const observer=new ResizeObserver(resize)
 observer.observe(board);resize()
 return ()=>observer.disconnect()
}
