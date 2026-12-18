import {btn,icon,el} from './layout.ts'
import type {Distribution,FrameEntry,Score} from '../diagnostics/frames.ts'
import type {gpuIdentity,resourceAudit} from '../view/resources-audit.ts'
import type {Recipe} from '../experiments/lab.ts'

export type RunConfig={
 scene:string;name:string;hz:number;speed:number;time:string;view:string
 device:ReturnType<typeof gpuIdentity>;durationMs:number;start:number;scope:string
 desktop:boolean;bundle:string;theme?:string;tracking:boolean;grid:boolean;trace:boolean
 annotations:boolean;eye:number[];look:number[];params:Recipe['values'];actions:Recipe['actions']
 imported:boolean;instances?:boolean;compute?:string;multiDraw?:boolean;waveGrid?:string;displaySize?:string
}
export type RunRecord={
 version:1
 config:RunConfig
 score:Score
 warmupMs:number
 reason:'complete'|'finished'|'stopped'
 memory:ReturnType<typeof resourceAudit>
 rows:FrameEntry[]
}
export function mib(bytes:number|null){return bytes===null?'—':(bytes/1048576).toFixed(1)+' MiB'}
function fixed(v:number|null,precision=2){return v==null?'—':v.toFixed(precision)}
function row(label:string,d:Distribution|null){
 return '<tr><th>'+label+'</th><td>'+fixed(d?.mean??null)+'</td><td>'+fixed(d?.median??null)+'</td><td>'+fixed(d?.p95??null)+'</td><td>'+fixed(d?.max??null)+'</td></tr>'
}
function plot(r:RunRecord){
 const {score:s,rows}=r
 const end=s.seconds*1000,y0=120,xmax=620,max=Math.ceil(Math.max(20,s.frame.max,s.gpu?.max??0)/5)*5
 const x=(z:number)=>(xmax*z/end).toFixed(2),y=(z:number)=>(y0-z*(y0-3)/max).toFixed(2)
 const line=rows.map(a=>'L'+x(a.at)+' '+y(a.dt)).join('')
 const gpu=rows.map(a=>a.gpuMs===null?'':'M'+x(a.at)+' '+y0+'V'+y(a.gpuMs)).join('')
 const dy=Math.floor(max/10)*5
 return '<div class="fr-plot"><div class="fr-scale"><span>'+max+'</span><span>'+dy+'</span><span>0</span></div>'+
 '<svg preserveAspectRatio="none" viewBox="0 0 620 120" role="img" aria-label="画面间隔与 GPU 时间">'+
 '<defs><linearGradient id="frFade" x2="0%" y2="100%"><stop stop-color="var(--accent)" stop-opacity=".24"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>'+
 '<path d="M0 120'+line+'V120Z" fill="url(#frFade)"/>'+
 '<path stroke="var(--rim)" d="M0 '+y(dy)+'H620M0 119H620"/>'+
 '<path stroke="var(--compare)" d="'+gpu+'" opacity=".63" stroke-width="'+Math.max(.3,Math.min(5,xmax*.67/rows.length))+'"/>'+
 '<path stroke="var(--accent)" d="M0 '+y(rows[0].dt)+line+'" stroke-linejoin="round" stroke-width="1.65" fill="none"/>'+
 '<path stroke="var(--secondary)" opacity=".72" d="M0 '+y(1000/60)+'H620" stroke-dasharray="5 5"/>'+
 '</svg></div><div class="fr-time"><span>0 s</span><span>'+fixed(s.seconds/2)+' s</span><span>'+fixed(s.seconds)+' s</span></div>'
}
function kpi(name:string,text:string,unit=''){
 return '<div><span>'+name+'</span><b>'+text+'</b><small>'+unit+'</small></div>'
}
function stamp(r:RunRecord){
 const {config:c,score:s,memory:m}=r,d=c.device
 const label=r.reason==='complete'?'测量完成':r.reason==='finished'?'实验提前结束':'手动结束'
 return '<div class="fr-title"><strong id="runName"></strong><span>'+d.width+' × '+d.height+'　'+c.hz+' Hz　'+c.speed+'×</span></div>'+
 '<div class="fr-kpis">'+kpi('平均帧率',fixed(s.fps,1),'FPS')+kpi('帧间隔 P95',fixed(s.frame.p95,1),'ms')+kpi('实时因子',fixed(s.rtf,3))+kpi('每步求解',fixed(s.msPerStep),'ms')+'</div>'+
 '<div class="fr-legend"><span>帧间隔</span><span>GPU</span><i>60 FPS</i><b>ms</b></div>'+
 plot(r)+
 '<table aria-label="耗时统计"><thead><tr><th>耗时 · ms</th><td>均值</td><td>P50</td><td>P95</td><td>最大</td></tr></thead><tbody>'+
 row('帧间隔',s.frame)+row('主线程',s.main)+row('绘制提交',s.render)+row('GPU',s.gpu)+'</tbody></table>'+
 '<div class="fr-summary">'+label+'　'+s.frame.count+' 个帧间隔　'+s.steps+' 步　'+s.batches+' 批　GPU 有效 '+(s.gpu?.count??0)+' / '+s.frame.count+'</div>'+
 '<details><summary>'+icon('Boxes',14)+'内存与环境 <em>图形资源估算 '+mib(m.estimatedBytes)+'</em>'+icon('ChevronDown',13)+'</summary>'+
 '<div class="fr-data"><span>几何与实例<b>'+mib(m.assets.geometry)+'</b></span><span>贴图与环境<b>'+mib(m.assets.textures)+'</b></span>'+
 '<span>阴影附件<b>'+mib(m.assets.shadows)+'</b></span><span>成像缓冲<b>'+mib(m.film)+'</b></span>'+
 '<span>JS 堆报告值<b>'+mib(m.jsHeapBytes)+'</b></span><span>MSAA 样本<b>'+d.samples+'</b></span></div>'+
 '<p id="frDevice"></p><p>主画面平均 '+fixed(s.calls!.mean,0)+' 次绘制，'+fixed(s.triangles!.mean,0)+' 个三角形。图形资源按引用的逻辑尺寸计数，未计默认交换缓冲与驱动分配'+(m.assets.omitted?'，略过 '+m.assets.omitted+' 个未知贴图':'')+'。显存驻留量未知。JS 堆范围由浏览器决定。</p></details>'+
 '<details><summary>'+icon('Timer',14)+'计时方法<em>STEP '+s.startTick+' – '+s.endTick+'</em>'+icon('ChevronDown',13)+'</summary>'+
 '<p>预热 '+fixed(r.warmupMs/1000)+' s 后，按实际绘制的连续主画面统计。用绘制帧的循环起点计算间隔。主线程计入更新、绘制提交与标注，不含浏览器合成。GPU 异步查询含阴影。求解包含 Worker 步进和快照构造，排除消息传输。各项可以并行，不能直接相加。实时因子为物理时间除以墙钟时间。</p></details>'+
 '<div class="fr-save">'+btn('frJSON','Download','性能记录 JSON','记录 JSON')+btn('frCSV','Download','性能逐帧 CSV','逐帧 CSV')+'</div>'
}
export function mountReport(host:HTMLElement,r?:RunRecord){
 host.innerHTML=r?stamp(r):'<div class="fr-empty">'+icon('Activity',30)+'<strong>从当前步测量</strong><p>记录实际帧率、主线程与 GPU 时间、求解速度和图形资源。启动后窗口将关闭，测量结束时自动暂停。</p></div>'
 if(!r)return
 const {config:c}=r
 el('frDevice').textContent=c.device.gpu+' · '+c.device.hardwareConcurrency+' 逻辑线程 · '+(c.desktop?'桌面':'浏览器')+' · '+(c.compute??'CPU')+' · '+c.view+(c.instances?c.multiDraw?' · 多重绘制':' · 实例绘制':' · 逐件绘制')+(c.waveGrid?' · 波面 '+c.waveGrid:'')
 el('runName').textContent=c.name
}
