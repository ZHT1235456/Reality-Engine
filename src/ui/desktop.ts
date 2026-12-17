import {isTauri,invoke} from '@tauri-apps/api/core'
import {getCurrentWindow} from '@tauri-apps/api/window'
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
export function saveNative(name:string,payload:string){
 return invoke<boolean>('save_experiment',{name,payload})
}
