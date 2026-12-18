import {btn,el,icon} from './layout.ts'
import {type V,norm,plus,scale} from '../math/linear.ts'
import {ImpactIndex,type Impact} from '../experiments/impacts.ts'
import type {Frame,Lab} from '../experiments/lab.ts'
import type {ContactEvent} from '../constraints/contact.ts'
import {castNames,ContactSection,vectorColors,zoomScale} from './impact-section.ts'

const number=(v:number,n=5)=>v&&Number.isFinite(v)?Number(v.toPrecision(n)).toString():'0'
const join=(v:number[],n=5)=>v.map(x=>number(x,n)).join('   ')
const button=(id:string)=>el<HTMLButtonElement>(id)
const slider=(id:string)=>el<HTMLInputElement>(id)
const select=(id:string)=>el<HTMLSelectElement>(id)
function gauge(s:HTMLInputElement){
 s.style.setProperty('--pct',100*(s.valueAsNumber-Number(s.min))/Math.max(1,Number(s.max)-Number(s.min))+'%')
}
function names(l:Lab,e:ContactEvent){
 function label(id:string,tag:string){
  const b=l.rig.visuals.find(v=>v.id===id)
  return tag||b?.label||id
 }
 return [label(e.a,e.tagA),label(e.b,e.tagB)]
}
const tags=(id:string)=>'<div id="'+id+'" class="impactLabels"><b>A</b><span></span><b>B</b><span></span></div>'
function identify(id:string,labels:string[]){
 el(id).querySelectorAll('span').forEach((span,i)=>{span.textContent=span.title=labels[i]})
}
const nav=(id:string)=>'<div class="impactNav">'+btn(id+'Left','ChevronRight','前一冲击点')+'<output id="'+id+'Of"></output>'+btn(id+'Right','ChevronRight','后一冲击点')+'</div>'

