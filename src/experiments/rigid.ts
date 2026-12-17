import {World} from '../dynamics/world.ts'
import {plane,sphere,box} from '../geometry/shapes.ts'
import {expQ,zero,Y,Z,rotate,scale,norm,type V} from '../math/linear.ts'
import {param,channel,gravity,restitution,kinematics,type Experiment,type Visual} from './lab.ts'

const group='刚体与接触'
const ground:Visual={id:'floor',label:'基准地面',color:0x526577,style:'ground'}
export function floor(w:World,friction=.55){
 return w.add({id:'floor',mass:0,shape:plane(),surface:{restitution:1,friction,staticFriction:friction*1.2}})
}
export const drop:Experiment={
 id:'drop',stage:1,category:group,name:'自由落体与反弹',description:'刚性球 · 无空气阻力 · 水平刚性地面',duration:6,hz:240,
 inputs:[param('h','释放净高度','m',2,.01,20,.01),param('mass','球体质量','kg',1,.001,100,.01),param('r','半径','m',.16,.002,.5,.001),restitution,gravity],
 channels:[channel('clearance','净高度','m',4),channel('vy','竖直速度','m/s',4),channel('kinetic','动能','J'),channel('impact','上次法向冲量','N·s'),channel('first','首次接触','s',6),channel('apex','首跳实测高度','m',5)],
 camera:p=>{const s=(p.h+p.r*2)/2.32;return {eye:[3.5*s,2.45*s,4.2*s],look:[0,s*1.12,0],span:3.8*s}},
 setup(p){
  const world=new World({gravity:[0,-p.g,0]});floor(world)
  const primary=world.add({id:'ball',mass:p.mass,shape:sphere(p.r),p:[0,p.h+p.r,0],surface:{restitution:p.e}})
  let first=-1,impact=0,apex=0,hits=0
  return {world,primary,visuals:[ground,{id:'ball',label:'试验球',color:0xff7135,style:'ball'}],
   after(){
    for(const e of world.events)if(e.impact){if(first<0)first=e.time;impact=e.jn;hits++}
    if(hits===1)apex=Math.max(apex,primary.p[1]-p.r)
   },read:()=>({first,impact,apex,clearance:primary.p[1]-p.r,hits})}
 }
}
export const projectile:Experiment={
 id:'projectile',stage:1,category:group,name:'三维抛体',description:'重力场中的斜抛与触地',duration:4,hz:240,
 inputs:[param('speed','发射速率','m/s',9,1,30,.1),param('angle','仰角','°',45,1,89,.5),gravity,restitution],
 channels:[channel('range','水平距离','m'),...kinematics],
 camera:p=>{const s=Math.max(2,p.speed**2/Math.max(p.g,2));return {eye:[s*.8,s*.52,s*.96],look:[s*.45,.2*s,0],span:s*1.3}},
 setup(p){
  const world=new World({gravity:[0,-p.g,0]});floor(world)
  const a=p.angle*Math.PI/180,u=p.speed*Math.cos(a)
  const primary=world.add({id:'ball',mass:1,shape:sphere(.14),p:[0,.6,0],v:[u*.96,p.speed*Math.sin(a),-u*.28],surface:{restitution:p.e}})
  return {world,primary,visuals:[ground,{id:'ball',label:'抛射球',color:0xff8841,style:'ball'}],read:()=>({range:Math.hypot(primary.p[0],primary.p[2])})}
 }
}
export const elastic:Experiment={
 id:'elastic',stage:1,category:group,name:'双球对碰',description:'无外力 · 光滑球 · 双向冲量',duration:2,hz:240,
 inputs:[param('m1','球 A 质量','kg',1,.1,20,.1),param('m2','球 B 质量','kg',2,.1,20,.1),param('u','球 A 初速度','m/s',2,.1,12,.1),{...restitution,initial:1}],
 channels:[channel('va','A 轴向速度','m/s'),channel('vb','B 轴向速度','m/s'),channel('momentum','轴向动量','kg·m/s'),channel('kinetic','总动能','J')],
 camera:()=>({eye:[1.6,2,5.4],look:[0,.7,0],span:5}),
 setup(p){
  const world=new World({gravity:zero()})
  const surface={restitution:p.e,friction:0,staticFriction:0}
  const primary=world.add({id:'a',mass:p.m1,shape:sphere(.25),p:[-1.4,.7,0],v:[p.u,0,0],surface})
  const b=world.add({id:'b',mass:p.m2,shape:sphere(.28),p:[1.4,.7,0],v:[-.6,0,0],surface})
  return {world,primary,visuals:[{id:'a',label:'球体 A',color:0xff7935,style:'ball'},{id:'b',label:'球体 B',color:0x46cfe7,style:'ball'}],
  read:()=>({va:primary.v[0],vb:b.v[0],momentum:world.diagnostics().linear[0]})}
 }
}
export const stack:Experiment={
 id:'stack',stage:1,category:group,name:'刚体堆叠',description:'多点接触 · 库仑摩擦 · 热启动',duration:6,hz:240,
 inputs:[param('count','层数','',8,2,14,1),param('gap','初始层间隙','mm',5,0,50,1),param('iterations','迭代次数','',24,4,120,1),gravity],
 channels:[channel('speed','顶层速率','m/s',5),channel('depth','最大穿透','mm',4),channel('contacts','承载点数','',0),channel('kinetic','总动能','J',6)],
 camera:p=>({eye:[.64*p.count,.46*p.count,.76*p.count],look:[0,.25*p.count,0],span:.85*p.count}),
 setup(p){
  const world=new World({gravity:[0,-p.g,0],iterations:p.iterations}),visuals=[ground];floor(world)
  for(let i=0;i<p.count;i++){
   const id='block'+i
   world.add({id,shape:box(.5,.5,.5),mass:1,p:[0,.25+.5*i+p.gap*.001*(i+1),0],surface:{restitution:0}})
   visuals.push({id,label:'载荷块 '+(i+1),color:i===p.count-1?0xff8042:i%2?0x478fba:0xbbcdda})
  }
  return {world,primary:world.bodies.at(-1)!,visuals,read:()=>({depth:world.stats.maxDepth*1000})}
 }
}
export const wall:Experiment={
 id:'wall',stage:1,category:group,name:'高速薄壁碰撞',description:'球体与薄壁 · 连续碰撞检测',duration:.06,hz:480,
 inputs:[param('speed','入射速率','m/s',180,20,2000,5),param('width','壁厚','mm',4,.2,50,.2),param('angle','墙体偏角','°',12,0,70,1),restitution],
 channels:[channel('toi','首次接触','ms',5),channel('speed','速率','m/s'),channel('x','X 位置','m'),channel('kinetic','动能','J')],
 camera:()=>({eye:[3,2.4,4.6],look:[-.5,.74,0],span:5}),
 setup(p){
  const world=new World({gravity:zero()})
  const surf={restitution:p.e,friction:0,staticFriction:0}
  const primary=world.add({id:'ball',p:[-2,.75,0],v:[p.speed,0,0],mass:.1,shape:sphere(.09),surface:surf})
  world.add({id:'wall',p:[0,.75,0],mass:0,shape:box(p.width/1000,1.5,1.5),q:expQ(Y,p.angle*Math.PI/180),surface:surf})
  let toi=-1
  return {world,primary,visuals:[{id:'ball',label:'入射球',color:0xff6720,style:'ball'},{id:'wall',label:'薄壁试样',color:0x7597af}],
  after(){if(toi<0&&world.events.length)toi=world.events[0].time*1000},read:()=>({toi})}
 }
}
export const incline:Experiment={
 id:'incline',stage:1,category:group,name:'斜面摩擦',description:'静摩擦阈值与滑动摩擦',duration:3,hz:240,
 inputs:[param('mu','动摩擦系数','',.3,0,1,.01),param('angle','斜面倾角','°',25,0,55,.1),gravity],channels:kinematics,
 camera:()=>({eye:[1.2,2.8,5],look:[0,1.2,0],span:6}),
 setup(p){
  const world=new World(),q=expQ(Z,-p.angle*Math.PI/180),surface={staticFriction:1.2*p.mu,friction:p.mu,restitution:0}
  const origin:V=[0,1,0],normal=rotate(q,Y)
  world.add({id:'ramp',shape:box(5,.1,1.3),p:origin,mass:0,q,surface})
  const primary=world.add({id:'slider',shape:box(.55,.22,.5),q,mass:1,surface,p:rotate(q,[-1.9,0,0]).map((x,i)=>x+origin[i]+normal[i]*.16) as V})
  return {world,primary,visuals:[{id:'ramp',label:'倾斜滑台',color:0xa2b1bd},{id:'slider',label:'滑块',color:0xff8a52}]}
 }
}
export const rotor:Experiment={
 id:'rotor',stage:1,category:group,name:'自由翻转',description:'非对称惯量 · 无外力矩 · 中间轴效应',duration:12,hz:480,
 inputs:[param('spin','初始角速度','rad/s',8,1,30,.1)],
 channels:[channel('omega','角速率','rad/s'),channel('L','角动量模','N·m·s',6),channel('kinetic','动能','J',6)],
 camera:()=>({eye:[2.2,2.6,2.9],look:[0,1.1,0],span:3.2}),
 setup(p){
  const world=new World({gravity:zero()})
  const primary=world.add({id:'body',shape:box(1.6,.18,.65),p:[0,1.1,0],mass:1,w:scale([.01,.012,1],p.spin)})
  return {world,primary,visuals:[{id:'body',label:'非对称转子',color:0xf59838}],read:()=>({L:norm(primary.L),omega:norm(primary.w)})}
 }
}
export const rigidExperiments=[drop,projectile,elastic,stack,wall,incline,rotor]
