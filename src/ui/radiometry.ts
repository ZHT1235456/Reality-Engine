import './radiometry.css'
import {downloadFile} from './files.ts'
import {btn} from './layout.ts'
import type {Notice} from '../radiance/standards-worker.ts'
import type {PhotonCheck,Comparison} from '../radiance/standards.ts'
import type {V} from '../math/linear.ts'

const triple=(v:V)=>v.map(u=>u.toFixed(5)).join('  ')
const errorFormat=(x:number)=>x===0?'0':x<.0001?x.toExponential(2):x.toFixed(5)
export function verifyImage(host:HTMLElement){
 host.innerHTML=`
  <div class="rt-top">
   <div><strong>线性光强</strong><span id="rt-step" role="status">正在初始化 WebGPU…</span></div>
   ${btn('rt-again','RotateCcw','重新校验','重测')}
   ${btn('rt-save','Download','导出成像校验','保存 JSON')}
  </div>
  <div class="rt-level"><i></i></div>
  <div class="rt-table">
   <table>
    <thead><tr><th>工况</th><th>样本数</th><th>参考 RGB</th><th>实测 RGB</th><th>最大差</th><th>允差</th><th>结果</th></tr></thead>
    <tbody></tbody>
   </table>
  </div>
  <p id="rt-msg"></p>
  <p>校验使用与静帧成像相同的 WebGPU 程序和独立测试几何。比较曝光前各通道的平均值，目标来自解析解或数值积分。阈值是固定样本下的工程回归界限。这里不涉及实物亮度标定。</p>
  <div class="rt-toast" role="status"></div>`
 const status=host.querySelector<HTMLElement>('#rt-step')!
 const line=host.querySelector<HTMLElement>('.rt-level i')!
 const details=host.querySelector<HTMLElement>('#rt-msg')!
 const toast=host.querySelector<HTMLElement>('.rt-toast')!
 const table=host.querySelector('tbody')!
 const redo=host.querySelector<HTMLButtonElement>('#rt-again')!
 const save=host.querySelector<HTMLButtonElement>('#rt-save')!
 let worker:Worker|undefined,report:PhotonCheck|undefined,total=0
 function refresh(v:Comparison){
  const tr=table.insertRow(),r=v.reading
  const samples=r.n*r.quality.width*r.quality.height
  const items=[v.name,samples.toLocaleString('en-US'),triple(v.target),triple(r.stats.rgb),errorFormat(v.error),errorFormat(v.tolerance),v.passed?'通过':'未通过']
  for(const t of items)tr.insertCell().textContent=t
  tr.classList.toggle('rt-failed',!v.passed)
  tr.title='介质错序 '+r.counts.order+'，出界 '+r.counts.open+'，段数截断 '+r.counts.limit+'，计算 '+r.ms.toFixed(1)+' ms'
  const scroller=table.parentElement!.parentElement!
  if(scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-tr.offsetHeight-6)scroller.scrollTop=scroller.scrollHeight
  line.style.width=(100*table.rows.length/total)+'%'
 }
 function stop(){
  worker?.terminate()
  worker=undefined
  redo.disabled=false
 }
 function error(msg:string){
  status.textContent='校验中断'
  details.textContent=msg
  stop()
 }
 function start(){
  stop()
  save.disabled=redo.disabled=true
  report=undefined;table.replaceChildren()
  line.style.width='0%'
  details.textContent='校验期间关闭窗口会停止计算。'
  toast.textContent=''
  worker=new Worker(new URL('../radiance/standards-worker.ts',import.meta.url),{type:'module'})
  worker.onerror=e=>error(e.message||'成像校验工作线程异常')
  worker.onmessage=({data:d}:MessageEvent<Notice>)=>{
   switch(d.op){
    case 'measure':
     total=d.total
     status.textContent=(table.rows.length+1)+' / '+total+'　'+d.label
     break
    case 'result': refresh(d.result);break
    case 'error': error(d.message);break
    case 'done':{
     stop()
     report=d.data
     const count=report.results.filter(v=>v.passed).length
     status.textContent=count+' / '+total+' 通过　·　'+(report.elapsed/1000).toFixed(2)+' s'
     details.textContent=report.results[0].reading.adapter+'　'+(report.sha?'WGSL　'+report.sha.slice(0,16):'')
     save.disabled=false
    }
   }
  }
 }
 save.onclick=async()=>{
  if(!report)return
  save.disabled=true
  try{await downloadFile('Reality-imaging-check.json',JSON.stringify(report,null,2),s=>{toast.textContent=s})}
  catch(e){toast.textContent=String(e)}
  finally{save.disabled=!report}
 }
 redo.onclick=start
 start()
 return stop
}
