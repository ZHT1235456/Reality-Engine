import {fieldTrials} from '../experiments/trials.ts'
import {btn,el,icon,sceneIcons,type Icon} from './layout.ts'
import {catalog} from '../experiments/catalog.ts'
import type {Experiment} from '../experiments/lab.ts'

const spaces=['sim','cad','sense','data'] as const
type Space=typeof spaces[number]
const icons:Record<string,Icon>={beacons:'ScanLine',gnss:'Orbit',outlier:'Crosshair',ranging:'ScanLine',patch:'Layers3',breachPort:'Waves',gust:'Wind',pulse:'Wind',kick:'Move3d',jump:'ArrowUpFromLine',off:'Power',impulse:'Move3d',fail:'Unplug',restore:'PlugZap',land:'ArrowDownToLine',takeoff:'ArrowUpFromLine',stop:'Power',coast:'Route',restart:'Play',resume:'Play'}
export function renderCommands(d:Experiment,act:(k:string,v:number)=>boolean){
 const box=el('commands')
 box.innerHTML=(d.commands??[]).map((c,i)=>{
  const symbol=c.id==='opHold'?c.arg?'Pause':'Play':c.id==='opAbort'?'SquareStack':c.id==='blackout'?c.arg?'Unplug':'PlugZap':c.id==='cutoff'?c.arg?'Power':'Play':icons[c.id]??'Plus'
  return btn('cmd'+i,symbol,c.name,c.name)
 }).join('')
 d.commands?.forEach((c,i)=>el('cmd'+i).onclick=()=>act(c.id,c.arg))
}

