import {desktop,saveNative} from './desktop.ts'
import {type Payload,chunks} from '../exchange/transfer.ts'
import {btn,icon,el} from './layout.ts'

type Status=(text:string,ms?:number)=>void
let writing=false
const yieldUI=()=>new Promise<void>(resolve=>setTimeout(resolve,0))
async function webSave(name:string,content:Payload,progress:(bytes:number)=>void,signal:AbortSignal){
 let size=0,time=performance.now()
 const parts:BlobPart[]=[]
 for(const part of chunks(content)){
  signal.throwIfAborted()
  parts.push(part);size+=part.length
  if(performance.now()-time>=35){
   progress(size)
   await yieldUI()
   time=performance.now()
  }
 }
 if(!size)throw Error('导出内容为空')
 signal.throwIfAborted()
 const link=document.createElement('a'),url=URL.createObjectURL(new Blob(parts,{type:'application/octet-stream'}))
 link.href=url;link.download=name;link.click()
 setTimeout(()=>URL.revokeObjectURL(url),60000)
 return true
}
export async function downloadFile(name:string,payload:Payload,report:Status){
 if(writing){report('上一次导出仍在进行中');return false}
 writing=true
 const controller=new AbortController()
 const task=document.createElement('div')
 task.className='transferNotice'
 task.innerHTML=icon('Download',17)+'<span role="status">准备导出</span>'+btn('stopWrite','X','取消导出')
 const label=task.querySelector('span')!
 ;(document.querySelector('dialog[open]')??document.body).append(task)
 el('stopWrite').onclick=()=>controller.abort()
 const progress=(size:number)=>{label.textContent='写入 '+(size/1024**2).toFixed(1)+' MiB'}
 const slow=window.setTimeout(()=>task.classList.add('active'),250)
 try{
  const ok=await (desktop?saveNative:webSave)(name,payload,progress,controller.signal)
  if(ok)report(desktop?'已保存实验文件':'已生成下载文件')
  return ok
 }catch(e){
  report(controller.signal.aborted?'已取消导出':'导出失败 '+(e instanceof Error?e.message:String(e)),8000)
  return false
 }finally{
  clearTimeout(slow);writing=false;task.remove()
 }
}
