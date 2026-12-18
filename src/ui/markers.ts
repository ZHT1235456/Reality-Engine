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
  if(id==='clearance'){
   marks.push({id:'probe',part:'测量球',title:'高度',signal:'height',unit:'mm',digits:2,side:1})
  }else if(id==='workcell'&&!l.def.project){
   marks.push({id:'link2',part:'肩轴电机',title:'肩摆',signal:'axis2',unit:'°',digits:1,side:-1},{id:'link4',part:'测量球',title:'距目标',signal:'gap',unit:'mm',digits:2,side:1})
  }else if(id==='absorber'){
   marks.push({id:'fixture',part:'端部质量 · 传感器',title:'主梁',signal:'dynamic',unit:'mm',digits:3},
    {id:'fixture',part:'右配重 · 质量套',title:'横臂',signal:'absorber',unit:'mm',digits:3},
    {id:'fixture',part:'压紧夹具 · 上钳口',title:'梁根',signal:'root',unit:'MPa',digits:2})
  }else if(id==='spin'){
   marks.push({id:'stand',part:'转子 2 · 自锁螺帽',title:'M02',signal:'rpm',unit:'rpm',digits:0},
    {id:'stand',part:'固支夹具 · 锁紧盖',title:'管根',signal:'stress',unit:'MPa',digits:2})
  }else if(id==='aerial'){
   marks.push({id:'quad',part:'扫描与定位套件 · 测距光窗',title:'LiDAR',signal:'laserHits',unit:'点',digits:0},
    {id:'quad',part:'飞控与导航 · GNSS 陶瓷天线',title:'定位',signal:'estError',unit:'m',digits:3})
  }else if(id==='endurance'){
   marks.push({id:'quad',part:'电池与供电 · 4S 3300 mAh',title:'母线',signal:'voltage',unit:'V',digits:2},
    {id:'quad',part:'转子 1 · 自锁螺帽',title:'M01',signal:'rpm0',unit:'rpm'})
  }else if(id==='thermal'){
   for(const i of [0,3])marks.push({id:'pack',part:'软包电芯 0'+(i+1)+' · 卷芯',title:'C0'+(i+1),signal:'cellT'+i,unit:'°C',digits:2})
  }else if(id==='uav'||id==='takeoff'){
   for(const i of [0,2])marks.push({id:'quad',part:'转子 '+(i+1)+' · 自锁螺帽',title:'M0'+(i+1),signal:'rpm'+i,unit:'rpm'})
  }else if(id==='shoal'){
   marks.push({id:'ship',part:'声学测深阵列 · 收发阵面',title:'回波',signal:'beams',unit:'束',digits:0},
    {id:'ship',part:'观测桅杆 · 雷达视窗',title:'LiDAR',signal:'laserHits',unit:'点',digits:0})
  }else if(id==='usv'){
   marks.push({id:'ship',part:'左舷甲板 · 旋锁盖 1',title:'左舷',signal:'port',unit:'L',digits:2},
    {id:'ship',part:'右舷甲板 · 旋锁盖 1',title:'右舷',signal:'starboard',unit:'L',digits:2})
  }else if(id==='ugv'){
   for(const i of [1,3])marks.push({id:'wheel'+i,title:i===1?'右前':'右后',signal:'load'+i,unit:'N',digits:1})
  }else if(id==='trail'||id==='stair'){
   marks.push({id:l.rig.sensors!.config.host,part:'扇扫测距 · 光窗',title:'测距',signal:'laserHits',unit:'点',digits:0})
   marks.push(id==='trail'?{id:'link12',title:'后膝',signal:'knee3',unit:'N·m',digits:1}:{id:'link4',title:'左膝',signal:'knee0',unit:'N·m',digits:1})
  }else if(id==='quadruped'){
   for(const i of [1,3])marks.push({id:'link'+(3*i+3),title:i===1?'前膝':'后膝',signal:'knee'+i,unit:'N·m',digits:1})
  }else if(id==='humanoid'){
   marks.push({id:'link4',title:'左膝',signal:'knee0',unit:'N·m',digits:1},{id:'link10',title:'右膝',signal:'knee1',unit:'N·m',digits:1})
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
  const {width:w,height:h}=v.bounds
  const visible=this.enabled&&host.dataset.space==='sim'&&!host.classList.contains('full')&&w>=1000&&h>=590&&['solid','xray','wire'].includes(v.mode)&&!v.selected
  const point=new T.Vector3(),placed:{x:number;y:number}[]=[]
  const edge=host.classList.contains('folded')?w-46:v.bounds.right-10
  for(const e of this.entries){
   const value=f.values[e.signal]
   if(!visible||!Number.isFinite(value)||!e.object.visible||!v.objects.get(e.id)?.visible){if(!e.node.hidden)e.node.hidden=true;continue}
   const assembly=v.lab.rig.assemblies?.[e.id]
   if(assembly&&!e.part&&e.id.startsWith('link'))e.object.localToWorld(point.set(...assembly.props.center).negate())
   else e.object.getWorldPosition(point)
   if(e.id.startsWith('wheel'))point.add(new T.Vector3(0,0,.043).applyQuaternion(e.object.quaternion))
   point.project(v.camera)
   if(Math.abs(point.z)>1){e.node.hidden=true;continue}
   const x=Math.round((point.x+1)*.5*w),y=Math.round((1-point.y)*.5*h)
   const sides=x>=w*.49?[true,false]:[false,true],rows=y>h*.51?[true,false]:[false,true]
   const position=sides.flatMap(right=>rows.map(down=>({right,down,a:right?x+49:x-152,b:down?y+18:y-42})))
     .find(({a,b})=>a>=Math.min(w*.16,197)&&a+110<=edge&&b>=82&&b<h-195&&!placed.some(p=>Math.abs(a-p.x)<125&&Math.abs(b-p.y)<34))
   if(!position){e.node.hidden=true;continue}
   const {a,b,right,down}=position
   placed.push({x:a,y:b})
   e.node.classList.toggle('down',down)
   e.node.classList.toggle('left',!right)
   e.node.style.transform='translate3d('+a+'px,'+b+'px,0)'
   const label=format(value,e.digits??0)
   if(e.value.textContent!==label)e.value.textContent=label
   if(e.node.hidden)e.node.hidden=false
  }
 }
}