export type ImpactControls={
 seek:(index:number)=>void;first:()=>void;close:()=>void;pause:()=>void;export:()=>void
 modal:(title:string,html:string)=>void
}
export class ImpactDesk{
 record=new ImpactIndex()
 current=-1
 lab!:Lab
 panel:HTMLElement
 ops:ImpactControls
 outline=new ContactSection()
 constructor(ops:ImpactControls){
  this.ops=ops
  const panel=this.panel=el('impactDesk')
  panel.innerHTML=`<h2>冲击检查 ${btn('saveHits','Download','导出至当前帧的接触明细')}${btn('closeHits','X','返回实验参数')}</h2>
  <div class="scroll">
   <div id="impactAwait"><p></p>${btn('impactFind','ScanSearch','求解至首个冲击','定位首次冲击')}</div>
   <div id="impactActive" hidden>
    <div class="impactSwitch">${btn('hitFirst','ArrowDownToLine','定位首个冲击点','首碰')}${nav('hit')}${btn('hitPeak','Activity','定位已记录的最大法向冲量','峰值')}</div>
    <input id="hitRange" type="range" aria-label="选择已记录的冲击点" min="1" value="1" max="1" step="1">
    <div class="hitMoment"><button id="hitSeek" title="跳转至此事件所在帧"><span></span>${icon('Crosshair',15)}</button><small id="hitStep"></small></div>
    <button id="hitCut" title="旋转与放大碰撞剖面" aria-label="打开冲击剖面"><canvas id="hitMini"></canvas><span>${icon('Maximize2',14)}剖面</span></button>
    ${tags('hitLabels')}
    <div class="hitReading" id="hitReadings"></div>
    <p class="hitHint">上图按冲击瞬间剖切。三维视图显示所在输出帧，箭头长度按该帧最大法向冲量归一。</p>
   </div>
  </div>`
  button('impactFind').onclick=()=>ops.first()
  button('closeHits').onclick=()=>ops.close()
  button('saveHits').onclick=()=>ops.export()
  button('hitFirst').onclick=()=>this.jump(0)
  button('hitPeak').onclick=()=>this.jump(this.record.peak)
  button('hitLeft').onclick=()=>this.jump(this.current-1)
  button('hitRight').onclick=()=>this.jump(this.current+1)
  button('hitSeek').onclick=()=>this.jump(this.current)
  button('hitCut').onclick=()=>this.expand()
  slider('hitRange').oninput=()=>this.jump(slider('hitRange').valueAsNumber-1)
  new ResizeObserver(()=>this.outline.draw(el('hitMini'))).observe(el('hitMini'))
 }
 bind(lab:Lab){
  this.record=new ImpactIndex()
  this.lab=lab;this.current=-1
  this.outline=new ContactSection()
 }
 jump(i:number){
  const hit=this.record.items[i]
  if(!hit)return
  this.current=i
  this.ops.seek(hit.frame)
 }
 buttons(id:string){
  button(id+'Left').disabled=this.current<=0
  button(id+'Right').disabled=this.current>=this.record.items.length-1
  el(id+'Of').textContent=(this.current+1)+' / '+this.record.items.length
 }
 update(frames:Frame[],index:number,show:boolean,searching:boolean,finished:boolean):Impact|undefined{
  this.record.update(frames)
  el('right').classList.toggle('inspecting',show)
  if(!show)return
  const {items}=this.record,n=items.length
  const stop=finished&&!n
  const ready=n>0
  el('impactAwait').hidden=ready
  el('impactActive').hidden=!ready
  if(!ready){
   el('impactAwait').querySelector('p')!.textContent=stop?'本次实验没有超过回弹阈值的刚体冲击。':searching?'正在检查每个子步。按 Esc 停止。':'定位首次冲击，或运行实验后查看。持续支撑和低速接触单独收录在明细中。'
   button('impactFind').disabled=stop||searching
   return
  }
  const end=this.record.reached(index)
  if(!items[this.current]||items[this.current].frame!==index)this.current=Math.max(0,end-1)
  const impact=items[this.current],{event:e,frame}=impact
  this.buttons('hit')
  const r=slider('hitRange')
  r.max=String(n);r.value=String(this.current+1);r.disabled=n<2;gauge(r)
  button('hitSeek').querySelector('span')!.textContent=(1000*e.time).toFixed(5)+' ms'
  el('hitStep').textContent=(index<frame?'未到达':index===frame?'当前帧':'历史帧')+' · '+frames[frame].tick
  this.outline.set(this.lab,e)
  button('hitCut').disabled=!this.outline.data
  this.outline.draw(el('hitMini'))
  identify('hitLabels',names(this.lab,e))
  const m=e.jn<.1?1000:1,k=m===1?'N·s':'mN·s'
  const rows=[['法向冲量',e.jn*m,k],['切向冲量',norm(e.jt)*m,k],['碰前法向速度',e.before,'m/s'],['碰后法向速度',e.after,'m/s']]
  el('hitReadings').innerHTML=rows.map(([title,v,unit])=>'<div><span>'+title+'</span><b>'+number(+v)+'</b><small>'+unit+'</small></div>').join('')
  return frame===index?impact:undefined
 }
 expand(){
  const {ops,record}=this
  if(!record.items[this.current]?.event.sample)return
  ops.pause()
  ops.modal('冲击剖面',`<div id="impactScope">
    <div class="impactTop">${tags('scopeLabels')}<strong id="scopeTime"></strong>${nav('scope')}</div>
    <div class="scopeGrid">
     <div class="scopeLeft">
      <div class="planePlot"><canvas id="contactPlot" aria-label="接触点的法向剖面"></canvas><div id="planeKey"></div></div>
      <div class="scopeTools">
       <label>转角　<output id="planeAngle"></output><input id="planeTurn" min="-180" max="180" step="1" type="range" value="0" aria-label="绕法向旋转剖面"></label>
       <label>缩放　<output id="scopeLevel"></output><input id="scopeScale" min="-200" max="250" step="1" type="range" value="0" aria-label="剖面缩放"></label>
       <label class="select"><select id="planeVectors" aria-label="剖面矢量"><option value="velocity">碰前与碰后</option><option value="impulse">合冲量</option><option value="none">不显示矢量</option></select>${icon('ChevronDown',12)}</label>
       ${btn('scopeZero','RotateCcw','恢复剖面视角')}
      </div>
     </div>
     <div id="hitStats"></div>
    </div>
    <p class="hitHint">剖面过冲击点，+n 从 A 指向 B，+u 沿零转角时的入射切向。无滑移时取正交基。w = u × n 指向剖面外。速度按 B 相对 A 计算，碰前和碰后共用比例。箭头只画面内分量。截面取自碰撞几何。</p>
  </div>`)
  const canvas=el<HTMLCanvasElement>('contactPlot')
  const section=new ContactSection(),turn=slider('planeTurn'),level=slider('scopeScale'),vector=select('planeVectors')
  const update=()=>{
   const {event:e,frame}=record.items[this.current]
   identify('scopeLabels',names(this.lab,e))
   this.buttons('scope')
   const t=e.time*1000
   el('scopeTime').textContent=t.toFixed(5)+' ms'
   el('scopeTime').title='所在帧 '+frame
   gauge(turn);gauge(level)
   const magnify=zoomScale(level.valueAsNumber)
   el('planeAngle').textContent=turn.value+'°'
   el('scopeLevel').textContent=number(magnify,3)+'×'
   section.set(this.lab,e,turn.valueAsNumber)
   section.draw(canvas,magnify,vector.value)
   el('planeKey').innerHTML=(vector.value==='velocity'?[0,1]:vector.value==='impulse'?[2]:[]).map(i=>'<span style="color:'+vectorColors()[i]+'">'+castNames[i]+'</span>').join('')
   const box=el('hitStats')
   if(!e.sample||!section.data){box.textContent=section.error;return}
   const j=plus(e.jt,e.n,e.jn),component=(v:V)=>join(section.components(v))
   const piece=(title:string,unit:string,value:string)=>'<div><small>'+title+'<span>'+unit+'</span></small><b>'+value+'</b></div>'
   box.innerHTML='<h3>世界坐标　X　Y　Z</h3>'+
    piece('冲击点','mm',join(scale(e.x,1000),6))+piece('法向','',join(e.n))+piece('切向基','',join(section.data.plane.u))+
    '<h3>局部坐标　u　n　w</h3>'+piece('碰前速度','m/s',component(e.sample.before))+piece('碰后速度','m/s',component(e.sample.after))+
    piece('合冲量','mN·s',component(scale(j,1000)))+piece('该点冲量做功','mJ',number(e.work*1000,6))+
    piece('法向速度比','−v⁺ / v⁻',e.before<0?number(-e.after/e.before,6):'—')
  }
  const move=(d:number)=>{this.jump(this.current+d);update()}
  button('scopeLeft').onclick=()=>move(-1)
  button('scopeRight').onclick=()=>move(1)
  button('scopeZero').onclick=()=>{turn.value=level.value='0';update()}
  turn.oninput=level.oninput=vector.onchange=update
  canvas.onwheel=e=>{
   e.preventDefault();level.value=String(level.valueAsNumber-Math.sign(e.deltaY)*9);update()
  }
  const observer=new ResizeObserver(update)
  observer.observe(canvas)
  el('dialog').addEventListener('close',()=>observer.disconnect(),{once:true})
  update()
 }
}
