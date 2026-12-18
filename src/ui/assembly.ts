import {el,btn,icon} from './layout.ts'
import type {Viewport} from '../view/viewport.ts'
import type {Lab} from '../experiments/lab.ts'
import type {Component} from '../geometry/assembly.ts'
const basis={density:'按密度计算',design:'设计质量',visual:'仅外观',aggregate:'连杆声明整体惯性，单件质量未知',unknown:'未取得闭壳，质量未知',envelope:'外包盒质量估算'}
type Pick=(id:string,part?:string)=>void
export function assemblyCsv(lab:Lab){
 const lines=['body,group,name,material,geometry,basis,mass_kg,volume_m3,cx_m,cy_m,cz_m,Ixx,Ixy,Ixz,Iyx,Iyy,Iyz,Izx,Izy,Izz']
 for(const [id,m] of Object.entries(lab.rig.assemblies??{}))for(const p of m.parts){
  lines.push([id,p.group,p.name,p.material,p.stock.kind,p.basis,p.props.mass,p.volume,...p.props.center,...p.props.inertia].map(x=>'"'+String(x).replace(/^([=+@-])/u,mark=>typeof x==='string'?"'"+mark:mark).replaceAll('"','""')+'"').join(','))
 }
 return lines.join('\r\n')+'\r\n'
}
function visibility(view:Viewport,name:string,refresh:()=>void){
 const e=document.createElement('button')
 const update=()=>{
  e.innerHTML=icon(view.hiddenParts.has(name)?'EyeOff':'Eye',14)
  e.title=(view.hiddenParts.has(name)?'显示':'隐藏')+' · '+name
  e.setAttribute('aria-label',e.title)
 }
 update()
 e.onclick=ev=>{
  ev.preventDefault();ev.stopPropagation()
  if(view.hiddenParts.has(name))view.hiddenParts.delete(name);else view.hiddenParts.add(name)
  update();refresh()
 }
 return e
}
export function mountAssembly(view:Viewport,lab:Lab,select:Pick,refresh:()=>void){
 const host=el('objects')
 host.parentElement!.classList.toggle('with-cad',!!view.cad.size)
 if(!view.cad.size)return
 const strip=document.createElement('div')
 strip.className='cadTools'
 strip.innerHTML=btn('covers','EyeOff','隐藏外壳','外壳')+btn('section','ScanLine','纵向剖切','剖切')+
 btn('explode','Move3d','爆炸装配图','展开')+'<label class="spread" hidden>间距 <input type="range" aria-label="装配展开量" min="0" max="1.6" step=".02" value=".6"></label>'
 host.prepend(strip)
 const range=strip.querySelector('input')!
 el('covers').onclick=()=>{view.cut=el('covers').classList.toggle('active');refresh()}
 el('section').onclick=()=>{view.section=el('section').classList.toggle('active');refresh()}
 el('explode').onclick=()=>{
  const active=el('explode').classList.toggle('active')
  range.parentElement!.hidden=!active;view.explode=active?range.valueAsNumber:0
  refresh()
  view.select('');view.orient(active?'focus':'home');select('')
 }
 range.oninput=()=>{view.explode=range.valueAsNumber;refresh()}
 let total=0
 for(const [id,model] of Object.entries(lab.rig.assemblies??{})){
  total+=model.parts.length
  const tree=document.createElement('div')
  tree.className='assembly'
  el('row-'+id).after(tree)
  for(const group of model.groups){
   const parts=model.parts.filter(p=>p.group===group)
   const d=document.createElement('details'),title=document.createElement('summary')
   title.innerHTML=icon('ChevronDown',13)+'<span></span><small>'+parts.length+'</small>'
   title.querySelector('span')!.textContent=group
   title.append(visibility(view,group,refresh));d.append(title)
   for(const p of parts){
    const r=document.createElement('div'),button=document.createElement('button')
    r.className='partRow';button.textContent=p.name.replace(group+' · ','');button.title=p.name
    button.dataset.body=id;button.dataset.part=p.name
    button.onclick=()=>select(id,p.name)
    button.ondblclick=()=>view.orient('focus')
    r.append(button,visibility(view,p.name,refresh));d.append(r)
   }
   tree.append(d)
  }
 }
 el('nbody').textContent=total+' 件'
}
function dimensions(part:Component){
 const s=part.stock
 const mm=(t:number)=>String(+((t*1000).toFixed(2)))
 switch(s.kind){
  case 'ball':return 'Φ'+mm(2*s.r)
  case 'block':return s.size.map(mm).join(' × ')
  case 'tube':return 'Φ'+mm(2*s.r)+(s.inner?' / '+mm(2*s.inner):'')+' × '+mm(s.length)
  case 'skin':return '截面放样 · '+s.skin.faces.length+' 面'
  case 'plate':return '厚 '+mm(s.thickness)
  case 'lathe':return 'Ø '+mm(2*Math.max(...s.profile.map(v=>v[0])))
  case 'blade':return 'R '+mm(s.sections.at(-1)![0])
  case 'wire':return 'Φ'+mm(2*s.r)
 }
}
export function showComponent(view:Viewport,id:string,name:string,select:Pick,refresh:()=>void){
 const strip=el('component'),part=view.cad.get(id)?.entries.find(e=>e.part.name===name)?.part
 for(const row of document.querySelectorAll<HTMLButtonElement>('.partRow button[data-part]')){
  const active=row.dataset.body===id&&row.dataset.part===name
  row.classList.toggle('selected',active)
  if(active){
   row.closest('details')!.open=true
   row.scrollIntoView({block:'nearest'})
  }
 }
 strip.hidden=!part
 if(!part)return
 strip.innerHTML='<div><strong></strong><small></small></div>'+btn('focusPart','Focus','聚焦部件')+btn('hidePart','EyeOff','隐藏部件')+btn('clearPart','X','取消部件选择')
 strip.querySelector('strong')!.textContent=part.name
 strip.querySelector('small')!.textContent=part.material+'  ·  '+dimensions(part)+' mm  ·  '+(['unknown','aggregate'].includes(part.basis)?basis[part.basis]:(1000*part.props.mass).toFixed(2)+' g')
 strip.title=basis[part.basis]
 el('focusPart').onclick=()=>view.orient('focus')
 el('hidePart').onclick=()=>{
  const rows=[...document.querySelectorAll<HTMLButtonElement>('.partRow button[data-part]')]
  const button=rows.find(b=>b.dataset.body===id&&b.dataset.part===name)
  const eye=button?.nextElementSibling as HTMLButtonElement|undefined
  if(!view.hiddenParts.has(name))eye?.click()
  select('');refresh()
 }
 el('clearPart').onclick=()=>select('')
}
