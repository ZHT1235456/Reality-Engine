import type {Section,WaterMethod} from '../geometry/water-section.ts'
import {probeColumn} from '../geometry/water-section.ts'
import {theme} from './themes.ts'

export function curveColor(m:WaterMethod){
 if(m==='fit'||m==='meniscus'||m==='column')return theme().accent
 if(m==='plic')return theme().compare
 switch(document.documentElement.dataset.theme){
  case 'cobalt':return '#9452a4'
  case 'mono':return '#d0d0d0'
  case 'ion':return '#ffd493'
  case 'ice':return '#b998ff'
  default:return '#f6a5ac'
 }
}
export const curveName=(s:Section)=>s.id==='column'?'VOF · 守恒水柱':s.id==='meniscus'?'FEM · 弯月面':s.id==='fit'?s.model+' · 约束':s.id==='raw'?s.model+' · 原始':'VOF · PLIC'

/** Pick the middle of the widest floor interval where two reconstructions
 * disagree. This only moves the measurement cursor. */
export function discrepancy(sections:Section[]){
 if(sections.length<2)return undefined
 const xs=[...new Set(sections.flatMap(s=>s.contact.flat()))].sort((a,b)=>a-b)
 let max=.0005,x
 for(let i=1;i<xs.length;i++){
  const p=.5*(xs[i-1]+xs[i])
  const wet=sections.map(s=>s.contact.some(([a,b])=>p>=a&&p<=b))
  if(wet.some(v=>v!==wet[0])&&xs[i]-xs[i-1]>max){
   max=xs[i]-xs[i-1];x=p
  }
 }
 return x
}

export function sectionPlot(canvas:HTMLCanvasElement,sections:Section[],show:Set<WaterMethod>,cursor:number,zoom:boolean,mean?:number){
 const r=canvas.getBoundingClientRect(),ratio=Math.min(2,devicePixelRatio)
 if(r.width<1||r.height<1||!sections.length)return
 const w=Math.round(r.width*ratio),h=Math.round(r.height*ratio)
 if(canvas.width!==w)canvas.width=w
 if(canvas.height!==h)canvas.height=h
 const c=canvas.getContext('2d')!
 const L=sections[0].width,H=sections[0].height
 const micro=mean!==undefined
 const y0=micro&&zoom?Math.max(0,mean-.006):0
 const height=(zoom?micro?Math.min(H,mean+.006):Math.min(.12,H):H)-y0
 const left=48,right=r.width-22,top=22,bottom=r.height-39-14*sections.length
 const width=right-left
 const X=(x:number)=>left+width*x/L,Y=(y:number)=>bottom-(bottom-top)*(y-y0)/height
 c.setTransform(ratio,0,0,ratio,0,0)
 c.clearRect(0,0,r.width,r.height)
 const css=getComputedStyle(canvas),ink=css.getPropertyValue('--ink'),secondary=css.getPropertyValue('--secondary')
 const line=(x:number,y:number,u:number,v:number)=>{
  c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()
 }
 c.lineWidth=1;c.strokeStyle=secondary;c.fillStyle=secondary;c.font='11px "IBM Plex Mono", Consolas, monospace'
 c.textAlign='right';c.textBaseline='middle'
 const ny=micro&&zoom?6:zoom?4:height>.5?6:4
 for(let i=0;i<=ny;i++){
  const value=y0+height*i/ny,y=Y(value)
  c.globalAlpha=.15;line(left,y,right,y)
  c.globalAlpha=.85;c.fillText(micro?(1000*value).toFixed(1):Math.round(1000*value).toString(),left-10,y)
 }
 c.fillText('mm',left-9,9)
 c.textAlign='center';c.textBaseline='top'
 const nx=L>2?7:r.width<480?5:6
 for(let i=0;i<=nx;i++){
  const x=X(L*i/nx)
  c.globalAlpha=.13;line(x,top,x,bottom)
  c.globalAlpha=.88;c.fillText(Math.round(1000*L*i/nx).toString(),x,r.height-21)
 }
 c.globalAlpha=.36;c.strokeRect(left,top,width,bottom-top)
 for(let i=0;i<sections.length;i++){
  const y=bottom+13+14*i,s=sections[i]
  const color=curveColor(s.id),visible=show.has(s.id)
  c.globalAlpha=.1;c.fillStyle=ink;c.fillRect(left,y-2,width,4)
  c.globalAlpha=visible?.95:.26;c.fillStyle=color;c.textAlign='right';c.textBaseline='middle'
  c.fillText(s.id==='column'?'HF':s.id==='meniscus'?'FEM':s.id.toUpperCase(),left-9,y)
  if(!visible)continue
  for(const [a,b] of s.contact)c.fillRect(X(a),y-2,X(b)-X(a),4)
  c.save()
  c.beginPath();c.rect(left-1,top-1,width+2,bottom-top+2);c.clip()
  // Linearly project each oriented segment onto the floor. Non-zero
  // winding subtracts overhanging air pockets without joining contours.
  c.beginPath()
  for(const [a,b,u,v] of s.lines){
   c.moveTo(X(a),bottom);c.lineTo(X(a),Y(b));c.lineTo(X(u),Y(v));c.lineTo(X(u),bottom);c.closePath()
  }
  const paint=c.createLinearGradient(0,bottom,0,top)
  paint.addColorStop(0,color+'4a');paint.addColorStop(1,color+'18')
  c.globalAlpha=s.id==='raw'?.36:.8;c.fillStyle=paint;c.fill('nonzero')
  c.globalAlpha=1;c.lineWidth=s.id==='raw'?1.35:1.75;c.strokeStyle=color
  if(s.id==='raw')c.setLineDash([4,3])
  c.beginPath()
  for(const [a,b,u,v,wall] of s.lines){
   if(wall)continue
   c.moveTo(X(a),Y(b));c.lineTo(X(u),Y(v))
  }
  c.stroke()
  c.restore()
 }
 if(micro){
  c.strokeStyle=secondary;c.setLineDash([5,5]);c.globalAlpha=.65;line(left,Y(mean),right,Y(mean))
 }
 c.globalAlpha=.75;c.strokeStyle=ink;c.setLineDash([3,3])
 line(X(cursor),top,X(cursor),r.height-27)
 c.setLineDash([]);c.globalAlpha=1
 for(const s of sections){
  if(!show.has(s.id))continue
  const p=probeColumn(s,cursor)
  c.fillStyle=curveColor(s.id);c.strokeStyle=css.getPropertyValue('--chart');c.lineWidth=1.5
  for(const v of p.layers.flat()){
   if(v>height+y0+2e-7||v<y0-2e-7)continue
   c.beginPath();c.arc(X(cursor),Y(v),3.5,0,Math.PI*2);c.fill();c.stroke()
  }
 }
 return (clientX:number)=>L*Math.min(1,Math.max(0,(clientX-r.x-left)/width))
}
