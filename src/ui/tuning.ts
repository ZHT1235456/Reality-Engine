import {conditions,conditionIndex} from '../experiments/conditions.ts'
import type {Experiment,Input,Values} from '../experiments/lab.ts'
import {el,icon} from './layout.ts'
type Update=(f:Input,value:number)=>boolean

const menu=(choices:string[])=>choices.length>3||choices.join('').length>18
function controls(f:Input,value:number){
 const label='<label for="p-'+f.key+'">'+(f.live?'<em title="实时调整"></em>':'')+f.label+'</label>'
 const binary=f.min===0&&f.max===1&&f.step===1
 if(f.choices&&menu(f.choices)){
  const options=f.choices.map((name,i)=>'<option value="'+(i+f.min)+'"'+(i+f.min===value?' selected':'')+'>'+name+'</option>').join('')
  return '<div class="param choices">'+label+'<label class="select"><select id="p-'+f.key+'">'+options+'</select>'+icon('ChevronDown',14)+'</label></div>'
 }
 if(f.choices){
  const buttons=f.choices.map((name,j)=>'<button aria-pressed="'+(f.min+j===value)+'">'+name+'</button>').join('')
  return '<div class="param choices">'+label+'<div id="p-'+f.key+'" role="group" aria-label="'+f.label+'">'+buttons+'</div></div>'
 }
 if(binary)return '<div class="param binary">'+label+'<button role="switch" id="p-'+f.key+'" aria-label="'+f.label+'" aria-checked="'+!!value+'"><i></i></button></div>'
 const limits='min="'+f.min+'" max="'+f.max+'" step="'+f.step+'" value="'+value+'"'
 return '<div class="param">'+label+'<div><input aria-label="'+f.label+'" id="p-'+f.key+'" type="number" '+limits+'><small>'+f.unit+'</small></div>'+
 '<input id="s-'+f.key+'" type="range" aria-label="'+f.label+'滑块" '+limits+'></div>'
}

export function tuning(def:Experiment,p:Values,preset:(v:Values)=>void,update:Update,notify:(s:string)=>void){
 const opts=def.project?[]:conditions[def.id]??[],chooser=el('conditions')
 chooser.hidden=!opts.length
 chooser.innerHTML=opts.length?'<label class="select">'+icon('SlidersHorizontal',15)+'<select aria-label="切换工况并重置实验" title="切换工况会重置本次实验"><option value="-1" disabled>自定义工况</option>'+
 opts.map(([name],i)=>'<option value="'+i+'">'+name+'</option>').join('')+'</select>'+icon('ChevronDown',13)+'</label>':''
 const select=chooser.querySelector('select')
 const sync=()=>{if(select)select.value=String(conditionIndex(def,p))}
 if(select){sync();select.onchange=()=>preset(opts[Number(select.value)][1])}
 const host=el('parameters')
 const active=def.inputs.filter(f=>!f.active||f.active(p))
 if(def.id==='ugv'){
  const keys=p.auto?['target','steer','course','brake']:['throttle','steer','brake']
  const rank=(k:string)=>keys.includes(k)?keys.indexOf(k):keys.length
  active.sort((a,b)=>rank(a.key)-rank(b.key))
 }
 host.innerHTML=active.map(f=>controls(f,p[f.key])).join('')
 for(const f of active){
  const key=f.key,field=el<HTMLInputElement>('p-'+key)
  const set=(v:number)=>{
   if(!Number.isFinite(v)||v<f.min||v>f.max||(f.step===1&&!Number.isInteger(v))){
    notify('允许范围 '+f.min+' ～ '+f.max+' '+f.unit);return false
   }
   const accepted=update(f,v)
   if(accepted&&f.live)sync()
   return accepted
  }
  if(f.choices&&menu(f.choices)){
   field.onchange=()=>{if(!set(Number(field.value)))field.value=String(p[key])}
  }else if(f.choices){
   field.querySelectorAll('button').forEach((b,j)=>b.onclick=()=>{
    if(set(f.min+j)&&f.live)field.querySelectorAll('button').forEach(v=>v.setAttribute('aria-pressed',String(b===v)))
   })
  }else if(field.getAttribute('role')==='switch'){
   field.onclick=()=>{
    if(set(+!p[key]))field.setAttribute('aria-checked',String(!!p[key]))
   }
  }else{
   const range=el<HTMLInputElement>('s-'+key)
   const fill=()=>range.style.setProperty('--pct',(range.valueAsNumber-f.min)/(f.max-f.min||1)*100+'%')
   const apply=()=>{
    if(!set(field.valueAsNumber))field.value=String(p[key])
    range.value=field.value;fill()
   }
   field.onchange=apply
   range.oninput=()=>{field.value=range.value;fill()}
   range.onchange=apply;fill()
  }
 }
}