export function createWorkspace(switchTo:(id:string)=>void,refresh:()=>void){
 const host=el('workspace'),panel=el('right'),library=el<HTMLDialogElement>('browser'),find=el<HTMLInputElement>('findScene')
 let space:Space='sim',active:Experiment,expanded=false
 function change(to:Space){
  if(host.classList.contains('full'))el('full').click()
  if(to==='sense'&&el('senseSpace').hidden)return
  space=to;host.dataset.space=space
  for(const k of spaces){
   el(k+'Space').classList.toggle('active',k===space)
   el(k+'Space').setAttribute('aria-pressed',String(k===space))
  }
  fold(space==='sim'&&compact.matches)
  refresh()
 }
 function fold(collapsed:boolean){
  host.classList.toggle('folded',collapsed)
  panel.inert=collapsed
  el('rightPanel').setAttribute('aria-expanded',String(!collapsed))
 }
 const compact=window.matchMedia('(max-width:879px)')
 compact.addEventListener('change',e=>fold(e.matches))
 for(const k of spaces)el(k+'Space').onclick=()=>change(k)
 for(const key of ['hideTuning','hideTree','hideMetrics'])el(key).onclick=()=>fold(true)
 el('rightPanel').onclick=()=>fold(false)
 el('hideAnalysis').onclick=()=>change('sim')
 el('chartToggle').onclick=()=>change(space==='data'?'sim':'data')
 const extend=()=>{
  const b=el('expandParams'),n=el('parameters').childElementCount||active.inputs.length
  b.setAttribute('aria-expanded',String(expanded))
  panel.classList.toggle('expanded',expanded)
  b.innerHTML='<span>'+(expanded?'仅常用参数':'全部参数与求解器')+'</span>'+(expanded?'':'<small>'+n+'</small>')+icon(expanded?'ChevronUp':'ChevronDown',15)
 }
 el('expandParams').onclick=()=>{expanded=!expanded;extend()}
 const renderLibrary=()=>{
  const query=find.value.trim().toLowerCase().split(/\s+/)
  const hits=catalog.filter(d=>{
   const t=fieldTrials[d.id],extra=d.platform?' 单机 长程任务 '+fieldTrials[d.platform].title+' '+fieldTrials[d.platform].label+(d.platform==='quadruped'?' 机器狗':''):t?'外场 '+t.label+' '+t.title+' '+t.description+(d.id==='quadruped'?' 机器狗':''):''
   return query.every(k=>(d.name+' '+d.id+' '+d.description+' '+d.category+' '+extra).toLowerCase().includes(k))
  })
  const featured=['uav','usv','ugv','quadruped','humanoid'].filter(id=>hits.some(d=>d.id===id))
  const board=featured.length?'<div class="fieldTitle">外场实验</div><div class="fieldStrip">'+featured.map(id=>{
   const t=fieldTrials[id]
   return '<button type="button" id="field-'+id+'" aria-label="进入'+t.label+' · '+t.title+'"><img src="/field/'+id+'.jpg" alt=""><span>'+t.label+'</span><small>'+t.title+'</small></button>'
  }).join('')+'</div>':''
  const families=[
   ['运动与碰撞',['drop','projectile','elastic','stack','wall','incline','rotor','hertz']],
   ['振动与传动',['pendulum','double','spring','gears','spin','absorber']],
   ['飞行基础',['takeoff','prop','landing']],
   ['水槽与界面',['fluid','vof','gate','wetting','capwave']]
  ] as const
  const compact=!find.value.trim()
  const grouped=new Set<string>(families.flatMap(([,ids])=>[...ids]))
  const list=hits.filter(d=>!featured.includes(d.id)&&(!compact||!grouped.has(d.id)))
  const cards=(items:Experiment[])=>'<div class="sceneList">'+items.map(d=>
   btn('scene-'+d.id,sceneIcons[d.platform??d.id]??'Box',d.name,d.name+'<small>'+(d.platform?'单机':d.hz+' Hz')+'</small>',d===active?'chosen':'')).join('')+'</div>'
  const groups=[...new Set(list.map(d=>d.category))].sort((a,b)=>['单机长程任务','多机编队'].indexOf(b)-['单机长程任务','多机编队'].indexOf(a))
  const bundles=compact?'<div class="category">基础实验</div>'+families.map(([title,ids])=>{
   const items=hits.filter(d=>(ids as readonly string[]).includes(d.id))
   return '<details class="family" '+(items.includes(active)?'open':'')+'><summary>'+title+'<small>'+items.length+' 项</small></summary>'+cards(items)+'</details>'
  }).join(''):''
  el('nexp').textContent=String(hits.length)
  el('library').innerHTML=board+groups.map(name=>'<div class="category">'+name+'</div>'+cards(list.filter(d=>d.category===name))).join('')+bundles||'<p>没有匹配的实验</p>'
  el('library').scrollTop=0
  for(const id of featured)el('field-'+id).onclick=()=>{
   library.close()
   if(space!=='sim')change('sim')
   switchTo(id)
  }
  for(const d of hits)if(!featured.includes(d.id))el('scene-'+d.id).onclick=()=>{
   library.close()
   if(d.platform&&space!=='sim')change('sim')
   if(active!==d)switchTo(d.id)
  }
 }
 const showLibrary=()=>{
  if(library.open){library.close();return}
  find.value='';renderLibrary();library.showModal();find.focus()
  el('library').scrollTop=0
 }
 find.oninput=renderLibrary
 library.onkeydown=e=>{
  if(e.isComposing||!['Enter','ArrowDown','ArrowUp'].includes(e.key))return
  const entries=Array.from(el('library').querySelectorAll('button'))
  if(!entries.length)return
  if(e.key==='Enter'){
   if(document.activeElement===find){e.preventDefault();entries[0].click()}
  }else{
   e.preventDefault()
   const i=entries.indexOf(document.activeElement as HTMLButtonElement)
   if(e.key==='ArrowUp'&&i===0)find.focus()
   else entries[(i+(e.key==='ArrowUp'?(i===-1?0:-1):1)+entries.length)%entries.length].focus()
  }
 }
 el('leftPanel').onclick=showLibrary
 el('closeLibrary').onclick=()=>library.close()
 for(const d of document.querySelectorAll('dialog'))d.addEventListener('click',e=>{
  if(e.target!==d)return
  const r=d.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()
 })
 window.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.code==='KeyK'&&!el<HTMLDialogElement>('dialog').open&&!el<HTMLDialogElement>('projectDialog').open){
   e.preventDefault();showLibrary()
  }
 })
 return {change,library,extend,setup:(d:Experiment)=>{
  if(d!==active){
   expanded=false
   panel.querySelector('.controls')!.scrollTop=0
   el('values').scrollTop=0
   el('objects').scrollTop=0
  }
  active=d;extend()
  const instrument=!!d.sensors
  el('senseSpace').hidden=!instrument
  if(!instrument&&space==='sense'){
   space='sim';host.dataset.space=space
   el('senseSpace').classList.remove('active');el('simSpace').classList.add('active')
   el('simSpace').setAttribute('aria-pressed','true');el('senseSpace').setAttribute('aria-pressed','false')
   fold(compact.matches)
  }
  el('sceneIndex').textContent='EXP '+String(catalog.findIndex(item=>item.id===d.id)+1).padStart(2,'0')
  el('category').textContent=d.category
  const machines:Record<string,string>={clearance:'F-116',shoal:'M-140S',trail:'K-12',stair:'H-24',absorber:'T-380',spin:'Q-470',thermal:'4S-33',endurance:'Q-470',aerial:'Q-470',survey:'R-620',uav:'Q-470',takeoff:'Q-470',landing:'Q-470',ugv:'R-620',usv:'M-140',quadruped:'K-12',humanoid:'H-24'}
  const platform=d.id==='workcell'?d.project?.format??'M-475':machines[d.platform??d.id]??''
  el('platform').textContent=platform
  el('title').textContent=d.name;el('desc').textContent=platform?d.description.replace(platform,'').replace(/^[ /·]+/,''):d.description
  el('nchannels').textContent=String(d.channels.length)
  el('nbody').textContent=String(d.inputs.length)
 }}
}
