import type {Lab} from '../experiments/lab.ts'
import {type Project,type ReadOptions,budgets} from '../exchange/model.ts'
import {ProjectHistory,type Selection} from '../exchange/history.ts'
import {metrology} from '../models/metrology.ts'
import {Preview} from '../view/engineering.ts'
import {btn,el,icon} from './layout.ts'
import {esc,fmt,editPart,info} from './part-editor.ts'

export type EditorHost={
 current:Lab;start:(model:Project|null,density:number)=>boolean|undefined
 save:(ext:string,text:string)=>void
}
const modes={import:'导入',part:'部件',joint:'连接',review:'检查'}
type Page=keyof typeof modes
const types=['stl','obj','step','stp','iges','igs','brep','brp','glb','gltf','urdf','mjcf','xml','zip','reality']
const accept=[...types,'mtl','bin'].map(t=>'.'+t).join(',')
export function engineering(host:EditorHost,files?:File[],page:Page='import'){
 const dialog=el<HTMLDialogElement>('projectDialog')
 if(dialog.open)return
 const current=host.current.rig.engineering
 let book=new ProjectHistory(current?.design??metrology(),host.current.p.density??2700)
 let demo=!host.current.def.project,parsed=false
 let chosen:File[]=[],worker:Worker|undefined,busy=false,cancel=0,documentId=0
 const original=book.current.document
 dialog.innerHTML='<div class="projectTop"><strong>'+icon('FileBox',19)+'工程模型</strong><div class="projectTabs">'+
  Object.entries(modes).map(([k,v])=>'<button data-mode="'+k+'">'+v+'</button>').join('')+'</div>'+
  '<div class="revision">'+btn('undoDesign','Undo2','撤销更改 · Ctrl Z')+btn('redoDesign','Redo2','重做更改 · Ctrl Y')+btn('closeDesign','X','关闭模型工作区')+'</div></div>'+
  '<div class="projectBody"><section class="projectViewer"><div id="displayDesign"></div><div class="viewHeading"><small id="formatDesign"></small><strong id="designTitle"></strong><span id="scaleDesign"></span></div>'+
  '<div class="detailBar">'+btn('alignDesign','Focus','重置模型视角')+btn('overlayDesign','Boxes','预览碰撞代理','碰撞体')+'</div>'+
  '<div id="propertySummary"></div></section><div class="designPane"><section class="scroll" id="editDesign"></section>'+
  '<section class="scroll" id="inputPane"><button id="openDesign">'+icon('FolderInput',29)+'<strong>选择或拖入模型</strong><span>支持同时选中主文件与依赖</span></button>'+
  '<input type="file" id="inputDesign" multiple hidden accept="'+accept+'"><div id="filePick" hidden></div>'+
  '<div class="paper"><b>支持的格式</b><div class="accept">'+['STEP','IGES','BREP','GLB','glTF','STL','OBJ','URDF','MJCF','ZIP','.reality'].map(n=>'<span>'+n+'</span>').join('')+'</div>'+
  '<p>本地解析，单次最多 96 MiB。外部网格、材质和二进制缓冲区请一起选中。</p></div>'+
  '<button id="flangeDesign">'+icon('FileBox',18)+'读取 F-116 法兰 · STEP'+icon('ArrowUpRight',15)+'</button>'+
  '<button id="demoDesign">'+icon('Boxes',18)+'使用 M-475 设计样机'+icon('ArrowUpRight',15)+'</button></section>'+
  '<output role="status" id="projectNotice" hidden></output></div></div>'+
  '<div class="projectBottom"><span id="designLimit"></span>'+btn('modelCheck','Download','导出几何与质量检查','检查报告')+btn('saveDesign','Save','保存可编辑工程','保存工程')+btn('runDesign','ArrowUpRight','进入装配实验','进入仿真','accent')+'</div>'
 dialog.showModal()
 const preview=new Preview(el('displayDesign'),s=>pick(s))
 const input=el<HTMLInputElement>('inputDesign'),panel=el('editDesign'),filePick=el('filePick')
 const notice=el('projectNotice'),overlay=el('overlayDesign')
 const bool=(id:string,v:boolean)=>el<HTMLButtonElement>(id).disabled=v
 const show=(text='',warn=false)=>{
  notice.hidden=!text;notice.classList.toggle('error',warn);notice.textContent=text
 }
 const tabs=[...dialog.querySelectorAll<HTMLButtonElement>('button[data-mode]')]
 const custom=()=>!demo||book.design!==original&&book.previous.length>0
 function draw(reload=false,reset=false){
  const d=book.design,r=book.compiled.report
  el('formatDesign').textContent=(custom()?d.format:'M-475')+'    /    '+d.basis+' UP'
  el('designTitle').textContent=d.name
  el('scaleDesign').textContent=r.bounds.hi.map((x,i)=>fmt((x-r.bounds.lo[i])*1000,5)).join(' × ')+' mm'
  el('propertySummary').innerHTML=[[d.links.length,'连杆'],[r.parts,'零件'],[r.contacts,'碰撞体'],[r.mass?fmt(r.mass,6):'—','已知质量 / kg']].map(([a,b])=>'<span><strong>'+a+'</strong><small>'+b+'</small></span>').join('')
  el('designLimit').textContent=(!r.dynamic?'仅静态检查':!r.release?'需固定根体':r.warnings.length?r.warnings.length+' 项提示':'可建立刚体')+'   ·   '+(r.triangles?r.triangles.toLocaleString()+' 源三角面':'解析几何')
  el('designLimit').classList.toggle('warning',!r.release||r.warnings.length>0)
  bool('undoDesign',!book.previous.length||busy);bool('redoDesign',!book.following.length||busy)
  for(const tab of tabs){tab.setAttribute('aria-pressed',String(tab.dataset.mode===page));tab.disabled=busy}
  panel.hidden=page==='import';el('inputPane').hidden=page!=='import'
  if(page==='part'||page==='joint')editPart(panel,book,page,mutate)
  if(page==='review')panel.innerHTML=info(book)
  if(reload)preview.load(book.compiled,reset)
  const select=page==='part'?book.choice:undefined
  preview.select(select)
  if(select&&preview.visible!==(select.side==='collision'))toggle()
 }
 function change(p:Page){
  show();page=p;panel.scrollTop=0;draw()
 }
 function pick(s:Selection){
  if(busy)return
  book.select(s.link,s.side,s.index)
  change('part')
 }
 function mutate(action:()=>void){
  const old=book.design
  try{action();show()}catch(e){show(e instanceof Error?e.message:String(e),true)}
  draw(old!==book.design)
 }
 function toggle(){
  preview.overlay(!preview.visible);overlay.setAttribute('aria-pressed',String(preview.visible))
 }
 function setBusy(v:boolean){
  busy=v
  for(const id of ['modelCheck','saveDesign','runDesign','demoDesign','flangeDesign','openDesign'])bool(id,v)
  draw()
 }
 function stop(){
  clearTimeout(cancel);documentId++;worker?.terminate();worker=undefined
 }
 function request(list:File[]){
  stop()
  if(busy)setBusy(false)
  chosen=list;change('import')
  filePick.hidden=true;parsed=false
  const size=list.reduce((u,f)=>u+f.size,0)
  if(!list.length)return
  if(size>budgets.total||list.length>budgets.files){show('需要拆分文件，单次上限 96 MiB、512 个文件。',true);return}
  const models=list.filter(f=>types.includes(f.name.split('.').at(-1)!.toLowerCase()))
  if(!models.length){show('请选择支持的工程格式。',true);return}
  const main=models.findIndex(f=>/\.(urdf|xml|mjcf|gltf|reality)$/i.test(f.name))
  const select=(id:string,label:string,opts:string[])=>'<label class="designField"><span>'+label+'</span><div><select id="'+id+'">'+opts.map(n=>'<option>'+esc(n)+'</option>').join('')+'</select>'+icon('ChevronDown',13)+'</div></label>'
  filePick.hidden=false
  filePick.innerHTML='<b>'+list.length+' 个文件 · '+fmt(size/1024**2,4)+' MiB</b>'+
    select('entryDesign','主文件',models.map(f=>f.name))+select('unitDesign','无量纲单位',['自动','mm','m','cm','inch'])+
    select('upDesign','源坐标向上',['自动','Y','Z'])+
    '<label class="designField"><span>目标弦偏差</span><div><input type="number" id="tessDesign" min="0.001" max="1000" step="0.01" value="0.1"><small>mm</small></div></label>'+
    '<button id="decodeDesign">'+icon('ScanSearch',16)+'<span>读取并检查</span></button>'
  const mainFile=el<HTMLSelectElement>('entryDesign')
  mainFile.selectedIndex=Math.max(0,main)
  const update=()=>{
   const ext=mainFile.value.split('.').at(-1)!.toLowerCase()
   el('tessDesign').closest('label')!.hidden=!['step','stp','iges','igs','brp','brep'].includes(ext)
   el('unitDesign').closest('label')!.hidden=!['stl','obj','brp','brep'].includes(ext)
   el('upDesign').closest('label')!.hidden=ext==='reality'
  }
  mainFile.onchange=update;update()
  el('decodeDesign').onclick=()=>{if(busy){stop();setBusy(false);show('已取消读取');el('decodeDesign').querySelector('span')!.textContent='读取并检查'}else void decode()}
  if(models.length===1||main>=0)void decode()
 }
 async function decode(){
  const selection=(id:string)=>{
   const u=el<HTMLSelectElement>(id)
   return u.selectedIndex?u.value:undefined
  }
  const options:ReadOptions={entry:el<HTMLSelectElement>('entryDesign').value,up:selection('upDesign') as ReadOptions['up'],unit:selection('unitDesign') as ReadOptions['unit'],deflection:el<HTMLInputElement>('tessDesign').valueAsNumber*.001}
  stop()
  const token=documentId
  el('decodeDesign').querySelector('span')!.textContent='取消读取'
  setBusy(true);show('正在本机解码并检查几何…')
  function finish(data:{design?:Project;error?:string}){
   if(token!==documentId||!dialog.open)return
   stop()
   el('decodeDesign').querySelector('span')!.textContent='重新读取'
   setBusy(false)
   if(data.error||!data.design){show(data.error||'模型无效',true);return}
   try{
    book=new ProjectHistory(data.design)
    parsed=true;demo=false
    page='review';panel.scrollTop=0;draw(true,true);show()
   }catch(e){show(String(e),true)}
  }
  try{
   const sources=await Promise.all(chosen.map(async f=>({name:f.name,bytes:new Uint8Array(await f.arrayBuffer())})))
   if(token!==documentId)return
   worker=new Worker(new URL('../exchange/worker.ts',import.meta.url),{type:'module'})
   worker.onmessage=e=>finish(e.data)
   worker.onerror=e=>finish({error:e.message||'转换器异常，请检查模型和输入格式。'})
   worker.postMessage({files:sources,options},sources.map(f=>f.bytes.buffer))
   cancel=window.setTimeout(()=>finish({error:'解析超过 120 秒，请拆分模型或放宽弦偏差。'}),120000)
  }catch(e){finish({error:String(e)})}
 }
 for(const tab of tabs)tab.onclick=()=>change(tab.dataset.mode as Page)
 el('undoDesign').onclick=()=>mutate(()=>book.undo())
 el('redoDesign').onclick=()=>mutate(()=>book.redo())
 dialog.onkeydown=e=>{
  if((e.ctrlKey||e.metaKey)&&['KeyZ','KeyY'].includes(e.code)&&!(e.target instanceof HTMLInputElement)){
   e.preventDefault();el(e.code==='KeyY'||e.shiftKey?'redoDesign':'undoDesign').click()
  }
 }
 el('closeDesign').onclick=()=>dialog.close()
 el('openDesign').onclick=()=>input.click()
 input.onchange=()=>{if(input.files?.length)request([...input.files]);input.value=''}
 dialog.ondragover=e=>{e.preventDefault();dialog.classList.add('receiving')}
 dialog.ondragleave=e=>{if(!dialog.contains(e.relatedTarget as Node|null))dialog.classList.remove('receiving')}
 dialog.ondrop=e=>{
  e.preventDefault();e.stopPropagation();dialog.classList.remove('receiving')
  if(e.dataTransfer?.files.length)request([...e.dataTransfer.files])
 }
 el('alignDesign').onclick=()=>preview.home()
 overlay.onclick=toggle
 el('flangeDesign').onclick=async()=>{
  stop()
  const token=documentId
  setBusy(true)
  try{
   const response=await fetch(import.meta.env.BASE_URL+'models/F-116.step')
   if(!response.ok)throw Error('无法打开内置法兰')
   const sample=new File([await response.blob()],'F-116.step')
   if(dialog.open&&token===documentId)request([sample])
  }catch(e){if(token===documentId){setBusy(false);show(String(e),true)}}
 }
 el('demoDesign').onclick=()=>{
  book=new ProjectHistory(metrology());parsed=false;demo=true
  filePick.hidden=true;page='joint';panel.scrollTop=0;draw(true,true);show()
 }
 el('modelCheck').onclick=()=>host.save('-geometry.json',JSON.stringify({name:book.design.name,source:book.design.provenance,notes:book.design.notes,density:book.current.density,report:book.compiled.report},null,2))
 el('saveDesign').onclick=()=>host.save('.reality',JSON.stringify({...book.design,density:book.current.density}))
 el('runDesign').onclick=()=>{
  const model=!custom()&&!parsed?null:book.design
  try{
   if(host.start(model,book.current.density))dialog.close()
   else show('未能建立实验。请核对模型尺寸与物理属性。',true)
  }catch(e){show(e instanceof Error?e.message:String(e),true)}
 }
 dialog.onclose=()=>{
  stop();preview.dispose();dialog.replaceChildren()
  dialog.ondrop=dialog.ondragover=dialog.ondragleave=dialog.onkeydown=dialog.onclose=null
 }
 draw(true,true)
 if(files?.length)request(files)
}
