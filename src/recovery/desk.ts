import '@fontsource-variable/manrope'
import '@fontsource-variable/unbounded'
import '@fontsource/ibm-plex-mono/latin-400.css'
import './desk.css'
import './compare.css'
import {comparison,type Trial} from './compare.ts'
import {btn,el,icon} from '../ui/layout.ts'
import {attachDesktop} from '../ui/desktop.ts'
import {downloadFile} from '../ui/files.ts'
import {restoreTheme} from '../ui/themes.ts'
import {Viewport} from '../view/viewport.ts'
import {StationView} from './station-view.ts'
import {makeField} from './field.ts'
import {Tape,type Request,type Response} from './stream.ts'
import {parseRecovery,recoveryCSV} from './archive.ts'
import {Graph} from './graph.ts'
import type {RecoveryFile,StationFrame} from './run.ts'
import {incident as makeIncident,situations,site,codes,names,unitKeys,stations,clockText,hz,type Incident,type Unit,type Command} from './spec.ts'
import {layout,phaseTitle,phaseIndex,activity,describe,focusOn,badge,roleDetail,ended,lit} from './presentation.ts'
import {settings,instructions,modal,journal,evidence,nameOf} from './dialogs.ts'

document.title='南湾泵站抢排 · Reality Engine'
restoreTheme()
el('app').innerHTML=layout()
let toastId=0
function notify(text:string,duration=3400){
 const toast=el('toast');toast.textContent=text;toast.hidden=false
 window.clearTimeout(toastId)
 toastId=window.setTimeout(()=>toast.hidden=true,duration)
}
attachDesktop(notify)
type Scene='station'|Unit
let selected:Scene|'auto'='auto',visible:Scene='station',loaded:Unit|undefined,field:Viewport|undefined
let selectedView=0,renew=true,dirty=true
const view=new StationView(el('plant'))
view.pin(el('pinFore'),[-1.81,1.42,.65]);view.pin(el('pinWell'),[3.45,3.97,-.96])
let tape=new Tape(),index=0,playing=false,following=true,pending=false,loading=0,advance=0,clock=performance.now(),counter=0,rtf=0,elapsed=0
let worker:Worker,problem='',incident:Incident=makeIncident(situations[7].p)
const recent:Trial[]=[]
let single=false,command:Command|undefined,continueOnAct=false
const graph=new Graph(n=>seek(n)),dialog=el<HTMLDialogElement>('modal'),scrub=el<HTMLInputElement>('time')
const on=(id:string,fn:()=>void)=>el(id).onclick=fn
const text=(id:string,v:string)=>{const a=el(id);if(a.textContent!==v)a.textContent=v}
const disabled=(id:string,value:boolean)=>{el<HTMLButtonElement>(id).disabled=value}
const val=(n:number,d=1)=>n.toFixed(d)
const each=(s:StationFrame)=>unitKeys.some(k=>lit(s,k))
const stamp=()=>clockText(index/hz,true)
const speed=el<HTMLSelectElement>('speed')
const saveKey='recovery.manual.1',autoKey='recovery.resume.1'
const fresh=(p:Incident):RecoveryFile=>({type:'lift-station',version:1,spec:p,tick:0,events:[]})
function preserve(auto=true){
 if(!tape.file||problem||loading||auto&&tape.end<=0)return
 try{
  const data=auto?tape.file:tape.snapshot(index)
  localStorage.setItem(auto?autoKey:saveKey,JSON.stringify(data))
  if(!auto)notify('已保存至本机 · '+stamp())
 }catch{if(!auto)notify('无法写入本机存储，请导出进度文件')}
}
function send(m:Request){pending=true;worker.postMessage(m)}
function pause(){playing=false;advance=0;counter=0;elapsed=0;dirty=true}
function fault(t:string){pending=false;loading=0;pause();problem=t;notify(t,8000)}
function open(data:RecoveryFile){
 pause();worker?.terminate();continueOnAct=false;marks=''
 tape=new Tape();index=0;advance=0;loading=data.tick;problem='';single=false;command=undefined
 selected='auto';following=true;loaded=undefined;renew=true;incident=data.spec;rtf=0
 text('scenario',nameOf(incident))
 el('app').classList.add('starting')
 el('time').setAttribute('disabled','')
 graph.rows=tape.rows
 worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'})
 worker.onmessage=({data:m}:MessageEvent<Response>)=>{
  const restoring=loading,prior=tape.live
  pending=false
  try{tape.receive(m)}catch(e){return fault(String(e))}
  if(m.error){
   el('app').classList.remove('starting')
   if(!restoring&&m.rejected){pause();notify(m.error);continueOnAct=false;return}
   return fault('任务计算已暂停 · '+m.error)
  }
  if(!tape.file)return
  el('app').classList.remove('starting');el('time').removeAttribute('disabled')
  if(following||loading)index=tape.end
  loading=m.target
  dirty=true
  const s=tape.live
  if(loading){send({kind:'advance',steps:200});return}
  if(restoring){pause();selected='auto';renew=true;notify('已由初始条件和干预记录复算至 '+stamp())}
  if(playing&&prior){
   const n=s.tick-prior.tick
   counter+=n
   advance=Math.max(0,advance-n)
   if(!each(prior)&&each(s))advance=0
  }
  if(s.awaiting&&!prior?.awaiting||s.repair?.stage==='choose'&&prior?.repair?.stage!=='choose'||ended(s)){
   el('app').classList.remove('wide')
   document.querySelector('aside')!.scrollTop=0
   el('expand').innerHTML=icon('Maximize2');el('expand').title='展开三维视图'
  }
  if(s.awaiting&&!prior?.awaiting){pause();notify('尾水测量完成，请选择接驳点。可继续推进或回看。')}
  if(s.repair?.stage==='choose'&&prior?.repair?.stage!=='choose'&&!ended(s)){
   pause();notify('清污中断，已暂停。可选择均压后抢修，或维持当前负载反转。',5000)
  }
  if(ended(s)){
   pause();command=undefined;continueOnAct=false;preserve()
   if(!prior||!ended(prior)){
    const trial=tape.trial()
    if(JSON.stringify(recent.at(-1)?.file)!==JSON.stringify(trial.file)){
     recent.push(trial)
     if(recent.length>2)recent.shift()
    }
   }
  }
  if(!playing||m.events.length)preserve()
  if(command){const id=command;command=undefined;act(id)}
  else if(continueOnAct&&!ended(s)&&!playing&&!dialog.open){continueOnAct=false;start()}
 }
 worker.onerror=e=>fault('求解线程异常 · '+e.message)
 send({kind:'init',archive:data})
}
function seek(n:number){
 if(loading||!tape.file)return
 pause();single=false
 index=Math.max(0,Math.min(tape.end,n));following=index===tape.end
 dirty=true
}
function start(){
 if(playing){pause();return}
 if(!tape.file||loading||problem)return
 if(ended(tape.live)&&index===tape.end){index=0;following=false}
 if(tape.rows[index].awaiting&&index===tape.end)notify('未派车，仿真继续推进，水位会随来水上升。')
 if(tape.rows[index].repair?.stage==='choose'&&index===tape.end)notify('正等待抢修决策。供电和水量平衡继续计算。')
 advance=0;elapsed=0;counter=0;clock=performance.now();playing=true;dirty=true
}
function step(){
 if(loading||!tape.file||problem)return
 pause()
 if(index<tape.end){seek(index+1);return}
 if(!ended(tape.live))single=true
}
function act(id:Command){
 if(loading||!tape.file||problem||index!==tape.end||ended(tape.live))return
 const resume=id!=='abort'&&(playing||continueOnAct||id==='east'||id==='west'||id==='unload'||id==='pull')
 pause();single=false;continueOnAct=resume
 if(pending){command=id;return}
 send({kind:'act',id})
}
function angle(){
 const options=visible==='station'?[['home','总览'],['pump','泵组'],['screen','格栅'],['top','俯视']]:[['chase','跟随'],['escort','侧视'],['pilot','第一视角'],['wide','全景']]
 const [mode,title]=options[selectedView%options.length]
 if(visible==='station')view.orient(mode)
 else field!.orient(mode)
 el('angle').innerHTML=icon('Camera',16)+title
}
function display(s:StationFrame){
 let scene:Scene=selected==='auto'?focusOn(s):selected
 if(scene!=='station'&&!s.units[scene])scene='station'
 const change=visible!==scene||renew
 visible=scene;renew=false
 el('field').hidden=scene==='station';el('plant').hidden=scene!=='station'
 el('stage').classList.toggle('outside',scene!=='station')
 const active=el('hud')
 active.hidden=scene==='station'
 if(scene==='station'){
  if(change)view.resize()
  active.hidden=!s.tick
  const excess=Math.max(0,s.fore-site.safe)*site.fore+Math.max(0,s.well-site.safe)*site.wet
  const q=(s.mains+s.auxiliary-s.inlet)*1000
  const a=s.repair
  if(a&&(a.stage==='choose'||a.stage==='extract'||a.stage==='equalize')){
   text('hud','链条 '+val(1000*a.travel)+' mm　·　牵引 '+val(a.force,0)+' N　·　电机 '+val(a.heat)+' °C')
  }else{
   const balance=Math.abs(q)<.05?'进出平衡':(q>0?'净排水 ':'净积水 ')+val(Math.abs(q))+' L/s'
   text('hud',(excess>0?'超线水量 '+val(excess,2)+' m³':'两池已降至安全线')+'　·　'+balance+'　·　累计外排 '+val(s.dcVolume+s.acVolume,2)+' m³')
  }
  view.update(s)
  text('pinFore','前池　'+val(s.fore,3)+' m');text('pinWell','泵井　'+val(s.well,3)+' m')
  text('heading','南湾泵站抢排');text('goal','恢复固定泵独立排涝，安全撤回全部设备')
 }else{
  const u=s.units[scene]!,sample=tape.at(s.tick,scene)
  if(!sample)return
  if(!field){
   field=new Viewport(el('field'),el<HTMLCanvasElement>('axes'))
   field.follow=true;field.traces=false;field.annotations=false
  }
  if(loaded!==scene){
   loaded=scene
   field.load(makeField(incident,u));field.follow=true
  }
  if(change)field.resize()
  field.update(sample.f,sample.frames,sample.index)
  text('heading',names[scene]+'　'+codes[scene])
  text('goal',u.stop>=0?'已安全归位 · 留存 '+clockText(u.stop/hz,true)+' 的末帧':u.locked?'工位支承 · 已驻留 '+val(u.rest)+' s':u.current+'　'+u.next)
  text('hud',roleDetail(s,scene,sample.f))
 }
 if(change){selectedView=0;angle()}
 for(const a of el('feeds').querySelectorAll<HTMLButtonElement>('button')){
  a.setAttribute('aria-pressed',String(a.dataset.view===selected))
  a.classList.toggle('watching',a.dataset.view===visible)
 }
 text('autoText',selected==='auto'?(visible==='station'?'泵站剖面':codes[visible]):'按任务切换')
 text('plantState',badge(s))
 for(const k of unitKeys){
  const [note,tone]=activity(s,k)
  text('status-'+k,note);el('cam-'+k).dataset.status=tone
  disabled('cam-'+k,!s.units[k])
 }
}
function switchTo(k:Scene|'auto'){
 if(!tape.file||k!=='auto'&&k!=='station'&&!tape.rows[index].units[k])return
 selected=k;renew=dirty=true
}
for(const item of el('feeds').querySelectorAll<HTMLButtonElement>('button'))item.onclick=()=>switchTo(item.dataset.view as Scene|'auto')
on('angle',()=>{selectedView++;angle()})
on('orient',()=>{selectedView=0;angle()})
on('expand',()=>{
 const full=el('app').classList.toggle('wide')
 el('expand').innerHTML=icon(full?'Minimize2':'Maximize2')
 el('expand').title=full?'收起视图':'展开三维视图'
})

