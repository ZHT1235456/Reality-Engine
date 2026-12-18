import type {Lab,Frame} from '../experiments/lab.ts'
import {type OutputFormat,geometryTypes,modelFile,designFormat,eligible} from '../exchange/output.ts'
import {btn,icon,el} from './layout.ts'
import {downloadFile} from './files.ts'

export function modelDialog(l:Lab,f:Frame,selected:string,modal:(title:string,html:string)=>void,notify:(status:string)=>void){
 const bodies=eligible(l)
 if(!bodies.length&&!l.rig.engineering){notify('当前实验没有实体外形，场网格请导出 VTK。');return}
 const formats=(Object.keys(geometryTypes) as OutputFormat[]).filter(v=>designFormat(v)?!!l.rig.engineering:!!bodies.length)
 let type=formats[0]
 const visible=l.rig.assemblies
 modal('导出三维模型','<div class="modelTransfer"><div class="fileOptions">'+formats.map(t=>{
  const [title,brief,unit]=geometryTypes[t]
  return '<button data-format="'+t+'"><b>'+title+'</b><small>'+unit+'</small><span>'+brief+'</span></button>'
 }).join('')+'</div><label for="scopeOut">输出范围</label><div class="scope"><select id="scopeOut"></select>'+icon('ChevronDown',16)+'</div>'+
 '<p id="scopeNote"></p><output id="saveResult" role="status" hidden></output><div class="saveBar"><small id="fileMeta"></small>'+btn('writeModel','Download','保存模型','保存模型','accent')+'</div></div>')
 const scope=el<HTMLSelectElement>('scopeOut'),message=el('saveResult'),write=el<HTMLButtonElement>('writeModel')
 scope.add(new Option(visible?'全部装配体':'全部刚体',''))
 for(const b of bodies)scope.add(new Option(b.label,b.id))
 if(bodies.some(b=>b.id===selected))scope.value=selected
 const options=[...document.querySelectorAll<HTMLButtonElement>('.fileOptions button')]
 const dialog=el<HTMLDialogElement>('dialog')
 let lastBody=scope.value
 function repaint(){
  message.hidden=true
  for(const b of options)b.setAttribute('aria-pressed',String(b.dataset.format===type))
  const design=designFormat(type)
  scope.disabled=design;scope.value=design?'':lastBody
  const note=el('scopeNote')
  if(design){
   note.textContent=type==='reality'?'设计零位，保留连杆、几何、材料和关节参数。场景设置、受力和操作历史请使用实验存档。':
    '设计零位，连杆惯量取自当前编译结果。含 robot.urdf、对应关系表和米制 STL。编号替代原名，执行器和仿真参数需在目标软件中设置。'
  }else{
   const proxy=!visible||scope.value&&!visible[scope.value]
   note.textContent=(proxy?'无装配外观的刚体按碰撞几何导出。':'采用当前帧的刚体位姿和装配形状，忽略爆炸偏移、隐藏设置与剖切。')+
    (l.rig.grid?'形变网格和场值请另存 VTK。':'不含地面、灯光和测量图层。')
  }
  el('fileMeta').textContent=design?'DESIGN   /   '+l.rig.engineering!.design.links.length+' LINKS':'STEP '+String(f.tick).padStart(4,'0')+'   /   '+f.time.toFixed(4)+' s'
 }
 for(const b of options)b.onclick=()=>{type=b.dataset.format as OutputFormat;repaint()}
 scope.onchange=()=>{lastBody=scope.value;repaint()}
 const say=(text:string)=>{message.textContent=text;message.hidden=false}
 write.onclick=async()=>{
  write.disabled=true
  const format=type,body=scope.value
  say('正在生成模型…')
  await new Promise<void>(r=>setTimeout(r,20))
  if(!message.isConnected)return
  try{
   const {suffix,data}=modelFile(l,f,format,body||undefined)
   const done=await downloadFile('Reality-'+l.def.id+'-'+f.tick+suffix,data,say)
   if(done&&message.isConnected){dialog.close();notify(message.textContent??'已生成模型文件')}
   else if(message.textContent==='正在生成模型…')message.hidden=true
  }catch(e){say(e instanceof Error?e.message:String(e))}
  finally{write.disabled=false}
 }
 repaint()
}
