import './walls.css'
import {wallNames} from '../geometry/wetted.ts'
import type {Viewport} from '../view/viewport.ts'
import {el,icon} from './layout.ts'

/** Geometry measurements are explicitly separated from the physical
 * balance. No additional values are sent to the worker or to a replay. */
export class WallTools{
 private select=document.createElement('select')
 private area=document.createElement('output')
 private coverage=document.createElement('output')
 private track=document.createElement('meter')
 private parent=el('legend')
 private tools=el('waterTools')
 private relative=document.createElement('output')
 private offset=document.createElement('output')
 private studies=document.createElement('button')
 private group=document.createElement('div')
 private variants:HTMLButtonElement[]=[]
 private readout=document.createElement('div')
 private label=document.createElement('label')
 private view:Viewport
 constructor(view:Viewport,refresh:()=>void){
  this.view=view
  const {select,label,track}=this
  select.setAttribute('aria-label','检查哪一面内壁')
  wallNames.forEach((name,j)=>select.add(new Option(name,String(j))))
  select.onchange=()=>{
   const tank=view.field?.tank
   if(tank){tank.face=Number(select.value);refresh()}
  }
  const units=document.createElement('small')
  units.textContent='接触面积 · 网格估计'
  this.area.setAttribute('aria-label','贴壁面积')
  this.coverage.setAttribute('aria-label','内壁覆盖率')
  track.min=0;track.max=1;track.setAttribute('aria-label','覆盖比例')
  label.className='wetReadout'
  label.innerHTML=icon('ChevronDown',13)
  label.append(select,units,this.area,track,this.coverage)
  this.parent.append(label)
  const row=document.createElement('div'),items=document.createElement('div')
  row.className='param choices'
  row.innerHTML='<label>液面重建</label>'
  row.title='可以在同一帧切换。约束法用粒子体积与质心校正液面，原始核只按局部密度提取。'
  items.setAttribute('role','group')
  items.setAttribute('aria-label','液面重建')
  for(const [i,name] of ['体积与质心','原始核'].entries()){
   const button=document.createElement('button')
   button.type='button';button.textContent=name
   button.onclick=()=>{view.field?.tank?.fit(i===0);refresh()}
   this.variants.push(button);items.append(button)
  }
  row.append(items)
  this.relative.setAttribute('aria-label','液面网格体积偏差')
  this.offset.setAttribute('aria-label','液面网格质心偏差')
  const out=this.readout
  out.className='fitReadout'
  out.append('ΔV',this.relative,'Δ质心',this.offset)
  const section=document.createElement('button')
  section.id='waterSection';section.type='button'
  section.innerHTML=icon('ScanLine',16)+'剖面对照'+icon('ArrowUpRight',14)
  section.title='用当前帧比较接触线、液下气隙和水层厚度'
  this.group.append(row,out)
  const actions=document.createElement('div')
  actions.className='waterActions'
  this.studies.id='wetStudy';this.studies.type='button'
  this.studies.innerHTML=icon('ChartSpline',16)+'实测对照'+icon('ArrowUpRight',14)
  this.studies.title='外接水浴中玻璃板与 PTFE 涂层板之间的毛细上升实验'
  const optical=document.createElement('button')
  optical.type='button';optical.id='throughGlass'
  optical.innerHTML=icon('Waypoints',16)+'光路'+icon('ArrowUpRight',14)
  optical.title='从玻璃外表面逐段追踪，核对液面接触线'
  actions.append(section,optical,this.studies)
  this.tools.append(this.group,actions)
 }
 update(){
  const v=this.view,tank=v.field?.tank,e=this.parent,shown=v.mode==='wet'&&!!tank
  const n=tank?.particles
  this.tools.hidden=!tank||!(tank.water.visible||shown||tank.net.spec.capillary)
  this.group.hidden=!n
  this.studies.hidden=!tank?.net.spec.capillary
  if(!this.studies.hidden){
   const dynamic=!!tank?.net.spec.capillary?.column
   const title=dynamic?'小槽接触线、网格收敛与一米槽实测频率':'外接水浴中玻璃板与 PTFE 涂层板之间的毛细上升实验'
   if(this.studies.title!==title){
    this.studies.title=title
    this.studies.innerHTML=icon('ChartSpline',16)+(dynamic?'水波对照':'实测对照')+icon('ArrowUpRight',14)
   }
  }
  if(n&&!this.tools.hidden&&n.stats){
   const a=n.stats,excess=Math.abs(a.relative)>.001||a.centroidError>n.spec.pitch*.02
   this.variants.forEach((b,i)=>b.setAttribute('aria-pressed',String(n.fit===(i===0))))
   this.relative.value=(a.relative*100).toFixed(4).replace(/^-0\.0000$/,'0.0000')+'%'
   this.offset.value=(a.centroidError*1000).toFixed(3)+' mm'
   this.readout.title='显示网格相对粒子体积的有符号偏差与质心距离。'+(n.fit?'校正 '+a.iterations+' 次，'+n.support.count+' 个粒子连通组。'+(n.usingWasm?'Rust / WASM。':'TypeScript。'+(n.fallback??'')):'局部密度场。')+(excess?'体积差超过 0.1% 或质心相距超过粒距的 2%。':'')
   this.readout.classList.toggle('caution',excess)
  }
  e.classList.toggle('wetlegend',shown)
  if(!shown||!tank)return false
  const {area,total,volume}=tank.wet
  const ratio=total?area/total:0
  this.select.value=String(tank.face)
  const micro=!!tank.net.spec.capillary
  const open=micro&&!tank.net.spec.capillary?.column
  this.select.options[4].hidden=open
  this.select.options[4].disabled=open
  this.area.value=micro?(area*1e6).toFixed(2)+' mm²':area.toFixed(4)+' m²'
  this.coverage.value=(ratio*100).toFixed(1)+'%'
  this.track.value=ratio
  const areaText=micro?(total*1e6).toFixed(2)+' mm²':total.toFixed(4)+' m²'
  const amount=micro?(1e6*volume).toFixed(4)+' mL':(1000*volume).toFixed(2)+' L'
  e.title='青色为与内表面共面的重建网格，亮线为轮廓。所选总面积 '+areaText+'。网格体积 '+amount+'。求解体积见测量通道。'
  if(e.hidden){e.hidden=false;v.resize()}
  return true
 }
}
