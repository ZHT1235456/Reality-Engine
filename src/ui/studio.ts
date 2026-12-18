import './studio.css'
import type {Recipe} from '../experiments/lab.ts'
import type {Viewport} from '../view/viewport.ts'
import {snapshot,transferable} from '../radiance/snapshot.ts'
import {baseSeed,opticsGeometry,type LightName,type Quality} from '../radiance/stage.ts'
import {tonemap,type Frame,type Progress,type Ready,type Request,type Response} from '../radiance/frame.ts'
import {norm} from '../math/linear.ts'
import {btn,icon} from './layout.ts'
import {downloadFile} from './files.ts'

const options=(list:number[],label:(n:number)=>string,selected:number)=>list.map(v=>
 '<option value="'+v+'"'+(v===selected?' selected':'')+'>'+label(v)+'</option>').join('')
const fmt=(n:number)=>n.toLocaleString('en-US')
const time=(ms:number)=>ms<1000?Math.round(ms)+' ms':ms<6e4?(ms/1e3).toFixed(1)+' s':Math.floor(ms/6e4)+' min '+Math.floor(ms%6e4/1e3)+' s'
const gap=(n:number)=>n<1?(n*1e3).toFixed(2)+' mm':n.toFixed(3)+' m'
const limit=2048
const lights={polar:'冷光棚',diffuse:'柔光棚',sun:'日光',warm:'暖色侧光'}

