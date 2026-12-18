import {experiment,relative} from './harness.ts'
import {Lab} from '../src/experiments/lab.ts'
import {getExperiment} from '../src/experiments/catalog.ts'
import {entryParameters} from '../src/experiments/trials.ts'
import {buildHuman} from '../src/models/human.ts'
import {buildDog} from '../src/models/dog.ts'
import {det,add,sub,rotate,norm,X,Z,scale} from '../src/math/linear.ts'
import {fairing} from '../src/geometry/fairing.ts'
import {stockProperties} from '../src/geometry/assembly.ts'
import {requireClosed} from '../src/geometry/loft.ts'
import {inspectionPoints,detailTarget} from '../src/view/robot-closeup.ts'
import {lensAxes,stereoRig,stereoPose} from '../src/view/boresight.ts'
import {kneeReserve} from '../src/robotics/anatomy.ts'

export function testRobotAssembly(){
 experiment(6,'分体护壳 · 截面闭合、轴向惯量与网格收敛',check=>{
  const R=.06,r=.057,h=.2,m=Math.PI*(R*R-r*r)*h
  const rows=[16,32,64,128].map(steps=>{
   let mass=0
   for(const arc of [[-90,90],[90,270]] as [number,number][]){
    const s=fairing([[0,0,R,R],[h,0,R,R]],R-r,{arc,power:1,steps:steps/2})
    if(s.kind!=='skin')throw Error('Missing skin')
    requireClosed(s.skin);mass+=stockProperties(s).mass
   }
   const body=fairing([[0,0,R,R],[h,0,R,R]],R-r,{power:1,steps})
   const p=stockProperties(body)
   check('两片体积差 '+steps,relative(mass,p.mass),1e-11)
   check('几何中心 '+steps,norm(sub(p.center,[0,h/2,0])),1e-12,'m')
   return {steps,volume:relative(p.mass,m),inertia:relative(p.inertia[4],m*(r*r+R*R)/2)}
  })
  for(const k of ['volume','inertia'] as const){
   check(k+' 加密误差比',Math.max(...rows.slice(1).map((r,i)=>r[k]/rows[i][k])),.26)
   check(k+' 最细相对误差',rows.at(-1)![k],.001)
  }
  return {rows}
 })
 experiment(6,'H-24 与 K-12 · 零件质量、惯量、胶垫球心与分体护具',check=>{
  const designs=[]
  for(const build of [buildHuman,buildDog]){
   const m=build(0,1,true,true),parts=m.assemblies.flatMap(a=>a.parts)
   const shells=parts.filter(p=>p.stock.kind==='skin')
   for(const c of shells)if(c.stock.kind==='skin')requireClosed(c.stock.skin)
   const count=m.kind==='human'?24:12
   check(m.kind+' 活动轴数',Math.abs(m.joints.length-count),0)
   check(m.kind+' 总质量闭合',Math.abs(parts.reduce((s,c)=>s+c.props.mass,0)-m.tree.mass),1e-10,'kg')
   // A positive payload occupies the telemetry tray on the K-12.
   // Compare two loaded configurations so the mounting set is identical.
   check(m.kind+' 附加载荷质量差',Math.abs(build(1.5,1,true,true).tree.mass-build(.5,1,true,true).tree.mass-1),1e-10,'kg')
   check(m.kind+' 非正定惯量',m.tree.links.filter(s=>{
    const I=s.inertia
    return !(I[0]>0&&I[0]*I[4]>I[1]*I[3]&&det(I)>0)
   }).length,0)
   let gap=0
   for(const leg of m.legs){
    const pads=m.assemblies[leg.end].parts.filter(c=>c.stock.kind==='ball'&&c.material==='rubber')
    check(leg.name+' 胶垫个数差',Math.abs(pads.length-leg.pads.length),0)
    for(const id of leg.pads){
     const pad=m.pads[id]
     gap=Math.max(gap,Math.min(...pads.map(c=>c.stock.kind==='ball'?norm(sub(c.p,pad.center))+Math.abs(c.stock.r-pad.r):Infinity)))
    }
   }
   check(m.kind+' 接触球心与半径误差',gap,1e-12,'m')
   if(m.kind==='human'){
    const l=m.legs[0],theta=Math.PI/9,margin=kneeReserve(l,theta)
    check('伸长余量的正运动学复核',Math.abs(l.a+l.b-margin-Math.hypot(l.b*Math.sin(theta),l.a+l.b*Math.cos(theta))),1e-12,'m')
   }
   designs.push({kind:m.kind,components:parts.length,skins:shells.length,axes:count,mass:m.tree.mass})
  }
  return {designs}
 })
 experiment(6,'双目镜座 · 装配光轴、基线、传感器外参与局部跟拍',check=>{
  let optics=0,angle=0,parallel=0,delta=0,stable=0,aim=0,laser=0
  const records=[]
  for(const id of ['humanoid','quadruped','stair','trail']){
   const human=id==='stair'||id==='humanoid'
   const baseline=human?.07378:.07626
   const masses=[]
   for(const eyeTrim of [-12,0,12]){
    const lab=new Lab(getExperiment(id),{...entryParameters(id),eyeTrim})
    const details=inspectionPoints(lab),snapshot=lab.frame(),cfg=lab.rig.sensors?.config
    check(id+' 特写缺失 '+eyeTrim,Math.abs(details.length-5),0)
    const m=lab.rig.assemblies![details[0].link]
    const [a,b]=lensAxes(m),pitch=lab.read().eyePitch
    parallel=Math.max(parallel,norm(sub(a.axis,b.axis)))
    angle=Math.max(angle,Math.abs(Math.atan2(-a.axis[1],a.axis[0])*180/Math.PI-pitch),Math.abs(pitch-eyeTrim-(human?56:42)))
    delta=Math.max(delta,norm(sub(sub(b.p,a.p),scale(Z,baseline))))
    masses.push(lab.read().mass)
    for(const d of details){
     const frame=snapshot.bodies[d.link],center=lab.rig.assemblies![d.link].props.center
     const origin=sub(frame.p,rotate(frame.q,center))
     aim=Math.max(aim,norm(sub(add(origin,rotate(frame.q,d.target)),detailTarget(snapshot,d))))
    }
    const pair=stereoRig(lab,details[0].link)
    for(const key of ['leftEye','rightEye'] as const){
     const {eye,look,up}=stereoPose(pair,snapshot,key)
     const reference=key==='leftEye'?a:b
     const f=snapshot.bodies[details[0].link],sight=sub(look,eye)
     aim=Math.max(aim,norm(sub(eye,add(f.p,rotate(f.q,reference.p)))),norm(sub(sight,rotate(f.q,reference.axis))),
      Math.abs(sight[0]*up[0]+sight[1]*up[1]+sight[2]*up[2]))
    }
    if(cfg){
     const cam=cfg.camera
     optics=Math.max(optics,norm(sub(cam.mount.p,a.p)),norm(sub(rotate(cam.mount.q,X),a.axis)),Math.abs(cam.baseline-baseline))
     laser=Math.max(laser,norm(sub(add(cfg.laser.mount.p,m.props.center),human?[.105,.147,0]:[.234,.095,0])))
     // Camera packets are delivered on a single simulation tick.
     let img=lab.rig.sensors?.read()?.image
     for(let i=0;i<30&&!img;i++){lab.step();img=lab.rig.sensors?.read()?.image}
     if(!img)throw Error('未收到双目首帧')
     const frame=snapshot.bodies[cfg.host]
     optics=Math.max(optics,norm(sub(img.pose.p,add(frame.p,rotate(frame.q,a.p)))),norm(sub(rotate(img.pose.q,X),rotate(frame.q,a.axis))))
     records.push({id,eyeTrim,pitch,baseline,samples:img.truth.filter(d=>d>0).length})
    }
   }
   stable=Math.max(stable,Math.max(...masses)-Math.min(...masses))
  }
  check('质量随安装角改变',stable,1e-11,'kg')
  check('左右轴不平行',parallel,1e-12)
  check('实测光轴角度偏差',angle,1e-10,'°')
  check('基线向量误差',delta,1e-12,'m')
  check('相机安装位姿与首帧外参偏差',optics,1e-11,'SI')
  check('激光器原点偏差',laser,1e-12,'m')
  check('局部特写目标误差',aim,1e-12,'m')
  return {records}
 })
}
