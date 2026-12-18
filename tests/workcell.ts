import {experiment,relative} from './harness.ts'
import {type V,sub,scale,norm,expQ,unit,rotate,zero} from '../src/math/linear.ts'
import {forward,jacobian,targetRates} from '../src/control/manipulator.ts'
import {metrology} from '../src/models/metrology.ts'
import {entity,pose,project,offset} from '../src/exchange/model.ts'
import {workcell} from '../src/experiments/workcell.ts'
import {rotatingTOI} from '../src/collision/ccd.ts'
import {Lab} from '../src/experiments/lab.ts'

export function testWorkcell(){
 experiment(9,'旋转接触 · 端部掠过平面和分离后回碰',check=>{
  const d=.27,R=.4
  let phase=0,early=0
  const rows=[]
  for(const w of [1,40,500,3000]){
   for(const sign of [-1,1]){
    const ref=(sign<0?Math.asin(d/R):Math.PI+Math.asin(d/R))/w
    const t=rotatingTOI(d,0,0,w,0,sign*R,6/w)
    if(Number.isFinite(rotatingTOI(d,0,0,w,0,sign*R,ref*.999)))early++
    phase=Math.max(phase,w*Math.abs(t-ref))
    rows.push({sign,w,ref,t})
   }
  }
  check('相角绝对误差',phase,1e-7,'rad')
  check('碰前误报',early,0)
  check('距离始终为正的误报',+Number.isFinite(rotatingTOI(.5,0,0,60,0,-.4,.06)),0)
  return {rows}
 })
 const design=metrology(),d=workcell()
 experiment(9,'四轴测量臂 · 质量分配和三维工具雅可比',check=>{
  const l=new Lab(d),a=l.rig.engineering!.compiled.report
  check('装配质量差',Math.abs(a.mass-3.6156),1e-10,'kg')
  check('外观部件差',Math.abs(a.parts-175),0)
  check('接触几何差',Math.abs(a.contacts-12),0)
  check('缺失惯量',+!a.release,0)
  const tool=design.tool!,q=[0,.62,-.13,.4,.04]
  let worst=0
  for(let k=0;k<8;k++){
   const doc=structuredClone(design)
   if(k){
    doc.links[0].q=expQ([.18,k*.023,-.12])
    doc.links[2].joint!.anchor=[.073,.004,-.09]
    doc.links[4].joint!.axis=unit([1,k*.28,-.43])
   }
   const {tip,ids,columns}=jacobian(doc,q,tool)
   const delta=1e-5
   const tcp=(z:number[])=>offset(forward(doc,z)[tool.link],tool.point)
   for(const [b,i] of ids.entries()){
    const Q=(direction:number)=>tcp(q.map((u,j)=>u+(j===i?direction*delta:0)))
    worst=Math.max(worst,norm(sub(columns[b],scale(sub(Q(1),Q(-1)),.5/delta))))
   }
   check('工具坐标 '+k,norm(sub(tip,tcp(q))),1e-13,'m')
  }
  check('中心差分雅可比列误差',worst,1e-9)
  const {q:Q}=design.links[2]
  return {worst,elbowCenter:rotate(Q,design.links[3].p)}
 })
 experiment(9,'差分逆运动学 · 主动限位、速度限幅与奇异姿态',check=>{
  const limits=design.links.map(b=>b.joint?.speed??1)
  const l=design.links.map(b=>b.joint?.limits??[0,0])
  const goal:V=[1.1,.7,-.6],tool=design.tool!
  let over=0,turn=0,maxCondition=0
  for(let j=0;j<64;j++){
   const q=l.map((p,i)=>p[(j>>i)&1])
   if(j===63)q[3]=103*Math.PI/180
   const {rates,condition}=targetRates(design,q,limits,tool,goal,12,.3)
   maxCondition=Math.max(maxCondition,condition)
   for(const i of [1,2,3,4]){
    over=Math.max(over,Math.abs(rates[i])-limits[i])
    const a=q[i]+rates[i]/12
    turn=Math.max(turn,a-l[i][1],l[i][0]-a)
   }
  }
  check('越过限位',turn,1e-12)
  check('超出额定速度',over,1e-12)
  check('条件估计有限',+!Number.isFinite(maxCondition),0)
  return {maxCondition}
 })
 experiment(9,'M-475 · 延迟编码闭环跟踪和在线改目标复算',check=>{
  const l=new Lab(d)
  const f=l.read()
  let maxError=0
  for(let i=0;i<325;i++){
   if(i===95){l.act('xGoal',281.5);l.act('yGoal',222.5)}
   l.step();maxError=Math.max(maxError,l.read().defect)
  }
  const final=l.frame(),rec=Lab.restore(d,JSON.parse(JSON.stringify(l.recipe())))
  check('初态距目标过近',Math.max(0,100-f.gap),0,'mm')
  check('末态定位偏差',final.values.gap,1,'mm')
  check('关节锚点间距',maxError,.05,'mm')
  check('相同操作重演差异',+(JSON.stringify(final)!==JSON.stringify(rec.frame())),0)
  return {gap:final.values.gap,originGap:f.gap,servoWork:final.values.servoWork,maxError}
 })
 experiment(9,'测量臂从 120 mm 自由跌落 · 碰撞耦合约束',check=>{
  const l=new Lab(d,{drive:0,fixed:0,clearance:120})
  const t=Math.sqrt(.24/9.81)
  let depth=0,defect=0,hit=Infinity,total=l.read().total,growth=0
  for(let i=1;i<=182;i++){
   l.step()
   const r=l.read()
   if(r.contacts)hit=Math.min(hit,l.w.time)
   growth=Math.max(growth,r.total-total)
   depth=Math.max(depth,r.depth);defect=Math.max(defect,r.defect)
  }
  check('首次接触所在采样步',Math.abs(hit-t),l.dt,'s')
  check('探测时穿透量',depth,.12,'mm')
  check('锚点误差',defect,.045,'mm')
  check('非物理能量增长',growth,.001,'J')
  check('碰后耗散',+(l.read().total>=total),0)
  return {t,hit,growth,depth,defect,total,last:l.read().total}
 })
 experiment(9,'工程物体 · 10 mm 立方体自由落下与固定工具点',check=>{
  const model=project('方块','RE','Y',[entity('体',{kind:'box',size:[.01,.01,.01]},pose())])
  model.tool={link:0,point:zero()}
  model.density=7800
  const l=new Lab(workcell(model),{clearance:15})
  for(let i=0;i<120;i++)l.step()
  check('重读密度后的质量',relative(l.read().mass,.0078),1e-12)
  check('静止高度',Math.abs(l.read().y-.005),2e-5,'m')
  check('末速',l.read().speed,1e-4,'m/s')
  check('无伺服时保持有限坐标',+![...Object.values(l.frame().extra),l.read().gap].every(Number.isFinite),0)
  return l.read()
 })
}
