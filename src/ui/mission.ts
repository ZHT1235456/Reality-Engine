import type {Frame,Lab,Values} from '../experiments/lab.ts'
import {el,icon} from './layout.ts'
import {forPlatform,statusText,faults,type Plan} from '../missions/plans.ts'
import {diagnosis,workCsv,workRecord} from '../missions/record.ts'
import './mission.css'

type Actions={open:(id:string)=>void;record:()=>void}
function describe(p:Plan,v:Values){
 if(v.opFault)return faults[v.opFault]+'，已保存此前的有效记录'
 if(v.opState===2)return '正在保持当前位置，能耗及限时继续计入。'
 if(v.opState===3){
  if(p.platform==='ugv'&&v.opLocal===7)return '已撤离 · 打开任务记录查看沉陷梯度'
  if(p.platform==='quadruped')return '复核阀组 0'+(v.opHot+2)+' · '+(v.opAlarm?'高温报警':'未超阈值')
  if(p.platform==='usv')return '已返回起点 · 往返斜距差 '+v.opRepeat.toFixed(1)+' mm'
  if(p.platform==='humanoid')return p.steps.filter(g=>g.work).length+' 次联锁复位 · 峰值 '+v.opPeak.toFixed(1)+' N'
  if(p.platform==='uav')return '归位悬停 · 无碰通过 '+v.opGates+' 道航门'
  return v.opRounds%2?'测线采样结束 · 终点驻车':'复测结束 · 已退回入口'
 }
 if(p.platform==='humanoid'&&v.opMode)return v.opMode===1?(v.opHand===-1?'左':'右')+'肩伸展，检测触板行程':'压下已确认，收臂并检查复位'
 if(p.platform==='ugv'&&v.opReverse&&v.opLocal<4)return '倒车回访，确认四轮受载并复测砂层沉陷'
 if(p.platform==='quadruped'&&v.opLocal===3&&v.opHot>=0)return '复测阀组 0'+(v.opHot+2)+' · 首测 '+v.opMaximum.toFixed(1)+' °C'
 return p.steps[v.opIndex].detail+' · X '+v.opTargetX.toFixed(2)+' m'
}
function stamp(id:string,text:string){
 const node=el(id)
 if(node.textContent!==text)node.textContent=text
}
const pad=(v:number)=>String(v).padStart(2,'0')
export function setupOperation(lab:Lab,a:Actions){
 const plan=lab.rig.mission?.plan,link=forPlatform(lab.def.id)
 const entry=el('operationEntry'),box=el('missionDeck')
 entry.hidden=!plan&&!link
 entry.innerHTML=icon(plan?'ArrowUpFromLine':'Waypoints',14)+(plan?'外场实验':'长程任务')+icon('ArrowUpRight',12)
 entry.onclick=()=>{const id=plan?.platform??link?.id;if(id)a.open(id)}
 box.hidden=!plan
 el('workspace').classList.toggle('inMission',!!plan)
 box.replaceChildren();delete box.dataset.step
 if(!plan)return
 box.innerHTML=`<div class="missionRow"><span id="opStatus"></span><span id="opStep"></span></div>
 <div class="missionTrack">${plan.steps.map(()=>'<i></i>').join('')}</div>
 <strong id="opTitle"></strong><p id="opDetail"></p>
 <div class="missionReadings">
 <div><small>距目标 · m</small><b id="opDistance"></b></div>
 <div><small>航程 · m</small><b id="opPath"></b></div>
 <div><small>耗电 · Wh</small><b id="opPower"></b></div>
 <div><small id="opLabel"></small><b id="opReading"></b></div>
 </div><button id="opLog">${icon('ChartSpline',16)}任务记录<span id="opCount"></span>${icon('ChevronRight',14)}</button>`
 el('opLog').onclick=a.record
 const bars=Array.from(box.querySelectorAll('.missionTrack i'))
 const linkSensor=plan.platform==='humanoid'
 stamp('opLabel',linkSensor?'接触力 · N':plan.measure+' · '+plan.unit)
 return (f:Frame)=>{
  const v=f.values,step=v.opIndex
  const state=String(v.opState)
  if(box.dataset.state!==state)box.dataset.state=state
  if(box.dataset.step!==step+'-'+v.opDone){
   box.dataset.step=step+'-'+v.opDone
   bars.forEach((b,i)=>b.className=i<v.opDone?'done':i===step?'here':'')
  }
  stamp('opStatus',state==='0'&&!f.tick?'准备就绪':statusText[v.opState])
  stamp('opStep',v.opRounds>1?'第 '+v.opRound+' / '+v.opRounds+' 轮':pad(Math.min(plan.steps.length,step+1))+' / '+pad(plan.steps.length))
  const last=v.opDone-1
  const justAccepted=last>=0&&v.opElapsed-v['done'+last]<lab.dt+1e-7&&v.opState<2
  stamp('opTitle',v.opState===3?'任务完成':justAccepted?plan.steps[last].name+' · 已验收':plan.steps[step].name)
  const measuring=v.opWindow>0&&v.opSamples>0&&v.opState===1&&!v.opFault
  const finding=lab.p.survey&&v.opState===3?diagnosis(plan,lab.p,v)[0]:undefined
  stamp('opDetail',finding?finding.summary:measuring?'有效采样 '+v.opValid.toFixed(1)+' / '+v.opWindow.toFixed(1)+' s　·　'+v.opSamples+' 帧':justAccepted?'下一节点　'+plan.steps[step].name:describe(plan,v))
  stamp('opDistance',v.opError.toFixed(2));stamp('opPath',v.opDistance.toFixed(2))
  stamp('opPower',v.opEnergy.toFixed(3))
  if(linkSensor)stamp('opLabel',(v.opHand===-1?'左手':'右手')+'接触力 · N')
  if(!linkSensor)stamp('opLabel',(v.opTotal&&!v.opSamples?'上次读数':plan.measure)+' · '+plan.unit)
  stamp('opReading',linkSensor?v.opForce.toFixed(2):v.opTotal?v.opValue.toFixed(plan.digits):'—')
  stamp('opCount',v.opDone+' / '+plan.steps.length)
  const nodes=el('commands').querySelectorAll('button')
  nodes.forEach((b,i)=>b.disabled=v.opState>=3||i===0&&v.opState===2||i===1&&v.opState!==2)
 }
}
/** Only read frames through the playhead. No knowledge of the future is
 * published when inspecting an earlier segment of a recorded mission. */
