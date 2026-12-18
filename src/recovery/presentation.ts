import type {StationFrame} from './run.ts'
import {outlets,codes,roles,names,unitKeys,stations,phases,site,clockText,type Unit,type Phase} from './spec.ts'
import {opposingForce,reverseDrive} from './extractor.ts'
import {btn,icon,sceneIcons} from '../ui/layout.ts'
import type {Frame} from '../experiments/lab.ts'
export const ended=(f:StationFrame)=>['success','failed','aborted'].includes(f.phase)
export const lit=(s:StationFrame,key:Unit)=>s.units[key]&&s.units[key]!.stop<0&&!s.units[key]!.locked
const f=(n:number,k=1)=>n.toFixed(k)
export function focusOn(s:StationFrame):Unit|'station'{
 if(!s.tick||ended(s)||s.awaiting)return 'station'
 if(!s.sight)return 'uav'
 const h=s.units.humanoid,k=s.units.quadruped,v=s.units.ugv
 if(s.bus){
  if(lit(s,'humanoid')&&(s.permit||s.repair?.stage==='extract'))return 'humanoid'
  if(s.unplugged&&lit(s,'ugv'))return 'ugv'
  return 'station'
 }
 if(!s.hotId&&k&&k.step>=2)return 'quadruped'
 if(!s.tail&&lit(s,'usv'))return 'usv'
 if(!s.isolated&&h&&lit(s,'humanoid'))return 'humanoid'
 if(v&&s.dock<0)return 'ugv'
 if(lit(s,'humanoid'))return 'humanoid'
 return 'station'
}
export function describe(s:StationFrame){
 if(s.why)return s.why
 if(s.phase==='success')return '固定泵独立维持两池水位，移动电源已回收。五台设备均已撤回。'
 if(s.phase==='aborted')return '已中止调度。可回看记录或载入进度，追查中止前的现场状态。'
 if(s.awaiting)return '根据扬程、预计耗电与接驳距离派出电源车。若继续仿真，来水仍会累积。'
 if(!s.sight)return '主回路跳闸，前池仍在涨水。无人机须穿过航门，读出水位和来水流量。'
 if(!s.hotId&&!s.tail)return '无人艇测量排口尾水，四足机器人沿管廊寻找故障热源。两路并行。'
 if(!s.hotId)return '已选'+outlets[s.route!.branch]+'，正在核实故障回路，确认后才能实施隔离。'
 if(!s.route)return '已定位 '+stations[s.hotId]+' 路热故障。等待无人艇复核尾水，计算两个接驳点的耗电。'
 if(!s.isolated)return '人形机器人正前往 '+stations[s.hotId]+' 路隔离板，电源车携带电池前往'+outlets[s.route.branch]+'。'
 if(!s.coupling)return stations[s.isolated]+' 路已隔离。电源车须对准'+outlets[s.route.branch]+'并稳定驻车，方可送电。'
 if(!s.bus)return '故障已隔离且移动电源就位。等待人形机器人按下并释放送电板。'
 const a=s.repair
 if(a&&s.measured){
  const drop=s.measured.fore-s.measured.well
  if(a.stage==='choose')return '估计反转阻力 '+f(opposingForce(drop),0)+' N，极限牵引力 '+reverseDrive.stall+' N。直接反转维持当前排水，停泵均压会降低阻力。'
  if(a.stage==='equalize')return '停泵回补泵井。实测压差水头 '+f(1000*drop)+' mm，低于 '+(1000*reverseDrive.permitDrop)+' mm 时改派 H-24。'
  if(a.stage==='extract')return a.free?'卡物已退出导槽，等待手掌离开触板。':a.held?'反转行程 '+f(1000*a.travel)+' / 180 mm　·　电机 '+f(a.heat)+' / 67 °C。保持手掌接触，观察链条位移。':'H-24 改去操作保持式反转触板。必须站稳并持续压住触板才能解卡。'
  if(a.stage==='wipe')return '反向行程已达标，清污耙正在正向清除积污。H-24 返回复位工位。'
 }
 if(s.clean)return '拦污耙正在动作。控制器根据压差、功耗与行程判断污堵是否解除。'
 if(!s.ready&&s.reset)return '复位触板已释放，等待控制器下一次采样确认启动。'
 if(!s.ready&&s.permit)return '液位和温度满足复位条件。等待 H-24 触发复位板并收臂。'
 if(!s.ready&&s.manual)return '已人工停应急泵。来水仍在累积，注意前池溢流风险。'
 if(!s.ready)return '前池降至 1.04 m 以下、故障回路冷却到 43 °C 以下，才能复位固定泵。'
 if(!s.solo)return '固定泵正在接管。确认排量超过来水且水位或余电达到切换条件后，切离应急泵。'
 if(!s.unplugged)return '等待应急泵轴停转且端口电流归零，再断开接驳。'
 if(!s.returned)return '外电已断开。电源车沿车辙返回安全区，固定泵独立调节水位。'
 if(s.proof>=1)return '传感器与求解器分别核对水位、流量和供电，任一条件失守将重新计时。'
 if(s.fore>site.safe||s.well>site.safe)return '固定泵独立排水，两池均低于 0.50 m 后才能开始稳态验收。'
 return '水位已降至安全线，正在收敛到流量平衡。出入流量差需小于 3 L/s。'
}
export const phaseTitle=(s:StationFrame)=>ended(s)?phases[s.phase]:s.awaiting?'选择接驳点':s.repair?.stage==='choose'?'清污耙卡堵':s.repair?.stage==='equalize'?'停泵均压':s.repair?.stage==='extract'?'带载解卡':s.clean?'清理拦污栅':s.permit&&!s.reset?'主泵复位':s.solo&&!s.returned&&s.unplugged?'回收电源':phases[s.phase]
export function phaseIndex(phase:Phase){
 return [['survey','diagnose'],['deploy'],['prime','recover'],['regulate','prove','success']].findIndex(a=>a.includes(phase))
}
export function roleDetail(s:StationFrame,key:Unit,frame:Frame){
 const u=s.units[key]!,v=frame.values
 const value=key==='uav'?'高度 '+f(v.y,2)+' m':key==='usv'?'声测 '+(v.opMean>0?f(v.opMean,3)+' m':'待采样'):
  key==='quadruped'?'测温 '+(v.opMean>0?f(v.opMean)+' °C':s.hotId?f(s.secondC)+' °C':'待对准'):key==='ugv'?
   (u.locked?'供电 '+f(s.power/1000,2)+' kW':f(v.speed,2)+' m/s'):'触板 '+f(v.opTravel,2)+' mm'
 return f(u.distance,1)+' m　·　'+value+'　·　'+f(u.wh,2)+' Wh'
}
export const chartModes=['水位','流量','供电','温度'] as const
export function layout(){
 return `<header>
  <div class="brand"><img alt="" src="/desktop.svg"><strong>Reality <span>Engine</span></strong><i></i>${btn('returnLab','LayoutGrid','返回实验室','实验室')}</div>
  <button id="setup" title="设置事故初态与调度方式">${icon('SlidersHorizontal',16)}<span id="scenario">暴雨停机</span>${icon('ChevronDown',13)}</button>
  <div class="actions">${btn('compare','ChartNoAxesCombined','对照实验与复算','对照实验')}${btn('brief','FileBox','任务简报与判据','任务简报')}${btn('files','FolderOpen','存档与导出','存档')}</div>
 </header>
 <main>
  <div class="full" data-space="sim" id="stage">
   <div class="render" id="plant"><div class="pin" id="pinFore"></div><div class="pin" id="pinWell"></div></div>
   <div class="render" id="field" hidden><canvas width="78" height="78" hidden id="axes"></canvas></div>
   <div class="eyebrow"><span class="dot"></span>长程任务 <i></i> SB &nbsp; 03</div>
   <div class="hero"><h1 id="heading">南湾泵站抢排</h1><p id="goal">恢复固定泵独立排涝，安全撤回全部设备</p></div>
   <div id="camera">${btn('angle','Camera','切换视角','总览')}${btn('orient','Focus','复位视角')}${btn('expand','Maximize2','展开三维视图')}</div>
   <div class="hud" id="hud"></div>
   <nav id="feeds" aria-label="监看设备">
    <button data-view="auto" id="cam-auto" title="根据任务阶段自动切换现场">${icon('ScanEye',17)}<span>自动跟随<small id="autoText">按任务切换</small></span></button>
    <button data-view="station" id="cam-station" title="锁定泵站剖面">${icon('Waves',18)}<span>泵站<small id="plantState">剖面</small></span></button>
    ${unitKeys.map(k=>'<button data-view="'+k+'" id="cam-'+k+'" title="'+names[k]+' · '+roles[k]+'">'+icon(sceneIcons[k],18)+'<span>'+codes[k]+'<small id="status-'+k+'">'+roles[k]+'</small></span></button>').join('')}
   </nav>
  </div>
  <aside>
   <div class="switches"><span id="sys">任务进度</span><button id="evidence">${icon('ScanLine',14)} 调度依据</button></div>
   <section class="cause"><h2 id="phase"></h2><div class="phaseLine">${['研判','接驳','排水','验收'].map((n,i)=>'<span id="stage-'+i+'">'+n+'</span>').join('')}</div>
    <p id="reason"></p>
    <div id="repair" hidden><button id="unload">停泵均压</button><button id="pull">直接反转</button></div>
    <div id="choose" hidden><button id="east"></button><button id="west"></button></div>
   </section>
   <section class="levels">
    <div class="switches"><span id="levelLabel">前池水位</span><button id="curve" title="切换水位、流量、功率与温度曲线">${icon('ChartSpline',14)}<span>水位</span>${icon('ChevronRight',12)}</button></div>
    <div id="metric"><div><strong id="number">—</strong> <em id="dimension">m</em></div><span id="benchmark"></span></div>
    <div id="plot"><canvas id="graph"></canvas><div id="pointer" hidden></div></div>
    <div class="plotLabel"><span id="chartA"></span><span id="chartB"></span><time id="plotRange">00:00</time></div>
   </section>
   <section class="data">
    ${['来水 / 外排','故障回路','移动电源','格栅堵塞率','独立稳态'].map((v,i)=>'<div><span'+(i===3?' id="grateLabel"':'')+'>'+v+'</span><b id="r'+i+'">—</b></div>').join('')}
   </section>
   <section class="controls">
    <div class="switches"><span>现场控制</span><button id="abort">中止任务</button></div>
    <div id="operation">${btn('aux','Power','暂停或恢复应急泵','停应急泵')}${btn('clean','RefreshCcw','启动一次清污','<span id="cleanText">清污</span>')}</div>
    <div id="again" hidden>${btn('fork','Waypoints','复算到测深完成，重新选择接驳点','重选接驳点')}${btn('match','ChartNoAxesCombined','对比已结束的任务','对比结果')}</div>
    <button id="refit" hidden>${icon('RefreshCcw',15)}回到卡堵时重做抢修</button>
   </section>
  </aside>
 </main>
 <footer>
  <div class="transport">${btn('play','Play','开始或暂停 · 空格','开始任务','cta')}${btn('step','SkipForward','单步 0.1 秒 · →')}${btn('restart','RotateCcw','重置工况')}
   <label class="tempo"><select id="speed" aria-label="期望仿真倍率"><option value="-1">智能加速</option><option value="0.25">0.25×</option><option value="1">1×</option><option value="4">4×</option><option value="20">20×</option><option value="60">60×</option><option value="0">最快</option></select>${icon('ChevronDown',12)}</label>
  </div>
  <div class="clock"><time id="clock">00:00.0</time><small id="pace">就绪</small></div>
  <div id="line"><input id="time" type="range" min="0" max="0" value="0" aria-label="回看已求解的任务进度"><div id="bookmarks"></div><div><span id="latest"></span><button id="live">回到最新</button></div></div>
  ${btn('journal','ListTree','任务日志与复盘','任务日志')}
 </footer>
 <dialog id="modal"><div class="banner"><h2></h2>${btn('close','X','关闭')}</div><div id="body"></div></dialog>
 <div role="status" id="toast" hidden></div>
 <input type="file" id="import" accept=".json,application/json" hidden>`
}
export function badge(s:StationFrame){
 if(ended(s))return phaseTitle(s)
 if(s.unplugged)return '独立运行'
 if(s.ready)return '并泵接管'
 if(s.bus)return s.manual?'应急停泵':'应急供电'
 if(s.coupling)return '电源就位'
 return '断电'
}
export function activity(s:StationFrame,k:Unit){
 const u=s.units[k]
 if(!u)return ['待命','waiting']
 if(u.stop>=0)return ['已归位','done']
 if(s.phase==='failed'||s.phase==='aborted')return ['中断','stop']
 if(u.locked)return [k==='ugv'?'驻车供电':u.step===1?'等待接驳':'等待复位','lock']
 if(u.step>=u.nodes-1||k==='ugv'&&u.step>=u.nodes/2)return ['撤回中','active']
 if(k==='humanoid')return [u.nodes===5?['隔离回路','应急送电','带载解卡','主泵复位'][u.step]:['隔离回路','应急送电','主泵复位'][u.step],'active']
 if(k==='usv')return ['排口测深','active']
 if(k==='uav')return [s.sight?'返航中':'读取水尺','active']
 return [k==='quadruped'?'热源定位':'运输电源','active']
}
export function incidentTitle(s:StationFrame){return clockText(s.t,true)+' · '+(s.why||phaseTitle(s))}
