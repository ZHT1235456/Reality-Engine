import * as T from 'three'
import type {Lab} from '../experiments/lab.ts'
import type {Viewport} from '../view/viewport.ts'
import {el} from './layout.ts'
import {format} from './plot.ts'

export type Mark={id:string;part?:string;title:string;signal:string;unit:string;digits?:number;side?:number}
type Entry=Mark&{object:T.Object3D;node:HTMLButtonElement;value:HTMLElement}
/** Labels follow rendered CAD anchors, including released members and exploded parts. */
export class Markers{
 enabled=true;entries:Entry[]=[];view:Viewport
 constructor(v:Viewport){this.view=v}
 bind(l:Lab){
  this.entries=[];el('markers').replaceChildren()
  const marks:Mark[]=[]
  const id=l.def.id
  if(id==='uav'||id==='takeoff'){
   for(const i of [0,2])marks.push({id:'quad',part:'转子 '+(i+1)+' · 自锁螺帽',title:'M0'+(i+1),signal:'rpm'+i,unit:'rpm'})
  }else if(id==='ugv'){
   for(const i of [1,3])marks.push({id:'wheel'+i,title:i===1?'右前':'右后',signal:'load'+i,unit:'N',digits:1})
  }else if(id==='landing'){
   for(const i of [0,2])marks.push({id:'strut'+i,title:'支柱 0'+(i+1),signal:'normal'+i,unit:'N',digits:1})
  }
  for(const m of marks){
   const object=m.part?this.view.cad.get(m.id)?.entries.find(e=>e.part.name===m.part)?.mesh:this.view.objects.get(m.id)
   if(!object)continue
   const node=document.createElement('button')
   node.className='callout';node.title='检查 · '+(m.part??m.title)
   node.innerHTML='<span>'+m.title+'</span><strong></strong><small>'+m.unit+'</small><svg aria-hidden="true" viewBox="0 0 51 42"><path d="M1 41 31 11H51"/><circle cx="2" cy="40" r="3"/></svg>'
   node.onclick=()=>this.view.onPick?.(m.id,m.part)
   el('markers').append(node)
   this.entries.push({...m,object,node,value:node.querySelector('strong')!})
  }
  el('labels').hidden=!this.entries.length&&!this.view.azimuth
 }
 draw(){
  const v=this.view,f=v.lastFrame,host=el('workspace')
  if(!f)return
  const w=v.host.clientWidth,h=v.host.clientHeight
  const visible=this.enabled&&host.dataset.space==='sim'&&!host.classList.contains('full')&&w>=1000&&h>=590&&['solid','xray','wire'].includes(v.mode)&&!v.selected
  const point=new T.Vector3()
  const edge=host.classList.contains('folded')?w-46:el('right').getBoundingClientRect().left-10
  for(const e of this.entries){
   const value=f.values[e.signal]
   e.node.hidden=true
   if(!visible||!Number.isFinite(value)||!e.object.visible||!v.objects.get(e.id)?.visible)continue
   e.object.getWorldPosition(point)
   if(e.id.startsWith('wheel'))point.add(new T.Vector3(0,0,.043).applyQuaternion(e.object.quaternion))
   point.project(v.camera)
   if(Math.abs(point.z)>1)continue
   const x=Math.round((point.x+1)*.5*w),y=Math.round((1-point.y)*.5*h),right=x>=w*.49
   const down=y>h*.51
   const a=right?x+49:x-152,b=down?y+18:y-42
   if(a<Math.min(w*.16,197)||a+110>edge||b<82||b>h-195)continue
   e.node.classList.toggle('down',down)
   e.node.classList.toggle('left',!right)
   e.node.style.transform='translate3d('+a+'px,'+b+'px,0)'
   e.value.textContent=format(value,e.digits??0)
   e.node.hidden=false
  }
 }
}
