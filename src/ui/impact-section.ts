import {contactSection,projectToPlane,type Pair,type Section,type Sections} from '../geometry/contact-section.ts'
import {type V,plus,norm,clamp,dot} from '../math/linear.ts'
import type {ContactEvent} from '../constraints/contact.ts'
import type {Lab} from '../experiments/lab.ts'
import {theme,themes} from './themes.ts'

const nice=(x:number)=>{
 const k=10**Math.floor(Math.log10(x))
 return k*(x/k<1.75?1:x/k<3.5?2:x/k<7.5?5:10)
}
function scaleLabel(x:number){
 return +((x>=1?x:x>=.001?x*1000:x>=.000001?x*1e6:x*1e9).toPrecision(5))+(x>=1?' m':x>=.001?' mm':x>=.000001?' μm':' nm')
}
function cutPath(c:CanvasRenderingContext2D,p:Section,k:number,w:number,h:number){
 if(p.kind==='empty')return false
 c.beginPath()
 if(p.kind==='circle'){
  c.arc(k*p.center[0],-k*p.center[1],k*p.r,0,2*Math.PI)
  c.closePath()
 }else if(p.kind==='plane'){
  const [u,v]=p.side,x=u*p.limit*k,y=-v*p.limit*k,m=3*Math.max(w,h)
  c.moveTo(x-v*m,y-u*m);c.lineTo(x+v*m,y+u*m);c.lineTo(x+(v-u)*m,y+(u+v)*m);c.lineTo(x-(v+u)*m,y+(v-u)*m);c.closePath()
 }else for(const path of p.paths){
  const [x,y]=path[0]
  c.moveTo(k*x,-k*y)
  for(let i=1;i<path.length;i++)c.lineTo(k*path[i][0],-k*path[i][1])
  if(p.closed)c.closePath()
 }
 return p.kind!=='edges'||p.closed
}
export const castNames=['碰前相对速度','碰后相对速度','B 所受冲量']
export function vectorColors(){
 const paper=theme()===themes.cobalt
 return [paper?'#a00f53':'#ff8eb1',paper?'#136c55':'#8bffe4',paper?'#1d1c45':'#ffffff']
}
export class ContactSection{
 data?:Sections;event?:ContactEvent
 error='';angle=0
 set(lab:Lab,e:ContactEvent,angle=0){
  if(this.event===e&&this.angle===angle)return
  this.event=e;this.angle=angle;this.error='';this.data=undefined
  try{
   this.data=contactSection(e,(id,i,n)=>{
    const item=lab.w.get(id).colliders[i]?.refinement
    return item?.faces.length===n?item:undefined
   },angle*Math.PI/180)
  }catch(error){this.error=(error as Error).message}
 }
 draw(canvas:HTMLCanvasElement,zoom=1,vector='none'){
  const w=canvas.clientWidth,h=canvas.clientHeight,d=devicePixelRatio
  if(!w||!h)return
  if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
  const c=canvas.getContext('2d')!,palette=theme()
  c.setTransform(d,0,0,d,0,0)
  c.clearRect(0,0,w,h)
  const data=this.data,e=this.event
  if(!data||!e?.sample){
   c.fillStyle=palette.label;c.font='12px system-ui';c.textAlign='center'
   c.fillText(this.error||'尚无冲击记录',w/2,h/2,Math.max(0,w-10))
   return
  }
  const mini=h<200,L=Math.min(w,h),k=L/(4.85*data.length)*zoom
  const halfW=w/2,halfH=h/2
  const ink=theme()===themes.cobalt?'#253247':'#edf6ff'
  c.translate(halfW,halfH);c.lineCap='butt';c.lineWidth=1
  const grid=nice((mini?29:55)/k),g=grid*k
  c.beginPath()
  for(let i=-Math.floor(halfW/g);i*g<=halfW;i++)if(i){const x=i*g;c.moveTo(x,-halfH);c.lineTo(x,halfH)}
  for(let i=-Math.floor(halfH/g);i*g<=halfH;i++)if(i){const y=i*g;c.moveTo(-halfW,y);c.lineTo(halfW,y)}
  c.strokeStyle=palette.label+'22';c.stroke()
  for(let i=0;i<2;i++){
   const part=data.parts[i]
   if(part.kind==='empty')continue
   const color=[palette.compare,palette.chart][i]
   c.save()
   const closed=cutPath(c,part,k,w,h)
   c.lineWidth=mini?1.35:1.7;c.strokeStyle=color;c.stroke()
   if(closed){
    c.clip('evenodd')
    c.fillStyle=color+'15';c.fillRect(-halfW,-halfH,w,h)
    c.beginPath()
    const a=i?-1:1
    for(let x=-halfW-halfH;x<w+halfH;x+=mini?7:12){
     c.moveTo(x,-halfH);c.lineTo(x+h*a,halfH)
    }
    c.strokeStyle=color+'38';c.lineWidth=.85;c.stroke()
   }
   c.restore()
  }
  c.beginPath()
  c.moveTo(-halfW,0);c.lineTo(halfW,0);c.moveTo(0,-halfH);c.lineTo(0,halfH)
  c.strokeStyle=palette.label+'99';c.lineWidth=.85;c.setLineDash([4,4]);c.stroke();c.setLineDash([])
  c.fillStyle=ink;c.font=(mini?'10px':'12px')+' "IBM Plex Mono",monospace';c.textAlign='left'
  c.fillText('+n',5,-halfH+16);c.fillText('+u',halfW-24,-7)
  const x=-halfW+12,y=halfH-11
  c.beginPath();c.moveTo(x,y-3);c.lineTo(x,y+2);c.lineTo(x+g,y+2);c.lineTo(x+g,y-3)
  c.lineWidth=1.5;c.strokeStyle=ink;c.stroke();c.fillText(scaleLabel(grid),x,y-8)
  if(!mini){
   c.textAlign='right';c.fillStyle=palette.label
   c.fillText('×'+Number(zoom.toPrecision(3)),halfW-15,halfH-14)
  }
  const arrow=(v:Pair,color:string,scale:number,dashed=false)=>{
   const x=v[0]*scale,y=-v[1]*scale,length=Math.hypot(x,y)
   if(length<.5)return
   c.save();c.rotate(Math.atan2(y,x))
   const head=Math.min(length*.35,10)
   c.strokeStyle=color;c.fillStyle=color;c.lineWidth=2.3
   c.beginPath();c.moveTo(0,0);c.lineTo(length-head*.8,0)
   if(dashed)c.setLineDash([6,3])
   c.stroke()
   c.beginPath();c.moveTo(length,0);c.lineTo(length-head,head*.5);c.lineTo(length-head,-.5*head);c.closePath();c.fill()
   c.restore()
  }
  const proj=(v:V)=>projectToPlane(data.plane,v),colors=vectorColors()
  if(vector==='velocity'){
   const k=.34*L/Math.max(1e-12,norm(e.sample.before),norm(e.sample.after))
   arrow(proj(e.sample.before),colors[0],k,true)
   arrow(proj(e.sample.after),colors[1],k)
  }else if(vector==='impulse'){
   const j=plus(e.jt,e.n,e.jn)
   arrow(proj(j),colors[2],.34*L/Math.max(1e-12,norm(j)))
  }
  c.beginPath();c.arc(0,0,mini?3.5:5,0,Math.PI*2);c.lineWidth=1.5;c.fillStyle=ink;c.strokeStyle='#172231';c.fill();c.stroke()
 }
 components(v:V){
  if(!this.data)return []
  const {plane:p}=this.data
  return [dot(v,p.u),dot(v,p.n),dot(v,p.w)].map(x=>Math.abs(x)<1e-13?0:x)
 }
}
export function zoomScale(percent:number){return 2**clamp(percent/50,-4,5)}
