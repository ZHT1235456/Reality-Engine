import {experiment,relative} from './harness.ts'
import {Lab} from '../src/experiments/lab.ts'
import {doublePendulum,pendulum,gears,oscillator} from '../src/experiments/mechanisms.ts'
import {Tree,wrench,pointState,type Link} from '../src/multibody/spatial.ts'
import {World} from '../src/dynamics/world.ts'
import {Connection} from '../src/multibody/joints.ts'
import {expQ,diag,zero,X,Y,Z,sub,scale,norm,dot,rotate,type V} from '../src/math/linear.ts'
import {box,sphere} from '../src/geometry/shapes.ts'
import {Assembly,plate,filletRect,stockProperties,tube,bodyFromAssembly,block} from '../src/geometry/assembly.ts'
import {materials,property,isotropic} from '../src/materials/database.ts'

export function testMultibody(){
 experiment(2,'物性单位与组合质量属性',check=>{
  const required='ss304 c1020 al6061 ti64 cfrp gfrp float tempered pom rubber silicone foam fir concrete clay sand water seawater air structuralSteel'.split(' ')
  const ids=new Set(materials.map(m=>m.id))
  check('缺少的材料预设',required.filter(k=>!ids.has(k)).length,0)
  check('材料标识重复',materials.length-ids.size,0)
  check('缺少来源条数',materials.filter(m=>!m.source.startsWith('https:')||!m.condition).length,0)
  check('三维各向同性剪切模量',relative(isotropic(68.9e9,.33).G,25.90225564e9),1e-8)
  let failed=false
  try{property('cfrp','nu')}catch{failed=true}
  check('缺失物性未阻止求解',Number(!failed),0)
  const a=new Assembly(),s=plate(filletRect(2,1,0),.01,[{x:.5,z:0,r:.1}])
  a.add({name:'板',stock:s,material:'al6061',collision:true})
  const p=stockProperties(s),m=a.build()
  check('偏心孔质量误差',Math.abs(m.props.mass-(2-Math.PI*.01)*27),1e-10,'kg')
  check('质心偏移',Math.abs(p.center[0]+.5*Math.PI*.01/(2-Math.PI*.01)),1e-12,'m')
  const ring=stockProperties(tube(.1,.05,.06))
  check('圆环轴向惯量误差',Math.abs(ring.inertia[4]-Math.PI*.05/2*(.1**4-.06**4)),1e-15)
  a.group('mount',[1,2,3],expQ(Y,.7))
  a.add({group:'mount',name:'load',stock:block(.1,.2,.3),material:'pom',mass:2,collision:true,p:[0,0,1]})
  const b=a.build(),body=new World().add(bodyFromAssembly(b,'m',[0,0,0],expQ(X,.3)))
  check('碰撞几何与装配坐标同步',norm(sub(body.world(body.colliders[1].offset),rotate(body.q,b.parts[1].p))),1e-12,'m')
 })
 experiment(2,'单摆非线性周期',check=>{
  const rows=[]
  for(const angle of [8,30,60]){
   const l=new Lab(pendulum,{angle},960)
   let max=0
   for(let i=0;i<4*960;i++){l.step();max=Math.max(max,Math.abs(l.read().drift))}
   // Complete elliptic integral by arithmetic/geometric mean.
   let a=1,b=Math.cos(angle*Math.PI/360)
   for(let j=0;j<12;j++)[a,b]=[(a+b)/2,Math.sqrt(a*b)]
   const theory=2*Math.PI/Math.sqrt(9.81)/a,observed=l.read().period
   check(angle+'° 周期相对误差',relative(observed,theory),.002)
   check(angle+'° 最大杆长误差',max,50,'µm')
   rows.push({angle,observed,theory,max})
  }
  return {rows}
 })
 experiment(2,'双摆约束与步长收敛',check=>{
  const rows=[]
  for(const hz of [240,480,960]){
   const l=new Lab(doublePendulum,{},hz),initial=l.read().total,ref=initial-9.81*(2*2.2-1.8)
   let max=0,drift=0
   for(let i=0;i<hz*3;i++){l.step();const v=l.read();max=Math.max(max,v.drift);drift=Math.max(drift,Math.abs(v.total-initial)/ref)}
   rows.push({hz,max,drift,theta1:l.read().theta1,theta2:l.read().theta2})
  }
  check('960 Hz 铰链间隙',rows[2].max,.15,'mm')
  check('960 Hz 机械能偏差 / 初始可用势能',rows[2].drift,.02)
  check('步长减半后铰接误差比',rows[2].max/rows[1].max,.4)
  return {rows}
 })
 experiment(2,'齿轮、阻尼弹簧与关节限位',check=>{
  const g=new Lab(gears),l=new Lab(oscillator)
  let last=l.read().energy,maxRise=0,maxTau=0
  for(let i=0;i<960;i++){g.step();l.step();const next=l.read().energy;maxRise=Math.max(maxRise,next-last);last=next;maxTau=Math.max(maxTau,Math.abs(g.read().tau))}
  check('齿比误差',Math.abs(g.read().residual),1e-10,'rad/s')
  check('驱动角速度误差',Math.abs(g.read().wa-4),1e-4,'rad/s')
  check('力矩上限超出量',Math.max(0,maxTau-.35),1e-12,'N·m')
  check('耗散弹簧单步最大增能',maxRise,1e-12,'J')
  const w=new World({gravity:zero()}),base=w.add({id:'a',mass:0,colliders:[]}),b=w.add({id:'b',mass:1,shape:box(.2,.2,.2)})
  const h=new Connection(base,b,{anchor:zero(),type:'hinge',axis:Z,limits:[-.4,.4],motor:{speed:3,limit:1}})
  w.constraints.push(h)
  for(let i=0;i<480;i++)w.step(1/480)
  check('铰链正限位误差',Math.abs(h.angle()-.4),.0001,'rad')
  return {gears:g.read(),oscillator:l.read(),angle:h.angle()}
 })
 experiment(2,'固定副、万向节与闭链',check=>{
  for(const type of ['fixed','universal'] as const){
   const w=new World(),a=w.add({id:'a',mass:0,colliders:[]})
   const b=w.add({id:'b',mass:1,shape:sphere(.12),p:[0,-.4,0],w:[1,.4,.2]})
   const j=new Connection(a,b,{anchor:zero(),type,axis:Z,axisB:X})
   w.constraints.push(j);for(let i=0;i<480;i++)w.step(1/480)
   check(type+' 锚点间距',norm(sub(...j.anchors())),.0001,'m')
   check(type+' 两轴正交残差',Math.abs(dot(Z,rotate(b.q,X))),.0001)
   if(type==='fixed')check('固定副角速率',norm(b.w),.0001,'rad/s')
  }
  const w=new World(),base=w.add({id:'base',colliders:[],mass:0})
  const make=(id:string,p:V)=>w.add({id,p,shape:sphere(.1),mass:1,mask:0})
  const a=make('a',[-.4,.4,0]),b=make('b',[.4,.4,0]),c=make('c',[0,0,0])
  const edges=[new Connection(base,a,{type:'hinge',anchor:[-.4,.8,0],axis:Z}),new Connection(base,b,{type:'hinge',anchor:[.4,.8,0],axis:Z}),new Connection(a,c,{type:'ball',anchor:[-.4,0,0]}),new Connection(b,c,{type:'ball',anchor:[.4,0,0]})]
  w.constraints.push(...edges);c.impulse([.5,0,0])
  let max=0
  for(let i=0;i<480;i++){w.step(1/480);max=Math.max(max,...edges.map(e=>norm(sub(...e.anchors()))))}
  check('四杆闭链最大开缝',max,.001,'m')
  return {max}
 })
 experiment(2,'空间 ABA / RNEA 与独立雅可比',check=>{
  const rod:Link={name:'rod',kind:'R',parent:-1,axis:Z,offset:zero(),com:[.5,0,0],mass:2,inertia:diag(.01,.17,.17)}
  const tree=new Tree([rod]),tau=tree.inverse([0],[0],[0])
  check('水平杆静力矩',Math.abs(tau[0]-9.81),1e-12,'N·m')
  check('重力初始角加速度',Math.abs(tree.forward([0],[0],[0])[0]+9.81/.67),1e-11,'rad/s²')
  const links:Link[]=Array.from({length:12},(_,i)=>({...rod,name:'body'+i,parent:i===0?-1:(i===7?2:i-1),com:[.08,.02,-.04],offset:[.1,-.17,.05],kind:i%4?'R':'P',axis:[X,Y,Z][i%3],rest:expQ([.2,-.1,.3],i*.2),armature:.015}))
  const t=new Tree(links)
  let err=0,diff=0
  for(let n=0;n<40;n++){
   const q=links.map((_,i)=>.2*Math.sin(i+n)),v=links.map((_,i)=>Math.cos(i*n)),a=links.map((_,i)=>Math.sin(i*.4-n))
   const k=t.kinematics(q,v)
   const f=k.map((s,i)=>wrench(s,pointState(s,links[i].com).p,[i*.4,1,-.2]))
   const torque=t.inverse(q,v,a,f),b=t.forward(q,v,torque,f)
   err=Math.max(err,...b.map((x,i)=>Math.abs(x-a[i])))
   const p=pointState(k[11],links[11].com).p,J=t.jacobian(k,11,p)
   const dq=1e-6
   const position=(e:number)=>pointState(t.kinematics(q.map((x,i)=>x+(i===n%12?e:0)),v)[11],links[11].com).p
   diff=Math.max(diff,norm(sub(J[n%12],scale(sub(position(dq),position(-dq)),.5/dq))))
  }
  check('40 组 12 关节正逆往返残差',err,1e-10)
  check('有限差分雅可比',diff,1e-8)
  return {err,diff}
 })
}
