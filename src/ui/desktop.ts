import {isTauri,invoke} from '@tauri-apps/api/core'
import {getCurrentWindow} from '@tauri-apps/api/window'
import {type Payload,saveTransfer} from '../exchange/transfer.ts'
import {btn,el} from './layout.ts'
export const desktop=isTauri()
export function attachDesktop(report:(text:string)=>void){
 if(!desktop)return
 const titlebar=document.createElement('div')
 titlebar.className='nativeActions'
 titlebar.innerHTML=btn('minimize','Minus','最小化')+btn('exit','X','退出 Reality Engine','退出')
 document.querySelector('.actions')!.append(titlebar)
 const window=getCurrentWindow()
 el('minimize').onclick=()=>void window.minimize().catch(e=>report('最小化失败 '+e))
 el('exit').onclick=()=>void window.close().catch(e=>report('无法退出 '+e))
}
export async function saveNative(name:string,payload:Payload,progress?:(n:number)=>void,signal?:AbortSignal){
 const id=await invoke<number|null>('save_begin',{name})
 if(id===null)return false
 await saveTransfer(id,payload,chunk=>invoke<void>('save_chunk',chunk),
  (commit,count,bytes)=>invoke<void>('save_end',{id,commit,count,bytes}),progress,signal)
 return true
}
