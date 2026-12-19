import {fleetVtk,coastVtk} from './hydro/fleet-io.ts'
import {fleetMap} from './hydro/fleet-wake.ts'
import {restoreFleet} from './hydro/fleet-record.ts'
import {fieldAngles,isFieldAngle} from './view/field-camera.ts'
import {solo} from './experiments/solo.ts'
import {entryParameters,fieldTrials} from './experiments/trials.ts'
import {Playback} from './experiments/playback.ts'
import '@fontsource-variable/manrope'
import '@fontsource-variable/unbounded'
import '@fontsource/ibm-plex-mono/latin-400.css'
import {createWorkspace,renderCommands} from './ui/workspace.ts'
import {tuning} from './ui/tuning.ts'
import {instrumentSizes,telemetry,printSignal,timeline} from './ui/instruments.ts'
import {ImpulseTool} from './ui/impulse.ts'
import './ui/pouch.css'
import './ui/engineering.css'
import {ToolTarget} from './ui/tcp.ts'
import {Markers} from './ui/markers.ts'
import './ui/colors.css'
import './ui/style.css'
import './ui/spectral.css'
import {setupOperation,showOperation} from './ui/mission.ts'
import {statusText} from './missions/plans.ts'
import './ui/sensing.css'
import './ui/volume.css'
import './ui/impact.css'
import {RunDesk} from './ui/run-desk.ts'
import {LensDesk} from './ui/lens-desk.ts'
import {ImpactDesk} from './ui/impact-desk.ts'
import {WallTools} from './ui/walls.ts'
import {VolumeTools} from './ui/volume.ts'
import {SensorDesk} from './ui/sensing.ts'
import {estimateRecording} from './sensors/rig.ts'
import {lastEcho,echoPLY,lastElevation,elevationPLY,lastSensors,depthPGM,rgbPPM,sweepPLY} from './sensors/export.ts'
import {downloadFile} from './ui/files.ts'
import {type Payload,readRecipe} from './exchange/transfer.ts'
import {attachDesktop} from './ui/desktop.ts'
import {theme,themes,restoreTheme,setTheme,type Theme} from './ui/themes.ts'
import {el,icon,btn,layout} from './ui/layout.ts'
import {mountAssembly,showComponent,assemblyCsv} from './ui/assembly.ts'
import {drawSpectrum,spectra} from './ui/spectral-plot.ts'
import {spectrumCSV,type Trace} from './sensors/trace.ts'
import {drawPlot,format,sample} from './ui/plot.ts'
import {loftLegend} from './view/sites/lofted.ts'
import {particleVtk} from './vehicle/saltation-io.ts'
import {rutScale} from './view/sites/dunes.ts'
import {sandVtk} from './environment/sand-io.ts'
import {restoreSand} from './environment/sand.ts'
import {washBudget,jetView,washVtk,speedLimit} from './hydro/wash.ts'
import {Viewport,type Mode} from './view/viewport.ts'
import type {Project} from './exchange/model.ts'
import {catalog,getExperiment} from './experiments/catalog.ts'
import {Lab,type Recipe,type Frame,type Experiment,type Values} from './experiments/lab.ts'
import {contactRows,csv,bodyRows,vtk,jsonParts} from './experiments/io.ts'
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
let epoch=0,waiting=0,playing=false,index=0,frames:Frame[]=[],pinned:Trace[]=[],recipe:Recipe,lab:Lab,def:Experiment
const playback=new Playback()
let lastStats=performance.now(),drawn=0,simTime=0,solveMs=0,ticks=0,msgTimer=0
let timeWindow:[number,number]|undefined
let hover=-1,plotBounds:ReturnType<typeof drawPlot>,renderData=false
let desiredTick=-1,findImpact=false,stopped=''
let live:ReturnType<typeof telemetry>
const workspace=createWorkspace(id=>openScene(id,undefined,undefined,undefined,null),()=>{
 if(lab.rig.grid?.volume&&el('workspace').dataset.space==='cad'&&view.field?.group.visible){
  sel('mode').value='solid';view.setMode('solid')
 }
 view.resize();refresh()
})
const walls=new WallTools(view,refresh)
el('waterSection').onclick=async()=>{
 pause()
 const record=archive(),sample=current().field,display=lab.rig.grid?.liquid
 if(!sample||!display)return
 modal('水槽　/　剖面对照','<div id="sectionHost">正在提取三角网格…</div>')
 const host=el('sectionHost')
 try{
  const {showSection}=await import('./ui/water-section.ts')
  if(!host.isConnected)return
  const done=showSection(host,{recipe:record,display,sample},(ext,data)=>{
   void downloadFile('Reality-'+record.scene+'-'+record.tick+'-section.'+ext,data,notify)
  })
  dialog.addEventListener('close',done,{once:true})
 }catch(e){host.textContent=String(e)}
}
el('throughGlass').onclick=async()=>{
 pause()
 const recipe=archive(),sample=current().field,display=lab.rig.grid?.liquid
 if(!sample||!display)return
 const raw=view.field?.tank?.reconstruction==='kernel'
 modal('水槽　/　玻璃与水的光路','<div id="beamHost">正在提取界面…</div>')
 const node=el('beamHost')
 try{
  const {showGlass}=await import('./ui/glass.ts')
  if(!node.isConnected)return
  const done=showGlass(node,{recipe,sample,display},raw,(suffix,data)=>{
   void downloadFile('Reality-'+recipe.scene+'-'+recipe.tick+suffix,data,notify)
  })
  dialog.addEventListener('close',done,{once:true})
 }catch(e){node.textContent=String(e)}
}
el('wetStudy').onclick=async()=>{
 pause()
 if(def.id==='capwave'){
  modal('实验验证　/　毛细重力波','<div id="waveStudy">加载时序和实测频率…</div>')
  const node=el('waveStudy')
  try{
   const {showWaveStudies}=await import('./ui/wave-study.ts')
   if(node.isConnected)showWaveStudies(node,(id,params,hz)=>{dialog.close();openScene(id,params,hz)})
  }catch(e){node.textContent=String(e)}
  return
 }
 modal('实验验证　/　毛细上升','<div id="wetReport">正在求解平行板液面…</div>')
 const host=el('wetReport')
 try{
  const {showPlates}=await import('./ui/plate-study.ts')
  if(host.isConnected)showPlates(host,s=>downloadFile('Reality-capillary-study.json',s,notify))
 }catch(e){host.textContent=String(e)}
}
const rayTest=document.createElement('button')
rayTest.id='testWaterLight'
rayTest.hidden=true;rayTest.textContent='显卡校验'
rayTest.title='比较 3072 条射线的显卡和 CPU 穿水长度'
el('legend').append(rayTest)
rayTest.onclick=async()=>{
 pause()
 modal('计算校验　/　穿水长度','<div id="lightReport">读取着色器结果…</div>')
 const host=el('lightReport'),record=archive()
 try{
  const {showWaterAudit}=await import('./ui/water-audit.ts')
  if(host.isConnected)showWaterAudit(host,view,current().time,s=>download('-light.json',JSON.stringify({recipe:record,...s})))
 }catch(e){host.textContent=String(e)}
}
const volume=new VolumeTools(view,refresh)
const markers=new Markers(view)
const impacts=new ImpactDesk({
 seek:go,first:()=>{seekTo(duration());findImpact=true;renderData=true},
 close:()=>{if(findImpact)pause();sel('mode').value='solid';view.setMode('solid');refresh()},
 pause,export:()=>download('-contacts.csv',contactRows(frames.slice(0,index+1))),modal
})
const sensors=new SensorDesk(view,refresh,seekTo)
new MutationObserver(()=>view.resize()).observe(el('workspace'),{attributes:true})
const impulse=new ImpulseTool(view,()=>{
 if(index!==frames.length-1||desiredTick>=0){notify('请回到已记录的最后一帧再施加冲量');return}
 const running=playing
 pause()
 return running
},(hit,running)=>{
 if(hit){
  const j=Math.hypot(...hit.vector)
  post({op:'act',id:'pointImpulse',arg:j,impulse:hit,epoch})
  notify('冲量  '+j.toPrecision(4)+' N·s  ·  '+hit.body,1800)
 }
 if(running&&index<duration())togglePlay()
},text=>notify(text))
const toolTarget=new ToolTarget(view,{
 begin(){
  if(index!==frames.length-1||desiredTick>=0){notify('请返回记录末尾，再拖动目标');return}
  const was=playing
  pause()
  return was
 },
 end(delta,resume){
  if(delta){
   for(const [key,value] of Object.entries(delta))if(value!==lab.p[key])act(key,value)
   renderParams();workspace.extend()
  }
  if(resume&&index<duration())togglePlay()
 }
})
const lens=new LensDesk(view,{recipe:archive,pause,closeMenus,status:notify,cancelTools(){
 impulse.cancel()
 if(view.measuring)el('ruler').click()
}})
el('verifyPhoto').onclick=async()=>{
 pause();lens.cancel();closeMenus()
 modal('镜头与成像　/　数值校验','<div id="rt-check">准备灯光和几何…</div>')
 const node=el('rt-check')
 try{
  const {verifyImage}=await import('./ui/radiometry.ts')
  if(node.isConnected)dialog.addEventListener('close',verifyImage(node),{once:true})
 }catch(e){node.textContent=String(e)}
}
el('tracePhoto').onclick=async()=>{
 pause();lens.cancel();closeMenus()
 const recipe=archive()
 modal('镜头与成像　/　光线追踪','<div id="studioHost">提取当前帧…</div>')
 const node=el('studioHost')
 try{
  const {openImage}=await import('./ui/studio.ts')
  if(!node.isConnected)return
  const cleanup=openImage(node,view,recipe)
  dialog.addEventListener('close',cleanup,{once:true})
 }catch(e){node.textContent=String(e)}
}
const runDesk=new RunDesk(view,{
 archive,speed:()=>speed(),pause,play:togglePlay,notify,running:()=>playing,
 ready:()=>stopped?'请先恢复求解':desiredTick>=0||waiting?'正在接收求解记录，请稍后开始':
  index<frames.length-1?'当前在回放，请回到最新记录或重置实验':
  index>=duration()?'实验已结束，请重置后重新测量':''
})
const durations:number[]=[]
let lastDraw=0
const current=()=>frames[index]
const speed=()=>parseFloat(sel('speed').value)
let operationUI:ReturnType<typeof setupOperation>
const missionEnded=()=>!!lab.rig.mission&&frames.at(-1)!.values.opState>=3
const duration=()=>{
 if(!lab.rig.mission)return Math.ceil(def.duration/lab.dt)
 return frames.at(-1)!.values.opState>=3?Math.max(1,frames.length-1):Math.ceil(lab.rig.mission.limit/lab.dt)
}
const on=(id:string,f:()=>void)=>{el(id).onclick=f}
function notify(text:string,ms=3200){
 const m=el('msg');m.textContent=text;m.hidden=false
 clearTimeout(msgTimer);msgTimer=window.setTimeout(()=>m.hidden=true,ms)
}
async function openEditor(files?:File[],page:'part'|'import'|'review'='import'){
 pause()
 closeMenus()
 try{
  const {engineering}=await import('./ui/engineering.ts')
  engineering({current:lab,save:download,start:(design,density)=>{
   const success=openScene('workcell',design?{density}:{},undefined,undefined,design)
   if(success){
    workspace.change('sim')
    if(lab.rig.engineering?.static)notify('已进入静态检查，查看几何报告可核对质量与释放条件。',6000)
   }
   return success
  }},files,page)
 }catch(e){notify('无法打开模型 '+String(e),7000)}
}
on('engineering',()=>void openEditor())
on('editProject',()=>void openEditor())
on('engineeringSummary',()=>void openEditor(undefined,'review'))
window.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()})
window.addEventListener('drop',e=>{
 if(!e.dataTransfer?.files.length)return
 e.preventDefault()
 if(!document.querySelector('dialog[open]'))void openEditor([...e.dataTransfer.files])
})
function modal(title:string,html:string){
 el('dialogTitle').textContent=title;el('content').innerHTML=html;dialog.showModal()
}
function pop(id:string,container:string,options:[string,string,()=>void][]){
 el(container).innerHTML=options.map(([k,title])=>'<button id="'+k+'">'+title+'</button>').join('')
 options.forEach(([k,,f])=>on(k,()=>{el(container).hidden=true;f()}))
 on(id,()=>{const was=el(container).hidden;closeMenus();el(container).hidden=!was})
}
on('more',()=>{const show=el('files').hidden;closeMenus();el('files').hidden=!show})
el('files').addEventListener('click',()=>closeMenus())
function closeMenus(){document.querySelectorAll<HTMLElement>('.popup').forEach(n=>n.hidden=true)}
document.addEventListener('click',e=>{if(!(e.target as HTMLElement).closest('.dropdown'))closeMenus()})
pop('palette','themes',(Object.keys(themes) as Theme[]).map(k=>[
 'theme-'+k,'<span style="--swatch:'+themes[k].accent+'"></span>'+themes[k].name,()=>{
  setTheme(k);view.relight();refresh()
 }
]))
on('close',()=>dialog.close())
dialog.addEventListener('close',()=>el('content').replaceChildren())
on('benchReport',async()=>{
 modal('科学验证　/　动力与结构','<div id="benchReportHost">读取本地记录…</div>')
 const host=el('benchReportHost')
 try{
  const {showBenchmarks}=await import('./ui/studies.ts')
  if(host.isConnected)await showBenchmarks(host,def.id,(id,params)=>{dialog.close();openScene(id,params)})
 }catch(e){host.textContent=String(e)}
})
on('waterReportAction',async()=>{
 modal('科学验证　/　水槽与溃流','<div id="flowReport">读取本地记录…</div>')
 const host=el('flowReport')
 try{
  const {showWaterStudies}=await import('./ui/water-studies.ts')
  if(host.isConnected)await showWaterStudies(host,(id,params)=>{dialog.close();openScene(id,params)})
 }catch(e){host.textContent=String(e)}
})
on('sailingReport',async()=>{
 modal('科学验证　/　实航与测深','<div id="waterReport">读取本地记录…</div>')
 const host=el('waterReport')
 try{
  const {showSailing}=await import('./ui/sailing.ts')
  if(host.isConnected)await showSailing(host,def.id,(id,params)=>{dialog.close();openScene(id,params)})
 }catch(e){host.textContent=String(e)}
})
on('walkingReport',async()=>{
 modal('科学验证　/　步态与定位','<div id="walkReport">读取本地记录…</div>')
 const host=el('walkReport')
 try{
  const {showLocomotion}=await import('./ui/locomotion.ts')
  if(host.isConnected)await showLocomotion(host,def.id,(id,params)=>{dialog.close();openScene(id,params)})
 }catch(e){host.textContent=String(e)}
})
on('thermalReport',async()=>{
 modal('科学验证　/　实测对照','<div id="pouchReport">读取本地记录…</div>')
 const host=el('pouchReport')
 try{
  const [{showPouch},{default:raw}]=await Promise.all([import('./ui/pouch-chart.ts'),import('../reports/pouch.json?raw')])
  if(host.isConnected){showPouch(host,JSON.parse(raw));el('content').scrollTop=0}
 }catch(e){host.textContent=String(e)}
})
on('help',()=>modal('实验室操作说明',`
 <p>按 Ctrl K 搜索实验。仿真视图显示关键测量与前三个常用参数，点击全部参数可设置求解器。切换到装配或分析时，实验继续使用同一组数据。数值参数变更会重新初始化实验，带圆点标记的输入可在运行中变化。单位采用 SI 制，输入上的角度与长度例外已标明。</p>
 <dl><dt>空格</dt><dd>运行 / 暂停</dd><dt>→ / ←</dt><dd>单步 / 上一帧</dd><dt>R</dt><dd>按当前设置复位</dd><dt>F</dt><dd>聚焦所选零件或主刚体</dd><dt>I / Shift 拖动</dt><dd>在运动刚体的受力点绘制冲量箭头，方向在相机平面内。拖动 180 像素对应施加约束前，沿箭头方向的受力点速度增量 1 m/s。松开鼠标施加，Esc 取消。</dd><dt>1 ～ 4</dt><dd>默认、正视、俯视、侧视</dd></dl>
 <p>每个外场可独立进入本机的长程任务。单机独立诊断，根据实测结果选择复查目标。达到位置、稳定性与作业观测要求后才会切换节点。就地保持仍计算能耗与任务限时。空格暂停全部计算。任务记录可导出，点击已完成节点可回到验收帧。</p>
 <p>机器人视角下，按 0 轮换五处机构特写，O 显示装配光轴，V 切换左右眼预览，1 返回。右侧「双目俯角微调」以向下为正，修改会重置实验。预览绘制当前三维场景，测距帧需在台阶感知或落足感知的感知视图中读取。</p>
 <p>左键旋转，右键平移，滚轮缩放。点击三维对象检查真值。测量工具依次点选两个网格表面点，读数为世界坐标直线距离。冲量箭头使用压缩长度以显示大小趋势。</p>
 <p>点击关键读数可查看实时曲线，滚轮在图上缩放时间轴，双击恢复全程。拖动刻度尺可回看已计算帧或继续计算到选定时刻，白色小三角标记输入操作。回放时按运行会先播放记录，再继续求解。对比按钮固定本次数据，同场景修改参数后虚线显示此前结果。存档保存初值、步数和操作记录，读取时由求解器重演。</p>
 <p>分析视图中的频谱按钮分析最近一段连续记录，当前输出至少需要 128 个点。转子台架的加速度计使用 2,048 点窗口，历史帧只读取当时已到达的样本。若没有固定对比曲线，虚线表示在相同时刻抽取的测点真值。频谱悬停查看频率与功率谱密度，聚焦图标放大主峰附近频带。</p>
 <p>配有相机和激光雷达的实验可进入感知视图。点击采集首圈或运行实验。点击图像或扫描图定位三维射线，方向键逐点移动。彩色数据下方显示有参考表面的有效率与平均绝对误差。黑色表示深度或激光缺测，误差图中红色为无参考表面的额外测量。点云真值校正使用发射时姿态，关闭后整圈使用最后一列姿态。</p>
 <p>物理模型的工程假设和适用范围见项目文档。接触冲量不代表峰值力。未独立验证的参数请勿用于安全判定。</p>`))
