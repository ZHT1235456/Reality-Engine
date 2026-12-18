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
 }
 update(){
  const v=this.view,tank=v.field?.tank,e=this.parent,shown=v.mode==='wet'&&!!tank
  e.classList.toggle('wetlegend',shown)
  if(!shown||!tank)return false
  const {area,total,volume}=tank.wet
  const ratio=total?area/total:0
  this.select.value=String(tank.face)
  this.area.value=area.toFixed(4)+' m²'
  this.coverage.value=(ratio*100).toFixed(1)+'%'
  this.track.value=ratio
  e.title='青色为与内表面共面的重建网格，亮线为轮廓。可选总面积 '+total.toFixed(4)+' m²。当前重建体积 '+(1000*volume).toFixed(2)+' L。此估计不能用于替代粒子质量和体积。'
  if(e.hidden){e.hidden=false;v.resize()}
  return true
 }
}
