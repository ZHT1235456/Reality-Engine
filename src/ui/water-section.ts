import './water-section.css'
import type {SectionRequest,SectionResult} from '../experiments/cross-section.ts'
import type {Recipe} from '../experiments/lab.ts'
import {sectionOfWater,probeColumn,sectionCsv,type Section,type WaterMethod,type WaterSnapshot} from '../geometry/water-section.ts'
import {sectionPlot,discrepancy,curveColor,curveName} from './section-plot.ts'
import {icon} from './layout.ts'

export function showSection(host:HTMLElement,r:SectionRequest,save:(ext:string,text:string)=>void){
 const {recipe,display}=r
 const [L,,D]=display.size,time=recipe.tick/recipe.hz
 const side=recipe.scene==='gate'||recipe.scene==='capwave',micro=!!display.capillary
 const mean=micro?recipe.values.height/1000:undefined
 host.className=display.capillary?.column?'ws wsColumn':'ws'
 host.innerHTML=`<div class="wsBar"><span>${time.toFixed(4)} s</span><span>STEP ${String(recipe.tick).padStart(6,'0')}</span>
  <span class="wsTitle">XY　/　从前壁观察</span>
  <div role="group" aria-label="剖面高度范围"><button id="wsAll" aria-pressed="true">全槽</button><button id="wsZoom" aria-pressed="false">${micro?'液面附近':'近底 120 mm'}</button></div></div>
  <div class="wsGrid">
   <div class="wsPlot">
    <canvas id="wsCanvas" role="img" aria-label="自由液面剖面、气隙和各模型底板接触线"></canvas>
    <div class="wsControls">
     <label for="wsCursor">距左壁</label><input type="range" min="0" step="0.1" id="wsCursor"><output for="wsCursor"></output>
     <label for="wsDepth">距后壁</label><input type="range" min="0" step="0.1" id="wsDepth"><output for="wsDepth"></output>
    </div>
   </div>
   <div class="wsMetrics" id="wsRows"></div>
  </div>
  <div class="wsNote"><span role="status">正在提取当前帧…</span> ${display.capillary?.column?'横虚线代表平均液面。数值沿前后方向一致。':micro?'横虚线是平均液面，独立端壁工况的前后壁为 90°。点击曲线读取相对平均面高差。':'图下色条表示剖面与底板接触的区间。气隙量到底层水的下缘，水厚为各层合计。剖面只用于对照，不反推实测润湿情况。'}</div>
  <div class="wsFoot">
   <button id="wsFind" disabled>${icon('Crosshair',15)}定位贴底差异</button>
   <button id="wsJson" disabled>${icon('FileBox',15)}剖面与工况</button>
   <button id="wsCsv" disabled>${icon('Download',15)}导出 CSV</button>
  </div>`
 const get=<T extends HTMLElement=HTMLElement>(id:string)=>host.querySelector<T>('#ws'+id)!
 const canvas=get<HTMLCanvasElement>('Canvas')
 const x=get<HTMLInputElement>('Cursor'),z=get<HTMLInputElement>('Depth')
 const zoom=get('Zoom'),full=get('All')
 const status=host.querySelector<HTMLElement>('[role=status]')!
 const csv=get<HTMLButtonElement>('Csv'),json=get<HTMLButtonElement>('Json'),find=get<HTMLButtonElement>('Find')
 const mm=(v:number)=>Number((v*1000).toFixed(micro?2:1)).toString()
 if(micro){x.step=z.step='0.01';get('Find').hidden=true}
 x.max=mm(L);x.value=mm(L*.5);z.max=mm(D);z.value=mm(D*.5);z.disabled=side
 const sources:WaterSnapshot[]=[],enabled=new Set<WaterMethod>()
 let sections:Section[]=[],near=false,other:Recipe|undefined,choose:((x:number)=>number)|undefined
 let loading=true,picked=false
 const cursor=()=>Math.min(L,Number(x.value)/1000)
 const target=()=>Math.min(D,Number(z.value)/1000)
 const info=(s:Section)=>{
  const v=probeColumn(s,cursor())
  if(mean!==undefined){
   const level=(at:number)=>{const p=probeColumn(s,at);return p.crest!==null&&p.closed?((p.crest-mean)*1e3).toFixed(3):'—'}
   const d=level(cursor())
   return `<div class="wsRise"><span>测点相对平均面</span><strong>${Number(d)>0?'+':''}${d} <small>mm</small></strong></div>
    <div class="wsWall"><span>左壁</span><b>${level(0)} mm</b><span>右壁</span><b>${level(L)} mm</b>
    <span>平均液深</span><b>${(1000*mean).toFixed(2)} mm</b><span>水量</span><b>${(s.volume*1e6).toFixed(4)} mL</b>
    <span>剖面面积</span><b>${(1e6*s.area).toFixed(3)} mm²</b></div>`
  }
  const msg=!v.closed?'轮廓未闭合':v.gap===null?'本列无水':v.gap===0?'贴底':'离底'
  const disp=(a:number|null)=>a===null||!v.closed?'—':(1000*a).toFixed(2)
  return `<div class="wsStatus">${msg} <span>${v.closed?v.layers.length:'—'} 层</span></div>
   <div class="wsMeasures"><label>气隙 <b>${disp(v.gap)}</b> mm</label><label>水厚 <b>${disp(v.depth)}</b> mm</label></div>
   <div class="wsArea"><span>剖面贴底 ${(100*s.wetLength/L).toFixed(1)}%</span><span>全底 ${(100*s.floor/(L*D)).toFixed(1)}%</span></div>`
 }
 const draw=()=>{
  for(const e of [x,z]){
   e.style.setProperty('--pct',100*Number(e.value)/Number(e.max)+'%')
   host.querySelector<HTMLOutputElement>('output[for="'+e.id+'"]')!.value=Number(e.value).toFixed(micro?2:1)+' mm'
  }
  for(const s of sections){
   const el=get('Row'+s.id)
   el.querySelector('button')!.setAttribute('aria-pressed',String(enabled.has(s.id)))
   el.querySelector('section')!.innerHTML=info(s)
  }
  choose=sectionPlot(canvas,sections,enabled,cursor(),near,mean)
 }
 const difference=()=>discrepancy(sections.filter(s=>enabled.has(s.id)))
 const locate=()=>{
  const center=difference()
  if(center!==undefined)x.value=mm(center)
  draw()
 }
 const change=()=>{
  sections=sources.map(a=>sectionOfWater(a,target()))
  find.disabled=difference()===undefined
  draw()
 }
 const receive=(v:SectionResult)=>{
  if(v.kind==='mesh'){
   for(const item of v.data){
    sources.push(item)
    const s=sectionOfWater(item,target())
    enabled.add(item.id)
    const el=document.createElement('article')
    el.id='wsRow'+item.id
    el.style.setProperty('--curve',curveColor(item.id))
    el.innerHTML='<button type="button" title="切换此曲线"><i></i>'+curveName(s)+icon('Eye',15)+'</button><section></section>'
    el.querySelector('button')!.onclick=()=>{
     if(enabled.has(item.id)){
      if(enabled.size===1)return
      enabled.delete(item.id)
     }else enabled.add(item.id)
     find.disabled=difference()===undefined
     draw()
    }
    get('Rows').append(el)
   }
   other=v.peer
   change()
   if(!picked)locate()
  }else if(v.kind==='progress'){
   status.textContent='正在另算'+v.label+'对照，已推进 '+v.tick+' / '+v.max+' 步。'
  }else{
   status.textContent=v.kind==='error'?'对照中断，'+v.message+'。':v.note
   loading=false
   json.disabled=csv.disabled=!sections.length
   worker.terminate()
  }
 }
 full.onclick=zoom.onclick=e=>{
  near=e.currentTarget===zoom
  full.setAttribute('aria-pressed',String(!near))
  zoom.setAttribute('aria-pressed',String(near))
  draw()
 }
 x.oninput=()=>{picked=true;draw()}
 z.oninput=()=>{picked=true;change()}
 find.onclick=()=>{picked=true;locate()}
 canvas.onpointerdown=e=>{
  if(e.button!==0||!choose)return
  canvas.setPointerCapture(e.pointerId)
  picked=true;x.value=mm(choose(e.clientX));draw()
 }
 canvas.onpointermove=e=>{
  if(!canvas.hasPointerCapture(e.pointerId)||!choose)return
  x.value=mm(choose(e.clientX));draw()
 }
 csv.title=micro?'按 0.1 mm 和当前测点导出水层':'按 1 mm 间距和当前测点导出全部曲线的所有水层'
 csv.onclick=()=>save('csv',sectionCsv(sections,time,cursor(),micro?.0001:.001))
 json.onclick=()=>save('json',JSON.stringify({version:1,units:'SI',coordinates:'x from left, y from floor, z from back',time,
  cursor:cursor(),recipe,peer:other,sections,visible:Array.from(enabled),note:status.textContent}))
 const observer=new ResizeObserver(draw)
 observer.observe(canvas)
 const worker=new Worker(new URL('../experiments/section-worker.ts',import.meta.url),{type:'module'})
 worker.onmessage=(e:MessageEvent<SectionResult>)=>receive(e.data)
 worker.onerror=e=>receive({kind:'error',message:e.message})
 worker.postMessage(r)
 return ()=>{if(loading)worker.terminate();observer.disconnect()}
}
