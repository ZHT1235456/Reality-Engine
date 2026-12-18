import type {Viewport} from '../view/viewport.ts'
import {auditWater} from '../view/water-audit.ts'
import {el,icon} from './layout.ts'
import './studies.css'

export function showWaterAudit(node:HTMLElement,view:Viewport,time:number,save:(s:ReturnType<typeof auditWater>&{reconstruction:string})=>void){
 const tank=view.field?.tank
 if(!tank)throw Error('当前场景未加载水体。')
 const report=auditWater(view.renderer,tank.optics)
 const {rows,dimensions,n,wet,rms,p95,max,tolerance,aboveTolerance}=report
 const mm=(v:number)=>(v*1e3).toFixed(5)
 const bins=[0,1e-8,5e-8,1e-7,5e-7,1e-6,5e-6,1e-5,tolerance,Infinity]
 const names=['< 0.01','0.01–0.05','0.05–0.1','0.1–0.5','0.5–1','1–5','5–10','10–50','≥ 50']
 let high=0
 const counts=names.map((_,j)=>{
  const total=rows.filter(v=>v.absolute>=bins[j]&&v.absolute<bins[j+1]).length
  high=Math.max(high,total);return total
 })
 node.className='bx'
 node.innerHTML='<div class="bx-heading"><div><small>'+dimensions.join(' × ')+'　/　'+time.toFixed(4)+' s　/　'+n+' 条射线 · '+wet+' 条穿过液相</small><h3>穿水长度误差分布</h3></div></div>'+
  '<div class="bx-stats">'+[['均方根误差',mm(rms)+' mm'],['P95',mm(p95)+' mm'],['最大误差',mm(max)+' mm'],['超过 '+tolerance*1e3+' mm',aboveTolerance+' 条']].map(([k,v])=>'<div>'+k+'<strong>'+v+'</strong></div>').join('')+'</div>'+
  '<div class="rayPlot" role="figure" aria-label="穿水长度绝对误差分布"><b>绝对误差　μm</b><b>射线数量</b>'+counts.map((c,j)=>'<span>'+names[j]+'</span><span><i style="width:'+100*c/high+'%"></i></span><span>'+c+'</span>').join('')+'</div>'+
  '<div class="bx-note">从包围盒六面依次取样，一半法向穿入，一半斜穿。比较当前 WebGL 着色器与 CPU 双精度求交。两者共用同一组单精度几何数据，这项检查只衡量求交计算差异。物理水量与贴壁误差见水槽对照实验。</div>'+
  '<div class="bx-source"><small>WebGL 2　/　RGBA32F　/　读回 FP32 位模式</small><button type="button" id="rayExport">'+icon('Download',16)+'导出逐条记录</button></div>'
 el('rayExport').onclick=()=>save({...report,reconstruction:tank.reconstruction})
}
