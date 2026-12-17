type SurfaceFrame={
 time:number;I:number;V:number;measured:number;predicted:number;rmse:number
 temperature:number[];observed:(number|null)[]
}
type Run={name:string;profile:string;nx0:number;ny0:number;frames:SurfaceFrame[];pixels:{rmse:number;max:number;n:number}}
type LabReport={nx:number;ny:number;rows:Run[]}

/** The standalone report and desktop use this same DOM renderer. No
 * interpolation in time. Only the chart connects neighboring samples. */
export function showPouch(root:HTMLElement,report:LabReport){
 const {nx,ny,rows}=report
 root.classList.add('pouch')
 root.innerHTML=`<div class="pr-title"><div><small>RE / THERMAL 　·　75 Ah NMC</small>
 <div class="pr-kicker">软包电芯表面测温</div></div><label>观测记录 <select aria-label="选择电芯观测记录"></select></label></div>
 <div class="pr-values"><span>分组<b></b></span><span>电流 A<b></b></span><span>电压 V<b></b></span><span>本帧 RMSE °C<b></b></span><span>全组 RMSE °C<b></b></span></div>
 <div class="pr-plots">${['实测温度','有限体积预测','预测 − 实测'].map((a,i)=>'<div class="pr-plot"><div><strong>'+a+'</strong><output></output></div><div class="pr-face"><canvas aria-label="'+a+'空间分布" tabindex="0" width="512" height="544"></canvas><i></i></div><div class="pr-bar"><span></span><em class="'+(i===2?'pr-diff':'pr-temp')+'"></em><span></span></div></div>').join('')}</div>
 <div class="pr-info"><span class="pr-index"></span><span class="pr-legend"><i></i>实测均温 <i></i>预测均温</span></div>
 <canvas class="pr-trace" aria-label="实测和预测均温随时间变化，点选时刻" width="1580" height="194"></canvas>
 <div class="pr-time"><button aria-label="上一测温帧">‹</button><input type="range" min="0" step="1" aria-label="测温帧"><button aria-label="下一测温帧">›</button><output></output></div>
 <div class="pr-note">悬停或使用方向键检查同一网格位置，点击曲线可选时刻。实测图按像素中心归入 16 × 17 网格，色标按当前帧调整。误差图基于分箱均温，RMSE 则按原始像素统计，首帧只用于初始化。输入含实测电压、电流和初始均温。</div>
 <div class="pr-credit">López Bonilla, Graichen, Beyrau, Boye &amp; Fond · <a href="https://doi.org/10.5281/zenodo.17938718" target="_blank" rel="noopener noreferrer">Zenodo 17938718</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>　数据经重排、分箱并与仿真比较</div>`
 const get=<T extends HTMLElement=HTMLElement>(q:string)=>root.querySelector<T>(q)!
 const query=(q:string)=>[...root.querySelectorAll<HTMLElement>(q)]
 const select=get<HTMLSelectElement>('select'),slider=get<HTMLInputElement>('input')
 const plots=query('.pr-plot'),stats=query('.pr-values b'),trace=get<HTMLCanvasElement>('.pr-trace')
 const colors=[['#292362','#3466af','#2dc0be','#95db88','#ffe387','#fd7442','#b42755'],['#2560be','#53bbf3','#e5eff6','#f5907a','#bc2357']]
 const palette=colors.map(c=>Array.from({length:256},(_,i)=>{
  const u=(c.length-1)*i/255,j=Math.min(c.length-2,Math.floor(u)),p=u-j
  const rgb=[1,3,5].map(k=>Math.round(parseInt(c[j].slice(k,k+2),16)*(1-p)+parseInt(c[j+1].slice(k,k+2),16)*p))
  return 'rgb('+rgb.join(',')+')'
 }))
 let run:Run,f:SurfaceFrame,k=0,col=Math.floor(nx/2),row=Math.floor(ny/2)
 const format=(v:number)=>v.toFixed(2)+' °C'
 function sample(){
  const j=row*nx+col,a=f.observed[j],b=f.temperature[j]
  get('.pr-index').textContent='X '+(col+1)+' / '+nx+'　Y '+(row+1)+' / '+ny+'　·　分箱均温'
  for(const [i,plot] of plots.entries()){
   const v=i===0?a:i===1?b:a===null?null:b-a
   plot.querySelector('output')!.textContent=v===null?'—':(i===2&&v>0?'+':'')+format(v)
   const marker=plot.querySelector('i')!
   marker.style.left=100*(col+.5)/nx+'%';marker.style.top=100*(1-(row+.5)/ny)+'%'
  }
 }
 function graph(){
  const d=run.frames,c=trace.getContext('2d')!
  // Use the current CSS aspect ratio at device resolution so small legends
  // remain legible in both the standalone and the embedded view.
  const height=Math.round(trace.width*(trace.clientHeight||90)/(trace.clientWidth||860))
  if(trace.height!==height)trace.height=height
  const w=trace.width,h=trace.height
  const top=Math.ceil(Math.max(...d.flatMap(v=>[v.measured,v.predicted]))),bottom=Math.floor(Math.min(...d.flatMap(v=>[v.measured,v.predicted])))
  const x=(t:number)=>85+(w-105)*t/d.at(-1)!.time
  const y=(u:number)=>h-25-(h-45)*(u-bottom)/(top-bottom)
  c.clearRect(0,0,w,h);c.font='20px Consolas, monospace';c.textBaseline='middle'
  for(const u of [bottom,(bottom+top)/2,top]){
   c.fillStyle='#aac1d6';c.fillText(u.toFixed(1)+'°',0,y(u));c.fillStyle='#263948';c.fillRect(85,y(u),w-105,1)
  }
  for(const [key,color] of [['measured','#c1f653'],['predicted','#5ad8ff']] as const){
   c.beginPath();c.strokeStyle=c.fillStyle=color;c.lineWidth=3
   c.setLineDash(key==='predicted'?[10,6]:[])
   for(const a of d)c.lineTo(x(a.time),y(a[key]))
   c.stroke();c.setLineDash([]);c.beginPath();c.arc(x(f.time),y(f[key]),6,0,Math.PI*2);c.fill()
  }
  c.fillStyle='#e4ffffbf';c.fillRect(x(f.time),4,1.5,h-8)
 }
 function paint(idx:number){
  k=Math.max(0,Math.min(run.frames.length-1,idx))
  f=run.frames[k];slider.value=String(k)
  const readouts=[run.profile,f.I.toFixed(2),f.V.toFixed(3),k?f.rmse.toFixed(3):'初始',run.pixels.rmse.toFixed(3)]
  stats.forEach((node,i)=>node.textContent=readouts[i])
  const values=[...f.temperature,...f.observed.filter((v):v is number=>v!==null)]
  const lo=Math.min(...values),hi=Math.max(...values)
  const delta=f.observed.map((v,i)=>v===null?null:f.temperature[i]-v)
  const max=Math.max(.01,...delta.map(v=>Math.abs(v??0)))
  for(const [i,plot] of plots.entries()){
   const field=[f.observed,f.temperature,delta][i],a=i===2?-max:lo,b=i===2?max:hi
   const can=plot.querySelector('canvas')!,c=can.getContext('2d')!,pal=i===2?1:0
   c.clearRect(0,0,can.width,can.height)
   for(let j=0;j<field.length;j++){
    const T=field[j]
    c.fillStyle=T===null?'#374451':palette[pal][Math.round(255*(T-a)/(b-a||1))]
    c.fillRect(j%nx*32,(ny-1-Math.floor(j/nx))*32,32,32)
   }
   const [left,right]=plot.querySelectorAll('.pr-bar span')
   left.textContent=a.toFixed(2);right.textContent=b.toFixed(2)
   plot.querySelector('em')!.style.background='linear-gradient(90deg,'+colors[pal].join(',')+')'
  }
  get('.pr-time output').textContent=String(k+1).padStart(2,'0')+' / '+run.frames.length+'　'+f.time.toFixed(1)+' s'
  slider.style.setProperty('--pr',100*k/(run.frames.length-1)+'%')
  graph();sample()
 }
 for(const [i,r] of rows.entries()){
  const [rate,sign]=r.name.split('_')
  select.add(new Option(rate+' · '+(sign==='charge'?'充电':'放电')+'　'+r.profile,String(i)))
 }
 function choose(){
  run=rows[Number(select.value)]
  for(const p of query('.pr-face'))p.style.aspectRatio=run.nx0+'/'+run.ny0
  slider.max=String(run.frames.length-1);paint(Math.floor(run.frames.length*.8))
 }
 select.onchange=choose
 slider.oninput=()=>paint(slider.valueAsNumber)
 query('.pr-time button').forEach((b,i)=>b.onclick=()=>paint(k+(i?1:-1)))
 for(const map of root.querySelectorAll<HTMLCanvasElement>('.pr-plot canvas')){
  map.onpointermove=map.onpointerdown=e=>{
   col=Math.max(0,Math.min(nx-1,Math.floor(nx*e.offsetX/map.clientWidth)))
   row=Math.max(0,Math.min(ny-1,ny-1-Math.floor(ny*e.offsetY/map.clientHeight)));sample()
  }
  map.onkeydown=e=>{
   const d:Record<string,number[]>={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}
   if(!d[e.code])return
   e.preventDefault();e.stopPropagation()
   col=Math.max(0,Math.min(nx-1,col+d[e.code][0]));row=Math.max(0,Math.min(ny-1,row+d[e.code][1]));sample()
  }
 }
 trace.onpointerdown=e=>{
  const d=run.frames,t=d.at(-1)!.time*(trace.width*e.offsetX/trace.clientWidth-85)/(trace.width-105)
  let j=0
  for(let i=1;i<d.length;i++)if(Math.abs(t-d[i].time)<Math.abs(t-d[j].time))j=i
  paint(j)
 }
 select.value=String(rows.length-1);choose()
 const layout=new ResizeObserver(()=>{if(trace.isConnected)graph();else layout.disconnect()})
 layout.observe(trace)
}
