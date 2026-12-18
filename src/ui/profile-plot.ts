import {theme} from './themes.ts'
import {clamp} from '../math/linear.ts'
import type {Segment,XY} from '../geometry/sections.ts'
export type WetProfile={time:number;points:XY[];segments:Segment[]}

function closest([x,y]:XY,segments:Segment[]){
 let px=0,py=0,distance=Infinity
 for(const [a,b,c,d] of segments){
  const u=c-a,v=d-b,k=clamp(((x-a)*u+(y-b)*v)/(u*u+v*v||1),0,1)
  const rx=a+k*u,ry=b+k*v,q=Math.hypot(rx-x,ry-y)
  if(q<distance){distance=q;px=rx;py=ry}
 }
 return {px,py,distance}
}

/** Both axes use the same millimetre scale. Keep all overlapping wave
 * branches. Only the wet, computed interface is stroked continuously. */
export function profilePlot(host:HTMLElement,frames:WetProfile[]){
 const {chart,compare}=theme()
 host.innerHTML='<div class="bx-caption"><b>纵剖面　·　水平距离 / 高度　mm</b><div class="bx-legend"><span><i style="background:'+chart+'"></i>计算水面</span><span style="color:'+compare+'">●　实测标注</span></div></div><div class="bx-graph bx-profile" role="slider" aria-label="实测点 · 左右键选择" tabindex="0"><svg></svg></div><div class="bx-track"><span></span><input type="range" aria-label="湿底试验拍摄时刻" min="0" step="1"></div><div class="bx-cursor"></div>'
 const graph=host.querySelector<HTMLElement>('.bx-profile')!,svg=graph.querySelector('svg')!
 const bar=host.querySelector('input')!,msg=host.querySelector<HTMLElement>('.bx-cursor')!,stamp=host.querySelector<HTMLElement>('.bx-track span')!
 bar.max=String(frames.length-1)
 bar.value=String(Math.min(2,frames.length-1))
 const current=()=>frames[Number(bar.value)]
 let k=0,S=1,ox=0,oy=0
 const X=(x:number)=>ox+S*(x-375),Y=(y:number)=>oy-S*y
 function details(){
  const {points,segments}=current(),[x,y]=points[k]
  const {px,py,distance}=closest([x,y],segments)
  msg.innerHTML='<b>点 '+(k+1)+' / '+points.length+'</b><span style="color:'+compare+'">实测　'+x.toFixed(1)+' , '+y.toFixed(1)+'</span><span style="color:'+chart+'">最近　'+px.toFixed(1)+' , '+py.toFixed(1)+'</span><b>间距 '+distance.toFixed(2)+' mm</b>'
  graph.setAttribute('aria-valuenow',String(k+1))
  graph.setAttribute('aria-valuetext',msg.textContent!)
  const g=svg.querySelector('g:last-child')
  if(g)g.innerHTML='<path d="M'+X(x)+' '+Y(y)+' L'+X(px)+' '+Y(py)+'" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3,2"/><circle cx="'+X(px)+'" cy="'+Y(py)+'" r="3.7" fill="'+chart+'"/><circle cx="'+X(x)+'" cy="'+Y(y)+'" r="7" stroke="'+compare+'" fill="none" stroke-width="1.7"/><circle cx="'+X(x)+'" cy="'+Y(y)+'" r="3.5" fill="'+compare+'"/>'
 }
 function render(){
  const {points,segments,time}=current()
  const w=graph.clientWidth,h=graph.clientHeight
  if(!w||!h)return
  S=Math.min((w-70)/675,(h-39)/135)
  ox=(w-675*S)*.5+9;oy=(h+135*S)*.5-6
  stamp.textContent=time.toFixed(3)+' s'
  bar.setAttribute('aria-valuetext',stamp.textContent)
  graph.setAttribute('aria-valuemin','1');graph.setAttribute('aria-valuemax',String(points.length))
  const a=[]
  for(let x=400;x<=1000;x+=w<630?200:100)a.push('<path d="M'+X(x)+' '+Y(135)+'V'+oy+'" stroke="var(--rim)"/><text x="'+X(x)+'" y="'+(oy+19)+'" text-anchor="middle">'+x+'</text>')
  for(let y=0;y<=125;y+=w<630?50:25)a.push('<path d="M'+ox+' '+Y(y)+'H'+X(1050)+'" stroke="var(--rim)"/><text x="'+(ox-8)+'" y="'+(Y(y)+3)+'" text-anchor="end">'+y+'</text>')
  svg.setAttribute('viewBox','0 0 '+w+' '+h)
  svg.innerHTML=a.join('')+'<path d="'+segments.map(([x,y,a,b])=>'M'+X(x)+' '+Y(y)+'L'+X(a)+' '+Y(b)).join('')+'" stroke="'+chart+'" stroke-linecap="round" stroke-width="2" fill="none"/><g fill="'+compare+'">'+points.map(([x,y])=>'<circle cx="'+X(x)+'" cy="'+Y(y)+'" r="2.3"/>').join('')+'</g><g></g>'
  details()
 }
 function frame(){
  const {points,segments}=current()
  k=0
  let far=-1
  for(let i=0;i<points.length;i++){
   const {distance}=closest(points[i],segments)
   if(distance>far){far=distance;k=i}
  }
  render()
 }
 function focus(p:PointerEvent){
  const b=graph.getBoundingClientRect()
  const {points}=current()
  let r=Infinity
  for(let j=0;j<points.length;j++){
   const q=(X(points[j][0])-p.clientX+b.x)**2+(Y(points[j][1])-p.clientY+b.y)**2
   if(q<r){k=j;r=q}
  }
  details()
 }
 graph.onpointerdown=e=>{graph.setPointerCapture(e.pointerId);focus(e)}
 graph.onpointermove=e=>{if(e.buttons)focus(e)}
 graph.onkeydown=e=>{
  const n=current().points.length
  const next=({ArrowLeft:k-1,ArrowRight:k+1,Home:0,End:n-1} as Record<string,number>)[e.key]
  if(!Number.isFinite(next))return
  e.preventDefault();e.stopPropagation();k=clamp(next,0,n-1);details()
 }
 bar.oninput=frame
 const observer=new ResizeObserver(render)
 observer.observe(graph);frame()
 return ()=>observer.disconnect()
}
