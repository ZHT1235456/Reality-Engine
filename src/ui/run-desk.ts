import './run-desk.css'
import {FrameRun,frameCSV,type Sections} from '../diagnostics/frames.ts'
import {checkImages} from '../view/image-audit.ts'
import {gpuIdentity,resourceAudit} from '../view/resources-audit.ts'
import type {Viewport} from '../view/viewport.ts'
import {displaySizes,type DisplaySize} from '../view/resolution.ts'
import type {Recipe} from '../experiments/lab.ts'
import {btn,icon,el} from './layout.ts'
import {mountReport,type RunConfig,type RunRecord} from './run-report.ts'
import {desktop} from './desktop.ts'
import {downloadFile} from './files.ts'

type Hooks={
 running:()=>boolean
 ready:()=>string
 archive:()=>Recipe
 speed:()=>number
 pause:()=>void
 play:()=>void
 notify:(s:string,ms?:number)=>void
}
type Job={run:FrameRun;config:RunConfig;reason?:RunRecord['reason'];stopTime?:number}
export class RunDesk{
 private v:Viewport
 private h:Hooks
 private panel:HTMLDialogElement
 private report?:RunRecord
 private job?:Job
 private seconds=4
 private refreshTime=0
 private blocked=''
 private checkReady(force=false){
  const reason=this.h.ready()
  if(!force&&reason===this.blocked)return
  this.blocked=reason
  el<HTMLButtonElement>('frStart').disabled=!!reason
  el('frNote').textContent=reason||'另预热 0.5 秒。保持窗口在前台，按空格可提前结束。'
 }
 constructor(v:Viewport,h:Hooks){
  this.v=v;this.h=h
  const panel=this.panel=document.createElement('dialog')
  panel.id='frPanel';panel.setAttribute('aria-label','性能测量')
  panel.innerHTML=`<div class="dialogHeader"><h2>${icon('Activity',21)}性能测量</h2>${btn('frClose','X','关闭性能测量')}</div>
  <div class="scroll" id="frResults"></div>
  <div class="fr-choices">
   <label id="frGroupRow"><input type="checkbox" id="frGroup">实例绘制</label>
   <label id="frJointRow" title="保留每个零件的空间变换与边界，合并相同材质的绘制指令"><input type="checkbox" id="frJoint">跨零件合批</label>
   <label id="frSeaRow" title="加速波面显示网格的傅里叶重建与入射波叠加"><input type="checkbox" id="frSea">波面 SIMD</label>
   ${btn('frCheck','ScanEye','对照当前帧的逐件与实例绘制','核对当前帧')}
   <output id="frCheckInfo" hidden></output>
  </div>
  <div class="fr-settings">
   <span id="frScene"></span>
   <label title="画布按比例适配所选范围。只改变实时画面，物理步长与传感器保持不变。"><select id="frCanvas" aria-label="渲染分辨率">${Object.entries(displaySizes).map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')}</select>${icon('ChevronDown',14)}</label>
   <label><select id="frLength" aria-label="测量时长">${[1,2,4,8,15].map(i=>'<option value="'+i+'">'+i+' 秒</option>').join('')}</select>${icon('ChevronDown',14)}</label>
   ${btn('frStart','Play','开始性能测量','开始测量','accent')}
  </div>
  <p id="frNote" role="status"></p>`
  document.body.append(panel)
  el('frClose').onclick=()=>panel.close()
  el('frStart').onclick=()=>this.start()
  el('frCheck').onclick=()=>{
   const o=el('frCheckInfo')
   o.hidden=false
   try{
    const {tick,direct:d,grouped:g,diff:x,repeat}=checkImages(v)
    o.textContent='STEP '+tick+' · 调用 '+d.calls+' → '+g.calls+' · 三角形 '+d.triangles+' → '+g.triangles+
     ' · RGB 均差 '+x.mae.toFixed(5)+' · RMSE '+x.rmse.toFixed(4)+' · 最大 '+x.max+
     (x.at?' ('+x.at.join(',')+')':'')+' · 偏差 > 8 的像素 '+x.above+' / '+x.pixels+' · 逐件复测最大 '+repeat.max
   }catch(e){o.textContent=String(e)}
  }
  el<HTMLInputElement>('frGroup').onchange=e=>{
   v.useInstances=(e.target as HTMLInputElement).checked
   el<HTMLInputElement>('frJoint').disabled=!v.useInstances
  }
  el<HTMLInputElement>('frJoint').onchange=e=>{
   if(v.instances)v.instances.multi=(e.target as HTMLInputElement).checked
   el('frCheckInfo').hidden=true
  }
  el<HTMLInputElement>('frSea').onchange=e=>{
   if(v.ocean)v.ocean.grid.native=(e.target as HTMLInputElement).checked
  }
  el<HTMLSelectElement>('frLength').onchange=e=>this.seconds=Number((e.target as HTMLSelectElement).value)
  el<HTMLSelectElement>('frCanvas').onchange=e=>{
   v.displaySize=(e.target as HTMLSelectElement).value as DisplaySize
   v.resize()
   this.canvasInfo()
   el('frCheckInfo').hidden=true
  }
  el('frMenu').onclick=el('runDialog').onclick=()=>{
   if(this.job){this.h.pause();return}
   if(this.h.running())this.h.pause()
   this.show()
  }
  v.film.meter.onGPU=sample=>this.job?.run.gpu(sample)
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&this.job)this.cancel('窗口转入后台')})
  window.addEventListener('resize',()=>{if(this.job)this.cancel('窗口尺寸改变')})
  v.renderer.domElement.addEventListener('webglcontextlost',()=>this.cancel('图形上下文中断'))
 }
 private canvasInfo(){
  const v=this.v,c=v.renderer.domElement
  el('frScene').textContent=v.lab.def.name+' · '+c.width+' × '+c.height
  el<HTMLSelectElement>('frCanvas').value=v.displaySize
 }
 private show(){
  const ui=this.panel,result=this.report
  const note=el('frNote')
  el<HTMLSelectElement>('frLength').value=String(this.seconds)
  this.canvasInfo()
  const enabled=this.v.instances?.active.length&&this.v.canExpose&&!this.v.explode&&!this.v.cut&&!this.v.section
  el('frGroupRow').hidden=el('frCheck').hidden=!enabled
  el('frCheckInfo').hidden=true
  el<HTMLInputElement>('frGroup').checked=this.v.useInstances
  el('frJointRow').hidden=!enabled||!this.v.instances?.available
  el<HTMLInputElement>('frJoint').checked=!!this.v.instances?.multi
  el<HTMLInputElement>('frJoint').disabled=!this.v.useInstances
  el('frSeaRow').hidden=!this.v.ocean?.grid.swell
  el<HTMLInputElement>('frSea').checked=!!this.v.ocean?.grid.native
  this.checkReady(true)
  const host=el('frResults')
  mountReport(host,result)
  host.scrollTop=0
  if(result){
   const name='Reality-'+result.config.scene+'-'+result.score.endTick+'-profile.'
   const inform=(txt:string)=>{note.textContent=txt}
   el('frCSV').onclick=()=>void downloadFile(name+'csv',frameCSV(result.rows),inform)
   el('frJSON').onclick=()=>void downloadFile(name+'json',JSON.stringify(result,null,2)+'\n',inform)
  }
  if(!document.querySelector('dialog[open]'))ui.showModal()
 }
 private start(){
  const warn=this.h.ready()
  if(warn){el('frNote').textContent=warn;return}
  const v=this.v,h=this.h,r=h.archive(),m=v.film.meter
  const config:RunConfig={
   name:v.lab.def.name,scene:r.scene,hz:r.hz,start:r.tick,view:v.mode,time:new Date().toISOString(),
   speed:h.speed(),params:r.values,actions:r.actions,device:gpuIdentity(v),durationMs:this.seconds*1000,
   scope:el('workspace').dataset.space??'',tracking:v.follow,trace:v.traces,grid:v.grid,displaySize:v.displaySize,
   theme:document.documentElement.dataset.theme,desktop,bundle:import.meta.env.PROD?'release':'development',
   multiDraw:!!v.instances?.multi&&v.useInstances,waveGrid:v.ocean?.grid.swell&&v.ocean.grid.native?'SIMD':v.ocean?'TS':undefined,
   compute:v.lab.rig.compute??'CPU',instances:!el('frGroupRow').hidden&&v.useInstances,annotations:v.annotations,eye:v.camera.position.toArray(),look:v.controls.target.toArray(),imported:!!r.project
  }
  this.panel.close()
  const now=performance.now()
  this.job={config,run:new FrameRun(r.hz,now,++m.generation,config.durationMs)}
  this.refreshTime=0
  this.status('预热中')
  h.play()
 }
 private status(text?:string){
  const key=el('runDialog')
  key.classList.toggle('recording',!!text)
  const title=text?'提前结束性能测量':'性能测量'
  key.title=title
  key.setAttribute('aria-label',title)
  el('frTag').textContent=text??''
  el('frTag').hidden=!text
 }
 private release(){
  this.job=undefined
  this.status()
 }
 cancel(reason:string){
  if(!this.job)return
  this.release();this.h.pause();this.h.notify('测量已取消 · '+reason)
 }
 work(steps:number,ms:number){if(!this.job?.reason)this.job?.run.work(steps,ms)}
 private finish(j:Job){
  this.release()
  if(!j.run.rows.length||!j.run.rows.some(r=>r.steps)){
   this.h.notify('区间太短。请重置或降低播放速度后再测量。',5500)
   return
  }
  this.report={version:1,score:j.run.score,rows:j.run.rows,config:j.config,memory:resourceAudit(this.v),
   warmupMs:j.run.warmup!,reason:j.reason!}
  this.show()
 }
 sections?:Sections
 due(start:number){return this.job&&!this.job.reason?this.job.run.due(start):false}
 measure(start:number){
  this.sections=this.job&&!this.job.reason?{poseMs:0,gaugesMs:0,timelineMs:0,infoMs:0,plotMs:0,labelsMs:0}:undefined
  return this.sections?this.job!.run.due(start):false
 }
 frame(start:number,drawStart:number,end:number,drawn:boolean,finished:boolean,waiting:boolean){
  const j=this.job
  if(!j){if(this.panel.open&&this.blocked)this.checkReady();return}
  try{
   const {run:r,config:c}=j
   const v=this.v,f=v.film
   if(!j.reason){
    if(f.size.x!==c.device.width||f.size.y!==c.device.height||c.speed!==this.h.speed()||c.view!==v.mode||
     c.scope!==el('workspace').dataset.space||c.theme!==document.documentElement.dataset.theme){
     this.cancel('绘制或播放设置改变');return
    }
    if(drawn&&v.lastFrame&&!(waiting&&r.due(start))){
     r.draw({id:f.frameId,tick:v.lastFrame.tick,at:start,mainMs:end-start,renderMs:end-drawStart,sections:this.sections,calls:f.calls,triangles:f.triangles})
    }
    if(!waiting&&(!this.h.running()||r.complete)){
     j.reason=r.complete?'complete':finished?'finished':'stopped';j.stopTime=end
     c.actions=this.h.archive().actions
     this.h.pause()
     this.status('读取 GPU')
    }else if(end-this.refreshTime>150){
     this.status(r.warmup===null?'预热中':'测量 '+(r.measured/1000).toFixed(1)+' / '+this.seconds+' s')
     this.refreshTime=end
    }
   }
   if(j.reason&&(!f.meter.available||!r.pending||end-j.stopTime!>650))this.finish(j)
  }catch(e){
   this.release();this.h.pause();this.h.notify('测量失败 · '+(e instanceof Error?e.message:String(e)),6400)
  }
 }
}