export function openImage(host:HTMLElement,view:Viewport,recipe:Recipe){
 const session=performance.now()
 const stage=snapshot(view),extract=performance.now()-session
 const reference=stage.lens
 const axis=norm(reference.eye)
 const sceneInfo=view.lab.def.id
 const stop=view.film.exposure.quality==='camera'?reference.stop:0
 const cameraStop=[0,1.4,2,2.8,4,5.6,8,11,16,22,32]
 const title=view.lab.def.name
 const manual=reference.focus
 host.classList.add('photoLab')
 host.innerHTML=`
 <div class="pt-main">
  <div class="pt-line">
   <div><i></i><b id="pt-run">构建中</b> <span id="pt-clock"></span></div>
   <span id="pt-size"></span>
  </div>
  <div class="pt-well">
   <canvas aria-label="静帧光线追踪结果" hidden></canvas>
   <div class="pt-status" role="status">${icon('Aperture',26)}<span>建立场景层次并编译着色器…</span></div>
   <span class="pt-target" hidden></span>
  </div>
  <div class="pt-seek">
   ${btn('pt-hold','Pause','暂停采样')}
   <div><div class="pt-line"><span id="pt-pass"></span><span id="pt-time"></span></div><div class="pt-track"><i></i></div></div>
   ${btn('pt-extra','Plus','追加一组采样','加采')}
  </div>
  <div class="pt-numbers">
   <div>双组差估计 <output id="pt-noise" title="两组随机平移样本的均值差之一半，相对线性 RGB 均方根。仅偶数次提供。">—</output></div>
   <div>吞吐率 <output id="pt-rate" title="每秒完成的相机采样数，包含回读">—</output></div>
   <div>GPU 时间 <output id="pt-gpu">—</output></div>
   <div>缓冲与贴图 <output id="pt-bytes">—</output></div>
  </div>
 </div>
 <div class="pt-tools">
  <div class="pt-heading">${icon('SunMedium',16)} 光照与取景 ${btn('pt-reset','RotateCcw','恢复成像参数')}</div>
  <label>灯光<select id="pt-light" aria-label="棚灯环境">${Object.entries(lights).map(([id,label])=>'<option value="'+id+'"'+(id==='sun'&&view.site?' selected':'')+'>'+label+'</option>').join('')}</select></label>
  <label>构图<select id="pt-view" aria-label="构图"><option value="center">主体居中</option><option value="viewport">沿用视口</option></select></label>
  <label>光圈<select id="pt-iris" aria-label="追踪光圈">${options(cameraStop,v=>v?'f / '+v:'针孔',stop)}</select></label>
  <div class="pt-focal"><div><span id="pt-mm"></span><b id="pt-depth"></b></div>${btn('pt-aim','Crosshair','旋转中心对焦')}</div>
  <label class="pt-slider">曝光补偿<output id="pt-ev"></output><input id="pt-gain" aria-label="追踪曝光" type="range" min="-3" max="3" step=".1" value="${view.film.exposure.ev}"></label>
  <div class="pt-heading">${icon('Layers3',16)} 计算</div>
  <label>宽度<select id="pt-res" aria-label="图像宽度">${options([256,480,640,960,1280,1920],v=>v+' px',480)}</select></label>
  <label>每像素采样<select id="pt-goal" aria-label="每像素采样">${options([1,2,4,8,16,32,64,128,256,512,1024,limit],v=>v+' 次',16)}</select></label>
  <label>非镜面反射上限<select id="pt-limit" aria-label="非镜面反射上限">${options([1,2,3,4,6,8,12,16,24],v=>v+' 次',4)}</select></label>
  <label title="计入玻璃和液面内部的多次全反射，单独追算超过 64 段的路径">光路总上限<select id="pt-segments" aria-label="光路总上限">${options([64,128,256,512,1024,2048],v=>v+' 段',stage.water==='tank'?512:64)}</select></label>
  <div class="pt-output">
   ${btn('pt-png','Download','追踪图像 PNG','PNG')}
   ${btn('pt-exr','Download','追踪图像 OpenEXR','EXR')}
   ${btn('pt-json','FileBox','导出采样记录','记录')}
  </div>
  <div class="pt-toast" role="status"></div>
  <details>
   <summary>场景与路径统计</summary>
   <div id="pt-scene"></div>
   <div id="pt-terms"></div>
  </details>
  <div id="pt-info"></div>
 </div>`
 const q=<T extends HTMLElement=HTMLElement>(selector:string)=>host.querySelector<T>(selector)!
 const input=(name:string)=>q<HTMLInputElement>('#pt-'+name)
 const select=(name:string)=>q<HTMLSelectElement>('#pt-'+name)
 const button=(name:string)=>q<HTMLButtonElement>('#pt-'+name)
 const paper=q<HTMLCanvasElement>('canvas')
 const context=paper.getContext('2d',{alpha:false})!
 const status=q('.pt-status'),marker=q('.pt-target')
 const text=(id:string,v:string)=>{q('#pt-'+id).textContent=v}
 const msg=(s:string)=>{q('.pt-toast').textContent=s}
 const hold=button('hold')
 let latest:Frame|undefined,raw:Float32Array<ArrayBuffer>|undefined
 let info:Ready|undefined,quality:Quality,goal=16,paused=false,generation=0,focus=manual
 let trace:Frame[]=[],busy=false,failed=false,disposed=false,lastClick:{u:number;v:number}|undefined
 type Format='png'|'exr'|'json'
 let waiting:Format|undefined,settled=false
 let ev=Number(input('gain').value)
 const worker=new Worker(new URL('../radiance/studio-worker.ts',import.meta.url),{type:'module'})
 const post=(r:Request,t:Transferable[]=[])=>worker.postMessage(r,t)
 function display(){
  input('gain').style.setProperty('--pct',((ev+3)*100/6)+'%')
  text('ev',(ev>=0?'+':'')+ev.toFixed(1)+' EV')
  if(!raw)return
  if(paper.width!==quality.width||paper.height!==quality.height){
   paper.width=quality.width;paper.height=quality.height
  }
  const data=new ImageData(tonemap(raw,ev),quality.width,quality.height)
  context.putImageData(data,0,0)
  paper.hidden=false;status.hidden=true
  fit()
 }
 function fit(){
  if(!quality)return
  const {clientWidth:w,clientHeight:h}=q('.pt-well')
  const scale=Math.min(w/quality.width,h/quality.height)
  paper.style.width=quality.width*scale+'px'
  paper.style.height=quality.height*scale+'px'
  if(lastClick){
   marker.style.left=w/2+(lastClick.u-.5)*quality.width*scale+'px'
   marker.style.top=h/2+(lastClick.v-.5)*quality.height*scale+'px'
  }
 }
 const ro=new ResizeObserver(fit)
 ro.observe(q('.pt-well'))
 const set=()=>{
  if(!paused){waiting=undefined;settled=false}
  post({op:'set',data:{quality,goal,paused,generation}})
 }
 const count=()=>latest?.n??0
 function controls(){
  const complete=count()>=goal
  const active=!(complete||paused)
  hold.innerHTML=icon(active?'Pause':'Play',17)
  const action=complete?'继续加采':active?'暂停采样':'继续采样'
  hold.setAttribute('aria-label',action);hold.title=action
  hold.disabled=failed||complete&&goal>=limit
  button('extra').disabled=failed||goal>=limit
  for(const key of ['png','exr','json'])button(key).disabled=busy||!raw||!!waiting
  text('run',failed?'已停止':paused&&!complete?settled?'已暂停':'收帧中':!info?'构建中':complete?'已完成':'采样中')
  host.classList.toggle('pt-running',active&&!failed)
  const {width,height}=quality
  text('size',width+' × '+height+'　·　'+(recipe.tick/recipe.hz).toFixed(4)+' s')
  text('depth','焦平面 '+gap(focus))
  text('mm',(opticsGeometry(quality.lens).focal*1e3).toFixed(1)+' mm　·　点击画面对焦')
 }
 function progress(d?:Progress){
  const n=d?.n??0,portion=(d?.k??0)/(quality.width*quality.height)
  text('pass',n+' / '+goal+' 次'+(portion&&!paused?'　·　'+Math.floor(100*portion)+'%':''))
  const work=n+portion,elapsed=d?.wallMs??0
  q('.pt-track i').style.width=100*Math.min(work/goal,1)+'%'
  text('time',work>=1&&work<goal&&!paused?'预计还需 '+time(elapsed*(goal/work-1)):'')
  text('clock',work?time(elapsed):'')
  text('gpu',d&&d.timed?time(d.gpuMs)+(d.timed<d.batches?' *':''):'—')
  text('bytes',d?(d.bytes/1048576).toFixed(1)+' MiB':'—')
  text('rate',work&&elapsed?(quality.width*quality.height*work/elapsed/1e3).toFixed(2)+' M/s':'—')
 }
 function reset(){
  const centered=select('view').value==='center'
  const lens={...reference,stop:Number(select('iris').value),focus}
  if(stage.pupil&&opticsGeometry(lens).radius>=stage.pupil.clearance){
   lens.stop=0;select('iris').value='0'
   msg('光圈可能跨越水面或玻璃，已切换为针孔。')
  }
  if(centered){lens.shiftX=lens.shiftY=0;lens.aspect=16/9}
  let width=Number(select('res').value),height=Math.max(1,Math.round(width/lens.aspect))
  if(width*height>2097152){width=Math.floor(Math.sqrt(lens.aspect*2097152));height=Math.floor(width/lens.aspect)}
  lens.aspect=width/height
  quality={width,height,lens,depth:Number(select('limit').value),segments:Number(select('segments').value),light:select('light').value as LightName,seed:baseSeed}
  paused=false;waiting=undefined;settled=false;latest=undefined;raw=undefined;trace=[];generation++
  text('terms','');text('noise','—')
  goal=Number(select('goal').value)
  paper.hidden=true;status.hidden=false
  q('.pt-status span').textContent=info?'计算首帧…':'建立场景层次并编译着色器…'
  progress();controls();display();set()
 }
 function image(data:Frame,p:Float32Array<ArrayBuffer>){
  raw=p;latest=data;trace.push(data)
  controls();progress(data);display()
  const a=data.stats.relative
  text('noise',a===undefined?'—':(100*a).toFixed(2)+'%')
  const c=data.counts
  const unusual=c.order+c.open+c.invalid
  host.classList.toggle('pt-warn',!!unusual)
  text('terms','已完成 '+fmt(data.n*quality.width*quality.height)+' 条相机路径。出射 '+fmt(c.escaped)+'，概率终止 '+fmt(c.roulette)+
   '，无散射或无效半球 '+fmt(c.rejected)+'，散射上限 '+fmt(c.bounceLimit)+'，'+quality.segments+' 段上限 '+fmt(c.limit)+'，错序 '+fmt(c.order)+
   '，非空气出界 '+fmt(c.open)+'。全反射 '+fmt(c.critical)+' 次，超过 64 段重算 '+fmt(c.deferred)+
   ' 条，零长度交界 '+fmt(c.zeroChord)+' 次。'+
   (stage.offshore?'远场水面 '+fmt(c.outerWater)+' 次，海床 '+fmt(c.seabed)+' 次。':''))
 }
 function problem(message:string){
  failed=true;paused=settled=true;waiting=undefined;controls()
  if(paper.hidden){status.hidden=false;q('.pt-status span').textContent=message}
  else msg(message)
  for(const s of host.querySelectorAll('select'))s.disabled=true
  button('reset').disabled=button('aim').disabled=true
  worker.terminate()
 }
 function extra(){
  if(goal===limit)return
  const v=select('goal')
  v.selectedIndex++
  goal=Number(v.value);paused=false;controls();set()
 }
 const baseName='Reality-'+sceneInfo+'-'+recipe.tick+'-'
 async function save(format:Format){
  if(busy||!latest||!raw)return
  if(!failed&&count()<goal&&!settled){
   // Do not mix partial passes across PNG, linear EXR and metadata.
   // Pause only at the next fully resolved frame. Resume is explicit.
   waiting=format;paused=true
   msg('完成当前轮后暂停，三个导出文件共用同一帧。')
   controls();set();return
  }
  const data=latest,p=raw,settings=quality
  busy=true;controls()
  try{
   const suffix=settings.width+'x'+settings.height+'-'+data.n+'spp'
   const payload=format==='json'?JSON.stringify({recipe,quality,ev,goal,extractionMs:extract,warning:stage.info,info,trace,materials:stage.films,anchor:stage.anchor,
    water:stage.water,offshore:stage.offshore,pupil:stage.pupil,optics:stage.optics,coordinates:'Y up, metres relative to anchor, image starts at top left'},null,2)
    :format==='png'?new Uint8Array(await (await new Promise<Blob>((yes,no)=>paper.toBlob(b=>b?yes(b):no(Error('图像编码失败'))))).arrayBuffer()):
    await (await import('../radiance/export.ts')).linearEXR(p,settings.width,settings.height)
   if(!disposed)await downloadFile(baseName+suffix+'.'+format,payload,msg)
  }catch(e){msg(String(e))}
  finally{busy=false;controls()}
 }
 for(const fmt of ['png','exr','json'] as const)button(fmt).onclick=()=>void save(fmt)
 hold.onclick=()=>{
  if(count()>=goal){extra();return}
  paused=!paused
  if(!paused){waiting=undefined;msg('')}
  controls();set()
 }
 button('extra').onclick=extra
 button('aim').onclick=()=>{focus=axis;marker.hidden=true;lastClick=undefined;reset()}
 button('reset').onclick=()=>{
  for(const s of host.querySelectorAll('select'))s.selectedIndex=Math.max(0,Array.from(s.options).findIndex(o=>o.defaultSelected))
  focus=manual;marker.hidden=true;lastClick=undefined;ev=view.film.exposure.ev;input('gain').value=String(ev);reset()
 }
 input('gain').oninput=()=>{ev=input('gain').valueAsNumber;display()}
 for(const key of ['view','limit','res','iris','light','segments'])select(key).onchange=()=>{
  if(key==='view'||key==='res'){marker.hidden=true;lastClick=undefined}
  msg('');reset()
 }
 select('goal').onchange=()=>{
  const value=Number(select('goal').value)
  if(value<goal){reset();return}
  goal=value;paused=false;controls();set()
 }
 paper.onclick=e=>{
  if(failed||!info)return
  const r=paper.getBoundingClientRect(),u=(e.clientX-r.left)/r.width,v=(e.clientY-r.top)/r.height
  lastClick={u,v}
  post({op:'pick',u,v,generation})
 }
 worker.onerror=e=>{problem(e.message||'成像任务中断。')}
 worker.onmessage=({data:d}:MessageEvent<Response>)=>{
  if(disposed)return
  if(d.op==='error'){problem(d.message);return}
  if(d.op==='ready'){
   info=d
   const a=d.acceleration
   text('scene',(d.adapter||'WebGPU')+'。'+fmt(a.instances)+' 个实例 / '+fmt(a.drawn)+' 个三角形。提取 '+time(extract)+
    '，构建 '+time(d.build)+'，初始化 '+time(d.setup)+'。'+(d.clock?'时间戳可用。':'不支持 GPU 时间戳。'))
   q('.pt-status span').textContent='计算首帧…';controls();return
  }
  if(d.op==='rest'){
   if(d.generation!==generation||!paused)return
   const format=waiting
   waiting=undefined;settled=true;controls()
   if(format)void save(format)
   return
  }
  if(d.op==='pick'){
   if(d.generation!==generation)return
   if(!(d.depth>0)){msg('未命中表面');lastClick=undefined;marker.hidden=true;return}
   focus=d.depth
   if(select('iris').value==='0')select('iris').value='5.6'
   msg('对焦于 '+(d.name||'首个可见表面'));marker.hidden=false;reset()
   return
  }
  if(d.data.generation!==generation)return
  if(d.op==='live')progress(d.data)
  else image(d.data,d.pixels)
 }
 text('info',[title,...stage.info,'取当前帧的三角面，忽略辅助线。导出会暂停采样。EXR 保留曝光前的线性数据。'].join('　'))
 post({op:'create',stage},transferable(stage))
 reset()
 return ()=>{disposed=true;worker.terminate();ro.disconnect()}
}
