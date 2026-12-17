import {World} from '../dynamics/world.ts'
import {box,sphere} from '../geometry/shapes.ts'
import {add,sub,rotate,expQ,identity,Z,Y,norm,type V} from '../math/linear.ts'
import {Connection,Gear} from '../multibody/joints.ts'
import {channel,param,gravity,kinematics,type Experiment,type Visual} from './lab.ts'

const category='机构与传动'
export const pendulum:Experiment={
 id:'pendulum',name:'单摆测周期',stage:2,category,description:'点质量 · 无质量定长杆约束',duration:10,hz:480,
 inputs:[param('length','摆长','m',1,.3,2,.01),param('angle','初始角','°',8,.5,110,.5),param('mass','摆锤质量','kg',1,.1,10,.1),gravity],
 channels:[channel('angle','偏角','°'),channel('period','上次实测周期','s',5),channel('drift','杆长误差','µm'),...kinematics.slice(1)],
 camera:p=>({eye:[0,1.23*p.length,3.5*p.length],look:[0,.87*p.length,0],span:2.6*p.length}),
 setup(p){
  const world=new World({gravity:[0,-p.g,0]}),anchor:V=[0,1.45*p.length,0]
  const base=world.add({id:'pivot',shape:box(.1,.1,.13),mass:0,p:anchor,mask:0})
  const primary=world.add({id:'bob',shape:sphere(.07*p.length),mass:p.mass,p:add(anchor,rotate(expQ(Z,p.angle*Math.PI/180),[0,-p.length,0]))})
  const joint=new Connection(base,primary,{type:'distance',anchor,anchorB:primary.p,rest:p.length})
  world.constraints.push(joint)
  let last=primary.p[0],cross=-1,period=0
  return {world,primary,visuals:[{id:'pivot',label:'支点',color:0x8097a6},{id:'bob',label:'摆锤',color:0xf77a2b,style:'ball'}],
   after(dt){
    if(last>0&&primary.p[0]<=0){
     const t=world.time+primary.p[0]/(last-primary.p[0])*dt
     if(cross>=0)period=t-cross;cross=t
    }
    last=primary.p[0]
   },
   read(){
    const d=sub(primary.p,anchor)
    return {angle:Math.atan2(d[0],-d[1])*180/Math.PI,period,drift:(norm(d)-p.length)*1e6}
   }}
 }
}
export const doublePendulum:Experiment={
 id:'double',name:'双摆耦合',stage:2,category,description:'两根均质杆 · 转动副 · 无关节摩擦',duration:10,hz:480,
 inputs:[param('a','上杆初始角','°',44,-175,175,1),param('b','下杆初始角','°',-38,-175,175,1),gravity],
 channels:[channel('theta1','上杆角度','°'),channel('theta2','下杆角度','°'),channel('drift','最大铰接误差','mm',5),channel('total','机械能','J',5)],
 camera:()=>({eye:[.8,2.1,4.4],look:[0,1.3,0],span:3.6}),
 setup(p){
  const world=new World({gravity:[0,-p.g,0],iterations:24}),origin:V=[0,2.2,0]
  let parent=world.add({id:'pivot',mass:0,shape:box(.16,.15,.32),p:origin,mask:0}),jointPoint=origin
  const links:Connection[]=[],visuals:Visual[]=[{id:'pivot',label:'固定轴承座',color:0x657d8e}]
  for(let i=0;i<2;i++){
   const q=expQ(Z,(i?p.b:p.a)*Math.PI/180),d=rotate(q,[0,-.45,0])
   const child=world.add({id:'link'+i,mass:1,shape:box(.08,.9,.06),q,p:add(jointPoint,d),mask:0})
   const j=new Connection(parent,child,{type:'hinge',axis:Z,anchor:jointPoint,reference:identity()})
   world.constraints.push(j);links.push(j)
   visuals.push({id:child.id,label:i?'下连杆':'上连杆',color:i?0xe99042:0x57cfc6,style:'link'})
   jointPoint=add(child.p,d);parent=child
  }
  return {world,primary:parent,visuals,read(){
   const theta=(i:number)=>{const q=links[i].b.q;return Math.atan2(2*q[2]*q[3],1-2*q[2]**2)*180/Math.PI}
   return {theta1:theta(0),theta2:theta(1),drift:Math.max(...links.map(j=>norm(sub(...j.anchors()))))*1000}
  }}
 }
}
export const oscillator:Experiment={
 id:'spring',name:'导轨弹簧振子',stage:2,category,description:'移动副 · 隐式弹簧阻尼 · 水平等效载荷',duration:6,hz:480,
 inputs:[param('mass','滑块质量','kg',1,.1,5,.1),param('k','刚度','N/m',80,2,500,2),param('damping','黏性阻尼','N·s/m',.6,0,20,.1)],
 channels:[channel('offset','位移','m',5),channel('vy','速度','m/s'),channel('energy','系统总能','J',5)],
 camera:()=>({eye:[1.5,1.55,2.1],look:[0,1,0],span:2}),
 setup(p){
  const world=new World({gravity:[0,0,0]}),a=world.add({id:'mount',p:[0,1.62,0],shape:box(.45,.1,.45),mass:0})
  const primary=world.add({id:'slider',p:[0,.62,0],mass:p.mass,shape:box(.35,.23,.35)})
  const j=new Connection(a,primary,{type:'slider',axis:Y,anchor:a.p,anchorB:primary.p,stiffness:p.k,damping:p.damping,rest:-.7})
  world.constraints.push(j)
  return {world,primary,visuals:[{id:'mount',label:'固定支座',color:0x768da3},{id:'slider',label:'导轨滑块',color:0xff864a}],
   read(){const offset=j.coordinate()+.7;return {offset,energy:primary.energy()+.5*p.k*offset**2}}}
 }
}
export const gears:Experiment={
 id:'gears',name:'齿轮传动',stage:2,category,description:'固定中心距 · 速度约束 · 有界电机力矩',duration:6,hz:240,
 inputs:[param('drive','驱动角速率','rad/s',4,-12,12,.1,true),param('load','负载阻矩','N·m',.05,0,1,.01,true),param('limit','电机力矩限幅','N·m',.35,.01,2,.01)],
 channels:[channel('wa','主动轮转速','rad/s'),channel('wb','从动轮转速','rad/s'),channel('tau','驱动力矩','N·m'),channel('residual','传动残差','rad/s',6)],
 camera:()=>({eye:[.6,1.45,2.5],look:[0,.8,0],span:2.1}),
 setup(p){
  const world=new World({gravity:[0,0,0]}),fixed=world.add({id:'support',mass:0,colliders:[]})
  const a=world.add({id:'pinion',mass:.5,p:[-.32,.8,0],shape:sphere(.2),inertia:[.0053,0,0,0,.0053,0,0,0,.01],mask:0})
  const b=world.add({id:'gear',mass:1.1,p:[.18,.8,0],shape:sphere(.3),inertia:[.025,0,0,0,.025,0,0,0,.0495],mask:0})
  const motor={speed:p.drive,limit:p.limit}
  const j=new Connection(fixed,a,{type:'hinge',axis:Z,anchor:a.p,motor})
  const k=new Connection(fixed,b,{type:'hinge',axis:Z,anchor:b.p}),gear=new Gear(a,b,Z,Z,2/3)
  world.constraints.push(j,k,gear)
  return {world,primary:a,visuals:[{id:'pinion',label:'主动轮 · 20 齿',color:0xe69741,style:'pinion'},{id:'gear',label:'从动轮 · 30 齿',color:0x8ca5b9,style:'gear'}],
   before(){motor.speed=p.drive;b.applyTorque([0,0,-p.load*Math.tanh(b.w[2]/.08)])},
   after(dt){gear.advance(dt)},read:()=>({wa:a.w[2],wb:b.w[2],tau:(j.motor?.lambda??0)/(j.h||1),residual:a.w[2]*2/3+b.w[2]})}
 }
}
export const mechanisms=[pendulum,doublePendulum,oscillator,gears]
