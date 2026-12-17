import type {Channel} from '../experiments/lab.ts'
import {spectrumAt,type Trace,type Capture} from '../sensors/trace.ts'
import {el} from './layout.ts'
import {theme} from './themes.ts'
import {format} from './plot.ts'
import {clamp} from '../math/linear.ts'

export function spectra(f:Trace[],index:number,c:Channel,pinned:Trace[]){
 const main=spectrumAt(f,index,c)
 if(!main)return []
 const list=[{name:'current',data:main}]
 const other=pinned.length?spectrumAt(pinned,pinned.length-1,c):
  c.key==='measured'&&f[index].values.samples!==undefined?spectrumAt(f,index,c,true):undefined
 if(other)list.push({name:pinned.length?'reference':'truth',data:other})
 return list
}
export function drawSpectrum(canvas:HTMLCanvasElement,f:Trace[],i:number,c:Channel,pinned:Trace[],hover:number,focus:boolean){
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=devicePixelRatio
 if(!w||!h)return
 const scheme=theme()
 const tt=el('tooltip'),value=el('signalVal'),desc=el('spectralInfo')
 tt.hidden=true
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
 const ctx=canvas.getContext('2d')!
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h)
 const views=spectra(f,i,c,pinned),m=views[0]?.data,ref=views[1]?.data
 const adc=c.key==='measured'&&f[i].values.samples!==undefined
 ctx.textBaseline='middle';ctx.fillStyle=scheme.label;ctx.textAlign='center'
 if(!m){
  const need=adc?2048:128,read=adc?f[i].values.samples:i+1
  value.textContent='采集 '+Math.min(read,need)+' / '+need
  desc.textContent=''
  ctx.font='13px Manrope, sans-serif'
  ctx.fillText('运行实验以采集 '+need+' 个连续有效样本',w*.5,h*.4)
  return
 }
 const unit=c.unit||'1',df=m.stats.df
 const digits=df<.01?4:df<.1?3:2
 const measure=m.stats.maximum>0
 value.textContent=measure?m.stats.peak.toFixed(digits)+' Hz':'无交流分量'
 const r=m.stats.rms,rms='RMS '+(r>0&&r<.001?r.toExponential(2):format(r,c.digits<2?2:c.digits))+' '+c.unit
 const comparison=ref?(views[1].name==='truth'?'虚线 · 测点真值':'虚线 · 固定记录'):pinned.length?'参照样本不足':''
 const status=m.clips?'削顶 '+m.clips+' 次':comparison
 desc.textContent=(status?status+'　':'')+rms
 desc.classList.toggle('warning',!!m.clips)
 const reference='参考 1 ('+unit+')²/Hz'
 canvas.title=['Welch  ·  '+m.raw.windows+' 组 × '+m.raw.length+' 点　周期 Hann　重叠 50%　逐段去均值',
  '窗口 '+m.time0.toFixed(4)+' ～ '+m.time1.toFixed(4)+' s　采样 '+m.raw.hz+' Hz',
  '峰值与有效值频段 '+(+m.lo.toPrecision(4))+' ～ '+m.hi+' Hz　'+rms,
  'Δf '+df.toPrecision(5)+' Hz　分贝'+reference,comparison,
  adc?'以采样时刻对齐。真值在相同采样时刻抽取，可能混叠。':'分析所记录的输出。低采样率保持值与混叠会影响谱形。'
 ].filter(Boolean).join('\n')
 const x0=49,x1=w-26,y0=10,y1=h-23
 const nyquist=Math.max(...views.map(v=>v.data.raw.hz))/2
 const span=focus?Math.min(nyquist,Math.max(24*df,nyquist*.12)):nyquist
 const lo=clamp(m.stats.peak-span*.5,0,nyquist-span),hi=lo+span
 const x=(frequency:number)=>x0+(x1-x0)*(frequency-lo)/span
 const db=(x:number)=>10*Math.log10(x)
 let peak=0
 for(const {data} of views)data.raw.density.forEach((v,j)=>{
  const freq=j*data.stats.df
  if(freq>=lo&&freq<=hi)peak=Math.max(peak,v)
 })
 const yMax=peak?Math.ceil(db(peak)/10)*10+5:0,yMin=yMax-100
 const y=(v:number)=>y1-(y1-y0)*clamp((v-yMin)/(yMax-yMin),0,1)
 function line(x:number,y:number,x1:number,y1:number,color:string){
  ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x1,y1);ctx.stroke()
 }
 ctx.font='11px "IBM Plex Mono", monospace'
 const nx=Math.max(2,Math.floor(w/95)),ny=h>150?4:2
 ctx.textAlign='right'
 for(let j=0;j<=ny;j++){
  const v=yMax-100*j/ny
  line(x0,y(v),x1,y(v),scheme.stroke)
  ctx.fillText(v+(j===0?' dB':''),x0-8,y(v))
 }
 ctx.textAlign='center'
 for(let j=0;j<=nx;j++){
  const freq=lo+span*j/nx,u=x(freq)
  line(u,y0,u,y1,scheme.stroke)
  ctx.fillText(String(+freq.toFixed(span>10?1:3))+(j===nx?' Hz':''),u,y1+13)
 }
 if(adc){
  ctx.fillStyle=scheme.label+'15'
  for(const [a,b] of [[lo,Math.min(hi,m.lo)],[Math.max(lo,m.hi),hi]])if(b>a)ctx.fillRect(x(a),y0,x(b)-x(a),y1-y0)
 }
 function trace(s:Capture,color:string,fill:boolean){
  ctx.save();ctx.beginPath();ctx.rect(x0,y0,x1-x0,y1-y0);ctx.clip()
  ctx.strokeStyle=color;ctx.lineWidth=fill?1.7:1.3
  if(!fill)ctx.setLineDash([4,3])
  ctx.beginPath()
  const values=s.raw.density
  for(let j=0;j<values.length;j++){
   const u=x(j*s.stats.df),v=y(db(values[j]))
   if(j===0)ctx.moveTo(u,v)
   else ctx.lineTo(u,v)
  }
  ctx.stroke()
  if(fill){
   const g=ctx.createLinearGradient(0,y0,0,y1)
   g.addColorStop(0,color+'63');g.addColorStop(1,color+'06')
   ctx.lineTo(x(s.raw.hz/2),y1);ctx.lineTo(x(0),y1);ctx.closePath();ctx.fillStyle=g;ctx.fill()
  }
  ctx.restore()
 }
 if(ref)trace(ref,scheme.compare,false)
 trace(m,scheme.chart,true)
 if(measure){
  const u=x(m.stats.peak),v=y(db(m.stats.maximum))
  ctx.fillStyle=scheme.chart;ctx.beginPath();ctx.arc(u,v,3.4,0,2*Math.PI);ctx.fill()
 }
 const cursor=lo+span*(hover-x0)/(x1-x0)
 if(hover>=x0&&hover<=x1&&cursor<=m.raw.hz/2){
  const j=Math.round(cursor/df),u=x(j*df),p=m.raw.density[j]
  line(u,y0,u,y1,scheme.label)
  const label=(d:Capture)=>{const k=Math.round(j*df/d.stats.df),b=d.raw.density[k];return b===undefined?'—':b?db(b).toFixed(1)+' dB':'−∞ dB'}
  tt.hidden=false
  tt.textContent=(j*df).toFixed(digits)+' Hz · '+label(m)+(ref?' / '+label(ref):'')+'　'+p.toExponential(2)
  tt.style.left=clamp(u+9,1,Math.max(1,w-tt.offsetWidth-1))+'px'
 }
}
