import './ui/colors.css'
import './ui/style.css'
import {desktop,attachDesktop,saveNative} from './ui/desktop.ts'
import {themes,restoreTheme,setTheme,type Theme} from './ui/themes.ts'
import {el,icon,btn,layout,sceneIcons} from './ui/layout.ts'
import {mountAssembly,showComponent,assemblyCsv} from './ui/assembly.ts'
import {drawPlot,format} from './ui/plot.ts'
import {Viewport,type Mode} from './view/viewport.ts'
import {catalog,getExperiment} from './experiments/catalog.ts'
import {Lab,type Recipe,type Frame,type Experiment,type Values} from './experiments/lab.ts'
import {csv,bodyCsv,vtk,json} from './experiments/io.ts'
import type {Response,Request} from './experiments/worker.ts'

restoreTheme()
layout()
attachDesktop(text=>notify(text,8000))
const sel=(id:string)=>el<HTMLSelectElement>(id),input=(id:string)=>el<HTMLInputElement>(id)
const chart=el<HTMLCanvasElement>('chart'),seek=input('seek'),dialog=el<HTMLDialogElement>('dialog')
function createView(){
 try{return new Viewport(el('stage'),el<HTMLCanvasElement>('axes'))}
 catch(err){el('msg').hidden=false;el('msg').textContent='无法初始化 WebGL 2。请使用支持硬件加速的浏览器。'+String(err);throw err}
}
const view=createView()
const worker=new Worker(new URL('./experiments/worker.ts',import.meta.url),{type:'module'})
let epoch=0,waiting=0,playing=false,index=0,frames:Frame[]=[],pinned:Frame[]=[],recipe:Recipe,lab:Lab,def:Experiment
let last=performance.now(),debt=0,lastStats=last,drawn=0,simTime=0,solveMs=0,ticks=0,msgTimer=0
let hover=-1,plotBounds:ReturnType<typeof drawPlot>,renderData=false
const durations:number[]=[]
const current=()=>frames[index]
const speed=()=>parseFloat(sel('speed').value)
const duration=()=>Math.ceil(def.duration/lab.dt)
const on=(id:string,f:()=>void)=>{el(id).onclick=f}
function notify(text:string,ms=3200){
 const m=el('msg');m.textContent=text;m.hidden=false
 clearTimeout(msgTimer);msgTimer=window.setTimeout(()=>m.hidden=true,ms)
}
function modal(title:string,html:string){
 el('dialogTitle').textContent=title;el('content').innerHTML=html;dialog.showModal()
}
function pop(id:string,container:string,options:[string,string,()=>void][]){
 el(container).innerHTML=options.map(([k,title])=>'<button id="'+k+'">'+title+'</button>').join('')
 options.forEach(([k,,f])=>on(k,()=>{el(container).hidden=true;f()}))
 on(id,()=>{const was=el(container).hidden;closeMenus();el(container).hidden=!was})
}
function closeMenus(){document.querySelectorAll<HTMLElement>('.popup').forEach(n=>n.hidden=true)}
document.addEventListener('click',e=>{if(!(e.target as HTMLElement).closest('.dropdown'))closeMenus()})
pop('palette','themes',(Object.keys(themes) as Theme[]).map(k=>[
 'theme-'+k,'<span style="--swatch:'+themes[k].accent+'"></span>'+themes[k].name,()=>{
  setTheme(k);view.relight();refresh()
 }
]))
on('close',()=>dialog.close())
on('help',()=>modal('实验室操作说明',`
 <p>选择左侧实验。数值参数变更会重新初始化实验，带圆点标记的输入可在运行中变化。单位采用 SI 制，输入上的角度与长度例外已标明。</p>
 <dl><dt>空格</dt><dd>运行 / 暂停</dd><dt>→ / ←</dt><dd>单步 / 上一帧</dd><dt>R</dt><dd>按当前设置复位</dd><dt>F</dt><dd>聚焦所选零件或主刚体</dd><dt>1 ～ 4</dt><dd>默认、正视、俯视、侧视</dd></dl>
 <p>左键旋转，右键平移，滚轮缩放。点击三维对象检查真值。测量工具依次点选两个网格表面点，读数为世界坐标直线距离。冲量箭头使用压缩长度以显示大小趋势。</p>
 <p>拖动时间轴可回看已计算帧。回放时按运行会先播放记录，再继续求解。对比按钮固定本次数据，同场景修改参数后虚线显示此前结果。存档保存初值、步数和操作记录，读取时由求解器重演。</p>
 <p>物理模型的工程假设和适用范围见项目文档。接触冲量不代表峰值力。未独立验证的参数请勿用于安全判定。</p>`))
