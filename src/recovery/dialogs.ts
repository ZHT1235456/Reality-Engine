import {el,icon} from '../ui/layout.ts'
import {incident,situations,limits,site,hz,stations,outlets,unitKeys,names,codes,roles,clockText,type Incident,type IncidentLog} from './spec.ts'
import {opposingForce,reverseDrive} from './extractor.ts'
import {describe,phaseTitle} from './presentation.ts'
import type {StationFrame} from './run.ts'

const round=(x:number,d=1)=>x.toFixed(d)
export function modal(title:string,html:string){
 const d=el<HTMLDialogElement>('modal')
 d.querySelector('h2')!.textContent=title
 el('body').innerHTML=html;el('body').scrollTop=0
 if(!d.open)d.showModal()
 el('close').onclick=()=>d.close()
 return d
}
export const sections=(pairs:[string,string][])=>pairs.map(([label,value])=>'<div class="lineItem"><span>'+label+'</span><b>'+value+'</b></div>').join('')
export function nameOf(p:Incident){
 return situations.find(a=>JSON.stringify(incident(a.p))===JSON.stringify(p))?.name??'自定义工况'
}
const all=[
 ['initial','初始水位','m',.01],['runoff','初始来水','L/s',1],['tide','浅滩静水深','m',.001],
 ['silt','来水含污量','g/m³',1],['charge','电源包荷电比例','0–1',.01],['instrumentLoss','水尺丢帧概率','0–1',.01],['seed','仪表种子','',1]
] as const
export function settings(p:Incident,start:(spec:Incident)=>void,used:boolean){
 const d=modal('工况与调度',`<form id="options">
  <div class="presets">${situations.map((v,i)=>'<button type="button" id="case'+i+'">'+v.name+'</button>').join('')}</div>
  <div class="edits">
  ${all.map(([key,label,unit,step])=>'<label>'+label+' <small>'+unit+'</small><input type="number" required min="'+limits[key][0]+'" max="'+limits[key][1]+'" step="'+step+'" name="'+key+'"></label>').join('')}
  <label>故障回路<select name="fault"><option value="1">A 路</option><option value="2">B 路</option><option value="3">C 路</option></select></label>
  <label>清污机构<select name="rake"><option value="1">可用</option><option value="0">卡滞</option></select></label>
  <label>卡堵处置<select name="rescue"><option value="0">保护停机</option><option value="1">自动均压抢修</option><option value="2">现场处置 · 卡堵后暂停</option></select></label>
  <label>电源车调度<select name="branch"><option value="0">按估算自动选择</option><option value="3">现场选路 · 测深后暂停</option><option value="1">指定东井直排</option><option value="2">指定西井旁通</option></select></label>
  </div>
  <p>现场选路会在测深完成时暂停，两个接驳点的预计能耗会同时显示。选择继续等待会让水位随来水变化。卡堵发生时若 H-24 仍在复位工位待命，可改派它操作反转触板。</p>
  <div class="modalActions"><button class="cta" type="submit">${used?'重置并应用':'应用工况'}</button></div></form>`)
 const form=el<HTMLFormElement>('options')
 const fill=(spec:Incident)=>{
  for(const [key,n] of Object.entries(spec))(form.elements.namedItem(key) as HTMLInputElement).value=String(+n)
  situations.forEach((o,i)=>el('case'+i).classList.toggle('current',nameOf(spec)===o.name))
 }
 fill(p);situations.forEach((v,i)=>{el('case'+i).onclick=()=>fill(incident(v.p))})
 form.oninput=()=>situations.forEach((_,i)=>el('case'+i).classList.remove('current'))
 form.onsubmit=e=>{
  e.preventDefault()
  const values=Object.fromEntries(Array.from(new FormData(form),([k,n])=>[k,k==='rake'?!!Number(n):Number(n)]))
  const spec=incident(values);d.close();start(spec)
 }
}
export function instructions(){
 modal('南湾泵站抢排',`<p class="intro">暴雨中，南湾泵站失去主回路供电。前池仍在进水。请恢复独立排涝，并把全部设备和电源包撤出现场。</p>
 <h3>设备之间如何交接</h3><ol class="briefing">
 <li>四旋翼从高处拍摄水位尺和堰尺，估计积水与来水。无人艇进入浅滩测深，机器狗同时定位异常热源。</li>
 <li>根据尾水、接驳距离和可用电量选路。无人车带载驶过沙地。人形机器人隔离故障，等待电源车可靠接驳，再压下送电板。</li>
 <li>若清污耙卡滞，先核对格栅两侧压差与反转能力。直接反转会保留当前排水指令。停泵均压会暂时减少排量，让水流回补泵井，降低解卡阻力。手掌须持续压住触板，直至卡物脱离。过热锁定会终止本次试验。也可先手动停泵，按空格让压差下降，再直接反转并手动恢复排水。</li>
 <li>应急泵先排水。前池低于 1.04 m、故障回路低于 43 °C 后，人形机器人复位固定泵。压差过大时自动清理格栅。</li>
 <li>固定泵接管，应急泵停转、端口断开，电源车沿车辙撤回。系统要在没有移动电源的情况下持续维持安全水位。</li>
 </ol><h3>通过条件</h3><p>五台设备全部归位，无溢流。两池水位低于 0.50 m，泵井高于 0.205 m，压差水头小于 70 mm，流量差小于 3 L/s。传感器和仿真真值各自持续合格至少 30 秒。任务上限 45 分钟。</p>
 <h3>操作</h3><p>空格开始或暂停，左右键单步，数字 0 切回自动跟随。拖动三维视图旋转、滚轮缩放。点设备切换，点曲线或日志回看。智能加速在设备动作时保留现场细节，在排水、冷却时提高推进倍率。以底部显示的实际倍率为准。</p>
 <p>各设备使用本地三维场地和共同的任务时钟。停稳后使用理想工位支承与待机耗电模型。泵站采用双控制体水量平衡，水面表示平均液位。电气、热力、泵曲线及几何为研究假设，未做实站标定。</p>`)
}
function reportGrid(s:StationFrame){
 return '<div class="kpis">'+[
  ['外排量',round(s.dcVolume+s.acVolume,2)+' m³'],['最高水位',round(s.crest,3)+' m'],['移动供电',round(s.wh)+' Wh'],['稳态窗口',round(Math.min(30,s.proof))+' s']
 ].map(([k,t])=>'<div><small>'+k+'</small><b>'+t+'</b></div>').join('')+'</div>'
}
export function evidence(s:StationFrame){
 const r=s.route,q=s.sight
 modal('调度依据 · '+clockText(s.t,true),`
 ${reportGrid(s)}
 <h3>现场观测</h3>
 ${sections([
  ['无人机 · 双尺',q?round(q.fore,3)+' m　'+round(q.inlet*1000)+' L/s':'等待取景'],
  ['无人艇 · 尾水高程 / 复测差',s.tail?round(s.tail,3)+' m　'+round(s.check!*1000)+' mm':'等待测深'],
  ['四足 · 热源初测与复核',s.hotId?stations[s.hotId]+' 路　'+round(s.firstC)+' / '+round(s.secondC)+' °C':'待核实'],
  ['供电车 · 偏差 / 耦合效率',s.dock>=0?round(s.dock*1000)+' mm　'+round(s.coupling*100)+'%':'尚未接驳'],
  ['人形 · 峰值触板力',s.relay?round(s.relay,2)+' N':'尚未接触']
 ])}
 <h3>路径与电量预算</h3>
 ${r?[r.east,r.west].map(v=>'<div class="routeBlock '+(!s.awaiting&&r.branch===v.branch?'use':'')+'"><strong>'+outlets[v.branch]+'　'+(v.branch===1?site.nearX:site.farX)+' m</strong><span>'+round(v.needWh,0)+' Wh</span><p>预计到站水位 '+round(v.arrivalLevel,3)+' m　·　'+(v.feasible?'有 22% 规划余量':'未满足规划余量')+'</p></div>').join('')+'<p>估算可用 '+round(r.east.availableWh,0)+' Wh。规划值估算接驳后至允许复位的用电。实际耗电还包含双泵过渡期与接驳损失。</p>':'<p>双尺观测与尾水测量通过后才能计算。</p>'}
 ${s.repair&&s.repair.stage!=='waiting'?'<h3>清污耙抢修</h3>'+sections([
  ['仪表水头差',round(1000*(s.measured!.fore-s.measured!.well))+' mm'],
  ['估计反转阻力 / 最大牵引力',round(opposingForce(s.measured!.fore-s.measured!.well),0)+' / '+reverseDrive.stall+' N'],
  ['反转触板 / 牵引力',(s.repair.held?'压住':'释放')+'　'+round(s.repair.force,0)+' N'],
  ['退出行程 / 目标',round(1000*s.repair.travel)+' / '+(reverseDrive.stroke*1000)+' mm'],
  ['电机温度 / 最高温度',round(s.repair.heat)+' / '+round(s.repair.peak)+' °C'],
  ['反转机械功 / 卡堵与反转输入',round(s.repair.work)+' / '+round(s.repair.input)+' J']
 ])+'<p>反转阻力随压差变化。过载时电机可能只发热而没有行程，温度达到 '+reverseDrive.cutoff+' °C 会锁定保护。</p>':''}
 <h3>泵站真值与仪表</h3>
 ${sections([
  ['前池 / 泵井',round(s.fore,3)+' / '+round(s.well,3)+' m'],
  ['延迟液位计',s.measured?round(s.measured.fore,3)+' / '+round(s.measured.well,3)+' m':'未通电'],
  ['固定泵 / 应急泵',round(s.mains*1000)+' / '+round(s.auxiliary*1000)+' L/s'],
  ['柜温 / 电池温度',round(s.hot)+' / '+round(s.batteryC)+' °C'],
  ['格栅水头差 / 已清除',round((s.fore-s.well)*1000)+' mm　'+round(s.removed,2)+' kg'],
  ['市电 / 移动电源',round(s.gridWh)+' / '+round(s.wh)+' Wh'],
  ['累计来水 / 溢出',round(s.inVolume,2)+' / '+round(s.spilled,3)+' m³'],
  ['净水量残差',s.massError.toExponential(2)+' m³']
 ])}
 <h3>设备航程与能耗</h3>
 ${sections(unitKeys.map(k=>{
  const u=s.units[k]
  return [codes[k]+' · '+names[k],u?round(u.distance)+' m　'+round(u.wh,3)+' Wh':roles[k]]
 }))}`)
}
export function journal(s:StationFrame,events:IncidentLog[],jump:(t:number)=>void){
 const d=modal('任务日志 · '+phaseTitle(s),reportGrid(s)+'<p>'+describe(s)+'</p><h3>选择事件回看对应时刻</h3><div class="events">'+
  events.map((e,i)=>'<button data-event="'+i+'" class="'+e.severity+'"><time>'+clockText(e.tick/hz,true)+'</time><div><strong>'+e.title+'</strong><p>'+e.detail+'</p></div>'+icon('ChevronRight',14)+'</button>').join('')+'</div>')
 for(const b of el('body').querySelectorAll<HTMLButtonElement>('[data-event]'))b.onclick=()=>{
  d.close();jump(events[Number(b.dataset.event)].tick)
 }
}
