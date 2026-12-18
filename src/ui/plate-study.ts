import {capillaryData as source,comparePlates} from '../diagnostics/capillary.ts'
import {icon} from './layout.ts'
import './studies.css'
import './plate-study.css'

export function showPlates(host:HTMLElement,save:(s:string)=>void){
 host.className='bx plateStudy'
 host.innerHTML=`<div class="bx-heading">
   <div><small>外接水浴　/　水温 27 °C　/　5 个图读点</small><h3>玻璃与 PTFE 板间的水柱</h3></div>
   <label>两侧接触角<select aria-label="两板接触角敏感性">
    <option value="0">14° / 110°　液滴试验</option>
    <option value="-1">13° / 109°　各减 1°</option>
    <option value="1">15° / 111°　各加 1°</option></select></label>
  </div>
  <div class="bx-stats" aria-live="polite"></div>
  <div class="plateSpace"><div class="bx-view">
   <div class="bx-caption"><b>平均上升高度　mm</b><span>●　计算</span><span>◆　实验图读</span></div>
   <div class="platePlot" role="img" aria-label="板缝加宽时上升高度下降，五点计算值均高于图读值"></div>
  </div>
  <div class="plateTable"><div><span>板缝 <em>mm</em></span><span>计算</span><span>图读</span><span>偏差</span></div><section aria-label="不同板缝下水柱平均高度，单位毫米"></section>
  <output aria-live="polite"></output></div>
  </div>
  <div class="bx-note"></div>
  <div class="bx-source"><small>Bullard &amp; Garboczi · Phys. Rev. E 79, 011604 · Fig. 7　/　O’Brien 等 · 1968</small><button type="button">${icon('Download',16)}导出对照</button></div>`
 const control=host.querySelector('select')!
 const rows=host.querySelector('section')!,plot=host.querySelector<HTMLElement>('.platePlot')!
 const readout=host.querySelector('output')!
 let record=comparePlates()
 let selected=0
 const x=(v:number)=>45+480*(v-.08)/.52
 const y=(h:number)=>215-4*h
 const draw=()=>{
  const point=record.rows[selected]
  const curve=Array.from({length:121},(_,i)=>{
   const w=.1+.49*i/120
   return x(w)+','+y(record.rows[0].exact_mm*record.rows[0].gap_mm/w)
  })
  plot.innerHTML=`<svg viewBox="0 0 540 258" aria-hidden="true">
   ${[0,10,20,30,40,50].map(h=>'<path d="M40 '+y(h)+'h485" stroke="var(--rim)"/><text x="28" y="'+(y(h)+4)+'" text-anchor="end">'+h+'</text>').join('')}
   ${[.1,.2,.3,.4,.5,.6].map(w=>'<text x="'+x(w)+'" y="232" text-anchor="middle">'+w.toFixed(1)+'</text>').join('')}
   <text x="278" y="252" text-anchor="middle">板缝　mm</text>
   <polyline points="${curve.join(' ')}" stroke="var(--accent)" opacity=".82" stroke-width="1.8" fill="none"/>
   <path d="M${x(point.gap_mm)} 14v201" stroke="var(--secondary)" stroke-dasharray="3 5"/>
   ${record.rows.map((r,i)=>{
    const u=x(r.gap_mm),a=y(r.mean_mm),b=y(r.rise_mm)
    return '<path d="M'+u+' '+a+'V'+b+'" stroke="var(--secondary)" opacity=".7"/><circle cx="'+u+'" cy="'+a+'" r="4" fill="var(--accent)"/>'+
     '<path d="M'+u+' '+(b-5)+'l5 5-5 5-5-5z" fill="var(--compare)"/>'+
     (selected===i?'<circle cx="'+u+'" cy="'+a+'" r="8" stroke="var(--accent)" fill="none"/>':'')
   }).join('')}
  </svg>`
  for(const [i,b] of Array.from(rows.querySelectorAll('button')).entries())b.setAttribute('aria-pressed',String(i===selected))
  readout.innerHTML='板缝 '+point.gap_mm.toFixed(3)+' mm　/　计算液面范围<strong>'+point.min_mm.toFixed(3)+' – '+point.max_mm.toFixed(3)+' mm</strong>'
 }
 const update=()=>{
  const r=record.all
  host.querySelector('.bx-stats')!.innerHTML=[['平均绝对误差',r.mae_mm,' mm'],['均方根误差',r.rmse_mm,' mm'],['最大绝对误差',r.peak_mm,' mm'],['平均绝对百分比误差',r.mape_percent,'%']].map(([a,b,u])=>'<div>'+a+'<strong>'+Number(b).toFixed(3)+u+'</strong></div>').join('')
  rows.replaceChildren(...record.rows.map((pt,i)=>{
   const b=document.createElement('button')
   b.type='button';b.innerHTML=[pt.gap_mm.toFixed(3),pt.mean_mm.toFixed(2),pt.rise_mm.toFixed(2),(pt.error_mm>0?'+':'')+pt.error_mm.toFixed(2)].map(t=>'<span>'+t+'</span>').join('')
   b.onclick=()=>{selected=i;draw()}
   return b
  }))
  host.querySelector('.bx-note')!.textContent=(control.value==='0'?'按独立液滴试验给定接触角，五个板缝的上升高度均偏高。':'这里仅检验接触角变化的影响。')+
   '原试验采用楔形板，计算按局部平行板处理。曲线是竖直力平衡解，圆点是有限元结果。图读插值误差估计小于 1 mm，末点按图保留在 0.55 mm。这里与外部水浴连通，主视图量槽则保持水量不变。'
  draw()
 }
 control.onchange=()=>{
  const offset=Number(control.value)
  record=comparePlates(source.advancing_deg[0]+offset,source.advancing_deg[1]+offset);update()
 }
 plot.onclick=e=>{
  const r=plot.querySelector('svg')!.getBoundingClientRect(),u=(e.clientX-r.left)*540/r.width
  let d=Infinity
  record.rows.forEach((p,i)=>{const v=Math.abs(x(p.gap_mm)-u);if(v<d){d=v;selected=i}})
  draw()
 }
 host.querySelector<HTMLButtonElement>('.bx-source button')!.onclick=()=>save(JSON.stringify({source,boundary:'bath',...record},null,2)+'\n')
 update()
}