function transport(){
 const replay=index<frames.length-1,end=index>=duration()
 el('play').innerHTML=icon(playing?'Pause':'Play',17)+(playing?'暂停':replay?'回放':end?'重跑':'运行')
 el('state').textContent=playing?(replay?'回放中':'运行中'):(replay?'历史帧':end?'已完成':index?'已暂停':'就绪')
 el('state').classList.toggle('running',playing)
}
function pause(){playing=false;debt=0;transport()}
function post(r:Request){waiting++;worker.postMessage(r)}
const modes=sel('mode').innerHTML
function fieldModes(newScene:boolean){
 const menu=sel('mode'),grid=lab.rig.grid,was=menu.value
 menu.innerHTML=modes
 if(grid){
  if(grid.owner&&!lab.rig.visuals.some(v=>v.id!==grid.owner&&v.id!=='floor'&&lab.w.get(v.id).mass>0)){
   for(const o of [...menu.options])if(!['solid','wire','xray'].includes(o.value))o.remove()
  }
  if(grid.type==='surface')menu.add(new Option('有限元网格','mesh'))
  for(const c of grid.scalars)menu.add(new Option(c.label,'field:'+c.key))
  for(const c of grid.glyphs??[])menu.add(new Option(c.label,'glyph:'+c.key))
 }
 const previous=[...menu.options].some(o=>o.value===was)
 menu.value=newScene||!previous?grid?.defaultMode??'solid':was
 view.mode=menu.value as Mode
}
function drawLegend(){
 const m=view.field?.legend,e=el('legend')
 e.hidden=!m
 if(!m)return
 const val=(v:number)=>v===0?'0':String(+v.toPrecision(4))
 e.querySelector('span')!.textContent=m.label+(m.unit?' · '+m.unit:'')
 const [lo,hi]=e.querySelectorAll('b')
 lo.textContent=val(m.lo);hi.textContent=val(m.hi)
 e.querySelector('i')!.style.background=m.lo!==m.hi?'linear-gradient(90deg,'+m.colors.join(',')+')':m.colors[0]
}
function openScene(id:string,params:Values={},hz?:number,restore?:Recipe){
 const old=def?.id
 def=getExperiment(id);playing=false;debt=0;waiting=0;index=0
 if(old!==id){pinned=[];el('pin').classList.remove('active');sel('speed').value=def.duration<.1?'0.01×':'1×'}
 lab=new Lab(def,params,hz);frames=[lab.frame()];recipe=restore??lab.recipe()
 fieldModes(old!==id);view.load(lab)
 renderPanels();transport();refresh()
 post({op:'init',epoch:++epoch,recipe})
 history.replaceState(null,'','#'+id)
}
function reset(){openScene(def.id,lab.p,Math.round(1/lab.dt))}
function togglePlay(){
 if(playing){pause();return}
 if(index>=duration())reset()
 playing=true;last=performance.now();transport()
}
function advance(n:number){
 if(index+1<frames.length){
  index=Math.min(index+n,frames.length-1);renderData=true;return
 }
 if(index>=duration()){pause();return}
 if(!waiting)post({op:'advance',n:Math.min(duration()-index,n),epoch})
}
function go(i:number){
 pause();index=Math.max(0,Math.min(Math.round(i),frames.length-1));refresh()
}
function act(id:string,arg:number){
 if(index!==frames.length-1){notify('当前处于历史帧，返回记录末尾后可施加载荷。');return false}
 if(def.inputs.some(f=>f.key===id&&f.live))lab.p[id]=arg
 post({op:'act',id,arg,epoch})
 return true
}
worker.onmessage=(e:MessageEvent<Response>)=>{
 const r=e.data
 if(r.epoch!==epoch)return
 waiting=Math.max(0,waiting-1)
 if(r.error){pause();notify(r.error,12000);el('engine').textContent='求解停止';return}
 if(r.recipe)recipe=r.recipe
 if(r.init){
  frames=r.frames;index=frames.length-1
  for(const a of recipe.actions)if(def.inputs.some(f=>f.live&&f.key===a.id))lab.p[a.id]=a.arg
  renderParams()
 }else if(r.frames.length){
  const atEnd=index===frames.length-1
  if(r.replace)frames[frames.length-1]=r.frames[0];else frames.push(...r.frames)
  if(atEnd)index=frames.length-1
  if(!r.replace){solveMs+=r.ms;ticks+=r.frames.length;simTime+=r.frames.length*lab.dt}
 }
 el('engine').textContent='CPU  ·  FP64  ·  Worker'
 if(index>=duration())pause()
 renderData=true
}
worker.onerror=e=>{waiting=0;pause();notify('求解进程异常 '+e.message,12000)}
function renderLibrary(){
 el('nexp').textContent=String(catalog.length)
 const groups=[...new Set(catalog.map(d=>d.category))]
 el('library').innerHTML=groups.map(name=>'<div class="category">'+name+'</div>'+catalog.filter(d=>d.category===name).map(d=>
  btn('scene-'+d.id,sceneIcons[d.id]??'Box',d.name,d.name,d===def?'chosen':'')).join('')).join('')
 for(const d of catalog)on('scene-'+d.id,()=>openScene(d.id))
 el('scene-'+def.id).scrollIntoView({block:'nearest'})
}
function renderParams(){
 el('parameters').innerHTML=def.inputs.map(f=>`
 <div class="param"><label for="p-${f.key}">${f.live?'<em title="实时调整"></em>':''}${f.label}</label>
 <div><input aria-label="${f.label}" id="p-${f.key}" type="number" min="${f.min}" max="${f.max}" step="${f.step}" value="${lab.p[f.key]}"><small>${f.unit}</small></div>
 <input id="s-${f.key}" type="range" aria-label="${f.label}滑块" min="${f.min}" max="${f.max}" step="${f.step}" value="${lab.p[f.key]}"></div>`).join('')
 for(const f of def.inputs){
  const num=input('p-'+f.key),s=input('s-'+f.key)
  function apply(){
   const v=num.valueAsNumber
   if(!Number.isFinite(v)||v<f.min||v>f.max||(f.step===1&&!Number.isInteger(v))){notify('允许范围 '+f.min+' ～ '+f.max+' '+f.unit);renderParams();return}
   if(f.live){if(!act(f.key,v))renderParams();s.value=num.value;fill(s)}
   else openScene(def.id,{...lab.p,[f.key]:v},recipe.hz)
  }
  num.onchange=apply;s.oninput=()=>{num.value=s.value;fill(s)};s.onchange=apply;fill(s)
 }
}
function fill(s:HTMLInputElement){s.style.setProperty('--pct',(s.valueAsNumber-Number(s.min))/(Number(s.max)-Number(s.min)||1)*100+'%')}
function renderPanels(){
 renderLibrary();renderParams();el('title').textContent=def.name;el('desc').textContent=def.description
 el('nbody').textContent=String(lab.rig.visuals.length)
 el('objects').innerHTML=lab.rig.visuals.map(v=>`<div class="object" id="row-${v.id}">${btn('obj-'+v.id,v.style==='ground'?'Grid3x3':'Box',v.label,v.label)}${btn('eye-'+v.id,v.hidden?'EyeOff':'Eye','切换可见性')}</div>`).join('')
 for(const v of lab.rig.visuals){
  on('obj-'+v.id,()=>selectBody(v.id))
  let visible=v.id==='floor'?view.grid:!v.hidden
  el('eye-'+v.id).innerHTML=icon(visible?'Eye':'EyeOff',15)
  on('eye-'+v.id,()=>{visible=!visible;view.visible(v.id,visible);el('eye-'+v.id).innerHTML=icon(visible?'Eye':'EyeOff',15);renderData=true})
 }
 mountAssembly(view,lab,selectBody,refresh)
 el('component').hidden=true
 el('details').hidden=true
 el('commands').innerHTML=(def.commands??[]).map((c,i)=>btn('cmd'+i,'Plus',c.name,c.name)).join('')
 def.commands?.forEach((c,i)=>on('cmd'+i,()=>{if(act(c.id,c.arg))notify('已施加 · '+c.name)}))
 const hz=sel('hz')
 hz.innerHTML=[...new Set([120,240,480,960,def.hz/2,def.hz,def.hz*2,recipe.hz])].filter(x=>Number.isInteger(x)&&x>=Math.max(30,def.hz/4)&&x<=24000).sort((a,b)=>a-b).map(x=>'<option value="'+x+'">'+x+' Hz</option>').join('')
 hz.value=String(recipe.hz)
 el('rate').textContent=hz.value+' Hz  ·  Δt '+(1000*lab.dt).toFixed(3)+' ms'
 const signal=sel('signal'),was=signal.value
 signal.innerHTML=def.channels.map(c=>'<option value="'+c.key+'">'+c.label+(c.unit?' ('+c.unit+')':'')+'</option>').join('')
 if(def.channels.some(c=>c.key===was))signal.value=was
 el('values').innerHTML=def.channels.map(c=>'<button data-key="'+c.key+'" id="metric-'+c.key+'"><span>'+c.label+'</span><strong></strong><small>'+c.unit+'</small></button>').join('')
 for(const c of def.channels)on('metric-'+c.key,()=>{signal.value=c.key;refresh()})
}
function selectBody(id:string,part=''){
 view.select(id,part)
 showComponent(view,id,part,selectBody,refresh)
 for(const v of lab.rig.visuals)el('row-'+v.id).classList.toggle('selected',v.id===id)
 el('details').hidden=!id
 if(id){renderData=true;if(!part)requestAnimationFrame(()=>el('details').scrollIntoView({block:'nearest'}))}
}
view.onPick=selectBody
function plot(){
 const c=def.channels.find(c=>c.key===sel('signal').value)??def.channels[0]
 plotBounds=drawPlot(chart,frames,index,c,def.duration,pinned,hover)
 el('signalVal').textContent=format(current().values[c.key],c.digits)+' '+c.unit
}
function refresh(){
 renderData=false;const f=current()
 view.update(f,frames,index);drawLegend()
 transport()
 seek.max=String(Math.max(1,frames.length-1));seek.value=String(index);fill(seek)
 el('clock').textContent=f.time.toFixed(4)+' s'
 el('end').textContent='记录 '+frames.at(-1)!.time.toFixed(3)+' / '+def.duration+' s'
 for(const c of def.channels){
  const m=el('metric-'+c.key),v=f.values[c.key]
  m.querySelector('strong')!.textContent=(c.key==='first'||c.key==='toi')&&v<0?'—':format(v,c.digits)
  m.classList.toggle('selected',sel('signal').value===c.key)
 }
 const b=f.bodies[view.selected]
 if(b){
  const title=lab.rig.visuals.find(v=>v.id===view.selected)?.label??''
  el('details').innerHTML='<h2>'+icon('Box')+title+'</h2><div class="bodydata">质量 '+format(b.mass)+' kg<br>'+([['位置 m',b.p],['速度 m/s',b.v],['角速率 rad/s',b.w],['姿态 xyzw',b.q]] as [string,number[]][]).map(([k,v])=>k+'<br><b>'+v.map(x=>format(x,3)).join(' · ')+'</b>').join('<br>')+'</div>'
 }
 el('readout').textContent='STEP  '+String(f.tick).padStart(6,'0')
 plot()
}
function toggle(id:string,fn:(flag:boolean)=>void){
 on(id,()=>{fn(el(id).classList.toggle('active'));renderData=true})
}
on('play',togglePlay);on('step',()=>{pause();advance(1)});on('reset',reset);on('defaults',()=>openScene(def.id))
seek.oninput=()=>go(seek.valueAsNumber)
sel('hz').onchange=()=>openScene(def.id,lab.p,Number(sel('hz').value))
sel('signal').onchange=refresh
sel('mode').onchange=()=>{view.setMode(sel('mode').value as Mode);refresh()}
toggle('traces',v=>view.traces=v);toggle('grid',v=>{view.visible('floor',v);if(el('eye-floor'))el('eye-floor').innerHTML=icon(v?'Eye':'EyeOff')})
toggle('follow',v=>view.follow=v)
toggle('ruler',v=>{view.measuring=v;view.start=undefined;if(v)notify('请依次点击两个表面点');else view.measureLine?.removeFromParent()})
view.onMeasure=d=>notify('两点距离  '+d.toFixed(6)+' m',9000)
toggle('leftPanel',v=>el('workspace').classList.toggle('noLeft',v))
toggle('rightPanel',v=>el('workspace').classList.toggle('noRight',v))
toggle('full',v=>{el('workspace').classList.toggle('full',v);el('full').innerHTML=icon(v?'Minimize2':'Maximize2')})
on('focus',()=>view.orient('focus'))
on('pin',()=>{
 if(!pinned.length&&frames.length<2){notify('请先运行一次实验。');return}
 pinned=pinned.length?[]:frames.slice(0,index+1);el('pin').classList.toggle('active',!!pinned.length)
 notify(pinned.length?'已固定本次曲线，虚线表示参照组。':'已解除对比');plot()
})
pop('orient','views',[['home','默认视角'],['front','正视图'],['top','俯视图'],['side','侧视图']].map(([k,title])=>['view-'+k,title,()=>view.orient(k)]))
chart.onpointermove=e=>{hover=e.offsetX;plot()};chart.onpointerleave=()=>{hover=-1;plot()}
chart.onclick=e=>{const d=plotBounds;if(d)go((e.offsetX-d.x0)/(d.x1-d.x0)*d.time/lab.dt)}
new ResizeObserver(()=>{if(def)plot()}).observe(chart)
function archive():Recipe{return {...recipe,tick:index,actions:recipe.actions.filter(a=>a.tick<=index)}}
function download(ext:string,content:string){
 const name='Reality-'+def.id+'-'+index+ext
 if(desktop){void saveNative(name,content).then(ok=>{if(ok)notify('已保存实验文件')}).catch(e=>notify('保存失败 '+String(e),9000));return}
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}))
 a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)
}
pop('export','exports',[
 ['expCsv','测量值 · CSV',()=>download('.csv',csv(frames.slice(0,index+1)))],
 ['expBodies','刚体真值 · CSV',()=>download('-bodies.csv',bodyCsv(frames.slice(0,index+1)))],
 ['expJson','完整记录 · JSON',()=>download('.json',json(archive(),frames.slice(0,index+1),lab.rig.grid))],
 ['expBom','装配清单 · CSV',()=>{if(view.cad.size)download('-BOM.csv','\ufeff'+assemblyCsv(lab));else notify('本实验没有零部件装配。')}],
 ['expVtk','当前场数据 · VTK',()=>download('.vtk',vtk(current(),lab.rig.grid))]
])
const slot='reality-lab/1'
on('save',()=>{pause();try{localStorage.setItem(slot,JSON.stringify(archive()));notify('进度已存入此浏览器 · '+current().time.toFixed(4)+' s')}catch{download('-archive.json',JSON.stringify(archive()))}})
function loadArchive(text:string){
 try{
  const a=JSON.parse(text),r:Recipe=a.recipe??a,d=getExperiment(r.scene)
  if(r.version!==1||!Number.isInteger(r.tick)||r.tick<0||r.tick>Math.ceil(d.duration*r.hz)||!Array.isArray(r.actions)||!Number.isInteger(r.hz)||r.hz>24000||r.hz<30)throw Error()
  new Lab(d,r.values,r.hz)
  openScene(d.id,r.values,r.hz,r);notify('正在按记录重演实验')
 }catch{notify('存档无效或版本不匹配')}
}
on('load',()=>{
 pause();const saved=localStorage.getItem(slot)
 modal('读取实验','<p>读取将重建场景，并从初值重演至所保存的步数。</p><div class="modalButtons">'+(saved?btn('readLocal','FolderOpen','恢复本地进度','恢复本地进度'):'')+btn('readFile','Upload','从文件读取','导入 JSON')+'</div>')
 if(saved)on('readLocal',()=>{dialog.close();loadArchive(saved)})
 on('readFile',()=>{dialog.close();input('file').click()})
})
input('file').onchange=async()=>{const f=input('file').files?.[0];if(f)loadArchive(await f.text());input('file').value=''}
window.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||dialog.open||['INPUT','SELECT','TEXTAREA'].includes((e.target as HTMLElement).tagName))return
 const keys:Record<string,()=>void>={Space:togglePlay,KeyR:reset,ArrowRight:()=>{pause();advance(1)},ArrowLeft:()=>go(index-1),KeyF:()=>view.orient('focus'),Digit1:()=>view.orient('home'),Digit2:()=>view.orient('front'),Digit3:()=>view.orient('top'),Digit4:()=>view.orient('side'),Escape:()=>{closeMenus();selectBody('')}}
 if(keys[e.code]){e.preventDefault();keys[e.code]()}
})
function loop(now:number){
 const elapsed=Math.max(0,(now-last)/1000);last=now
 if(playing){
  debt=Math.min(.25, debt+Math.min(.1,elapsed)*speed())
  const n=Math.min(64,Math.floor(debt/lab.dt))
  if(!waiting&&n>0){advance(n);debt-=n*lab.dt}
  durations.push(elapsed*1000)
 }
 if(renderData)refresh()
 if(view.draw())drawn++
 if(now-lastStats>=750){
  const sec=(now-lastStats)/1000
  const p95=durations.sort((a,b)=>a-b)[Math.floor(.95*durations.length)]
  el('perf').textContent=playing?'求解 '+(solveMs/(ticks||1)).toFixed(2)+' ms/步   ·   RTF '+(simTime/sec).toFixed(2)+'   ·   '+Math.round(drawn/sec)+' FPS   ·   P95 '+(p95??0).toFixed(1)+' ms':'WebGL 2   ·   '+view.renderer.info.render.triangles.toLocaleString()+' 三角形'
  lastStats=now;solveMs=simTime=drawn=ticks=0;durations.length=0
 }
 requestAnimationFrame(loop)
}
const initial=catalog.find(d=>d.id===location.hash.slice(1))?.id??'uav'
window.addEventListener('hashchange',()=>{
 const next=catalog.find(d=>d.id===location.hash.slice(1))
 if(next&&next.id!==def.id)openScene(next.id)
})
let devResume:Recipe|undefined
if(import.meta.hot){
 try{
  const cached=sessionStorage.getItem('re-dev-resume')
  sessionStorage.removeItem('re-dev-resume')
  if(cached&&JSON.parse(cached).scene===initial)devResume=JSON.parse(cached)
 }catch{/* An updated build can always start at rest. */}
 import.meta.hot.on('vite:beforeFullReload',()=>{
  try{if(recipe&&frames.length)sessionStorage.setItem('re-dev-resume',JSON.stringify(archive()))}catch{/* Optional. */}
 })
}
try{openScene(initial,devResume?.values,devResume?.hz,devResume)}catch{openScene(initial)}
requestAnimationFrame(loop)
