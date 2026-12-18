import {LongExposure} from './long-exposure.ts'
import type {Recipe} from '../experiments/lab.ts'
import {defaults,type ImageQuality} from '../view/film.ts'
import {capture} from '../view/photo.ts'
import type {Viewport} from '../view/viewport.ts'
import {el,icon,btn} from './layout.ts'
import {downloadFile} from './files.ts'
import './lens.css'

type Hooks={recipe:()=>Recipe;pause:()=>void;cancelTools:()=>void;closeMenus:()=>void;status:(msg:string,ms?:number)=>void}
const stops=[1.4,2,2.8,4,5.6,8,11,16,22,32,0]
const button=(id:string)=>el<HTMLButtonElement>(id)
const slider=(id:string)=>el<HTMLInputElement>(id)
const mm=(d:number)=>d<1?(1000*d).toFixed(1)+' mm':d.toFixed(3)+' m'

export class LensDesk{
 v:Viewport
 hooks:Hooks
 panel=el('optics')
 private shutter:LongExposure
 private busy=false
 private active=false
 private signature=''
 constructor(v:Viewport,h:Hooks){
  this.v=v;this.hooks=h;this.shutter=new LongExposure(v,h.recipe)
  const panel=this.panel
  panel.innerHTML=`
   <h2>${icon('Aperture',18)} 镜头与成像 ${btn('lensReset','RefreshCcw','重置成像设置')}${btn('lensClose','X','关闭镜头工具')}</h2>
   <div class="method" role="group" aria-label="画质">
    ${btn('lens-live','Orbit','实时','实时')}${btn('lens-detail','Layers3','精细','精细')}${btn('lens-camera','Camera','摄影','摄影')}
   </div>
   <div class="photonPair"><button id="tracePhoto" aria-label="光线追踪" title="用当前帧计算多次反射、折射和间接光">${icon('SunMedium',17)}光线追踪 <small>WebGPU</small>${icon('ArrowUpRight',15)}</button>${btn('verifyPhoto','FlaskConical','校验成像','校验')}</div>
   <div id="response">
    <label>曝光补偿 <output id="evVal"></output><input id="gain" aria-label="曝光补偿" type="range" step=".1" min="-2" max="2"></label>
    <label id="shadeStep">局部遮蔽 <output id="aoVal"></output><input id="occlusion" aria-label="局部遮蔽" type="range" step=".05" min="0" max="1.8"></label>
    <div id="iris">
     <label>光圈 <output id="stopVal"></output><input id="stop" aria-label="光圈" type="range" step="1" min="0" max="${stops.length-1}"></label>
     <div class="dof">
      <div><span>焦平面</span><strong id="focusVal"></strong></div>
      ${btn('rack','ScanEye','点选对焦 · Alt + 单击','点选')}
      ${btn('autoFocus','Crosshair','跟随旋转中心对焦','自动')}
     </div>
     <div class="sample-settings">
     <label id="shutterRow" class="dose">快门
      <select id="lensTime" aria-label="快门曝光时间"><option value="0">瞬时</option>${[5000,2000,1000,500,250,125,60,30,15,10].map(n=>'<option value="'+n+'">1/'+n+' s</option>').join('')}</select>
     </label>
     <label class="dose">采样
      <select id="lensSamples" aria-label="静帧采样">${[32,64,128,256,512,1024].map(n=>'<option value="'+n+'">'+n+' 次</option>').join('')}</select>
     </label>
     </div>
    </div>
   </div>
   <div class="lens-state">
    <output id="shotInfo"></output><span id="shotStats"></span>
    <div aria-hidden="true"><i id="filmProgress"></i></div>
   </div>
   <div class="film-details"><p id="filmNote"></p><button id="moreSamples" hidden></button></div>
   <div class="pictures">
    ${btn('snapPNG','Download','保存视口 PNG','保存 PNG')}
    ${btn('snapEXR','Download','保存线性 OpenEXR','OpenEXR')}
   </div>`
  button('lens').onclick=()=>{
   const show=panel.hidden
   h.closeMenus()
   panel.hidden=!show
   if(show){this.sync();this.signature='';this.align()}
  }
  button('lensClose').onclick=h.closeMenus
  new ResizeObserver(()=>this.align()).observe(panel)
  panel.addEventListener('keydown',e=>{
   if(e.code==='Escape'){e.stopPropagation();h.closeMenus();button('lens').focus()}
  })
  button('lensReset').onclick=()=>{this.cancel();v.film.exposure=defaults();this.change()}
  for(const q of ['live','detail','camera'] as ImageQuality[]){
   button('lens-'+q).onclick=()=>{
    this.cancel();v.film.exposure.quality=q
    if(q==='camera')h.pause()
    this.change()
   }
  }
  const e=()=>v.film.exposure
  slider('gain').oninput=()=>{e().ev=slider('gain').valueAsNumber;this.change()}
  slider('occlusion').oninput=()=>{e().occlusion=slider('occlusion').valueAsNumber;this.change()}
  slider('stop').oninput=()=>{e().aperture=stops[slider('stop').valueAsNumber];this.change()}
  el('lensTime').onchange=()=>{
   const rate=Number(el<HTMLSelectElement>('lensTime').value)
   h.pause()
   e().shutter=rate?1/rate:0;this.change()
  }
  el('lensSamples').onchange=()=>{e().count=Number(el<HTMLSelectElement>('lensSamples').value);this.change()}
  button('moreSamples').onclick=()=>{
   const n=this.shutter.suggested
   if(n>e().count){e().count=n;this.change()}
  }
  button('autoFocus').onclick=()=>{this.cancel();e().focus=0;this.change()}
  button('rack').onclick=()=>{
   h.cancelTools();h.pause();h.closeMenus()
   v.focusing=true;v.host.classList.add('planePick')
   h.status('选择零件表面确定焦平面 · Esc 取消')
  }
  v.onFocusPlane=d=>{
   this.cancel()
   if(d){h.pause();this.change();h.status('已对焦 · '+mm(d)+'   ·   Alt + 单击可重新对焦')}
   else h.status('未选中表面，焦平面保持不变。')
  }
  button('snapPNG').onclick=()=>void this.save('png')
  button('snapEXR').onclick=()=>void this.save('exr')
  this.sync()
 }
 cancel(){
  this.v.focusing=false;this.v.host.classList.remove('planePick')
 }
 private align(){
  const p=this.panel,anchor=p.offsetParent
  if(!anchor)return
  const x=el('mode').closest('.viewbar')!.getBoundingClientRect().left
  p.style.setProperty('--lens-left',String(x-anchor.getBoundingClientRect().left)+'px')
 }
 private change(){
  this.v.dirty=true;this.signature='';this.sync()
 }
 private sync(){
  const {v}=this,e=v.film.exposure
  for(const k of ['live','detail','camera']){
   const b=button('lens-'+k)
   b.classList.toggle('chosen',k===e.quality);b.setAttribute('aria-pressed',String(k===e.quality))
  }
  const value=(key:string,x:number,label:string,desc:string)=>{
   const a=slider(key)
   a.value=String(x)
   a.setAttribute('aria-valuetext',desc)
   a.style.setProperty('--pct',100*(x-Number(a.min))/(Number(a.max)-Number(a.min))+'%')
   el(label).textContent=desc
  }
  value('gain',e.ev,'evVal',(e.ev>0?'+':'')+e.ev.toFixed(1)+' EV')
  value('occlusion',e.occlusion,'aoVal',e.occlusion.toFixed(2))
  value('stop',stops.indexOf(e.aperture),'stopVal',e.aperture?'f / '+e.aperture:'针孔')
  el('shadeStep').hidden=e.quality==='live'
  el('iris').hidden=e.quality!=='camera'
  button('autoFocus').classList.toggle('chosen',!e.focus)
  el<HTMLSelectElement>('lensSamples').value=String(e.count)
  el<HTMLSelectElement>('lensTime').value=e.shutter?String(Math.round(1/e.shutter)):'0'
 }
 update(active:boolean){
  this.active=active
  this.shutter.update(active)
  const {v}=this,{film:f}=v
  if(!v.focusing&&v.host.classList.contains('planePick'))this.cancel()
  const b=button('lens')
  if(b.getAttribute('aria-expanded')!==String(!this.panel.hidden))b.setAttribute('aria-expanded',String(!this.panel.hidden))
  b.classList.toggle('active',f.exposure.quality==='camera'&&v.canExpose)
  if(this.panel.hidden)return
  const m=f.meter.latest
  const signature=[v.dirty,v.canExpose,f.frameId,m?.id,f.count,f.goal,active,this.busy,this.shutter.message,f.preparing].join('/')
  if(signature===this.signature)return
  this.signature=signature
  if(!v.dirty&&f.count===0)this.align()
  const busy=active||v.dirty||f.preparing||!!f.goal&&!f.finished
  const goal=f.goal
  el('shutterRow').hidden=!this.shutter.supported
  el<HTMLSelectElement>('lensTime').value=f.exposure.shutter?String(Math.round(1/f.exposure.shutter)):'0'
  el('response').hidden=!v.canExpose
  el('focusVal').textContent=mm(f.focus)
  el('filmProgress').style.width=(active?0:goal?100*f.count/goal:100)+'%'
  el('shotInfo').textContent=f.size.x+' × '+f.size.y+(active?'  ·  实时':goal?'  ·  '+f.count+' / '+goal:'  ·  单帧')
  el('shotStats').textContent=m?'GPU '+m.ms.toFixed(1)+' ms':'GPU —'
  el('shotStats').title=f.meter.available?'最近完成的一次渲染提交':'此环境未开放 GPU 计时扩展'
  const tip=this.shutter.suggested
  el('moreSamples').hidden=tip<=f.exposure.count
  if(tip>f.exposure.count)el('moreSamples').textContent=tip+' 次'
  el('filmNote').title=this.shutter.description
  el('filmNote').textContent=this.shutter.message||(active?'暂停后可导出当前视图。':
   !v.canExpose?'科学视图沿用原始色标，仅导出 PNG。':
   f.fallback?f.fallback+'，已切换实时预览。':
   !goal?'实时抗锯齿，照片只包含三维画面。':
   (f.exposure.quality==='camera'?(1000*f.focal).toFixed(1)+' mm · '+(f.exposure.focus?'锁定焦平面':'自动对焦'):'镜头静止后细化')+' · EXR 保存曝光前的线性颜色。')
  if(!active&&this.shutter.supported&&f.exposure.quality==='camera'&&f.exposure.shutter&&!v.lastFrame?.tick)
   el('filmNote').textContent='第零步无曝光历史，请先运行或快进。'
  button('tracePhoto').disabled=!v.canExpose||this.busy||f.preparing
  button('snapPNG').disabled=busy||this.busy
  button('snapEXR').disabled=busy||!f.finished||this.busy
 }
 private async save(format:'png'|'exr'){
  if(this.busy||this.active||this.v.film.preparing)return
  this.busy=true
  const {v,hooks:h}=this
  const filename='Reality-'+v.lab.def.id+'-'+v.lastFrame!.tick+(this.shutter.interval?'-shutter'+Math.round(1/v.film.exposure.shutter):'-view')+'.'+format
  try{
   const bytes=await capture(v,format)
   await downloadFile(filename,bytes,h.status)
  }catch(err){h.status('图像导出失败 '+String(err),6500)}
  finally{this.busy=false}
 }
}
