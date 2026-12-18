import './glass.css'
import {sectionSources,type SectionRequest} from '../experiments/cross-section.ts'
import {beamLimit,detailedLimit,parallax,contactRaster,detectorSize,entranceRay,portNames,type Detector,type Entrance,type MapSettings} from '../diagnostics/glass.ts'
import {indices,surface} from '../tracing/interface.ts'
import {plateDimensions} from '../tracing/mesh.ts'
import {probe,RayIndex} from '../tracing/ray.ts'
import {fromWater} from '../tracing/vessel.ts'
import type {OptRequest,OptResponse,Audit} from '../tracing/optical-worker.ts'
import {icon} from './layout.ts'
import {clamp} from '../math/linear.ts'

const names=['空气','水','玻璃']
const endings={escaped:'已出射',surface:'遇到实体',bed:'抵达底板',limit:'超出追踪上限',mismatch:'介质次序异常'}
const mm=(n:number)=>(1000*n).toFixed(4)
const percent=(v:number)=>(100*v).toFixed(2)+'%'
const deg=(n:number)=>n.toFixed(1)+'°'
const palette=[[12,26,47],[36,80,176],[17,179,196],[110,234,182],[207,254,107],[255,200,105]]
function range(label:string,id:string,lo:number,hi:number){
 return '<label for="bt-'+id+'">'+label+'</label><input type="range" id="bt-'+id+'" min="'+lo+'" max="'+hi+'" step=".5" value="0"><output for="bt-'+id+'"></output>'
}
function stat(title:string,value:string){
 return '<div><small>'+title+'</small><strong>'+value+'</strong></div>'
}

