import {el} from './layout.ts'
import type {Viewport} from '../view/viewport.ts'
import type {Frame} from '../experiments/lab.ts'

export class VolumeTools{
 panel=el('volumeTools')
 slice=el<HTMLSelectElement>('volumeSlice')
 split=el<HTMLButtonElement>('volumeSplit')
 peak=el<HTMLButtonElement>('volumePeak')
 point=el('volumePoint')
 view:Viewport
 constructor(v:Viewport,refresh:()=>void){
  this.view=v
  v.onCell=i=>{
   const u=v.field?.volume
   if(!u)return
   v.onPick?.('')
   u.node=u.node===i?-1:i
   refresh()
  }
  this.slice.onchange=()=>{
   const u=v.field!.volume!
   u.slice=Number(this.slice.value)
   if(!u.included(u.node))u.node=-1
   refresh()
  }
  this.split.onclick=()=>{
   const u=v.field!.volume!
   u.split=!u.split
   u.slice=0;this.slice.value='0'
   refresh()
  }
  this.peak.onclick=()=>{
   const u=v.field!.volume!,t=v.lastFrame!.field!.scalars.temperature
   let max=0
   for(let i=1;i<t.length;i++)if(t[i]>t[max])max=i
   u.node=max
   u.slice=1+Math.floor(max/u.spec.dims[0])%u.spec.dims[1]
   this.slice.value=String(u.slice)
   refresh()
  }
 }
 bind(){
  const u=this.view.field?.volume
  this.panel.hidden=true;this.point.hidden=true
  if(!u)return
  const {dims:[,ny],layers,gap}=u.spec
  this.split.hidden=!gap
  this.slice.replaceChildren(new Option('全部切片','0'))
  const n=ny/layers
  for(let j=ny-1;j>=0;j--)this.slice.add(new Option('0'+(1+Math.floor(j/n))+' · '+(j%n+1)+' / '+n,String(j+1)))
  this.slice.value='0'
 }
 update(f:Frame){
  const u=this.view.field?.volume
  this.panel.hidden=!u||!this.view.field?.group.visible
  if(!u||this.panel.hidden||!f.field)return
  this.split.classList.toggle('active',u.split&&!u.slice)
  this.split.setAttribute('aria-pressed',String(u.split&&!u.slice))
  const i=u.node
  this.point.hidden=i<0
  if(i<0)return
  const a=f.field.scalars
  this.point.textContent='电芯 0'+(u.layer(i)+1)+'　'+a.temperature[i].toFixed(2)+' °C　'+(a.watts[i]/1000).toFixed(2)+' kW/m³'
  const x=u.spec.center.map((o,k)=>((f.field!.x[i*3+k]-o)*1000).toFixed(2)).join(', ')
  this.point.title='局部坐标 ('+x+') mm  ·  电量 '+(100*a.fill[i]).toFixed(2)+'%'
 }
}