export function showOperation(lab:Lab,frames:Frame[],index:number,show:(title:string,html:string)=>void,go:(i:number)=>void,save:(suffix:string,data:string)=>void){
 const plan=lab.rig.mission!.plan,v=frames[index].values,r=workRecord(plan,lab.p,v)
 const time=Math.max(.01,frames[index].time)
 const range=Math.max(1,...plan.steps.map(p=>p.x),...frames.slice(0,index+1).map(f=>f.values.opX))
 const x=(t:number)=>(16+568*t/time).toFixed(2),y=(u:number)=>(115-u*93/range).toFixed(2)
 const points=frames.slice(0,index+1).filter(f=>f.values.opAge>=0).map(f=>x(f.time)+','+y(f.values.opX))
 const lines=r.steps.map((s,i)=>s.arrived?`<circle cx="${x(s.time!)}" cy="${y(s.x!)}" r="4"><title>${i+1} · ${s.station}</title></circle>`:'').join('')
 const details=r.steps.map((s,i)=>`<tr class="${s.arrived?'accepted':''}">
  <td><button data-at="${i}" ${s.arrived?'':'disabled'}>${r.tours.length>1?s.round+' · ':pad(i+1)+'　'}${s.station}${s.arrived?icon('ArrowUpRight',13):''}</button></td>
  <td>${s.time?.toFixed(2)??'—'}</td><td>${s.x?.toFixed(2)??'—'}</td><td>${s.samples||'—'}</td>
  <td>${s.mean?.toFixed(plan.digits)??'—'}</td><td>${s.std?.toFixed(plan.digits+1)??'—'}</td></tr>`).join('')
 const route=lab.rig.mission!.route
 const lateral=(x:number,z:number)=>[16+x*56.8,60-z*190].join(',')
 const track=route?frames.slice(0,index+1).map(f=>lateral(f.values.opX,f.values.opZ)).join(' '):''
 const comparison=route?`<div class="missionRow"><strong>碎石路横向跟踪</strong><span>虚线为规划路线 · 实线为定位读数</span></div>
 <svg role="img" aria-label="俯视路径对照" viewBox="0 0 600 124">
 <path d="M16 60H584" stroke="currentColor" opacity=".2"/>
 <polyline points="${route.map((z,i)=>lateral(i*.25,z)).join(' ')}" fill="none" stroke="currentColor" stroke-dasharray="5 3" stroke-width="1.5"/>
 <polyline points="${track}" fill="none" stroke="var(--accent)" stroke-width="2"/>
 <text x="16" y="119">0 m</text><text x="584" y="119" text-anchor="end">10 m</text></svg>`:''
 show(plan.code+'　/　'+plan.title,`<section class="operationLog">
 <div class="missionRow"><strong>${r.status}　${r.completed} / ${r.expected}</strong><span>${v.opElapsed.toFixed(2)} / ${r.limit_s} s</span></div>
 <p>${describe(plan,v)}</p>
 ${lab.p.survey&&plan.platform==="humanoid"?'<p>左手峰值力 '+v.opLeftPeak.toFixed(2)+' N　右手峰值力 '+v.opRightPeak.toFixed(2)+' N</p>':''}
 <div class="missionStats"><span>水平航程　${v.opDistance.toFixed(2)} m</span><span>累计耗电　${v.opEnergy.toFixed(3)} / ${lab.p.allowance} Wh</span><span>验收样本　${r.acceptedSamples}</span></div>
 ${r.findings.map(a=>'<div class="workFinding"><strong>'+(r.tours.length>1?'第 '+a.round+' 轮 · ':'')+a.title+'</strong><span>'+a.summary+'</span></div>').join('')}
 <svg role="img" aria-label="已记录的纵向定位随时间变化" viewBox="0 0 600 140">
  <path d="M16 22H584M16 68H584M16 115H584" fill="none" stroke="currentColor" opacity=".13"/>
  <text x="16" y="13">${range.toFixed(1)} m</text><text x="16" y="134">0 s</text><text x="584" y="134" text-anchor="end">${time.toFixed(1)} s</text>
  <polyline points="${points.join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2"/>${lines}
 </svg>
 ${comparison}
 <p>定位 X 随时间变化，圆点表示已验收节点。点击节点可回看完成时刻。</p>
 ${r.tours.length>1?'<div class="logTable"><table><thead><tr><th>连续作业</th><th>本轮用时 s</th><th>本轮航程 m</th><th>本轮耗电 Wh</th></tr></thead><tbody>'+r.tours.map(t=>'<tr><td>第 '+t.round+' 轮</td><td>'+(t.duration_s?.toFixed(2)??'—')+'</td><td>'+(t.distance_m?.toFixed(2)??'—')+'</td><td>'+(t.energy_Wh?.toFixed(3)??'—')+'</td></tr>').join('')+'</tbody></table></div>':''}
 <div class="logTable"><table><thead><tr><th>任务节点</th><th>完成 s</th><th>X m</th><th>帧数</th><th>均值</th><th>样本标准差</th></tr></thead><tbody>${details}</tbody></table></div>
 <p>测量量为${plan.measure}（${plan.unit}）。计数仅包含完成作业时连续有效的观测。能耗来自对应驱动与供电模型，预算独立于电池容量。</p>
 <div class="modalButtons"><button id="opData">导出任务 CSV</button><button id="opJson">导出任务 JSON</button></div></section>`)
 el('opData').onclick=()=>save('-mission.csv',workCsv(plan,lab.p,v))
 el('opJson').onclick=()=>save('-mission.json',JSON.stringify(r,null,2))
 for(const b of el('content').querySelectorAll<HTMLButtonElement>('[data-at]'))b.onclick=()=>{
  const key='done'+b.dataset.at
  const i=frames.findIndex(f=>f.values[key]>=0)
  if(i>=0)go(i)
 }
}