export function showGlass(host:HTMLElement,r:SectionRequest,raw:boolean,save:(suffix:string,data:string)=>void){
 const {recipe,display:s}=r,small=!!s.capillary
 const snapshots=sectionSources(r)
 const source=(raw?snapshots.find(x=>x.id==='raw'):undefined)??snapshots[0]
 const layout=fromWater(source),trace=new RayIndex(layout),optics=indices(s)
 const {wall}=plateDimensions(s)
 const src=({fit:'体积与质心',raw:'原始核',meniscus:'平衡曲面',plic:'逐格 PLIC',column:'守恒水柱'})[source.id]
 const time=recipe.tick/recipe.hz
 const e:Entrance={side:0,u:.23,v:.24,yaw:0,tilt:-32}
 const web=new Worker(new URL('../tracing/optical-worker.ts',import.meta.url),{type:'module'})
 const post=(p:OptRequest)=>web.postMessage(p)
 host.className='beamTool'
 host.innerHTML=`
 <div class="bt-nav">
  <div role="group" aria-label="光路显示量">
   <button data-mode="0" aria-pressed="true">接触线</button><button data-mode="1">穿水距离</button><button data-mode="2">剩余功率</button>
  </div>
  <label>入射面 <select aria-label="入射面">${portNames.map((x,i)=>'<option value="'+i+'">'+x+'</option>').join('')}</select></label>
  <output>${time.toFixed(4)} s　/　${src}</output>
 </div>
 <div class="bt-grid">
  <section class="bt-main">
   <div class="bt-head"><span id="bt-title"></span><button id="bt-fit" title="将入射角设为零">正入射</button></div>
   <div class="bt-image">
    <div class="bt-fit">
     <canvas tabindex="0" role="img" aria-label="平行光入射图，点选测点，方向键微调"></canvas>
     <b></b>
    </div>
   </div>
   <div class="bt-key"></div>
   <div class="bt-adjust">${range('水平角','yaw',-72,72)}${range('仰角','tilt',-72,72)}</div>
  </section>
  <aside>
   <div class="bt-point"><span>主光线</span><output></output></div>
   <div class="bt-numbers"></div>
   <div class="bt-route"></div>
   <div class="bt-out"></div><div class="bt-shift"></div>
  </aside>
 </div>
 <div class="bt-info"></div>
 <div class="bt-controls">
  <span role="status">正在连接计算设备…</span>
  <label><input type="checkbox" id="bt-fp64">双精度复查</label>
  <button id="bt-audit" disabled>${icon('Scan',16)}显卡对照</button>
  <button id="bt-file">${icon('Download',16)}光路记录</button>
 </div>
 <section class="bt-report" hidden></section>
 <div class="bt-note">使用当前帧玻璃壳、水面与底板。忽略标尺、支架和活动闸板。平行光按 589.3 nm 折射，水的绿色通道吸收取 550 nm。追踪直接透射分量及全反射，未计次级反射。接触区域来自重建网格，未标定到实物。</div>`
 const q=<T extends HTMLElement=HTMLElement>(selector:string)=>host.querySelector<T>(selector)!
 const canvas=q<HTMLCanvasElement>('canvas'),context=canvas.getContext('2d')!
 const panel=q('.bt-fit'),image=q('.bt-image'),key=q('.bt-key'),status=q('.bt-controls span')
 const auditButton=q<HTMLButtonElement>('#bt-audit'),cpu=q<HTMLInputElement>('#bt-fp64')
 const report=q('.bt-report')
 const side=q<HTMLSelectElement>('select')
 if(s.capillary&&!s.capillary.column)side.options[4].disabled=true
 let ready=false,gpu=false,busy=false,show=0,request=0,active=0
 let fail='',data:Detector|undefined,audit:Audit|undefined
 let settings:MapSettings,mapped:ReturnType<typeof contactRaster>
 let selected=probe(trace,entranceRay(s,e),optics,detailedLimit)
 const swatches=(a:string,b:string)=>'<i class="bt-'+a+'"></i>'+b
 const info=(msg:string)=>{status.textContent=msg;status.title=fail||msg}
 function geometry(){
  const {w,h}=detectorSize(s,e.side)
  const r=image.getBoundingClientRect()
  const x=Math.max(1,Math.min(r.width-42,(r.height-20)*w/h))
  panel.style.width=x+'px';panel.style.height=x*h/w+'px'
 }
 function point(){
  selected=probe(trace,entranceRay(s,e),optics,detailedLimit)
  const {lengths,power,where,segments}=selected
  const {w,h}=detectorSize(s,e.side)
  panel.style.setProperty('--ux',100*e.u+'%')
  panel.style.setProperty('--uy',100*(1-e.v)+'%')
  const corner=e.side<2?'左下':e.side===4?'左后':'后下'
  q('.bt-point output').textContent=corner+'起 '+(e.u*w*1000).toFixed(2)+' × '+(e.v*h*1000).toFixed(2)+' mm'
  q('.bt-numbers').innerHTML=stat('水内路程 / mm',mm(lengths[1]))+stat('玻璃路程 / mm',mm(lengths[2]))+
   stat('主光束剩余',percent(power[1]))+stat('全反射',segments.filter(v=>v.critical).length+' 次')
  q('.bt-route').innerHTML='<div><span>段</span><span>介质</span><span>距离 mm</span><span>入射 → 出射</span></div>'+
   segments.map((a,i)=>'<div data-layer="'+a.medium+'"><span>'+(i+1)+'</span><span>'+names[a.medium]+'</span><span>'+mm(a.length)+'</span><span>'+
    (a.critical?'全反射 '+deg(a.angle):a.outAngle===undefined?'终点':deg(a.angle)+' → '+deg(a.outAngle))+'</span></div>').join('')
  const second=segments[1]?.tag
  const deviation=parallax(selected,s,e.side)
  const state=!deviation?'未穿过所选壁面':second===surface.wet?'玻璃直接接水':second===surface.glass?'玻璃后为空气':'未穿过内壁'
  q('.bt-shift').textContent=deviation?'板内横移 '+mm(deviation.through)+' mm　较直线偏移 '+mm(deviation.difference)+' mm':'入射光未从对侧内表面穿出。'
  q('.bt-out').textContent=state+'　/　'+endings[where]
 }
 function paint(){
  if(!data||!settings)return
  const {width:w,height:h}=settings
  const size=detectorSize(s,e.side)
  const max=Math.min(Math.hypot(...s.size),1.6*s.size[Math.abs(size.normal)-1])
  const img=context.createImageData(w,h)
  let diff=0,uncertain=0
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   const k=j*w+i,m=4*k
   const contact=mapped.mask[k],apparent=data.values[m+1],end=data.values[m+2]
   let r=0,g=0,b=0
   if(end>=3&&show!==0){r=235;g=93;b=161}
   else if(show===0){
    if(end===4){uncertain++;r=235;g=93;b=161}
    else if(contact!==apparent){
     diff++
     if(contact){r=255;g=189;b=111}
     else{r=196;g=252;b=92}
    }else if(contact){
     r=20;g=128;b=166
    }else{r=15;g=32;b=52}
   }else{
    const x=clamp(show===1?data.values[m]/max:data.values[m+3],0,1)*5
    const n=Math.min(4,Math.floor(x)),a=palette[n],c=palette[n+1],t=x-n
    r=a[0]+t*(c[0]-a[0]);g=a[1]+t*(c[1]-a[1]);b=a[2]+t*(c[2]-a[2])
   }
   img.data[m]=r;img.data[m+1]=g;img.data[m+2]=b;img.data[m+3]=255
  }
  canvas.width=w;canvas.height=h
  context.putImageData(img,0,0)
  const unit=small?' mm²':' m²'
  const measure=(mapped.area*(small?1e6:1)).toFixed(small?2:5)+unit
  q('#bt-title').textContent=portNames[e.side]+'　/　'+(1000*size.w).toFixed(1)+' × '+(1000*size.h).toFixed(1)+' mm　/　贴壁 '+measure
  key.innerHTML=show===0?swatches('water','均接水')+swatches('true','仅几何接水')+swatches('optic','仅斜视接水')+(uncertain?swatches('error','异常'):''):
   '0 <i class="bt-gradient"></i>'+(show===1?(1000*max).toFixed(small?2:0)+' mm':'100%')+(data.truncated+data.mismatch?swatches('error','未完成'):'')
  const limit=data.truncated+data.mismatch
  const delta=show===0?'外表面入射点与折射后位置的贴壁状态差异占 '+percent(diff/(w*h))+'。':
   show===1?'累计光线在水中的几何路程。图例上限以上使用相同颜色。':'功率按入射为 100% 计，到达底板时在吸收前终止。'
  q('.bt-info').textContent=delta+(data.retraced?'　已用 CPU 复算 '+data.retraced+' 条。':'')+'　计算未完成 '+limit+' 条。'
 }
 function dispatch(){
  if(!ready||busy||active===request)return
  busy=true;active=request
  const limit=cpu.checked?384:640
  const {w,h}=detectorSize(s,e.side)
  settings={side:e.side,tilt:e.tilt,yaw:e.yaw,width:Math.round(limit*w/Math.max(w,h)),height:Math.round(limit*h/Math.max(w,h))}
  mapped=contactRaster(source,settings)
  post({op:'map',id:active,settings,cpu:cpu.checked})
  info('逐段追踪中…')
 }
 function change(){
  request++
  data=undefined
  image.setAttribute('aria-busy','true')
  geometry();point();dispatch()
 }
 const reset=(key:'yaw'|'tilt',value:number)=>{
  e[key]=value
  const input=q<HTMLInputElement>('#bt-'+key)
  input.value=String(value)
  input.style.setProperty('--pct',(value+72)/1.44+'%')
  q('output[for="bt-'+key+'"]').textContent=deg(value)
 }
 for(const name of ['yaw','tilt'] as const){
  reset(name,e[name])
  const input=q<HTMLInputElement>('#bt-'+name)
  input.oninput=()=>{reset(name,Number(input.value));change()}
 }
 side.onchange=()=>{e.side=Number(side.value) as Entrance['side'];change()}
 q('#bt-fit').onclick=()=>{reset('yaw',0);reset('tilt',0);change()}
 cpu.onchange=change
 for(const button of host.querySelectorAll<HTMLButtonElement>('[data-mode]'))button.onclick=()=>{
  show=Number(button.dataset.mode)
  host.querySelectorAll('[data-mode]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)))
  paint()
 }
 canvas.onpointerdown=ev=>{canvas.setPointerCapture(ev.pointerId);pick(ev)}
 canvas.onpointermove=ev=>{if(canvas.hasPointerCapture(ev.pointerId))pick(ev)}
 function pick(ev:PointerEvent){
  const b=canvas.getBoundingClientRect()
  e.u=clamp((ev.clientX-b.left)/b.width,.0001,.9999)
  e.v=clamp(1-(ev.clientY-b.top)/b.height,.0001,.9999)
  point()
 }
 canvas.onkeydown=ev=>{
  if(!ev.key.startsWith('Arrow')||!settings)return
  ev.preventDefault();ev.stopPropagation()
  const k=ev.shiftKey?10:1
  e.u=clamp(e.u+k*(Number(ev.key==='ArrowRight')-Number(ev.key==='ArrowLeft'))/settings.width,.0001,.9999)
  e.v=clamp(e.v+k*(Number(ev.key==='ArrowUp')-Number(ev.key==='ArrowDown'))/settings.height,.0001,.9999)
  point()
 }
 function showReport(a:Audit){
  const {summary:v,gpu:g}=a
  const more=a.extended
  const timing=g.ms!==undefined?'核心 '+g.ms.toFixed(3)+' ms':'无时间戳'
  report.hidden=false
  report.innerHTML='<div class="bt-numbers">'+stat('同一路径',v.comparable+' / '+v.total)+stat('水内路程 P95',mm(v.water.p95)+' mm')+
   stat('最大差',mm(v.water.max)+' mm')+stat('超差或异常',v.over+' 条')+'</div>'+
   '<div>双精度运算 '+a.cpuMs.toFixed(2)+' ms　/　WebGPU '+timing+'　/　含上传与回读 '+g.elapsed.toFixed(2)+' ms　/　初始化 '+g.setup.toFixed(1)+' ms</div>'+
   '<div>从五面发射，最多 '+beamLimit+' 段。差值上限 '+mm(v.tolerance)+' mm。路径变化 '+v.changed+' 条，两端截断 '+v.truncated.join(' / ')+' 条，介质异常 '+v.mismatch.join(' / ')+' 条。</div>'+
   (more?'<div>截断光线已单独复算至 '+more.limit+' 段，'+more.summary.comparable+' / '+more.ids.length+' 条完整同路，'+
    '超差或异常 '+more.summary.over+' 条。'+(more.ids.length===1?'双端段数 '+more.a[0].count+' / '+more.b[0].count+'。':'')+'</div>':'')+
   '<button id="bt-audit-save">'+icon('Download',14)+'逐条校验数据</button>'
  q('#bt-audit-save').onclick=()=>save('-beams.json',JSON.stringify({recipe,model:source.id,optics,stats:layout.stats,...a,rays:Array.from(a.rays)}))
  report.scrollIntoView({block:'nearest'})
 }
 auditButton.onclick=()=>{
  if(!gpu)return
  if(audit){
   report.hidden=!report.hidden
   auditButton.textContent=report.hidden?'查看对照':'收起对照'
   return
  }
  auditButton.disabled=true;auditButton.textContent='对照中…'
  post({op:'audit'})
 }
 q('#bt-file').onclick=()=>save('-ray.json',JSON.stringify({recipe,model:source.id,wall,optics,incidence:e,displacement:parallax(selected,s,e.side),ray:entranceRay(s,e),path:selected},null,2))
 function fallback(reason:string){
  gpu=false;fail=reason
  cpu.checked=true;cpu.disabled=true;auditButton.disabled=true
  auditButton.textContent='显卡不可用'
  report.hidden=false;report.textContent=reason
 }
 web.onmessage=({data:a}:MessageEvent<OptResponse>)=>{
  if(!host.isConnected)return
  if(a.op==='ready'){
   ready=true;gpu=a.gpu
   if(!gpu)fallback(a.message)
   else auditButton.disabled=false
   dispatch()
  }else if(a.op==='map'){
   busy=false
   if(a.id!==request){dispatch();return}
   data=a.map
   image.removeAttribute('aria-busy')
   paint()
   info((a.gpu?'WebGPU · FP32':'CPU · FP64')+'　'+settings.width+' × '+settings.height+'　'+a.elapsed.toFixed(1)+' ms')
  }else if(a.op==='audit'){
   audit=a.value
   auditButton.textContent='收起对照';auditButton.disabled=false
   showReport(audit)
  }else{
   if(a.source==='map')busy=false
   const retry=gpu&&a.source==='map'
   fallback(a.message)
   if(retry)change()
   else info('计算未完成')
  }
 }
 web.onerror=err=>{info('计算线程异常');fallback(err.message)}
 const observer=new ResizeObserver(geometry)
 observer.observe(image)
 change()
 post({op:'init',scene:layout,volume:s})
 return ()=>{web.terminate();observer.disconnect()}
}