let marks='',button=''
function readouts(){
 if(!tape.rows.length)return
 const s=tape.rows[index],history=index<tape.end,offline=!!problem||!!loading
 const done=ended(s),run=playing&&!done,valid=!offline&&!done&&!history
 display(s)
 text('phase',phaseTitle(s))
 el('phase').dataset.severity=s.phase
 text('reason',describe(s))
 text('sys',offline?'任务复算':history?'历史回看':done?'任务结果':'任务进度')
 const current=phaseIndex(s.phase)>=0?phaseIndex(s.phase):s.solo?3:s.bus?2:s.units.ugv?1:0
 for(let i=0;i<4;i++)el('stage-'+i).className=current===i&&s.phase!=='success'?'now':i<=current?'past':''
 el('choose').hidden=!s.awaiting
 const j=s.repair?.stage,fix=j==='extract'||j==='equalize'||j==='choose'
 el('repair').hidden=j!=='choose'||done
 disabled('unload',!valid);disabled('pull',!valid)
 el('refit').hidden=!done||!tape.intervention()
 if(s.awaiting&&s.route){
  for(const [id,r] of [['east',s.route.east],['west',s.route.west]] as const){
   text(id,(id==='east'?'东井':'西井')+' · '+val(r.needWh,0)+' Wh')
   el(id).classList.toggle('preferred',s.route.branch===r.branch)
   disabled(id,!valid)
  }
 }
 text('r0',val(s.inlet*1e3)+' / '+val((s.auxiliary+s.mains)*1e3)+' L/s')
 text('r1',s.hotId?stations[s.hotId]+' 路'+(s.isolated?'已隔离':'待隔离')+' · '+val(s.hot)+' °C':'待热测定位')
 text('r2',(s.unplugged?'已断开':s.bus?val(s.power/1000,2)+' kW':s.dock>=0?'已接驳':'未接驳')+' · '+val(100*s.soc)+'%')
 text('r3',fix&&s.repair?val(s.repair.heat)+' °C　'+val(1e3*(s.fore-s.well))+' mm':val(s.blocked*100)+'%　'+(s.clean?'清污中':val(1e3*(s.fore-s.well))+' mm'))
 text('r4',val(Math.min(30,s.proof))+' / 30 s')
 el('r4').classList.toggle('ok',s.proof>0)
 text('grateLabel',fix?'清污机 / 水头差':'格栅堵塞率')
 const can=valid&&s.bus&&!s.solo&&!(s.repair?.mode==='unload'&&fix)
 el('operation').hidden=done;el('again').hidden=!done;el('abort').hidden=done
 disabled('fork',!done||s.tail===undefined)
 text('match',recent.length>=2?'对比上次':'对照实验')
 disabled('abort',!valid);disabled('aux',!can);disabled('clean',!valid||!s.bus||fix||s.clean||s.cleanPending)
 text('cleanText',s.cleanPending?'已请求':s.clean?'清污中':'清污')
 const aux=s.manual?'恢复应急泵':'停应急泵'
 if(el('aux').textContent!==aux)el('aux').innerHTML=icon('Power',16)+aux
 text('clock',stamp())
 const label=loading?'复算 '+Math.min(99,Math.floor(index/loading*100))+'%':playing?'暂停':index<tape.end?'回放':done?'重新回看':s.tick?'继续任务':'开始任务'
 if(label!==button){el('play').innerHTML=icon(playing?'Pause':'Play',17)+label;button=label}
 disabled('play',offline);disabled('step',offline||done&&!history)
 const note=problem?'计算中断':loading?'复算到 '+clockText(loading/hz):run?((rtf>0?'实际 '+val(rtf,2)+'×':'推进中')+(history?' · 回放':'')):history?'回放暂停':done?'已结束':s.tick?'已暂停':'等待启动'
 text('pace',note)
 scrub.max=String(tape.end);scrub.value=String(index)
 scrub.style.setProperty('--value',100*index/(tape.end||1)+'%')
 el('live').hidden=!history
 const log=tape.logs[s.entries-1]
 text('latest',log?clockText(log.tick/hz,true)+'　'+log.title:'')
 el('latest').title=log?.detail??''
 graph.tick=index;graph.draw()
 const key=tape.end+'-'+tape.logs.length
 if(key!==marks){
  marks=key
  const events=tape.logs.filter((e,i)=>e.tick>0&&e.tick!==tape.logs[i-1]?.tick)
  const root=el('bookmarks')
  if(root.childElementCount!==events.length||root.dataset.file!==incident.seed+'-'+incident.runoff){
   root.dataset.file=incident.seed+'-'+incident.runoff
   root.innerHTML=events.map(e=>'<button data-at="'+e.tick+'" title="'+clockText(e.tick/hz,true)+' · '+e.title+'" class="'+e.severity+'"></button>').join('')
  }
  for(const [i,b] of Array.from(root.querySelectorAll('button')).entries())b.style.left=100*events[i].tick/(tape.end||1)+'%'
 }
}
el('bookmarks').onclick=e=>{
 const at=(e.target as HTMLElement).dataset.at
 if(at)seek(Number(at))
}
scrub.oninput=()=>seek(Number(scrub.value))
on('live',()=>seek(tape.end))
on('play',start);on('step',step)
on('unload',()=>act('unload'));on('pull',()=>act('pull'))
on('refit',()=>{const a=tape.intervention();if(a)open(a)})
on('east',()=>act('east'));on('west',()=>act('west'))
on('clean',()=>act('clear'));on('aux',()=>act(tape.live.manual?'resumeAux':'pauseAux'))
function ask(title:string,prompt:string,label:string,confirm:()=>void){
 pause()
 const d=modal(title,'<p class="intro">'+prompt+'</p><div class="modalActions"><button id="cancel">取消</button><button id="yes" class="cta">'+label+'</button></div>')
 on('cancel',()=>d.close());on('yes',()=>{d.close();confirm()})
}
on('restart',()=>{
 if(tape.end>0&&!loading&&!ended(tape.live))ask('重置当前工况','已求解的曲线将被清空，本机手动存档会保留。','重置',()=>open(fresh(incident)))
 else open(fresh(incident))
})
on('abort',()=>ask('中止任务','当前任务将作为中止案例保留，可导出过程数据和事件日志。','中止任务',()=>act('abort')))
on('returnLab',()=>{
 pause();preserve()
 let name='uav'
 try{name=sessionStorage.getItem('re-return')||name}catch{/* storage optional */}
 location.hash=name
})
on('setup',()=>{pause();settings(incident,p=>open(fresh(p)),tape.end>0)})
on('brief',()=>{pause();instructions()})
on('fork',()=>{
 const chosen=tape.decision()
 if(chosen)open(chosen)
})
on('match',()=>el('compare').click())
on('compare',async()=>{
 pause()
 const d=modal('对照实验','<div id="studyHost">读取试验曲线…</div>')
 const host=el('studyHost')
 try{
  const saved=await import('../../reports/recovery/comparison.json?raw')
  const pairs=recent.map((trial,i)=>({...trial,id:i?'recentB':'recentA'}))
  comparison(host,[...pairs,...JSON.parse(saved.default) as Trial[]],f=>{
   const load=()=>{d.close();open(parseRecovery(JSON.stringify(f)))}
   if(tape.end>0&&!ended(tape.live))ask('复算对照实验','将用所选实验的初始条件和操作记录重新求解，当前实验会留在自动存档。','复算',load)
   else load()
  })
 }catch(e){host.textContent='无法打开对照实验 · '+String(e)}
})
on('evidence',()=>{pause();if(tape.file)evidence(tape.rows[index])})
on('journal',()=>{pause();if(tape.file)journal(tape.live,tape.logs,seek)})
function read(key:string){
 try{
  const s=localStorage.getItem(key)
  if(s)return parseRecovery(s)
 }catch{/* Report missing or invalid files as unavailable. */}
}
function files(){
 const current=read(saveKey),autosave=read(autoKey)
 const label=(a:RecoveryFile|undefined)=>a?nameOf(a.spec)+'　'+clockText(a.tick/hz,true):'空'
 const d=modal('存档与导出',`<p>保存当前指针之前的初始条件和干预记录。载入时按原时钟重新求解，期间可重置。</p>
  <div class="fileList">${btn('store','Save','保存当前进度','保存当前进度 · '+stamp())}
  ${btn('retrieve','FolderOpen','恢复手动存档','手动存档　'+label(current))}
  ${btn('recover','RotateCcw','恢复自动存档','自动存档　'+label(autosave))}
  ${btn('importFile','Upload','载入进度文件','从 JSON 载入')}</div>
  <h3>导出至当前指针</h3>
  <div class="fileList">${btn('fileJSON','Download','导出复算文件','可复算进度　JSON')}
  ${btn('fileCSV','ChartSpline','导出过程曲线','水量、供电、温度、设备记录　CSV')}
  ${btn('fileReport','ListTree','导出任务报告','事件与判据快照　JSON')}</div>`)
 disabled('retrieve',!current);disabled('recover',!autosave)
 disabled('store',!!loading||!!problem)
 on('store',()=>{preserve(false);d.close()})
 on('retrieve',()=>{d.close();open(current!)})
 on('recover',()=>{d.close();open(autosave!)})
 on('importFile',()=>el('import').click())
 const name='SB03-'+index
 on('fileJSON',()=>{d.close();void downloadFile(name+'.json',JSON.stringify(tape.snapshot(index),null,2),notify)})
 on('fileCSV',()=>{d.close();void downloadFile(name+'.csv',recoveryCSV(tape.rows.slice(0,index+1)),notify)})
 on('fileReport',()=>{
  const result=tape.rows[index]
  d.close();void downloadFile(name+'-report.json',JSON.stringify({file:tape.snapshot(index),result,logs:tape.logs.slice(0,result.entries)},null,2),notify)
 })
}
on('files',()=>{pause();if(tape.file)files()})
const picker=el<HTMLInputElement>('import')
picker.onchange=async()=>{
 const file=picker.files?.[0]
 if(!file)return
 try{
  if(file.size>1024*1024)throw Error('文件超过 1 MiB')
  const json=await file.text(),parsed=JSON.parse(json)
  const data=parseRecovery(parsed.file?JSON.stringify(parsed.file):json)
  dialog.close()
  open(data)
 }catch(e){dialog.close();notify('读取失败 · '+(e instanceof Error?e.message:String(e)))}
 picker.value=''
}
window.addEventListener('keydown',e=>{
 if(dialog.open||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.target instanceof HTMLSelectElement)return
 if(e.code==='Space'&&e.target instanceof HTMLButtonElement&&e.target.matches(':focus-visible'))return
 const keys:Record<string,()=>void>={Space:start,ArrowRight:step,ArrowLeft:()=>seek(index-1),KeyF:()=>el('orient').click(),
  Escape:()=>{if(el('app').classList.contains('wide'))el('expand').click();else pause()},Digit0:()=>switchTo('auto'),Digit1:()=>switchTo('station')}
 for(const [i,u] of unitKeys.entries())keys['Digit'+(i+2)]=()=>switchTo(u)
 if(keys[e.code]){e.preventDefault();if(!e.repeat||e.code.startsWith('Arrow'))keys[e.code]()}
})
window.addEventListener('pagehide',()=>preserve())
let latest=0
function frame(now:number){
 const dt=Math.min(.25,(now-clock)*.001)
 clock=now
 if(tape.file&&!problem&&!loading){
  if(playing){
   const setting=Number(speed.value),s=tape.rows[index]
   const rate=setting<0?each(s)?1.5:36:setting
   elapsed+=dt
   if(elapsed>.72){rtf=counter/hz/elapsed;counter=0;elapsed=0;dirty=true}
   advance=rate?Math.min(120,advance+rate*hz*dt):200
   const n=Math.floor(advance)
   if(n>=1&&!pending){
    if(index<tape.end){
     const hops=Math.min(n,tape.end-index)
     index+=hops;counter+=hops;advance-=hops;following=index===tape.end;dirty=true
     if(following&&ended(tape.live))pause()
    }else if(!ended(tape.live))send({kind:'advance',steps:n})
   }
  }else if(single&&!pending){
   if(!ended(tape.live))send({kind:'advance',steps:1})
   single=false
  }
 }
 if(tape.file&&dirty&&(!loading||now-latest>260)){
  latest=now;dirty=false
  try{readouts()}catch(e){console.error(e);pause();dirty=false;notify('视图更新失败 · '+String(e))}
 }
 if(visible==='station')view.draw()
 else field?.draw(playing)
 requestAnimationFrame(frame)
}
open(fresh(incident))
requestAnimationFrame(frame)