function inspectStop(){
 if(!stopped)return
 pause()
 const end=frames.at(-1)!.time,here=current().time
 modal('求解停止　/　可恢复的记录','<output id="stoppedAt"></output><p>记录已保留至 '+end.toFixed(5)+' s。可关闭窗口后拖动时间轴回看，或导出全部有效记录。</p>'+
  '<p>从当前 '+here.toFixed(5)+' s 重新计算会重放初值和此前的载荷，重新开放实时输入，并替换这之后的记录。若保持全部载荷不变，可能再次停止。</p>'+
  '<div class="recoverActions"><button id="saveStopped">导出有效存档</button><button id="branchRecord">从 '+here.toFixed(5)+' s 恢复</button></div>')
 el('stoppedAt').textContent=stopped
 on('saveStopped',()=>void downloadFile('Reality-'+def.id+'-'+recipe.tick+'-last-valid.json',JSON.stringify(recipe),notify))
 on('branchRecord',()=>{
  const r=archive()
  dialog.close()
  if(openScene(r.scene,r.values,r.hz,r))notify('正在从存档恢复。完成后可以更改实时参数再运行。',4500)
 })
}
on('recover',inspectStop)
function stopAtLast(message:string){
 stopped=message
 // A later queued slider or command may have been rejected by the worker.
 // Roll the inputs back to the exact live values of the last good recipe.
 for(const f of def.inputs)if(f.live)lab.p[f.key]=recipe.values[f.key]??f.initial
 for(const a of recipe.actions)if(def.inputs.some(f=>f.live&&f.key===a.id))lab.p[a.id]=a.arg
 renderParams()
 waiting=0;epoch++
 pause()
 runDesk.cancel('数值求解已停止')
 el('engine').textContent='求解停止';el('engine').dataset.short='停止'
 renderData=true
 notify('已停在 '+frames.at(-1)!.time.toFixed(5)+' s　'+message+'　可回放或恢复求解。',9000)
}
function transport(){
 const replay=index<frames.length-1,end=index>=duration()
 const seeking=desiredTick>=0
 el('recover').hidden=!stopped
 const locked=!!stopped&&!replay
 const glyph=playing||seeking?'Pause':end?'RotateCcw':'Play'
 const button=el('play')
 if(button.dataset.glyph!==glyph){button.innerHTML=icon(glyph,21);button.dataset.glyph=glyph}
 el('play').title=(seeking?'停止求解':playing?'暂停':replay?'回放':locked?'查看停止原因':end?'重新运行':'运行')+' · 空格'
 const terminal=lab.rig.mission&&current().values.opState>=3?statusText[current().values.opState]:undefined
 const state=seeking?'求解中':playing?(replay?'回放中':'运行中'):(replay?'历史帧':locked?'已停止':terminal??(end?'已完成':index?'已暂停':'就绪'))
 if(el('state').textContent!==state)el('state').textContent=state
 el('state').classList.toggle('running',playing||seeking)
}
function pause(){findImpact=false;desiredTick=-1;playing=false;transport()}
function post(r:Request){if(stopped&&r.op!=='init'){inspectStop();return}waiting++;worker.postMessage(r)}
const modes=sel('mode').innerHTML
function fieldModes(newScene:boolean){
 const menu=sel('mode'),grid=lab.rig.grid,was=menu.value
 menu.innerHTML=modes
 el('expGrains').hidden=!lab.rig.grains
 if(lab.rig.grains)menu.add(new Option('悬空颗粒速率','grains'))
 el('expRuts').hidden=!lab.rig.tracks
 if(lab.rig.tracks)menu.add(new Option('车辙深度','ruts'))
 el('expFleet').hidden=!lab.rig.stern
 el('expCoast').hidden=!lab.rig.stern||!lab.p.chart
 el('expWash').hidden=!lab.rig.wash
 if(lab.rig.stern){
  menu.add(new Option('艇源水位扰动','wake-level'))
  menu.add(new Option('螺旋桨射流 · 水下 7.5 cm','wake-jet'))
 }
 if(lab.rig.wash){
  menu.add(new Option('桨后尾流 · 表层速度','wash'))
  menu.add(new Option('桨后尾流 · 水下 15 cm','jet'))
 }
 if(lab.rig.sensors?.config.sonar){
  menu.add(new Option('声呐 · 海床水深','sonar:depth'))
  menu.add(new Option('声呐 · 测高偏差','sonar:error'))
 }
 if(lab.rig.sensors?.config.mapSpacing){
  menu.add(new Option('观测高程 · 落足点','map:height'))
  menu.add(new Option('高程标准差','map:sigma'))
  menu.add(new Option('观测年龄','map:age'))
 }
 if(lab.def.id==='aerial')menu.add(new Option('组合导航 · 2σ','navigation'))
 if(grid){
  if(grid.owner&&!grid.overlay&&!lab.rig.visuals.some(v=>v.id!==grid.owner&&v.id!=='floor'&&lab.w.get(v.id).mass>0)){
   for(const o of [...menu.options])if(!['solid','wire','xray'].includes(o.value))o.remove()
  }
  if(grid.liquid){
   const solid=[...menu.options].find(o=>o.value==='solid')!
   solid.text='水体 · 示踪色'
   const before=solid.nextElementSibling as HTMLOptionElement|null
   for(const [title,id] of [['清水 · 透射','pure'],['穿水长度','path'],['内壁接触','wet']])menu.add(new Option(title,id),before)
  }
  if(grid.liquid&&!grid.liquid.plic&&!grid.liquid.capillary)menu.add(new Option('流体标记点','particles'))
  if(grid.type==='surface')menu.add(new Option(grid.overlay?'壳面网格':'有限元网格','mesh'))
  for(const c of grid.scalars)menu.add(new Option(c.label,'field:'+c.key))
  for(const c of grid.glyphs??[])menu.add(new Option(c.label,'glyph:'+c.key))
 }
 const previous=[...menu.options].some(o=>o.value===was)
 menu.value=newScene||!previous?grid?.defaultMode??(lab.rig.sensors?.config.sonar?'sonar:depth':'solid'):was
 if(grid?.volume&&el('workspace').dataset.space==='cad'&&newScene)menu.value='solid'
 view.mode=menu.value as Mode
}
function drawLegend(){
 rayTest.hidden=view.mode!=='path'
 if(walls.update())return
 const m=view.mode==='grains'?loftLegend:view.mode==='ruts'?rutScale:(view.ocean?.response?view.ocean.fleetLegend(view.mode):view.ocean?.legend)??view.sonar?.legend??view.elevation?.legend??view.field?.legend,e=el('legend')
 const active=view.mode==='navigation'&&!!view.guidance
 const change=e.hidden===(!!m||active)
 e.classList.toggle('navlegend',active)
 if(active){
  e.hidden=false
  if(change)view.resize()
  const {activeLinks,rmsCG}=current().values
  e.querySelector('span')!.textContent='质心 2σ 椭球　·　基站 '+activeLinks+' / 6'
  const [truth,est]=e.querySelectorAll('b')
  truth.textContent='真值';est.textContent='估计　σ合 '+(rmsCG*1000).toFixed(1)+' mm'
  truth.style.color=theme().chart;est.style.color=theme().compare
  e.querySelector('i')!.style.background='linear-gradient(90deg,'+theme().chart+','+theme().compare+')'
  return
 }
 for(const b of e.querySelectorAll('b'))b.style.color=''
 if(change){e.hidden=!m;view.resize()}
 if(!m)return
 const val=(v:number)=>v===0?'0':String(+v.toPrecision(4))
 e.querySelector('span')!.textContent=m.label+(m.unit?' · '+m.unit:'')
 e.title=fleetMap(view.mode)?'显示所有艇的直接扰动贡献，含自身。只计近岸浅水域外的传播分量。点击水面读取网格插值，色标两端饱和。':view.mode==='grains'?'每点为一组实心粒子的质量中心。点击读取粒径、速度与离地高度。6 m/s 以上颜色饱和。':view.mode==='ruts'?'与未压密砂面的高差。色标覆盖 0 至 '+rutScale.hi+' mm，点击地面读取插值深度。':jetView(view.mode)?'估算桨后速度增量，不含背景流。点击测量。观察窗 9.6 m，边缘淡出，超过 '+speedLimit(view.mode==='jet')+' m/s 饱和。':view.mode==='path'?'按入射时的折射方向计算各段液体的总长度，跳过气隙。超过上限的颜色饱和，点击水面查看完整数值。':view.mode.startsWith('sonar:')?'海床等深线间距 0.1 m。亮点为当前回波，淡点为此前 38 帧。水深以静水面为零。':view.field?.volume&&view.mode==='glyph:flow'?'颜色表示热流密度，箭长按当前全场幅值的四次方根缩放。':''
 const [lo,hi]=e.querySelectorAll('b')
 lo.textContent=val(m.lo);hi.textContent=val(m.hi)
 e.querySelector('i')!.style.background=m.lo!==m.hi?'linear-gradient(90deg,'+m.colors.join(',')+')':m.colors[0]
}
function openScene(id:string,params:Values=solo(id)??entryParameters(id),hz?:number,restore?:Recipe,design?:Project|null){
 const old=def?.id,doc=restore?restore.project:design===null?undefined:design??(old===id?def.project:undefined)
 const next=doc&&doc===def?.project?def:getExperiment(id,doc)
 let prepared:Lab,initialFrame:Frame
 try{
  prepared=new Lab(next,params,hz??(params.observation||params.survey?10:next.hz));initialFrame=prepared.frame()
  if(prepared.rig.sensors&&estimateRecording(prepared.rig.sensors.config,next.duration,1/prepared.dt)>256*1024**2)throw Error('感知全量回放预计超过 256 MiB。请降低图像尺寸、扫描频率或列数。')
  if(prepared.rig.grid?.volume){
   const g=prepared.rig.grid
   const snapshots=1+Math.ceil(next.duration/Math.max(prepared.dt,g.volume!.period))
   if(snapshots*g.count*36+(1+Math.ceil(next.duration/prepared.dt))*4096>256*1024**2)throw Error('热场全量回放预计超过 256 MiB，请降低记录频率或热场分辨率。')
  }
  if(initialFrame.wave&&(1+Math.ceil((prepared.rig.mission?.limit??next.duration)/prepared.dt))*(initialFrame.wave.byteLength+(prepared.rig.grid?.count??0)*36+prepared.w.bodies.length*512+3200+(prepared.rig.wash?washBudget:0))>256*1024**2)throw Error('波场全量回放将超过 256 MiB，请降低记录频率或辐射阶数。')
  if(prepared.rig.grid?.liquid&&initialFrame.field){
   const f=initialFrame.field
   const perFrame=(f.waterline?.byteLength??0)+[f.x,...Object.values(f.scalars),...Object.values(f.vectors??{})].reduce((s,a)=>s+a.byteLength,4096)
   if((1+Math.ceil(next.duration/prepared.dt))*perFrame>256*1024**2)throw Error('水槽全量回放将超过 256 MiB，请降低记录频率或分格数。命令行可逐步计算与导出。')
  }
 }catch(e){
  if(!def||restore)throw e
  notify(e instanceof Error?e.message:String(e),6400)
  renderParams();sel('hz').value=String(recipe.hz)
  return
 }
 runDesk.cancel('当前实验已重置')
 timeWindow=undefined
 stopped='';def=next;playing=false;findImpact=false;desiredTick=-1;playback.reset();waiting=0;index=0
 if(old!==id){setFrequency(false);pinned=[];el('pin').classList.remove('active');sel('speed').value=def.duration<.1?'0.01×':(def.speed??1)+'×'}
 lab=prepared;frames=[initialFrame];recipe=restore?{...restore,project:next.project}:lab.recipe()
 if(old!==id&&innerWidth<880){el('hideTuning').click()}
 if(old!==id||lab.rig.site!==view.lab?.rig.site){
  const field=!!lab.rig.site
  view.annotations=markers.enabled=view.traces=!field
  el('labels').classList.toggle('active',!field)
  el('traces').classList.toggle('active',!field)
  view.grid=true;el('grid').classList.add('active')
  const gridLabel=field?'试验场景':'基准网格'
  el('grid').title=gridLabel;el('grid').setAttribute('aria-label',gridLabel)
 }
 if(old!==id||lab.rig.site!==view.lab?.rig.site){view.follow=!!def.follow&&(id!=='uav'||!!lab.rig.site);el('follow').classList.toggle('active',view.follow)}
 el('view-surf').hidden=def.id!=='fleet'||!lab.p.chart
 el('view-escort').textContent=def.id==='fleet'?'艇间尾流　6':'侧向跟拍　6'
 el('view-pad').hidden=id!=='aerial'
 for(const key of fieldAngles)el('view-'+key).hidden=!lab.rig.site
 el('view-sweep').hidden=!lab.rig.terrain?.deck
 const face=old===id?view.field?.tank?.face:undefined
 const fit=old===id?view.field?.tank?.particles?.fit:undefined
 fieldModes(old!==id);view.load(lab)
 el('view-detail').hidden=!view.details.length
 el('view-optical').hidden=!view.axesGuide
 el('view-eyes').hidden=!view.stereo
 el('view-optical').classList.toggle('active',view.showAxesGuide)
 el('view-sweep').classList.toggle('active',view.scanVisible)
 el('follow').classList.toggle('active',view.follow)
 if(fit!==undefined)view.field?.tank?.fit(fit)
 if(view.field?.tank&&face!==undefined)view.field.tank.face=face
 volume.bind();markers.bind(lab);impacts.bind(lab);impulse.bind();toolTarget.bind()
 renderPanels();view.resize();transport();refresh()
 post({op:'init',epoch:++epoch,recipe})
 history.replaceState(null,'','#'+id)
 return true
}
function reset(){openScene(def.id,lab.p,Math.round(1/lab.dt))}
function togglePlay(){
 if(playing||desiredTick>=0){pause();return}
 if(stopped&&index===frames.length-1){inspectStop();return}
 if(index>=duration()||lab.rig.mission&&current().values.opState>=3)reset()
 playing=true;lastStats=performance.now();playback.start(lastStats);transport()
 lastDraw=solveMs=simTime=drawn=ticks=0;durations.length=0
}
function advance(n:number){
 if(index+1<frames.length){
  index=Math.min(index+n,frames.length-1);renderData=true;return
 }
 if(stopped||missionEnded()){pause();return}
 if(index>=duration()){pause();return}
 if(!waiting)post({op:'advance',n:Math.min(duration()-index,n,lab.rig.mission?8:Infinity),epoch})
}
function go(i:number){
 pause();index=Math.max(0,Math.min(Math.round(i),frames.length-1));refresh()
}
function seekTo(tick:number){
 const next=Math.max(0,Math.min(duration(),Math.round(tick)))
 go(next)
 if(!stopped&&!missionEnded()&&next>=frames.length){desiredTick=next;transport()}
}
function act(id:string,arg:number){
 if(stopped){inspectStop();return false}
 if(missionEnded()){notify('任务已结束，请重置后操作。');return false}
 if(index!==frames.length-1){notify('当前处于历史帧，返回记录末尾后可施加载荷。');return false}
 if(def.inputs.some(f=>f.key===id&&f.live))lab.p[id]=arg
 post({op:'act',id,arg,epoch})
 return true
}
worker.onmessage=(e:MessageEvent<Response>)=>{
 const r=e.data
 if(r.epoch!==epoch)return
 waiting=Math.max(0,waiting-1)
 if(r.error&&!r.frames.length){
  if(r.init)recipe=lab.recipe()
  stopAtLast(r.error)
  return
 }
 if(r.recipe)recipe=def.project?{...r.recipe,project:def.project}:r.recipe
 if(lab.rig.stern){
  let previous=r.init?undefined:frames.at(-1)
  for(const f of r.frames){restoreFleet(previous,f);previous=f}
 }
 if(lab.rig.tracks){
  let held=r.init?undefined:frames.at(-1)?.tracks
  for(const f of r.frames){
   held=restoreSand(held,f.tracks??[])
   f.tracks=held
  }
 }
 if(lab.rig.grid?.volume){
  let held=r.init?undefined:frames.at(-1)?.field
  for(const f of r.frames){
   held=f.field??held
   f.field=held
  }
 }
 if(r.init){
  frames=r.frames;index=frames.length-1
  for(const a of recipe.actions)if(def.inputs.some(f=>f.live&&f.key===a.id))lab.p[a.id]=a.arg
  renderParams();workspace.extend()
 }else if(r.frames.length){
  const atEnd=index===frames.length-1
  if(r.replace)frames[frames.length-1]=r.frames[0];else frames.push(...r.frames)
  if(atEnd)index=frames.length-1
  if(!r.replace){runDesk.work(r.frames.length,r.ms);playback.observe(r.frames.length,r.ms);solveMs+=r.ms;ticks+=r.frames.length;simTime+=r.frames.length*lab.dt}
 }
 if(r.error){stopAtLast(r.error);return}
 const label=(lab.rig.compute??'CPU')+'  ·  FP64  ·  Worker'
 if(el('engine').textContent!==label){el('engine').textContent=label;el('engine').dataset.short=lab.rig.compute?'WASM':'CPU'}
 if(findImpact){
  impacts.record.update(frames)
  const first=impacts.record.items[0]
  if(first){index=first.frame;impacts.current=0;pause()}
 }
 if(desiredTick>=0&&frames.length>desiredTick){index=desiredTick;pause()}
 if(index>=duration()||lab.rig.mission&&frames.at(-1)!.values.opState>=3&&!r.init&&index===frames.length-1)pause()
 renderData=true
 if(playing&&!waiting&&!r.replace&&!r.init&&index===frames.length-1){
  const now=performance.now()
  if(!runDesk.due(now))pump(now,false,false)
 }
}
worker.onerror=e=>stopAtLast('求解进程异常 '+e.message)
function renderParams(){
 tuning(def,lab.p,p=>openScene(def.id,p,recipe.hz),(f,v)=>{
  if(f.live){
   const live=lab.p,previous=live[f.key],ok=act(f.key,v)
   if(ok&&def.id==='ugv'&&(f.key==='auto'||f.key==='steer'&&!!v!==!!previous)){
    // Run after the current range/switch handler. Preserve the user's
    // place in the long tuning panel when the applicable controls change.
    queueMicrotask(()=>{
     if(lab.p!==live)return
     const host=el('parameters').parentElement!,top=host.scrollTop
     const focus=host.contains(document.activeElement)?document.activeElement?.id:undefined
     renderParams();workspace.extend()
     if(focus)document.getElementById(focus)?.focus({preventScroll:true})
     host.scrollTop=top
    })
   }
   return ok
  }
  const next={...lab.p,[f.key]:v}
  if(f.key==='site'&&def.id==='uav'){
   if(!v)next.crosswind=0
   if(v&&next.altitude===.6)next.altitude=fieldTrials.uav.values.altitude
  }
  if(f.key==='site'&&def.id==='ugv'){
   const preset=fieldTrials.ugv.values.soil
   if(v&&!lab.p.site&&next.soil===0)next.soil=preset
   if(!v&&lab.p.site&&next.soil===preset)next.soil=0
  }
  const ok=openScene(def.id,next,recipe.hz)
  if(ok&&f.key==='eyeTrim')notify('双目安装俯角 '+lab.read().eyePitch.toFixed(1)+'°　·　实验已重置　·　O 查看光轴')
  return lab.p[f.key]===v
 },notify)
}
function fill(s:HTMLInputElement){s.style.setProperty('--pct',(s.valueAsNumber-Number(s.min))/(Number(s.max)-Number(s.min)||1)*100+'%')}
let activeGauges=''
function bindSignals(){
 const site=lab.rig.site
 const angle=view.fieldAngle
 activeGauges=angle??''
 const fleetSignals=angle==='surf'?['surfPower','spray','sprayHigh','runup']:
  angle==='chase'||angle==='escort'||angle==='pilot'||!lab.p.chart?['wakeEta','wakeJet','shipRoll','shipPitch']:
  ['navPhase','knownReefs','nearest','slotError']
 if(def.id==='fleet'){
  el('desc').textContent=angle==='surf'?'破浪与飞溅 · 活跃礁区合计或峰值':
   fleetSignals[0]==='wakeEta'?'S09 后艇 · 四点水动力响应':'前出侦察与自主导航 · 6 看尾流 · 9 看破浪'
 }
 live=telemetry(def,key=>{
  const openSpectrum=def.id==='spin'&&key==='spectrum'
  setFrequency(openSpectrum)
  if(key)sel('signal').value=openSpectrum?'measured':key
  workspace.change('data')
 },def.id==='fleet'?fleetSignals:site==='dunes'?['vx','distance','rut','normal']:site==='apron'?['gates','speed','y','tilt']:site==='plant'?['comV','distance',lab.rig.mission?'height':'maneuver','tilt']:site==='viaduct'?(lab.p.edgeAt<5?['comV','edgeRange','brakeRange','endDistance']:['comV','distance','edge','tilt']):undefined)
 instrumentSizes(()=>{renderData=true})
}
function renderPanels(){
 const meta=lab.rig.engineering,summary=el('engineeringSummary')
 summary.hidden=!meta
 if(meta){
  const report=meta.compiled.report
  summary.innerHTML=icon('FileBox',15)+'<span>'+(meta.static?'静态检查':report.parts+' 件 · '+report.contacts+' 个碰撞体')+(report.warnings.length?' · '+report.warnings.length+' 条提示':'')+'</span>'+icon('ArrowUpRight',14)
  summary.title='查看质量和接触报告'
 }
 renderParams();workspace.setup(def);sensors.bind(lab)
 operationUI=setupOperation(lab,{
  open:id=>{workspace.change('sim');openScene(id)},
  record:()=>{pause();showOperation(lab,frames,index,modal,i=>{dialog.close();go(i)},download)}
 })
 const site=lab.rig.site,trial=fieldTrials[def.id]
 el('workspace').dataset.venue=site??''
 document.documentElement.dataset.venue=site??''
 if(def.id==='fleet')el('category').textContent='6 架无人机 · 24 艘无人艇'
 if(site&&trial){
  el('category').textContent=trial.label
  el('title').textContent=trial.title
  el('desc').textContent=site==='dunes'&&lab.p.tread&&lab.p.outfit?(lab.p.tread===2?'加密积分':'胎齿积分')+' · '+lab.rig.terrain!.sand!.dx*1000+' mm 砂床':trial.description
 }
 bindSignals()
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
 renderCommands(def,(id,arg)=>{const ok=act(id,arg);if(ok)notify('已施加 · '+def.commands?.find(c=>c.id===id&&c.arg===arg)?.name,1800);return ok})
 const hz=sel('hz')
 hz.innerHTML=(def.rates??[...new Set([120,240,480,960,def.hz/2,def.hz,def.hz*2,recipe.hz])].filter(x=>Number.isInteger(x)&&x>=Math.max(30,def.minHz??0,def.hz/4)&&x<=24000)).sort((a,b)=>a-b).map(x=>'<option value="'+x+'">'+x+' Hz</option>').join('')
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
 renderData=true
}
view.onPick=selectBody
function setFrequency(active:boolean){
 el('frequency').classList.toggle('active',active)
 el('frequency').setAttribute('aria-pressed',String(active))
 el('peakView').hidden=el('spectralInfo').hidden=el('downloadSpectrum').hidden=!active
 el('peakView').classList.remove('active')
 chart.title=active?'':'滚轮以指针为中心缩放时间轴，双击恢复全程';el('tooltip').hidden=true;plotBounds=undefined
}
function plot(){
 if(el('workspace').dataset.space!=='data')return
 const c=def.channels.find(c=>c.key===sel('signal').value)??def.channels[0]
 if(el('frequency').classList.contains('active')){
  el('peakView').title='放大主峰附近的频带';el('peakView').setAttribute('aria-label',el('peakView').title)
  drawSpectrum(chart,frames,index,c,pinned,hover,el('peakView').classList.contains('active'));return
 }
 plotBounds=drawPlot(chart,frames,index,c,lab.rig.mission?Math.max(lab.dt,duration()*lab.dt):def.duration,pinned,hover,timeWindow)
 el('peakView').hidden=!timeWindow
 if(timeWindow){el('peakView').title='恢复完整时间轴';el('peakView').setAttribute('aria-label',el('peakView').title)}
 el('signalVal').textContent=printSignal(c,sample(c,current()))+' '+c.unit
}
function refresh(){
 renderData=false;const f=current(),s=runDesk.sections
 let t=s?performance.now():0
 const hit=impacts.update(frames,index,view.mode==='contact',findImpact,frames.length>duration())
 view.update(f,frames,index,hit?.row);volume.update(f);sensors.update(frames,index);drawLegend()
 if(s){const a=performance.now();s.poseMs=a-t;t=a}
 transport()
 if(def.id==='fleet'&&activeGauges!==(view.fieldAngle??''))bindSignals()
 live(frames,index)
 operationUI?.(f)
 if(s){const a=performance.now();s.gaugesMs=a-t;t=a}
 if(seek.max!==String(duration()))seek.max=String(duration())
 seek.value=String(index);fill(seek)
 timeline(index,frames.length-1,duration(),lab.dt,recipe.actions,impacts.record.items)
 if(s){const a=performance.now();s.timelineMs=a-t;t=a}
 el('clock').textContent=f.time.toFixed(4)+' s'
 const limit=(lab.rig.mission?Number((duration()*lab.dt).toFixed(2)):def.duration)+' s'
 if(el('end').textContent!==limit)el('end').textContent=limit
 if(el('workspace').dataset.space==='data')for(const c of def.channels){
  const m=el('metric-'+c.key),v=sample(c,f)
  m.querySelector('strong')!.textContent=printSignal(c,v)
  m.classList.toggle('selected',sel('signal').value===c.key)
 }
 const b=f.bodies[view.selected]
 if(b){
  const title=lab.rig.visuals.find(v=>v.id===view.selected)?.label??''
  el('details').innerHTML='<h2>'+icon('Box')+title+'</h2><div class="bodydata">质量 '+format(b.mass)+' kg<br>'+([['位置 m',b.p],['速度 m/s',b.v],['角速率 rad/s',b.w],['姿态 xyzw',b.q]] as [string,number[]][]).map(([k,v])=>k+'<br><b>'+v.map(x=>format(x,3)).join(' · ')+'</b>').join('<br>')+'</div>'
 }
 if(lab.rig.mission)el('rate').textContent='记录 '+recipe.hz+' Hz · 计算 '+Math.round(f.values.internalHz||f.values.frequency||recipe.hz*lab.rig.cycles!)+' Hz'
 else if(f.values.internalHz)el('rate').textContent=recipe.hz+' Hz · 内步 '+Math.round(f.values.internalHz)+' Hz'
 el('readout').textContent='STEP  '+String(f.tick).padStart(6,'0')
 if(s){const a=performance.now();s.infoMs=a-t;t=a}
 plot()
 if(s)s.plotMs=performance.now()-t
}
function toggle(id:string,fn:(flag:boolean)=>void){
 on(id,()=>{fn(el(id).classList.toggle('active'));renderData=true})
}
on('play',togglePlay);on('step',()=>{pause();advance(1)});on('reset',reset);on('defaults',()=>openScene(def.id))
seek.oninput=()=>seekTo(seek.valueAsNumber)
sel('hz').onchange=()=>openScene(def.id,lab.p,Number(sel('hz').value))
sel('signal').onchange=refresh
sel('mode').onchange=()=>{
 if(findImpact)pause()
 view.setMode(sel('mode').value as Mode)
 if((fleetMap(view.mode)||jetView(view.mode)||view.mode==='ruts')&&!view.grid)el('grid').click()
 if(view.mode==='contact'){
  if(el('workspace').dataset.space!=='sim')workspace.change('sim')
  if(el('workspace').classList.contains('folded'))el('rightPanel').click()
 }
 refresh()
}
toggle('traces',v=>view.traces=v);toggle('grid',v=>{view.visible('floor',v);if(el('eye-floor'))el('eye-floor').innerHTML=icon(v?'Eye':'EyeOff')})
toggle('follow',v=>view.setFollow(v))
on('impulse',()=>{
 lens.cancel()
 if(view.measuring)el('ruler').click()
 impulse.arm(!impulse.armed)
 if(impulse.armed)notify('在运动刚体上拖动施加冲量 · Esc 取消')
})
toggle('ruler',v=>{lens.cancel();impulse.cancel();view.measuring=v;view.start=undefined;if(v)notify('请依次点击两个表面点');else view.measureLine?.removeFromParent()})
view.onGrain=p=>notify('颗粒组 '+p.id+'　'+Math.round(p.diameter*1e6)+' μm　'+(p.mass*1e6).toFixed(2)+' mg　'+p.speed.toFixed(3)+' m/s　离地 '+(p.above*1000).toFixed(2)+' mm　已飞行 '+p.age.toFixed(4)+' s',7000)
view.onRut=p=>notify('车辙深度 '+(p.depth*1000).toFixed(2)+' mm　砂面 Y '+p.height.toFixed(4)+' m　X '+p.x.toFixed(7)+'　Z '+p.z.toFixed(7),7000)
view.onFleetMap=(n,m)=>notify(m==='wake-level'?'艇源水位扰动  '+n.toFixed(2)+' mm':'水下 7.5 cm 射流速度  '+n.toFixed(4)+' m/s',4400)
view.onWake=p=>notify(p?'增量 '+p.speed.toFixed(4)+' m/s　X '+p.ux.toFixed(4)+'　Z '+p.uz.toFixed(4)+'　湍动能 '+p.energy.toFixed(5)+' J/kg':'超出尾流观测范围。',5600)
view.onWaterPath=(d,approx)=>notify((approx?'粒子密度场估计':'液相切面积分')+'　穿水长度 '+(d*1000).toFixed(2)+' mm',5600)
view.onMeasure=d=>notify('两点距离  '+d.toFixed(6)+' m',9000)
toggle('labels',v=>view.annotations=markers.enabled=v)
toggle('full',v=>{el('workspace').classList.toggle('full',v);el('full').innerHTML=icon(v?'Minimize2':'Maximize2')})
on('focus',()=>view.orient('focus'))
on('frequency',()=>{
 const active=!el('frequency').classList.contains('active')
 if(active&&def.id==='spin'&&['spectrum','rms','centroid'].includes(sel('signal').value))sel('signal').value='measured'
 setFrequency(active);refresh()
})
on('peakView',()=>{if(el('frequency').classList.contains('active'))el('peakView').classList.toggle('active');else timeWindow=undefined;plot()})
on('downloadSpectrum',()=>{
 const c=def.channels.find(c=>c.key===sel('signal').value)!
 const result=spectra(frames,index,c,pinned)
 if(!result.length)return notify('还没有足够的连续样本。')
 download('-'+c.key+'-psd.csv',spectrumCSV(result))
})
on('pin',()=>{
 if(!pinned.length&&index<1){notify('请先运行一次实验。');return}
 pinned=pinned.length?[]:frames.slice(0,index+1).map(({time,tick,values})=>({time,tick,values}));el('pin').classList.toggle('active',!!pinned.length)
 notify(pinned.length?'已固定本次曲线，虚线表示参照组。':'已解除对比');plot()
})
pop('orient','views',[['home','默认视角'],['front','正视图'],['top','俯视图'],['side','侧视图'],['detail','机构特写　0'],['optical','双目光轴　O'],['eyes','左右眼预览　V'],['chase','追尾跟拍　5'],['escort','侧向跟拍　6'],['pilot','机载视角　7'],['wide','外场全景　8'],['surf','礁岸破浪　9'],['sweep','临边测距线　9'],['pad','基站全景']].map(([k,title])=>['view-'+k,title,()=>{
 if(k==='eyes'&&view.stereo){
  if(view.mode!=='solid'){sel('mode').value='solid';view.setMode('solid');refresh()}
  view.orient(view.fieldAngle==='leftEye'?'rightEye':'leftEye')
  el('follow').classList.add('active')
  return
 }
 if(k==='optical'){
  if(view.fieldAngle==='leftEye'||view.fieldAngle==='rightEye'||view.fieldAngle==='pilot')view.nextDetail()
  view.showAxesGuide=!view.showAxesGuide
  el('view-optical').classList.toggle('active',view.showAxesGuide)
  view.dirty=true
  notify(view.showAxesGuide?'装配光轴　·　左青 / 右黄　·　标线长 230 mm':'已隐藏双目光轴')
  return
 }
 if(k==='detail'){
  const title=view.nextDetail()
  if(title)notify(title+'　·　0 切换　1 全貌')
  el('follow').classList.toggle('active',view.follow)
  return
 }
 if(k==='sweep'){
  if(view.mode!=='solid'){sel('mode').value='solid';view.setMode('solid');refresh()}
  view.scanVisible=!view.scanVisible
  el('view-sweep').classList.toggle('active',view.scanVisible)
  view.dirty=true
  notify(view.scanVisible?'显示扇扫抽样与判定前缘':'已隐藏测距线，传感与控制继续运行')
  return
 }
 if(isFieldAngle(k)&&view.mode!=='solid'&&!(fleetMap(view.mode)&&k!=='surf')){
  sel('mode').value='solid';view.setMode('solid');refresh()
 }
 if(k==='pad'){
  view.follow=false;el('follow').classList.remove('active')
  sel('mode').value='navigation'
  view.setMode('navigation');refresh()
 }
 view.orient(k)
 if(def.id==='fleet')renderData=true
 if(isFieldAngle(k))notify(({chase:'追尾跟拍',escort:def.id==='fleet'?'艇间尾流':'侧向跟拍',pilot:'机载视角',wide:'外场全景',surf:'礁岸破浪'})[k]+'　·　按 1 恢复默认')
 el('follow').classList.toggle('active',view.follow)
}]))
chart.onpointermove=e=>{hover=e.offsetX;plot()};chart.onpointerleave=()=>{hover=-1;plot()}
chart.onclick=e=>{const d=plotBounds;if(d)go((d.origin+(e.offsetX-d.x0)/(d.x1-d.x0)*d.time)/lab.dt)}
chart.ondblclick=()=>{timeWindow=undefined;el('peakView').classList.remove('active');plot()}
chart.onwheel=e=>{
 const d=plotBounds
 if(!d||e.ctrlKey)return
 e.preventDefault()
 const alpha=Math.max(0,Math.min(1,(e.offsetX-d.x0)/(d.x1-d.x0)))
 const span=Math.min(d.maxTime,Math.max(lab.dt*8,d.time*Math.exp(Math.sign(e.deltaY)*.28)))
 const lo=Math.max(0,Math.min(d.maxTime-span,d.origin+alpha*(d.time-span)))
 timeWindow=span===d.maxTime?undefined:[lo,lo+span];plot()
}
new ResizeObserver(()=>{if(def)plot()}).observe(chart)
new ResizeObserver(()=>{if(def)renderData=true}).observe(el('timeline'))
document.fonts.ready.then(()=>{renderData=true})
function archive():Recipe{return {...recipe,tick:index,actions:recipe.actions.filter(a=>a.tick<=index)}}
function download(ext:string,content:Payload){
 void downloadFile('Reality-'+def.id+'-'+index+ext,content,notify)
}
async function exportModel(){
 pause()
 const here=epoch
 try{
  const {modelDialog}=await import('./ui/output.ts')
  if(here===epoch&&!document.querySelector('dialog[open]'))modelDialog(lab,current(),view.selected,modal,notify)
 }catch(e){notify('导出不可用 '+String(e),7800)}
}
function sensorData(what:'echo'|'map'|'cloud'|'image'|'right'|'sensor'|'depth'|'truth'){
 const c=lab.rig.sensors?.config
 if(!c)return
 const {image,sweep}=lastSensors(frames,index)
 if(what==='sensor')return download('-calibration.json',JSON.stringify(c,null,2))
 if(what==='echo'&&c.sonar){
  const e=lastEcho(frames,index)
  if(!e)return notify('尚未收到波束数据。')
  return download('-sonar-'+e.id+'.ply',echoPLY(c.sonar,e))
 }
 if(what==='map'){
  const m=lastElevation(frames,index)
  if(!m)return notify('尚未收到有效的高程观测。')
  return download('-map-'+m.id+'.ply',elevationPLY(m))
 }
 if(what==='cloud'){
  if(!sweep)return notify('尚未收到完整扫描。请先在感知视图中采集。')
  return download('-scan-'+sweep.id+'.ply',sweepPLY(c.laser,sweep,el('deskew').classList.contains('active')))
 }
 if(!image)return notify('尚未收到相机帧。请先推进实验。')
 const suffix='-camera-'+image.id+'-'+what
 if(what==='image'||what==='right')return download(suffix+'.ppm',rgbPPM(c.camera.intrinsics,image,what==='right'))
 download(suffix+'.pgm',depthPGM(c.camera.intrinsics,image,what==='truth'))
}
pop('export','exports',[
 ['expModel',icon('FileBox',17)+'三维模型…',()=>void exportModel()],
 ['expArchive','实验存档 · JSON',()=>download('-archive.json',JSON.stringify(archive()))],
 ['expCsv','测量值 · CSV',()=>download('.csv',csv(frames.slice(0,index+1)))],
 ['expBodies','刚体真值 · CSV',()=>download('-bodies.csv',bodyRows(frames.slice(0,index+1)))],
 ['expContacts','接触明细 · CSV',()=>download('-contacts.csv',contactRows(frames.slice(0,index+1)))],
 ['expJson','完整记录 · JSON',()=>download('.json',jsonParts(archive(),frames.slice(0,index+1),lab.rig.grid,lab.rig.sensors?.config))],
 ['expBom','装配清单 · CSV',()=>{if(view.cad.size)download('-BOM.csv','\ufeff'+assemblyCsv(lab));else notify('本实验没有零部件装配。')}],
 ['expGrains','悬空颗粒 · VTK',()=>{
   const f=current()
   if(!f.grains?.length){notify('当前没有悬空颗粒。');return}
   download('-grains.vtk',particleVtk(f.grains,f.time))
 }],
 ['expRuts','砂床与车辙 · VTK',()=>{
  const f=current()
  if(f.tracks)download('-ruts.vtk',sandVtk(lab.rig.terrain!,f.tracks,f.time))
 }],
 ['expFleet','艇源波场与射流 · VTK',()=>download('-fleet.vtk',fleetVtk(current(),lab.p.chart))],
 ['expCoast','近岸水面与水滴 · VTK',()=>{
  if(!current().surf?.length)return notify('请先推进到第一个近岸求解时刻。')
  download('-shore.vtk',coastVtk(current(),lab.p.chart))
 }],
 ['expWash','双层尾流 · VTK',()=>{
  const f=current()
  if(f.wash)download('-wash.vtk',washVtk(f.wash,f.bodies.ship.p,lab.rig.ocean!.spec,f.time))
 }],
 ['expVtk','当前场数据 · VTK',()=>download('.vtk',vtk(current(),lab.rig.grid))],
 ['expImage','彩色图 · PPM',()=>sensorData('image')],
 ['expRight','右目图 · PPM',()=>sensorData('right')],
 ['expDepth','测量深度 · PGM',()=>sensorData('depth')],
 ['expTruth','真值深度 · PGM',()=>sensorData('truth')],
 ['expEcho','多波束测深 · PLY',()=>sensorData('echo')],
 ['expMap','观测高程 · PLY',()=>sensorData('map')],
 ['expCloud','点云 · PLY',()=>sensorData('cloud')],
 ['expSensor','传感器标定 · JSON',()=>sensorData('sensor')]
])
const slot='reality-lab/1'
on('save',()=>{pause();try{localStorage.setItem(slot,JSON.stringify(archive()));notify('进度已存入本机 · '+current().time.toFixed(4)+' s')}catch{download('-archive.json',JSON.stringify(archive()))}})
function loadArchive(text:string){
 try{
  const a=JSON.parse(text),r:Recipe=a.recipe??a,d=getExperiment(r.scene,r.project)
  if(r.version!==1||!Number.isInteger(r.tick)||r.tick<0||r.tick>Math.ceil(d.duration*r.hz)||!Array.isArray(r.actions)||!Number.isInteger(r.hz)||r.hz>24000||r.hz<1)throw Error()
  openScene(d.id,r.values,r.hz,r);notify('正在按记录重演实验')
 }catch{notify('存档无效或版本不匹配')}
}
on('load',()=>{
 pause();const saved=localStorage.getItem(slot)
 modal('读取实验','<p>接受实验存档和完整记录 JSON。仅读取初值与操作序列，重新计算到保存的步数。</p><div class="modalButtons">'+(saved?btn('readLocal','FolderOpen','恢复本地进度','恢复本地进度'):'')+btn('readFile','Upload','从文件读取','导入 JSON')+'</div>')
 if(saved)on('readLocal',()=>{dialog.close();loadArchive(saved)})
 on('readFile',()=>{dialog.close();input('file').click()})
})
input('file').onchange=async()=>{const f=input('file').files?.[0];try{if(f)loadArchive(await readRecipe(f))}catch(e){notify('无法读取实验记录 '+String(e))}finally{input('file').value=''}}
window.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||document.querySelector('dialog[open]')||workspace.library.open||['INPUT','SELECT','TEXTAREA'].includes((e.target as HTMLElement).tagName))return
 if(toolTarget.drag){if(e.code==='Escape')toolTarget.cancel();return}
 if(impulse.drag){if(e.code==='Escape')impulse.cancel();return}
 if(e.code==='KeyV'&&view.stereo){e.preventDefault();if(!e.repeat)el('view-eyes').click();return}
 if(e.code==='KeyO'&&view.axesGuide){e.preventDefault();el('view-optical').click();return}
 if(e.code==='Digit0'&&view.details.length){e.preventDefault();el('view-detail').click();return}
 if(lab.rig.site&&/^Digit[5-9]$/.test(e.code)){
  const key=Number(e.code.slice(5))-5
  const b=el('view-'+(fieldAngles[key]??(def.id==='fleet'?'surf':'sweep')))
  if(!b.hidden){e.preventDefault();b.click()}
  return
 }
 const keys:Record<string,()=>void>={KeyI:()=>{if(!el('impulse').hidden)el('impulse').click()},Space:togglePlay,KeyR:reset,ArrowRight:()=>{pause();advance(1)},ArrowLeft:()=>go(index-1),KeyF:()=>view.orient('focus'),Digit1:()=>el('view-home').click(),Digit2:()=>view.orient('front'),Digit3:()=>view.orient('top'),Digit4:()=>view.orient('side'),Escape:()=>{lens.cancel();impulse.cancel();closeMenus();selectBody('');if(el('workspace').classList.contains('full'))el('full').click();if(desiredTick>=0)pause()}}
 if(keys[e.code]){e.preventDefault();keys[e.code]()}
})
function pump(now:number,frame:boolean,stop:boolean){
 const history=frames.length-1-index
 const available=waiting||stop?0:history||duration()-index
 const n=playback.poll(now,frame,lab.dt,speed(),available)
 if(n>0)advance(n)
}
function loop(now:number){
 const start=performance.now(),due=runDesk.measure(start)
 if(desiredTick>=0&&!waiting){
  index=frames.length-1
  if(desiredTick<=index)go(desiredTick)
  else advance(Math.min(desiredTick-index,playback.batch))
 }
 if(playing){
  if(index>=duration()||stopped&&index===frames.length-1)pause()
  else pump(start,true,due&&(renderData||view.dirty))
 }
 if(renderData)refresh()
 const drawStart=performance.now()
 const drew=view.draw(playing||desiredTick>=0)
 if(drew){
  const labels=runDesk.sections?performance.now():0
  markers.draw();toolTarget.draw();drawn++
  if(runDesk.sections)runDesk.sections.labelsMs=performance.now()-labels
  if(playing&&lastDraw&&start>lastDraw)durations.push(start-lastDraw)
  lastDraw=start
 }
 runDesk.frame(start,drawStart,performance.now(),drew,index>=duration(),!!waiting)
 runDesk.sections=undefined
 lens.update(playing||desiredTick>=0||!!waiting)
 if(now-lastStats>=750){
  const sec=(now-lastStats)/1000
  const p95=durations.sort((a,b)=>a-b)[Math.ceil(.95*durations.length)-1]
  el('perf').textContent=playing?'求解 '+(solveMs/(ticks||1)).toFixed(2)+' ms/步   ·   RTF '+(simTime/sec).toFixed(2)+'   ·   '+Math.round(drawn/sec)+' FPS   ·   P95 '+(p95===undefined?'—':p95.toFixed(1))+' ms':'WebGL 2   ·   '+view.film.triangles.toLocaleString()+' 三角形'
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
